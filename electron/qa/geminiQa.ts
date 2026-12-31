import { GoogleGenAI, Type } from '@google/genai';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { QaChecks, QaResult, QaStatus, TakeType } from '../../src/shared/types';

export interface QaInspectionInput {
  apiKey: string;
  model: string;
  realPhotoPath: string;
  generatedFramePath: string;
  expectedColor: string;
  category: string;
  take: TakeType;
  fabricNotes?: string;
  extraInstructions?: string;
}

const QA_CHECK_LABELS_PT: Record<keyof QaChecks, string> = {
  color_match: 'A cor do frame gerado diverge da foto real/cor esperada.',
  fabric_and_fit: 'O tecido, caimento ou modelagem não corresponde fielmente à peça real.',
  details_match: 'Detalhes da peça (cós, bolsos, costura, barra ou acabamento) estão divergentes.',
  faceless_framing: 'Enquadramento inválido: rosto, cabeça ou olhos ficaram visíveis.',
  hands_and_anatomy: 'Anatomia incorreta nas mãos, dedos, braços ou proporções corporais.',
  no_text_or_artifacts: 'Há texto, logotipo, marca d’água ou artefatos visuais indesejados.',
};

const QA_CHECK_FIXES_EN: Record<keyof QaChecks, string> = {
  color_match:
    'Match the exact garment hue, saturation, and undertone of the second real reference photo without color shifting',
  fabric_and_fit:
    'Preserve the exact fabric weight, matte/sheen texture, cut, length, and natural drape from the real garment photo',
  details_match:
    'Keep the exact waistband, drawstring, pocket layout, seams, stitching, and hem details identical to the real garment photo',
  faceless_framing:
    'Crop strictly below the chin/collarbone (or hands-only for unboxing) so zero face, head, or eyes appear in the frame',
  hands_and_anatomy:
    'Render strictly two natural arms and two anatomically correct hands with five natural fingers each, properly attached',
  no_text_or_artifacts:
    'Remove all text, readable labels, logos, watermarks, floating objects, and AI visual artifacts',
};

const QA_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    status: {
      type: Type.STRING,
      enum: ['approved', 'retry', 'manual_review'],
    },
    score: {
      type: Type.NUMBER,
    },
    checks: {
      type: Type.OBJECT,
      properties: {
        color_match: { type: Type.BOOLEAN },
        fabric_and_fit: { type: Type.BOOLEAN },
        details_match: { type: Type.BOOLEAN },
        faceless_framing: { type: Type.BOOLEAN },
        hands_and_anatomy: { type: Type.BOOLEAN },
        no_text_or_artifacts: { type: Type.BOOLEAN },
      },
      required: [
        'color_match',
        'fabric_and_fit',
        'details_match',
        'faceless_framing',
        'hands_and_anatomy',
        'no_text_or_artifacts',
      ],
    },
    issues: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    retry_instruction: {
      type: Type.STRING,
    },
  },
  required: ['status', 'score', 'checks', 'issues', 'retry_instruction'],
};

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.heic':
      return 'image/heic';
    case '.heif':
      return 'image/heif';
    default:
      return 'image/jpeg';
  }
}

function stripJsonFences(raw: string): string {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\n').trim();
  const match = normalized.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : normalized;
}

function sanitizeMessage(error: unknown, secret?: string): string {
  const message = error instanceof Error ? error.message : String(error);
  if (secret && secret.trim().length >= 6) {
    return message.split(secret.trim()).join('[REDACTED]');
  }
  return message;
}

function normalizeStatus(value: unknown): QaStatus | null {
  if (value === 'approved' || value === 'retry' || value === 'manual_review') {
    return value;
  }
  return null;
}

