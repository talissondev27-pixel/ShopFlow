import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  FormatCategory,
  FormatSceneTemplate,
  FormatSummary,
  TakeType,
  VideoDuration,
  VideoFormatBlueprint,
} from '../../src/shared/types.ts';
import { getBuiltinFormats } from './builtinFormats.ts';

const FORMATS_DIR = '_FORMATOS';
const BLUEPRINT_FILE = 'blueprint.json';
const FRAMES_DIR = 'frames';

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

function toPosixPath(value: string): string {
  return value.replace(/\\/g, '/');
}

export function slugifyFormat(text: string): string {
  const normalized = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized.length > 0 ? normalized : 'formato';
}

function isInsideDir(baseDir: string, targetPath: string): boolean {
  if (!baseDir || !targetPath) return false;
  if (baseDir.includes('\0') || targetPath.includes('\0')) return false;

  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  const baseCmp = process.platform === 'win32' ? resolvedBase.toLowerCase() : resolvedBase;
  const targetCmp = process.platform === 'win32' ? resolvedTarget.toLowerCase() : resolvedTarget;
  const rel = path.relative(baseCmp, targetCmp);
  if (rel === '') return true;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function validateSafeFormatSlug(slug: string): string {
  const trimmed = slug.trim();
  if (
    trimmed.length === 0 ||
    trimmed.includes('\0') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('..')
  ) {
    throw new Error(`Identificador de formato inválido: "${slug}".`);
  }
  return trimmed;
}

export function getFormatsRootDir(rootFolder: string): string {
  return path.join(path.resolve(rootFolder), FORMATS_DIR);
}

export function getFormatDir(rootFolder: string, slug: string): string {
  const safeSlug = validateSafeFormatSlug(slug);
  const formatsDir = getFormatsRootDir(rootFolder);
  const dir = path.resolve(formatsDir, safeSlug);
  if (!isInsideDir(formatsDir, dir) || dir === path.resolve(formatsDir)) {
    throw new Error(`Acesso negado: formato fora da pasta ${FORMATS_DIR} (${slug}).`);
  }
  return dir;
}

export function getFormatFramesDir(rootFolder: string, slug: string): string {
  return path.join(getFormatDir(rootFolder, slug), FRAMES_DIR);
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function atomicWriteFile(filePath: string, data: string | Buffer): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tempPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  );

  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(tempPath, 'w');
    await handle.writeFile(data);
    await handle.sync();
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => {});
      handle = undefined;
    }
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  } finally {
    if (handle) {
      await handle.close();
    }
  }

  try {
    await fs.rename(tempPath, filePath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EEXIST' || code === 'EBUSY') {
      try {
        await fs.unlink(filePath);
      } catch (unlinkErr) {
        if ((unlinkErr as NodeJS.ErrnoException).code !== 'ENOENT') {
          await fs.rm(tempPath, { force: true }).catch(() => {});
          throw error;
        }
      }
      try {
        await fs.rename(tempPath, filePath);
        return;
      } catch (retryError) {
        await fs.rm(tempPath, { force: true }).catch(() => {});
        throw retryError;
      }
    }
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  const content = `${JSON.stringify(value, null, 2)}\n`;
  await atomicWriteFile(filePath, content);
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const normalized = raw.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\n');
    return JSON.parse(normalized) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function resolveSampleFrameAbsolutePath(
  rootFolder: string,
  formatSlug: string,
  relativePath: string | undefined
): string | undefined {
  if (!relativePath || !relativePath.trim() || relativePath.includes('\0')) {
    return undefined;
  }
  const trimmed = relativePath.trim();
  if (path.isAbsolute(trimmed) || /^[a-zA-Z]:[\\/]/.test(trimmed)) {
    return undefined;
  }
  const formatDir = getFormatDir(rootFolder, formatSlug);
  const resolvedRoot = path.resolve(rootFolder);
  const candidate = path.resolve(resolvedRoot, trimmed.replace(/[\\/]+/g, path.sep));
  if (!isInsideDir(formatDir, candidate)) {
    return undefined;
  }
  return candidate;
}

function normalizeBlueprintForSave(
  blueprint: VideoFormatBlueprint,
  safeSlug: string
): VideoFormatBlueprint {
  const category: FormatCategory = VALID_CATEGORIES.includes(blueprint.category)
    ? blueprint.category
    : 'custom';

  const now = new Date().toISOString();
  const scenes: FormatSceneTemplate[] = (Array.isArray(blueprint.scenes) ? blueprint.scenes : [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((scene, idx) => {
      const takeHint: TakeType = VALID_TAKES.includes(scene.takeHint) ? scene.takeHint : 'frente';
      const suggestedVeoDuration: VideoDuration = scene.suggestedVeoDuration === 8 ? 8 : 6;
      const targetDurationSec =
        Number.isFinite(scene.targetDurationSec) && scene.targetDurationSec > 0
          ? Math.round(scene.targetDurationSec * 100) / 100
          : 2.0;

      const cleaned: FormatSceneTemplate = {
        id: scene.id?.trim() || `${safeSlug}-scene-${String(idx + 1).padStart(2, '0')}`,
        order: idx + 1,
        role: scene.role?.trim() || 'cena',
        title: scene.title?.trim() || `Cena ${String(idx + 1).padStart(2, '0')}`,
        takeHint,
        targetDurationSec,
        suggestedVeoDuration,
        cameraAngle: scene.cameraAngle?.trim() || '',
        settingTemplate: scene.settingTemplate?.trim() || '',
        handsAction: scene.handsAction?.trim() || '',
        motionDescription: scene.motionDescription?.trim() || '',
        imagePromptTemplate: scene.imagePromptTemplate?.trim() || '',
        videoPromptTemplate: scene.videoPromptTemplate?.trim() || '',
      };
      if (scene.sampleFrameRelativePath && scene.sampleFrameRelativePath.trim()) {
        cleaned.sampleFrameRelativePath = toPosixPath(scene.sampleFrameRelativePath.trim());
      }
      return cleaned;
    });

  const computedDuration = scenes.reduce((acc, s) => acc + s.targetDurationSec, 0);
  const totalDurationSec =
    Number.isFinite(blueprint.totalDurationSec) && blueprint.totalDurationSec > 0
      ? Math.round(blueprint.totalDurationSec * 100) / 100
      : Math.round(computedDuration * 100) / 100;

  return {
    schemaVersion: 1,
    slug: safeSlug,
    name: blueprint.name.trim() || safeSlug,
    category,
    description: blueprint.description?.trim() || '',
    sourceVideoName: blueprint.sourceVideoName?.trim() || undefined,
    totalDurationSec,
    cutRhythmSummary: blueprint.cutRhythmSummary?.trim() || '',
    audioStyle: blueprint.audioStyle?.trim() || '',
    scriptSkeleton: blueprint.scriptSkeleton?.trim() || '',
    captionStyle: blueprint.captionStyle?.trim() || '',
    isBuiltin: blueprint.isBuiltin ? true : undefined,
    scenes,
    createdAt: blueprint.createdAt?.trim() || now,
    updatedAt: now,
  };
}

async function hydrateSampleFramePaths(
  rootFolder: string,
  blueprint: VideoFormatBlueprint
): Promise<VideoFormatBlueprint> {
  const scenes: FormatSceneTemplate[] = [];
  for (const scene of blueprint.scenes) {
    const absCandidate = resolveSampleFrameAbsolutePath(
      rootFolder,
      blueprint.slug,
      scene.sampleFrameRelativePath
    );
    const exists = absCandidate ? await fileExists(absCandidate) : false;
    scenes.push({
      ...scene,
      sampleFrameAbsolutePath: exists ? absCandidate : undefined,
    });
  }
  return {
    ...blueprint,
    scenes,
  };
}

export async function ensureFormatsLibrary(rootFolder: string): Promise<void> {
  const formatsDir = getFormatsRootDir(rootFolder);
  await fs.mkdir(formatsDir, { recursive: true });

  const entries = await fs.readdir(formatsDir, { withFileTypes: true });
  let existingCount = 0;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const blueprintPath = path.join(formatsDir, entry.name, BLUEPRINT_FILE);
    if (await fileExists(blueprintPath)) {
      existingCount += 1;
    }
  }

  if (existingCount === 0) {
    for (const builtin of getBuiltinFormats()) {
      const dir = getFormatDir(rootFolder, builtin.slug);
      await fs.mkdir(path.join(dir, FRAMES_DIR), { recursive: true });
      await atomicWriteJson(path.join(dir, BLUEPRINT_FILE), builtin);
    }
  }
}

export async function getFormat(
  rootFolder: string,
  slug: string
): Promise<VideoFormatBlueprint | null> {
  await ensureFormatsLibrary(rootFolder);
  const formatDir = getFormatDir(rootFolder, slug);
  const blueprint = await readJsonFile<VideoFormatBlueprint>(
    path.join(formatDir, BLUEPRINT_FILE)
  );
  if (!blueprint) return null;
  return hydrateSampleFramePaths(rootFolder, blueprint);
}

export async function listFormats(rootFolder: string): Promise<FormatSummary[]> {
  await ensureFormatsLibrary(rootFolder);
  const formatsDir = getFormatsRootDir(rootFolder);
  const entries = await fs.readdir(formatsDir, { withFileTypes: true });
  const summaries: FormatSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    let blueprint: VideoFormatBlueprint | null = null;
    try {
      const dir = getFormatDir(rootFolder, entry.name);
      blueprint = await readJsonFile<VideoFormatBlueprint>(path.join(dir, BLUEPRINT_FILE));
    } catch {
      continue;
    }
    if (!blueprint) continue;

    let thumbnailPath: string | undefined;
    for (const scene of blueprint.scenes) {
      const candidate = resolveSampleFrameAbsolutePath(
        rootFolder,
        blueprint.slug,
        scene.sampleFrameRelativePath
      );
      if (candidate && (await fileExists(candidate))) {
        thumbnailPath = candidate;
        break;
      }
    }

    summaries.push({
      slug: blueprint.slug,
      name: blueprint.name,
      category: blueprint.category,
      description: blueprint.description,
      scenesCount: blueprint.scenes.length,
      totalDurationSec: blueprint.totalDurationSec,
      isBuiltin: blueprint.isBuiltin ? true : undefined,
      thumbnailPath,
      updatedAt: blueprint.updatedAt,
    });
  }

  summaries.sort((a, b) => {
    const timeCmp = b.updatedAt.localeCompare(a.updatedAt);
    if (timeCmp !== 0) return timeCmp;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  return summaries;
}

export async function saveFormat(
  rootFolder: string,
  blueprint: VideoFormatBlueprint
): Promise<VideoFormatBlueprint> {
  await fs.mkdir(getFormatsRootDir(rootFolder), { recursive: true });
  const safeSlug = validateSafeFormatSlug(slugifyFormat(blueprint.slug || blueprint.name));
  const formatDir = getFormatDir(rootFolder, safeSlug);
  await fs.mkdir(path.join(formatDir, FRAMES_DIR), { recursive: true });

  const normalized = normalizeBlueprintForSave(blueprint, safeSlug);
  await atomicWriteJson(path.join(formatDir, BLUEPRINT_FILE), normalized);
  return hydrateSampleFramePaths(rootFolder, normalized);
}

export async function deleteFormat(rootFolder: string, slug: string): Promise<boolean> {
  await ensureFormatsLibrary(rootFolder);
  const formatDir = getFormatDir(rootFolder, slug);
  const existing = await readJsonFile<VideoFormatBlueprint>(
    path.join(formatDir, BLUEPRINT_FILE)
  );
  if (!existing) {
    if (!(await fileExists(formatDir))) {
      return false;
    }
  } else if (existing.isBuiltin) {
    throw new Error('Formatos nativos do ShopFlow não podem ser excluídos.');
  }

  await fs.rm(formatDir, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 100,
  });
  return true;
}

export async function allocateUniqueFormatSlug(
  rootFolder: string,
  name: string
): Promise<string> {
  await ensureFormatsLibrary(rootFolder);
  const baseSlug = slugifyFormat(name);
  const formatsDir = getFormatsRootDir(rootFolder);
  let candidate = baseSlug;
  let counter = 2;
  while (await fileExists(path.join(formatsDir, candidate))) {
    candidate = `${baseSlug}-${counter}`;
    counter += 1;
  }
  return candidate;
}

export function instantiateTemplate(
  template: string,
  vars: { product: string; color: string; fabric: string; extras: string }
): string {
  const product = vars.product.trim();
  const color = vars.color.trim();
  const fabric = vars.fabric.trim();
  const extras = vars.extras.trim();

  let result = template
    .replace(/\{\{\s*PRODUCT\s*\}\}/gi, product)
    .replace(/\{\{\s*COLOR\s*\}\}/gi, color)
    .replace(/\{\{\s*FABRIC\s*\}\}/gi, fabric)
    .replace(/\{\{\s*EXTRAS\s*\}\}/gi, extras);

  // Clean up redundant whitespace or dangling punctuation when optional vars are empty
  result = result
    .replace(/\r?\n/g, ' ')
    .replace(/\s+\./g, '.')
    .replace(/:\s*\./g, '.')
    .replace(/\.{2,}/g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return result;
}
