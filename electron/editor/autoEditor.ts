import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  AutoEditorProgress,
  AutoEditorRenderRequest,
  AutoEditorRenderResult,
  EditorCaptionsConfig,
} from '../../src/shared/types';
import { findMediaBin, probeMedia } from '../formats/mediaTools.ts';

const TARGET_WIDTH = 1080;
const TARGET_HEIGHT = 1920;
const TARGET_FPS = 30;
const FFMPEG_MAX_BUFFER = 64 * 1024 * 1024;

interface ExecResult {
  stdout: string;
  stderr: string;
}

interface SegmentPlan {
  sourcePath: string;
  startSec: number;
  endSec: number;
  speed: number;
  hasAudio: boolean;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function snapFrame(t: number, fps = TARGET_FPS): number {
  return Number((Math.round(t * fps) / fps).toFixed(4));
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r?\n/g, '\n');
}

function runExecFile(
  bin: string,
  args: string[],
  options?: { cwd?: string }
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      {
        cwd: options?.cwd,
        windowsHide: true,
        maxBuffer: FFMPEG_MAX_BUFFER,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        if (error) {
          const errOutput = (stderr || stdout || error.message || '').trim();
          const tail = errOutput.slice(-1200);
          reject(new Error(`FFmpeg falhou (${error.message}): ${tail}`));
          return;
        }
        resolve({ stdout: stdout ?? '', stderr: stderr ?? '' });
      }
    );
  });
}

function escapeConcatPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/'/g, "'\\''");
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "'\\''")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

function buildAtempoChain(speed: number): string {
  const clamped = clamp(speed, 0.25, 4.0);
  const filters: string[] = [];
  let remaining = clamped;
  while (remaining > 2.0) {
    filters.push('atempo=2.0');
    remaining /= 2.0;
  }
  while (remaining < 0.5) {
    filters.push('atempo=0.5');
    remaining /= 0.5;
  }
  filters.push(`atempo=${remaining.toFixed(4)}`);
  return filters.join(',');
}

function decodePngDataUrl(dataUrl: string): Buffer | null {
  const trimmed = dataUrl.trim();
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) return null;
  const cleanB64 = match[1].replace(/\s+/g, '');
  if (!cleanB64) return null;
  return Buffer.from(cleanB64, 'base64');
}

