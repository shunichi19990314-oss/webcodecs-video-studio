// Pure, DOM-free logic for webcodecs-video-studio.
// All functions are unit-testable in Node; the browser UI (app.js) calls them.

export const FILTERS = [
  { id: 'none', label: 'None' },
  { id: 'grayscale', label: 'Grayscale' },
  { id: 'invert', label: 'Invert' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'pixelate', label: 'Pixelate' },
  { id: 'threshold', label: 'Threshold' },
];

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4];

export const CODEC_CANDIDATES = ['vp9', 'vp8']; // muxer supports VP8/VP9 only

/** Format seconds as mm:ss.t */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/** Number of frames for a clip of `durationSec` at `fps`. */
export function frameCount(durationSec, fps) {
  if (!Number.isFinite(durationSec) || !Number.isFinite(fps) || durationSec <= 0 || fps <= 0) return 0;
  return Math.max(1, Math.round(durationSec * fps));
}

/** Playback duration after applying a speed factor. */
export function speedAdjustedDuration(durationSec, speed) {
  if (!Number.isFinite(durationSec) || !Number.isFinite(speed) || speed <= 0) return durationSec;
  return durationSec / speed;
}

/** Validate a trim range against the source duration. Returns {start,end} or an error string. */
export function validateTrim(start, end, durationSec) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(durationSec)) return 'Invalid numbers';
  if (start < 0 || end > durationSec) return 'Trim range is outside the video';
  if (start >= end) return 'Trim start must be before trim end';
  if (end - start < 0.1) return 'Trimmed clip must be at least 0.1s long';
  return null;
}

/** Build a download filename for an export. */
export function exportFilename(baseName, filterId, speed) {
  const stem = (baseName || 'clip').replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '') || 'clip';
  const speedPart = speed === 1 ? '' : `-${speed}x`;
  return `${stem}-${filterId}${speedPart}.webm`;
}

/** Apply a named filter to raw RGBA pixel data (Uint8ClampedArray). Returns a new array. */
export function applyFilterToPixels(data, width, height, filterId) {
  const out = new Uint8ClampedArray(data);
  if (filterId === 'none') return out;
  for (let i = 0; i < out.length; i += 4) {
    const r = out[i], g = out[i + 1], b = out[i + 2];
    if (filterId === 'grayscale') {
      const v = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      out[i] = out[i + 1] = out[i + 2] = v;
    } else if (filterId === 'invert') {
      out[i] = 255 - r; out[i + 1] = 255 - g; out[i + 2] = 255 - b;
    } else if (filterId === 'sepia') {
      out[i] = Math.min(255, Math.round(0.393 * r + 0.769 * g + 0.189 * b));
      out[i + 1] = Math.min(255, Math.round(0.349 * r + 0.686 * g + 0.168 * b));
      out[i + 2] = Math.min(255, Math.round(0.272 * r + 0.534 * g + 0.131 * b));
    } else if (filterId === 'threshold') {
      const v = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const t = v >= 128 ? 255 : 0;
      out[i] = out[i + 1] = out[i + 2] = t;
    }
  }
  if (filterId === 'pixelate') {
    const block = 12;
    for (let y = 0; y < height; y += block) {
      for (let x = 0; x < width; x += block) {
        const sx = Math.min(x, width - 1), sy = Math.min(y, height - 1);
        const idx = (sy * width + sx) * 4;
        const pr = out[idx], pg = out[idx + 1], pb = out[idx + 2];
        for (let dy = 0; dy < block && y + dy < height; dy++) {
          for (let dx = 0; dx < block && x + dx < width; dx++) {
            const j = ((y + dy) * width + (x + dx)) * 4;
            out[j] = pr; out[j + 1] = pg; out[j + 2] = pb;
          }
        }
      }
    }
  }
  return out;
}

/** Pick the first codec the browser reports as supported (VideoEncoder.isConfigSupported). */
export async function pickCodec(width, height) {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const codec of CODEC_CANDIDATES) {
    try {
      const { supported } = await VideoEncoder.isConfigSupported({
        codec, width, height, bitrate: 5_000_000, framerate: 30,
      });
      if (supported) return codec;
    } catch { /* try next */ }
  }
  return null;
}

/** WebCodecs support summary for the UI. */
export function supportInfo() {
  const hasDecoder = typeof VideoDecoder !== 'undefined';
  const hasEncoder = typeof VideoEncoder !== 'undefined';
  const hasEncodedVideoChunk = typeof EncodedVideoChunk !== 'undefined';
  return {
    webcodecs: hasDecoder && hasEncoder && hasEncodedVideoChunk,
    decoder: hasDecoder,
    encoder: hasEncoder,
  };
}
