import type { TakeType } from '../../src/shared/types';

export interface ImagePromptInput {
  category: string;
  color: string;
  take: TakeType;
  fabricNotes: string;
  extraInstructions: string;
  settingDescription?: string;
  retryInstruction?: string;
  skinTone?: string;
  bodyBuild?: string;
}

const DEFAULT_SETTING =
  'Minimal bright Brazilian home bedroom/dressing corner in soft natural morning window daylight coming from the left: matte warm-white plastered wall with subtle texture, pale oak wood laminate flooring, sheer cream linen curtain edge softly out of focus on the left side, clean neutral uncluttered background with no mirrors or readable signs.';

function cleanText(value: string | undefined): string {
  if (!value) return '';
  return value.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function stripTrailingPeriod(value: string): string {
  return value.replace(/[.!?]+$/g, '').trim();
}

export function getDefaultSettingDescription(): string {
  return DEFAULT_SETTING;
}

function getTakeCameraAndPoseBlock(take: TakeType, category: string, color: string): string {
  switch (take) {
    case 'unboxing':
      return (
        `CAMERA POSITION: HIGH 45-DEGREE TABLETOP UNBOXING SHOT: Handheld smartphone camera angled 45 degrees downward over a clean light matte wooden table or neutral countertop inside the exact same room and daylight. ` +
        `STRICTLY FACELESS HANDS-ONLY FRAME: only the forearms and two hands enter the frame from the bottom/sides; no face, no head, no neck, no torso, no eyes. ` +
        `ACTION AND OBJECTS: Centered on the clean surface sits 1 clear frosted translucent zip-lock garment bag, partially unzipped across the top edge revealing 1 neatly folded ${color} ${category}. ` +
        `Her left hand steadies the lower edge of the translucent zip-lock bag flat against the surface; her right hand gently grips and lifts one folded corner of the ${color} ${category} slightly out of the bag opening so the fabric weave, thickness, stitching, and true ${color} tone catch natural window light.`
      );

    case 'frente':
      return (
        `CAMERA POSITION: STRAIGHT-ON FRONT TRY-ON SHOT: Static tripod smartphone camera at waist-to-hip height, straight-on normal lens, vertical 9:16 medium-full framing strictly cropped below the chin (starting at the lower neck/collarbone) down to the ankles/feet. ` +
        `STRICTLY FACELESS: the head, chin tip, face, lips, nose, and eyes are completely cropped outside the top edge of the frame. ` +
        `POSE AND HANDS: The same woman from the first attached image stands facing straight toward the camera in a natural, relaxed everyday posture showing the full front silhouette, cut, rise, length, and drape of the ${color} ${category}. ` +
        `Her right hand rests lightly beside her hip with fingers relaxed near the waistband or pocket edge to emphasize fit without hiding seams; her left arm hangs naturally at her side slightly away from the garment edge.`
      );

    case 'perfil':
      return (
        `CAMERA POSITION: STRAIGHT-ON SIDE PROFILE TRY-ON SHOT: Static tripod smartphone camera at hip height, straight-on normal lens, vertical 9:16 medium-full framing strictly cropped below the chin (collarbone/shoulder level) down to the ankles/feet. ` +
        `STRICTLY FACELESS: zero head, zero face, zero jaw profile, zero hair-face overlap inside the frame. ` +
        `POSE AND HANDS: The same woman from the first attached image stands turned 90 degrees in a crisp side profile, calm natural upright posture showing the side silhouette, contour, rise, drape, side seam, and pocket placement of the ${color} ${category}. ` +
        `Her near arm hangs naturally slightly behind or relaxed beside the hip so the side seam and fabric fall remain fully unobstructed; her far hand stays softly resting forward along her natural stance.`
      );

    case 'costas':
      return (
        `CAMERA POSITION: STRAIGHT-ON BACK TRY-ON SHOT: Static tripod smartphone camera at hip height, straight-on normal lens, vertical 9:16 medium-full framing strictly cropped below the back of the neck/upper shoulders down to the ankles/feet. ` +
        `STRICTLY FACELESS: no head, no face, no turned cheek, no eyes visible anywhere in frame. ` +
        `POSE AND HANDS: The same woman from the first attached image stands facing directly away from the camera in a relaxed natural stance showing the complete rear fit, back waistband, yokes, rear seams, pockets, and hem drape of the ${color} ${category}. ` +
        `Both arms hang naturally slightly away from the hips with hands open and relaxed so neither hand obscures the back construction or contour of the garment.`
      );

    case 'detalhe_cos_bolso':
      return (
        `CAMERA POSITION: CLOSE-UP WAISTBAND AND POCKET DETAIL SHOT: Handheld smartphone camera at waist height, normal lens, close vertical 9:16 framing from the lower chest/ribs down to the mid-thighs. ` +
        `STRICTLY FACELESS: zero head, zero face, zero neck, zero shoulders looking upward. ` +
        `POSE AND HANDS: Close focus on the waistband, stitching, closure/drawstring, pocket opening, and fabric texture of the ${color} ${category}. ` +
        `Her left hand slips the thumb lightly inside the pocket edge (or flattens the pocket fabric smoothly if pocketless) while her right hand gently touches and slightly pulls the waistband or fabric fold to clearly show construction quality, elasticity, seam density, and natural stretch.`
      );
  }
}

export function generateImagePrompt(input: ImagePromptInput): string {
  const category = cleanText(input.category) || 'garment';
  const color = cleanText(input.color) || 'exact color shown in the second reference photo';
  const fabricNotes = stripTrailingPeriod(cleanText(input.fabricNotes));
  const extraInstructions = stripTrailingPeriod(cleanText(input.extraInstructions));
  const setting = stripTrailingPeriod(cleanText(input.settingDescription)) || stripTrailingPeriod(DEFAULT_SETTING);
  const retryInstruction = stripTrailingPeriod(cleanText(input.retryInstruction));
  const skinTone = stripTrailingPeriod(cleanText(input.skinTone));
  const bodyBuild = stripTrailingPeriod(cleanText(input.bodyBuild));

  const introBlock =
    input.take === 'unboxing'
      ? `EDIT THE FIRST ATTACHED IMAGE: use the first attached image as the reference for the room lighting, color grade, natural atmosphere, and skin tone, and use the second attached image as the exact real garment reference (${color} ${category}). Switch to the hands-only unboxing tabletop shot described below while preserving the exact garment color, fabric texture, seams, and details from the second image.`
      : `EDIT THE FIRST ATTACHED IMAGE: keep the exact same faceless base model body proportions, skin tone, hair color, hair length, hair texture, lower-body clothing, lighting, color grade, and neutral setting from the first attached image, and dress her in the exact real garment shown in the second attached image (${color} ${category}). Apply only the garment replacement, framing, and hand pose described below. ` +
        `IDENTITY & HAIR LOCK (CRITICAL): The FIRST attached image is the ONLY reference for the person — keep her exact body, skin tone, hair color/style, lower-body outfit, shoes, and background. The SECOND attached image is STRICTLY A GARMENT-ONLY REFERENCE: extract ONLY the ${color} ${category} (cut, fabric, neckline, straps/sleeves, hem, print, and color). COMPLETELY IGNORE and DO NOT copy any person, hair color (e.g. blonde/brunette), hairstyle, face, skin tone, body shape, jewelry, other clothing, or background from the second attached image.`;

  const cameraPoseBlock = getTakeCameraAndPoseBlock(input.take, category, color);

  const modelDetailParts: string[] = [];
  if (skinTone) modelDetailParts.push(`natural skin tone: ${skinTone}`);
  if (bodyBuild) modelDetailParts.push(`body build matching the base model: ${bodyBuild}`);
  const modelDetailClause =
    modelDetailParts.length > 0 ? `Model consistency: ${modelDetailParts.join('; ')}.` : '';

  const fabricClause = fabricNotes
    ? `Fabric and construction notes: ${fabricNotes}.`
    : 'Match the exact fabric weight, matte/sheen finish, drape, stitching, seams, and texture visible in the second attached garment photo.';

  const garmentFidelityBlock =
    `GARMENT FIDELITY (HIGHEST PRIORITY): Dress/show strictly the ${color} ${category} from the second attached image with 100% fidelity — exact ${color} shade and undertone, exact fabric texture and drape, exact length, cut, waistband/drawstring, neckline, pockets, hems, and topstitching. ${fabricClause} Do not invent prints, stripes, embroidery, zippers, buttons, pockets, logos, or brand tags that are not present in the second reference photo.`;

  const settingBlock = `SETTING AND LIGHTING: ${setting}. Vertical 9:16 smartphone-realistic photo with natural soft side daylight, realistic shadows across fabric folds, authentic depth of field, zero studio flash look.`;

  const extraBlock = extraInstructions ? `ADDITIONAL STYLING NOTES: ${extraInstructions}.` : '';

  const realismAndLocksBlock =
    `SKIN AND PHOTO REALISM: Candid unretouched raw iPhone photo aesthetic, real human skin texture on arms, hands, and legs with visible pores, subtle natural creases, faint natural skin tone variations, slight lens grain, no smoothing, no beauty filter, no airbrushing, no waxy or plastic skin, no AI glow. ` +
    `BODY AND HANDS: Realistic human anatomy; exactly two arms and two hands (or strictly the two forearms/hands in the unboxing shot), each hand naturally connected to its own wrist and arm, accurate five-finger count, natural nail appearance, realistic grip on the garment. ` +
    `HARD CONSTRAINTS: Strictly faceless framing (NO face, NO head, NO eyes, NO nose, NO mouth, NO looking at camera). No text, no captions, no brand logos, no readable hangtags, no watermarks, no graphic overlays, no extra garments, no floating objects.`;

  const parts = [
    introBlock,
    cameraPoseBlock,
    modelDetailClause,
    garmentFidelityBlock,
    settingBlock,
    extraBlock,
    realismAndLocksBlock,
  ].filter((part) => part.length > 0);

  if (retryInstruction) {
    parts.push(`CORRECTION FROM PREVIOUS ATTEMPT: ${retryInstruction}.`);
  }

  return parts.join(' ');
}
