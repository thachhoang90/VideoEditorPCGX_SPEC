# HANDOFF — Video Editor PCGX - thsky

## 1. Mục tiêu và mốc hiện tại

Web app (Vite + React + TS, chạy hoàn toàn trong trình duyệt) + bản Windows portable (Electron) chuyển video ngang dài thành video dọc ngắn và dựng tiếp như CapCut, theo `SPEC.md`. Mốc hiện tại **v2.3.8** (`package.json`), schema dự án **version 4**, công thức `.style.json` **version 2**. Gồm G1–G5, 1.2.3, 2.2.5, 2.3.6 và 4 nhóm yêu cầu của 2.3.8 (mục 2).

Phát hành trước: tag `v1.2.3`, `v2.3.6` có Release. 2.3.8 **chưa có tag** (người dùng push tag `v2.3.8` để workflow build `.exe`).

## 2. Đã làm trong 2.3.8

**1. Kéo đổi độ rộng cột** — `state/layout.ts` (`useLayout`, `fitLayout`: mỗi cột 220–680 px, khung xem trước ≥ 320 px, timeline 180–720 px; lưu `localStorage` `pcgx.layout.v1` ngay khi đổi), `ui/PanelResizers.tsx` (3 thanh kéo tuyệt đối trên `.app`, bấm đúp = mặc định, `useFittedLayout` theo `ResizeObserver`). `App.tsx` đặt `--left-w / --right-w / --timeline-h`; `theme.css` grid dùng các biến này.

**2. Tab "AI short video" / "AI edit Video"** — `ui/LeftPanel.tsx` (tab `short` = `ShortPanel` + `AiOptionsList`; tab `edit` = `CleanupPanel`), `.panel.left .tabs { flex-wrap: wrap }`, nút tab `white-space: nowrap` nên xuống hàng thay vì cắt chữ. `ShortPanel` không còn chứa `CleanupPanel`.

**3. AI edit Video**
- *Cắt chuẩn hơn*: `core/speechCleanup.ts` `refineCuts` (mức âm `EnergyEnvelope` 100/s từ `media/energy.worker.ts` + `media/energyClient.ts`, dự phòng cache phân tích 50/s): khoảng lặng không ăn đầu/cuối từ (`speechEdge`), mép cắt khác dời tới chỗ lặng nhất ±0,08 s (`quietest`), bỏ khoảng lặng < `minCut` (0,3), cắt luôn mảnh không lời < `minKeep` (0,35) giữa hai chỗ cắt. Lý do mới `offscript` (Gemini: hậu trường) và `manual` (sửa tay). Gemini `CLEANUP_SCHEMA` thêm `topic`, `sections`. `state/cleanupActions.ts` `buildCleanup` (cắt → làm mượt → tạo lại phụ đề từ lời còn lại theo `segmentOptionsFor(style)`), `applySmoothing`, `parseGeminiCleanup`. Chế độ giả lập: bản chép lời giả nay được lưu vào store; bước đo mức âm bỏ qua (bật bằng `&mockEnergy=1`).
- *Làm mượt jump cut*: kiểu dữ liệu `Clip.transitionIn` (`morph|dissolve|fade|flash|blur|zoom|whip`, `dur`, `auto: 'cut'|'style'`) và `Clip.fx` (`zoomFrom/zoomTo/shake`). `core/flow.ts` (optical flow: so khớp khối trên kim tự tháp 4 tầng, tinh chỉnh dưới điểm ảnh bằng parabol, median + làm mượt theo độ chi tiết; `morphVerdict` → morph / dissolve / same; `morphGray` = bản CPU của shader), `media/morphGL.ts` (WebGL2 trên OffscreenCanvas: `out = (1−s)·A(y − s·F) + s·B(y + (1−s)·F)`), `media/transitions.ts` `TransitionCompositor` (`capture` khung cuối đoạn trước trước khi vẽ lớp phủ, `compose` vẽ chuyển cảnh; morph tính flow một lần mỗi điểm cắt ở cạnh dài 192 px), `core/fx.ts` (zoom/rung theo thời gian, `motionLayout`, `transitionZoom`). Gắn vào `media/player.ts` (`afterPaint`, `transitionStats()`) và `media/export.worker.ts` (`afterPaint`, thống kê trả về `lastExport.transitions`). `speechCleanup.ts` `smoothJumpCuts` / `isJumpCut` / `jumpCutCount`; `timeline.ts` `splitClipAt` + `splitFx` (tách đoạn thì tách cả zoom, chuyển cảnh ở phần trái). UI: `CleanupPanel` (ô chọn + "Áp dụng cho N điểm cắt"), `RightPanel` nhóm "Chuyển cảnh & hiệu ứng", timeline dải `tr-mark` và dấu `fx-mark`.
- *Tóm tắt kịch bản cắt / Phụ đề sau cắt*: `core/cutScript.ts` (`buildCutScript` đọc làn Video hiện tại + nhật ký + bản chép lời; `parseCutScript`; `diffWords`: xóa thuần = cắt, thay chữ = sửa phụ đề; `planFromScript` dựng lại làn Video, chỉ từ đã hiện trong kịch bản mới bị cắt bởi văn bản), `core/srtEdit.ts` (`cuesToSrtText`, `parseSrtBlocks` giữ số thứ tự, `planSrtEdit`), `speechCleanup.ts` `timelineRangesToCuts` + `CleanupCut.clipId`, `state/cutEditActions.ts` (`openCutText`, `applyCutScript`, `applySrtText`), `ui/CutTextDialog.tsx` (chỉ đọc → "Sửa nội dung" → "Cập nhật" → hỏi "Bạn có muốn áp dụng cập nhật vào video đang dựng không?").

