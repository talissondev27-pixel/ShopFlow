import type { EditorArrowConfig, EditorTextOverlay } from '../shared/types';

const CANVAS_WIDTH = 1080;
const CANVAS_HEIGHT = 1920;

const ARROW_BOLD_PATH =
  'M 18 76 L 106 76 L 106 38 L 184 100 L 106 162 L 106 124 L 18 124 Z';

const EMOJI_PICTO_RE = /\p{Extended_Pictographic}/u;
const REGIONAL_FLAG_RE = /^[\u{1F1E6}-\u{1F1FF}]{2}$/u;
const KEYCAP_RE = /^[0-9#*]\uFE0F?\u20E3$/u;

type TextSegment =
  | { type: 'text'; value: string }
  | { type: 'emoji'; value: string };

type SegmenterCtor = new (
  locale?: string,
  options?: { granularity?: 'grapheme' | 'word' | 'sentence' }
) => {
  segment: (input: string) => Iterable<{ segment: string }>;
};

function splitGraphemes(input: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  if (typeof Seg === 'function') {
    return Array.from(
      new Seg('pt', { granularity: 'grapheme' }).segment(input),
      (s) => s.segment
    );
  }
  return Array.from(input);
}

function isEmojiGrapheme(g: string): boolean {
  return (
    EMOJI_PICTO_RE.test(g) || REGIONAL_FLAG_RE.test(g) || KEYCAP_RE.test(g)
  );
}

function segmentText(text: string): TextSegment[] {
  if (!text) return [];
  const graphemes = splitGraphemes(text);
  const out: TextSegment[] = [];
  let buf = '';
  for (const g of graphemes) {
    if (isEmojiGrapheme(g)) {
      if (buf) {
        out.push({ type: 'text', value: buf });
        buf = '';
      }
      out.push({ type: 'emoji', value: g });
    } else {
      buf += g;
    }
  }
  if (buf) {
    out.push({ type: 'text', value: buf });
  }
  return out;
}

function hexToRgba(hexColor: string, opacity: number): string {
  const alpha = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 0));
  let h = (hexColor || '#000000').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) {
    h = h
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(h)) {
    return `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
  }
  const r = Number.parseInt(h.slice(0, 2), 16);
  const g = Number.parseInt(h.slice(2, 4), 16);
  const b = Number.parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function tokenizeLine(segs: TextSegment[]): TextSegment[][] {
  const tokens: TextSegment[][] = [];
  for (const seg of segs) {
    if (seg.type === 'emoji') {
      tokens.push([seg]);
      continue;
    }
    const parts = seg.value.match(/\s+|\S+/g) || [];
    for (const p of parts) {
      tokens.push([{ type: 'text', value: p }]);
    }
  }
  return tokens;
}

function trimLineEdges(line: TextSegment[]): TextSegment[] {
  const copy = [...line];
  while (copy.length > 0 && copy[0].type === 'text' && !copy[0].value.trim()) {
    copy.shift();
  }
  while (
    copy.length > 0 &&
    copy[copy.length - 1].type === 'text' &&
    !copy[copy.length - 1].value.trim()
  ) {
    copy.pop();
  }
  if (copy.length > 0 && copy[0].type === 'text') {
    copy[0] = { type: 'text', value: copy[0].value.replace(/^\s+/, '') };
  }
  if (copy.length > 0 && copy[copy.length - 1].type === 'text') {
    copy[copy.length - 1] = {
      type: 'text',
      value: copy[copy.length - 1].value.replace(/\s+$/, ''),
    };
  }
  return copy.filter((s) => s.type === 'emoji' || s.value.length > 0);
}

function measureSegments(
  ctx: CanvasRenderingContext2D,
  segs: TextSegment[],
  textFont: string,
  emojiFont: string
): number {
  let width = 0;
  for (const seg of segs) {
    ctx.font = seg.type === 'emoji' ? emojiFont : textFont;
    width += ctx.measureText(seg.value).width;
  }
  return width;
}

function wrapSegments(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number,
  textFont: string,
  emojiFont: string
): TextSegment[][] {
  const explicitLines = rawText.replace(/\r?\n/g, '\n').split('\n');
  const result: TextSegment[][] = [];

  for (const rawLine of explicitLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      result.push([]);
      continue;
    }
    const tokens = tokenizeLine(segmentText(trimmed));
    let current: TextSegment[] = [];
    let currentW = 0;

    for (const tok of tokens) {
      const tokW = measureSegments(ctx, tok, textFont, emojiFont);
      const isSpace =
        tok.length === 1 && tok[0].type === 'text' && !tok[0].value.trim();

      if (current.length > 0 && !isSpace && currentW + tokW > maxWidth) {
        result.push(trimLineEdges(current));
        current = [];
        currentW = 0;
      }

      if (
        tokW > maxWidth &&
        tok.length === 1 &&
        tok[0].type === 'text' &&
        !isSpace
      ) {
        ctx.font = textFont;
        let buf = '';
        for (const ch of Array.from(tok[0].value)) {
          if (buf && ctx.measureText(buf + ch).width > maxWidth) {
            result.push([{ type: 'text', value: buf }]);
            buf = ch;
          } else {
            buf += ch;
          }
        }
        if (buf) {
          current.push({ type: 'text', value: buf });
          currentW = ctx.measureText(buf).width;
        }
        continue;
      }

      if (current.length === 0 && isSpace) continue;
      current.push(...tok);
      currentW += tokW;
    }

    if (current.length > 0) {
      result.push(trimLineEdges(current));
    }
  }

  return result;
}

function getLuminance(hexColor: string): number {
  let h = (hexColor || '#000000').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) {
    h = h
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return 0;
  const r = Number.parseInt(h.slice(0, 2), 16) / 255;
  const g = Number.parseInt(h.slice(2, 4), 16) / 255;
  const b = Number.parseInt(h.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// ============================================================
// Public API
// ============================================================

export function getArrowTargetCoords(target: EditorArrowConfig['target']): {
  x: number;
  y: number;
  angle: number;
} {
  if (target === 'cart_left') {
    // Points toward TikTok Shop bottom-left orange cart icon
    return { x: 255, y: 1510, angle: 128 };
  }
  if (target === 'cart_right') {
    return { x: 825, y: 1510, angle: 52 };
  }
  return { x: 540, y: 960, angle: 90 };
}

export async function renderTextOverlayPng(
  overlay: EditorTextOverlay
): Promise<string | null> {
  const content = (overlay.text || '').replace(/\r?\n/g, '\n').trim();
  if (!content) return null;

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const fs = Math.max(24, Math.min(180, Math.round(overlay.fontSize || 64)));
  const bgOpacity = Math.max(0, Math.min(1, overlay.bgOpacity ?? 0.8));
  const hasBox = bgOpacity > 0.01;
  const lineHeight = Math.round(fs * (hasBox ? 1.28 : 1.2));
  const maxLineW = 920;

  const textFont = `900 ${fs}px "Segoe UI", "Arial Black", system-ui, sans-serif`;
  const emojiFont = `400 ${Math.round(fs * 0.98)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const lines = wrapSegments(ctx, content, maxLineW, textFont, emojiFont);
  if (lines.length === 0) return null;

  const anchorX = CANVAS_WIDTH / 2;
  const anchorY =
    overlay.position === 'top'
      ? 260
      : overlay.position === 'center'
        ? CANVAS_HEIGHT / 2
        : 1480;

  const totalH = lines.length * lineHeight;
  const startY = anchorY - totalH / 2 + lineHeight / 2;

  const padX = Math.round(fs * 0.36);
  const padY = Math.round(fs * 0.18);
  const radius = Math.round(fs * 0.24);

  // Pass 1: Rounded background boxes
  if (hasBox) {
    const boxFill = hexToRgba(overlay.bgColor || '#000000', bgOpacity);
    lines.forEach((line, i) => {
      if (line.length === 0) return;
      const lineW = measureSegments(ctx, line, textFont, emojiFont);
      const centerY = startY + i * lineHeight;
      const bx = anchorX - lineW / 2 - padX;
      const by = centerY - fs / 2 - padY;
      const bw = lineW + padX * 2;
      const bh = fs + padY * 2;

      ctx.save();
      ctx.fillStyle = boxFill;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, radius);
      ctx.fill();
      ctx.restore();
    });
  }

  // Pass 2: Bold text + native Unicode emojis
  const textFill = overlay.textColor || '#FFFFFF';
  const strokeW = Math.max(8, Math.round(fs * 0.14));

  lines.forEach((line, i) => {
    if (line.length === 0) return;
    const lineW = measureSegments(ctx, line, textFont, emojiFont);
    let curX = anchorX - lineW / 2;
    const centerY = startY + i * lineHeight;

    for (const seg of line) {
      if (seg.type === 'emoji') {
        ctx.save();
        ctx.font = emojiFont;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        if (!hasBox) {
          ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
          ctx.shadowBlur = 8;
          ctx.shadowOffsetY = 2;
        }
        ctx.fillStyle = textFill;
        ctx.fillText(seg.value, curX, centerY + fs * 0.03);
        curX += ctx.measureText(seg.value).width;
        ctx.restore();
      } else {
        ctx.font = textFont;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const segW = ctx.measureText(seg.value).width;
        if (!hasBox) {
          ctx.save();
          ctx.lineWidth = strokeW;
          ctx.lineJoin = 'round';
          ctx.miterLimit = 2;
          ctx.strokeStyle = '#000000';
          ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
          ctx.shadowBlur = 10;
          ctx.shadowOffsetY = 3;
          ctx.strokeText(seg.value, curX, centerY);
          ctx.restore();
        } else {
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 2;
          ctx.fillStyle = textFill;
          ctx.fillText(seg.value, curX, centerY);
          ctx.restore();
          curX += segW;
          continue;
        }
        ctx.save();
        ctx.fillStyle = textFill;
        ctx.fillText(seg.value, curX, centerY);
        ctx.restore();
        curX += segW;
      }
    }
  });

  return canvas.toDataURL('image/png');
}

