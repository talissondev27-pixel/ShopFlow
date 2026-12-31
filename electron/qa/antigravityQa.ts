import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { QaResult, TakeType } from '../../src/shared/types.ts';
import { validateQaResult } from './geminiQa.ts';

const execFileAsync = promisify(execFile);

export interface AntigravityModelOption {
  id: string;
  label: string;
}

export interface AntigravityQaInput {
  executablePath?: string;
  model: string;
  realPhotoPath: string;
  generatedFramePath: string;
  expectedColor: string;
  category: string;
  take: TakeType;
  fabricNotes?: string;
  extraInstructions?: string;
}

export interface AgyEnvelope {
  status: string;
  structuredOutput?: unknown;
  responseText: string;
  error?: string;
}

export const DEFAULT_AGY_MODEL = 'gemini-4-hydrogen-medium';

const FALLBACK_AGY_MODELS: AntigravityModelOption[] = [
  { id: 'gemini-4-hydrogen-medium', label: 'Gemini Hydrogen (Medium) — Rápido e incluso em todos os planos' },
  { id: 'gemini-4-hydrogen-high', label: 'Gemini Hydrogen (High)' },
  { id: 'gemini-4-neon-medium', label: 'Gemini Neon (Medium)' },
  { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
  { id: 'gemini-helium-medium', label: 'Gemini Helium (Medium)' },
  { id: 'gemini-helium-high', label: 'Gemini Helium (High)' },
  { id: 'gemini-4-carbon-medium', label: 'Gemini Carbon (Medium)' },
];

const QA_JSON_SCHEMA = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['approved', 'retry', 'manual_review'],
    },
    score: {
      type: 'number',
    },
    checks: {
      type: 'object',
      properties: {
        color_match: { type: 'boolean' },
        fabric_and_fit: { type: 'boolean' },
        details_match: { type: 'boolean' },
        faceless_framing: { type: 'boolean' },
        hands_and_anatomy: { type: 'boolean' },
        no_text_or_artifacts: { type: 'boolean' },
      },
      required: [
        'color_match',
        'fabric_and_fit',
        'details_match',
        'faceless_framing',
        'hands_and_anatomy',
        'no_text_or_artifacts',
      ],
      additionalProperties: false,
    },
    issues: {
      type: 'array',
      items: { type: 'string' },
    },
    retry_instruction: {
      type: 'string',
    },
  },
  required: ['status', 'score', 'checks', 'issues', 'retry_instruction'],
  additionalProperties: false,
};

const PING_JSON_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    message: { type: 'string' },
  },
  required: ['ok', 'message'],
  additionalProperties: false,
};

function toForwardSlashes(filePath: string): string {
  return path.resolve(filePath).replace(/\\/g, '/');
}

function getKnownAgyPaths(): string[] {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
    return [
      path.join(localAppData, 'agy', 'bin', 'agy.exe'),
      path.join(home, '.local', 'bin', 'agy.exe'),
      path.join(localAppData, 'Programs', 'antigravity', 'agy.exe'),
    ];
  }
  return [
    path.join(home, '.local', 'bin', 'agy'),
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy',
  ];
}

export async function resolveAgyExecutable(customPath?: string): Promise<string> {
  const trimmed = (customPath ?? '').trim();
  if (trimmed.length > 0) {
    if (!fsSync.existsSync(trimmed)) {
      throw new Error(
        `Executável do Antigravity CLI não encontrado em "${trimmed}". Verifique o caminho em Configurações.`
      );
    }
    return trimmed;
  }

  for (const candidate of getKnownAgyPaths()) {
    if (fsSync.existsSync(candidate)) {
      return candidate;
    }
  }

  // Try PATH lookup (where.exe on Windows, which on POSIX).
  const lookupCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const { stdout } = await execFileAsync(lookupCmd, ['agy'], {
      timeout: 5000,
      windowsHide: true,
    });
    const firstLine = stdout
      .replace(/\r?\n/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0 && fsSync.existsSync(line));
    if (firstLine) {
      return firstLine;
    }
  } catch {
    // Fall through to plain command error below.
  }

  throw new Error(
    'Antigravity CLI (agy) não foi encontrado neste computador. Instale/autentique o agy ou informe o caminho do executável em Configurações.'
  );
}