**4. AI học phong cách**
- *Tải YouTube*: `electron/main.ts` `downloadYoutube` (UTF-8 `PYTHONIOENCODING`/`--encoding`, `-P <dir> -o video.%(ext)s` rồi tìm file bằng `readdir`, `--js-runtimes node:<process.execPath>` + `ELECTRON_RUN_AS_NODE=1` khi yt-dlp ≥ 2025.11.12, thử lại không JS runtime nếu lỗi liên quan; nếu không có bản một file thì tải `bv*` + `ba` riêng; bản yt-dlp của app tự `-U` một lần rồi thử lại; `installTool` kiểm tra file tải về ≥ 1 MB và không phải HTML; IPC mới `style:updateTool`), `electron/ytdlp.ts` (`explainYtdlp`, `supportsJsRuntimes`, `logTail` — thuần, có unit test). Renderer: `styleActions.learnFromYoutube` (`errorDetail`, `canUpdate`, `audioPath` → `AnalysisJob.audioSource`), `StyleLearnDialog` (chi tiết lỗi, sao chép nhật ký, "Cập nhật yt-dlp rồi thử lại"). `analysis.worker.ts` đọc âm thanh từ `audioSource` nếu có.
- *Áp dụng đầy đủ*: `core/styleApply.ts` (`applyStyle`, `styleAvailability`, `defaultStyleOptions`): nhịp cắt (chia ở khoảng ngắt giữa từ + phần xen kẽ 112 %), zoom, chuyển cảnh, rung, phụ đề (chia lại dòng, `resplitCues` dùng mốc từ thật), B-roll (ảnh thư viện phủ toàn khung, id `sb_`), nhạc nền (id `sm_`); áp dụng lại thì thay phần `auto: 'style'` / `sb_` / `sm_`. `styleActions.applyFormulaToProject`; khối `ApplyStyleBox` trong `StyleLearnDialog`.
- *Sửa áp dụng kiểu phụ đề*: `styleMath.subtitleStyleFrom(look, base, ref, out)` quy đổi cỡ theo cạnh ngắn, `boxColor` + kiểm tra tương phản (`luminance`, `contrast`), chữ tối không nền thì thêm viền sáng, `wordsPerLine` / `maxLines`. `SubtitleStyle` thêm `boxColor/boxOpacity/outlineColor/uppercase/wordsPerLine/maxLines`; `overlays.drawSubtitle` vẽ theo các trường này. Gemini `STYLE_SCHEMA` thêm `boxColor`, mô tả `sizePct` rõ hơn.
- *Đo chuyển cảnh*: `style.worker.ts` lấy 19 khung ±0,6 s quanh tối đa 30 điểm cắt; `styleMath.classifyTransition` (lóe sáng / mờ qua đen / hòa trộn / lướt / zoom / làm mờ / cắt thẳng), `transitionStats`; `motionStats` thêm `zoomIns/zoomOuts`; công thức version 2 (`transitions`), bảng có hàng "Chuyển cảnh".