function formatTimestampForFile(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

// ============================================================
// Pure Testable Helpers (ported from PersonaStudio)
// ============================================================

export function parseSilenceDetectOutput(
  stderr: string,
  duration: number
): Array<[number, number]> {
  const safeDuration = Math.max(0, Number.isFinite(duration) ? duration : 0);
  const silences: Array<[number, number]> = [];
  let currentStart: number | null = null;

  for (const line of normalizeNewlines(stderr).split('\n')) {
    const mStart = /silence_start:\s*([0-9.]+)/.exec(line);
    if (mStart) {
      currentStart = Number.parseFloat(mStart[1]);
      continue;
    }
    const mEnd = /silence_end:\s*([0-9.]+)/.exec(line);
    if (mEnd && currentStart !== null) {
      const start = clamp(currentStart, 0, safeDuration);
      const end = clamp(Number.parseFloat(mEnd[1]), 0, safeDuration);
      if (end > start) {
        silences.push([start, end]);
      }
      currentStart = null;
    }
  }

  if (currentStart !== null) {
    const start = clamp(currentStart, 0, safeDuration);
    if (safeDuration > start) {
      silences.push([start, safeDuration]);
    }
  }

  return silences;
}

export function buildKeptSegments(
  silences: Array<[number, number]>,
  duration: number,
  minSegSec = 0.1,
  padSec = 0.06
): Array<[number, number]> {
  const safeDuration = Math.max(0, Number.isFinite(duration) ? duration : 0);
  if (safeDuration <= 0) return [];
  const fullEnd = snapFrame(safeDuration);
  const fallbackEnd = fullEnd > 0 ? fullEnd : safeDuration;

  if (!silences.length) {
    return [[0, fallbackEnd]];
  }

  const kept: Array<[number, number]> = [];
  let cursor = 0;

  for (let i = 0; i < silences.length; i += 1) {
    const [sStart, sEnd] = silences[i];
    if (i === 0 && sStart <= 0.02) {
      cursor = Math.max(0, sEnd - Math.min(0.05, padSec));
      continue;
    }
    let segStart = i === 0 ? cursor : Math.max(0, silences[i - 1][1] - padSec);
    if (i > 0 && silences[i - 1][0] <= 0.02) {
      segStart = cursor;
    }
    const isTrailing =
      Math.abs(sEnd - safeDuration) < 0.08 || sEnd >= safeDuration - 0.05;
    const padEnd = isTrailing ? Math.max(padSec, 0.08) : padSec;
    const segEnd = Math.min(safeDuration, sStart + padEnd);
    if (segEnd > segStart) {
      kept.push([segStart, segEnd]);
    }
    cursor = sEnd;
  }

  const lastEnd = silences[silences.length - 1][1];
  if (lastEnd < safeDuration - 0.05) {
    const tailStart = Math.max(0, lastEnd - padSec);
    if (tailStart < safeDuration) {
      kept.push([tailStart, safeDuration]);
    }
  }

  const snapped: Array<[number, number]> = [];
  for (const [s, e] of kept) {
    const ss = snapFrame(s);
    const ee = Math.min(fallbackEnd, snapFrame(e));
    if (ee - ss < minSegSec) continue;
    if (snapped.length > 0 && ss - snapped[snapped.length - 1][1] < 0.05) {
      const prev = snapped[snapped.length - 1];
      snapped[snapped.length - 1] = [prev[0], Math.max(prev[1], ee)];
    } else {
      snapped.push([ss, ee]);
    }
  }

  return snapped.length > 0 ? snapped : [[0, fallbackEnd]];
}

export function hexToAssBgr(hexColor: string, alpha = '00'): string {
  const cleanAlpha = alpha.trim().padStart(2, '0').slice(0, 2).toUpperCase();
  let h = (hexColor || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) {
    h = h
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(h)) {
    return `&H${cleanAlpha}FFFFFF`;
  }
  const r = h.slice(0, 2).toUpperCase();
  const g = h.slice(2, 4).toUpperCase();
  const b = h.slice(4, 6).toUpperCase();
  return `&H${cleanAlpha}${b}${g}${r}`;
}

export function fmtAssTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const csTotal = Math.round(safe * 100);
  const cs = csTotal % 100;
  const sTotal = Math.floor(csTotal / 100);
  const s = sTotal % 60;
  const mTotal = Math.floor(sTotal / 60);
  const m = mTotal % 60;
  const h = Math.floor(mTotal / 60);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${h}:${pad2(m)}:${pad2(s)}.${pad2(cs)}`;
}

export function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

export function chunkCaptionWords(
  words: string[],
  wordsPerChunk = 3
): string[][] {
  const maxWords = Math.max(1, Math.min(8, Math.round(wordsPerChunk || 3)));
  const chunks: string[][] = [];
  let current: string[] = [];

  for (const raw of words) {
    const token = raw.trim();
    if (!token) continue;
    if (current.length === 0) {
      current.push(token);
      continue;
    }
    const prev = current[current.length - 1];
    const prevEndedPunct = /[.?!,;]$/.test(prev);
    const projected = [...current, token].join(' ');
    if (
      prevEndedPunct ||
      current.length >= maxWords ||
      (projected.length > 22 && current.length >= 2)
    ) {
      chunks.push(current);
      current = [token];
    } else {
      current.push(token);
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

export function buildCaptionsAss(
  config: EditorCaptionsConfig,
  totalDurationSec: number
): string {
  const fontSize = Math.round(clamp(config.fontSize || 62, 24, 140));
  const primaryCol = hexToAssBgr(config.textColor || '#FFFFFF');
  const highlightCol = hexToAssBgr(config.highlightColor || '#FFD700');
  const outlineCol = hexToAssBgr(config.outlineColor || '#000000');

  const yMap: Record<EditorCaptionsConfig['position'], number> = {
    top: 360,
    center: 960,
    bottom: 1520,
  };
  const posX = Math.round(TARGET_WIDTH / 2);
  const posY = yMap[config.position] ?? 1520;

  const headerLines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${TARGET_WIDTH}`,
    `PlayResY: ${TARGET_HEIGHT}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Caption,Arial Black,${fontSize},${primaryCol},${highlightCol},${outlineCol},&H80000000,-1,0,0,0,100,100,0,0,1,5,3,5,70,70,0,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const normalized = normalizeNewlines(config.scriptText || '').trim();
  const safeDuration = Math.max(0, Number.isFinite(totalDurationSec) ? totalDurationSec : 0);
  if (!normalized || safeDuration <= 0.05) {
    return headerLines.join('\n') + '\n';
  }

  const rawWords = normalized.match(/\S+/g) ?? [];
  const chunks = chunkCaptionWords(rawWords, config.wordsPerChunk);
  if (chunks.length === 0) {
    return headerLines.join('\n') + '\n';
  }

  const allWords = chunks.flat();
  const weights = allWords.map((w) => {
    const base = Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length);
    const pauseBonus = /[.?!]$/.test(w) ? 3.5 : /[,;:]$/.test(w) ? 1.8 : 0;
    return base + pauseBonus;
  });
  const totalWeight = weights.reduce((acc, val) => acc + val, 0) || 1;

  const wordTimings: Array<{ word: string; start: number; end: number }> = [];
  let cursor = 0;
  for (let i = 0; i < allWords.length; i += 1) {
    const dur = (weights[i] / totalWeight) * safeDuration;
    const start = cursor;
    const end = i === allWords.length - 1 ? safeDuration : Math.min(safeDuration, cursor + dur);
    wordTimings.push({ word: allWords[i], start, end: Math.max(start + 0.04, end) });
    cursor = end;
  }

  const events: string[] = [];
  let globalIdx = 0;
  for (const chunk of chunks) {
    const chunkStartIdx = globalIdx;
    globalIdx += chunk.length;

    for (let wIdx = 0; wIdx < chunk.length; wIdx += 1) {
      const timing = wordTimings[chunkStartIdx + wIdx];
      if (!timing || timing.end <= timing.start + 0.01) continue;

      const styledTokens = chunk.map((token, idx) => {
        const escaped = escapeAssText(token.toUpperCase());
        if (idx === wIdx) {
          return `{\\c${highlightCol}&}${escaped}{\\c${primaryCol}&}`;
        }
        return escaped;
      });

      const lineText = `{\\an5\\pos(${posX},${posY})}${styledTokens.join(' ')}`;
      events.push(
        `Dialogue: 2,${fmtAssTime(timing.start)},${fmtAssTime(Math.min(safeDuration, timing.end))},Caption,,0,0,0,,${lineText}`
      );
    }
  }

  return [...headerLines, ...events].join('\n') + '\n';
}

// ============================================================
// Main Auto-Editor Render Pipeline
// ============================================================

export async function renderAutoEditorVideo(params: {
  request: AutoEditorRenderRequest;
  rootFolder: string;
  onProgress?: (progress: AutoEditorProgress) => void;
}): Promise<AutoEditorRenderResult> {
  const { request, rootFolder, onProgress } = params;
  const emit = (progress: AutoEditorProgress) => {
    onProgress?.(progress);
  };

  let tmpDir: string | null = null;
  let outputPath = '';

  try {
    emit({
      stage: 'preparing',
      message: 'Validando clipes e ferramentas de vídeo...',
      percent: 5,
    });

    const ffmpegBin = await findMediaBin('ffmpeg');
    if (!ffmpegBin) {
      throw new Error('FFmpeg não encontrado. Instale o FFmpeg para usar o Auto-Editor.');
    }

    if (!request.clips || request.clips.length === 0) {
      throw new Error('Adicione pelo menos um clipe para renderizar o vídeo.');
    }

    for (const clip of request.clips) {
      if (!(await fileExists(clip.sourcePath))) {
        throw new Error(`Clipe não encontrado: ${clip.filename || clip.sourcePath}`);
      }
    }

    const voiceoverPath = request.voiceoverPath?.trim() || '';
    if (voiceoverPath && !(await fileExists(voiceoverPath))) {
      throw new Error(`Arquivo de narração não encontrado: ${voiceoverPath}`);
    }

    const musicPath = request.musicPath?.trim() || '';
    if (musicPath && !(await fileExists(musicPath))) {
      throw new Error(`Arquivo de música não encontrado: ${musicPath}`);
    }

    const stamp = formatTimestampForFile();
    if (request.outputPath?.trim()) {
      outputPath = path.resolve(request.outputPath.trim());
    } else if (request.projectSlug?.trim()) {
      outputPath = path.join(
        rootFolder,
        'produtos',
        request.projectSlug.trim(),
        '04_video_final',
        `shopflow-${stamp}.mp4`
      );
    } else {
      outputPath = path.join(rootFolder, '_EXPORTS', `shopflow-${stamp}.mp4`);
    }
    await fs.mkdir(path.dirname(outputPath), { recursive: true });

    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shopflow-editor-'));

    // Stage 2: Trim + Silence Detection
    emit({
      stage: 'cutting_silences',
      message: request.removeSilences
        ? 'Analisando silêncios nos clipes...'
        : 'Calculando cortes dos clipes...',
      percent: 20,
    });

    const noiseDb = Number.isFinite(request.silenceNoiseDb) ? request.silenceNoiseDb : -35;
    const minSilenceSec = clamp(request.silenceMinSec || 0.45, 0.1, 5.0);
    const segments: SegmentPlan[] = [];
    let cutsApplied = 0;

    for (let i = 0; i < request.clips.length; i += 1) {
      const clip = request.clips[i];
      const probed = await probeMedia(clip.sourcePath);
      const sourceDuration = probed.durationSec > 0 ? probed.durationSec : clip.durationSec;
      const hasAudio = probed.hasAudio;
      const speed = clamp(clip.speed || 1, 0.5, 4.0);

      const trimStart = clamp(clip.trimStartSec || 0, 0, Math.max(0, sourceDuration - 0.05));
      const trimEnd =
        clip.trimEndSec > 0
          ? clamp(clip.trimEndSec, trimStart + 0.05, sourceDuration)
          : sourceDuration;
      const spanDur = trimEnd - trimStart;

      if (spanDur < 0.05) {
        continue;
      }

      if (request.removeSilences && hasAudio) {
        const { stderr } = await runExecFile(ffmpegBin, [
          '-hide_banner',
          '-ss',
          trimStart.toFixed(3),
          '-t',
          spanDur.toFixed(3),
          '-i',
          clip.sourcePath,
          '-vn',
          '-af',
          `silencedetect=noise=${noiseDb}dB:d=${minSilenceSec.toFixed(2)}`,
          '-f',
          'null',
          '-',
        ]);

        const silences = parseSilenceDetectOutput(stderr, spanDur);
        const kept = buildKeptSegments(silences, spanDur);
        const totalKept = kept.reduce((sum, [s, e]) => sum + (e - s), 0);

        if (totalKept / spanDur < 0.05) {
          // Guardrail: never drop more than 95% of a clip
          segments.push({
            sourcePath: clip.sourcePath,
            startSec: trimStart,
            endSec: trimEnd,
            speed,
            hasAudio,
          });
        } else {
          if (silences.length > 0 && spanDur - totalKept > 0.05) {
            cutsApplied += silences.length;
          }
          for (const [s, e] of kept) {
            segments.push({
              sourcePath: clip.sourcePath,
              startSec: trimStart + s,
              endSec: trimStart + e,
              speed,
              hasAudio,
            });
          }
        }
      } else {
        segments.push({
          sourcePath: clip.sourcePath,
          startSec: trimStart,
          endSec: trimEnd,
          speed,
          hasAudio,
        });
      }
    }

    if (segments.length === 0) {
      throw new Error('Nenhum segmento válido restou após os cortes.');
    }

    // Stage 3: Normalize every kept segment to 1080x1920 30fps yuv420p + stereo 48kHz
    const normalizedPaths: string[] = [];
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const segDur = Math.max(0.05, seg.endSec - seg.startSec);
      const outSegDur = segDur / seg.speed;
      const outSegPath = path.join(tmpDir, `seg-${String(i).padStart(3, '0')}.mp4`);

      const pct = 30 + Math.round((i / segments.length) * 40);
      emit({
        stage: 'encoding_clips',
        message: `Normalizando segmento ${i + 1} de ${segments.length}...`,
        percent: pct,
      });

      const vfParts = [
        `scale=${TARGET_WIDTH}:${TARGET_HEIGHT}:force_original_aspect_ratio=increase`,
        `crop=${TARGET_WIDTH}:${TARGET_HEIGHT}`,
        'setsar=1',
      ];
      if (Math.abs(seg.speed - 1.0) > 0.01) {
        vfParts.push(`setpts=PTS/${seg.speed.toFixed(4)}`);
      }
      vfParts.push(`fps=${TARGET_FPS}`, 'format=yuv420p');

      const args: string[] = [
        '-y',
        '-hide_banner',
        '-ss',
        seg.startSec.toFixed(3),
        '-t',
        segDur.toFixed(3),
        '-i',
        seg.sourcePath,
      ];

      if (seg.hasAudio) {
        const afParts: string[] = [];
        if (Math.abs(seg.speed - 1.0) > 0.01) {
          afParts.push(buildAtempoChain(seg.speed));
        }
        afParts.push(
          'aresample=48000',
          'aformat=sample_fmts=fltp:channel_layouts=stereo'
        );
        args.push(
          '-vf',
          vfParts.join(','),
          '-af',
          afParts.join(','),
          '-map',
          '0:v:0',
          '-map',
          '0:a:0'
        );
      } else {
        args.push(
          '-f',
          'lavfi',
          '-t',
          outSegDur.toFixed(3),
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=48000',
          '-vf',
          vfParts.join(','),
          '-map',
          '0:v:0',
          '-map',
          '1:a:0'
        );
      }

      args.push(
        '-t',
        outSegDur.toFixed(3),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '21',
        '-pix_fmt',
        'yuv420p',
        '-r',
        String(TARGET_FPS),
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
        outSegPath
      );

      await runExecFile(ffmpegBin, args);
      normalizedPaths.push(outSegPath);
    }

    // Stage 4: Concatenate + Overlays + Subtitles + Audio Mix
    emit({
      stage: 'assembling',
      message: 'Unindo clipes, legendas, overlays e áudio...',
      percent: 80,
    });

    const concatListPath = path.join(tmpDir, 'concat.txt');
    const concatContent =
      normalizedPaths.map((p) => `file '${escapeConcatPath(p)}'`).join('\n') + '\n';
    await fs.writeFile(concatListPath, concatContent, 'utf8');

    const concatVideoPath = path.join(tmpDir, 'concat.mp4');
    await runExecFile(ffmpegBin, [
      '-y',
      '-hide_banner',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      concatListPath,
      '-c',
      'copy',
      concatVideoPath,
    ]);

    const concatProbe = await probeMedia(concatVideoPath);
    const totalDurationSec =
      concatProbe.durationSec > 0
        ? concatProbe.durationSec
        : segments.reduce((sum, s) => sum + (s.endSec - s.startSec) / s.speed, 0);

    const finalInputs: string[] = ['-y', '-hide_banner', '-i', concatVideoPath];
    let nextInputIdx = 1;
    const filterParts: string[] = [];
    let currentVideoLabel = '0:v';
    let hasVideoFilters = false;

    // Text overlay PNG
    if (request.textOverlay?.enabled && request.textOverlay.pngDataUrl) {
      const pngBuf = decodePngDataUrl(request.textOverlay.pngDataUrl);
      if (pngBuf) {
        const textPngPath = path.join(tmpDir, 'text-overlay.png');
        await fs.writeFile(textPngPath, pngBuf);
        finalInputs.push('-i', textPngPath);
        const idx = nextInputIdx;
        nextInputIdx += 1;

        const outLabel = `v_txt`;
        const startSec = Math.max(0, request.textOverlay.startSec || 0);
        const endSec = request.textOverlay.endSec > 0 ? request.textOverlay.endSec : 0;
        if (startSec > 0 || endSec > 0) {
          const effEnd = endSec > 0 ? endSec : totalDurationSec;
          filterParts.push(
            `[${currentVideoLabel}][${idx}:v]overlay=0:0:enable='between(t,${startSec.toFixed(3)},${effEnd.toFixed(3)})'[${outLabel}]`
          );
        } else {
          filterParts.push(`[${currentVideoLabel}][${idx}:v]overlay=0:0[${outLabel}]`);
        }
        currentVideoLabel = outLabel;
        hasVideoFilters = true;
      }
    }

    // CTA Arrow PNG
    if (request.ctaArrow?.enabled && request.ctaArrow.pngDataUrl) {
      const pngBuf = decodePngDataUrl(request.ctaArrow.pngDataUrl);
      if (pngBuf) {
        const arrowPngPath = path.join(tmpDir, 'cta-arrow.png');
        await fs.writeFile(arrowPngPath, pngBuf);
        finalInputs.push('-i', arrowPngPath);
        const idx = nextInputIdx;
        nextInputIdx += 1;

        const outLabel = `v_arr`;
        const startSec = Math.max(0, request.ctaArrow.startSec || 0);
        const enableExpr = request.ctaArrow.blink
          ? `gte(t,${startSec.toFixed(3)})*lt(mod(t,0.64),0.40)`
          : `gte(t,${startSec.toFixed(3)})`;
        filterParts.push(
          `[${currentVideoLabel}][${idx}:v]overlay=0:0:enable='${enableExpr}'[${outLabel}]`
        );
        currentVideoLabel = outLabel;
        hasVideoFilters = true;
      }
    }

    // ASS Subtitles
    if (request.captions?.enabled && request.captions.scriptText.trim()) {
      const assContent = buildCaptionsAss(request.captions, totalDurationSec);
      const assPath = path.join(tmpDir, 'captions.ass');
      await fs.writeFile(assPath, assContent, 'utf8');
      const outLabel = 'v_sub';
      filterParts.push(
        `[${currentVideoLabel}]subtitles='${escapeFfmpegFilterPath(assPath)}'[${outLabel}]`
      );
      currentVideoLabel = outLabel;
      hasVideoFilters = true;
    }

    // Audio Mix
    const clipVol = request.keepClipAudio
      ? clamp(request.clipAudioVolume, 0, 4)
      : 0;
    const mixInputs: string[] = [];

    filterParts.push(
      `[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${clipVol.toFixed(3)}[a_clip]`
    );
    mixInputs.push('[a_clip]');

    if (voiceoverPath) {
      finalInputs.push('-i', voiceoverPath);
      const idx = nextInputIdx;
      nextInputIdx += 1;
      const voVol = clamp(request.voiceoverVolume, 0, 4);
      filterParts.push(
        `[${idx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${voVol.toFixed(3)},apad=whole_dur=${totalDurationSec.toFixed(3)},atrim=0:${totalDurationSec.toFixed(3)}[a_vo]`
      );
      mixInputs.push('[a_vo]');
    }

    if (musicPath) {
      finalInputs.push('-stream_loop', '-1', '-i', musicPath);
      const idx = nextInputIdx;
      nextInputIdx += 1;
      const musicVol = clamp(request.musicVolume, 0, 2);
      filterParts.push(
        `[${idx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${musicVol.toFixed(3)},atrim=0:${totalDurationSec.toFixed(3)}[a_mus]`
      );
      mixInputs.push('[a_mus]');
    }

    const outAudioLabel = 'outa';
    if (mixInputs.length === 1) {
      filterParts.push(`${mixInputs[0]}anull[${outAudioLabel}]`);
    } else {
      filterParts.push(
        `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0[${outAudioLabel}]`
      );
    }

    const finalArgs: string[] = [
      ...finalInputs,
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      hasVideoFilters ? `[${currentVideoLabel}]` : '0:v:0',
      '-map',
      `[${outAudioLabel}]`,
      '-t',
      totalDurationSec.toFixed(3),
    ];

    if (hasVideoFilters) {
      finalArgs.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '21',
        '-pix_fmt',
        'yuv420p',
        '-r',
        String(TARGET_FPS)
      );
    } else {
      finalArgs.push('-c:v', 'copy');
    }

    finalArgs.push(
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      outputPath
    );

    await runExecFile(ffmpegBin, finalArgs);

    const [stat, finalProbe] = await Promise.all([
      fs.stat(outputPath),
      probeMedia(outputPath),
    ]);

    const result: AutoEditorRenderResult = {
      outputPath,
      durationSec: finalProbe.durationSec > 0 ? finalProbe.durationSec : totalDurationSec,
      sizeBytes: stat.size,
      cutsApplied,
    };

    emit({
      stage: 'done',
      message: 'Vídeo renderizado com sucesso!',
      percent: 100,
      outputPath,
    });

    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emit({
      stage: 'error',
      message,
      percent: 0,
      outputPath: outputPath || undefined,
    });
    throw err;
  } finally {
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
