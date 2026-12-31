import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BaseModelAsset,
  BaseModelMetadata,
  CreateProductInput,
  GenerationJob,
  ModelAngle,
  ProductPhoto,
  ProductProject,
  ProductSummary,
  TakeType,
  VideoDuration,
  VideoPreset,
} from '../../src/shared/types';
import { getFormat, instantiateTemplate } from '../formats/formatStore.ts';
import { generateImagePrompt, getDefaultSettingDescription } from '../prompts/imagePrompts.ts';
import { formatBatchVideoPrompts, generateVideoPrompt } from '../prompts/videoPrompts.ts';

const BASE_MODEL_DIR = '_BASE_MODELO';
const PRODUCTS_DIR = 'produtos';
const REAL_PHOTOS_DIR = '01_fotos_reais';
const GENERATED_FRAMES_DIR = '02_frames_gerados';
const VIDEO_PROMPTS_FILE = '03_prompts_video.txt';
const PROJECT_FILE = 'project.json';
const BASE_MODEL_META_FILE = 'metadata.json';
const SCHEMA_VERSION = 1;

const VALID_ANGLES: readonly ModelAngle[] = ['frente', 'perfil', 'costas'];
const VALID_TAKES: readonly TakeType[] = [
  'unboxing',
  'frente',
  'perfil',
  'costas',
  'detalhe_cos_bolso',
];

const TAKE_TO_ANGLE: Record<TakeType, ModelAngle> = {
  unboxing: 'frente',
  frente: 'frente',
  perfil: 'perfil',
  costas: 'costas',
  detalhe_cos_bolso: 'frente',
};

const TAKE_TO_DEFAULT_PRESET: Record<TakeType, VideoPreset> = {
  unboxing: 'unboxing_saquinho',
  frente: 'frente_cos_bolso',
  perfil: 'giro_perfil_frente',
  costas: 'costas_34',
  detalhe_cos_bolso: 'frente_cos_bolso',
};

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif', '.avif']);

interface StoredBaseModelMetadata {
  name: string;
  notes: string;
  skinTone?: string;
  bodyBuild?: string;
  defaultSetting?: string;
  updatedAt: string;
}

function toPosixPath(value: string): string {
  return value.replace(/\\/g, '/');
}

function normalizeImageExt(sourcePathOrExt: string, fallback = '.png'): string {
  const raw = sourcePathOrExt.includes('.')
    ? path.extname(sourcePathOrExt).toLowerCase()
    : `.${sourcePathOrExt.toLowerCase().replace(/^\./, '')}`;
  if (raw === '.jpeg') return '.jpg';
  if (ALLOWED_IMAGE_EXTS.has(raw)) return raw;
  return fallback;
}

function normalizeBufferExt(ext: string | undefined): string {
  const clean = (ext ?? 'png').toLowerCase().trim().replace(/^\./, '');
  if (clean === 'jpeg') return 'jpg';
  if (clean === 'png' || clean === 'jpg' || clean === 'webp') return clean;
  return 'png';
}

function validateSafeSlug(slug: string): string {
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
    throw new Error(`Identificador de produto inválido: "${slug}".`);
  }
  return trimmed;
}

function clampRetries(value: number | undefined, fallback: number): number {
  const raw = value ?? fallback;
  if (!Number.isFinite(raw)) return 2;
  return Math.max(0, Math.min(5, Math.round(raw)));
}

