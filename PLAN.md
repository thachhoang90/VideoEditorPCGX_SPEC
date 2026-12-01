# PLAN.md — Video Editor PCGX - thsky

Kế hoạch build theo SPEC.md (bản gốc lưu ở `SPEC.md`). File này ghi kiến trúc, cấu trúc thư mục, thư viện (kèm phiên bản) và danh sách việc theo giai đoạn G1–G5.

## 0. Ghi chú về nguồn tài liệu

Mạng của môi trường build chặn các trang tài liệu (mediabunny.dev, ai.google.dev, elevenlabs.io, electronjs.org, electron.build). Tài liệu hiện hành được đọc qua nguồn thay thế, vẫn là nguồn chính thức:

| Thư viện/API | Nguồn đã đọc |
|---|---|
| Mediabunny 1.66.5 | Thư mục `docs/guide/*.md` trong repo GitHub chính thức (raw.githubusercontent.com) + `mediabunny.d.ts` |
| MediaPipe Tasks Vision 1.2.3 | `vision.d.ts` trong gói npm (JSDoc), URL model trên storage.googleapis.com |
| ElevenLabs Speech to Text | Typings sinh từ OpenAPI trong SDK chính thức `@elevenlabs/elevenlabs-js` 2.80.0 (endpoint `POST /v1/speech-to-text`, model `scribe_v2`, header `xi-api-key`) |
| Gemini API | Discovery document REST v1beta (revision 20261130) tại generativelanguage.googleapis.com, README `@google/genai` 3.6.1, cookbook chính thức trên GitHub (model Flash hiện hành: `gemini-3.8-flash`) |
| Electron 45 | `docs/api/*.md` trong repo electron/electron; `electron.d.ts` của gói đã cài |
| electron-builder 26.18.0 | `app-builder-lib/scheme.json` (schema cấu hình có mô tả) |

CORS đã kiểm tra thực tế bằng preflight: Gemini `generateContent` và `upload/v1beta/files` cho phép gọi từ trình duyệt. ElevenLabs không kiểm tra được từ môi trường build (proxy chặn host) → ghi vào KNOWN_ISSUES.md; bản Electron luôn gọi API qua main process nên không phụ thuộc CORS.

## 1. Kiến trúc

```
┌──────────────── Renderer (React, main thread) ────────────────┐
│ UI (TopBar, LeftPanel, Preview, RightPanel, Timeline)          │
│ Zustand store: ProjectDoc (undo/redo bằng lịch sử lệnh)        │
│ PreviewEngine: 2 thẻ <video> luân phiên + canvas vẽ crop        │
│ OutputSink: ghi file xuất (File System Access / Electron IPC)  │
│ AI pipeline: http client (fetch trực tiếp | IPC main process)  │
└───────┬──────────────────────┬──────────────────────┬─────────┘
        │ postMessage           │                      │
┌───────▼────────┐   ┌──────────▼─────────┐   ┌────────▼─────────┐
│ analysis.worker│   │ export.worker       │   │ audio.worker      │
│ Mediabunny     │   │ Mediabunny decode → │   │ tách audio Opus    │
│ decode + phân  │   │ OffscreenCanvas →   │   │ mono 64 kbps, proxy│
│ tích + MediaPipe│  │ H.264/AAC MP4       │   │ 360p cho Gemini    │
└────────────────┘   └─────────────────────┘   └──────────────────┘
```