**Khác**: schema v4 (`core/project.ts` đọc `transitionIn`, `fx`, lý do mới, `topic`/`sections`/`smooth` trong nhật ký); hướng dẫn (nút i) có trang "AI short video" và "AI edit Video"; `platform/testHooks.ts` thêm `cleanup`, `style`, `morphSelfTest`, `layout`; `media/selfTest.ts` (tự kiểm morph bằng WebGL trong trình duyệt).

## 3. Kết quả kiểm thử

Xem `docs/test-report.md` mục 2.3.8. Chạy lại:

```bash
npm ci && npm run gen:fixtures && npm run build
```

```bash
npm run typecheck && npm run test:unit && npm run test:e2e
```

Smoke Electron (Linux, cần xvfb): `npm run build:electron && xvfb-run -a npm run test:electron` (yt-dlp giả `tests/fake-yt-dlp.cjs`, chế độ đọc từ `test-results/fake-ytdlp-mode.txt`: `ok` / `split` / `bot`). Nếu `node_modules/electron/dist` thiếu sau `npm ci` (tải binary bị ngắt), chạy lại `node node_modules/electron/install.js`.

## 4. Chưa kiểm thử được

`KNOWN_ISSUES.md` mục 1–2 (AI thật), 4 (.exe trên Windows thật), 10–11: tải YouTube thật bằng yt-dlp thật (kể cả Electron làm JS runtime cho yt-dlp), Gemini đọc khung hình thật, tối ưu lời thoại với ElevenLabs/Gemini thật, morph cut trên video người nói thật (mới thử trên khối màu tổng hợp và fixture). **Ảnh lỗi tải YouTube của người dùng chưa đến phiên 2.3.8** (ảnh thứ 3 là bảng kết quả), nên nguyên nhân cụ thể chưa xác nhận.

## 5. Trạng thái release

- Commit 2.3.8 nằm trên nhánh `claude/dazzling-brown-3ywxr6` (nhánh mặc định của repo). Chưa có tag: người dùng push tag `v2.3.8` trỏ vào commit 2.3.8 để có `VideoEditorPCGX-2.3.8-portable.exe`.
- Pages tự deploy khi nhánh mặc định được push.

## 6. Quyết định đã chốt và lý do

- (Giữ từ trước) phụ đề lưu theo thời gian timeline; `burnSubtitles` mặc định bật; một làn video; Hút dính mặc định tắt; tách âm thanh = `audioOffset`; ảnh trên làn video là `Clip` loại `image`; tối ưu lời thoại = quy tắc cục bộ + Gemini, giữ lần nói sau cùng; không tạo nhánh `main`.
- **Chuyển cảnh nằm trong đầu đoạn sau** (không chồng hai đoạn, không đổi thời lượng): giữ mô hình một làn, lời nói và phụ đề không lệch. Morph dùng khung cuối đoạn trước (đứng yên) và khung đang phát của đoạn sau, flow đo một lần ở khung đầu đoạn sau.
- **Morph cut tự làm, không dùng thư viện**: block matching nhiều tầng + WebGL warp đủ nhanh cho xem trước thời gian thực, chạy được trong worker xuất. Khung khác cảnh (sai số sau bù > 22 hoặc không giảm) → hòa trộn.
- **Mặc định làm mượt = morph, 0,24 s**: ngắn để khẩu hình ít lệch.
- **Kịch bản cắt đọc từ làn Video hiện tại** (không lưu bản chụp trước khi cắt): luôn khớp với bản dựng kể cả khi người dùng sửa tay sau khi tối ưu. Áp dụng = dựng lại làn Video từ văn bản.
- **Văn bản chỉ cắt được những từ đang hiện trong kịch bản**; đoạn không còn dòng lời nào được giữ nguyên (tránh vô tình cắt cả khối khi lấy lại bằng [GIỮ]).
- **Phụ đề sau cắt áp dụng trên timeline hiện tại** (cắt theo đúng đoạn chứa câu đó, `clipId`), phụ đề còn lại được dời theo bằng `remapCues`.
- **Áp dụng phong cách không cắt bỏ nội dung**: nhịp cắt = điểm đổi khung ở chỗ ngắt lời.
- **Cỡ phụ đề quy đổi theo cạnh ngắn**: cùng cỡ tương đối với bề ngang khi đổi khung ngang → dọc.

