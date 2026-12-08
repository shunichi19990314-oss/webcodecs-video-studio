# WebCodecs Video Studio 🎬

**Edit video entirely in your browser with the WebCodecs API — trim, change speed, apply filters and export WebM. No upload, no server, no install.**

🔗 **Live demo:** https://shunichi19990314-oss.github.io/webcodecs-video-studio/

## What's new — why this is different

Most "online video editors" upload your footage to a server (or are closed-source SaaS). Desktop editors need an install and ffmpeg. **WebCodecs** (stable in Chrome/Edge since 2022) exposes the browser's own hardware video codecs to JavaScript — and almost no open-source tool uses it end-to-end:

- **Real encode, not a screen recording.** Frames are re-encoded with `VideoEncoder` (VP9/VP8, hardware-accelerated where available) — the same path professional web apps use.
- **Hand-written WebM muxer.** Encoded chunks are packed into a playable `.webm` file by a ~150-line EBML writer in `muxer.js` — no ffmpeg.wasm, no 30 MB download. The muxer is pure functions and fully unit-tested in Node.
- **Zero-dependency, offline-capable.** No CDN, no model download, no build step. A built-in animated sample clip (generated with `<canvas>` + `MediaRecorder`) means the demo works even with no file at hand.
- **Frame-accurate pipeline you can read:** seek the `<video>` element → draw to canvas → filter pixels in JS → `VideoFrame` → `VideoEncoder` → EBML muxer → download.

## Features

- Load a video by file picker or drag & drop (any format your browser can play)
- Generate a 3-second animated sample clip in-browser — no file needed
- Live filtered preview (canvas, before export)
- Filters: None / Grayscale / Invert / Sepia / Pixelate / Threshold
- Speed: 0.25× – 4×
- Trim by start/end time (validated, min 0.1 s)
- Export to `.webm` (VP9 preferred, VP8 fallback) with progress bar
- Support badges show exactly which WebCodecs pieces your browser has
- Graceful fallback: without WebCodecs the filter preview still works; export explains what's missing instead of a blank page

## Usage

1. Open the [live demo](https://shunichi19990314-oss.github.io/webcodecs-video-studio/) (Chrome / Edge 94+ for export).
2. Drop a video file, or click **Generate a sample clip**.
3. Pick a filter, speed and trim range — watch the live preview.
4. Click **Process & Export WebM**, then download the result.

Or serve locally: any static server works, e.g. `python3 -m http.server` in this folder.

## How it works

```
video file ──▶ <video> element (seek frame by frame)
        ──▶ canvas (drawImage + pixel filter from video.js)
        ──▶ VideoFrame ──▶ VideoEncoder (VP9/VP8)
        ──▶ muxer.js (EBML / WebM writer, clusters every 2 s)
        ──▶ downloadable .webm Blob
```

Frame rate is assumed 30 fps for exports. Filter math (`video.js`) and the muxer (`muxer.js`) are pure, DOM-free modules covered by `node:test` suites.

## Development

```sh
npm test        # node:test suites (video logic + muxer)
```

No build step, no dependencies.

## Browser support

| Feature | Chrome / Edge | Firefox | Safari |
| --- | --- | --- | --- |
| Filter preview | ✅ | ✅ | ✅ |
| WebM export (WebCodecs) | ✅ 94+ | ❌ (VideoEncoder behind flag) | ❌ |

## License

MIT — see [LICENSE](LICENSE).

---

## 日本語の説明

**WebCodecs API を使って、ブラウザだけで動画編集ができるツールです。** トリミング、速度変更、フィルタ適用、WebM書き出しまで、サーバへのアップロードなし・インストールなしで完結します。

### 何が新しいのか

- 多くの「オンライン動画編集」は動画をサーバに送りますが、このツールはブラウザ内蔵のハードウェアコーデックを直接使う **WebCodecs** で再エンコードします。
- ffmpeg.wasm のような大きなライブラリは使わず、**約150行の自作EBMLライタ（muxer.js）** で `.webm` ファイルを組み立てます。Node のテストで検証済みです。
- ファイルが無くても、ブラウザ内で生成するアニメーションのサンプルクリップでデモを試せます。

### 使い方

1. [ライブデモ](https://shunichi19990314-oss.github.io/webcodecs-video-studio/) を開く（書き出しには Chrome / Edge 94+ が必要）。
2. 動画ファイルをドロップするか、「Generate a sample clip」を押す。
3. フィルタ・速度・トリミング範囲を選んでプレビューを確認。
4. 「Process & Export WebM」を押してダウンロード。
