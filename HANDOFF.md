# HANDOFF — Video Editor PCGX - thsky

## 1. Mục tiêu và mốc hiện tại

Web app (Vite + React + TS, chạy hoàn toàn trong trình duyệt) + bản Windows portable (Electron) chuyển video ngang dài thành video dọc ngắn và dựng tiếp như CapCut, theo `SPEC.md`. Mốc hiện tại **v2.3.6** (`package.json`), schema dự án **version 3**. Gồm G1–G5, 1.2.3, 2.2.5 và 8 yêu cầu của 2.3.6 (mục 2).

Phát hành trước: `v1.2.3` có Release. 2.2.5 chưa có tag (người dùng chạy tay workflow "Release Windows portable" cho commit `5b50d3b` và dùng artifact). Pages deploy thành công khi push nhánh mặc định.

## 2. Đã làm trong 2.3.6

**1. Cột Thuộc tính chia tab** — `ui/RightPanel.tsx`: `RightPanel` có tab Video / Âm thanh / Ảnh / Phụ đề (tự theo `selection.kind`), `PropSection` (nhóm thu gọn + nút đặt lại), `NumBox`. Tab Video: Cơ bản (Tỷ lệ = `crop.zoom`, Vị trí X/Y = keyframe thủ công 1 điểm, nút căn, Lật ngang `flipH`), Khung hình, Tốc độ, Điều chỉnh màu (`adjust`), Thông tin. Âm lượng chuyển sang tab Âm thanh (`AudioSegEditor` thêm "Lệch (giây)", "Gắn lại với hình"). Vẽ lật/màu ở `core/crop.ts paintFrame(…, fx)` (dùng chung xem trước + xuất).

**2. Nhóm** — `core/groups.ts` (`SelMap`, `expandGroups`, `moveSelectionInTime`, `reorderSelection`, `deleteSelection`, `groupSelection`, `ungroupSelection`); `state/store.ts` `Selection.more` (chọn nhiều làn), `selectionMap`, `selectMap`, `selectItem`; `clickSelect` Ctrl+click làn khác thêm vào `more`, bấm mục có `groupId` chọn cả nhóm. `ui/editActions.ts` `groupSelected` / `ungroupSelected` / `toggleMagnet`; phím trong `useShortcuts.ts`; nút trên thanh timeline.

**3. Làn video tự do + tách âm thanh** — `core/timeline.ts` viết lại: `normalizeClips(clips, magnetic, fixed)` (magnetic = dồn liền; tự do = sắp theo `start`, đoạn "cố định" giữ chỗ, đoạn bị đè đẩy sang phải), `setMagnetic`, `shiftClips`, `insertClipAt`, `mainGaps`, `locate` trả `null` trong khoảng trống, `trimClip` theo hai chế độ, `updateClips` kéo theo chuỗi đoạn dính liền khi đổi độ dài. `Clip.audioOffset`; làn Âm thanh gốc kéo được (`ui/timeline/Timeline.tsx AudioLane`). `media/audioMix.ts` viết lại: mọi tiếng là "entry" có vị trí (âm thanh gốc theo `start + audioOffset`, khoảng trống / ảnh im lặng). `media/player.ts`: chế độ đồng hồ (`clock`) khi ở khoảng trống / đoạn ảnh, `syncMusic` phát cả tiếng đã kéo lệch. `media/export.worker.ts`: khung đen ở khoảng trống, ảnh cho đoạn ảnh. `core/subtitleSync.ts`: vị trí lời nói = `start + audioOffset`, cue chỉ theo cùng nguồn (video / từng ảnh), cue nằm trên khoảng trống giữ nguyên.

