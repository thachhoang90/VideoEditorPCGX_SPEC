# HANDOFF — Video Editor PCGX - thsky

## 1. Mục tiêu và mốc hiện tại

Web app (Vite + React + TS, chạy hoàn toàn trong trình duyệt) + bản Windows portable (Electron) chuyển video ngang dài thành video dọc ngắn, theo `SPEC.md`. Mốc hiện tại **v1.2.3** (`package.json`), gồm G1–G5 của SPEC cộng 5 yêu cầu bổ sung: xử lý Gemini 503, chọn nhiều đoạn + tốc độ, chọn đoạn âm thanh, thư viện Âm thanh/Ảnh, phụ đề (AI + SRT).

## 2. Đã hoàn thành trong 1.2.3 (diff `3eacf89..55ecd75`)

**Gemini 503 / thử lại**
- `src/platform/retry.ts` (mới): thử lại với 408/429/5xx; thời gian chờ lấy từ `RetryInfo.retryDelay` → `Retry-After` → bảng 2/5/10/20/30 s có jitter, tối đa 30 s; `sleep()` hủy được.
- `src/ai/gemini.ts`: `generateJson` trả `{ text, model }`, tối đa 4 lần/model, rồi `fallbackModels`; 404 → sang model kế; hết lượt → `GeminiOverloadError` tiếng Việt. Lý do: lỗi người dùng gặp là quá tải tạm thời phía Google, không phải lỗi request.
- `src/ai/elevenlabs.ts`: thử lại 3 lần khi 429/5xx. `src/state/aiActions.ts`: hàm `geminiJson()` gắn retry/fallback vào thanh tác vụ. `src/storage/settings.ts` + `SettingsDialog.tsx`: ô "Model dự phòng" (`config/app.ts`: mặc định `gemini-3.5-flash-lite`).

**Mô hình dữ liệu v2**
- `src/core/types.ts`: `Clip.speed`; track kiểu union `video | audio | music | image | subtitle`; `AudioClip`, `ImageClip`, `SubtitleCue`, `SubtitleStyle`, `MediaAsset`; `exportSettings.burnSubtitles`; `PROJECT_SCHEMA_VERSION = 2`.
- `src/core/timeline.ts`: thời lượng/locate/split theo `speed`; `moveClips`, `duplicateClips`, `updateClips` cho nhiều đoạn.
- `src/core/tracks.ts` (mới): thao tác track tự do (thêm/di chuyển/nhân bản/xóa/cập nhật, cắt mép âm thanh, cue, style, asset).
- `src/core/project.ts`: đọc v1 và tự nâng cấp (speed = 1, thêm track rỗng), đọc/kiểm tra track mới và `assets`.

**Chọn nhiều + chỉnh đồng loạt**
- `src/state/store.ts`: `selectedClipId` → `selection { kind, ids, anchor }` + `clickSelect` (Ctrl toggle, Shift dải); undo/redo chốt gesture còn mở thay vì bỏ qua.
- `src/ui/timeline/Timeline.tsx` (viết lại): 6 làn, khung chọn kéo trên vùng trống, kéo nhóm, cắt mép/di chuyển mục tự do có hút dính, nhận kéo-thả tài nguyên.
- `src/ui/RightPanel.tsx` (viết lại): editor theo loại chọn; nhiều đoạn → tốc độ/âm lượng/chế độ khung/zoom/vị trí khung áp cho cả nhóm. `src/ui/CropOverlay.tsx`: kéo hộp cắt áp cho cả nhóm. `src/ui/editActions.ts`: tách/xóa/nhân bản/Ctrl+A theo loại chọn.

**Tốc độ + trộn âm thanh**
- `src/core/timeStretch.ts` (mới): WSOLA dạng streaming (giữ cao độ) + resampler tuyến tính.
- `src/media/audioMix.ts` (mới): dựng âm thanh timeline (âm gốc nối các đoạn + âm thanh thêm, fade, chống tràn) thành khối planar.
- `src/media/export.worker.ts`: khung theo tốc độ, vẽ ảnh + phụ đề, âm thanh "pump" đi trước hình ~1 s (xen kẽ để giảm bộ nhớ muxer). `src/media/player.ts`: `playbackRate` + `preservesPitch`, mỗi đoạn âm thanh thêm một thẻ `<audio>` đồng bộ theo playhead, vẽ ảnh/phụ đề.

