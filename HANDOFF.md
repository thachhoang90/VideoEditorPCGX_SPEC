# HANDOFF — Video Editor PCGX - thsky

## 1. Mục tiêu và mốc hiện tại

Web app (Vite + React + TS, chạy hoàn toàn trong trình duyệt) và bản Windows (Electron). App chuyển video ngang dài thành video dọc ngắn rồi dựng tiếp như CapCut, theo `SPEC.md`.

Đang làm **2.4 theo kế hoạch `docs/ke-hoach-2.4-do-hoa.md`**. **Giai đoạn A đã xong** trên nhánh `claude/dazzling-brown-3ywxr6`: Video phủ, công cụ FFmpeg / yt-dlp, bản cài NSIS, spike chụp HTML.

- `package.json` vẫn **2.3.8**: người dùng tự chọn số phiên bản, phải hỏi trước khi đổi.
- Schema dự án **version 5**; công thức `.style.json` version 2.
- Phát hành trước: tag `v1.2.3`, `v2.3.6` có Release. **2.3.8 và 2.4 chưa có tag.**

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

## 3. Kết quả kiểm thử

Xem `docs/test-report.md` mục 2.4-A. Tóm tắt: unit 181/181, E2E 35/35, smoke Electron 2.4 19/19 (Linux); workflow Windows lượt 47278251787 đạt, thử cài → chạy → cập nhật → gỡ **14/14 mục đạt** (bộ cài 200 MB, lite 113 MB). Chạy lại:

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

Spike: `xvfb-run -a -s "-screen 0 1920x2100x24" npx electron scripts/spike-html-capture.cjs --no-sandbox`.

## 4. Chưa kiểm thử được

`KNOWN_ISSUES.md` mục 1–2 (AI thật), 4 (Windows thật), 11–12.

- Chưa ai bấm thử bản cài đặt trên Windows có màn hình. CI chỉ chạy thử cài / cập nhật / gỡ tự động trên máy ảo `windows-latest`. Ảnh chụp của CI (artifact `install-test`) chưa được xem vì môi trường làm việc không tải được artifact.
- Tải YouTube thật bằng yt-dlp thật.
- Video HEVC thật từ điện thoại (mới thử file HEVC tổng hợp).
- Spike chụp HTML trên Windows có GPU.

## 5. Trạng thái release

- Trên GitHub đã có tag và Release `v0.1.0`, `v1.2.3`, `v2.3.6`, `v2.3.8` (người dùng đẩy, workflow cũ `release.yml` build), mỗi Release chỉ có file `…-portable.exe`, **không có `latest.yml`**. Chưa có tag 2.4. Bản cài đặt 2.3.8 lấy từ artifact CI sẽ thấy Release v2.3.8 là mới nhất và báo trong Cài đặt → Cập nhật ứng dụng rằng bản đó chưa có file cập nhật; hết khi có Release 2.4 trở lên do `windows.yml` đăng.
- Khi người dùng chọn số phiên bản: sửa `version` trong `package.json` (2 dòng đầu của gói gốc trong `package-lock.json`), commit, rồi người dùng push tag `v<version>`. Workflow `windows.yml` build bộ cài + bản lite và đăng Release kèm `latest.yml`, từ đó các bản cài đặt tự cập nhật.
- Mỗi lần push nhánh, workflow chạy build và thử cài / cập nhật / gỡ, nhưng không đăng gì.
- Pages tự deploy khi nhánh mặc định được push.

## 6. Quyết định đã chốt và lý do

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

**Đã thử nhưng loại:**
- Đặt `lastExport` trước bước FFmpeg: test (và người dùng) đọc file khi tiếng chưa được chuẩn hóa. Nay `lastExport` chỉ được gán khi file đã xong.
- Spike: font `file://` (bị CORS chặn), custom property `inherits:false` (không tới `::before`), hoạt ảnh "ra" `fill:'both'` (đè hoạt ảnh vào).
- Dựng bộ cài NSIS trên Linux bằng Wine: Wine 64-bit trong container không chạy được trình tạo uninstaller 32-bit (`free(): invalid pointer`). Bộ cài chỉ build trên `windows-latest`.

## 7. Lệnh và hạn chế môi trường

- Lệnh: `npm run dev` · `npm run typecheck` · `npm run test:unit` · `npm run build` · `npm run test:e2e` (cần build + fixtures) · `npm run build:electron` · `npm run fetch:tools` · `npm run dist:win` (bộ cài + lite, trên Windows) · `npm run dist:win:setup` · `npm run dist:win:lite`.
- Playwright ghim `@playwright/test` 1.63.0. E2E dài nên ghi log ra file. Không build lại `dist/` khi E2E đang chạy; `build:electron` cũng ghi đè `dist/`.
- Cloud:
  - không push tag; không có key ElevenLabs / Gemini;
  - proxy chặn YouTube và `api.elevenlabs.io`;
  - github.com và release assets tải được; yêu cầu HEAD tới `releases/latest` bị chặn;
  - không có Windows.
- `package-lock.json`: gói `@mediapipe/tasks-vision` cũng mang version `1.2.3`, đừng thay chuỗi version hàng loạt.
- Xem kết quả workflow: `gh api "repos/thachhoang90/VideoEditorPCGX_SPEC/actions/runs?branch=claude/dazzling-brown-3ywxr6"`. File `install-smoke.json` và ảnh chụp nằm trong artifact `install-test`.

## 8. Bước tiếp theo (ưu tiên giảm dần)

1. Người dùng thử giai đoạn A trên Windows (xem cuối `docs/test-report.md`):
   - cài bản Setup từ artifact `windows-builds` của workflow;
   - mở video HEVC từ điện thoại;
   - đặt bản quay màn hình trong khung macOS trên video người nói rồi xuất;
   - xuất có −14 LUFS và lọc ồn;
   - AI học phong cách với link YouTube thật.
2. Người dùng chọn số phiên bản (2.4.0?) rồi push tag để có Release và kênh tự cập nhật.
3. **Giai đoạn B** (`docs/prompts/2.4-cac-giai-doan.md`): runtime đồ họa theo cách A của spike (offscreen + sự kiện `paint` + hàng đánh dấu; font qua `app://`; kiểm tra `fill` của hoạt ảnh ra), làn Đồ họa, thư viện font, chữ giàu định dạng.
4. Kèm file THIRD_PARTY_NOTICES (văn bản giấy phép của các gói npm đã bundle vào app) trong bản phát hành, ví dụ sinh khi build (`docs/third-party.md` mục 2 ghi đây là việc còn thiếu).
5. Có thể làm thêm cho Video phủ: dời keyframe khi cắt mép trái; dọn proxy cũ trong Cài đặt → Công cụ; tone mapping HDR khi tạo proxy (`zscale`, cần kiểm tra bản build essentials).
