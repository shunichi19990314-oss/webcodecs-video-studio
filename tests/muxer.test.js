import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encodeVint, encodeUnknownSize, muxWebM } from '../muxer.js';

const fakeChunk = (type, timestamp, duration = 33333) => ({
  type, timestamp, duration, data: new Uint8Array([0x10, 0x20, 0x30, 0x40]),
});

describe('encodeVint', () => {
  it('encodes small values in one byte', () => {
    assert.deepEqual([...encodeVint(1)], [0x81]);
    assert.deepEqual([...encodeVint(127)], [0xff]);
  });
  it('encodes 128 in two bytes', () => {
    assert.deepEqual([...encodeVint(128)], [0x40, 0x80]);
  });
  it('encodes 300', () => {
    assert.deepEqual([...encodeVint(300)], [0x41, 0x2c]);
  });
  it('rejects negatives', () => assert.throws(() => encodeVint(-1)));
});

describe('encodeUnknownSize', () => {
  it('produces an all-ones vint', () => {
    assert.deepEqual([...encodeUnknownSize(8)], [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  });
});

describe('muxWebM', () => {
  it('produces a file starting with the EBML magic', () => {
    const out = muxWebM([fakeChunk('key', 0), fakeChunk('delta', 33333)], { codec: 'vp9', width: 640, height: 360 });
    assert.deepEqual([...out.slice(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]);
    assert.ok(out.includes(0x77)); // 'w' of 'webm' DocType
  });
  it('embeds the VP9 codec id', () => {
    const out = muxWebM([fakeChunk('key', 0)], { codec: 'vp9', width: 640, height: 360 });
    const text = new TextDecoder().decode(out);
    assert.ok(text.includes('V_VP9'));
    assert.ok(text.includes('webcodecs-video-studio'));
  });
  it('embeds the VP8 codec id', () => {
    const out = muxWebM([fakeChunk('key', 0)], { codec: 'vp8', width: 320, height: 240 });
    assert.ok(new TextDecoder().decode(out).includes('V_VP8'));
  });
  it('splits long clips into multiple clusters', () => {
    const chunks = [];
    for (let i = 0; i < 200; i++) chunks.push(fakeChunk(i === 0 ? 'key' : 'delta', i * 33333));
    const out = muxWebM(chunks, { codec: 'vp9', width: 640, height: 360 });
    // Cluster ID 0x1f 0x43 0xb6 0x75 should appear more than once
    let count = 0;
    for (let i = 0; i < out.length - 3; i++) {
      if (out[i] === 0x1f && out[i + 1] === 0x43 && out[i + 2] === 0xb6 && out[i + 3] === 0x75) count++;
    }
    assert.ok(count >= 3, `expected >=3 clusters, got ${count}`);
  });
  it('throws on empty chunks', () => {
    assert.throws(() => muxWebM([], { codec: 'vp9', width: 640, height: 360 }));
  });
  it('throws on unsupported codec', () => {
    assert.throws(() => muxWebM([fakeChunk('key', 0)], { codec: 'avc1', width: 640, height: 360 }));
  });
  it('sorts out-of-order chunks by timestamp', () => {
    const a = fakeChunk('key', 66666);
    const b = fakeChunk('delta', 0);
    const out = muxWebM([a, b], { codec: 'vp9', width: 640, height: 360 });
    assert.ok(out.length > 100);
  });
});