**Thư viện + phụ đề**
- `src/media/assets.ts`, `src/state/assetActions.ts`, `src/ui/AssetLibrary.tsx`, `src/ui/LeftPanel.tsx`: tab Video/Âm thanh/Ảnh, nhập, cache blob trong IndexedDB (`idb.ts` lên DB_VERSION 2), gắn lại file thiếu, thả vào làn Âm thanh gốc = tắt tiếng gốc + thêm đoạn.
- `src/ui/ImageOverlay.tsx`: kéo/đổi cỡ ảnh trên xem trước. `src/core/overlays.ts`: vẽ ảnh và phụ đề (dùng chung xem trước + xuất). `src/media/fonts.ts`: font Be Vietnam Pro 700 cho worker.
- `src/core/subtitles.ts`, `src/state/subtitleActions.ts`, `TopBar.tsx`: SRT parse/serialize, tách từ thành dòng ≤ 2 hàng, nút "Tạo phụ đề tự động AI". `aiMedia.worker.ts`: job `timelineAudio`.

**Kiểm thử mới**: `tests/unit/retry.test.ts`, `modelV2.test.ts`, `timeStretch.test.ts`; `tests/e2e/g6-v123.spec.ts`; fixtures `music.mp3`, `logo.png` (`scripts/gen-fixtures.sh`); thêm ảnh 08 trong `screenshots.spec.ts`; `tests/electron-smoke.cjs` thêm nhập âm thanh + bỏ qua hộp khôi phục phiên.

## 3. E2E đã xác nhận (lần chạy cuối trong phiên trước)

- Unit 80/80, E2E 15/15, smoke Electron đạt. Bài chính 1.2.3 (`g6-v123.spec.ts`): đoạn 8 s ở 2× + thay âm thanh nền + logo + phụ đề SRT gắn vào hình → ffprobe 4,00 s, 1080×1920, có audio; mức âm > −25 dB; pixel tâm logo đỏ; vùng phụ đề có chữ trắng. Chi tiết: `docs/test-report.md`.
- Chạy lại (cần ffmpeg/ffprobe):

```bash
npm ci && npm run gen:fixtures && npm run build
npx playwright test tests/e2e/g6-v123.spec.ts --trace off
npm run test:e2e
```

- Smoke Electron (Linux, cần xvfb): `npm run build:electron && xvfb-run -a npm run test:electron`.

## 4. Chưa kiểm thử được

Xem `KNOWN_ISSUES.md` mục 1 (CORS ElevenLabs trên web), 2 (chưa gọi ElevenLabs/Gemini thật, kể cả phụ đề AI và retry 503 thật), 4 (.exe chưa chạy trên Windows thật), 8 (giới hạn tính năng 1.2.3).

## 5. Trạng thái release

- Môi trường cloud bị chặn push tag (HTTP 403). Người dùng đã tự push tag **`v1.2.3` → commit `55ecd7524b84c2b04b20182d4af288933344ab80`** (xác minh bằng `git ls-remote`).
- Lúc viết file này (đã kiểm qua `gh api`): workflow "Release Windows portable" cho `v1.2.3` = success (run 46793602870); Release `v1.2.3` có asset `VideoEditorPCGX-1.2.3-portable.exe`. Có thêm một lần chạy thủ công (workflow_dispatch, commit `bb6a3a6`) chỉ tạo artifact.
- **Việc đầu tiên của phiên mới:** kiểm tra lại trang Releases + workflow build của v1.2.3, rồi nhận phản hồi chạy thử `.exe` trên Windows.
- Không có nhánh `main` trên remote (theo `git ls-remote`) → workflow Pages (`on: push: main`) chưa từng chạy; link GitHub Pages chưa có.

## 6. Quyết định đã chốt và lý do

