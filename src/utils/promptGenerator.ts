import type {
  BaseModelMetadata,
  FormatSceneTemplate,
  ModelAngle,
  VideoDuration,
  VideoFormatBlueprint,
} from '../shared/types.ts';
import { TAKE_TO_MODEL_ANGLE } from '../shared/types.ts';

export type ProductPhotoMode = 'product_only' | 'worn_by_model';

export interface PromptGeneratorAttachment {
  index: number; // 1, 2, 3
  role: 'scene_frame' | 'base_model' | 'product';
  label: string;
  hint: string;
  angle?: ModelAngle;
  absolutePath?: string;
  sceneId?: string;
}

export interface GeneratedScenePromptCard {
  id: string;
  sceneId: string;
  order: number;
  title: string;
  role: string;
  color: string;
  modelAngle?: ModelAngle;
  targetCutDurationSec: number;
  suggestedVeoDuration: VideoDuration;
  attachments: PromptGeneratorAttachment[];
  imagePrompt: string;
  videoPrompt: string;
}

export interface GeneratePromptPackInput {
  format: VideoFormatBlueprint;
  productName: string;
  colors: string[];
  fabricNotes: string;
  extraInstructions: string;
  productPhotoPath?: string;
  productPhotoMode: ProductPhotoMode;
  useBaseModel: boolean;
  baseModel?: BaseModelMetadata | null;
  customModelPhotoPath?: string;
  durationOverride?: Record<string, VideoDuration>;
}