export async function renderArrowOverlayPng(
  arrow: EditorArrowConfig
): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const preset = getArrowTargetCoords(arrow.target);
  const size = Math.max(60, Math.min(340, Math.round(arrow.size || 165)));
  const x =
    arrow.target === 'custom'
      ? Number.isFinite(arrow.x)
        ? arrow.x
        : preset.x
      : Number.isFinite(arrow.x) && arrow.x > 0
        ? arrow.x
        : preset.x;
  const y =
    arrow.target === 'custom'
      ? Number.isFinite(arrow.y)
        ? arrow.y
        : preset.y
      : Number.isFinite(arrow.y) && arrow.y > 0
        ? arrow.y
        : preset.y;
  const angleDeg = Number.isFinite(arrow.angle) ? arrow.angle : preset.angle;
  const angleRad = (angleDeg * Math.PI) / 180;
  const color = arrow.color || '#EF4444';
  const scale = size / 200;

  // Draw bold CTA arrow (PersonaStudio geometry)
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.scale(scale, scale);
  ctx.translate(-100, -100);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const body = new Path2D(ARROW_BOLD_PATH);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 22;
  ctx.stroke(body);

  ctx.shadowColor = 'transparent';
  ctx.fillStyle = color;
  ctx.fill(body);
  ctx.restore();

  // Draw optional upright label pill opposite the arrow tip
  const labelText = (arrow.label || '').trim();
  if (labelText) {
    const dist = size * 0.62;
    const rawLx = x - Math.cos(angleRad) * dist;
    const rawLy = y - Math.sin(angleRad) * dist;

    const pillFontSize = Math.max(26, Math.min(54, Math.round(size * 0.25)));
    ctx.font = `900 ${pillFontSize}px "Segoe UI", "Arial Black", system-ui, sans-serif`;
    const metrics = ctx.measureText(labelText);
    const padX = Math.round(pillFontSize * 0.55);
    const padY = Math.round(pillFontSize * 0.26);
    const pillW = metrics.width + padX * 2;
    const pillH = pillFontSize + padY * 2;

    const lx = Math.max(pillW / 2 + 24, Math.min(CANVAS_WIDTH - pillW / 2 - 24, rawLx));
    const ly = Math.max(pillH / 2 + 24, Math.min(CANVAS_HEIGHT - pillH / 2 - 24, rawLy));

    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 6;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
    ctx.beginPath();
    ctx.roundRect(lx - pillW / 2, ly - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.stroke();

    ctx.fillStyle = getLuminance(color) > 0.62 ? '#111111' : '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, lx, ly + 1);
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}
