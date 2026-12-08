import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FILTERS, SPEEDS, formatTime, frameCount, speedAdjustedDuration,
  validateTrim, exportFilename, applyFilterToPixels, supportInfo,
} from '../video.js';

describe('formatTime', () => {
  it('formats zero', () => assert.equal(formatTime(0), '0:00.0'));
  it('formats minutes and tenths', () => assert.equal(formatTime(65.25), '1:05.3'));
  it('handles invalid input', () => assert.equal(formatTime(NaN), '0:00.0'));
  it('handles negative input', () => assert.equal(formatTime(-3), '0:00.0'));
});

describe('frameCount', () => {
  it('computes frames from duration and fps', () => assert.equal(frameCount(2, 30), 60));
  it('rounds fractional frames', () => assert.equal(frameCount(0.1, 24), 2));
  it('returns 0 for invalid input', () => {
    assert.equal(frameCount(0, 30), 0);
    assert.equal(frameCount(2, 0), 0);
    assert.equal(frameCount(-1, 30), 0);
  });
});

describe('speedAdjustedDuration', () => {
  it('halves duration at 2x', () => assert.equal(speedAdjustedDuration(10, 2), 5));
  it('doubles duration at 0.5x', () => assert.equal(speedAdjustedDuration(10, 0.5), 20));
  it('returns input for invalid speed', () => assert.equal(speedAdjustedDuration(10, 0), 10));
});

describe('validateTrim', () => {
  it('accepts a valid range', () => assert.equal(validateTrim(1, 5, 10), null));
  it('rejects start >= end', () => assert.match(validateTrim(6, 5, 10), /before/));
  it('rejects a too-short clip', () => assert.match(validateTrim(1, 1.05, 10), /0\.1s/));
  it('rejects ranges outside the video', () => assert.match(validateTrim(0, 11, 10), /outside/));
  it('rejects negative start', () => assert.match(validateTrim(-1, 5, 10), /outside/));
});

describe('exportFilename', () => {
  it('builds a webm name', () => assert.equal(exportFilename('party.mp4', 'grayscale', 1), 'party-grayscale.webm'));
  it('adds the speed suffix', () => assert.equal(exportFilename('party.mp4', 'none', 2), 'party-none-2x.webm'));
  it('sanitizes weird names', () => assert.equal(exportFilename('my clip!.mov', 'invert', 1), 'my-clip-invert.webm'));
  it('falls back to clip', () => assert.equal(exportFilename('', 'none', 1), 'clip-none.webm'));
});

describe('applyFilterToPixels', () => {
  const px = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
  it('none leaves pixels unchanged', () => {
    assert.deepEqual([...applyFilterToPixels(px, 2, 2, 'none')], [...px]);
  });
  it('grayscale equalizes channels', () => {
    const out = applyFilterToPixels(px, 2, 2, 'grayscale');
    assert.equal(out[0], out[1]);
    assert.equal(out[0], out[2]);
    assert.ok(out[0] > 50 && out[0] < 60); // 0.2126*255 ≈ 54
  });
  it('invert flips channels', () => {
    const out = applyFilterToPixels(px, 2, 2, 'invert');
    assert.deepEqual([out[0], out[1], out[2]], [0, 255, 255]);
  });
  it('threshold binarizes', () => {
    const out = applyFilterToPixels(px, 2, 2, 'threshold');
    assert.equal(out[0], 0); // dark red -> black
    assert.equal(out[12], 255); // white -> white
  });
  it('pixelate fills blocks with the top-left color', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4).fill(0);
    for (let i = 0; i < data.length; i += 4) { data[i] = 10; data[i + 3] = 255; }
    data[0] = 200;
    const out = applyFilterToPixels(data, 4, 4, 'pixelate');
    assert.equal(out[4], 200); // neighbour inside the 12px block takes top-left red
  });
  it('does not mutate the input', () => {
    const copy = new Uint8ClampedArray(px);
    applyFilterToPixels(px, 2, 2, 'invert');
    assert.deepEqual([...px], [...copy]);
  });
});

describe('constants', () => {
  it('has six filters including none', () => {
    assert.equal(FILTERS.length, 6);
    assert.ok(FILTERS.some((f) => f.id === 'none'));
  });
  it('speeds include 1x', () => assert.ok(SPEEDS.includes(1)));
});

describe('supportInfo', () => {
  it('returns a boolean summary', () => {
    const info = supportInfo();
    assert.equal(typeof info.webcodecs, 'boolean');
    assert.equal(typeof info.decoder, 'boolean');
    assert.equal(typeof info.encoder, 'boolean');
  });
});
