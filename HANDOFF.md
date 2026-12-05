# HANDOFF — Video Editor PCGX - thsky

## 0. Tiến độ phiên đang làm

Phiên đang làm ghi vào đây ở mỗi điểm lưu (commit + push): mục đã xong (kèm commit), mục đang dở và dở chỗ nào, bước kế tiếp, giả định đã chọn, kết quả test gần nhất. Phiên mới đọc mục này trước tiên.

**Phiên "AI edit Video có duyệt" — đã xong** trên nhánh `claude/dazzling-brown-3ywxr6`, theo prompt `docs/prompts/2.4-ai-edit-duyet-kich-ban.md` (người dùng dán, đính kèm `tomtat1.txt` và một file `.srt` mẫu; chỉ lấy định dạng, nội dung không đưa vào repo). Giai đoạn E: người dùng báo các tính năng của bản mới nhất đã ổn trên Windows; không có lỗi cần sửa trước (việc 0 rỗng). `package.json` vẫn 2.4.0, schema dự án vẫn **v9** (bản duyệt nằm ngoài `ProjectDoc`, file cũ không có trường `review` vẫn mở được; bản cũ của app bỏ qua trường lạ).

- **Đã làm (một điểm lưu, commit ngay sau mục này):**
  - **Bước 1 "Chép lời + AI đề xuất"** (`runReviewStep1` trong `src/state/reviewActions.ts`): chép lời ElevenLabs (dùng lại bản chép lời đã có), luật cục bộ + Gemini đề xuất, dò "tiếng nói không có chữ", rồi dựng **Kịch bản duyệt**. Không đụng timeline (E2E so cả JSON dự án trước / sau). Phần dùng chung với chế độ cắt luôn tách ra trong `src/state/cleanupActions.ts` (`cleanupPrecheck`, `cleanupConsent`, `analyzeSpeech`, `startCleanupJob`, `sourceEnvelope` có cache).
  - **Kịch bản duyệt** (`src/core/reviewScript.ts`, định dạng bám `tomtat1.txt`): tiêu đề, chủ đề, `[ĐOẠN n – tiêu đề | Nguồn: mm:ss.cc - mm:ss.cc]`, lời giữ lại theo câu; cắt nhỏ đánh dấu trong câu `[-ừm-]`, khoảng lặng `[-…0,8s-]`, tiếng nói không có chữ `{ừm? 0,3s}`; khối lớn `[CẮT BỎ – lý do | Nguồn: … | n s]` (đổi thành `[GIỮ …]` để lấy lại cả khối). `readReview` căn chữ đã sửa vào mốc từng từ (`alignPart`: so token, xóa = cắt, bỏ `[- -]` = giữ, xóa `{ừm?}` = cắt, đổi chữ = sửa chính tả; chữ gõ thêm không có tiếng nhập vào chữ phụ đề của từ bên cạnh). Cửa sổ `src/ui/ReviewDialog.tsx`: sửa, Khôi phục bản AI đề xuất, Tải / Mở `.txt` (bỏ BOM, CRLF → LF, file sai loại bị từ chối), Xuất SRT bản duyệt, Rà từ đệm.
  - **Bước 2 "Duyệt và cắt"** (`applyReviewStep2`): `cutsFromReview` → `refineCuts` (giữ tiếng không có chữ mà người dùng bỏ dấu) → `buildCleanup` (applyCuts, làm mượt, sinh phụ đề từ chữ đã sửa) → phong cách đã học; hộp xác nhận liệt kê giữ lại / cắt thêm / sửa chữ; **một bước Hoàn tác**. Chạy lại Bước 2 thay bước trước (Hoàn tác vẫn về trước Bước 2 đầu). Timeline đổi sau Bước 1 thì hỏi: Hủy / Chạy lại Bước 1 / Vẫn cắt theo bản duyệt.
  - **Rà từ đệm còn sót** (trước cắt: đánh dấu vào bản duyệt; sau cắt: cắt thẳng, một bước Hoàn tác `Cắt từ đệm còn sót`): từ đệm trong lời giữ lại (cả "à / ạ / thì" sát chữ, loại "có thể là từ đệm" không tích sẵn), tiếng nói không có chữ ≥ 0,15 s (chỉnh 0,05–1 s, `voiceMin`), nút Nghe, tích chọn.
  - **SRT chỉ là đầu ra**: Xuất phụ đề hỏi 2 loại, tên file ghi rõ: `<tên>_SRT-ban-duyet_gio-video-goc.srt` (SRT bản duyệt, giờ video gốc) và `<tên>_SRT-sau-cat_gio-video-da-dung.srt` (SRT sau cắt, để đăng). Định dạng như `.srt` mẫu: UTF-8 không BOM, xuống dòng LF, đánh số, tối đa 2 dòng. Nhập `.srt` hỏi giờ video gốc hay đã dựng (đoán theo tên file), giờ gốc được đổi sang giờ đã dựng (`sourceCuesToTimeline`), dòng rơi vào đoạn đã cắt bị bỏ và báo số.
  - **ElevenLabs**: tài liệu (SDK 2.81.0, trường `no_verbatim` của `scribe_v2`: "true thì bỏ từ đệm, nói lặp, tiếng không phải lời") → gửi `no_verbatim=false` để giữ từ đệm (`src/ai/elevenlabs.ts`, unit `elevenlabsRequest.test.ts`). `keyterms` (thêm 20 % phí) không dùng. Ghi ở `KNOWN_ISSUES.md` mục 18.
  - **Chế độ cũ** "Cắt luôn, không duyệt" giữ làm tùy chọn (`cleanup.review = false`); mặc định có duyệt. Lời dặn Gemini nêu thêm "à, ạ, thì, là" khi ngập ngừng, mỗi từ đệm là một mục có mốc riêng.
  - Bản duyệt lưu theo dự án (`ProjectFile.review`, tự lưu phiên, mở lại dự án), không nằm trong lịch sử Hoàn tác.
  - Tài liệu: hướng dẫn (nút i) trang "AI edit Video (duyệt rồi cắt video có thoại)", README, CHANGELOG, KNOWN_ISSUES mục 18, `docs/test-report.md`, ảnh chụp `docs/screenshots/31`–`35`.
- **Kế tiếp:** người dùng thử trên Windows với key ElevenLabs / Gemini thật và video C0493 (danh sách trong câu trả lời cuối của phiên). Không còn việc dở.
- **Giả định đã chọn:** mặc định chế độ có duyệt; chế độ lưu trong tùy chọn dọn video của dự án (có Hoàn tác như các tùy chọn khác); trong Rà từ đệm, "tiếng không có chữ" và từ đệm chắc chắn được tích sẵn, "có thể là từ đệm" (à, ạ, thì, là…) không tích; SRT xuất LF, không BOM như file mẫu; tên file SRT không dấu để an toàn khi tải lên; chạy lại Bước 2 thay bước Bước 2 trước (một Hoàn tác về trước Bước 2 đầu tiên); chữ gõ thêm trong bản duyệt không có tiếng nên chỉ thành chữ phụ đề của từ bên cạnh.
- **Điểm lưu:** commit `ccac6c9`. Commit cuối (ngay sau mục này) chỉ ghi kết quả kiểm thử cuối.
- **Test cuối phiên:** typecheck sạch (web + Electron); build web đạt; unit 376/376 (36 file, mới `reviewScript.test.ts` 19 test, `elevenlabsRequest.test.ts` 1 test); E2E 63/63 (6,2 phút, mới `g17-review` 3 bài) trên bản build cuối. Lượt trước đó 62/63: bài `g6` "tốc độ 2× + … phụ đề" chưa trả lời hộp thoại mới khi nhập `.srt` trên timeline đã cắt (hỏi giờ video gốc hay đã dựng), đã sửa bài test. SRT sau cắt lệch lớn nhất 0,001 s, SRT bản duyệt 0 s so với mốc từ. Build Electron Linux đạt; smoke dưới xvfb (sau E2E): `electron-smoke` ok, `smoke-24` 19/19, `smoke-audio` 16/16, `smoke-gfx` 12/12, `smoke-gfxc` 38/38 (23,8 / 26,2 / 26,5 khung/giây có đồ họa).

## 1. Mục tiêu và mốc hiện tại

Web app (Vite + React + TS, chạy hoàn toàn trong trình duyệt) và bản Windows (Electron). App chuyển video ngang dài thành video dọc ngắn rồi dựng tiếp như CapCut, theo `SPEC.md`.