export function parseAgyEnvelope(rawStdout: string): AgyEnvelope {
  const normalized = rawStdout.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\n').trim();
  if (!normalized) {
    throw new Error('O Antigravity CLI retornou uma saída vazia.');
  }

  // If the CLI emitted log lines before the JSON envelope, locate the last JSON object line.
  let parsed: unknown;
  try {
    parsed = JSON.parse(normalized);
  } catch {
    const lines = normalized.split('\n').reverse();
    let found = false;
    for (const line of lines) {
      const candidate = line.trim();
      if (!candidate.startsWith('{')) continue;
      try {
        parsed = JSON.parse(candidate);
        found = true;
        break;
      } catch {
        // Keep scanning.
      }
    }
    if (!found) {
      throw new Error(`Resposta inesperada do Antigravity CLI (não é JSON válido): ${normalized.slice(0, 240)}`);
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Resposta inválida do Antigravity CLI: esperado objeto JSON.');
  }

  const obj = parsed as Record<string, unknown>;
  const status = typeof obj.status === 'string' ? obj.status : 'UNKNOWN';
  const responseText = typeof obj.response === 'string' ? obj.response : '';
  const error = typeof obj.error === 'string' ? obj.error : undefined;

  return {
    status,
    structuredOutput: obj.structured_output,
    responseText,
    error,
  };
}

export function parseAgyModelsOutput(rawStdout: string): AntigravityModelOption[] {
  const lines = rawStdout
    .replace(/\r?\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.toLowerCase().startsWith('fetching '));

  const models: AntigravityModelOption[] = [];
  for (const line of lines) {
    const tabIdx = line.indexOf('\t');
    if (tabIdx > 0) {
      const id = line.slice(0, tabIdx).trim();
      const label = line.slice(tabIdx + 1).trim();
      if (id && !id.includes(' ')) {
        models.push({ id, label: label || id });
      }
    }
  }
  return models;
}

async function withTempSchemaFile<T>(
  schema: Record<string, unknown>,
  fn: (schemaPath: string) => Promise<T>
): Promise<T> {
  const tempPath = path.join(
    os.tmpdir(),
    `tiktok-shop-studio-schema-${process.pid}-${crypto.randomBytes(6).toString('hex')}.json`
  );
  await fs.writeFile(tempPath, JSON.stringify(schema, null, 2) + '\n', 'utf8');
  try {
    return await fn(tempPath);
  } finally {
    await fs.unlink(tempPath).catch(() => {});
  }
}

function buildQaPrompt(input: AntigravityQaInput): string {
  const realPath = toForwardSlashes(input.realPhotoPath);
  const framePath = toForwardSlashes(input.generatedFramePath);

  const lines = [
    'You are a strict visual QA inspector for TikTok Shop faceless apparel videos.',
    'Use read_file to inspect BOTH image files completely before answering:',
    `1. REAL GARMENT REFERENCE PHOTO: ${realPath}`,
    `2. GENERATED FRAME TO INSPECT: ${framePath}`,
    '',
    'Expected product details:',
    `- Category: ${input.category}`,
    `- Expected color: ${input.expectedColor}`,
    `- Take type: ${input.take}`,
  ];

  if (input.fabricNotes && input.fabricNotes.trim().length > 0) {
    lines.push(`- Fabric notes: ${input.fabricNotes.trim()}`);
  }
  if (input.extraInstructions && input.extraInstructions.trim().length > 0) {
    lines.push(`- Extra instructions: ${input.extraInstructions.trim()}`);
  }

  lines.push(
    '',
    'Evaluate ALL 6 boolean checks strictly:',
    '1. color_match: Generated garment color matches the real photo and expected color accurately.',
    '2. fabric_and_fit: Fabric texture, weight, matte/sheen finish, length, and drape match the real garment.',
    '3. details_match: Waistband, drawstring, pockets, seams, stitching, neckline, and hem match the real garment.',
    '4. faceless_framing: Strictly faceless (cropped below chin/collarbone, or hands-only for unboxing). ZERO face, head, or eyes visible.',
    '5. hands_and_anatomy: Exactly two natural arms and hands with natural finger count and proportions.',
    '6. no_text_or_artifacts: No text, logos, watermarks, floating objects, or AI distortion artifacts.',
    '',
    'Output rules:',
    '- status: "approved" ONLY if all 6 checks are true and score >= 80; "retry" if fixable defects exist; "manual_review" if ambiguous or severe failure.',
    '- score: integer 0 to 100.',
    '- issues: short list written in Portuguese (pt-BR) describing each problem found (empty array if approved).',
    '- retry_instruction: objective English adjustment instruction for the next image generation prompt if status is "retry" (empty string if approved).'
  );

  return lines.join('\n');
}

export async function listAntigravityModels(customPath?: string): Promise<AntigravityModelOption[]> {
  try {
    const bin = await resolveAgyExecutable(customPath);
    const { stdout } = await execFileAsync(bin, ['models'], {
      timeout: 15000,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
    });
    const parsed = parseAgyModelsOutput(stdout);
    return parsed.length > 0 ? parsed : FALLBACK_AGY_MODELS;
  } catch {
    return FALLBACK_AGY_MODELS;
  }
}

export async function testAntigravityConnection(
  customPath?: string,
  model?: string
): Promise<{ ok: boolean; message: string; version?: string; executablePath?: string }> {
  let bin: string;
  try {
    bin = await resolveAgyExecutable(customPath);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }

  let version = '';
  try {
    const { stdout } = await execFileAsync(bin, ['--version'], {
      timeout: 10000,
      windowsHide: true,
    });
    version = stdout.replace(/\r?\n/g, '\n').trim().split('\n')[0]?.trim() ?? '';
  } catch (error) {
    return {
      ok: false,
      executablePath: bin,
      message: `Falha ao executar "${bin} --version": ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const chosenModel = (model ?? '').trim() || DEFAULT_AGY_MODEL;

  try {
    return await withTempSchemaFile(PING_JSON_SCHEMA, async (schemaPath) => {
      const { stdout } = await execFileAsync(
        bin,
        [
          '-p',
          'Return ok=true and message="Antigravity CLI conectado com sucesso.".',
          '--model',
          chosenModel,
          '--output-format',
          'json',
          '--json-schema',
          schemaPath,
          '--print-timeout',
          '45s',
          '--disable-slash-commands',
        ],
        {
          timeout: 60000,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
        }
      );

      const envelope = parseAgyEnvelope(stdout);
      if (envelope.status !== 'SUCCESS') {
        return {
          ok: false,
          version,
          executablePath: bin,
          message: `Antigravity CLI respondeu com status ${envelope.status}${envelope.error ? `: ${envelope.error}` : ''}.`,
        };
      }

      const payload = (envelope.structuredOutput ?? {}) as { ok?: boolean; message?: string };
      return {
        ok: payload.ok !== false,
        version,
        executablePath: bin,
        message:
          payload.message ||
          `Antigravity CLI ${version ? `v${version} ` : ''}conectado (${chosenModel}).`,
      };
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      version,
      executablePath: bin,
      message: `Falha ao testar Antigravity CLI (${chosenModel}): ${msg}. Verifique se você está logado com "agy login".`,
    };
  }
}

export async function inspectFrameWithAntigravity(input: AntigravityQaInput): Promise<QaResult> {
  await fs.access(input.realPhotoPath).catch(() => {
    throw new Error(`Foto real não encontrada para QA: ${input.realPhotoPath}`);
  });
  await fs.access(input.generatedFramePath).catch(() => {
    throw new Error(`Frame gerado não encontrado para QA: ${input.generatedFramePath}`);
  });

  const bin = await resolveAgyExecutable(input.executablePath);
  const chosenModel = input.model.trim() || DEFAULT_AGY_MODEL;
  const prompt = buildQaPrompt(input);

  // Scope --add-dir strictly to the directories containing the two images.
  const dirs = Array.from(
    new Set([
      path.resolve(path.dirname(input.realPhotoPath)),
      path.resolve(path.dirname(input.generatedFramePath)),
    ])
  );

  return withTempSchemaFile(QA_JSON_SCHEMA, async (schemaPath) => {
    const args: string[] = ['-p', prompt, '--model', chosenModel];
    for (const dir of dirs) {
      args.push('--add-dir', dir);
    }
    args.push(
      '--output-format',
      'json',
      '--json-schema',
      schemaPath,
      '--print-timeout',
      '120s',
      '--disable-slash-commands'
    );

    const { stdout } = await execFileAsync(bin, args, {
      timeout: 150000,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
    });

    const envelope = parseAgyEnvelope(stdout);
    if (envelope.status !== 'SUCCESS') {
      throw new Error(
        `Antigravity CLI retornou status "${envelope.status}" durante o QA${
          envelope.error ? `: ${envelope.error}` : ''
        }.`
      );
    }

    const rawResult = envelope.structuredOutput ?? envelope.responseText;
    const validated = validateQaResult(rawResult);
    return {
      ...validated,
      model: `antigravity:${chosenModel}`,
    };
  });
}
