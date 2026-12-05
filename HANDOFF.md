# HANDOFF — Video Editor PCGX - thsky

## 0. Tiến độ phiên đang làm

Phiên đang làm ghi vào đây ở mỗi điểm lưu (commit + push): mục đã xong (kèm commit), mục đang dở và dở chỗ nào, bước kế tiếp, giả định đã chọn, kết quả test gần nhất. Phiên mới đọc mục này trước tiên.

**Giai đoạn E — đã xong** (commit cuối ngay sau mục này) trên nhánh `claude/dazzling-brown-3ywxr6`, theo prompt `docs/prompts/2.4-giai-doan-E.md` cộng 6 việc điều chỉnh người dùng gửi kèm ("việc 0", làm trước). Thứ tự ưu tiên: việc 0 → E.2 → E.1 → E.3. Giai đoạn D: người dùng đã thử 6 điểm trên Windows, đạt. Hai video mẫu KHÔNG được đính kèm trong phiên này (chỉ có 4 ảnh), nên nghiệm thu trên video mẫu thật cần đính kèm lại.

- **Điểm lưu việc 0 (commit ngay sau mục này): 6 việc điều chỉnh.**
  - 0.1 Tỉ lệ khung: thứ tự Gốc, 4:3, 3:4, 16:9, 9:16, Tự do; "Gốc" là mặc định của dự án mới (`aspect.preset = 'source'`, `withSourceAspect` trong `core/project.ts`); Chuyển Short trên video ngang đang ở Gốc thì đổi sang 9:16 (`withShortAspect`). Schema **v9** (đọc được v1–v8; file ≤ v8 không có `aspect` mở ở 9:16).
  - 0.2 Timeline kiểu CapCut: làn Video + Âm thanh gốc (và làn khung hình khóa) ghim dưới cùng, các làn khác xếp phía trên (trên → dưới: Phụ đề, Đồ họa, Ảnh, Video phủ, Tiếng hiệu ứng, Âm thanh thêm), cuộn neo đáy. Nút ổ khóa ở đầu mỗi làn (`Track.locked`, `core/locks.ts`): làn khóa không chọn, kéo, sửa, xóa được. Thông báo (toast) dời lên góc trên phải để không che làn ghim.
  - 0.3 Nút "i" hướng dẫn: nền đỏ, chữ to.
  - 0.4 "AI học phong cách" chuyển vào tab AI short video và AI edit Video (`ui/LearnedStyle.tsx`, `state/learnedStyleActions.ts`), bỏ nhịp cắt. Phong cách đã học lưu trong dự án (`learnedStyle = { formula, auto }`); các mục đã tích (zoom, chuyển cảnh, rung, phụ đề, B-roll, nhạc) tự áp ngay sau "Tối ưu video có thoại bằng AI", "Chuyển Short bằng AI" và "Chuyển Short thủ công", cùng một bước Hoàn tác.
  - 0.5 Phụ đề trên khung xem trước: bấm để chọn, kéo để dời (hút về giữa), kéo góc để đổi cỡ (`ui/SubtitleBox.tsx`). Thêm `style.posX`; canvas, worker xuất, runtime HTML dùng chung một cách tính khối chữ (`subtitleLayout` trong `core/overlays.ts`).
  - 0.6 Tab Âm thanh có 2 nút "Chuẩn hóa âm lượng −14 LUFS" và "Lọc ồn giọng nói" (bản desktop): FFmpeg tạo bản sao video (hình chép nguyên) với âm thanh đã xử lý trong thư mục dữ liệu của app, trình xem và file xuất đọc bản sao (`source.audioFx`, `state/audioFxActions.ts`, `electron/tools.ts` `audioFxCopy`). Xuất xong hiện hộp thoại "Mở thư mục chứa file" / "Về màn hình dựng" (tắt được trong Cài đặt).
  - Sửa lỗi phát hiện khi đo: âm thanh đều (LRA đo được = 0) làm FFmpeg loudnorm chuyển sang chế độ động vì đọc `measured_LRA=0` là "chưa đo"; nay kẹp ≥ 0,1 (`loudnormApplyFilter`).
