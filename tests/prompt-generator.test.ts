import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getBuiltinFormats } from '../electron/formats/builtinFormats.ts';
import {
  formatPromptPackText,
  generatePromptPack,
} from '../src/utils/promptGenerator.ts';

describe('promptGenerator (3-reference Flow workflow)', () => {
  it('generates 3 ordered attachments and strict hair/identity lock for worn_by_model clothing scenes', () => {
    const modaFormat = getBuiltinFormats().find((f) => f.slug === 'moda-faceless-multi-cor')!;
    const cards = generatePromptPack({
      format: modaFormat,
      productName: 'blusa cropped canelada',
      colors: ['Preto'],
      fabricNotes: 'ribana grossa fosca',
      extraInstructions: 'manter short branco',
      productPhotoPath: 'C:/tmp/cropped-loira.webp',
      productPhotoMode: 'worn_by_model',
      useBaseModel: true,
      baseModel: {
        name: 'Modelo A',
        notes: 'cabelo castanho escuro',
        skinTone: 'morena clara',
        bodyBuild: 'médio',
        updatedAt: '2027-01-01T00:00:00.000Z',
        angles: {
          frente: {
            angle: 'frente',
            filename: 'frente.png',
            relativePath: '_BASE_MODELO/frente.png',
            absolutePath: 'C:/tmp/frente.png',
            updatedAt: '2027-01-01T00:00:00.000Z',
          },
        },
      },
    });

    assert.equal(cards.length, modaFormat.scenes.length);

    // Unboxing ALSO receives the base model when useBaseModel is enabled (3 references)
    const unboxing = cards[0];
    assert.equal(unboxing.attachments.length, 3);
    assert.equal(unboxing.attachments[0].role, 'scene_frame');
    assert.equal(unboxing.attachments[1].role, 'base_model');
    assert.equal(unboxing.attachments[1].angle, 'frente');
    assert.equal(unboxing.attachments[2].role, 'product');
    assert.match(unboxing.imagePrompt, /STRICT 3-IMAGE REFERENCE ORDER/);

    // Frente is full clothing -> 3 references ([1] frame, [2] base_model, [3] product)
    const frente = cards[1];
    assert.equal(frente.attachments.length, 3);
    assert.equal(frente.attachments[0].role, 'scene_frame');
    assert.equal(frente.attachments[1].role, 'base_model');
    assert.equal(frente.attachments[2].role, 'product');
    assert.match(frente.imagePrompt, /STRICT 3-IMAGE REFERENCE ORDER/);
    assert.match(frente.imagePrompt, /IDENTITY & HAIR LOCK/);
    assert.match(frente.imagePrompt, /blusa cropped canelada/);
    assert.match(frente.imagePrompt, /manter short branco/);
    assert.doesNotMatch(frente.imagePrompt, /\{\{/);
    assert.match(frente.videoPrompt, /Veo 3\.1/);
  });

  it('uses 2 references in POV mode and supports duration override + batch text export', () => {
    const povFormat = getBuiltinFormats().find((f) => f.slug === 'pov-demonstracao-multi-cena')!;
    const cards = generatePromptPack({
      format: povFormat,
      productName: 'pastilha sanitária',
      colors: ['Azul'],
      fabricNotes: 'pastilha efervescente',
      extraInstructions: '',
      productPhotoMode: 'product_only',
      useBaseModel: false,
      durationOverride: { 'azul-pov-scene-01-hook': 8 },
    });

    assert.equal(cards.length, 4);
    assert.equal(cards[0].attachments.length, 2);
    assert.equal(cards[0].suggestedVeoDuration, 8);
    assert.match(cards[0].videoPrompt, /8s/);

    const txt = formatPromptPackText(cards, 'both', {
      formatName: povFormat.name,
      productName: 'pastilha sanitária',
    });
    assert.match(txt, /PROMPT DE IMAGEM/);
    assert.match(txt, /PROMPT DE VÍDEO/);
    assert.match(txt, /\[1\] Frame da cena #1/);
  });

  it('supports per-scene base model override and strips trailing comma before closing paren', () => {
    const modaFormat = getBuiltinFormats().find((f) => f.slug === 'moda-faceless-multi-cor')!;
    const customFormat = {
      ...modaFormat,
      scenes: [
        {
          ...modaFormat.scenes[0],
          id: 'custom-hook',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Holding {{PRODUCT}} ({{FABRIC}}, {{EXTRAS}}).',
        },
      ],
    };

    const cards = generatePromptPack({
      format: customFormat,
      productName: 'cropped',
      colors: ['Preto'],
      fabricNotes: '',
      extraInstructions: '',
      productPhotoMode: 'product_only',
      useBaseModel: true,
      sceneModelOverride: { 'preto-custom-hook': false },
    });

    assert.equal(cards[0].attachments.length, 2);
    assert.match(cards[0].imagePrompt, /STRICT 2-IMAGE REFERENCE ORDER/);
    assert.doesNotMatch(cards[0].videoPrompt, /,\s*\)/);
  });
});