export function validateQaResult(raw: unknown): QaResult {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(stripJsonFences(raw));
    } catch {
      return {
        status: 'manual_review',
        score: 0,
        checks: {
          color_match: false,
          fabric_and_fit: false,
          details_match: false,
          faceless_framing: false,
          hands_and_anatomy: false,
          no_text_or_artifacts: false,
        },
        issues: ['Resposta inválida do QA da IA (JSON não pôde ser interpretado).'],
        retry_instruction: '',
        evaluatedAt: new Date().toISOString(),
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      status: 'manual_review',
      score: 0,
      checks: {
        color_match: false,
        fabric_and_fit: false,
        details_match: false,
        faceless_framing: false,
        hands_and_anatomy: false,
        no_text_or_artifacts: false,
      },
      issues: ['Resposta inválida do QA da IA.'],
      retry_instruction: '',
      evaluatedAt: new Date().toISOString(),
    };
  }

  const obj = parsed as Record<string, unknown>;
  const rawChecks =
    obj.checks && typeof obj.checks === 'object' && !Array.isArray(obj.checks)
      ? (obj.checks as Record<string, unknown>)
      : {};

  const checks: QaChecks = {
    color_match: rawChecks.color_match === true,
    fabric_and_fit: rawChecks.fabric_and_fit === true,
    details_match: rawChecks.details_match === true,
    faceless_framing: rawChecks.faceless_framing === true,
    hands_and_anatomy: rawChecks.hands_and_anatomy === true,
    no_text_or_artifacts: rawChecks.no_text_or_artifacts === true,
  };

  const rawScore = obj.score;
  const score =
    typeof rawScore === 'number' && Number.isFinite(rawScore)
      ? Math.round(Math.max(0, Math.min(100, rawScore)))
      : 0;

  const checkKeys = Object.keys(checks) as Array<keyof QaChecks>;
  const failedChecks = checkKeys.filter((key) => !checks[key]);
  const allChecksPassed = failedChecks.length === 0;

  const rawStatus = normalizeStatus(obj.status);
  let status: QaStatus;
  if (rawStatus === 'manual_review') {
    status = 'manual_review';
  } else if (!allChecksPassed) {
    // Never allow auto-approval when any QA check fails.
    status = rawStatus === 'approved' || rawStatus === 'retry' || rawStatus === null ? 'retry' : rawStatus;
  } else if (rawStatus === 'approved') {
    status = score >= 60 ? 'approved' : 'retry';
  } else if (rawStatus === 'retry') {
    status = 'retry';
  } else {
    status = score >= 85 ? 'approved' : score >= 40 ? 'retry' : 'manual_review';
  }

  const rawIssues = Array.isArray(obj.issues) ? obj.issues : [];
  const issues = rawIssues
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.replace(/\r?\n/g, ' ').trim())
    .filter((item) => item.length > 0);

  if (status !== 'approved' && issues.length === 0 && failedChecks.length > 0) {
    for (const key of failedChecks) {
      issues.push(QA_CHECK_LABELS_PT[key]);
    }
  }

  let retryInstruction =
    typeof obj.retry_instruction === 'string'
      ? obj.retry_instruction.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim()
      : '';

  if (status === 'approved') {
    retryInstruction = '';
  } else if (status === 'retry' && retryInstruction.length === 0 && failedChecks.length > 0) {
    retryInstruction = failedChecks.map((key) => QA_CHECK_FIXES_EN[key]).join('; ');
  }

  const model =
    typeof obj.model === 'string' && obj.model.trim().length > 0 ? obj.model.trim() : undefined;

  const evaluatedAt =
    typeof obj.evaluatedAt === 'string' && obj.evaluatedAt.trim().length > 0
      ? obj.evaluatedAt.trim()
      : new Date().toISOString();

  const result: QaResult = {
    status,
    score,
    checks,
    issues,
    retry_instruction: retryInstruction,
    evaluatedAt,
  };

  if (model) {
    result.model = model;
  }

  return result;
}