**4. AI học phong cách** — `state/styleActions.ts` (luồng), `ui/StyleLearnDialog.tsx`, `core/styleMath.ts` (đo: `estimateMotion` dò zoom+dịch trên ảnh 128 px với tầng nửa cỡ, `motionStats`, `pacingStats`, `hookStats`, `brollStats`, `musicStats`, `summaryRows`, `subtitleStyleFrom`), `media/style.worker.ts` (chuyển động 4 lần/giây + ~10 khung JPEG 512 px), `media/analysisRunner.ts` (chạy worker phân tích một lần trên video bất kỳ; `AnalysisJob.limit` = 600 giây). Gemini: `ai/prompts.ts STYLE_SCHEMA / SYSTEM_STYLE` (chỉ mô tả, không chép chữ). Electron: `electron/main.ts registerStyleIpc` (`style:tool|installTool|download|cancel|cleanup`; yt-dlp theo thứ tự `$PCGX_YTDLP` → `<userData>/bin/yt-dlp(.exe)` → PATH; chỉ nhận link YouTube; thư mục `<tmp>/pcgx-style-*` xóa sau phân tích và khi thoát). Tài liệu file: `docs/style-formula.md`.

**5. Tab Chuyển Short + Tối ưu video có thoại** — `ui/LeftPanel.tsx` tab `short`; `ui/CleanupPanel.tsx` (nút, tùy chọn, nhật ký); `state/cleanupActions.ts` (hỏi Xác nhận / Hủy, consent, chép lời ElevenLabs hoặc dùng lại transcript, Gemini `CLEANUP_SCHEMA`, gộp, cắt, `doc.cleanupLog`, tạo phụ đề nếu chưa có); `core/speechCleanup.ts` (`detectCuts`: khoảng lặng > `maxPause` giữ `pad`, tiếng đệm, lặp từ 1–3 từ, câu nói lại giữ lần sau; `mergeCuts` giữ riêng từng lý do; `applyCuts` cắt trong từng đoạn, dồn phần sau, giữ khoảng trống cũ).

**6–8. Hướng dẫn + tác giả** — `ui/HelpDialog.tsx` (11 trang, mục lục, Trước/Tiếp, ←/→), `config/app.ts authorLine()` = `V${version} by ThachHoang` ở chân hướng dẫn và cuối Cài đặt. **7.** ảnh vào làn video: `Clip.kind = 'image'`, `makeImageMainClip`, `state/assetActions.ts insertImageOnMainTrack` (thả vào làn Video hoặc nút phim trong thư viện).

**Khác**: thanh trên gọn khi màn hẹp (`tb-label`); schema v3 (`core/project.ts` đọc trường mới, file ≤ v2 mở với Hút dính tắt).

**Kiểm thử mới**: unit `speechCleanup.test.ts`, `styleMath.test.ts`, thêm vào `timeline.test.ts`, `subtitleSync.test.ts`; E2E `g8-v236.spec.ts`; `tests/fake-yt-dlp.cjs` + smoke Electron; fixture `zoom_12s.mp4` (zoom giật mỗi 2 giây); helpers `loadFixture` / `runAnalysis` tự mở tab Video; ảnh chụp `10-toi-uu-video-co-thoai.png`, `11-ai-hoc-phong-cach.png`.

## 3. Kết quả kiểm thử

Xem `docs/test-report.md` mục 2.3.6. Chạy lại:

```bash
npm ci && npm run gen:fixtures && npm run build
```

```bash
npm run typecheck && npm run test:unit && npm run test:e2e
```

Smoke Electron (Linux, cần xvfb): `npm run build:electron && xvfb-run -a npm run test:electron` (dùng yt-dlp giả `tests/fake-yt-dlp.cjs`).

## 4. Chưa kiểm thử được

`KNOWN_ISSUES.md` mục 1–2 (AI thật), 4 (.exe trên Windows thật), 10 (giới hạn 2.3.6): tải YouTube thật bằng yt-dlp, Gemini đọc khung hình thật, tối ưu lời thoại với ElevenLabs/Gemini thật.

## 5. Trạng thái release

- Commit 2.3.6 (`194296f`) nằm trên nhánh `claude/dazzling-brown-3ywxr6` (nhánh mặc định của repo). **Đã phát hành**: người dùng push tag `v2.3.6`, Release có `VideoEditorPCGX-2.3.6-portable.exe` (2026-12-03). Người dùng đã tải về chạy thử và có danh sách cải tiến tiếp (sẽ gửi ở phiên mới).
- Pages tự deploy khi nhánh mặc định được push (workflow kiểm tra `github.ref_name == default_branch`).

## 6. Quyết định đã chốt và lý do