function normalizeDuration(value: VideoDuration | undefined): VideoDuration {
  return value === 8 ? 8 : 6;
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
      try {
        await handle.close();
      } catch {
        // Ignore close error during failure cleanup.
      }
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

async function copyFileAtomic(sourcePath: string, destPath: string): Promise<void> {
  const buffer = await fs.readFile(sourcePath);
  await atomicWriteFile(destPath, buffer);
}

function getBaseModelDir(rootFolder: string): string {
  return path.join(path.resolve(rootFolder), BASE_MODEL_DIR);
}

function getProductsDir(rootFolder: string): string {
  return path.join(path.resolve(rootFolder), PRODUCTS_DIR);
}

function getProjectDir(rootFolder: string, slug: string): string {
  const safeSlug = validateSafeSlug(slug);
  const productsDir = getProductsDir(rootFolder);
  const projectDir = path.resolve(productsDir, safeSlug);
  if (!isPathInsideWorkspace(productsDir, projectDir) || projectDir === path.resolve(productsDir)) {
    throw new Error(`Acesso negado: slug fora da pasta de produtos (${slug}).`);
  }
  return projectDir;
}

export function slugify(text: string): string {
  const normalized = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized.length > 0 ? normalized : 'item';
}

export function isPathInsideWorkspace(rootFolder: string, targetPath: string): boolean {
  if (!rootFolder || !targetPath) return false;
  if (rootFolder.includes('\0') || targetPath.includes('\0')) return false;

  const resolvedRoot = path.resolve(rootFolder);
  const resolvedTarget = path.resolve(targetPath);

  const rootCmp = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot;
  const targetCmp = process.platform === 'win32' ? resolvedTarget.toLowerCase() : resolvedTarget;

  const relative = path.relative(rootCmp, targetCmp);
  if (relative === '') return true;
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

export async function ensureWorkspaceLayout(rootFolder: string): Promise<void> {
  const resolvedRoot = path.resolve(rootFolder);
  await fs.mkdir(path.join(resolvedRoot, BASE_MODEL_DIR), { recursive: true });
  await fs.mkdir(path.join(resolvedRoot, PRODUCTS_DIR), { recursive: true });
}

export function resolveProjectFilePath(
  rootFolder: string,
  slug: string,
  relativePath: string
): string {
  if (!relativePath || relativePath.includes('\0')) {
    throw new Error('Caminho relativo inválido.');
  }
  const trimmedRel = relativePath.trim();
  if (path.isAbsolute(trimmedRel) || /^[a-zA-Z]:[\\/]/.test(trimmedRel)) {
    throw new Error('Caminho absoluto não permitido dentro do projeto.');
  }

  const projectDir = getProjectDir(rootFolder, slug);
  const normalizedRel = trimmedRel.replace(/[\\/]+/g, path.sep);
  const resolvedTarget = path.resolve(projectDir, normalizedRel);

  if (
    resolvedTarget === projectDir ||
    !isPathInsideWorkspace(projectDir, resolvedTarget) ||
    !isPathInsideWorkspace(rootFolder, resolvedTarget)
  ) {
    throw new Error('Acesso negado: caminho fora da pasta do projeto.');
  }

  return resolvedTarget;
}

async function readStoredBaseModelMeta(baseDir: string): Promise<StoredBaseModelMetadata> {
  const metaPath = path.join(baseDir, BASE_MODEL_META_FILE);
  const existing = await readJsonFile<Partial<StoredBaseModelMetadata>>(metaPath);
  return {
    name: typeof existing?.name === 'string' ? existing.name : 'Modelo Base Faceless',
    notes: typeof existing?.notes === 'string' ? existing.notes : '',
    skinTone: typeof existing?.skinTone === 'string' ? existing.skinTone : '',
    bodyBuild: typeof existing?.bodyBuild === 'string' ? existing.bodyBuild : '',
    defaultSetting: typeof existing?.defaultSetting === 'string' ? existing.defaultSetting : '',
    updatedAt: typeof existing?.updatedAt === 'string' ? existing.updatedAt : new Date().toISOString(),
  };
}

async function removeAngleFiles(baseDir: string, angle: ModelAngle): Promise<void> {
  const entries = await fs.readdir(baseDir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    const stem = path.basename(entry.name, path.extname(entry.name)).toLowerCase();
    if (stem === angle && ALLOWED_IMAGE_EXTS.has(ext)) {
      await fs.rm(path.join(baseDir, entry.name), { force: true });
    }
  }
}

export async function getBaseModel(rootFolder: string): Promise<BaseModelMetadata> {
  await ensureWorkspaceLayout(rootFolder);
  const baseDir = getBaseModelDir(rootFolder);
  const meta = await readStoredBaseModelMeta(baseDir);

  const entries = await fs.readdir(baseDir, { withFileTypes: true });
  const angles: Partial<Record<ModelAngle, BaseModelAsset>> = {};

  // Sort entries so deterministic ordering applies if multiple extensions ever existed.
  const fileEntries = entries
    .filter((entry) => entry.isFile())
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of fileEntries) {
    const ext = path.extname(entry.name).toLowerCase();
    if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;
    const stem = path.basename(entry.name, path.extname(entry.name)).toLowerCase() as ModelAngle;
    if (!VALID_ANGLES.includes(stem)) continue;

    const absolutePath = path.join(baseDir, entry.name);
    const stats = await fs.stat(absolutePath);
    angles[stem] = {
      angle: stem,
      filename: entry.name,
      relativePath: toPosixPath(path.posix.join(BASE_MODEL_DIR, entry.name)),
      absolutePath,
      updatedAt: stats.mtime.toISOString(),
    };
  }

  return {
    name: meta.name,
    notes: meta.notes,
    skinTone: meta.skinTone,
    bodyBuild: meta.bodyBuild,
    defaultSetting: meta.defaultSetting,
    updatedAt: meta.updatedAt,
    angles,
  };
}

export async function saveBaseModelImage(
  rootFolder: string,
  angle: ModelAngle,
  sourcePath: string
): Promise<BaseModelMetadata> {
  if (!VALID_ANGLES.includes(angle)) {
    throw new Error(`Ângulo de modelo inválido: "${angle}".`);
  }
  await ensureWorkspaceLayout(rootFolder);
  const baseDir = getBaseModelDir(rootFolder);
  const ext = normalizeImageExt(sourcePath, '.png');
  const destPath = path.join(baseDir, `${angle}${ext}`);

  // Read source before removing existing angle files in case sourcePath is already inside _BASE_MODELO.
  const buffer = await fs.readFile(sourcePath);
  await removeAngleFiles(baseDir, angle);
  await atomicWriteFile(destPath, buffer);

  const meta = await readStoredBaseModelMeta(baseDir);
  meta.updatedAt = new Date().toISOString();
  await atomicWriteJson(path.join(baseDir, BASE_MODEL_META_FILE), meta);

  return getBaseModel(rootFolder);
}

export async function removeBaseModelImage(
  rootFolder: string,
  angle: ModelAngle
): Promise<BaseModelMetadata> {
  if (!VALID_ANGLES.includes(angle)) {
    throw new Error(`Ângulo de modelo inválido: "${angle}".`);
  }
  await ensureWorkspaceLayout(rootFolder);
  const baseDir = getBaseModelDir(rootFolder);
  await removeAngleFiles(baseDir, angle);

  const meta = await readStoredBaseModelMeta(baseDir);
  meta.updatedAt = new Date().toISOString();
  await atomicWriteJson(path.join(baseDir, BASE_MODEL_META_FILE), meta);

  return getBaseModel(rootFolder);
}

export async function updateBaseModelMetadata(
  rootFolder: string,
  patch: {
    name?: string;
    notes?: string;
    skinTone?: string;
    bodyBuild?: string;
    defaultSetting?: string;
  }
): Promise<BaseModelMetadata> {
  await ensureWorkspaceLayout(rootFolder);
  const baseDir = getBaseModelDir(rootFolder);
  const meta = await readStoredBaseModelMeta(baseDir);

  if (typeof patch.name === 'string') meta.name = patch.name.trim();
  if (typeof patch.notes === 'string') meta.notes = patch.notes.trim();
  if (typeof patch.skinTone === 'string') meta.skinTone = patch.skinTone.trim();
  if (typeof patch.bodyBuild === 'string') meta.bodyBuild = patch.bodyBuild.trim();
  if (typeof patch.defaultSetting === 'string') meta.defaultSetting = patch.defaultSetting.trim();
  meta.updatedAt = new Date().toISOString();

  await atomicWriteJson(path.join(baseDir, BASE_MODEL_META_FILE), meta);
  return getBaseModel(rootFolder);
}

export async function getProduct(
  rootFolder: string,
  slug: string
): Promise<ProductProject | null> {
  const projectDir = getProjectDir(rootFolder, slug);
  return readJsonFile<ProductProject>(path.join(projectDir, PROJECT_FILE));
}

export async function saveProduct(
  rootFolder: string,
  project: ProductProject
): Promise<ProductProject> {
  const projectDir = getProjectDir(rootFolder, project.slug);
  const updated: ProductProject = {
    ...project,
    updatedAt: new Date().toISOString(),
  };
  await atomicWriteJson(path.join(projectDir, PROJECT_FILE), updated);
  return updated;
}

async function findThumbnailAbsolutePath(
  rootFolder: string,
  project: ProductProject
): Promise<string | undefined> {
  const candidates: string[] = [];

  for (const job of project.jobs) {
    if (job.status === 'approved' && job.generatedFramePath) {
      candidates.push(job.generatedFramePath);
    }
  }
  for (const job of project.jobs) {
    if (job.generatedFramePath) {
      candidates.push(job.generatedFramePath);
    }
  }
  for (const photo of project.photos) {
    if (photo.relativePath) {
      candidates.push(photo.relativePath);
    }
  }

  for (const rel of candidates) {
    try {
      const abs = resolveProjectFilePath(rootFolder, project.slug, rel);
      if (await fileExists(abs)) return abs;
    } catch {
      // Skip invalid paths.
    }
  }

  return undefined;
}

export async function listProducts(rootFolder: string): Promise<ProductSummary[]> {
  await ensureWorkspaceLayout(rootFolder);
  const productsDir = getProductsDir(rootFolder);
  const entries = await fs.readdir(productsDir, { withFileTypes: true });
  const summaries: ProductSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    let project: ProductProject | null = null;
    try {
      project = await getProduct(rootFolder, entry.name);
    } catch {
      continue;
    }
    if (!project) continue;

    let approvedJobs = 0;
    let manualReviewJobs = 0;
    let pendingJobs = 0;

    for (const job of project.jobs) {
      if (job.status === 'approved') {
        approvedJobs += 1;
      } else if (job.status === 'manual_review') {
        manualReviewJobs += 1;
      } else if (
        job.status === 'pending' ||
        job.status === 'queued' ||
        job.status === 'retry_scheduled' ||
        job.status === 'generating' ||
        job.status === 'qa_running'
      ) {
        pendingJobs += 1;
      }
    }

    const thumbnailPath = await findThumbnailAbsolutePath(rootFolder, project);
    summaries.push({
      slug: project.slug,
      name: project.name,
      category: project.category,
      colorsCount: project.colors.length,
      takesCount: project.takes.length,
      totalJobs: project.jobs.length,
      approvedJobs,
      manualReviewJobs,
      pendingJobs,
      updatedAt: project.updatedAt,
      thumbnailPath,
    });
  }

  summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return summaries;
}

