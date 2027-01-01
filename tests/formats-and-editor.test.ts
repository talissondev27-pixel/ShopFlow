import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getBuiltinFormats } from '../electron/formats/builtinFormats.ts';
import {
  deleteFormat,
  ensureFormatsLibrary,
  getFormat,
  instantiateTemplate,
  listFormats,
  saveFormat,
} from '../electron/formats/formatStore.ts';
import {
  buildCaptionsAss,
  buildKeptSegments,
  chunkCaptionWords,
  escapeAssText,
  fmtAssTime,
  hexToAssBgr,
  parseSilenceDetectOutput,
} from '../electron/editor/autoEditor.ts';
import { createProduct } from '../electron/store/workspace.ts';

describe('formats library & templates', () => {
  it('provides 4 builtin formats with reusable placeholders', () => {
    const builtins = getBuiltinFormats();
    assert.equal(builtins.length, 4);
    const slugs = builtins.map((f) => f.slug);
    assert.ok(slugs.includes('pov-demonstracao-multi-cena'));
    assert.ok(slugs.includes('moda-faceless-multi-cor'));
    assert.ok(slugs.includes('espelho-faceless-continuo'));
    assert.ok(slugs.includes('espelho-1-take-giro-8s'));

    for (const fmt of builtins) {
      assert.ok(fmt.scenes.length >= 1);
      for (const scene of fmt.scenes) {
        assert.match(scene.imagePromptTemplate, /\{\{PRODUCT\}\}/);
      }
    }
  });

  it('instantiates placeholders cleanly without leaking braces', () => {
    const out = instantiateTemplate(
      'Show {{PRODUCT}} in {{COLOR}}, fabric: {{FABRIC}}. Notes: {{EXTRAS}}',
      {
        product: 'legging cintura alta',
        color: 'vinho',
        fabric: 'suplex fosco',
        extras: 'sem transparência',
      }
    );
    assert.equal(
      out,
      'Show legging cintura alta in vinho, fabric: suplex fosco. Notes: sem transparência'
    );
  });

  it('seeds builtins, prevents deleting builtins, supports custom CRUD and format-driven products', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'shopflow-formats-'));
    try {
      await ensureFormatsLibrary(tmpRoot);
      const initial = await listFormats(tmpRoot);
      assert.equal(initial.length, 4);

      await assert.rejects(
        () => deleteFormat(tmpRoot, 'moda-faceless-multi-cor'),
        /padrão|builtin|não pode/i
      );

      const custom = await saveFormat(tmpRoot, {
        schemaVersion: 1,
        slug: 'meu-formato-teste',
        name: 'Meu Formato Teste',
        category: 'pov_produto',
        description: 'Teste unitário',
        totalDurationSec: 6,
        cutRhythmSummary: '2 takes de 3s',
        audioStyle: 'TTS PT-BR',
        scriptSkeleton: 'Hook -> CTA',
        captionStyle: 'Negrito centralizado',
        scenes: [
          {
            id: 's1',
            order: 1,
            role: 'hook',
            title: 'Hook Produto',
            takeHint: 'unboxing',
            targetDurationSec: 3,
            suggestedVeoDuration: 6,
            cameraAngle: 'POV close-up',
            settingTemplate: 'bright counter',
            handsAction: 'holds product',
            motionDescription: 'slight lift toward camera',
            imagePromptTemplate: 'Hold {{PRODUCT}} in {{COLOR}} ({{FABRIC}}). {{EXTRAS}}',
            videoPromptTemplate: 'Animate {{PRODUCT}} in {{COLOR}} silently.',
          },
        ],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      assert.equal(custom.slug, 'meu-formato-teste');
      const loaded = await getFormat(tmpRoot, 'meu-formato-teste');
      assert.ok(loaded);
      assert.equal(loaded.scenes.length, 1);

      const photoSrc = path.join(tmpRoot, 'src-photo.png');
      await fs.writeFile(photoSrc, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

      const project = await createProduct(
        tmpRoot,
        {
          name: 'Calça Teste',
          category: 'calça legging',
          fabricNotes: 'canelado',
          extraInstructions: 'sem texto',
          colors: ['Preto', 'Vinho'],
          takes: [],
          photoSourcePaths: [{ sourcePath: photoSrc }],
          formatSlug: 'moda-faceless-multi-cor',
          scriptText: 'Olha essa calça!',
        },
        { maxRetries: 2, defaultVideoDuration: 6 }
      );

      assert.equal(project.formatSlug, 'moda-faceless-multi-cor');
      assert.equal(project.scriptText, 'Olha essa calça!');
      assert.equal(project.jobs.length, 10); // 2 colors × 5 scenes
      assert.ok(project.jobs[0].targetCutDurationSec && project.jobs[0].targetCutDurationSec > 0);
      assert.ok(project.jobs[0].sceneTitle);

      const deleted = await deleteFormat(tmpRoot, 'meu-formato-teste');
      assert.equal(deleted, true);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('autoEditor helpers', () => {
  it('parses FFmpeg silencedetect stderr and builds kept segments', () => {
    const stderr = [
      '[silencedetect @ 000] silence_start: 1.0',
      '[silencedetect @ 000] silence_end: 2.0 | silence_duration: 1.0',
      '[silencedetect @ 000] silence_start: 4.5',
    ].join('\r\n');
    const silences = parseSilenceDetectOutput(stderr, 6.0);
    assert.deepEqual(silences, [
      [1.0, 2.0],
      [4.5, 6.0],
    ]);

    const kept = buildKeptSegments(silences, 6.0);
    assert.equal(kept.length, 2);
    assert.ok(kept[0][0] === 0 && kept[0][1] >= 1.0 && kept[0][1] <= 1.2);
    assert.ok(kept[1][0] >= 1.8 && kept[1][0] <= 2.0 && kept[1][1] >= 4.5 && kept[1][1] <= 4.7);
  });

  it('converts colors, formats ASS times, escapes braces, and builds ASS captions', () => {
    assert.equal(hexToAssBgr('#FF00AA'), '&H00AA00FF');
    assert.equal(fmtAssTime(65.25), '0:01:05.25');
    assert.equal(escapeAssText('a {b}\nc'), 'a \\{b\\}\nc');

    const chunks = chunkCaptionWords(['Olha', 'essa', 'calça', 'perfeita', 'demais'], 3);
    assert.equal(chunks.length, 2);

    const ass = buildCaptionsAss(
      {
        enabled: true,
        scriptText: 'Olha essa peça linda que chegou hoje',
        fontSize: 64,
        textColor: '#FFFFFF',
        outlineColor: '#000000',
        highlightColor: '#F43F5E',
        position: 'bottom',
        wordsPerChunk: 3,
      },
      6
    );
    assert.match(ass, /\[Script Info\]/);
    assert.match(ass, /PlayResX: 1080/);
    assert.match(ass, /Dialogue:/);
    assert.doesNotMatch(ass, /\r\n/);
  });
});
