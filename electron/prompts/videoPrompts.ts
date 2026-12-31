import type {
  ProductProject,
  TakeType,
  VideoDuration,
  VideoPreset,
} from '../../src/shared/types';

export interface VideoPromptInput {
  category: string;
  color: string;
  take: TakeType;
  preset: VideoPreset;
  duration: VideoDuration;
  customAction?: string;
  fabricNotes?: string;
}

const TAKE_LABELS_PT: Record<TakeType, string> = {
  unboxing: 'Unboxing / Zip-lock',
  frente: 'Frente',
  perfil: 'Perfil',
  costas: 'Costas',
  detalhe_cos_bolso: 'Detalhe de Cós / Bolso',
};

const VIDEO_PRESET_LABELS_PT: Record<VideoPreset, string> = {
  unboxing_saquinho: 'Unboxing / Saquinho',
  frente_cos_bolso: 'Frente + Cós/Bolso',
  giro_perfil_frente: 'Giro Perfil → Frente',
  costas_34: 'Costas → 3/4',
  custom: 'Customizado',
};

function cleanText(value: string | undefined): string {
  if (!value) return '';
  return value.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function stripTrailingPeriod(value: string): string {
  return value.replace(/[.!?]+$/g, '').trim();
}

function normalizeDuration(duration: VideoDuration): VideoDuration {
  return duration === 8 ? 8 : 6;
}

function getActionForPreset(
  preset: VideoPreset,
  category: string,
  color: string,
  customAction: string
): string {
  switch (preset) {
    case 'unboxing_saquinho':
      return (
        `In a calm, steady hands-only unboxing motion, her left hand holds the clear frosted zip-lock bag flat and steady on the surface while her right hand smoothly opens the zip closure further and gently lifts and partially unfolds one corner of the ${color} ${category} to show the real fabric texture, drape, and weave in natural daylight. ` +
        `Only forearms and two hands remain in frame; no face, head, or torso ever enters the shot.`
      );

    case 'frente_cos_bolso':
      return (
        `Standing straight toward the camera from the opening frame, she makes a subtle natural weight shift as her right hand gently touches and lightly stretches the waistband to show fit and elasticity, then slides fingers briefly along the pocket opening or front fold of the ${color} ${category} to demonstrate fabric thickness, softness, and drape before returning her hands to a relaxed position beside the hips. ` +
        `The framing stays strictly cropped below the chin from start to finish.`
      );

    case 'giro_perfil_frente':
      return (
        `Starting from the exact side-profile opening frame, she performs one calm, slow, continuous quarter-turn toward a front three-quarter angle so the camera clearly captures the side silhouette, contour, seam alignment, and smooth fabric movement of the ${color} ${category}, then settles gently in a relaxed natural stance with hands slightly away from the garment edge. ` +
        `The framing stays strictly cropped below the chin with zero face or head revealed during the turn.`
      );

    case 'costas_34':
      return (
        `Starting from the exact rear opening frame, she performs one gentle, relaxed slow turn from straight-back view to a soft rear three-quarter angle, letting natural window light catch the back waistband, seams, pocket construction, and natural fall of the ${color} ${category} while her arms hang lightly away from her hips. ` +
        `The framing stays strictly cropped below the back of the neck and shoulders throughout the entire turn.`
      );

    case 'custom': {
      if (customAction) {
        return `${customAction}. Keep all movements calm, realistic, natural-speed, and focused strictly on showcasing the ${color} ${category} while preserving the exact opening framing and keeping the frame completely faceless.`;
      }
      return (
        `Calm, subtle natural presentation movement starting directly from the opening frame: a gentle weight shift and slight natural hand movement along the fabric fold of the ${color} ${category} to showcase texture, drape, and real fit in natural daylight. ` +
        `The framing stays strictly faceless throughout.`
      );
    }
  }
}

export function generateVideoPrompt(input: VideoPromptInput): string {
  const category = cleanText(input.category) || 'garment';
  const color = cleanText(input.color) || 'exact garment color from the opening frame';
  const duration = normalizeDuration(input.duration);
  const customAction = stripTrailingPeriod(cleanText(input.customAction));
  const fabricNotes = stripTrailingPeriod(cleanText(input.fabricNotes));

  const actionBlock = getActionForPreset(input.preset, category, color, customAction);
  const fabricClause = fabricNotes
    ? `Preserve the exact real fabric behavior and construction: ${fabricNotes}.`
    : 'Preserve realistic fabric weight, weave, matte/sheen response, seams, and natural crease physics.';

  const parts = [
    `Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | ${duration}s | Single continuous shot.`,
    `OPENING FRAME: Use the attached approved image as the exact opening frame. Keep the exact same room setting, daylight direction, color grade, camera angle, framing, body proportions, skin tone, and garment unchanged from frame one.`,
    `MOTION: ${actionBlock}`,
    `GARMENT CONSISTENCY: Strictly 1 single color per clip (${color} ${category}). Do not shift color hue, brightness, pattern, stitching, pockets, waistband, or garment length at any point. ${fabricClause}`,
    `CAMERA AND FORMAT: Vertical 9:16 candid handheld smartphone look with minimal natural stabilization drift, real-time speed (no slow-motion, no speed ramps). Single continuous unbroken take — zero cuts, zero transitions, zero scene changes, zero jump cuts, zero zoom jumps.`,
    `AUDIO: Completely silent video. No speech, no dialogue, no voiceover, no narration, no background music, no sound effects, no ambient noise.`,
    `CONSTRAINTS: Strictly faceless throughout the entire ${duration}s clip — never tilt up to show face, head, eyes, or chin. Realistic human anatomy with exactly two hands and natural fingers; no warping, no extra limbs, no text, no captions, no logos, no watermarks.`,
  ];

  return parts.join(' ');
}

export function formatBatchVideoPrompts(project: ProductProject): string {
  const approvedJobs = project.jobs.filter((job) => job.status === 'approved');
  const lines: string[] = [
    `TIKTOK SHOP STUDIO — PROMPTS DE VÍDEO (VEO 3.1)`,
    `Produto: ${project.name}`,
    `Categoria: ${project.category}`,
    `Modelo alvo: Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | Mudo | Plano único | 1 cor por clipe`,
    `Total de takes aprovados: ${approvedJobs.length}`,
    '',
  ];

  if (approvedJobs.length === 0) {
    lines.push('Nenhum frame aprovado ainda. Aprove os frames na aba Revisão para gerar o lote de prompts.');
    return `${lines.join('\n')}\n`;
  }

  approvedJobs.forEach((job, index) => {
    const num = String(index + 1).padStart(2, '0');
    const takeLabel = TAKE_LABELS_PT[job.take] ?? job.take;
    const presetLabel = VIDEO_PRESET_LABELS_PT[job.videoPreset] ?? job.videoPreset;
    const prompt =
      cleanText(job.videoPrompt) ||
      generateVideoPrompt({
        category: project.category,
        color: job.color,
        take: job.take,
        preset: job.videoPreset,
        duration: job.videoDuration,
        customAction: job.videoCustomAction,
        fabricNotes: project.fabricNotes,
      });

    lines.push(`============================================================`);
    lines.push(`[${num}] ${job.color} — ${takeLabel} (${job.videoDuration}s)`);
    lines.push(`Preset: ${presetLabel}`);
    if (job.generatedFramePath) {
      lines.push(`Frame inicial aprovado: ${job.generatedFramePath}`);
    }
    lines.push(`Prompt:`);
    lines.push(prompt);
    lines.push('');
  });

  return `${lines.join('\n').trimEnd()}\n`;
}