Đang làm **2.4 theo kế hoạch `docs/ke-hoach-2.4-do-hoa.md`** trên nhánh `claude/dazzling-brown-3ywxr6`.

- **Giai đoạn A đã xong** và người dùng đã thử đạt 7/7 bước trên Windows: Video phủ, công cụ FFmpeg / yt-dlp, bản cài NSIS, spike chụp HTML.
- **Giai đoạn B đã xong**: làn Đồ họa HTML (xem trước + xuất desktop), thư viện 25 font tiếng Việt, mẫu "Chữ", phụ đề kiểu mới. Người dùng thử trên Windows: đạt phần đồ họa, xuất và phụ đề. Chưa tìm thấy nút nhập font (nằm cuối danh sách font), nên phần nhập font chưa được thử. Cảnh báo bản web chưa thử. Chi tiết ở `docs/test-report.md` mục 2.4-B.
- **Giai đoạn C đã xong**: thư viện 34 mẫu / 55 mục có ảnh thu nhỏ và tìm kiếm, 4 bố cục vẽ trên khung video, 2 bộ phong cách, xuất nhanh hơn. Ngoài ra sửa các việc còn lại của B: nút nhập font ở đầu danh sách, mục "Font của tôi", giao diện ở 125–150 %. Người dùng thử trên Windows: bước 1–6 đạt, bước 7 (nhập font) chưa thử. Chi tiết ở `docs/test-report.md` mục 2.4-C.
- **Bổ sung sau thử nghiệm C đã xong**, người dùng thử trên Windows báo **cơ bản đạt**, không có lỗi cần sửa ngay: làm theo 2 video và ảnh chụp người dùng gửi. Gồm: tránh mặt khi thêm đồ họa, sửa khoảng trống của số đếm, phụ đề tự thu chữ + chia dòng đều, bóng chữ trên video, cửa sổ vừa màn hình, xuất mặc định tối đa 30 khung/giây, phụ đề **Chữ đuổi**, thêm 5 bộ phong cách (tổng 7). Chi tiết ở mục 4b và `docs/test-report.md` mục "2.4-C bổ sung".
- **Giai đoạn D (Âm thanh) đã xong**, người dùng đã thử 6 điểm trên Windows, đạt (báo trong tin nhắn đầu của phiên E): hạ nhạc khi có giọng, 10 loại tiếng hiệu ứng tạo bằng thuật toán (thư viện, làn riêng, tự gắn theo đồ họa, bộ tiếng theo bộ phong cách), tiếng của người dùng, hòa âm 16 ms ở điểm cắt, giới hạn đỉnh −1 dBTP khi chuẩn hóa. Schema v8. Chi tiết ở mục 4c và `docs/test-report.md` mục 2.4-D.
- **Giai đoạn E đã xong**, người dùng báo đã ổn trên Windows (tin nhắn đầu phiên AI edit có duyệt): 6 điều chỉnh sau thử nghiệm D (việc 0), kế hoạch đồ họa `.graphics.json`, AI đạo diễn đồ họa, AI học phong cách v3 → bộ phong cách. Chưa thử với key Gemini thật và chưa nghiệm thu trên 2 video mẫu thật (phiên E không nhận được file video). Chi tiết ở mục 4d và `docs/test-report.md` mục 2.4-E.
- **AI edit Video có duyệt đã xong** (phiên sau giai đoạn E, prompt `docs/prompts/2.4-ai-edit-duyet-kich-ban.md`), chưa được người dùng thử trên Windows: Bước 1 "Chép lời + AI đề xuất" → Kịch bản duyệt sửa được → Bước 2 "Duyệt và cắt" (một bước Hoàn tác), Rà từ đệm còn sót trước / sau cắt, SRT 2 loại (bản duyệt theo giờ video gốc, sau cắt để đăng), ElevenLabs giữ từ đệm (`no_verbatim=false`). Chế độ cũ "Cắt luôn, không duyệt" là tùy chọn. Chi tiết ở mục 0 và 4e.
- **Giai đoạn F (tùy chọn) chưa làm**: whisper.cpp, xuất / nhập HyperFrames, Remotion nếu cần. Prompt dán sẵn: `docs/prompts/2.4-giai-doan-F.md`.
- `package.json` là **2.4.0** (người dùng tự đổi ở commit 048023d). Người dùng tự chọn số phiên bản, phải hỏi trước khi đổi.
- Schema dự án **version 9** (từ giai đoạn E, đọc được v1–v8); công thức `.style.json` **version 3** (đọc được v1, v2); file kế hoạch đồ họa `.graphics.json` version 1.
- Phát hành trước: tag `v1.2.3`, `v2.3.6`, `v2.3.8` có Release. **2.4 chưa có tag.**

## 2. Đã làm trong giai đoạn A

**Video phủ (làn `overlay`)**
- Mô hình (`core/types.ts`):
  - `MediaAsset.kind` thêm `'video'` (có `width/height/hasAudio/videoCodec/proxyPath`);
  - `OverlayTrack`;
  - `OverlayClip`: `assetId`, `start`, `sourceStart/End`, `speed`, `row`, tư thế `x/y/w/rotation/opacity`, `keyframes[]` (`t` tính từ đầu mục, `ease`), `frame: none|mac|phone`, `frameTheme`, `frameTitle`, `radius`, `border`, `borderColor`, `shadow`, `tiltX/tiltY`, `volume`, `muted`.
  - `project.ts` đọc v1–v5, đảm bảo có làn overlay.
- Lõi `core/overlay.ts` (thuần, có unit test):
  - thời gian: `overlayDuration/End/SourceTime`;
  - keyframe: `poseAt` (nội suy theo easing), `setPoseAt` (auto keyframe: có keyframe thì sửa hoặc thêm tại thời điểm đó, không có thì sửa tư thế tĩnh), `applyEnter/applyExit` (6 kiểu);
  - cắt: `splitOverlayClip`, `trimOverlay`, `overlayTrimBounds`;
  - hàng: `resolveOverlayRows`, `overlaysInDrawOrder` (hàng thấp vẽ trước);
  - hình học: `cardLayout` (khung mac / điện thoại), `overlayRect`, `overlayHitRect` (bao các góc sau khi chiếu nghiêng 3D);
  - nghiêng 3D: `makeProjector` + `triangleAffine` + `tiltGrid` (lưới tam giác affine).
- Vẽ `core/overlayDraw.ts` `OverlayPainter`: dựng thẻ trên OffscreenCanvas (khung, bo góc, viền), nghiêng bằng lưới, rồi vẽ với tư thế, xoay, độ mờ và bóng theo cỡ khung. Cùng một mã cho `media/player.ts` (xem trước) và `media/export.worker.ts` (xuất).
- Xem trước `media/player.ts`:
  - mỗi video phủ có một thẻ `<video>` trong pool: chạy theo khi phát, tua chính xác khi dừng, chuẩn bị trước 1,2 giây;
  - tiếng đi qua `GainNode`;
  - `overlaysSettled()` và `overlayStats()` dùng cho test.
- Xuất:
  - `export.worker.ts` `OverlayFeed`: mở một `Input` mediabunny mỗi video phủ (mở khi cần), `samplesAtTimestamps` theo các khung xuất, giữ khung cuối;
  - `state/actions.ts` `exportExtras` gửi `overlays` (ảnh → bitmap, video → `SourceRef`) và trộn tiếng video phủ vào `music` (id `ov_<id>`).
- UI:
  - `ui/AssetLibrary.tsx` thêm kind `video` (thư viện "Video phụ" trong tab Video, `LeftPanel`);
  - `ui/timeline/Timeline.tsx`: làn "Video phủ" nhiều hàng, ảnh thu nhỏ, dấu keyframe, kéo / cắt mép, ẩn / tắt tiếng;
  - `ui/OverlayEditor.tsx` (tab "Video phủ" ở cột Thuộc tính);
  - `ui/OverlayBoxes.tsx` (kéo / đổi cỡ trên khung xem trước);
  - `ui/fields.tsx` (các ô dùng chung, tách từ `RightPanel`).

**Công cụ (Electron)**
- `electron/toolsCore.ts` (thuần, có unit test):
  - thứ tự tìm: biến `PCGX_FFMPEG/FFPROBE/YTDLP` → `resources/tools` → `<userData>/bin` → PATH; riêng yt-dlp tìm thư mục dữ liệu trước bản đi kèm;
  - đọc phiên bản, so phiên bản app và yt-dlp, `parseLatestYml`;
  - lệnh `proxyArgs`, `loudnorm*`, `audioPostArgs`, `parseEbur128`, `ytdlpMergeArgs`, `explainFfmpeg`.