- **Điểm lưu việc 0:** commit `1380cdd`.
- **Điểm lưu E.2 (commit ngay sau mục này): kế hoạch đồ họa `.graphics.json`.**
  - Lõi thuần `src/graphics/plan.ts`: `parseGraphicsPlan` (file hoặc câu trả lời AI; báo rõ file phong cách / dự án / bản mới hơn), `validatePlan` (mẫu + kiểu tồn tại, tham số theo schema, chữ ≤ 48 / chữ định dạng ≤ 90 / danh sách ≤ 6 dòng, thời gian theo chỉ số từ hoặc giây, kẹp 0,8–8 s, mật độ Ít / Vừa / Dày, khoảng cách, giới hạn lớp, bố cục không chồng nhau, tránh mặt theo mặt trong phân tích video), `applyPlan` (thay đồ họa AI cũ + tiếng của chúng, gắn tiếng theo lựa chọn, từ nhấn vào `emph` của phụ đề; một lần đổi tài liệu), `planFromDoc` (xuất), `facesOnTimeline`.
  - `GraphicClip.auto = 'ai'` (schema v9, không bắt buộc): đồ họa do AI đặt.
  - Thao tác `src/state/planActions.ts` (xuất / nhập, hỏi Thay toàn bộ / Thêm vào), nút ở tab Đồ họa (`ui/PlanFileButtons.tsx`). Chi tiết thông báo xuống dòng theo từng mục.
  - Tài liệu định dạng: `docs/timeline-schema.md` mục "File kế hoạch đồ họa".
- **Điểm lưu E.2:** commit `d6b5c1b`.
- **Điểm lưu E.1 (commit ngay sau mục này): AI đạo diễn đồ họa.**
  - Lõi thuần `src/graphics/director.ts`: danh mục 34 mẫu gửi cho AI (`templateCatalog`: tham số chữ, kiểu, cờ bố cục / phóng to), lời nói "số thứ tự chữ@giây" (≤ 3000 từ), lời dặn hệ thống tiếng Việt (không bịa số liệu, chữ ngắn, hook đầu video), `directorSchema` (mẫu là danh sách đóng 33 mẫu, phóng to đi riêng qua `zooms`, tham số dạng key / value), `directorAnswerToPlan` (câu trả lời → kế hoạch đồ họa, rồi qua đúng bộ kiểm tra / kẹp của E.2), `wordsFromCues` (không có bản chép lời thì lấy từ phụ đề), `mockDirectorAnswer` (provider giả lập, cố ý có lỗi để thấy bộ kiểm tra bắt).
  - Lớp provider `src/ai/director.ts` (quyết định 3): `geminiDirector` (generateJson, nhiệt độ 0,6, có thử lại / model dự phòng) và `mockDirector` (`?mockAI=1`).
  - Thao tác `src/state/directorActions.ts` `runGraphicsDirector`: chưa có lời nói thì hỏi tạo phụ đề trước; xin đồng ý gửi Google; kế hoạch qua `validatePlan` với mật độ Ít / Vừa / Dày và tránh mặt; `applyGraphicsPlan` thay đồ họa AI cũ (đồ họa tự thêm giữ nguyên), đổi bộ phong cách nếu chọn, tất cả một bước Hoàn tác; báo cáo số đồ họa / phóng to / tiếng / từ nhấn và các mục bị bỏ. "Bỏ bản nháp AI" (`clearDirectorDraft`).
  - Giao diện `ui/GraphicsDirector.tsx` ở tab AI edit Video (sau mục AI học phong cách): mật độ, bộ phong cách (giữ nguyên / đổi), Tạo bản nháp, Bỏ bản nháp AI, báo cáo, nút xuất / nhập kế hoạch.
  - Bộ kiểm tra thêm luật mỗi cửa sổ 60 giây ≤ số đồ họa/phút của mật độ (xét mọi cửa sổ, không chỉ cửa sổ bắt đầu ở đồ họa).
  - Không có key Gemini trong môi trường này: chỉ thử bằng provider giả lập và unit test kiểm tra đúng yêu cầu gửi Gemini (lời dặn, danh mục, lời nói, schema) qua fetch giả.