function clean(value: string | undefined): string {
  if (!value) return '';
  return value.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function replaceVars(
  template: string,
  vars: { product: string; color: string; fabric: string; extras: string }
): string {
  return template
    .replace(/\{\{\s*PRODUCT\s*\}\}/gi, vars.product)
    .replace(/\{\{\s*COLOR\s*\}\}/gi, vars.color)
    .replace(/\{\{\s*FABRIC\s*\}\}/gi, vars.fabric || 'match exact fabric texture from product photo')
    .replace(/\{\{\s*EXTRAS\s*\}\}/gi, vars.extras ? `Specific instructions: ${vars.extras}.` : '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isHandsOnlyScene(scene: FormatSceneTemplate): boolean {
  return scene.takeHint === 'unboxing' || /hands?-only|mãos|unboxing|pov/i.test(`${scene.role} ${scene.title} ${scene.cameraAngle}`);
}

export function buildImagePromptForScene(params: {
  scene: FormatSceneTemplate;
  productName: string;
  color: string;
  fabricNotes: string;
  extraInstructions: string;
  productPhotoMode: ProductPhotoMode;
  useBaseModel: boolean;
  baseModel?: BaseModelMetadata | null;
}): string {
  const {
    scene,
    productName,
    color,
    fabricNotes,
    extraInstructions,
    productPhotoMode,
    useBaseModel,
    baseModel,
  } = params;

  const product = clean(productName) || 'product';
  const colorLabel = clean(color) || 'exact color shown in the product photo';
  const fabric = clean(fabricNotes);
  const extras = clean(extraInstructions);
  const modelTone = clean(baseModel?.skinTone);
  const modelBuild = clean(baseModel?.bodyBuild);
  const modelNotes = clean(baseModel?.notes);

  const includeModel = useBaseModel && !isHandsOnlyScene(scene);

  const roleHeader = includeModel
    ? `STRICT 3-IMAGE REFERENCE ORDER — ` +
      `FIRST IMAGE (POSE & CAMERA REFERENCE): Copy ONLY the exact camera angle, framing, body pose, hand placement, and shot composition from the FIRST attached image (ignore the person, clothes, logos, text, and exact brand details in the first image). ` +
      `SECOND IMAGE (BASE MODEL IDENTITY & SETTING): Use the SECOND attached image as the ONLY source for the person — preserve her exact body proportions, skin tone${modelTone ? ` (${modelTone})` : ''}${modelBuild ? `, ${modelBuild}` : ''}, hair color, hair length, hairstyle, lower-body outfit, shoes, room background, and natural lighting${modelNotes ? ` (${modelNotes})` : ''}. ` +
      (productPhotoMode === 'worn_by_model'
        ? `THIRD IMAGE (GARMENT-ONLY PRODUCT REFERENCE — WORN BY ANOTHER PERSON): Extract STRICTLY the ${colorLabel} ${product} from the THIRD attached image (exact cut, color shade, fabric weave, neckline, straps/sleeves, hem, print, seams, and pockets). CRITICAL IDENTITY & HAIR LOCK: COMPLETELY IGNORE and DO NOT copy the hair color (e.g. blonde/brunette), hairstyle, face, skin tone, body shape, jewelry, lower-body clothing, or background of the person wearing it in the third image.`
        : `THIRD IMAGE (STANDALONE PRODUCT REFERENCE): Place/dress the model in the exact ${colorLabel} ${product} shown in the THIRD attached image with 100% fidelity to color shade, fabric weave, cut, neckline, straps/sleeves, hem, print, seams, and pockets.`)
    : `STRICT 2-IMAGE REFERENCE ORDER — ` +
      `FIRST IMAGE (POSE & CAMERA REFERENCE): Copy ONLY the exact camera angle, framing, hand placement, composition, and action staging from the FIRST attached image (ignore any brand text, labels, logos, or original product shown in the first image). ` +
      (productPhotoMode === 'worn_by_model'
        ? `SECOND IMAGE (PRODUCT-ONLY REFERENCE — WORN BY ANOTHER PERSON): Extract STRICTLY the ${colorLabel} ${product} from the SECOND attached image (exact color, fabric, texture, cut, seams, and details). IGNORE the other person's face, hair, skin tone, jewelry, and background.`
        : `SECOND IMAGE (EXACT PRODUCT REFERENCE): Feature strictly the exact ${colorLabel} ${product} from the SECOND attached image with 100% fidelity to shape, packaging, color shade, material texture, finish, and details.`);

  const sceneBody = replaceVars(scene.imagePromptTemplate, {
    product,
    color: colorLabel,
    fabric,
    extras,
  });

  const extraClause = extras ? `EXTRA INSTRUCTIONS (HIGH PRIORITY): ${extras}.` : '';
  const locks =
    `REALISM & HARD CONSTRAINTS: Vertical 9:16 candid raw iPhone photo, authentic soft natural daylight, realistic shadows, real skin texture with visible pores, slight lens grain, no beauty filter, no AI glow. ` +
    `Strictly faceless framing (NO face, NO head, NO eyes, NO nose, NO mouth, NO looking at lens). ` +
    `Realistic human anatomy with strictly two arms and two hands (five natural fingers each). ` +
    `No readable text, no gibberish labels, no watermarks, no brand logos, no graphic overlays, no extra garments, no floating objects.`;

  return [roleHeader, `SCENE DIRECTION: ${sceneBody}`, extraClause, locks]
    .filter((p) => p.length > 0)
    .join(' ');
}

export function buildVideoPromptForScene(params: {
  scene: FormatSceneTemplate;
  productName: string;
  color: string;
  fabricNotes: string;
  extraInstructions: string;
  duration: VideoDuration;
}): string {
  const { scene, productName, color, fabricNotes, extraInstructions, duration } = params;
  const product = clean(productName) || 'product';
  const colorLabel = clean(color) || 'exact color shown in the opening frame';
  const fabric = clean(fabricNotes);
  const extras = clean(extraInstructions);

  const base = replaceVars(scene.videoPromptTemplate, {
    product,
    color: colorLabel,
    fabric,
    extras,
  });

  const normalizedDuration = base.replace(/\|\s*(?:6|8)s\s*\|/i, `| ${duration}s |`);
  const hasVeoHeader = /Veo 3\.1/i.test(normalizedDuration);
  const core = hasVeoHeader
    ? normalizedDuration
    : `Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | ${duration}s | Single continuous shot. OPENING FRAME: Use the attached generated image as the exact opening frame. ${normalizedDuration}`;

  return `${core} (Target edit cut: ${scene.targetDurationSec.toFixed(1)}s from this ${duration}s clip.)`;
}

export function generatePromptPack(input: GeneratePromptPackInput): GeneratedScenePromptCard[] {
  const colors =
    input.colors.map((c) => clean(c)).filter((c) => c.length > 0).length > 0
      ? input.colors.map((c) => clean(c)).filter((c) => c.length > 0)
      : ['Cor da foto'];

  const sortedScenes = input.format.scenes.slice().sort((a, b) => a.order - b.order);
  const cards: GeneratedScenePromptCard[] = [];

  for (const color of colors) {
    for (const scene of sortedScenes) {
      const includeModel = input.useBaseModel && !isHandsOnlyScene(scene);
      const angle = includeModel ? TAKE_TO_MODEL_ANGLE[scene.takeHint] : undefined;
      const modelAnglePath = includeModel
        ? input.customModelPhotoPath ||
          (angle ? input.baseModel?.angles?.[angle]?.absolutePath : undefined) ||
          input.baseModel?.angles?.frente?.absolutePath
        : undefined;

      const attachments: PromptGeneratorAttachment[] = [
        {
          index: 1,
          role: 'scene_frame',
          label: `Frame da cena #${scene.order}`,
          hint: 'Pose, ângulo e enquadramento',
          absolutePath: scene.sampleFrameAbsolutePath,
          sceneId: scene.id,
        },
      ];

      if (includeModel) {
        attachments.push({
          index: 2,
          role: 'base_model',
          label: angle ? `Modelo Base (${angle})` : 'Modelo Base',
          hint: 'Corpo, pele, cabelo e cenário',
          angle,
          absolutePath: modelAnglePath,
        });
      }

      attachments.push({
        index: attachments.length + 1,
        role: 'product',
        label:
          input.productPhotoMode === 'worn_by_model'
            ? 'Foto do Produto (só a peça!)'
            : 'Foto do Produto',
        hint: 'Cor, tecido, modelagem e detalhes',
        absolutePath: input.productPhotoPath || undefined,
      });

      const id = `${color.toLowerCase().replace(/\s+/g, '-')}-${scene.id}`;
      const duration = input.durationOverride?.[id] ?? scene.suggestedVeoDuration;

      cards.push({
        id,
        sceneId: scene.id,
        order: scene.order,
        title: scene.title,
        role: scene.role,
        color,
        modelAngle: angle,
        targetCutDurationSec: scene.targetDurationSec,
        suggestedVeoDuration: duration,
        attachments,
        imagePrompt: buildImagePromptForScene({
          scene,
          productName: input.productName,
          color,
          fabricNotes: input.fabricNotes,
          extraInstructions: input.extraInstructions,
          productPhotoMode: input.productPhotoMode,
          useBaseModel: input.useBaseModel,
          baseModel: input.baseModel,
        }),
        videoPrompt: buildVideoPromptForScene({
          scene,
          productName: input.productName,
          color,
          fabricNotes: input.fabricNotes,
          extraInstructions: input.extraInstructions,
          duration,
        }),
      });
    }
  }

  return cards;
}

export function formatPromptPackText(
  cards: GeneratedScenePromptCard[],
  mode: 'images' | 'videos' | 'both',
  meta: { formatName: string; productName: string }
): string {
  const header = [
    `=== SHOPFLOW — PACOTE DE PROMPTS (${mode === 'images' ? 'NANO BANANA' : mode === 'videos' ? 'VEO 3.1' : 'IMAGEM + VÍDEO'}) ===`,
    `Formato: ${meta.formatName}`,
    `Produto: ${meta.productName || '(sem nome)'}`,
    `Total de cenas: ${cards.length}`,
    '',
  ];

  const blocks = cards.map((card) => {
    const orderStr = card.attachments.map((a) => `[${a.index}] ${a.label}`).join('  ->  ');
    const lines = [
      `--- #${card.order} ${card.title} | Cor: ${card.color} | Corte sugerido: ${card.targetCutDurationSec.toFixed(1)}s | Veo: ${card.suggestedVeoDuration}s ---`,
      `Anexar no Flow: ${orderStr}`,
    ];
    if (mode === 'images' || mode === 'both') {
      lines.push('', '[PROMPT DE IMAGEM — NANO BANANA]', card.imagePrompt);
    }
    if (mode === 'videos' || mode === 'both') {
      lines.push('', '[PROMPT DE VÍDEO — VEO 3.1 LITE LOWER PRIORITY]', card.videoPrompt);
    }
    return lines.join('\n');
  });

  return [...header, ...blocks].join('\n\n') + '\n';
}