- `electron/tools.ts`:
  - `findTool`, `toolsStatus` (edition `full` khi có `resources/tools/ffmpeg.exe`);
  - `seedYtdlp` (chép bản đi kèm sang thư mục dữ liệu), `checkYtdlp`, `updateYtdlp`, `autoUpdateYtdlp` (mỗi tuần, 20 giây sau khi mở);
  - `makeProxy` (`<userData>/proxies`, tên theo sha1 của đường dẫn, dung lượng và ngày sửa; ghi `.part` rồi đổi tên);
  - `audioPost` (đo → áp → đo lại bằng ebur128 → thay file);
  - `cancelJob`, tiến độ `tools:progress`.
- `electron/updater.ts`:
  - electron-updater 6.8.11, GitHub `thachhoang90/VideoEditorPCGX_SPEC`;
  - chỉ bản NSIS đã đóng gói trên Windows tự cài; bản portable (`PORTABLE_EXECUTABLE_FILE`), Linux và test chỉ đọc `latest.yml`;
  - `PCGX_UPDATE_URL` (feed thay thế), `PCGX_UPDATE_AUTOTEST=1` (CI: kiểm tra → tải → cài im lặng), `PCGX_NO_AUTO_UPDATE`.
- `main.ts`: IPC `tools:*`, `update:*`, `shell:openExternal` (chỉ https). `downloadYoutube` bước 0: có FFmpeg thì tải `bv*+ba/b` và ghép MP4; lỗi thì về luồng cũ.
- Renderer:
  - `ui/ToolsSection.tsx` (Cài đặt → Công cụ, Cập nhật ứng dụng; bản web hiện một dòng giải thích);
  - `state/appUpdate.ts` + nút `update-badge` ở `TopBar`;
  - `state/proxyActions.ts` `offerProxy` (hỏi qua `askChoice`, chạy task có tiến độ);
  - `actions.ts` `importVideo` → `openViaProxy`: lỗi `undecodable` thì dùng `doc.source.proxyPath` nếu còn, không thì hỏi tạo proxy; `info` giữ tên / dung lượng / hash / đường dẫn / codec của file gốc, `sourceRef` trỏ tới proxy;
  - `assetActions` làm tương tự cho video phủ;
  - `ExportDialog`: `opt-loudnorm`, `opt-denoise` (`ExportSettings.loudnorm/denoise`); `postProcessAudio` chạy sau khi xuất; `lastExport` chỉ được gán khi file đã xong cả bước âm thanh.

**Đóng gói**
- `electron-builder.yml` là cấu hình gốc: portable lite, Linux dir, `publish: github`.
- `electron-builder.nsis.yml` (`extends`): NSIS `oneClick`, `perMachine: false`, `extraResources` từ `build/tools/win` sang `tools`.
- `scripts/fetch-tools.mjs`:
  - FFmpeg 8.1.1 essentials (mirror GyanD/codexffmpeg, SHA-256 `6f58ce88…`);
  - yt-dlp 2026.11.23 (SHA-256 `622ed480…`);
  - giấy phép và `tools.json`; cache ở `build/tools/cache`.
- `.github/workflows/windows.yml` thay `release.yml`; `tests/install-smoke.cjs`; `tests/ci/electron-builder.next.yml` (bản thử 99.0.0, chỉ dùng trong CI).

**Spike** `scripts/spike-html-capture.cjs`: kết quả ở `docs/ke-hoach-2.4-do-hoa.md` mục 7.1. Chưa đưa vào app.

**Tài liệu**: `docs/third-party.md` (mới, giấy phép mọi thứ đi kèm), README (bản cài đặt / lite, công cụ, cập nhật, phát hành), hướng dẫn trong app (`src/ui/HelpDialog.tsx`: trang "Video phủ" và "Bản Windows"), `docs/timeline-schema.md` (schema v5), CHANGELOG, KNOWN_ISSUES mục 4 và 12, `docs/test-report.md`.

## 3. Đã làm trong giai đoạn B

Thiết kế theo kế hoạch mục 5.2 (mô hình HyperFrames: HTML + CSS + Web Animations API, tua theo thời gian, không GSAP).

**Bản đồ file**

| Phần | File |
|---|---|
| Kiểu dữ liệu, schema v6 | `src/core/types.ts` (`GraphicClip`, `GraphicTrack`, `SubtitlePreset`, `UserFontRef`, `SubtitleCue.emph`), `src/core/project.ts` (đọc / ghi, nâng cấp v5 → v6), `src/core/tracks.ts` (hàng của làn Ảnh và Đồ họa dùng chung `resolveRows`, `MAX_GRAPHIC_ROWS = 8`), `src/core/groups.ts` |
| Mẫu | `src/graphics/templates/<id>/{template.html, schema.json, meta.json}`; hiện có `chu` (43 tham số, 8 kiểu có sẵn). `src/graphics/model.ts`: nạp mẫu, trình kiểm tra (không script, không URL ngoài, khóa và mặc định đúng kiểu), ép kiểu tham số, tách đôi (`_offset`), từ của dòng phụ đề, `toggleEmph` |
| Runtime | `src/graphics/runtime/{main.ts, anims.ts, richtext.ts}`: build bằng esbuild thành IIFE, nhúng qua `virtual:graphics-runtime` (`vite.config.ts`). API: `window.__gfx.load(scene, fonts, cssW, cssH)`, `seek(t, seq)`. DOM mỗi mục: `.g-pos` > `.g-in` > `.g-emph`. Hàng đánh dấu `#seq` nằm 1 px CSS dưới khung, màu = số lần tua |
| Cảnh | `src/graphics/docScene.ts`: `sceneSize(doc)` (rộng = cỡ xuất, hoặc 1080 × tỷ lệ), `exportScene(...)` dùng chung cho xem trước và xuất; `src/graphics/host.ts`: trang HTML chứa runtime |
| Xem trước | `src/ui/GraphicsLayer.tsx`: iframe `sandbox="allow-scripts"`, rộng 1080 rồi thu theo khung; `graphicsPreviewState` cho test |
| UI | `src/ui/GraphicsLibrary.tsx` (tab Đồ họa cột trái), `src/ui/GraphicEditor.tsx` (form tự sinh theo nhóm, thanh rich text), `src/ui/FontPicker.tsx`, `src/ui/SubtitlePresets.tsx` (kiểu phụ đề, chip từ nhấn), `src/ui/RightPanel.tsx` (tab Đồ họa), làn trong `src/ui/timeline/Timeline.tsx` |
| Hành động | `src/state/graphicActions.ts` (thêm, sửa tham số, áp kiểu giữ vị trí và chữ tự gõ, đồng bộ `doc.fonts`), `src/state/actions.ts` (`prepareGraphics` trong `exportVideo`, cảnh báo font thiếu khi mở dự án) |
| Xuất desktop | `electron/graphics.ts` (`gfxOpen`, `gfxFrame`, `gfxClose`), IPC `gfx:*` trong `electron/main.ts` + `preload.ts`; worker `src/media/export.worker.ts` (`GraphicsLayer`: hỏi khung k và k+1 trước, đổi BGRA premultiplied → RGBA, vẽ sau `drawOverlays`), `src/media/exportClient.ts` (trả lời yêu cầu `gfx`) |
| Font | `scripts/fonts-catalog.mjs` (kiểm tra 201 ký tự bằng fontkit, sinh `src/fonts/catalog.generated.ts`, `docs/font-check.md`, `public/licenses/fonts-OFL.txt`), `src/fonts/library.ts` (font đi kèm, font nhập trong IndexedDB theo SHA-256, `sceneFonts` đưa font dạng base64 cho cửa sổ xuất) |

**Cách xuất lớp đồ họa** (bản desktop): `prepareGraphics` dựng cảnh, nạp font, gọi `gfxOpen`. Cửa sổ offscreen trong suốt, phiên riêng `pcgx-graphics-export` chỉ cho `data:` / `blob:` / `about:`. Với mỗi khung có đồ họa, main tua runtime tới t, chờ sự kiện `paint` có hàng đánh dấu đúng số lần tua, cắt vùng có hình rồi trả về. Nếu hệ thống giữ cửa sổ nhỏ hơn yêu cầu, `gfxOpen` thử lại ở tỷ lệ 2 rồi 4 (chưa xảy ra trên Linux). Khi bật phụ đề kiểu mới và gắn phụ đề vào hình, runtime vẽ phụ đề và canvas không vẽ nữa (`subtitlesInGraphics`).