- **Điểm lưu E.1:** commit `2ef8545`.
- **Điểm lưu E.3 (commit ngay sau mục này): AI học phong cách v3 → bộ phong cách.**
  - Lõi thuần `src/graphics/styleKit.ts`:
    - `clusterColors`: gom cụm màu (OKLab, histogram 5 bit, k-means 10 cụm, tất định).
    - `rolesFromClusters`: chọn vai trò màu; màu AI gọi tên được thay bằng mã của cụm đo được gần nhất (≤ 0,1).
    - `nearestFont`: chọn trong 25 font, có bảng đặc điểm `FONT_TRAITS`.
    - `subtitlePresetFrom`, `densityFrom` (tỉ lệ khung có đồ họa × 60 / 2,8 s), `sfxStats` (tiếng pop / click ngắn trong mức âm), `tallyFrames` (đếm mẫu, bố cục).
    - `buildLearnedKit`, `kitFromFormula` (thành `StyleKit`, mã `hoc`, có cache), `kitOf(doc)`, `kitsFor(doc)`, `nearestBuiltInKit`.
    - Phần hỏi AI: `kitSchema`, `kitPromptLines`, `parseKitReading`. Provider giả lập `mockKitReading` gán nhãn khung bằng luật màu.
  - Đọc `.style.json` v1 / v2 / v3: `src/core/styleFormula.ts` (`parseStyleFormula`, `cleanLearnedKit`). Bộ phong cách hỏng thì bỏ và kèm ghi chú; file bản mới hơn bị từ chối. `parseLearnedStyle` của dự án dùng chung bộ đọc này.
  - Quá trình học (`styleActions.analyzeReference`):
    - 16 khung (trước là 10); worker trả thêm bản RGBA 64 px (`swatches`).
    - Cùng một lần gọi Gemini đọc thêm phần "kit": nhãn từng khung (có đồ họa, mẫu, bố cục), màu theo vai trò, font, preset phụ đề, bo góc.
    - Màu được gom cụm trên các khung có đồ họa; tiếng hiệu ứng đo từ mức âm.
    - File lưu là `version: 3`. Các trường đổi tên để file không có khóa `"frames"`, vì test chống lưu ảnh kiểm tra đúng khóa này.
  - Áp dụng:
    - `ui/LearnedKitBox.tsx` hiện trong cửa sổ học phong cách và trong mục AI học phong cách ở hai tab: màu theo vai trò, dải cụm màu, font, preset, mẫu hay dùng, mật độ, tiếng, bộ có sẵn gần nhất.
    - Nút **Áp dụng bộ phong cách**: chỉ đổi giao diện, `applyStyleKit('hoc')`.
    - Nút **Áp dụng + AI đạo diễn đồ họa**: `runGraphicsDirector({ kitId: 'hoc', density: mật độ học được })`, một bước Hoàn tác.
    - Bộ "Học: <tên>" xuất hiện đầu danh sách bộ ở tab Đồ họa và ở đạo diễn đồ họa. Thư viện gợi ý mẫu của bộ. Bộ tiếng lấy theo bộ có sẵn gần nhất khi có tiếng hiệu ứng.
    - Chuyển cảnh lấy đúng kiểu của video mẫu; video mẫu cắt thẳng thì không thêm (`dur: 0`).
    - Video mẫu có tiếng hiệu ứng: áp bộ còn bật "Tự gắn tiếng hiệu ứng" (`StyleKit.autoSfx`, cùng bước Hoàn tác).
  - Fixture mới `tests/fixtures/kit_ref.mp4` (`scripts/gen-fixtures.sh`): video tổng hợp màu kem / cam / bạc hà, có tiếng pop. Kết quả: bộ gần "Kem – Cam Serif" 97 %, 10/16 khung có đồ họa → Dày, có tiếng hiệu ứng.
  - Tài liệu: `docs/style-formula.md` (version 3, bảng `kit`, cách học).