- Một codebase web (Vite + TypeScript + React). Bản Windows = chính bản build đó chạy trong Electron, phục vụ qua scheme riêng `app://` (secure context, Worker/WASM/WebCodecs hoạt động như web).
- Logic thuần (timeline, crop, làm mượt, chọn đoạn, snap, hậu xử lý AI, đọc/ghi .timeline.json) nằm ở `src/core`, không phụ thuộc DOM, có unit test.
- Media xử lý bằng Mediabunny trong Web Worker. Không dùng ffmpeg.wasm (không có việc nào Mediabunny không làm được).
- Đọc file theo luồng: `BlobSource(File)` (cache 8 MiB) → không nạp cả file vào RAM. Xem trước dùng object URL của File (trình duyệt tự đọc theo đoạn).
- Ghi file xuất: worker dùng `StreamTarget` → chunk `{data, position}` gửi về main thread (có ack để tạo backpressure) → `FileSystemWritableFileStream` (web) hoặc IPC ghi theo vị trí (Electron). Hủy: `worker.terminate()` + `writable.abort()`.
- AAC: dùng encoder WebCodecs của trình duyệt; nếu không có (Chromium Linux) thì đăng ký `@mediabunny/aac-encoder`.
- MediaPipe chạy trong worker dạng ES module với `FilesetResolver.forVisionTasks(base, true)` (loader `vision_wasm_module_internal.js`). File wasm copy từ node_modules vào `public/mediapipe` lúc build; model `.tflite` đặt trong `public/models`.

### 1.1 Mô hình dữ liệu (tóm tắt, chi tiết ở docs/timeline-schema.md)

- `ProjectDoc`: `version`, `name`, `source` (tên, dung lượng, thời lượng, hash SHA-256 1 MB đầu, kích thước, fps, codec, có audio, đường dẫn nếu Electron), `aspect` (`preset` + `w:h`), `tracks[]`, `analysis` (cache), `transcript`, `aiOptions`, `manualShort`, `exportSettings`.
- `tracks[]` thiết kế nhiều track: `video` (track chính, xếp liền nhau kiểu magnetic), `audio` (track kèm, `linkedTrackId` trỏ track video), sau này thêm `subtitle`/`text`/`music` với `clips[].start` tự do.
- `Clip`: `id`, `sourceStart`, `sourceEnd`, `volume`, `crop` (`mode`: `track` | `center` | `manual` | `fit-blur`, `zoom`, `keyframes[]` thủ công), `origin` (`user` | `ai` | `auto`), `reason`.
- Keyframe tự động (kết quả reframe) lưu ở `analysis.reframe.keyframes` theo thời gian nguồn, là tâm chủ thể chuẩn hóa 0..1; khung cắt = tâm đó kẹp trong biên khung hình theo tỉ lệ đang chọn. Kéo hộp cắt → thêm keyframe thủ công vào clip và chuyển clip sang `manual` (ghi đè tự động trong đoạn đó).

### 1.2 Phân tích (G2)

1. Audio: giải mã toàn bộ, trộn mono, cửa sổ 20 ms → `peaks` và `energyDb` (uint8, 50 Hz) cho waveform + khoảng lặng (ngưỡng thích ứng theo phân vị, tối thiểu 0,3 s) + ước tính có tiếng nói (điều biến năng lượng 2–8 Hz).
2. Video: `VideoSampleSink.samples()` duyệt mọi khung; xử lý ở tối đa 15 khung/giây trên canvas 256×144: histogram màu (chuyển cảnh), ảnh xám (chuyển động). Ở 3 khung/giây (cài trong code, nằm trong khoảng 2–4 của spec): MediaPipe FaceDetector; nếu không có mặt thì ObjectDetector (person, tối đa 1 lần/giây); tâm vùng chuyển động; thumbnail JPEG.
3. Hậu xử lý: chuyển cảnh = khoảng cách histogram vượt ngưỡng thích ứng; tâm chủ thể theo ưu tiên mặt → người → chuyển động → giữa khung; làm mượt từng cảnh (lọc trung vị, vùng chết 5% bề ngang, trung bình động hai chiều, giới hạn tốc độ lia), nhảy thẳng tại điểm cắt cảnh; rút gọn keyframe (RDP); đánh dấu đoạn hai người xa nhau ≥ 2 s.
4. Cache: lưu trong dự án và IndexedDB theo dấu vân tay file (tên + dung lượng + hash).

## 2. Cấu trúc thư mục

