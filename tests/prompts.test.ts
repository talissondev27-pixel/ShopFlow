import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  generateImagePrompt,
  getDefaultSettingDescription,
} from '../electron/prompts/imagePrompts.ts';
import {
  formatBatchVideoPrompts,
  generateVideoPrompt,
} from '../electron/prompts/videoPrompts.ts';
import type {
  GenerationJob,
  ProductProject,
  TakeType,
  VideoDuration,
  VideoPreset,
} from '../src/shared/types.ts';

const ALL_TAKES: readonly TakeType[] = [
  'unboxing',
  'frente',
  'perfil',
  'costas',
  'detalhe_cos_bolso',
];

const ALL_PRESETS: readonly VideoPreset[] = [
  'unboxing_saquinho',
  'frente_cos_bolso',
  'giro_perfil_frente',
  'costas_34',
  'custom',
];

function assertNoTemplateLeaks(text: string): void {
  assert.ok(text.trim().length > 0, 'prompt must not be empty');
  assert.doesNotMatch(text, /\bundefined\b/i, 'prompt must not leak undefined');
  assert.doesNotMatch(text, /\bnull\b/i, 'prompt must not leak null');
  assert.doesNotMatch(text, /\bNaN\b/, 'prompt must not leak NaN');
  assert.doesNotMatch(text, /\[object Object\]/, 'prompt must not leak object coercion');
  assert.doesNotMatch(text, /\s{2,}/, 'prompt must not contain collapsed double spaces');
}