- **Điểm lưu E.3:** commit `be00be1`.
- **Cuối giai đoạn E (commit ngay sau mục này):** hướng dẫn (nút i), CHANGELOG, KNOWN_ISSUES mục 17, README, `docs/test-report.md` mục 2.4-E, `docs/third-party.md`, prompt giai đoạn F (`docs/prompts/2.4-giai-doan-F.md`), HANDOFF mục 1, 4d, 6, 10. Sửa thêm: nút dài ở AI đạo diễn đồ họa và ở bộ phong cách học được tự xuống dòng và cao theo chữ (ảnh chụp thấy chữ "(giả lập)" bị cắt ở nút cao cố định 30 px).
- **Kế tiếp:** người dùng thử giai đoạn E trên Windows (danh sách trong câu trả lời cuối của phiên E); giai đoạn F tùy chọn. Không còn việc dở của giai đoạn E.
- **Giả định đã chọn:** phong cách đã học cũng áp sau "Chuyển Short thủ công"; toast ở góc trên phải; phong cách đã học lưu trong file dự án; hộp thoại xuất xong tắt được trong Cài đặt; kéo/đổi cỡ phụ đề áp cho mọi dòng phụ đề (kiểu phụ đề là một kiểu cho cả làn); đạo diễn đồ họa chưa có lời nói thì đề nghị tạo phụ đề trước; đổi bộ phong cách nằm cùng bước Hoàn tác với bản nháp; chạy lại chỉ thay đồ họa AI; nhập kế hoạch hỏi Thay toàn bộ / Thêm vào; áp kế hoạch xong không chọn sẵn đồ họa nào; bộ học được có mã `hoc`, tên "Học: <tên>"; áp bộ học được bật Tự gắn tiếng hiệu ứng khi video mẫu có tiếng hiệu ứng; học 16 khung; mật độ ước lượng 2,8 giây mỗi đồ họa; video mẫu cắt thẳng thì không thêm chuyển cảnh; provider giả lập gán nhãn khung bằng luật màu.
- **Test cuối giai đoạn E:** typecheck sạch (web + Electron); build web đạt; unit 356/356 (34 file); E2E 60/60 hai lần (6,4 phút trước khi sửa nút xuống dòng, 6,1 phút lượt cuối); build Electron Linux đạt; smoke dưới xvfb (sau E2E): `electron-smoke` ok, `smoke-24` 19/19, `smoke-audio` 16/16, `smoke-gfx` 12/12, `smoke-gfxc` 38/38.
- **Test trước commit E.3:** typecheck sạch (web + Electron); unit 356/356 (34 file, mới `styleKit.test.ts` 19 test: gom cụm màu, vai trò màu, font, preset, mật độ, tiếng hiệu ứng, bộ phong cách, `.style.json` v1 / v2 / v3); E2E 60/60 (6,4 phút, mới `g16-v24e` học phong cách v3 từ `kit_ref.mp4`; `g9-v238` nay chờ file version 3), sau đó build lại và chạy lại g13, g14, g16 (11/11) cho thay đổi bật tự gắn tiếng. Không đụng phần xuất video nên không chạy lại smoke.
- **Test trước commit E.1:** typecheck sạch (web + Electron); unit 337/337 (33 file, mới `director.test.ts` 7 test, `plan.test.ts` thêm luật cửa sổ 60 giây); E2E 59/59 (6,0 phút, mới `g16-v24e` đạo diễn giả lập: video 3 phút + bộ Kem – Cam Serif → 29 đồ họa + 18 lần phóng to + tiếng trong vài giây, một lần Hoàn tác, chạy lại thay bản cũ). Không đụng phần xuất video nên không chạy lại smoke.
- **Test trước commit E.2:** typecheck sạch; unit 330/330 (32 file, mới `plan.test.ts` 18 test); E2E 58/58 (5,9 phút, mới `g16-v24e` xuất → nhập → Hoàn tác, file lỗi, file sai loại). Không đụng phần xuất video nên không chạy lại smoke.
- **Test trước commit việc 0:** typecheck sạch (web + Electron); unit 312/312 (31 file); E2E 57/57 (6,0 phút); build Electron Linux đạt; smoke dưới xvfb: `smoke-audio` 16/16 (mới: bản sao −14,0 LUFS, file xuất chênh đúng −3,95 dB so với bản thường, lọc ồn + Hoàn tác đổi file, hộp thoại xuất xong), `electron-smoke` đạt, `smoke-24` 19/19, `smoke-gfx` 12/12, `smoke-gfxc` 38/38.