- Phụ đề lưu theo **thời gian timeline** để xuất/nhập .srt không phải quy đổi (hệ quả: xem `KNOWN_ISSUES.md` mục 8).
- Tạo phụ đề: dùng lại transcript có sẵn trong dự án (không tốn credit), nếu không thì chỉ gửi **âm thanh phần đã dựng** (job `timelineAudio`), không gửi cả nguồn.
- Tốc độ của âm thanh gốc gắn với đoạn hình (tránh lệch tiếng); âm thanh thêm có tốc độ riêng.
- Âm thanh xuất lấy tần số mẫu của âm thanh nguồn (không có thì 48 kHz), stereo; tài nguyên âm thanh khác tần số được resample tuyến tính.
- Ảnh ≤ 400 KB nhúng data URL vào dự án (`EMBED_MAX_BYTES`); âm thanh không nhúng để file dự án nhỏ, bytes cache trong IndexedDB theo `size:hash1mb`, Electron lưu đường dẫn.
- `burnSubtitles` mặc định bật (TikTok không nhận .srt) — cần người dùng xác nhận (mục 8).

**Đã thử nhưng thất bại / bị loại:**
- Một `WasmFileset` cho nhiều task MediaPipe: lỗi "ModuleFactory not set" → mỗi detector một URL loader (`?task=n`).
- Delegate GPU trong headless chậm hơn CPU nhiều → CPU trước, GPU dự phòng.
- Histogram RGB 4 bin bỏ sót cắt cảnh giữa hai nền tối → 8 bin + độ lệch HSV.
- Vùng chết chỉ chạy một chiều gây trễ ~5% → vùng chết hai chiều (zero-phase).
- Selector zustand trả mảng mới (`.filter`, `?? []`) → React lỗi #185 (vòng lặp render) → lấy tham chiếu ổn định rồi lọc ngoài selector.
- Div làn phủ toàn bề ngang chặn khung chọn → `pointer-events: none` cho làn, bật lại cho phần tử con.
- Trong test: ffmpeg `crop=1:1` hỏng với yuv420p → crop 2×2 tọa độ chẵn; `dispatchEvent('blur')` không kích hoạt `onBlur` của React → dùng `focusout`.
- Push tag từ cloud: 403.

## 7. Lệnh và hạn chế môi trường

- `npm run dev` · `npm run typecheck` · `npm run test:unit` · `npm run build` · `npm run test:e2e` (cần build + fixtures) · `npm run build:electron` · `npm run dist:win` (build được .exe trên Linux, không cần Wine).
- Playwright ghim `@playwright/test` 1.63.0 để khớp Chromium cài sẵn trong container.
- Cloud: chỉ push được nhánh `claude/dazzling-brown-3ywxr6` (không push tag, không tạo nhánh khác); không có API key ElevenLabs/Gemini (AI chỉ test bằng `?mockAI=1` / `?mockAI=bad`); proxy chặn các trang tài liệu và `api.elevenlabs.io`; không có Windows. Chạy E2E dài nên ghi log ra file — một lần chạy bị kill (exit 137) khi worker phiên khởi động lại.

## 8. Bước tiếp theo (ưu tiên giảm dần)

1. Xác nhận Release v1.2.3 + phản hồi chạy `.exe` trên Windows (AI với key thật, retry 503, phụ đề AI với key ElevenLabs).
2. Nếu người dùng có key: thử thật với video ≤ 2 phút, ghi kết quả vào `docs/test-report.md`, cập nhật `KNOWN_ISSUES.md` mục 1–2.
3. Tạo nhánh `main` (người dùng làm, hoặc cấp quyền) để workflow Pages chạy và có link web.
4. Có thể gộp commit WIP `888368e` khi merge (chỉ là mốc lưu tạm).

**Câu hỏi cần người dùng quyết định:**
- Giữ mặc định "Gắn phụ đề vào hình khi xuất" = bật?
- Model dự phòng `gemini-3.5-flash-lite` có hợp không, hay muốn model khác / nhiều model?
- Phụ đề có cần tự đi theo khi sửa đoạn (lưu theo thời gian nguồn) thay vì phải tạo lại?
- Merge vào `main` và bật GitHub Pages ngay chưa?
