import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  ExtractFormatProgress,
  FormatCategory,
  FormatSceneTemplate,
  TakeType,
  VideoDuration,
  VideoFormatBlueprint,
} from '../../src/shared/types.ts';
import {
  DEFAULT_AGY_MODEL,
  parseAgyEnvelope,
  resolveAgyExecutable,
} from '../qa/antigravityQa.ts';
import {
  allocateUniqueFormatSlug,
  getFormatFramesDir,
  saveFormat,
} from './formatStore.ts';
import {
  extractKeyframesForVideo,
  type ExtractedKeyframe,
  type MediaProbeResult,
} from './mediaTools.ts';

const execFileAsync = promisify(execFile);

export interface ExtractFormatParams {
  rootFolder: string;
  videoPath: string;
  customName?: string;
  agyExecutablePath?: string;
  agyModel?: string;
  onProgress?: (progress: ExtractFormatProgress) => void;
}

const VALID_CATEGORIES: readonly FormatCategory[] = [
  'pov_produto',
  'moda_faceless_multicor',
  'espelho_continuo',
  'custom',
];

const VALID_TAKES: readonly TakeType[] = [
  'unboxing',
  'frente',
  'perfil',
  'costas',
  'detalhe_cos_bolso',
];

const FORMAT_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    category: {
      type: 'string',
      enum: ['pov_produto', 'moda_faceless_multicor', 'espelho_continuo', 'custom'],
    },
    description: { type: 'string' },
    cutRhythmSummary: { type: 'string' },
    audioStyle: { type: 'string' },
    scriptSkeleton: { type: 'string' },
    captionStyle: { type: 'string' },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          frameIndex: { type: 'number' },
          role: { type: 'string' },
          title: { type: 'string' },
          takeHint: {
            type: 'string',
            enum: ['unboxing', 'frente', 'perfil', 'costas', 'detalhe_cos_bolso'],
          },
          targetDurationSec: { type: 'number' },
          suggestedVeoDuration: { type: 'number', enum: [6, 8] },
          cameraAngle: { type: 'string' },
          settingTemplate: { type: 'string' },
          handsAction: { type: 'string' },
          motionDescription: { type: 'string' },
          imagePromptTemplate: { type: 'string' },
          videoPromptTemplate: { type: 'string' },
        },
        required: [
          'frameIndex',
          'role',
          'title',
          'takeHint',
          'targetDurationSec',
          'suggestedVeoDuration',
          'cameraAngle',
          'settingTemplate',
          'handsAction',
          'motionDescription',
          'imagePromptTemplate',
          'videoPromptTemplate',
        ],
        additionalProperties: false,
      },
    },
  },
  required: [
    'name',
    'category',
    'description',
    'cutRhythmSummary',
    'audioStyle',
    'scriptSkeleton',
    'captionStyle',
    'scenes',
  ],
  additionalProperties: false,
};

interface RawExtractedScene {
  frameIndex?: number;
  role?: string;
  title?: string;
  takeHint?: string;
  targetDurationSec?: number;
  suggestedVeoDuration?: number;
  cameraAngle?: string;
  settingTemplate?: string;
  handsAction?: string;
  motionDescription?: string;
  imagePromptTemplate?: string;
  videoPromptTemplate?: string;
}

interface RawExtractedBlueprint {
  name?: string;
  category?: string;
  description?: string;
  cutRhythmSummary?: string;
  audioStyle?: string;
  scriptSkeleton?: string;
  captionStyle?: string;
  scenes?: RawExtractedScene[];
}

function toForwardSlashes(filePath: string): string {
  return path.resolve(filePath).replace(/\\/g, '/');
}

function emitProgress(
  onProgress: ExtractFormatParams['onProgress'],
  stage: ExtractFormatProgress['stage'],
  message: string,
  percent: number
): void {
  if (!onProgress) return;
  try {
    onProgress({ stage, message, percent });
  } catch {
    // Ignore callback errors so extraction completes cleanly
  }
}

async function withTempDir<T>(prefix: string, fn: (dirPath: string) => Promise<T>): Promise<T> {
  const dirPath = path.join(
    os.tmpdir(),
    `${prefix}-${process.pid}-${crypto.randomBytes(6).toString('hex')}`
  );
  await fs.mkdir(dirPath, { recursive: true });
  try {
    return await fn(dirPath);
  } finally {
    await fs.rm(dirPath, { recursive: true, force: true }).catch(() => {});
  }
}

async function withTempSchemaFile<T>(
  schema: Record<string, unknown>,
  fn: (schemaPath: string) => Promise<T>
): Promise<T> {
  const tempPath = path.join(
    os.tmpdir(),
    `shopflow-format-schema-${process.pid}-${crypto.randomBytes(6).toString('hex')}.json`
  );
  await fs.writeFile(tempPath, `${JSON.stringify(schema, null, 2)}\n`, 'utf8');
  try {
    return await fn(tempPath);
  } finally {
    await fs.unlink(tempPath).catch(() => {});
  }
}