**Bản web**: xem trước đủ; xuất không có đồ họa, phụ đề kiểu mới vẽ như Cổ điển. Hộp Xuất video (`export-graphics-web`) và toast báo số mục thiếu.

**Tài liệu**: CHANGELOG, KNOWN_ISSUES mục 13, `docs/timeline-schema.md` (v6), `docs/third-party.md` (24 font, fontkit), `docs/font-check.md`, `docs/test-report.md` mục 2.4-B, README, hướng dẫn trong app (trang "Đồ họa" và "Font và phụ đề kiểu mới").

## 4. Đã làm trong giai đoạn C

Thiết kế theo kế hoạch mục 2 (danh mục thành phần) và 5.2 (bố cục). Không dùng GSAP, không lấy khối mẫu nào của HyperFrames.

**Bản đồ file**

| Phần | File |
|---|---|
| Mẫu | `src/graphics/templates/<id>/` (34 thư mục). `meta.json` có `group`, `tags` (từ khóa tìm kiếm, không dấu), `presets`, `layout` (`blur` / `split` / `fullscreen` / `punch`), `thumbAt` (thời điểm chụp ảnh thu nhỏ), `thumbFrame` (ảnh thu nhỏ đặt mẫu lên người nói giả), `sfx` (tiếng gợi ý, dùng từ giai đoạn D). Nhóm tham số dùng chung (`"use": [...]` trong `schema.json`) ở `src/graphics/common.ts`: Vị trí, Vào / nhấn / ra, Màu & font (theo bộ phong cách), Video nền khi hiện |
| Runtime (mở rộng) | `src/graphics/runtime/main.ts`. Lệnh mới: `data-list` (lặp theo tham số danh sách), `data-icon` (biểu tượng từ `src/graphics/icons.generated.ts`, sinh bởi `scripts/gen-icons.mjs`), `data-count`, `data-clock`, `data-particles` (theo seed), `data-color`, `data-num`. Biến `--p-<khóa>` cho từng tham số và `--th-*` cho theme. Trình kiểm tra trong `model.ts` biết các lệnh này |
| Theme và bộ phong cách | `src/graphics/theme.ts` (`DEFAULT_THEME`, `STYLE_KITS`, `normalizeTheme`, `onBackgroundVars`); `src/graphics/kitApply.ts` (`applyKit` thuần: theme, xóa màu / font riêng gắn theme, kiểu phụ đề, chuyển cảnh `auto: 'kit'`); `src/state/kitActions.ts` (một bước hoàn tác, thông báo). Tham số gắn theme có mặc định `''`, `resolveParams` điền từ theme; `paramVars(def, params, raw)` chỉ đặt `--th-*` riêng khi người dùng tự chọn. `applyBackgroundContrast` đổi màu chữ của đồ họa nằm trên nền toàn màn hình màu sáng |
| Bố cục | `src/graphics/layout.ts` (đoạn bố cục lấy từ làn Đồ họa, `docLayout`), `src/graphics/layoutState.ts` (trạng thái tại t, thuần, dùng cả trong worker), `src/media/layoutDraw.ts` (vẽ lên canvas: làm mờ trên bản thu nhỏ, chia đôi, nền, phóng to). Gọi từ `media/player.ts` (xem trước) và `media/export.worker.ts` (xuất) |
| Thư viện | `src/graphics/library.ts` (`fold` bỏ dấu, `libraryGroups`, `GROUP_ORDER`), `src/graphics/thumbs.ts` + `src/graphics/thumbs/*.webp` (55 ảnh, 320×200, khoảng 300 KB), `src/ui/GraphicsLibrary.tsx` (bộ phong cách, Font của tôi, tìm kiếm, nhóm, thẻ kéo thả), `src/ui/MyFonts.tsx` |
| Ảnh thu nhỏ và trang thử | `scripts/gen-thumbs.mjs` (chạy Vite + trang `?gfxlab`, chụp bằng Playwright; `--check`), `src/graphics/lab.ts`, `scripts/gfx-sheet.mjs` |
| Xuất nhanh hơn | `electron/graphics.ts`: `frameAt(job, t, reuse)` trả "giống khung trước" khi chữ ký lớp đồ họa không đổi (biến `PCGX_GFX_NO_REUSE` tắt để đo). Worker dùng lại ảnh cũ |
| Schema v7 | `src/core/types.ts` (`ProjectDoc.theme`, `styleKit`, `ClipTransition.auto: 'kit'`), `src/core/project.ts` |

**Giao diện 125–150 %**: `src/ui/TopBar.tsx` (lớp `tb-label3`, `tb-long` / `tb-short`), `src/styles/theme.css` (điểm ngắt 1320 px và 1200 px, `.rt-toolbar select`, `.row.field`). E2E `g12` đo chữ bị cắt ở 4 cỡ khung.

**Tài liệu**: CHANGELOG, KNOWN_ISSUES mục 14, `docs/timeline-schema.md` (v7), `docs/third-party.md` (biểu tượng lucide, không có khối HyperFrames), `docs/test-report.md` mục 2.4-C, README, hướng dẫn trong app (trang "Bộ phong cách và bố cục khung hình", cập nhật trang Đồ họa và Font).

## 4b. Bổ sung sau thử nghiệm giai đoạn C