function buildQaPrompt(input: QaInspectionInput): string {
  const takeInstruction =
    input.take === 'unboxing'
      ? 'This is an UNBOXING hands-only shot over a table/counter with a frosted translucent zip-lock bag. Confirm no face, head, or torso is visible.'
      : `This is a "${input.take}" try-on/detail shot. Confirm the framing is strictly faceless (cropped below chin/collarbone/neck — NO face, NO head, NO eyes).`;

  const lines = [
    'You are a strict TikTok Shop fashion Quality Assurance inspector.',
    'Compare IMAGE 1 (the real product photo) against IMAGE 2 (the AI-generated frame).',
    `Expected product category: ${input.category}.`,
    `Expected garment color: ${input.expectedColor}.`,
    takeInstruction,
  ];

  if (input.fabricNotes?.trim()) {
    lines.push(`Fabric notes: ${input.fabricNotes.trim()}.`);
  }
  if (input.extraInstructions?.trim()) {
    lines.push(`Extra product instructions: ${input.extraInstructions.trim()}.`);
  }

  lines.push(
    'Evaluate strictly these 6 boolean checks:',
    '1. color_match: Garment color matches the expected color and real photo tone accurately.',
    '2. fabric_and_fit: Fabric texture, weight, matte/sheen finish, drape, and cut match the real garment.',
    '3. details_match: Waistband, drawstring, pockets, seams, hems, neckline, and closures match without invented extras.',
    '4. faceless_framing: Strictly NO face, head, eyes, nose, or mouth visible.',
    '5. hands_and_anatomy: Realistic human anatomy, exactly 2 hands/arms (when visible), natural finger count and proportions.',
    '6. no_text_or_artifacts: Zero text, captions, logos, watermarks, readable tags, warping, or AI artifacts.',
    'Return JSON ONLY matching the schema:',
    '- status: "approved" ONLY if all 6 checks are true and overall score >= 85; "retry" if fixable issues exist; "manual_review" if severely broken or ambiguous.',
    '- score: integer from 0 to 100.',
    '- issues: short, objective list in Brazilian Portuguese describing every flaw found (empty array if approved).',
    '- retry_instruction: short, objective instruction in English telling the image generator exactly what to correct on the next attempt (empty string if approved).'
  );

  return lines.join('\n');
}

export async function inspectFrameWithGemini(input: QaInspectionInput): Promise<QaResult> {
  const apiKey = input.apiKey.trim();
  if (!apiKey) {
    throw new Error('Chave da API Gemini não configurada.');
  }
  const model = input.model.trim() || 'gemini-2.5-flash';

  const [realBuffer, generatedBuffer] = await Promise.all([
    fs.readFile(input.realPhotoPath),
    fs.readFile(input.generatedFramePath),
  ]);

  const ai = new GoogleGenAI({ apiKey });
  const prompt = buildQaPrompt(input);

  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        inlineData: {
          mimeType: getMimeType(input.realPhotoPath),
          data: realBuffer.toString('base64'),
        },
      },
      {
        inlineData: {
          mimeType: getMimeType(input.generatedFramePath),
          data: generatedBuffer.toString('base64'),
        },
      },
      { text: prompt },
    ],
    config: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: QA_RESPONSE_SCHEMA,
    },
  });

  const text = response.text ?? '';
  const validated = validateQaResult(text);
  return {
    ...validated,
    model,
  };
}

export async function testGeminiApiKey(
  apiKey: string,
  model: string
): Promise<{ ok: boolean; message: string }> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return { ok: false, message: 'Informe uma chave da API Gemini para testar.' };
  }

  const targetModel = model.trim() || 'gemini-2.5-flash';
  try {
    const ai = new GoogleGenAI({ apiKey: trimmedKey });
    const response = await ai.models.generateContent({
      model: targetModel,
      contents: 'Responda apenas: OK',
    });
    const reply = (response.text ?? '').trim();
    return {
      ok: true,
      message: reply
        ? `Conexão validada com ${targetModel}.`
        : `Chave aceita pelo modelo ${targetModel}.`,
    };
  } catch (error) {
    return {
      ok: false,
      message: `Falha ao conectar com Gemini (${targetModel}): ${sanitizeMessage(error, trimmedKey)}`,
    };
  }
}