```
├─ SPEC.md, PLAN.md, CHANGELOG.md, KNOWN_ISSUES.md, IDEAS.md, README.md
├─ index.html, vite.config.ts, tsconfig.json, package.json
├─ electron/            main.ts, preload.ts (bundle bằng esbuild → dist-electron/)
├─ electron-builder.yml
├─ public/models/       blaze_face_full_range.tflite, efficientdet_lite0.tflite
├─ public/mediapipe/    (sinh lúc build, gitignore) wasm MediaPipe
├─ scripts/             copy-mediapipe.mjs, gen-fixtures.sh, build-electron.mjs
├─ src/
│  ├─ core/             logic thuần + unit test
│  ├─ media/            source, player, workers, export, renderFrame
│  ├─ ai/               elevenlabs, gemini, prompts, mock provider, pipeline
│  ├─ storage/          idb, autosave, settings (key)
│  ├─ platform/         nhận diện Electron, hộp thoại file, http client
│  ├─ state/            zustand store
│  ├─ ui/               component React
│  └─ styles/           theme tối, font Be Vietnam Pro (woff2 cục bộ)
├─ tests/unit, tests/e2e, tests/fixtures (file lớn gitignore)
├─ docs/timeline-schema.md, docs/screenshots/, docs/test-report.md
└─ .github/workflows/   pages.yml, release.yml
```

## 3. Thư viện (phiên bản cố định)

| Gói | Phiên bản | Vai trò |
|---|---|---|
| vite | 8.4.0 | build/dev server |
| @vitejs/plugin-react | 6.3.0 | JSX |
| typescript | 6.0.2 | kiểm tra kiểu |
| react, react-dom | 19.3.1 | UI |
| zustand | 5.1.0 | state |
| mediabunny | 1.66.5 | đọc/giải mã/mã hóa/ghi MP4, Ogg |
| @mediabunny/aac-encoder | 1.66.5 | AAC dự phòng khi trình duyệt thiếu encoder |
| @mediapipe/tasks-vision | 1.2.3 | nhận diện mặt/người |
| @fontsource/be-vietnam-pro | 5.3.0 | font woff2 cục bộ |
| lucide-react | 1.85.0 | icon SVG (đóng gói cục bộ) |
| vitest | 5.1.2 | unit test |
| @playwright/test | 1.63.0 | E2E (khớp Chromium cài sẵn) |
| electron | 45.5.0 | bản portable |
| electron-builder | 26.18.0 | đóng gói `portable` Windows |
| esbuild | 0.28.2 | bundle main/preload Electron |

Model MediaPipe: `blaze_face_full_range.tflite` (float16, nhận mặt nhỏ/xa tốt hơn bản short-range trong khung 16:9), `efficientdet_lite0.tflite` (int8) từ storage.googleapis.com/mediapipe-models.

## 4. Quyết định kỹ thuật chính

- Xem trước: 2 thẻ `<video>` (đang phát + chờ sẵn đoạn kế tiếp), vẽ lên canvas theo khung crop mỗi frame (`requestVideoFrameCallback`/rAF). Âm lượng 0–200% qua WebAudio GainNode.
- Xuất: tính trước danh sách mốc thời gian nguồn cho từng frame đầu ra (fps cố định = fps gốc, tối đa 60) → `VideoSampleSink.samplesAtTimestamps` → vẽ crop lên OffscreenCanvas → `CanvasSource` (avc). Audio: `AudioSampleSink` theo từng đoạn, cắt mép, nhân âm lượng, fade 5 ms chống tiếng lách cách → `AudioSampleSource` (aac). MP4 `fastStart: false` (ghi theo vị trí, ít RAM).
- Undo/redo: mỗi lệnh = `{label, before, after}` trên ProjectDoc bất biến; thao tác kéo gom thành một lệnh (begin/commit gesture).
- Chọn đoạn thủ công: PRNG mulberry32 theo seed; cùng seed + tham số → cùng kết quả.
- AI: ElevenLabs Scribe v2 (word timestamps, diarize) → câu → Gemini `generateContent` với `responseMimeType: application/json` + `responseJsonSchema`; hậu xử lý cục bộ bắt buộc. Không có key ElevenLabs → Gemini chép lời (cảnh báo độ chính xác). File audio > 15 MB hoặc proxy video → Files API (upload multipart, không cần đọc header phản hồi).
- Electron: `app://bundle/` phục vụ thư mục dist; `media://` phục vụ file video theo đường dẫn đã đăng ký (hỗ trợ Range) để tự mở lại dự án; key mã hóa bằng `safeStorage`; lưu file/xuất qua IPC.
- Không lưu key trong dự án/log; log lỗi đi qua hàm che key.