- (Giữ từ trước) phụ đề lưu theo thời gian timeline và được tính lại khi bố cục đổi; `burnSubtitles` mặc định bật; model dự phòng `gemini-3.5-flash-lite`; không tạo nhánh `main`.
- **"Hút dính" = nam châm của làn video, mặc định tắt** (theo yêu cầu). Thêm nút **Bắt điểm** riêng cho việc hút mép khi kéo (trước đây gộp vào "Hút dính").
- **Một làn video duy nhất**: kéo đè thì đẩy đoạn kia sang phải thay vì tạo làn video thứ hai (giữ mô hình đơn giản, xuất 1 nguồn).
- **Tách âm thanh = độ lệch `audioOffset` theo đoạn** (không tạo clip âm thanh riêng): đoạn hình di chuyển thì tiếng đi theo, giữ nguyên độ lệch; phụ đề theo tiếng.
- **Ảnh trên làn video là một `Clip` loại `image`** (cùng làn, cùng cơ chế cắt/kéo/nhóm/màu), không có âm thanh; chèn = đặt ở mép gần nhất của đoạn dưới kim phát.
- **Tối ưu lời thoại = quy tắc cục bộ + Gemini**: quy tắc cục bộ chắc chắn và kiểm thử được; Gemini thêm khả năng hiểu câu nói lại / nói vấp. Mốc của Gemini được kéo về mép từ. Câu nói lại giữ lần **sau cùng**.
- **AI học phong cách**: đo cục bộ là chính (không tốn API), Gemini chỉ đọc khung hình cho phần phụ đề/hook; chỉ lưu số liệu + mô tả; yt-dlp do người dùng đồng ý tải (không đóng gói sẵn vào `.exe`).

**Đã thử nhưng loại:** dò zoom chỉ quanh tâm và dải ±6 % → bỏ sót zoom giật 10 % lệch tâm (0/5) → dò kết hợp zoom 0,8–1,25 × dịch ±6 px trên ảnh nửa cỡ + điều kiện "≥ 3/4 góc khung khớp hơn" (5/5 đúng, 0 báo nhầm trên khối màu chạy). Gộp mọi lý do cắt chồng nhau thành một dòng → nhật ký mất "ừm" → giữ lý do cụ thể hơn, khoảng lặng chỉ phần còn lại. Đếm số hàng ảnh theo doc hiện tại khi kéo → làn giãn dưới chuột (2.2.5, vẫn đúng).

## 7. Lệnh và hạn chế môi trường

- `npm run dev` · `npm run typecheck` · `npm run test:unit` · `npm run build` · `npm run test:e2e` (cần build + fixtures) · `npm run build:electron` · `npm run dist:win`.
- Playwright ghim `@playwright/test` 1.63.0. E2E dài nên ghi log ra file.
- Cloud: không push tag, không tạo nhánh khác; không có key ElevenLabs/Gemini (AI test bằng `?mockAI=1`); proxy chặn YouTube, trang tài liệu, `api.elevenlabs.io`, `github.io`; không có Windows. Bản Electron trong container giữ cache phân tích giữa các lần chạy (smoke test đã xử lý). `package-lock.json`: gói `@mediapipe/tasks-vision` cũng mang version `1.2.3` — đừng thay chuỗi version hàng loạt.

## 8. Bước tiếp theo (ưu tiên giảm dần)

1. **Việc đầu tiên của phiên mới:** nhận danh sách cải tiến 2.3.6 từ người dùng (đã chạy thử bản `.exe`), đọc mục 2 để biết mã nằm ở đâu, sửa và phát hành bản tiếp theo (người dùng chọn số phiên bản).
2. Thử trên Windows: kéo đoạn tạo khoảng trống, ảnh giữa video, kéo tách âm thanh, Ctrl+G, tab thuộc tính, Tối ưu video có thoại với key thật, AI học phong cách với một link YouTube thật (lần đầu tải yt-dlp).
3. Có thể làm tiếp: áp dụng cả công thức phong cách (nhịp cắt, zoom, nhạc) khi Chuyển Short; cắt mép âm thanh độc lập với hình; làn video thứ hai (chồng hình).

**Câu hỏi cần người dùng quyết định:** có muốn "AI học phong cách" tự áp dụng nhịp cắt / zoom vào Chuyển Short ở bản sau không.