**Đã thử nhưng loại:**
- Hiển thị mốc kịch bản 1 chữ số thập phân: áp dụng lại làm lệch điểm cắt 0,05 s, nên đổi sang 2 chữ số.
- So lời trong đoạn với cả từ được lấy lại (sau khi xóa dòng "- Cắt"): app cắt lại ngay từ vừa lấy lại, nên chỉ so những từ đã hiện trong kịch bản.
- Lưu cỡ cột có độ trễ 200 ms: tải lại ngay thì mất cỡ, nên chuyển sang lưu ngay.
- Ô văn bản cửa sổ kịch bản nhận nội dung qua `useEffect`: chậm một nhịp render, nên cửa sổ nay được tạo mới (`key`) mỗi lần mở.

## 7. Lệnh và hạn chế môi trường

- `npm run dev` · `npm run typecheck` · `npm run test:unit` · `npm run build` · `npm run test:e2e` (cần build + fixtures) · `npm run build:electron` · `npm run dist:win`.
- Playwright ghim `@playwright/test` 1.63.0. E2E dài nên ghi log ra file. Không build lại `dist/` khi E2E đang chạy (vite preview phục vụ thư mục này); `build:electron` cũng ghi đè `dist/`.
- Cloud: không push tag, không tạo nhánh khác; không có key ElevenLabs/Gemini (AI test bằng `?mockAI=1`); proxy chặn YouTube, trang tài liệu, `api.elevenlabs.io`, `github.io`; không có Windows. `package-lock.json`: gói `@mediapipe/tasks-vision` cũng mang version `1.2.3`, nên đừng thay chuỗi version hàng loạt (chỉ sửa hai dòng version của gói gốc).

## 8. Bước tiếp theo (ưu tiên giảm dần)

**Đã chốt hướng 2.4 (2026-12-04)**: đồ họa chuyển động, chữ, font, bản cài đặt, theo hai video mẫu người dùng gửi.
- Kế hoạch và phân tích ở `docs/ke-hoach-2.4-do-hoa.md`.
- Prompt từng giai đoạn A–F ở `docs/prompts/2.4-cac-giai-doan.md`.
- Phiên mới bắt đầu bằng "Prompt chung" + prompt giai đoạn A, trừ khi người dùng gửi việc khác.
- Người dùng đã xác nhận (2026-12-04):
  - bản cài NSIS + portable lite;
  - web chỉ xem trước đồ họa;
  - AI dùng Gemini, chừa chỗ cho Claude API;
  - dùng cá nhân, không thương mại → Remotion thuộc diện Free License (vẫn không làm lõi).
  - Xem mục 0 của kế hoạch.


1. Người dùng thử bản 2.3.8 trên Windows. Cần thử: tải một link YouTube (gửi lại nhật ký lỗi nếu còn lỗi); "Tối ưu video có thoại" với video nói vấp nhiều (xem morph cut có hết giật không); sửa kịch bản cắt / phụ đề rồi áp dụng; áp dụng phong cách đầy đủ.
2. Nếu morph cut méo ở cảnh người nói quay đầu mạnh: thêm ngưỡng độ lớn chuyển động để tự chuyển sang hòa trộn, hoặc cho chọn kiểu theo từng điểm cắt ngay trong nhật ký.
3. Có thể làm tiếp: hòa âm 10–20 ms hai bên điểm cắt; chuyển cảnh hiện cả khi dừng rồi nhảy vào giữa (giải mã khung cuối đoạn trước theo yêu cầu); chèn "thẻ câu hỏi" (tiêu đề phần) thành chữ trên hình từ `sections`.
