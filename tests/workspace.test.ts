import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  createProduct,
  deleteProduct,
  ensureWorkspaceLayout,
  exportVideoPromptsTxt,
  getBaseModel,
  getProduct,
  isPathInsideWorkspace,
  listProducts,
  removeBaseModelImage,
  resolveProjectFilePath,
  saveBaseModelImage,
  saveGeneratedFrameBuffer,
  saveProduct,
  slugify,
} from '../electron/store/workspace.ts';

async function withTempWorkspace(run: (rootDir: string, fixturesDir: string) => Promise<void>): Promise<void> {
  const baseTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'shopflow-ws-test-'));
  const rootDir = path.join(baseTmp, 'workspace');
  const fixturesDir = path.join(baseTmp, 'fixtures');
  await fs.mkdir(fixturesDir, { recursive: true });
  try {
    await run(rootDir, fixturesDir);
  } finally {
    await fs.rm(baseTmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
}

async function createSampleImage(dir: string, filename: string, content: string): Promise<string> {
  const filePath = path.join(dir, filename);
  await fs.writeFile(filePath, Buffer.from(content, 'utf8'));
  return filePath;
}

describe('workspace helpers', () => {
  it('slugify normalizes accents, spaces, punctuation, and empty input', () => {
    assert.equal(slugify('Calça Legging Cós Alto!'), 'calca-legging-cos-alto');
    assert.equal(slugify('  Verde   Oliva / 2026  '), 'verde-oliva-2026');
    assert.equal(slugify('___'), 'item');
    assert.equal(slugify(''), 'item');
  });

  it('isPathInsideWorkspace guards boundaries and rejects traversal', () => {
    const root = path.resolve(os.tmpdir(), 'shopflow-root-check');
    assert.equal(isPathInsideWorkspace(root, root), true);
    assert.equal(isPathInsideWorkspace(root, path.join(root, '_BASE_MODELO', 'frente.png')), true);
    assert.equal(isPathInsideWorkspace(root, path.join(root, '..', 'outside.txt')), false);
    assert.equal(isPathInsideWorkspace(root, path.join(root + '-sibling', 'file.png')), false);
    assert.equal(isPathInsideWorkspace(root, `${root}\0bad`), false);
    assert.equal(isPathInsideWorkspace('', path.join(root, 'a.png')), false);
  });

  it('ensureWorkspaceLayout creates _BASE_MODELO and produtos folders', async () => {
    await withTempWorkspace(async (rootDir) => {
      await ensureWorkspaceLayout(rootDir);
      const baseStat = await fs.stat(path.join(rootDir, '_BASE_MODELO'));
      const prodStat = await fs.stat(path.join(rootDir, 'produtos'));
      assert.equal(baseStat.isDirectory(), true);
      assert.equal(prodStat.isDirectory(), true);
    });
  });

  it('saves, replaces extension, and removes base model images', async () => {
    await withTempWorkspace(async (rootDir, fixturesDir) => {
      const pngSrc = await createSampleImage(fixturesDir, 'model-front.png', 'png-data');
      const jpgSrc = await createSampleImage(fixturesDir, 'model-front.jpeg', 'jpg-data');

      const savedPng = await saveBaseModelImage(rootDir, 'frente', pngSrc);
      assert.equal(savedPng.angles.frente?.filename, 'frente.png');
      assert.equal(savedPng.angles.frente?.relativePath, '_BASE_MODELO/frente.png');

      // Replacing with .jpeg should normalize to .jpg and remove old .png
      const savedJpg = await saveBaseModelImage(rootDir, 'frente', jpgSrc);
      assert.equal(savedJpg.angles.frente?.filename, 'frente.jpg');
      await assert.rejects(() => fs.access(path.join(rootDir, '_BASE_MODELO', 'frente.png')));

      const afterRemove = await removeBaseModelImage(rootDir, 'frente');
      assert.equal(afterRemove.angles.frente, undefined);
      const loaded = await getBaseModel(rootDir);
      assert.equal(loaded.angles.frente, undefined);
    });
  });

  it('creates product with 2 colors × 3 takes = 6 jobs and manages generated frames', async () => {
    await withTempWorkspace(async (rootDir, fixturesDir) => {
      const vinhoPhoto = await createSampleImage(fixturesDir, 'vinho.jpg', 'vinho-img');
      const pretoPhoto = await createSampleImage(fixturesDir, 'preto.png', 'preto-img');

      const project = await createProduct(
        rootDir,
        {
          name: 'Calça Legging Suplex',
          category: 'calça legging',
          fabricNotes: 'suplex fosco',
          extraInstructions: 'cós alto',
          colors: ['Vinho', 'Preto'],
          takes: ['unboxing', 'frente', 'costas'],
          photoSourcePaths: [
            { sourcePath: vinhoPhoto, color: 'Vinho', label: 'Frente vinho' },
            { sourcePath: pretoPhoto, color: 'Preto', label: 'Frente preto' },
          ],
        },
        { maxRetries: 2, defaultVideoDuration: 6 }
      );

      assert.equal(project.slug, 'calca-legging-suplex');
      assert.equal(project.photos.length, 2);
      assert.equal(project.jobs.length, 6);

      const vinhoJobs = project.jobs.filter((j) => j.color === 'Vinho');
      const pretoJobs = project.jobs.filter((j) => j.color === 'Preto');
      assert.equal(vinhoJobs.length, 3);
      assert.equal(pretoJobs.length, 3);
      assert.ok(vinhoJobs.every((j) => j.realPhotoPath === '01_fotos_reais/foto-1.jpg'));
      assert.ok(pretoJobs.every((j) => j.realPhotoPath === '01_fotos_reais/foto-2.png'));
      assert.ok(project.jobs.every((j) => j.prompt.startsWith('EDIT THE FIRST ATTACHED IMAGE:')));

      // Save generated frame v1 and v2 on the first job
      const targetJob = project.jobs[0];
      const gen1 = await saveGeneratedFrameBuffer(
        rootDir,
        project.slug,
        targetJob.id,
        Buffer.from('frame-v1'),
        'png'
      );
      assert.equal(
        gen1.frameRelativePath,
        `02_frames_gerados/${targetJob.colorSlug}-${targetJob.take}-v1.png`
      );
      const updatedJob1 = gen1.project.jobs.find((j) => j.id === targetJob.id)!;
      assert.equal(updatedJob1.attempt, 1);
      assert.equal(await fs.readFile(gen1.frameAbsolutePath, 'utf8'), 'frame-v1');

      const gen2 = await saveGeneratedFrameBuffer(
        rootDir,
        project.slug,
        targetJob.id,
        Buffer.from('frame-v2'),
        'jpeg'
      );
      assert.equal(
        gen2.frameRelativePath,
        `02_frames_gerados/${targetJob.colorSlug}-${targetJob.take}-v2.jpg`
      );
      const updatedJob2 = gen2.project.jobs.find((j) => j.id === targetJob.id)!;
      assert.equal(updatedJob2.attempt, 2);
      assert.equal(updatedJob2.generatedFramePath, gen2.frameRelativePath);

      // Approve only one job and export video prompts txt
      updatedJob2.status = 'approved';
      await saveProduct(rootDir, gen2.project);

      const exported = await exportVideoPromptsTxt(rootDir, project.slug);
      assert.equal(path.basename(exported.filePath), '03_prompts_video.txt');
      assert.match(exported.content, /Total de takes aprovados: 1/);
      assert.match(exported.content, new RegExp(gen2.frameRelativePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.doesNotMatch(exported.content, /\r\n/, 'exported txt must use LF line endings');

      const diskTxt = await fs.readFile(exported.filePath, 'utf8');
      assert.equal(diskTxt, exported.content);

      // Summary & deletion
      const summaries = await listProducts(rootDir);
      assert.equal(summaries.length, 1);
      assert.equal(summaries[0].totalJobs, 6);
      assert.equal(summaries[0].approvedJobs, 1);
      assert.equal(summaries[0].thumbnailPath, gen2.frameAbsolutePath);

      assert.equal(await deleteProduct(rootDir, project.slug), true);
      assert.equal(await getProduct(rootDir, project.slug), null);
    });
  });

  it('resolveProjectFilePath blocks path traversal and absolute paths', async () => {
    await withTempWorkspace(async (rootDir) => {
      await ensureWorkspaceLayout(rootDir);

      const valid = resolveProjectFilePath(rootDir, 'meu-produto', '02_frames_gerados/a-v1.png');
      assert.equal(isPathInsideWorkspace(rootDir, valid), true);

      assert.throws(() => resolveProjectFilePath(rootDir, 'meu-produto', '../outro/project.json'));
      assert.throws(() => resolveProjectFilePath(rootDir, 'meu-produto', '../../etc/passwd'));
      assert.throws(() => resolveProjectFilePath(rootDir, '../escape', 'project.json'));
      assert.throws(() => resolveProjectFilePath(rootDir, 'meu-produto', path.resolve(rootDir, 'abs.png')));
      assert.throws(() => resolveProjectFilePath(rootDir, 'meu-produto', 'C:\\Windows\\System32\\cmd.exe'));
      assert.throws(() => resolveProjectFilePath(rootDir, 'meu-produto', 'bad\0path.png'));
    });
  });
});
