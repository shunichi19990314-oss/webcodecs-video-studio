// Minimal WebM (EBML) muxer for VideoEncoder output — pure functions, Node-testable.
// Input chunks: [{ type: 'key'|'delta', timestamp (us), duration (us), data: Uint8Array }]
// Supports VP8 / VP9 (CodecPrivate may be empty); a new Cluster starts every 2s
// so SimpleBlock timecodes stay inside int16 range.

const ID_EBML = [0x1a, 0x45, 0xdf, 0xa3];
const ID_SEGMENT = [0x18, 0x53, 0xbb, 0x6b];
const ID_INFO = [0x15, 0x49, 0xa9, 0x66];
const ID_TIMESTAMP_SCALE = [0x2a, 0xd7, 0xb1];
const ID_MUXING_APP = [0x4d, 0x80];
const ID_WRITING_APP = [0x57, 0x41];
const ID_DURATION = [0x44, 0x89];
const ID_TRACKS = [0x16, 0x54, 0xae, 0x6b];
const ID_TRACK_ENTRY = [0xae];
const ID_TRACK_NUMBER = [0xd7];
const ID_TRACK_UID = [0x73, 0xc5];
const ID_TRACK_TYPE = [0x83];
const ID_CODEC_ID = [0x86];
const ID_VIDEO = [0xe0];
const ID_PIXEL_WIDTH = [0xb0];
const ID_PIXEL_HEIGHT = [0xba];
const ID_CLUSTER = [0x1f, 0x43, 0xb6, 0x75];
const ID_TIMESTAMP = [0xe7];
const ID_SIMPLE_BLOCK = [0xa3];

/** Encode an EBML variable-length integer (value < 2^56). */
export function encodeVint(value) {
  if (!Number.isInteger(value) || value < 0) throw new Error('encodeVint needs a non-negative integer');
  let bytes = 1;
  while (value >= (1 << (7 * bytes))) bytes++;
  const out = new Uint8Array(bytes);
  let v = value;
  for (let i = bytes - 1; i >= 0; i--) { out[i] = v & 0xff; v >>= 8; }
  out[0] |= 1 << (8 - bytes);
  return out;
}

/** Encode an EBML element size as an "unknown" (all-bits-set) vint of `bytes` length. */
export function encodeUnknownSize(bytes) {
  const out = new Uint8Array(bytes).fill(0xff);
  out[0] = (1 << (8 - bytes)) | (0xff >> bytes);
  return out;
}

function concat(...arrays) {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

function element(id, payload) {
  return concat(new Uint8Array(id), encodeVint(payload.length), payload);
}

function uintValue(n) {
  if (n === 0) return new Uint8Array([0]);
  const bytes = [];
  let v = n;
  while (v > 0) { bytes.unshift(v & 0xff); v >>= 8; }
  return new Uint8Array(bytes);
}

function float64(n) {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, n);
  return new Uint8Array(buf);
}

function ascii(s) {
  return new TextEncoder().encode(s);
}

function ebmlHeader() {
  return element(ID_EBML, concat(
    element([0x42, 0x86], uintValue(1)), // EBMLVersion
    element([0x42, 0xf7], uintValue(1)), // EBMLReadVersion
    element([0x42, 0xf2], uintValue(4)), // EBMLMaxIDLength
    element([0x42, 0xf3], uintValue(8)), // EBMLMaxSizeLength
    element([0x42, 0x82], ascii('webm')), // DocType
    element([0x42, 0x87], uintValue(4)), // DocTypeVersion
    element([0x42, 0x85], uintValue(2)), // DocTypeReadVersion
  ));
}

function info(durationMs) {
  const parts = [
    element(ID_TIMESTAMP_SCALE, uintValue(1_000_000)),
    element(ID_MUXING_APP, ascii('webcodecs-video-studio')),
    element(ID_WRITING_APP, ascii('webcodecs-video-studio')),
  ];
  if (Number.isFinite(durationMs) && durationMs > 0) parts.push(element(ID_DURATION, float64(durationMs)));
  return element(ID_INFO, concat(...parts));
}

function tracks(codec, width, height) {
  const codecId = codec === 'vp9' ? 'V_VP9' : 'V_VP8';
  const video = element(ID_VIDEO, concat(
    element(ID_PIXEL_WIDTH, uintValue(width)),
    element(ID_PIXEL_HEIGHT, uintValue(height)),
  ));
  const entry = element(ID_TRACK_ENTRY, concat(
    element(ID_TRACK_NUMBER, uintValue(1)),
    element(ID_TRACK_UID, uintValue(1)),
    element(ID_TRACK_TYPE, uintValue(1)),
    element(ID_CODEC_ID, ascii(codecId)),
    video,
  ));
  return element(ID_TRACKS, entry);
}

function simpleBlock(chunk, clusterStartMs) {
  const timecode = Math.round(chunk.timestamp / 1000) - clusterStartMs;
  if (timecode < -32768 || timecode > 32767) throw new Error('SimpleBlock timecode out of range');
  const header = new Uint8Array(4);
  header[0] = 0x81; // track 1, vint
  header[1] = (timecode >> 8) & 0xff;
  header[2] = timecode & 0xff;
  header[3] = chunk.type === 'key' ? 0x80 : 0x00; // keyframe flag
  return element(ID_SIMPLE_BLOCK, concat(header, chunk.data));
}

function cluster(chunks, clusterStartMs) {
  const blocks = chunks.map((c) => simpleBlock(c, clusterStartMs));
  return element(ID_CLUSTER, concat(element(ID_TIMESTAMP, uintValue(clusterStartMs)), ...blocks));
}

/** Mux encoded chunks into a complete WebM file. Returns Uint8Array. */
export function muxWebM(chunks, { codec, width, height }) {
  if (!chunks.length) throw new Error('No encoded chunks to mux');
  if (!['vp8', 'vp9'].includes(codec)) throw new Error(`Unsupported codec for muxer: ${codec}`);
  const sorted = [...chunks].sort((a, b) => a.timestamp - b.timestamp);
  const durationMs = Math.round((sorted[sorted.length - 1].timestamp + (sorted[sorted.length - 1].duration || 0)) / 1000);

  // Split into clusters of at most 2000 ms.
  const clusters = [];
  let current = [];
  let clusterStart = Math.round(sorted[0].timestamp / 1000);
  for (const c of sorted) {
    const ms = Math.round(c.timestamp / 1000);
    if (ms - clusterStart >= 2000 && current.length) {
      clusters.push(cluster(current, clusterStart));
      current = [];
      clusterStart = ms;
    }
    current.push(c);
  }
  if (current.length) clusters.push(cluster(current, clusterStart));

  const segmentPayload = concat(info(durationMs), tracks(codec, width, height), ...clusters);
  return concat(
    ebmlHeader(),
    new Uint8Array(ID_SEGMENT),
    encodeUnknownSize(8),
    segmentPayload,
  );
}
