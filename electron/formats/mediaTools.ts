import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface MediaProbeResult {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}

export interface ExtractedKeyframe {
  index: number;
  timestampSec: number;
  endSec: number;
  path: string;
  filename: string;
}

export interface MediaToolsStatus {
  ffmpeg: boolean;
  ffprobe: boolean;
  ffmpegPath: string;
  ffprobePath: string;
}

function getKnownBinCandidates(name: 'ffmpeg' | 'ffprobe'): string[] {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const exe = `${name}.exe`;
    const localAppData = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
    return [
      path.join(localAppData, 'Programs', 'ffmpeg', 'bin', exe),
      path.join('C:\\ffmpeg\\bin', exe),
      path.join('C:\\Program Files\\ffmpeg\\bin', exe),
      path.join('C:\\Program Files (x86)\\ffmpeg\\bin', exe),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links', exe),
    ];
  }
  return [
    `/opt/homebrew/bin/${name}`,
    `/usr/local/bin/${name}`,
    `/usr/bin/${name}`,
    path.join(home, '.local', 'bin', name),
  ];
}

export async function findMediaBin(name: 'ffmpeg' | 'ffprobe'): Promise<string | null> {
  // 1. Check PATH first so explicit user installs win
  const lookupCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const { stdout } = await execFileAsync(lookupCmd, [name], {
      timeout: 5000,
      windowsHide: true,
    });
    const first = stdout
      .replace(/\r?\n/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0 && fsSync.existsSync(line));
    if (first) return first;
  } catch {
    // Fall through to known locations
  }

  // 2. Check common installation paths across Windows / macOS / Linux
  for (const candidate of getKnownBinCandidates(name)) {
    if (fsSync.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

export async function checkMediaTools(): Promise<MediaToolsStatus> {
  const [ffmpegPath, ffprobePath] = await Promise.all([
    findMediaBin('ffmpeg'),
    findMediaBin('ffprobe'),
  ]);
  return {
    ffmpeg: Boolean(ffmpegPath),
    ffprobe: Boolean(ffprobePath),
    ffmpegPath: ffmpegPath ?? '',
    ffprobePath: ffprobePath ?? '',
  };
}

function parseFps(raw: unknown): number {
  if (typeof raw !== 'string' || !raw.trim()) return 0;
  const parts = raw.trim().split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const single = Number(raw);
  return Number.isFinite(single) && single > 0 ? Math.round(single * 100) / 100 : 0;
}

function extractRotationDegrees(stream: Record<string, unknown>): number {
  const sideDataList = stream.side_data_list;
  if (Array.isArray(sideDataList)) {
    for (const item of sideDataList) {
      if (item && typeof item === 'object' && 'rotation' in item) {
        const rot = Number((item as Record<string, unknown>).rotation);
        if (Number.isFinite(rot)) return rot;
      }
    }
  }
  const tags = stream.tags;
  if (tags && typeof tags === 'object' && 'rotate' in tags) {
    const rot = Number((tags as Record<string, unknown>).rotate);
    if (Number.isFinite(rot)) return rot;
  }
  return 0;
}

export async function probeMedia(filePath: string): Promise<MediaProbeResult> {
  const ffprobeBin = await findMediaBin('ffprobe');
  if (!ffprobeBin) {
    throw new Error(
      'ffprobe não foi encontrado neste computador. Instale o FFmpeg para analisar vídeos.'
    );
  }

  await fs.access(filePath).catch(() => {
    throw new Error(`Arquivo de vídeo não encontrado: "${filePath}".`);
  });

  const { stdout } = await execFileAsync(
    ffprobeBin,
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    {
      timeout: 30000,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
    }
  );

  const normalized = stdout.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\n');
  let parsed: { streams?: Array<Record<string, unknown>>; format?: Record<string, unknown> };
  try {
    parsed = JSON.parse(normalized) as {
      streams?: Array<Record<string, unknown>>;
      format?: Record<string, unknown>;
    };
  } catch {
    throw new Error('ffprobe retornou uma resposta JSON inválida.');
  }

  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const hasAudio = streams.some((s) => s.codec_type === 'audio');

  const formatDuration = Number(parsed.format?.duration);
  const streamDuration = Number(videoStream?.duration);
  const rawDuration =
    Number.isFinite(formatDuration) && formatDuration > 0
      ? formatDuration
      : Number.isFinite(streamDuration) && streamDuration > 0
        ? streamDuration
        : 0;

  let width = Number(videoStream?.width) || 0;
  let height = Number(videoStream?.height) || 0;
  if (videoStream) {
    const rotation = Math.abs(Math.round(extractRotationDegrees(videoStream))) % 180;
    if (rotation === 90) {
      [width, height] = [height, width];
    }
  }

  const fps =
    parseFps(videoStream?.avg_frame_rate) || parseFps(videoStream?.r_frame_rate) || 0;

  return {
    durationSec: Math.round(rawDuration * 1000) / 1000,
    width,
    height,
    fps,
    hasAudio,
  };
}

export async function detectSceneCuts(videoPath: string, threshold = 0.28): Promise<number[]> {
  const ffmpegBin = await findMediaBin('ffmpeg');
  if (!ffmpegBin) {
    throw new Error(
      'ffmpeg não foi encontrado neste computador. Instale o FFmpeg para detectar cortes de cena.'
    );
  }

  await fs.access(videoPath).catch(() => {
    throw new Error(`Arquivo de vídeo não encontrado: "${videoPath}".`);
  });

  const safeThreshold =
    Number.isFinite(threshold) && threshold > 0 && threshold < 1 ? threshold : 0.28;

  const { stderr } = await execFileAsync(
    ffmpegBin,
    [
      '-hide_banner',
      '-i',
      videoPath,
      '-vf',
      `select='gt(scene,${safeThreshold})',showinfo`,
      '-f',
      'null',
      '-',
    ],
    {
      timeout: 120000,
      maxBuffer: 25 * 1024 * 1024,
      windowsHide: true,
    }
  );

  const normalized = (stderr ?? '').replace(/\r?\n/g, '\n');
  const rawCuts: number[] = [];
  const regex = /pts_time:([0-9]+(?:\.[0-9]+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    const ts = Number(match[1]);
    if (Number.isFinite(ts) && ts >= 0.25) {
      rawCuts.push(ts);
    }
  }

  rawCuts.sort((a, b) => a - b);

  // Deduplicate cuts closer than 0.6s apart
  const deduped: number[] = [];
  for (const ts of rawCuts) {
    if (deduped.length === 0 || ts - deduped[deduped.length - 1] >= 0.6) {
      deduped.push(Math.round(ts * 1000) / 1000);
    }
  }

  return deduped;
}

interface SceneInterval {
  startSec: number;
  endSec: number;
  sampleSec: number;
}

function buildIntervals(
  durationSec: number,
  cuts: number[],
  maxScenes: number
): SceneInterval[] {
  const safeDuration = Math.max(0.5, durationSec);

  if (cuts.length >= 1) {
    const boundaries = [0, ...cuts.filter((c) => c > 0.2 && c < safeDuration - 0.2), safeDuration];
    const intervals: SceneInterval[] = [];
    for (let i = 0; i < boundaries.length - 1; i += 1) {
      const startSec = boundaries[i];
      const endSec = boundaries[i + 1];
      if (endSec - startSec < 0.2) continue;
      const sampleSec = Math.min(
        Math.max(0, endSec - 0.05),
        startSec + (endSec - startSec) * 0.35
      );
      intervals.push({
        startSec: Math.round(startSec * 1000) / 1000,
        endSec: Math.round(endSec * 1000) / 1000,
        sampleSec: Math.round(sampleSec * 1000) / 1000,
      });
    }

    if (intervals.length === 0) {
      return [
        {
          startSec: 0,
          endSec: safeDuration,
          sampleSec: Math.round(safeDuration * 0.35 * 1000) / 1000,
        },
      ];
    }

    if (intervals.length <= maxScenes) {
      return intervals;
    }

    // Evenly pick maxScenes intervals preserving first and last
    const picked: SceneInterval[] = [];
    const step = (intervals.length - 1) / Math.max(1, maxScenes - 1);
    const used = new Set<number>();
    for (let i = 0; i < maxScenes; i += 1) {
      const idx = Math.round(i * step);
      if (!used.has(idx) && intervals[idx]) {
        used.add(idx);
        picked.push(intervals[idx]);
      }
    }
    return picked;
  }

  // Single continuous take: sample 3-4 evenly spaced frames across duration
  const desiredCount = safeDuration >= 6 ? 4 : safeDuration >= 2.5 ? 3 : safeDuration >= 1 ? 2 : 1;
  const count = Math.min(desiredCount, maxScenes);
  const segLen = safeDuration / count;
  const intervals: SceneInterval[] = [];

  for (let i = 0; i < count; i += 1) {
    const startSec = i * segLen;
    const endSec = (i + 1) * segLen;
    const sampleSec = Math.min(
      Math.max(0, safeDuration - 0.05),
      startSec + segLen * 0.45
    );
    intervals.push({
      startSec: Math.round(startSec * 1000) / 1000,
      endSec: Math.round(endSec * 1000) / 1000,
      sampleSec: Math.round(sampleSec * 1000) / 1000,
    });
  }

  return intervals;
}

async function extractSingleFrame(
  ffmpegBin: string,
  videoPath: string,
  timestampSec: number,
  outputPath: string
): Promise<boolean> {
  const tryAt = async (ts: number): Promise<boolean> => {
    const safeTs = Math.max(0, ts).toFixed(3);
    await execFileAsync(
      ffmpegBin,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        safeTs,
        '-i',
        videoPath,
        '-frames:v',
        '1',
        '-vf',
        "scale='min(540,iw)':-2",
        '-y',
        outputPath,
      ],
      {
        timeout: 30000,
        windowsHide: true,
      }
    );
    const stat = await fs.stat(outputPath).catch(() => null);
    return Boolean(stat && stat.size > 0);
  };

  if (await tryAt(timestampSec)) {
    return true;
  }
  if (timestampSec > 0.2) {
    return tryAt(timestampSec - 0.2);
  }
  return tryAt(0);
}

export async function extractKeyframesForVideo(
  videoPath: string,
  outputDir: string,
  options?: {
    maxScenes?: number;
    threshold?: number;
    onStage?: (stage: 'probing' | 'detecting_cuts' | 'extracting_frames') => void;
  }
): Promise<{ probe: MediaProbeResult; cuts: number[]; frames: ExtractedKeyframe[] }> {
  const ffmpegBin = await findMediaBin('ffmpeg');
  if (!ffmpegBin) {
    throw new Error(
      'ffmpeg não foi encontrado neste computador. Instale o FFmpeg para extrair frames do vídeo.'
    );
  }

  options?.onStage?.('probing');
  const probe = await probeMedia(videoPath);
  options?.onStage?.('detecting_cuts');
  const cuts = await detectSceneCuts(videoPath, options?.threshold ?? 0.28);
  const maxScenes = Math.max(1, Math.min(20, Math.round(options?.maxScenes ?? 10)));

  options?.onStage?.('extracting_frames');
  await fs.mkdir(outputDir, { recursive: true });
  const intervals = buildIntervals(probe.durationSec, cuts, maxScenes);
  const frames: ExtractedKeyframe[] = [];

  for (let i = 0; i < intervals.length; i += 1) {
    const interval = intervals[i];
    const filename = `scene-${String(i + 1).padStart(2, '0')}.png`;
    const outPath = path.join(outputDir, filename);
    const ok = await extractSingleFrame(ffmpegBin, videoPath, interval.sampleSec, outPath);
    if (ok) {
      frames.push({
        index: frames.length,
        timestampSec: interval.sampleSec,
        endSec: interval.endSec,
        path: outPath,
        filename,
      });
    }
  }

  if (frames.length === 0) {
    throw new Error('Não foi possível extrair nenhum frame válido deste vídeo.');
  }

  return { probe, cuts, frames };
}