async function allocateUniqueSlug(rootFolder: string, name: string): Promise<string> {
  const baseSlug = slugify(name);
  const productsDir = getProductsDir(rootFolder);

  let candidate = baseSlug;
  let counter = 2;
  while (await fileExists(path.join(productsDir, candidate))) {
    candidate = `${baseSlug}-${counter}`;
    counter += 1;
  }
  return candidate;
}

function selectRealPhotoForJob(
  photos: ProductPhoto[],
  color: string,
  colorSlug: string,
  takeIndex: number,
  jobIndex: number
): string {
  if (photos.length === 0) return '';

  const matching = photos.filter((photo) => {
    if (!photo.color) return false;
    return (
      photo.color.trim().toLowerCase() === color.trim().toLowerCase() ||
      slugify(photo.color) === colorSlug
    );
  });

  if (matching.length > 0) {
    return matching[takeIndex % matching.length].relativePath;
  }
  return photos[jobIndex % photos.length].relativePath;
}

export async function createProduct(
  rootFolder: string,
  input: CreateProductInput,
  defaults: { maxRetries: number; defaultVideoDuration: VideoDuration }
): Promise<ProductProject> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Informe o nome do produto.');
  }

  const seenColors = new Set<string>();
  const colors: string[] = [];
  for (const rawColor of input.colors) {
    const cleaned = rawColor.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seenColors.has(key)) {
      seenColors.add(key);
      colors.push(cleaned);
    }
  }
  if (colors.length === 0) {
    throw new Error('Adicione pelo menos uma cor para montar a fila.');
  }

  const requestedFormatSlug = input.formatSlug?.trim() || '';
  const loadedFormat = requestedFormatSlug
    ? await getFormat(rootFolder, requestedFormatSlug)
    : null;
  if (requestedFormatSlug && !loadedFormat) {
    throw new Error(`Formato não encontrado na biblioteca: "${requestedFormatSlug}".`);
  }

  const seenTakes = new Set<TakeType>();
  const takes: TakeType[] = [];
  if (loadedFormat) {
    for (const scene of loadedFormat.scenes) {
      if (!VALID_TAKES.includes(scene.takeHint)) continue;
      if (!seenTakes.has(scene.takeHint)) {
        seenTakes.add(scene.takeHint);
        takes.push(scene.takeHint);
      }
    }
  } else {
    for (const take of input.takes) {
      if (!VALID_TAKES.includes(take)) continue;
      if (!seenTakes.has(take)) {
        seenTakes.add(take);
        takes.push(take);
      }
    }
  }
  if (takes.length === 0) {
    throw new Error('Selecione pelo menos um take.');
  }

  await ensureWorkspaceLayout(rootFolder);
  const baseModel = await getBaseModel(rootFolder);
  const slug = await allocateUniqueSlug(rootFolder, name);
  const projectDir = getProjectDir(rootFolder, slug);
  const realPhotosDir = path.join(projectDir, REAL_PHOTOS_DIR);
  const generatedFramesDir = path.join(projectDir, GENERATED_FRAMES_DIR);

  await fs.mkdir(realPhotosDir, { recursive: true });
  await fs.mkdir(generatedFramesDir, { recursive: true });

  const photos: ProductPhoto[] = [];
  for (let i = 0; i < input.photoSourcePaths.length; i += 1) {
    const item = input.photoSourcePaths[i];
    const ext = normalizeImageExt(item.sourcePath, '.jpg');
    const filename = `foto-${i + 1}${ext}`;
    const destPath = path.join(realPhotosDir, filename);
    await copyFileAtomic(item.sourcePath, destPath);

    photos.push({
      id: `photo-${i + 1}-${crypto.randomBytes(4).toString('hex')}`,
      filename,
      relativePath: toPosixPath(path.posix.join(REAL_PHOTOS_DIR, filename)),
      color: item.color?.trim() || undefined,
      label: item.label?.trim() || undefined,
    });
  }

  const now = new Date().toISOString();
  const category = input.category.trim() || 'peça de roupa';
  const fabricNotes = input.fabricNotes.trim();
  const extraInstructions = input.extraInstructions.trim();
  const settingDescription =
    input.settingDescription?.trim() ||
    baseModel.defaultSetting?.trim() ||
    getDefaultSettingDescription();
  const maxRetries = clampRetries(input.maxRetries, defaults.maxRetries);
  const defaultVideoDuration = normalizeDuration(defaults.defaultVideoDuration);

  const jobs: GenerationJob[] = [];
  let jobIndex = 0;

  if (loadedFormat) {
    const orderedScenes = loadedFormat.scenes
      .slice()
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const templateProduct = input.category.trim() || name;

    for (const color of colors) {
      const colorSlug = slugify(color);
      for (let sceneIndex = 0; sceneIndex < orderedScenes.length; sceneIndex += 1) {
        const scene = orderedScenes[sceneIndex];
        const take: TakeType = VALID_TAKES.includes(scene.takeHint) ? scene.takeHint : 'frente';
        const videoPreset = TAKE_TO_DEFAULT_PRESET[take];
        const realPhotoPath = selectRealPhotoForJob(photos, color, colorSlug, sceneIndex, jobIndex);
        const templateVars = {
          product: templateProduct,
          color,
          fabric: fabricNotes,
          extras: extraInstructions,
        };

        const prompt = instantiateTemplate(scene.imagePromptTemplate, templateVars);
        const videoPrompt = instantiateTemplate(scene.videoPromptTemplate, templateVars);

        jobs.push({
          id: `${colorSlug}-${take}-${crypto.randomBytes(4).toString('hex')}`,
          projectSlug: slug,
          color,
          colorSlug,
          take,
          modelAngle: TAKE_TO_ANGLE[take],
          realPhotoPath,
          prompt,
          status: 'pending',
          attempt: 0,
          maxRetries,
          attempts: [],
          videoPreset,
          videoDuration: normalizeDuration(scene.suggestedVeoDuration),
          videoCustomAction: scene.motionDescription ?? '',
          videoPrompt,
          sceneTitle: scene.title,
          sceneOrder: scene.order,
          targetCutDurationSec: scene.targetDurationSec,
          updatedAt: now,
        });

        jobIndex += 1;
      }
    }
  } else {
    for (const color of colors) {
      const colorSlug = slugify(color);
      for (let takeIndex = 0; takeIndex < takes.length; takeIndex += 1) {
        const take = takes[takeIndex];
        const videoPreset = TAKE_TO_DEFAULT_PRESET[take];
        const realPhotoPath = selectRealPhotoForJob(photos, color, colorSlug, takeIndex, jobIndex);

        const prompt = generateImagePrompt({
          category,
          color,
          take,
          fabricNotes,
          extraInstructions,
          settingDescription,
          skinTone: baseModel.skinTone,
          bodyBuild: baseModel.bodyBuild,
        });

        const videoPrompt = generateVideoPrompt({
          category,
          color,
          take,
          preset: videoPreset,
          duration: defaultVideoDuration,
          fabricNotes,
        });

        jobs.push({
          id: `${colorSlug}-${take}-${crypto.randomBytes(4).toString('hex')}`,
          projectSlug: slug,
          color,
          colorSlug,
          take,
          modelAngle: TAKE_TO_ANGLE[take],
          realPhotoPath,
          prompt,
          status: 'pending',
          attempt: 0,
          maxRetries,
          attempts: [],
          videoPreset,
          videoDuration: defaultVideoDuration,
          videoCustomAction: '',
          videoPrompt,
          updatedAt: now,
        });

        jobIndex += 1;
      }
    }
  }

  const project: ProductProject = {
    schemaVersion: SCHEMA_VERSION,
    slug,
    name,
    category,
    fabricNotes,
    extraInstructions,
    settingDescription,
    colors,
    takes,
    photos,
    jobs,
    formatSlug: loadedFormat?.slug,
    formatName: loadedFormat?.name,
    scriptText: loadedFormat
      ? input.scriptText?.trim() || loadedFormat.scriptSkeleton
      : input.scriptText?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };

  await atomicWriteJson(path.join(projectDir, PROJECT_FILE), project);
  return project;
}

