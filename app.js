import {
  FILTERS, SPEEDS, formatTime, frameCount, speedAdjustedDuration,
  validateTrim, exportFilename, applyFilterToPixels, pickCodec, supportInfo,
} from './video.js';
import { muxWebM } from './muxer.js';

const $ = (id) => document.getElementById(id);

const els = {
  dropZone: $('drop-zone'), fileInput: $('file-input'), sampleBtn: $('sample-btn'),
  video: $('video'), canvas: $('canvas'), support: $('support'),
  fileInfo: $('file-info'), filterSelect: $('filter-select'), speedSelect: $('speed-select'),
  trimStart: $('trim-start'), trimEnd: $('trim-end'), trimLabel: $('trim-label'),
  processBtn: $('process-btn'), downloadLink: $('download-link'),
  progress: $('progress'), progressBar: $('progress-bar'), progressText: $('progress-text'),
  status: $('status'), previewNote: $('preview-note'),
};

let sourceBlob = null;
let sourceName = 'clip';
let sourceDuration = 0;
let sourceWidth = 0;
let sourceHeight = 0;
let sourceFps = 30;
let previewRaf = 0;
let processing = false;

const ctx = els.canvas.getContext('2d');

function setStatus(msg, isError = false) {
  els.status.textContent = msg;
  els.status.classList.toggle('error', isError);
}

function initSelectors() {
  for (const f of FILTERS) {
    const o = document.createElement('option');
    o.value = f.id; o.textContent = f.label;
    els.filterSelect.appendChild(o);
  }
  for (const s of SPEEDS) {
    const o = document.createElement('option');
    o.value = String(s); o.textContent = `${s}×`;
    if (s === 1) o.selected = true;
    els.speedSelect.appendChild(o);
  }
}

function showSupport() {
  const info = supportInfo();
  const items = [
    ['VideoDecoder', info.decoder],
    ['VideoEncoder', info.encoder],
    ['WebCodecs (full pipeline)', info.webcodecs],
  ];
  els.support.innerHTML = items.map(([name, ok]) =>
    `<span class="badge ${ok ? 'ok' : 'no'}">${ok ? '✓' : '✗'} ${name}</span>`).join(' ');
  if (!info.webcodecs) {
    els.previewNote.textContent = 'WebCodecs is not available in this browser — preview filters still work, but export needs Chrome / Edge 94+.';
  }
}

async function loadSource(blob, name) {
  sourceBlob = blob;
  sourceName = name;
  const url = URL.createObjectURL(blob);
  els.video.src = url;
  await new Promise((resolve, reject) => {
    els.video.onloadedmetadata = resolve;
    els.video.onerror = () => reject(new Error('Could not load this video file.'));
  });
  sourceDuration = els.video.duration;
  sourceWidth = els.video.videoWidth;
  sourceHeight = els.video.videoHeight;
  els.canvas.width = sourceWidth;
  els.canvas.height = sourceHeight;
  els.trimStart.max = sourceDuration;
  els.trimEnd.max = sourceDuration;
  els.trimEnd.value = sourceDuration;
  els.trimStart.value = 0;
  updateTrimLabel();
  els.fileInfo.textContent =
    `${name} — ${sourceWidth}×${sourceHeight}, ${formatTime(sourceDuration)}` +
    (Number.isFinite(sourceDuration) ? `, ~${frameCount(sourceDuration, 30)} frames @30fps` : '');
  els.processBtn.disabled = false;
  setStatus('Video loaded. Pick a filter, trim and speed, then press Process & Export.');
  startPreview();
}

function updateTrimLabel() {
  const s = parseFloat(els.trimStart.value) || 0;
  const e = parseFloat(els.trimEnd.value) || 0;
  els.trimLabel.textContent = `${formatTime(s)} – ${formatTime(e)} (${formatTime(Math.max(0, e - s))} kept)`;
}

function drawPreviewFrame() {
  if (!sourceBlob || els.video.readyState < 2) return;
  ctx.drawImage(els.video, 0, 0, sourceWidth, sourceHeight);
  const filterId = els.filterSelect.value;
  if (filterId !== 'none') {
    const img = ctx.getImageData(0, 0, sourceWidth, sourceHeight);
    const out = applyFilterToPixels(img.data, sourceWidth, sourceHeight, filterId);
    ctx.putImageData(new ImageData(out, sourceWidth, sourceHeight), 0, 0);
  }
}

function startPreview() {
  cancelAnimationFrame(previewRaf);
  const loop = () => {
    drawPreviewFrame();
    previewRaf = requestAnimationFrame(loop);
  };
  loop();
}

/** Generate a 3-second animated sample clip in-browser (no download needed). */
async function generateSample() {
  setStatus('Generating a sample clip…');
  els.sampleBtn.disabled = true;
  try {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 360;
    const cctx = c.getContext('2d');
    const stream = c.captureStream(30);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm', videoBitsPerSecond: 4_000_000 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise((resolve) => { rec.onstop = resolve; });
    rec.start();
    const t0 = performance.now();
    await new Promise((resolve) => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        const grad = cctx.createLinearGradient(0, 0, 640, 360);
        grad.addColorStop(0, `hsl(${(t * 60) % 360}, 70%, 55%)`);
        grad.addColorStop(1, `hsl(${(t * 60 + 120) % 360}, 70%, 40%)`);
        cctx.fillStyle = grad;
        cctx.fillRect(0, 0, 640, 360);
        cctx.fillStyle = '#fff';
        cctx.beginPath();
        cctx.arc(320 + Math.sin(t * 2) * 180, 180 + Math.cos(t * 3) * 90, 48, 0, Math.PI * 2);
        cctx.fill();
        cctx.fillStyle = '#111';
        cctx.font = 'bold 42px sans-serif';
        cctx.textAlign = 'center';
        cctx.fillText('WebCodecs Studio', 320, 330);
        if (t < 3) requestAnimationFrame(tick); else resolve();
      };
      tick();
    });
    rec.stop();
    await done;
    await loadSource(new Blob(chunks, { type: 'video/webm' }), 'sample-clip.webm');
  } catch (err) {
    setStatus(`Sample generation failed: ${err.message}`, true);
  } finally {
    els.sampleBtn.disabled = false;
  }
}