function buildExtractionPrompt(params: {
  videoName: string;
  customName?: string;
  probe: MediaProbeResult;
  cuts: number[];
  frames: ExtractedKeyframe[];
}): string {
  const frameLines = params.frames.map((frame, i) => {
    const startSec = i === 0 ? 0 : params.frames[i - 1].endSec;
    const durSec = Math.max(0.5, frame.endSec - startSec);
    return `  ${i + 1}. frameIndex=${i}, t=${frame.timestampSec.toFixed(2)}s (interval ~${durSec.toFixed(2)}s): ${toForwardSlashes(frame.path)}`;
  });

  const lines = [
    'You are an expert TikTok Shop creative director and reverse-engineering specialist.',
    'Analyze the reference TikTok Shop video keyframes below to extract a REUSABLE Video Format Blueprint.',
    '',
    'CRITICAL: Call read_file on EVERY single extracted keyframe image listed below, IN ORDER, before producing your JSON output:',
    ...frameLines,
    '',
    'Video metadata:',
    `- Source filename: ${params.videoName}`,
    `- Duration: ${params.probe.durationSec.toFixed(2)}s`,
    `- Resolution: ${params.probe.width}x${params.probe.height} @ ${params.probe.fps} fps`,
    `- Has audio track: ${params.probe.hasAudio ? 'yes' : 'no'}`,
    `- Detected scene cuts (${params.cuts.length}): ${params.cuts.length > 0 ? params.cuts.map((c) => `${c.toFixed(2)}s`).join(', ') : 'none (continuous take)'}`,
    params.customName ? `- User requested format name: ${params.customName}` : '',
    '',
    'Classification rules (category):',
    '- "pov_produto": First-person hands-only / POV demonstration of a utility/gadget/beauty/home product.',
    '- "moda_faceless_multicor": Faceless apparel showcase (cropped below chin) with fast cuts across angles/details/unboxing.',
    '- "espelho_continuo": Mirror try-on continuous take(s) in a bedroom/fitting room.',
    '- "custom": Anything that does not fit the three above.',
    '',
    'Scene mapping rules:',
    '- Return one scene entry per distinct keyframe/take (or keep all keyframes in order so each frame maps via frameIndex 0..N-1).',
    '- Choose takeHint strictly from: "unboxing" | "frente" | "perfil" | "costas" | "detalhe_cos_bolso".',
    '- targetDurationSec: realistic cut duration in seconds for the final TikTok Shop edit.',
    '- suggestedVeoDuration: 6 or 8 (prefer 6 for fast cuts <= 5s, 8 for longer continuous takes).',
    '- Describe name, description, cutRhythmSummary, audioStyle, scriptSkeleton, captionStyle, scene title, cameraAngle, settingTemplate, handsAction, and motionDescription in natural Brazilian Portuguese (pt-BR).',
    '',
    'PROMPT TEMPLATE RULES (MOST IMPORTANT — WRITE IN ENGLISH):',
    '- imagePromptTemplate (for Nano Banana 3, vertical 9:16 raw candid smartphone photo):',
    '  * ALWAYS generalize the product using these exact placeholders: {{PRODUCT}}, {{COLOR}}, {{FABRIC}}, {{EXTRAS}}.',
    '  * NEVER hardcode the original video product name or color — make the blueprint reusable for future products!',
    '  * Keep strictly faceless rules if the video is faceless/POV/hands-only/mirror-below-chin.',
    '  * Demand natural unretouched iPhone realism, authentic skin texture, natural daylight, zero text/logos/watermarks.',
    '- videoPromptTemplate (for Veo 3.1 - Lite [Lower Priority]):',
    '  * Start with: "Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | <6 or 8>s | Single continuous shot."',
    '  * ALWAYS use {{PRODUCT}}, {{COLOR}}, {{FABRIC}}, {{EXTRAS}} placeholders.',
    '  * Specify exact hand/body motion starting from the approved opening frame, completely SILENT audio (no speech, no music, no SFX), single unbroken take with zero cuts.',
  ];

  return lines.filter((l) => l !== null).join('\n');
}

function parseRawBlueprint(raw: unknown): RawExtractedBlueprint {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as RawExtractedBlueprint;
  }
  if (typeof raw === 'string') {
    const cleaned = raw
      .replace(/^\uFEFF/, '')
      .replace(/\r?\n/g, '\n')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as RawExtractedBlueprint;
    }
  }
  throw new Error('A IA não retornou um blueprint JSON válido para este vídeo.');
}