export async function deleteProduct(rootFolder: string, slug: string): Promise<boolean> {
  const projectDir = getProjectDir(rootFolder, slug);
  if (!(await fileExists(projectDir))) {
    return false;
  }
  await fs.rm(projectDir, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 100,
  });
  return true;
}

export async function saveGeneratedFrameBuffer(
  rootFolder: string,
  slug: string,
  jobId: string,
  buffer: Buffer,
  ext = 'png'
): Promise<{ project: ProductProject; frameRelativePath: string; frameAbsolutePath: string }> {
  const project = await getProduct(rootFolder, slug);
  if (!project) {
    throw new Error(`Produto não encontrado: "${slug}".`);
  }

  const job = project.jobs.find((item) => item.id === jobId);
  if (!job) {
    throw new Error(`Job não encontrado: "${jobId}".`);
  }

  const nextAttempt = job.attempt + 1;
  const cleanExt = normalizeBufferExt(ext);
  const filename = `${job.colorSlug}-${job.take}-v${nextAttempt}.${cleanExt}`;
  const frameRelativePath = toPosixPath(path.posix.join(GENERATED_FRAMES_DIR, filename));
  const frameAbsolutePath = resolveProjectFilePath(rootFolder, slug, frameRelativePath);

  await atomicWriteFile(frameAbsolutePath, buffer);

  job.attempt = nextAttempt;
  job.generatedFramePath = frameRelativePath;
  job.qaResult = undefined;
  job.manualOverride = undefined;
  job.lastError = undefined;
  job.updatedAt = new Date().toISOString();

  const savedProject = await saveProduct(rootFolder, project);
  return { project: savedProject, frameRelativePath, frameAbsolutePath };
}

export async function saveManualFrame(
  rootFolder: string,
  slug: string,
  jobId: string,
  sourcePath: string
): Promise<{ project: ProductProject; frameRelativePath: string; frameAbsolutePath: string }> {
  const buffer = await fs.readFile(sourcePath);
  const ext = normalizeImageExt(sourcePath, '.png').replace(/^\./, '');
  return saveGeneratedFrameBuffer(rootFolder, slug, jobId, buffer, ext);
}

export async function exportVideoPromptsTxt(
  rootFolder: string,
  slug: string
): Promise<{ filePath: string; content: string }> {
  const project = await getProduct(rootFolder, slug);
  if (!project) {
    throw new Error(`Produto não encontrado: "${slug}".`);
  }

  const content = formatBatchVideoPrompts(project).replace(/\r?\n/g, '\n');
  const finalContent = content.endsWith('\n') ? content : `${content}\n`;
  const filePath = resolveProjectFilePath(rootFolder, slug, VIDEO_PROMPTS_FILE);
  await atomicWriteFile(filePath, finalContent);

  return { filePath, content: finalContent };
}