## 1. Mục tiêu và mốc hiện tại

Web app (Vite + React + TS, chạy hoàn toàn trong trình duyệt) và bản Windows (Electron). App chuyển video ngang dài thành video dọc ngắn rồi dựng tiếp như CapCut, theo `SPEC.md`.

Đang làm **2.4 theo kế hoạch `docs/ke-hoach-2.4-do-hoa.md`** trên nhánh `claude/dazzling-brown-3ywxr6`.

- **Giai đoạn A đã xong** và người dùng đã thử đạt 7/7 bước trên Windows: Video phủ, công cụ FFmpeg / yt-dlp, bản cài NSIS, spike chụp HTML.
- **Giai đoạn B đã xong**: làn Đồ họa HTML (xem trước + xuất desktop), thư viện 25 font tiếng Việt, mẫu "Chữ", phụ đề kiểu mới. Người dùng thử trên Windows: đạt phần đồ họa, xuất và phụ đề. Chưa tìm thấy nút nhập font (nằm cuối danh sách font), nên phần nhập font chưa được thử. Cảnh báo bản web chưa thử. Chi tiết ở `docs/test-report.md` mục 2.4-B.
- **Giai đoạn C đã xong**: thư viện 34 mẫu / 55 mục có ảnh thu nhỏ và tìm kiếm, 4 bố cục vẽ trên khung video, 2 bộ phong cách, xuất nhanh hơn. Ngoài ra sửa các việc còn lại của B: nút nhập font ở đầu danh sách, mục "Font của tôi", giao diện ở 125–150 %. Người dùng thử trên Windows: bước 1–6 đạt, bước 7 (nhập font) chưa thử. Chi tiết ở `docs/test-report.md` mục 2.4-C.
- **Bổ sung sau thử nghiệm C đã xong**, người dùng thử trên Windows báo **cơ bản đạt**, không có lỗi cần sửa ngay: làm theo 2 video và ảnh chụp người dùng gửi. Gồm: tránh mặt khi thêm đồ họa, sửa khoảng trống của số đếm, phụ đề tự thu chữ + chia dòng đều, bóng chữ trên video, cửa sổ vừa màn hình, xuất mặc định tối đa 30 khung/giây, phụ đề **Chữ đuổi**, thêm 5 bộ phong cách (tổng 7). Chi tiết ở mục 4b và `docs/test-report.md` mục "2.4-C bổ sung".
- **Giai đoạn D (Âm thanh) đã xong**, người dùng đã thử 6 điểm trên Windows, đạt (báo trong tin nhắn đầu của phiên E): hạ nhạc khi có giọng, 10 loại tiếng hiệu ứng tạo bằng thuật toán (thư viện, làn riêng, tự gắn theo đồ họa, bộ tiếng theo bộ phong cách), tiếng của người dùng, hòa âm 16 ms ở điểm cắt, giới hạn đỉnh −1 dBTP khi chuẩn hóa. Schema v8. Chi tiết ở mục 4c và `docs/test-report.md` mục 2.4-D.
- **Giai đoạn E đã xong**, chưa được người dùng thử trên Windows: 6 điều chỉnh sau thử nghiệm D (việc 0), kế hoạch đồ họa `.graphics.json`, AI đạo diễn đồ họa, AI học phong cách v3 → bộ phong cách. Chưa thử với key Gemini thật và chưa nghiệm thu trên 2 video mẫu thật (phiên E không nhận được file video). Chi tiết ở mục 4d và `docs/test-report.md` mục 2.4-E.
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

## 5. Kết quả kiểm thử