## 5. Danh sách việc theo giai đoạn

### G1 — Khung app và luồng cơ bản
- [x] Scaffold Vite/React/TS, theme tối, font cục bộ, cảnh báo trình duyệt không hỗ trợ
- [x] Nạp video (nút + kéo thả), đọc metadata, kiểm tra codec, hash 1 MB đầu
- [x] Store dự án + lịch sử lệnh (undo/redo)
- [x] PreviewEngine: phát liền mạch qua các đoạn, crop theo tỉ lệ, chế độ xem khung gốc + hộp kéo
- [x] Chọn tỉ lệ 9:16 / 3:4 / Tự do (cấu hình trong `src/config/aspects.ts`)
- [x] Timeline: thước, kim phát, zoom Ctrl+lăn, cuộn, cắt mép, tách (S), xóa dồn (Delete), kéo đổi thứ tự, nhân bản (Ctrl+D), hút dính, phím tắt
- [x] Cột phải: thuộc tính đoạn
- [x] Xuất MP4 H.264+AAC trong worker, tiến độ + Hủy, kiểm tra lại file
- [x] Lưu/mở .timeline.json, tự lưu IndexedDB 30 s + khi đóng, hỏi khôi phục
- [x] Unit test: timeline ops, crop, đọc/ghi .timeline.json; script tạo fixture ffmpeg

### G2 — Phân tích và reframe
- [x] analysis.worker: thumbnail, waveform, chuyển cảnh, khoảng lặng, theo dõi chủ thể (MediaPipe + chuyển động)
- [x] Làm mượt + keyframe tự động + đánh dấu hai người xa nhau
- [x] Hiển thị thumbnail/waveform/lane keyframe trên timeline
- [x] Nút "Chuyển Short thủ công" + tham số + seed + "Trộn lại"
- [x] Unit test: làm mượt, chọn đoạn thủ công, snap
- [x] Đo thời gian phân tích video 60 phút 1080p

### G3 — AI
- [x] Cài đặt (key, model, ngôn ngữ, ngưỡng), "Kiểm tra kết nối", lưu key (localStorage / safeStorage)
- [x] Tách audio Opus mono 64 kbps, ElevenLabs STT, Gemini chép lời dự phòng
- [x] Nhánh có lời / không lời, Phân tích sâu (proxy 360p qua Files API)
- [x] Prompt + structured output, hậu xử lý, thử lại khi JSON lỗi
- [x] Danh sách phương án, hộp xác nhận gửi dữ liệu, provider giả cho kiểm thử
- [x] Unit test hậu xử lý AI

### G4 — Đóng gói
- [x] Electron main/preload, scheme app:// và media://, IPC lưu file/hộp thoại/safeStorage/http
- [x] electron-builder portable Windows
- [x] GitHub Actions: Pages (main) và Release .exe (tag v*)

### G5 — Hoàn thiện
- [x] README tiếng Việt, E2E Playwright đầy đủ, ảnh chụp màn hình, báo cáo kiểm thử, dọn KNOWN_ISSUES.md

## 6. Giả định đã tự quyết (không hỏi lại theo mục 0)

- Repo đích: `VideoEditorPCGX_SPEC` (repo trống, trùng tên spec). Repo `AI-Video-Edit-Mix-Enhance` không đụng tới.
- Nhánh làm việc: `claude/dazzling-brown-3ywxr6` (môi trường chỉ cho đẩy nhánh này). Workflow Pages chạy khi có push vào `main` → cần merge nhánh vào `main`.
- Base path GitHub Pages lấy động từ tên repo trong workflow (`/${{ github.event.repository.name }}/`).
- Theo dõi chủ thể lấy mẫu 3 khung/giây; phát hiện cảnh tối đa 15 khung/giây.
- Âm lượng đoạn 0–200%.
