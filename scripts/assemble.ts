import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[token.slice(2)] = next;
      i++;
    } else {
      args[token.slice(2)] = 'true';
    }
  }
  return args;
}

function run(command: string, commandArgs: string[]): string {
  const result = spawnSync(command, commandArgs, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${command} exited ${result.status}\n${result.stdout}\n${result.stderr}`);
  }
  return `${result.stdout}${result.stderr}`;
}

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(path));
    else if (entry.name.endsWith('.png')) found.push(path);
  }
  return found;
}

const args = parseArgs(process.argv.slice(2));
const framesDir = args['frames-dir'] ?? 'frames';
const fps = Number(args.fps ?? 24);
const outFile = args.out ?? 'out/animation.mp4';
const previewFile = args.preview ?? 'out/preview.png';
const reportFile = args.report ?? 'out/render-report.json';
const crf = args.crf ?? '20';

if (!existsSync(framesDir)) {
  console.error(`[assemble] frames directory "${framesDir}" does not exist`);
  process.exit(1);
}

const frames = walk(framesDir)
  .map((path) => ({ path, index: Number(/frame_(\d+)\.png$/.exec(path)?.[1] ?? NaN) }))
  .filter((entry) => Number.isFinite(entry.index))
  .sort((a, b) => a.index - b.index);

if (frames.length === 0) {
  console.error('[assemble] no frames found');
  process.exit(1);
}

const expected = args.expected ? Number(args.expected) : frames.length;
const missing: number[] = [];
for (let i = 0; i < expected; i++) {
  if (!frames.some((frame) => frame.index === i)) missing.push(i);
}

if (missing.length > 0) {
  console.error(`[assemble] missing ${missing.length} frame(s): ${missing.slice(0, 20).join(', ')}`);
  process.exit(1);
}

// Rename into a clean, contiguous sequence so ffmpeg cannot skip gaps.
const orderedDir = join('out', 'frames-ordered');
mkdirSync(orderedDir, { recursive: true });
frames
  .filter((frame) => frame.index < expected)
  .forEach((frame, order) => {
    copyFileSync(frame.path, join(orderedDir, `frame_${String(order).padStart(5, '0')}.png`));
  });

mkdirSync('out', { recursive: true });

const audioFile = args.audio && existsSync(args.audio) ? args.audio : null;
if (args.audio && !audioFile) {
  console.warn(`[assemble] audio "${args.audio}" not found — encoding silent video`);
}

console.log(
  `[assemble] encoding ${expected} frames at ${fps} fps → ${outFile}${audioFile ? ` (audio: ${audioFile})` : ' (silent)'}`
);
const ffmpegArgs = [
  '-y',
  '-framerate',
  String(fps),
  '-i',
  join(orderedDir, 'frame_%05d.png')
];
if (audioFile) ffmpegArgs.push('-i', audioFile);
ffmpegArgs.push(
  '-map',
  '0:v:0',
  ...(audioFile ? ['-map', '1:a:0'] : []),
  '-c:v',
  'libx264',
  '-preset',
  'medium',
  '-crf',
  crf,
  '-pix_fmt',
  'yuv420p',
  ...(audioFile ? ['-c:a', 'aac', '-b:a', '128k', '-shortest'] : []),
  '-movflags',
  '+faststart',
  outFile
);
const ffmpeg = spawnSync('ffmpeg', ffmpegArgs, { encoding: 'utf8' });

if (ffmpeg.status !== 0) {
  console.error(ffmpeg.stdout);
  console.error(ffmpeg.stderr);
  process.exit(1);
}

const probeRaw = run('ffprobe', [
  '-v',
  'error',
  '-count_frames',
  '-select_streams',
  'v:0',
  '-show_entries',
  'stream=nb_read_frames,width,height,r_frame_rate,codec_name',
  '-show_entries',
  'format=duration,size',
  '-of',
  'json',
  outFile
]);

const probe = JSON.parse(probeRaw) as {
  streams: { nb_read_frames: string; width: number; height: number; r_frame_rate: string; codec_name: string }[];
  format: { duration: string; size: string };
};

const stream = probe.streams[0];
const encodedFrames = Number(stream.nb_read_frames);
const sizeBytes = Number(probe.format.size);
const issues: string[] = [];

if (encodedFrames !== expected) issues.push(`encoded ${encodedFrames} frames, expected ${expected}`);
if (!stream.codec_name.includes('264')) issues.push(`unexpected codec ${stream.codec_name}`);
if (sizeBytes < 1024) issues.push(`output is suspiciously small (${sizeBytes} bytes)`);

// Preview still: use the midpoint frame so the poster shows the animated pose.
const previewIndex = Math.min(expected - 1, Math.floor(expected / 2));
copyFileSync(join(orderedDir, `frame_${String(previewIndex).padStart(5, '0')}.png`), previewFile);

const report = {
  ok: issues.length === 0,
  output: outFile,
  preview: previewFile,
  fps,
  expectedFrames: expected,
  encodedFrames,
  durationSeconds: Number(probe.format.duration),
  width: stream.width,
  height: stream.height,
  codec: stream.codec_name,
  audio: audioFile,
  sizeBytes,
  sizeMB: Number((sizeBytes / 1024 / 1024).toFixed(2)),
  issues,
  timestamp: new Date().toISOString()
};

writeFileSync(reportFile, JSON.stringify(report, null, 2));
writeFileSync('out/ffprobe.json', probeRaw);
console.log(`[assemble] ${JSON.stringify(report, null, 2)}`);
console.log(`[assemble] file size: ${(statSync(outFile).size / 1024 / 1024).toFixed(2)} MB`);

if (issues.length > 0) {
  console.error(`[assemble] validation failed: ${issues.join('; ')}`);
  process.exit(1);
}