Xem `docs/test-report.md` mục 2.4-E, 2.4-D, 2.4-C bổ sung, 2.4-C, 2.4-B và 2.4-A. Tóm tắt giai đoạn E: typecheck đạt, unit 356/356, E2E 60/60 (provider giả lập: bản nháp 29 đồ họa cho video 3 phút; học phong cách từ video tổng hợp gần Kem – Cam Serif 97 %), 5 smoke Electron đạt (gốc, 2.4 A 19/19, âm thanh 16/16, đồ họa B 12/12, giai đoạn C 38/38); chưa thử Gemini thật và 2 video mẫu thật. Tóm tắt giai đoạn D: typecheck đạt, unit 298/298, E2E 51/51, smoke âm thanh 10/10 (hạ nhạc −11,98 dB trên file xuất, −14,0 LUFS sau chuẩn hóa, đỉnh ≤ −1 dBTP, thêm nhạc + tiếng hiệu ứng chậm hơn 6–14 %), smoke gốc, 2.4 A 19/19, đồ họa B 12/12, giai đoạn C 38/38. Tóm tắt phần bổ sung sau thử nghiệm C: typecheck đạt, unit 243/243, E2E 47/47, smoke Electron giai đoạn C 38/38 (thêm cảnh "Trắng – Xanh y tế" với phụ đề Chữ đuổi, so 1:1 4 khung; nhận diện mặt chạy trong app đóng gói với WebGL phần mềm, máy không WebGL thì báo rõ), smoke đồ họa giai đoạn B 12/12, smoke gốc và 2.4 A (19/19) đạt; workflow Windows lượt 47369726992 (commit `105da4d`) đạt. Tóm tắt giai đoạn C: typecheck đạt, unit 231/231, E2E 43/43, smoke Electron giai đoạn C 26/26 (dựng lại 2 đoạn 15 giây theo 2 bộ, so 1:1 9 khung: 8 mẫu + 4 bố cục), smoke đồ họa giai đoạn B 12/12, smoke gốc và 2.4 đạt; workflow Windows lượt 47335294826 đạt (thử cài 14/14). Tóm tắt giai đoạn B: typecheck đạt, unit 208/208, E2E 39/39, smoke Electron đồ họa 12/12 (Linux, xvfb). Giai đoạn A: smoke Electron 2.4 19/19; workflow Windows thử cài → chạy → cập nhật → gỡ 14/14 mục đạt; người dùng thử tay 7/7 bước đạt. Chạy lại:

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

`KNOWN_ISSUES.md` mục 1–2 (AI thật), 4 (Windows thật), 11–16.

- Giai đoạn E chưa thử trên Windows. Chưa thử AI đạo diễn đồ họa và AI học phong cách v3 với **Gemini thật** (không có key trong môi trường build; unit test chỉ kiểm tra đúng yêu cầu gửi đi qua fetch giả). Chưa nghiệm thu trên **2 video mẫu thật** (phiên E không nhận được file video): kết quả "gần bộ Kem – Cam Serif 97 %" đo trên video tổng hợp `kit_ref.mp4`. Chưa thử bản sao Chuẩn hóa / Lọc ồn ở tab Âm thanh với video thật dài trên Windows.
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

1. **Người dùng thử giai đoạn E trên Windows** (danh sách trong câu trả lời cuối của phiên E và dòng "Kết quả tôi đã thử" của `docs/prompts/2.4-giai-doan-F.md`): việc 0, xuất / nhập kế hoạch đồ họa, AI đạo diễn đồ họa với key Gemini thật, AI học phong cách v3 trên video mẫu thật.
2. Lỗi tìm thấy khi thử thì sửa trước (việc 0 của phiên sau). Nếu bộ học được từ video mẫu thật lệch nhiều: chỉnh ngưỡng gom cụm màu (`SNAP_DISTANCE`, khoảng cách hạt giống / gộp trong `clusterColors`), hệ số 2,8 giây của `densityFrom`, ngưỡng `sfxStats`.
3. **AI edit Video: duyệt kịch bản trước khi cắt** (người dùng đề nghị sau giai đoạn E; từ đệm sót phải sửa tay sau khi cắt): dán `docs/prompts/2.4-ai-edit-duyet-kich-ban.md` vào phiên mới, đính kèm `tomtat1.txt` và file `.srt` mẫu. Hiện trạng: cắt theo danh sách đoạn cắt `CleanupCut` (giờ video gốc, `src/core/speechCleanup.ts`), phụ đề và `.srt` xuất ra theo giờ video đã dựng (`buildCleanup`, `exportSrtFile`); SRT không phải nguồn cắt.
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