| Phần | File |
|---|---|
| Tránh mặt | `src/media/face.worker.ts` + `src/media/faceProbe.ts` (MediaPipe BlazeFace trên ảnh của canvas xem trước, worker riêng, tải chậm; `faceProbe.override` cho test). `src/graphics/faceAvoid.ts` (thuần: `avoidFaceShift` dò vị trí dọc ít che mặt nhất, tránh dải phụ đề, cách mép 4 %). Runtime trả hộp của một mục tại thời điểm t (`bounds` → `graphicBoxAt` trong `src/ui/GraphicsLayer.tsx`). `avoidFaces` / `canAvoidFaces` trong `src/state/graphicActions.ts`, gọi sau `addGraphicAt` khi thêm tại kim phát; nút "Tránh mặt" trong `GraphicEditor.tsx` |
| Số đếm | `renderCount` trong `src/graphics/runtime/main.ts`: khối số giữ bề rộng cuối ở cấp phần tử chứa, căn về phía không có chữ bên cạnh; chữ nhiều dòng thì giữ bề rộng từng số |
| Phụ đề chia dòng | `src/core/overlays.ts` (`balanceLines`, `fitSubtitle`, dùng trong `drawSubtitle`); runtime `fitSubBox` (`text-wrap: balance`). Toàn bộ chữ đồ họa dùng `text-wrap: pretty` |
| Chữ đuổi | preset `follow` (`SubtitlePreset`), `buildFollow` trong runtime: từ hiện theo thời điểm, ô màu (`.sub-cursor`) chạy bằng keyframe left/top/width/height đo từ vị trí từ, chữ từ đang nói tự chọn tối / trắng theo màu ô |
| Bộ phong cách | `STYLE_KITS` trong `src/graphics/theme.ts`: 7 bộ. Unit test kiểm tra tương phản (màu nhấn với chữ #141414 ≥ 4,5; chữ thẻ ≥ 7) và font có trong thư viện |
| Khung/giây khi xuất | `outputFps(source, mode)` trong `src/core/exportSettings.ts`; `exportSettings.fps` (`auto` / `source`) trong `types.ts`, `project.ts`; lựa chọn trong `ExportDialog.tsx` chỉ hiện khi video gốc trên 30 khung/giây |
| Cửa sổ | `electron/windowFit.ts` (`fitWindow`, thuần), dùng trong `electron/main.ts` |
| Mẫu có chữ trên video | thêm bóng chữ: `o-chat`, `vong-phan-tram`, `tieu-de-lon`, `tieu-de-nhieu-kieu` (ảnh thu nhỏ đã sinh lại) |

Test mới: `tests/unit/c8.test.ts`, `tests/e2e/g13-v24c2.spec.ts`, cảnh thứ 3 "Trắng – Xanh y tế" (Chữ đuổi) và kiểm tra mô hình nhận diện mặt trong `tests/electron-smoke-gfxc.cjs`.

## 4c. Đã làm trong giai đoạn D (Âm thanh)

| Phần | File |
|---|---|
| Hạ nhạc khi có giọng | `src/core/duck.ts` (thuần: đường giọng từ năng lượng 100 Hz của âm thanh gốc + đoạn nhạc đánh dấu `voice`, đường âm lượng nhạc có nhìn trước / giữ / thả). `src/state/audioActions.ts` (đo mức giọng nền, `currentDuck`, `duckForExport`, `watchDucking`). Xem trước: GainNode trong `src/media/player.ts` (`syncMusic`, lên lịch trước 50 ms). Xuất: `entryStream` trong `src/media/audioMix.ts`. Đường vàng: `DuckLine` trong `src/ui/timeline/ClipMedia.tsx`. Bảng: `src/ui/DuckControls.tsx` |
| Tiếng hiệu ứng | `src/audio/sfxSynth.ts` (10 loại, tất định theo seed, đỉnh −3 dBFS), `src/audio/sfxRender.ts` (`sfxClipSamples`: một hàm cho nghe thử, xem trước, xuất; fade 4 ms khi cắt mép), `src/core/sfx.ts` (loại, mặc định, `followGraphics` trong commit của store), `src/media/sfxPlayer.ts` (AudioBuffer trên đồng hồ AudioContext, lên lịch trước 0,3 s; `renderSfxPreview` cho test). Làn `x1` kind `sfx` (nhiều hàng như làn Ảnh) trong `src/ui/timeline/Timeline.tsx`. Thư viện `src/ui/SfxLibrary.tsx`, thuộc tính `src/ui/SfxEditor.tsx` |
| Gắn tiếng theo mẫu | `meta.json` "sfx" (chuỗi hoặc `{in, out}`), `src/audio/sfxSets.ts` (4 bộ tiếng, `soundsForGraphic`: điểm chạm ở 60 % hoạt ảnh vào, `attachSounds`), `src/state/soundActions.ts` (`withAutoSounds` khi thêm đồ họa, `attachAllSounds` một bước hoàn tác). `StyleKit.sfxSet` trong `src/graphics/theme.ts`. Tách đồ họa: tiếng "ra" chuyển sang nửa sau (`exitSoundsToSecondHalf` trong `src/ui/editActions.ts`) |
| Tiếng của người dùng | `src/state/soundActions.ts` (IndexedDB store `sounds`, DB version 4, khóa SHA-256, giải mã mono qua OfflineAudioContext; `watchMissingSounds` báo thiếu khi mở dự án). Xuất: `userSoundsFor` trong `exportExtras` (`src/state/actions.ts`) |
| Hòa âm ở điểm cắt | `src/core/xfade.ts` (`mainAudioPieces`: kế hoạch chung; `pieceGain`; `windowCurve` cho GainNode). Xuất: `mixEntries` trong `audioMix.ts`. Xem trước: `enterVideo` / `advance` trong `player.ts` (thẻ video cũ phát thêm `xfadeMs`, `fading`, `traceXfade` cho test). Ô chỉnh trong `AudioSegEditor` (`src/ui/RightPanel.tsx`) |
| Đỉnh −1 dBTP (desktop) | `TRUE_PEAK_MAX`, `parseTruePeak`, `truePeakTrim` trong `electron/toolsCore.ts`; lượt hạ đỉnh trong `audioPost` (`electron/tools.ts`) |
| Schema v8 | `src/core/project.ts` (`parseAudioSettings`, làn `sfx`, `duck` / `voice`), `docs/timeline-schema.md` |

Test mới: unit `sfxSynth`, `sfxSets`, `sfxMix`, `duck`, `xfade`, phần đỉnh thật của `toolsCore`; E2E `tests/e2e/g14-v24d.spec.ts` (4 bài, đo bằng ffmpeg qua `tests/e2e/audioMeasure.ts`); smoke `tests/electron-smoke-audio.cjs`. Test xuất hai lần trong một trang phải gọi `__pcgx.actions.resetLastExport()` (gán `lastExport = null` không có tác dụng).

## 4d. Đã làm trong giai đoạn E (AI đạo diễn đồ họa, kế hoạch đồ họa, AI học phong cách v3)

| Phần | File |
|---|---|
| Việc 0: tỉ lệ Gốc | `withSourceAspect`, `withShortAspect` trong `src/core/project.ts`; schema v9 (`aspect.preset = 'source'`) |
| Việc 0: timeline kiểu CapCut, khóa làn | thứ tự làn trong `src/ui/timeline/Timeline.tsx`, `Track.locked` + `src/core/locks.ts`; toast ở góc trên phải |
| Việc 0: AI học phong cách trong tab AI | `src/ui/LearnedStyle.tsx`, `src/state/learnedStyleActions.ts` (`doc.learnedStyle = { formula, auto }`, tự áp sau Chuyển Short / Tối ưu video có thoại) |
| Việc 0: phụ đề kéo trên khung xem trước | `src/ui/SubtitleBox.tsx`, `style.posX`, `subtitleLayout` trong `src/core/overlays.ts` (xem trước, worker xuất, runtime HTML dùng chung) |
| Việc 0: Chuẩn hóa / Lọc ồn ở tab Âm thanh, hộp thoại xuất xong | `src/state/audioFxActions.ts`, `source.audioFx`, `audioFxCopy` trong `electron/tools.ts`; `loudnormApplyFilter` kẹp LRA ≥ 0,1 |
| Kế hoạch đồ họa | `src/graphics/plan.ts` (`parseGraphicsPlan`, `validatePlan`, `applyPlan`, `planFromDoc`, `facesOnTimeline`), `src/state/planActions.ts`, `src/ui/PlanFileButtons.tsx`; `GraphicClip.auto = 'ai'`; định dạng ở `docs/timeline-schema.md` |
| AI đạo diễn đồ họa | `src/graphics/director.ts` (danh mục, lời nói, lời dặn, `directorSchema`, `directorAnswerToPlan`, `wordsFromCues`, `mockDirectorAnswer`), `src/ai/director.ts` (lớp nhà cung cấp: `geminiDirector`, `mockDirector`), `src/state/directorActions.ts` (`runGraphicsDirector`, `clearDirectorDraft`), `src/ui/GraphicsDirector.tsx` |
| AI học phong cách v3 | `src/graphics/styleKit.ts` (gom cụm màu OKLab, vai trò màu, font gần nhất, preset, mật độ, tiếng hiệu ứng, `buildLearnedKit`, `kitFromFormula`, `kitOf`, `kitsFor`, phần hỏi AI, `mockKitReading`), `src/core/styleFormula.ts` (đọc `.style.json` v1 / v2 / v3), `src/media/style.worker.ts` (`swatches` 64 px), `src/state/styleActions.ts` (16 khung), `src/ui/LearnedKitBox.tsx`; `StyleKit.autoSfx` trong `src/graphics/theme.ts` và `src/graphics/kitApply.ts`; tài liệu `docs/style-formula.md` |
| Hướng dẫn (nút i) | `src/ui/HelpDialog.tsx`: trang mới "AI đạo diễn đồ họa và kế hoạch đồ họa", viết lại "AI học phong cách" |

Test mới: unit `plan.test.ts`, `director.test.ts`, `styleKit.test.ts`; E2E `tests/e2e/g16-v24e.spec.ts` (3 bài); fixture `tests/fixtures/kit_ref.mp4` (`npm run gen:fixtures`). Bộ "Học: …" có mã `hoc`, lấy từ `doc.learnedStyle.formula.kit` qua `kitOf(doc, id)`; mọi chỗ cần bộ theo mã phải dùng `kitOf` / `kitsFor`, không dùng `kitById` (chỉ có 7 bộ dựng sẵn).

## 4e. Đã làm: AI edit Video có duyệt (Bước 1 / Bước 2)

| Phần | File |
|---|---|
| Kịch bản duyệt: dựng, đọc, căn theo từ, đổi thành đoạn cắt | `src/core/reviewScript.ts` (`proposalDoc`, `renderReview`, `parseReviewScript`, `alignPart`, `readReview`, `cutsFromReview`, `clipsSignature`) |
| Tiếng nói không có chữ, rà từ đệm | `findUntranscribedSpeech`, `voiceThreshold`, `scanFillers`, `markInReview`, `withVoice`, `hitCuts` trong `src/core/reviewScript.ts`; năng lượng từ `sourceEnvelope` (`src/state/cleanupActions.ts`, có cache) |
| Đổi giờ SRT | `sourceCuesToTimeline`, `timelineToSource` (mốc ở ranh giới đoạn cắt: đầu câu theo đoạn sau, cuối câu theo đoạn trước), `timelineCuesToSource` |
| Thao tác | `src/state/reviewActions.ts` (`runReviewStep1`, `applyReviewStep2`, `reviewBase`, `downloadReviewText`, `openReviewFile`, `saveSrt`, `srtFileName`, `scanReview`, `scanTimeline`, `cutTimelineHits`); phần dùng chung với cắt luôn ở `src/state/cleanupActions.ts`; lưu file văn bản `src/state/textFiles.ts` |
| Giao diện | `src/ui/ReviewDialog.tsx` (cửa sổ Kịch bản duyệt + Rà từ đệm), `src/ui/CleanupPanel.tsx` (chọn chế độ, Bước 1, Bước 2, Rà từ đệm sau cắt), hộp thoại hỏi 2 loại SRT trong `src/state/subtitleActions.ts`; `ChoiceRequest.width` |
| Lưu trữ | `ReviewDraft` + `ProjectFile.review` (`src/core/types.ts`), `parseReviewDraft` (`src/core/project.ts`), `store.review`, tự lưu phiên; `cleanup.review`, `cleanup.voiceMin` trong tùy chọn dự án |
| ElevenLabs | `no_verbatim=false` trong `src/ai/elevenlabs.ts` |

Test mới: unit `reviewScript.test.ts` (19), `elevenlabsRequest.test.ts` (1); E2E `tests/e2e/g17-review.spec.ts` (3 bài); fixture `tests/fixtures/speech_review.mp4` (`npm run gen:fixtures`) đi với `?mockAI=1&mockEnergy=1&mockSpeech=review` (bản chép lời giả `REVIEW_SPEC` trong `src/ai/mock.ts`: "à" sát chữ, một "ừm" không có trong bản chép lời ở 15,95–16,22 s). Bước 2 đọc lại toàn bộ văn bản mỗi lần; bản duyệt không nằm trong lịch sử Hoàn tác (nếu cần đổi, giữ nguyên tắc "Bước 1 không đổi timeline").

## 5. Kết quả kiểm thử

Xem `docs/test-report.md` mục "AI edit Video có duyệt", 2.4-E, 2.4-D, 2.4-C bổ sung, 2.4-C, 2.4-B và 2.4-A. Tóm tắt AI edit Video có duyệt: typecheck đạt, unit 376/376, E2E 63/63 (provider giả lập; SRT sau cắt lệch ≤ 0,001 s), 5 smoke Electron đạt; chưa thử ElevenLabs / Gemini thật và video có thoại thật. Tóm tắt giai đoạn E: typecheck đạt, unit 356/356, E2E 60/60 (provider giả lập: bản nháp 29 đồ họa cho video 3 phút; học phong cách từ video tổng hợp gần Kem – Cam Serif 97 %), 5 smoke Electron đạt (gốc, 2.4 A 19/19, âm thanh 16/16, đồ họa B 12/12, giai đoạn C 38/38); chưa thử Gemini thật và 2 video mẫu thật. Tóm tắt giai đoạn D: typecheck đạt, unit 298/298, E2E 51/51, smoke âm thanh 10/10 (hạ nhạc −11,98 dB trên file xuất, −14,0 LUFS sau chuẩn hóa, đỉnh ≤ −1 dBTP, thêm nhạc + tiếng hiệu ứng chậm hơn 6–14 %), smoke gốc, 2.4 A 19/19, đồ họa B 12/12, giai đoạn C 38/38. Tóm tắt phần bổ sung sau thử nghiệm C: typecheck đạt, unit 243/243, E2E 47/47, smoke Electron giai đoạn C 38/38 (thêm cảnh "Trắng – Xanh y tế" với phụ đề Chữ đuổi, so 1:1 4 khung; nhận diện mặt chạy trong app đóng gói với WebGL phần mềm, máy không WebGL thì báo rõ), smoke đồ họa giai đoạn B 12/12, smoke gốc và 2.4 A (19/19) đạt; workflow Windows lượt 47369726992 (commit `105da4d`) đạt. Tóm tắt giai đoạn C: typecheck đạt, unit 231/231, E2E 43/43, smoke Electron giai đoạn C 26/26 (dựng lại 2 đoạn 15 giây theo 2 bộ, so 1:1 9 khung: 8 mẫu + 4 bố cục), smoke đồ họa giai đoạn B 12/12, smoke gốc và 2.4 đạt; workflow Windows lượt 47335294826 đạt (thử cài 14/14). Tóm tắt giai đoạn B: typecheck đạt, unit 208/208, E2E 39/39, smoke Electron đồ họa 12/12 (Linux, xvfb). Giai đoạn A: smoke Electron 2.4 19/19; workflow Windows thử cài → chạy → cập nhật → gỡ 14/14 mục đạt; người dùng thử tay 7/7 bước đạt. Chạy lại:

```bash
npm ci && npm run gen:fixtures && npm run build
```

```bash
npm run typecheck && npm run test:unit && npm run test:e2e
```

Smoke Electron (Linux, cần xvfb và ffmpeg trong PATH):

```bash
npm run build:electron && npx electron-builder --linux dir --publish never
```

```bash
xvfb-run -a node tests/electron-smoke.cjs && xvfb-run -a node tests/electron-smoke-24.cjs
```

Smoke đồ họa (giai đoạn B). Cần màn ảo đủ lớn để khung xem trước đúng 1080×1920, và phải chạy **sau** E2E vì Playwright xóa `test-results/` mỗi lần chạy:

```bash
xvfb-run -a -s "-screen 0 2000x2600x24" node tests/electron-smoke-gfx.cjs
```

Smoke âm thanh (giai đoạn D, chạy sau E2E):

```bash
xvfb-run -a node tests/electron-smoke-audio.cjs
```

Smoke giai đoạn C (cùng điều kiện, ghi `test-results/v24c-*.png` và `v24c-gfx.json`):

```bash
xvfb-run -a -s "-screen 0 2000x2600x24" node tests/electron-smoke-gfxc.cjs
```

Ảnh thu nhỏ của thư viện: `node scripts/gen-thumbs.mjs` (sau khi sửa mẫu), `node scripts/gen-thumbs.mjs --check` (chỉ kiểm tra). Bộ biểu tượng: `node scripts/gen-icons.mjs`.

Spike: `xvfb-run -a -s "-screen 0 1920x2100x24" npx electron scripts/spike-html-capture.cjs --no-sandbox`. Sinh lại danh mục font: `node scripts/fonts-catalog.mjs`.

## 6. Chưa kiểm thử được

`KNOWN_ISSUES.md` mục 1–2 (AI thật), 4 (Windows thật), 11–16, 18.

- AI edit Video có duyệt chưa thử trên Windows và chưa thử với **ElevenLabs / Gemini thật** (không có key; E2E dùng bản chép lời giả và video tổng hợp `speech_review.mp4` có tiếng là các âm đơn). Chưa biết: ElevenLabs với `no_verbatim=false` trả về bao nhiêu "ừm / ờ" trong tiếng Việt thật; ngưỡng tiếng nói không có chữ (`voiceThreshold`) trên giọng thật, có nhạc nền hay tiếng ồn; độ lệch SRT sau cắt so với tiếng thật (test đo ≤ 0,1 s trên mốc từ của bản chép lời); file `.srt` xuất ra tải lên YouTube / Facebook. Chưa nghiệm thu trên video C0493 người dùng gửi (file có trong thư mục tạm của phiên nhưng không có key để chép lời).

- Giai đoạn E: người dùng báo đã ổn trên Windows, không gửi chi tiết từng điểm. Chưa thử AI đạo diễn đồ họa và AI học phong cách v3 với **Gemini thật** (không có key trong môi trường build; unit test chỉ kiểm tra đúng yêu cầu gửi đi qua fetch giả). Chưa nghiệm thu trên **2 video mẫu thật** (phiên E không nhận được file video): kết quả "gần bộ Kem – Cam Serif 97 %" đo trên video tổng hợp `kit_ref.mp4`. Chưa thử bản sao Chuẩn hóa / Lọc ồn ở tab Âm thanh với video thật dài trên Windows.
- Giai đoạn D: người dùng thử 6 điểm trên Windows, đạt. Chưa có số đo bằng tai về tiếng hiệu ứng, AAC của Windows với tiếng gõ phím.

- Giai đoạn C: người dùng đã thử bước 1–6 trên Windows (đạt). Chưa thử nút nhập font mới.
- Bổ sung sau thử nghiệm C: người dùng báo cơ bản đạt trên Windows, chưa có số liệu chi tiết. Các điểm chưa được kiểm riêng: tránh mặt với mặt người thật (test chỉ có mặt giả lập; mô hình thật mới được kiểm là tải và chạy được), chữ đuổi với bản chép lời ElevenLabs thật, cửa sổ app trên laptop 125–150 %, xuất video 59,94 khung/giây ở 29,97.

- Giai đoạn B chưa chạy trên Windows: chụp lớp đồ họa offscreen (có GPU hoặc không), nhánh tự mở lại ở tỷ lệ 2 khi cửa sổ bị giới hạn cỡ, tốc độ xuất có đồ họa, font nhập thật (.ttf / .otf của người dùng).

- Chưa ai bấm thử bản cài đặt trên Windows có màn hình. CI chỉ chạy thử cài / cập nhật / gỡ tự động trên máy ảo `windows-latest`. Ảnh chụp của CI (artifact `install-test`) chưa được xem vì môi trường làm việc không tải được artifact.
- Tải YouTube thật bằng yt-dlp thật.
- Video HEVC thật từ điện thoại (mới thử file HEVC tổng hợp).
- Spike chụp HTML trên Windows có GPU.

## 7. Trạng thái release

- Trên GitHub đã có tag và Release `v0.1.0`, `v1.2.3`, `v2.3.6`, `v2.3.8` (người dùng đẩy, workflow cũ `release.yml` build), mỗi Release chỉ có file `…-portable.exe`, **không có `latest.yml`**. Chưa có tag 2.4. Bản cài đặt lấy từ artifact CI sẽ thấy Release v2.3.8 là mới nhất và báo trong Cài đặt → Cập nhật ứng dụng rằng bản đó chưa có file cập nhật; hết khi có Release 2.4 trở lên do `windows.yml` đăng.
- `package.json` đã là 2.4.0. Người dùng quyết định khi nào push tag `v2.4.0` (sau giai đoạn B hay đợi các giai đoạn sau).
- Khi người dùng chọn số phiên bản: sửa `version` trong `package.json` (2 dòng đầu của gói gốc trong `package-lock.json`), commit, rồi người dùng push tag `v<version>`. Workflow `windows.yml` build bộ cài + bản lite và đăng Release kèm `latest.yml`, từ đó các bản cài đặt tự cập nhật.
- Mỗi lần push nhánh, workflow chạy build và thử cài / cập nhật / gỡ, nhưng không đăng gì.
- Pages tự deploy khi nhánh mặc định được push.

## 8. Quyết định đã chốt và lý do

- (Giữ từ trước) phụ đề lưu theo thời gian timeline; một làn video chính; chuyển cảnh nằm trong đầu đoạn sau; morph cut tự làm; không tạo nhánh `main`.
- **Video phủ là làn riêng** (`overlay`), không trộn vào làn Ảnh: có tiếng, tốc độ, nguồn video. Ảnh vẫn đưa vào được khi cần khung hoặc keyframe.
- **Keyframe tính từ đầu mục**, auto keyframe chỉ khi mục đã có keyframe: người mới không bị keyframe "tự sinh" ngoài ý muốn.
- **Nghiêng 3D bằng lưới tam giác affine** trên Canvas 2D (không dùng WebGL): cùng một mã chạy được trong worker xuất, không cần context GPU.
- **Proxy thay cho file gốc cả khi xuất**: WebCodecs không giải mã được file gốc, và chuyển hẳn sang FFmpeg pipeline là việc lớn ngoài phạm vi giai đoạn A. Proxy CRF 18 gần như không mất chất lượng.
- **Dự án ghi file gốc, proxy chỉ là `proxyPath`**: đổi máy hoặc xóa proxy thì vẫn nhận lại được file gốc và tạo lại proxy.
- **yt-dlp chép sang thư mục dữ liệu rồi tự cập nhật ở đó**: `resources` thuộc thư mục cài đặt và bị thay mỗi lần cập nhật app.
- **Bản lite không tự tải FFmpeg**: tránh tải 100 MB mà người dùng không biết; hướng dẫn chép tay.
- **Chuẩn hóa âm lượng là bước sau khi xuất**, chỉ mã hóa lại tiếng (`-c:v copy`): không đụng pipeline WebCodecs; lỗi thì giữ file như cũ.
- **Tải YouTube ghép tối đa 1080p**: video chỉ để đo phong cách rồi xóa.
- **Spike: đồng bộ khung bằng hàng đánh dấu số lần tua**: hai lần rAF không đủ (xem 7.1).

- **Xuất đồ họa bằng cửa sổ Electron offscreen + sự kiện `paint`** (cách A của spike), không dùng `capturePage` hay Puppeteer: 40–43 khung/giây so với 19–24 ở spike, cùng t cho cùng ảnh, alpha đúng, không cài thêm. Khung đúng được nhận ra bằng hàng đánh dấu màu = số lần tua (hai lần rAF không đủ).
- **Font cho cửa sổ xuất đi dạng base64 qua `executeJavaScript`** (FontFace từ dữ liệu), không qua `app://` hay `file://`: phiên của cửa sổ chặn mọi URL ngoài `data:` / `blob:`, font nhập của người dùng nằm trong IndexedDB của cửa sổ chính.
- **Cảnh dùng chung cỡ với file xuất** (`sceneSize`): rộng = cỡ xuất, xem trước thu nhỏ bằng CSS. Vì vậy vị trí, cỡ chữ, xuống dòng giống nhau ở hai nơi.
- **So điểm ảnh ở cỡ 1:1**: ở khung xem trước thu nhỏ, chữ serif mảnh lệch ở mép chữ (sai khác trung bình 15–17) dù lượng mực giống nhau trong 2%. Smoke đặt khung xem trước đúng 1080×1920 rồi so: 1,5–2,6.
- **Phụ đề kiểu mới do runtime vẽ** (cùng runtime với đồ họa), phụ đề Cổ điển vẫn vẽ bằng canvas như cũ: giữ nguyên hành vi và tốc độ cho dự án cũ.
- **Mẫu không có script**: hoạt ảnh do runtime của app tạo từ tham số; mẫu chỉ là HTML + CSS + schema. Chữ người dùng vào DOM qua `textContent`, hoặc đã escape khi điền vào chỗ `{{key}}` của mẫu.
- **Font nhập lưu ngoài dự án** (IndexedDB theo SHA-256): file dự án nhỏ, không phân phối lại font có thể có bản quyền; đổi máy thì app báo font cần nhập.
- **Chỉ đóng gói tập ký tự latin + vietnamese** của font: 25 font chỉ 1992 KB.

- **Bố cục vẽ trên canvas video** (`layoutDraw.ts`), không trong runtime HTML: làm mờ / chia đôi cần chính khung video, mà cửa sổ chụp đồ họa chỉ có lớp trong suốt. Cùng một mã chạy ở xem trước và worker xuất.
- **Làm mờ trên bản thu nhỏ** (chia 4 khi mờ ≥ 8 px, chia 2 khi ≥ 4 px) rồi phóng lại: làm mờ cả khung 1080×1920 tốn khoảng 63 ms mỗi khung, sau khi đổi thì xuất nhanh hơn khoảng 1,5 lần (14,9 → 22,1 khung/giây). Ảnh đã mờ nên không thấy khác.
- **Tham số gắn theme lưu `''`** thay vì chép màu của bộ vào từng mục: đổi bộ thì mọi mục đổi theo, file nhỏ, và biết được mục nào người dùng tự chọn màu.
- **Áp bộ phong cách là hàm thuần + một commit**: Ctrl+Z một lần trả về đúng dự án trước (E2E so cả JSON). Chuyển cảnh bộ đặt mang `auto: 'kit'` để đổi / bỏ bộ không đụng chuyển cảnh khác.
- **Ảnh thu nhỏ do runtime vẽ** và đóng gói sẵn (webp), không vẽ lúc mở app: mở tab nhanh, ảnh giống hệt đồ họa thật. Đổi mẫu thì chạy lại `gen-thumbs.mjs`; unit test báo khi thiếu ảnh.
- **Chữ trên nền sáng tự đổi màu** chỉ cho đồ họa, chỉ khi người dùng chưa tự chọn: bộ Kem – Cam có chữ màu kem dùng trên video tối; trên nền kem thì không đọc được.
- **Không lấy khối HyperFrames**: các khối dùng GSAP timeline; viết lại theo tham số và runtime của app gọn hơn, không phải ghi công.

- **Kịch bản duyệt là văn bản thường, đọc lại bằng cách căn theo từ** (không đánh mã ẩn vào chữ): người dùng sửa được trong app hoặc Notepad, mở lại vẫn đọc được; chữ nào không căn được thì giữ nguyên thay vì đoán.
- **Bản duyệt nằm ngoài lịch sử Hoàn tác và ngoài `ProjectDoc`** (`ProjectFile.review`, không tăng schema): Bước 1 không đổi timeline, và một Hoàn tác sau Bước 2 về đúng video trước Bước 2 mà vẫn giữ bản đang sửa để chạy lại.
- **Chạy lại Bước 2 thay bước Bước 2 trước** (Hoàn tác bước cũ rồi cắt lại từ video trước đó): sửa thêm rồi cắt lại không chồng hai lần cắt, một Hoàn tác vẫn về trước Bước 2.
- **SRT chỉ là đầu ra, giờ gốc đổi qua danh sách đoạn video chính** (`timelineToSource` / `sourceCuesToTimeline`): không thêm làn phụ đề theo giờ gốc; nhập SRT giờ gốc thì đổi sang giờ đã dựng và bỏ dòng nằm trong đoạn đã cắt.
- **Giữ từ đệm từ lúc chép lời** (`no_verbatim=false`) thay vì dò lại bằng mô hình khác; phần còn sót bắt bằng năng lượng tiếng (tiếng nói không có chữ), không cần mô hình VAD.

**Đã thử nhưng loại:**
- Đặt `lastExport` trước bước FFmpeg: test (và người dùng) đọc file khi tiếng chưa được chuẩn hóa. Nay `lastExport` chỉ được gán khi file đã xong.
- Spike: font `file://` (bị CORS chặn), custom property `inherits:false` (không tới `::before`), hoạt ảnh "ra" `fill:'both'` (đè hoạt ảnh vào).
- Giai đoạn C: ảnh thu nhỏ vẽ khi mở app (chậm, 55 lần dựng cảnh); làm mờ cả khung 1080×1920 bằng `ctx.filter = 'blur()'` (khoảng 63 ms mỗi khung); tô hộp vàng của cả cụm từ nhấn ngay từ từ đầu (lộ hộp trống); để màu kem của bộ trên nền kem.
- Giai đoạn B: menu chọn font dạng popup (bị cột Thuộc tính cuộn cắt mất, nay nằm trong luồng); so điểm ảnh bằng độ mờ hoặc ở khung thu nhỏ (không ổn định với chữ mảnh, xem trên); Bebas Neue và Caveat (thiếu dấu tiếng Việt).
- Dựng bộ cài NSIS trên Linux bằng Wine: Wine 64-bit trong container không chạy được trình tạo uninstaller 32-bit (`free(): invalid pointer`). Bộ cài chỉ build trên `windows-latest`.

## 9. Lệnh và hạn chế môi trường

- Lệnh: `npm run dev` · `npm run typecheck` · `npm run test:unit` · `npm run build` · `npm run test:e2e` (cần build + fixtures) · `npm run build:electron` · `npm run fetch:tools` · `npm run dist:win` (bộ cài + lite, trên Windows) · `npm run dist:win:setup` · `npm run dist:win:lite`.
- Playwright ghim `@playwright/test` 1.63.0. E2E dài nên ghi log ra file. Không build lại `dist/` khi E2E đang chạy; `build:electron` cũng ghi đè `dist/`. Playwright xóa `test-results/` mỗi lần chạy: chạy smoke Electron sau E2E.
- Ảnh `docs/screenshots/29–30` chép tay từ `test-results/v24e-director.png` và `v24e-style-kit.png` của E2E `g16-v24e` (chế độ giả lập, video thử tổng hợp).
- E2E `g12-v24c` ghi ảnh vào `docs/screenshots/21–22`; ảnh 23–26 lấy từ smoke giai đoạn C (dải khung, so sánh chia đôi) và `scripts/gfx-sheet.mjs` (bảng 55 ảnh thu nhỏ), chép tay.
- E2E `g11-v24b` ghi ảnh vào `docs/screenshots/15–17`; smoke đồ họa ghi `test-results/v24b-compare-*.png` (trái: xem trước, phải: file xuất). Ảnh 18–20 trong `docs/screenshots` là bản thu nhỏ 50% của ba ảnh so sánh đó.
- Cloud:
  - không push tag; không có key ElevenLabs / Gemini;
  - proxy chặn YouTube và `api.elevenlabs.io`;
  - github.com và release assets tải được; yêu cầu HEAD tới `releases/latest` bị chặn;
  - không có Windows.
- `package-lock.json`: gói `@mediapipe/tasks-vision` cũng mang version `1.2.3`, đừng thay chuỗi version hàng loạt.
- Xem kết quả workflow: `gh api "repos/thachhoang90/VideoEditorPCGX_SPEC/actions/runs?branch=claude/dazzling-brown-3ywxr6"`. File `install-smoke.json` và ảnh chụp nằm trong artifact `install-test`.

## 10. Bước tiếp theo (ưu tiên giảm dần)

1. **Người dùng thử "AI edit Video có duyệt" trên Windows** với key ElevenLabs / Gemini thật và video có thoại thật (danh sách trong câu trả lời cuối của phiên): Bước 1 không đổi timeline; "ừm" sót hiện ở Kịch bản duyệt hoặc Rà từ đệm; xóa trong bản duyệt thì hết cả trong video lẫn phụ đề; SRT sau cắt khớp tiếng; một Hoàn tác về trước Bước 2. Nếu tiếng không có chữ báo quá nhiều / quá ít: chỉnh `voiceThreshold` và ngưỡng mặc định 0,15 s (`voiceMin`).
2. Lỗi tìm thấy khi thử thì sửa trước (việc 0 của phiên sau).
3. Giai đoạn E: người dùng báo các tính năng đã ổn trên Windows (tin nhắn đầu phiên AI edit có duyệt). Khi có key Gemini thật và video mẫu thật thì kiểm lại AI đạo diễn đồ họa, AI học phong cách v3; nếu bộ học được lệch nhiều: chỉnh `SNAP_DISTANCE`, khoảng cách hạt giống / gộp trong `clusterColors`, hệ số 2,8 giây của `densityFrom`, ngưỡng `sfxStats`.
4. **Giai đoạn F (tùy chọn)**: dán `docs/prompts/2.4-giai-doan-F.md` vào phiên mới, xóa phần không chọn; đính kèm 2 video mẫu nếu muốn kiểm lại học phong cách trên video thật.
5. Người dùng còn thử bước 7 của C (nhập font .ttf) khi tiện.
6. Có thể làm thêm cho âm thanh: tiếng thu thật (giấy, cửa…) có giấy phép rõ; tự dời tiếng gắn khi đổi kiểu hiệu ứng vào; hạ nhạc phân biệt lời nói với tiếng ồn (VAD); chuẩn hóa độ to trên bản web.
7. Người dùng chọn thời điểm push tag `v2.4.0`.
8. Có thể làm thêm cho đồ họa:
   - tham số ảnh trong mẫu (Lưới ô trôi, Thẻ nghiêng 3D đang dùng ô màu);
   - sửa tay bộ phong cách (đổi từng màu, font của bộ "Học: …" hay bộ tự tạo) rồi lưu lại;
   - thêm Claude API làm nhà cung cấp thứ hai cho AI đạo diễn đồ họa (cùng giao diện `GraphicsDirectorProvider` trong `src/ai/director.ts`);
   - ảnh thu nhỏ theo bộ đang chọn;
   - chữ phụ đề tự đổi màu trên nền sáng;
   - tránh mặt theo suốt thời gian đồ họa hiện (hiện chỉ nhìn một khung), dời ngang / thu nhỏ khi không đủ chỗ dọc;
   - che phụ đề có sẵn trong video gốc (video mẫu thứ hai có chữ vàng cháy sẵn trong hình);
   - kiểm tra dấu tiếng Việt khi nhập font;
   - gộp file Bold / Italic cùng họ.
9. Nếu sau này chụp đồ họa lỗi trên một máy Windows khác: xem thông báo lỗi (cỡ khung nhận được, "cửa sổ ẩn không vẽ lại"), thử tắt tăng tốc phần cứng, ghi lại GPU.
10. Kèm file THIRD_PARTY_NOTICES (văn bản giấy phép của các gói npm đã bundle vào app) trong bản phát hành, ví dụ sinh khi build (`docs/third-party.md` mục 2 ghi đây là việc còn thiếu). Font đã có `licenses/fonts-OFL.txt`.
11. Có thể làm thêm cho Video phủ: dời keyframe khi cắt mép trái; dọn proxy cũ trong Cài đặt → Công cụ; tone mapping HDR khi tạo proxy (`zscale`, cần kiểm tra bản build essentials).