async function processAndExport() {
  if (!sourceBlob || processing) return;
  const info = supportInfo();
  if (!info.webcodecs) {
    setStatus('Export needs WebCodecs (Chrome / Edge 94+). Preview filters still work above.', true);
    return;
  }
  const start = parseFloat(els.trimStart.value) || 0;
  const end = parseFloat(els.trimEnd.value) || sourceDuration;
  const err = validateTrim(start, end, sourceDuration);
  if (err) { setStatus(err, true); return; }
  const filterId = els.filterSelect.value;
  const speed = parseFloat(els.speedSelect.value) || 1;
  const codec = await pickCodec(sourceWidth, sourceHeight);
  if (!codec) { setStatus('No supported encoder codec found in this browser.', true); return; }

  processing = true;
  els.processBtn.disabled = true;
  els.progress.hidden = false;
  els.downloadLink.hidden = true;
  setStatus('Decoding & re-encoding…');

  const outDuration = speedAdjustedDuration(end - start, speed);
  const totalFrames = frameCount(outDuration, sourceFps);
  let processed = 0;
  let lastTimestamp = 0;
  const chunks = [];

  const encoder = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ type: chunk.type, timestamp: chunk.timestamp, duration: chunk.duration || 0, data });
    },
    error: (e) => setStatus(`Encoder error: ${e.message}`, true),
  });
  encoder.configure({ codec, width: sourceWidth, height: sourceHeight, bitrate: 5_000_000, framerate: sourceFps });

  const tmp = document.createElement('canvas');
  tmp.width = sourceWidth; tmp.height = sourceHeight;
  const tctx = tmp.getContext('2d', { willReadFrequently: true });

  // Frame source: seek the <video> element step by step (works with any
  // format the browser can play — no WebM demuxer needed).
  const frameInterval = 1 / sourceFps;
  const seekTo = (t) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { els.video.removeEventListener('seeked', onSeek); reject(new Error('Seek timed out')); }, 5000);
    const onSeek = () => { clearTimeout(timer); els.video.removeEventListener('seeked', onSeek); resolve(); };
    els.video.addEventListener('seeked', onSeek);
    els.video.currentTime = Math.min(t, sourceDuration - 0.01);
  });

  try {
    for (let i = 0; i < totalFrames; i++) {
      const srcTime = start + (i * frameInterval) * speed;
      if (srcTime > end) break;
      await seekTo(srcTime);
      tctx.drawImage(els.video, 0, 0, sourceWidth, sourceHeight);
      if (filterId !== 'none') {
        const img = tctx.getImageData(0, 0, sourceWidth, sourceHeight);
        const out = applyFilterToPixels(img.data, sourceWidth, sourceHeight, filterId);
        tctx.putImageData(new ImageData(out, sourceWidth, sourceHeight), 0, 0);
      }
      const outTs = Math.round(i * frameInterval * 1e6);
      const vf = new VideoFrame(tmp, { timestamp: outTs });
      encoder.encode(vf, { keyFrame: processed % 60 === 0 });
      vf.close();
      lastTimestamp = outTs;
      processed++;
      const pct = Math.min(100, Math.round((processed / Math.max(1, totalFrames)) * 100));
      els.progressBar.style.width = `${pct}%`;
      els.progressText.textContent = `Processing frame ${processed} / ~${totalFrames} (${pct}%)`;
    }
    await encoder.flush();
    encoder.close();

    const webm = muxWebM(chunks, { codec, width: sourceWidth, height: sourceHeight });
    const blob = new Blob([webm], { type: 'video/webm' });
    const url = URL.createObjectURL(blob);
    els.downloadLink.href = url;
    els.downloadLink.download = exportFilename(sourceName, filterId, speed);
    els.downloadLink.hidden = false;
    els.progressText.textContent = `Done — ${processed} frames, ${formatTime(outDuration)} exported.`;
    setStatus('Export ready. Click the download link below.');
  } catch (e) {
    setStatus(`Processing failed: ${e.message}`, true);
  } finally {
    processing = false;
    els.processBtn.disabled = false;
  }
}

// Events
els.fileInput.addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) loadSource(f, f.name).catch((err) => setStatus(err.message, true));
});
els.dropZone.addEventListener('dragover', (e) => { e.preventDefault(); els.dropZone.classList.add('drag'); });
els.dropZone.addEventListener('dragleave', () => els.dropZone.classList.remove('drag'));
els.dropZone.addEventListener('drop', (e) => {
  e.preventDefault(); els.dropZone.classList.remove('drag');
  const f = e.dataTransfer.files[0];
  if (f) loadSource(f, f.name).catch((err) => setStatus(err.message, true));
});
els.sampleBtn.addEventListener('click', generateSample);
els.trimStart.addEventListener('input', updateTrimLabel);
els.trimEnd.addEventListener('input', updateTrimLabel);
els.processBtn.addEventListener('click', processAndExport);

initSelectors();
showSupport();