function ensurePlaceholders(prompt: string, fallbackPrefix: string): string {
  const trimmed = (prompt ?? '').trim();
  const base = trimmed || fallbackPrefix;
  const hasProduct = /\{\{\s*PRODUCT\s*\}\}/i.test(base);
  const hasColor = /\{\{\s*COLOR\s*\}\}/i.test(base);
  if (hasProduct && hasColor) {
    return base;
  }
  const suffixParts: string[] = [];
  if (!hasColor && !hasProduct) {
    suffixParts.push('Featured item: {{COLOR}} {{PRODUCT}}.');
  } else if (!hasProduct) {
    suffixParts.push('Product: {{PRODUCT}}.');
  } else if (!hasColor) {
    suffixParts.push('Color: {{COLOR}}.');
  }
  if (!/\{\{\s*FABRIC\s*\}\}/i.test(base)) {
    suffixParts.push('Material/details: {{FABRIC}}.');
  }
  if (!/\{\{\s*EXTRAS\s*\}\}/i.test(base)) {
    suffixParts.push('{{EXTRAS}}');
  }
  return `${base} ${suffixParts.join(' ')}`.trim();
}

export async function extractFormatFromVideo(
  params: ExtractFormatParams
): Promise<VideoFormatBlueprint> {
  const videoPath = path.resolve(params.videoPath);
  const videoName = path.basename(videoPath);

  try {
    await fs.access(videoPath).catch(() => {
      throw new Error(`Vídeo de referência não encontrado: "${videoPath}".`);
    });

    emitProgress(params.onProgress, 'probing', 'Verificando FFmpeg e analisando vídeo...', 10);

    // Run extraction inside an isolated temporary frames folder
    return await withTempDir('shopflow-format-frames', async (tempFramesDir) => {
      const { probe, cuts, frames } = await extractKeyframesForVideo(videoPath, tempFramesDir, {
        maxScenes: 10,
        threshold: 0.28,
        onStage: (stage) => {
          if (stage === 'probing') {
            emitProgress(params.onProgress, 'probing', 'Lendo metadados do vídeo...', 15);
          } else if (stage === 'detecting_cuts') {
            emitProgress(
              params.onProgress,
              'detecting_cuts',
              'Detectando cortes de cena no vídeo...',
              28
            );
          } else if (stage === 'extracting_frames') {
            emitProgress(
              params.onProgress,
              'extracting_frames',
              'Extraindo keyframes representativos de cada cena...',
              45
            );
          }
        },
      });

      emitProgress(
        params.onProgress,
        'analyzing_ai',
        `Analisando ${frames.length} cenas com Antigravity CLI...`,
        65
      );

      const bin = await resolveAgyExecutable(params.agyExecutablePath);
      const chosenModel = (params.agyModel ?? '').trim() || DEFAULT_AGY_MODEL;
      const prompt = buildExtractionPrompt({
        videoName,
        customName: params.customName?.trim() || undefined,
        probe,
        cuts,
        frames,
      });

      const rawBlueprint = await withTempSchemaFile(
        FORMAT_EXTRACTION_SCHEMA,
        async (schemaPath) => {
          const { stdout } = await execFileAsync(
            bin,
            [
              '-p',
              prompt,
              '--model',
              chosenModel,
              '--add-dir',
              path.resolve(tempFramesDir),
              '--output-format',
              'json',
              '--json-schema',
              schemaPath,
              '--print-timeout',
              '180s',
              '--disable-slash-commands',
            ],
            {
              timeout: 210000,
              maxBuffer: 12 * 1024 * 1024,
              windowsHide: true,
            }
          );

          const envelope = parseAgyEnvelope(stdout);
          if (envelope.status !== 'SUCCESS') {
            throw new Error(
              `Antigravity CLI retornou status "${envelope.status}" ao extrair o formato${
                envelope.error ? `: ${envelope.error}` : ''
              }.`
            );
          }

          return parseRawBlueprint(envelope.structuredOutput ?? envelope.responseText);
        }
      );

      emitProgress(
        params.onProgress,
        'saving',
        'Salvando blueprint e frames na biblioteca _FORMATOS/...',
        90
      );

      const fallbackName =
        params.customName?.trim() ||
        rawBlueprint.name?.trim() ||
        path.basename(videoName, path.extname(videoName));
      const finalName = params.customName?.trim() || rawBlueprint.name?.trim() || fallbackName;
      const slug = await allocateUniqueFormatSlug(params.rootFolder, finalName);
      const targetFramesDir = getFormatFramesDir(params.rootFolder, slug);
      await fs.mkdir(targetFramesDir, { recursive: true });

      const rawScenes: RawExtractedScene[] =
        Array.isArray(rawBlueprint.scenes) && rawBlueprint.scenes.length > 0
          ? rawBlueprint.scenes
          : frames.map((_, idx): RawExtractedScene => ({
              frameIndex: idx,
              role: `cena_${idx + 1}`,
              title: `Cena ${String(idx + 1).padStart(2, '0')}`,
              takeHint: idx === 0 ? 'unboxing' : 'frente',
              targetDurationSec: 2.0,
              suggestedVeoDuration: 6,
            }));

      const savedScenes: FormatSceneTemplate[] = [];
      for (let i = 0; i < rawScenes.length; i += 1) {
        const scene = rawScenes[i];
        const requestedIdx =
          typeof scene.frameIndex === 'number' && Number.isFinite(scene.frameIndex)
            ? Math.max(0, Math.min(frames.length - 1, Math.round(scene.frameIndex)))
            : Math.min(i, frames.length - 1);

        const sourceFrame = frames[requestedIdx];
        const destFilename = `scene-${String(i + 1).padStart(2, '0')}.png`;
        const destAbsPath = path.join(targetFramesDir, destFilename);
        await fs.copyFile(sourceFrame.path, destAbsPath);

        const sampleFrameRelativePath = path.posix.join('_FORMATOS', slug, 'frames', destFilename);

        const takeHint: TakeType = VALID_TAKES.includes(scene.takeHint as TakeType)
          ? (scene.takeHint as TakeType)
          : 'frente';
        const suggestedVeoDuration: VideoDuration = scene.suggestedVeoDuration === 8 ? 8 : 6;
        const targetDurationSec =
          typeof scene.targetDurationSec === 'number' &&
          Number.isFinite(scene.targetDurationSec) &&
          scene.targetDurationSec > 0
            ? Math.round(scene.targetDurationSec * 100) / 100
            : Math.max(1.0, Math.round((probe.durationSec / rawScenes.length) * 10) / 10);

        const imagePromptTemplate = ensurePlaceholders(
          scene.imagePromptTemplate ?? '',
          'Candid raw iPhone vertical 9:16 photo showing the {{COLOR}} {{PRODUCT}} in natural daylight. Material/details: {{FABRIC}}. {{EXTRAS}} Strictly faceless, no text, no logos, no watermarks.'
        );
        const videoPromptTemplate = ensurePlaceholders(
          scene.videoPromptTemplate ?? '',
          `Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | ${suggestedVeoDuration}s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Calm natural demonstration of the {{COLOR}} {{PRODUCT}}. {{FABRIC}} {{EXTRAS}} AUDIO: Completely silent video. Zero cuts, strictly faceless, no text or watermarks.`
        );

        savedScenes.push({
          id: `${slug}-scene-${String(i + 1).padStart(2, '0')}`,
          order: i + 1,
          role: scene.role?.trim() || `cena_${i + 1}`,
          title: scene.title?.trim() || `Cena ${String(i + 1).padStart(2, '0')}`,
          takeHint,
          targetDurationSec,
          suggestedVeoDuration,
          cameraAngle: scene.cameraAngle?.trim() || '',
          settingTemplate: scene.settingTemplate?.trim() || '',
          handsAction: scene.handsAction?.trim() || '',
          motionDescription: scene.motionDescription?.trim() || '',
          imagePromptTemplate,
          videoPromptTemplate,
          sampleFrameRelativePath,
        });
      }

      const category: FormatCategory = VALID_CATEGORIES.includes(
        rawBlueprint.category as FormatCategory
      )
        ? (rawBlueprint.category as FormatCategory)
        : 'custom';

      const now = new Date().toISOString();
      const blueprintToSave: VideoFormatBlueprint = {
        schemaVersion: 1,
        slug,
        name: finalName,
        category,
        description:
          rawBlueprint.description?.trim() ||
          `Formato extraído automaticamente do vídeo ${videoName}.`,
        sourceVideoName: videoName,
        totalDurationSec: probe.durationSec > 0 ? Math.round(probe.durationSec * 100) / 100 : 0,
        cutRhythmSummary:
          rawBlueprint.cutRhythmSummary?.trim() ||
          `${savedScenes.length} cenas extraídas de ${probe.durationSec.toFixed(1)}s.`,
        audioStyle:
          rawBlueprint.audioStyle?.trim() ||
          (probe.hasAudio ? 'Áudio/Narração presente no vídeo de referência.' : 'Silencioso / Música opcional.'),
        scriptSkeleton: rawBlueprint.scriptSkeleton?.trim() || '',
        captionStyle: rawBlueprint.captionStyle?.trim() || '',
        scenes: savedScenes,
        createdAt: now,
        updatedAt: now,
      };

      const saved = await saveFormat(params.rootFolder, blueprintToSave);
      emitProgress(
        params.onProgress,
        'done',
        `Formato "${saved.name}" extraído com ${saved.scenes.length} cenas!`,
        100
      );
      return saved;
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    emitProgress(params.onProgress, 'error', message, 100);
    throw error;
  }
}