function makeJob(overrides: Partial<GenerationJob> = {}): GenerationJob {
  const take = overrides.take ?? 'frente';
  const color = overrides.color ?? 'Vinho';
  return {
    id: overrides.id ?? `job-${Math.random().toString(16).slice(2, 8)}`,
    projectSlug: 'calca-legging',
    color,
    colorSlug: color.toLowerCase().replace(/\s+/g, '-'),
    take,
    modelAngle: take === 'perfil' ? 'perfil' : take === 'costas' ? 'costas' : 'frente',
    realPhotoPath: '01_fotos_reais/foto-1.jpg',
    prompt: 'EDIT THE FIRST ATTACHED IMAGE: sample',
    status: 'pending',
    attempt: 1,
    maxRetries: 2,
    attempts: [],
    videoPreset: 'frente_cos_bolso',
    videoDuration: 6,
    videoCustomAction: '',
    videoPrompt: '',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('imagePrompts', () => {
  it('returns a non-empty default setting description', () => {
    const setting = getDefaultSettingDescription();
    assert.ok(setting.length > 30);
    assert.match(setting, /daylight/i);
  });

  it('generates valid faceless 9:16 prompts for all 5 takes', () => {
    const takeMarkers: Record<TakeType, RegExp> = {
      unboxing: /UNBOXING|zip-lock/i,
      frente: /FRONT TRY-ON/i,
      perfil: /SIDE PROFILE/i,
      costas: /BACK TRY-ON/i,
      detalhe_cos_bolso: /WAISTBAND AND POCKET DETAIL/i,
    };

    for (const take of ALL_TAKES) {
      const prompt = generateImagePrompt({
        category: 'calça legging',
        color: 'Vinho',
        take,
        fabricNotes: 'tecido suplex grosso sem transparência',
        extraInstructions: 'cós alto duplo',
      });

      assert.ok(
        prompt.startsWith('EDIT THE FIRST ATTACHED IMAGE:'),
        `take "${take}" must start with EDIT THE FIRST ATTACHED IMAGE:`
      );
      assert.match(prompt, /STRICTLY FACELESS/i);
      assert.match(prompt, /NO face, NO head, NO eyes/i);
      assert.match(prompt, /9:16/);
      assert.match(prompt, /Vinho/);
      assert.match(prompt, /calça legging/);
      assert.match(prompt, takeMarkers[take]);
      assert.doesNotMatch(prompt, /CORRECTION FROM PREVIOUS ATTEMPT:/);
      assertNoTemplateLeaks(prompt);
    }
  });

  it('appends retry instruction block when provided and omits when blank', () => {
    const withRetry = generateImagePrompt({
      category: 'calça pantalona',
      color: 'Preto',
      take: 'frente',
      fabricNotes: '',
      extraInstructions: '',
      retryInstruction: '  Keep the true deep black tone.\nDo not show the chin.  ',
      skinTone: 'light olive',
      bodyBuild: 'medium athletic',
    });

    assert.match(
      withRetry,
      /CORRECTION FROM PREVIOUS ATTEMPT: Keep the true deep black tone\. Do not show the chin\.$/
    );
    assert.match(withRetry, /light olive/);
    assert.match(withRetry, /medium athletic/);
    assertNoTemplateLeaks(withRetry);

    const withoutRetry = generateImagePrompt({
      category: '',
      color: '',
      take: 'perfil',
      fabricNotes: '   ',
      extraInstructions: '   ',
      retryInstruction: '   \n  ',
    });
    assert.doesNotMatch(withoutRetry, /CORRECTION FROM PREVIOUS ATTEMPT:/);
    assertNoTemplateLeaks(withoutRetry);
  });
});

describe('videoPrompts', () => {
  it('generates silent single-shot single-color prompts for all 5 presets and both durations', () => {
    const durations: VideoDuration[] = [6, 8];

    for (const preset of ALL_PRESETS) {
      for (const duration of durations) {
        const prompt = generateVideoPrompt({
          category: 'conjunto fitness',
          color: 'Verde Oliva',
          take: 'frente',
          preset,
          duration,
          customAction: preset === 'custom' ? 'lightly smooths the waistband fabric twice' : '',
          fabricNotes: 'ribbed matte knit',
        });

        assert.match(prompt, /Veo 3\.1 - Lite \[Lower Priority\]/);
        assert.match(prompt, new RegExp(`\\| ${duration}s \\|`));
        assert.match(prompt, /Vertical 9:16/);
        assert.match(prompt, /exact opening frame/i);
        assert.match(prompt, /Completely silent video/i);
        assert.match(prompt, /No speech/i);
        assert.match(prompt, /no background music/i);
        assert.match(prompt, /zero cuts, zero transitions/i);
        assert.match(prompt, /Strictly 1 single color per clip \(Verde Oliva conjunto fitness\)/);
        assert.match(prompt, /Strictly faceless throughout/i);
        assert.match(prompt, /ribbed matte knit/);
        if (preset === 'custom') {
          assert.match(prompt, /lightly smooths the waistband fabric twice/);
        }
        assertNoTemplateLeaks(prompt);
      }
    }
  });

  it('handles custom preset cleanly when customAction is empty', () => {
    const prompt = generateVideoPrompt({
      category: 'vestido midi',
      color: 'Bege',
      take: 'frente',
      preset: 'custom',
      duration: 6,
      customAction: '   ',
    });

    assert.match(prompt, /Bege vestido midi/);
    assert.match(prompt, /faceless/i);
    assertNoTemplateLeaks(prompt);
  });

  it('formatBatchVideoPrompts includes only approved jobs', () => {
    const project: ProductProject = {
      schemaVersion: 1,
      slug: 'calca-legging',
      name: 'Calça Legging Suplex',
      category: 'calça legging',
      fabricNotes: 'suplex fosco',
      extraInstructions: '',
      settingDescription: getDefaultSettingDescription(),
      colors: ['Vinho', 'Preto'],
      takes: ['frente', 'perfil', 'costas'],
      photos: [],
      jobs: [
        makeJob({
          id: 'j1',
          color: 'Vinho',
          take: 'frente',
          status: 'approved',
          generatedFramePath: '02_frames_gerados/vinho-frente-v1.png',
          videoPreset: 'frente_cos_bolso',
          videoDuration: 6,
          videoPrompt: 'APPROVED_PROMPT_VINHO_FRENTE',
        }),
        makeJob({
          id: 'j2',
          color: 'Preto',
          take: 'perfil',
          status: 'pending',
          videoPrompt: 'SHOULD_NOT_APPEAR_PENDING',
        }),
        makeJob({
          id: 'j3',
          color: 'Preto',
          take: 'costas',
          status: 'manual_review',
          videoPrompt: 'SHOULD_NOT_APPEAR_REVIEW',
        }),
        makeJob({
          id: 'j4',
          color: 'Vinho',
          take: 'costas',
          status: 'failed',
          videoPrompt: 'SHOULD_NOT_APPEAR_FAILED',
        }),
        makeJob({
          id: 'j5',
          color: 'Preto',
          take: 'frente',
          status: 'approved',
          generatedFramePath: '02_frames_gerados/preto-frente-v2.png',
          videoPreset: 'giro_perfil_frente',
          videoDuration: 8,
          videoPrompt: '', // forces fallback generation
        }),
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const output = formatBatchVideoPrompts(project);
    assert.match(output, /Total de takes aprovados: 2/);
    assert.match(output, /APPROVED_PROMPT_VINHO_FRENTE/);
    assert.match(output, /02_frames_gerados\/preto-frente-v2\.png/);
    assert.match(output, /Veo 3\.1 - Lite \[Lower Priority\] \| Vertical 9:16 \| 8s/);
    assert.doesNotMatch(output, /SHOULD_NOT_APPEAR_PENDING/);
    assert.doesNotMatch(output, /SHOULD_NOT_APPEAR_REVIEW/);
    assert.doesNotMatch(output, /SHOULD_NOT_APPEAR_FAILED/);
    assert.doesNotMatch(output, /\r\n/, 'output must use LF line endings');
  });

  it('formatBatchVideoPrompts handles projects with zero approved jobs', () => {
    const project: ProductProject = {
      schemaVersion: 1,
      slug: 'sem-aprovados',
      name: 'Produto Novo',
      category: 'short',
      fabricNotes: '',
      extraInstructions: '',
      settingDescription: '',
      colors: ['Azul'],
      takes: ['frente'],
      photos: [],
      jobs: [makeJob({ status: 'pending' })],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const output = formatBatchVideoPrompts(project);
    assert.match(output, /Total de takes aprovados: 0/);
    assert.match(output, /Nenhum frame aprovado ainda/);
  });
});
