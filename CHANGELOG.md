# CHANGELOG

## G1 — Khung app và luồng cơ bản

- Dựng app Vite + React + TypeScript, giao diện tối kiểu CapCut, toàn bộ chữ tiếng Việt, font Be Vietnam Pro đóng gói cục bộ.
- Nạp video bằng nút hoặc kéo thả; đọc metadata bằng Mediabunny (độ phân giải, thời lượng, fps, codec, dung lượng), hash SHA-256 1 MB đầu; báo lỗi tiếng Việt kèm gợi ý chuyển đổi khi máy không giải mã được codec (HEVC, VP9, AV1).
- Xem trước phát liền mạch qua các đoạn bằng 2 thẻ video luân phiên, vẽ khung crop lên canvas; chế độ "Xem khung gốc" với hộp cắt kéo được (kéo = keyframe thủ công, kéo góc = zoom, kéo mép ở tỉ lệ Tự do = đổi tỉ lệ).
- Tỉ lệ 9:16 (mặc định), 3:4, Tự do (nhập W:H); danh sách tỉ lệ trong `src/config/aspects.ts`.
- Timeline: thước thời gian, kim phát kéo được, zoom Ctrl+lăn, cuộn ngang, kéo mép để cắt, tách (S), xóa dồn khoảng trống (Delete), kéo thả đổi thứ tự, nhân bản (Ctrl+D), hút dính vào mép đoạn và kim phát, Space phát/dừng, ←/→ nhảy từng khung, Ctrl+Z/Ctrl+Y.
- Hoàn tác/Làm lại bằng lịch sử lệnh (thao tác kéo gom thành một lệnh).
- Cột phải: điểm vào/ra, âm lượng 0–200 %, chế độ khung (Theo chủ thể / Giữa khung / Thủ công / Vừa khung + nền mờ), zoom, keyframe thủ công, lý do chọn đoạn.
- Xuất MP4 H.264 + AAC trong Web Worker, ghi thẳng ra ổ đĩa (File System Access), tiến độ + Hủy (xóa file dở), 720p/1080p/theo độ phân giải gốc vùng cắt, 3 mức bitrate, tên file mặc định `<dự án>_<tỉ lệ>_<thời lượng>s.mp4`, đọc lại file để kiểm tra thời lượng và kích thước. Tự dùng AAC WASM khi trình duyệt thiếu encoder AAC.
- Lưu/mở `.timeline.json` (không chứa API key), tự lưu IndexedDB mỗi 30 giây và khi đóng, hỏi khôi phục phiên khi mở lại; bản web yêu cầu chọn lại video và kiểm tra khớp tên + dung lượng + hash.
- Tài liệu schema `docs/timeline-schema.md`.
- Kiểm thử: 23 unit test (Vitest) cho timeline, crop, xuất, đọc/ghi dự án, lịch sử lệnh; 3 E2E (Playwright) cho codec không hỗ trợ, tách/xóa/undo/redo/xuất 1080×1920, lưu/mở dự án. Script `npm run gen:fixtures` tạo video mẫu bằng ffmpeg.

## G2 — Phân tích, tự động reframe, Chuyển Short thủ công

- Worker phân tích chạy nền, có tiến độ và nút Hủy: thumbnail timeline, waveform, năng lượng âm thanh 50 Hz, khoảng lặng (ngưỡng thích ứng), ước tính có tiếng nói, phát hiện chuyển cảnh (histogram RGB 512 bin + độ lệch HSV từng điểm ảnh, ngưỡng thích ứng), theo dõi chủ thể 3 mẫu/giây.
- Ưu tiên chủ thể: khuôn mặt (MediaPipe BlazeFace full-range) → người (EfficientDet-Lite0, 0,5 lần/giây khi không có mặt) → vùng chuyển động nhiều nhất → giữa khung. Model và wasm nằm trong `public/models`, `public/mediapipe`, chạy offline.
- Làm mượt theo từng cảnh: lọc trung vị, vùng chết 5% bề ngang (hai chiều, không trễ), trung bình động 1 giây, giới hạn tốc độ lia; nhảy thẳng tại điểm chuyển cảnh; rút gọn keyframe (RDP). Nhiều người: chọn mặt lớn và ổn định; hai người xa nhau ≥ 2 giây được đánh dấu (vạch sọc trên lane Khung) và gợi ý "Vừa khung + nền mờ".
- Kết quả phân tích lưu vào dự án và cache IndexedDB theo file; mở lại không phân tích lại.
- Timeline hiển thị thumbnail, waveform, keyframe tự động/thủ công.
- Nút "Chuyển Short thủ công": tham số độ dài đoạn, kiểu chọn (Rải đều / Ngẫu nhiên / Ưu tiên đoạn sôi động), giữ thứ tự gốc, bỏ qua đầu/cuối, seed hiển thị, nút "Trộn lại"; đoạn không vắt qua điểm chuyển cảnh, điểm cắt bám khoảng lặng, tổng đúng thời lượng mục tiêu.
- Sửa lỗi MediaPipe: loader ES-module chỉ tạo được một task mỗi URL → mỗi detector dùng loader riêng.
- Kiểm thử: 47 unit test (thêm làm mượt, chọn đoạn thủ công + seed, snap, âm thanh, chuyển cảnh, chuyển động); E2E nghiệm thu: nạp video mẫu, reframe bám khối màu (sai số trung bình 2,5% bề ngang, khối nằm trọn trong khung 99,4% thời gian), tách/xóa/undo/redo, Chuyển Short thủ công 20 giây, xuất 1080×1920, ffprobe xác nhận.

## G3 — Cài đặt API, Chuyển Short bằng AI

- Cài đặt: API key ElevenLabs và Gemini (bản web lưu localStorage; bản Electron mã hóa safeStorage), nút "Kiểm tra kết nối" cho từng key, tên model Gemini (mặc định `gemini-3.8-flash`, ô gợi ý nạp danh sách model khi kiểm tra kết nối), ngôn ngữ chép lời (Tiếng Việt / English / tự nhận), ngưỡng "không lời" (20 từ/phút), ngưỡng video cho Phân tích sâu (20 phút).
- Chuyển Short bằng AI: tách âm thanh AAC mono 64 kbps trong worker → ElevenLabs Scribe v2 (mốc thời gian từng từ, diarize) hoặc Gemini chép lời khi không có key ElevenLabs (cảnh báo độ chính xác thấp hơn); transcript lưu vào dự án, có rồi thì không gọi lại.
- Nhánh có lời gửi Gemini transcript theo câu + danh sách cảnh; nhánh không lời gửi ảnh từng cảnh kèm mốc thời gian, chỉ số chuyển động, năng lượng âm thanh; tùy chọn Phân tích sâu gửi bản 360p qua Files API. Structured output (`responseJsonSchema`, dự phòng `responseFormat`) theo schema cố định của SPEC.
- Hậu xử lý cục bộ: kiểm tra mốc, bỏ/kẹp mốc ngoài video, gộp chồng lấn, snap vào ranh giới từ hoặc khoảng lặng (đệm 0,15 giây), gộp đoạn cách < 0,3 giây, bỏ đoạn < 1 giây, đưa tổng thời lượng về ±10% mục tiêu bằng cách cắt/nới mép đoạn ít điểm nhất; JSON lỗi thì thử lại 1 lần rồi báo tiếng Việt và gợi ý Chuyển Short thủ công.
- Danh sách phương án (tiêu đề, hook, điểm, thời lượng), tự nạp phương án điểm cao nhất, bấm để nạp phương án khác (hoàn tác được).
- Nút AI mờ khi chưa có key Gemini, rê chuột hiện hướng dẫn vào Cài đặt. Hộp xác nhận lần đầu gửi dữ liệu nêu rõ dữ liệu, nơi nhận, dung lượng ước tính. Log lỗi API che key.
- Provider giả (`?mockAI=1`, `?mockAI=bad`) để kiểm thử không cần key.
- Kiểm thử: 61 unit test (thêm hậu xử lý AI, JSON lỗi, mốc ngoài phạm vi, transcript, che key); 4 E2E AI.

## G4 — Đóng gói Electron portable và GitHub Actions

- Electron 45: phục vụ bản web qua scheme riêng `app://bundle/` (secure context; Worker, WASM, WebCodecs chạy như web), scheme `media://` phục vụ video theo đường dẫn tuyệt đối có hỗ trợ HTTP Range (mở lại dự án tự nạp video), preload tối thiểu qua `contextBridge` (contextIsolation, sandbox).
- IPC: hộp thoại lưu/mở của hệ điều hành, ghi file xuất theo vị trí (hủy thì xóa file dở), đọc/ghi `.timeline.json`, mã hóa key bằng `safeStorage` (API async), gọi ElevenLabs/Gemini qua main process (`net.fetch`, chỉ cho phép 2 host), tự lưu phiên trước khi đóng cửa sổ.
- electron-builder: target `portable` x64 (`VideoEditorPCGX-<version>-portable.exe`), không đóng gói node_modules (mọi thứ đã bundle bởi Vite). Build được cả trên Linux không cần Wine.
- GitHub Actions: `pages.yml` (push `main` → typecheck, unit test, build với `BASE_PATH=/<tên repo>/`, deploy Pages), `release.yml` (push tag `v*` → build `.exe` trên `windows-latest`, gắn vào GitHub Releases).
- Kiểm thử: `npm run test:electron` mở bản Electron đóng gói (Linux), nạp video, kiểm tra `media://` (206 + Content-Range), safeStorage, mở lại video theo đường dẫn, phân tích, xuất 1080×1920 qua IPC (ffprobe xác nhận).

## G5 — Tài liệu, hoàn thiện kiểm thử

- README tiếng Việt: cách dùng bản web và bản portable, phím tắt, cách lấy API key ElevenLabs và Gemini, dữ liệu gửi đi, thời gian phân tích đo được (video 60 phút 1080p), lệnh phát triển, phát hành, việc cần tự làm.
- Báo cáo kiểm thử `docs/test-report.md`, ảnh chụp màn hình `docs/screenshots/` (7 trạng thái).
- Thêm E2E: tự lưu + khôi phục phiên, hủy xuất (xóa cả file rỗng do hộp thoại lưu tạo ra); phím Esc đóng hộp thoại; danh sách phương án AI tự cuộn vào tầm nhìn.
- KNOWN_ISSUES.md cập nhật đầy đủ các hạn chế còn lại.
- Kết quả cuối: typecheck đạt, 61/61 unit test, 12/12 E2E, smoke test Electron đạt.

## 1.2.3 — Chọn nhiều, tốc độ, thư viện âm thanh/ảnh, phụ đề, xử lý Gemini quá tải

**Sửa lỗi**
- Gemini báo `HTTP 503: This model is currently experiencing high demand` (quá tải tạm thời phía Google): app tự thử lại tối đa 4 lần, chờ 2–30 giây theo gợi ý `RetryInfo`/`Retry-After` của Google, sau đó chuyển sang model dự phòng (Cài đặt → "Model dự phòng khi quá tải", mặc định `gemini-3.5-flash-lite`). Áp dụng cho cả 429 (giới hạn lượt gọi), 5xx và lỗi mạng; tiến trình chờ hiện trên thanh tác vụ, bấm Hủy được. ElevenLabs cũng tự thử lại khi bận (429/5xx).
- Hoàn tác/Làm lại khi một thao tác kéo thanh trượt còn dở sẽ chốt thao tác đó trước thay vì bỏ qua phím tắt.

**Tính năng mới**
- Chọn nhiều đoạn trên mọi làn: click, Ctrl/Cmd+click (thêm/bớt), Shift+click (chọn dải), kéo trên vùng trống của làn (khung chọn), Ctrl+A. Thao tác đồng loạt: xóa, nhân bản, kéo đổi thứ tự cả nhóm, tách tại kim phát.
- Tốc độ đoạn 0,25–4× (thanh trượt + nút nhanh 0,5×/1×/1,5×/2×/3×), giữ cao độ giọng: xem trước dùng `playbackRate` + `preservesPitch`, xuất dùng thuật toán WSOLA. Cột phải chỉnh đồng loạt tốc độ, âm lượng, chế độ khung, zoom, vị trí khung cắt (thanh trượt Ngang/Dọc hoặc kéo hộp cắt ở "Xem khung gốc" — vị trí mới áp cho cả nhóm đang chọn).
- Chọn 1 hoặc nhiều đoạn trên dải âm thanh gốc để chỉnh âm lượng, tắt tiếng, tốc độ (tốc độ âm thanh gốc đi cùng hình để không lệch tiếng).
- Cột trái có 3 tab **Video / Âm thanh / Ảnh**. Âm thanh: MP3, WAV, M4A/AAC, OGG/Opus, FLAC; thả vào làn Âm thanh gốc để thay âm thanh nền (tự tắt tiếng gốc), thả vào làn Âm thanh thêm để trộn chung; đoạn âm thanh thêm có âm lượng, tốc độ riêng, fade in/out, cắt mép, waveform. Ảnh: PNG, JPG, WebP, GIF, SVG; chèn lên khung, kéo/đổi cỡ ngay trên xem trước, độ đậm, nút nhanh (hiện suốt video, vừa khung, góc trên phải). File được cache trong trình duyệt; bản Electron lưu đường dẫn tuyệt đối; ảnh ≤ 400 KB nhúng vào dự án; file thiếu có nút "Chọn lại".
- Làn **Phụ đề** + nút **Tạo phụ đề tự động AI** ở thanh trên: dùng lại bản chép lời đã có (không tốn credit) hoặc chỉ gửi âm thanh của phần đã dựng tới ElevenLabs Scribe v2, tự tách thành dòng ≤ 2 hàng (mặc định 32 ký tự/hàng), ngắt theo câu và khoảng nghỉ. Nhập/xuất `.srt`, sửa chữ (bấm đúp), kéo dòng và mép để chỉnh thời gian, thêm dòng tại kim phát, kiểu chữ (cỡ, vị trí, màu, viền, nền mờ). Phụ đề hiện trên khung xem trước và gắn vào hình khi xuất (font Be Vietnam Pro Bold, có tùy chọn tắt).
- Xuất video trộn âm thanh gốc + âm thanh thêm (chuyển tần số mẫu, fade, chống tràn), vẽ ảnh và phụ đề lên từng khung; âm thanh được xếp xen kẽ với hình để tiết kiệm bộ nhớ.
- Schema dự án lên version 2 (`speed`, track `music`/`image`/`subtitle`, `assets`, `exportSettings.burnSubtitles`); dự án version 1 mở được và tự nâng cấp.

**Kiểm thử**: 80 unit test (thêm thử lại/model dự phòng Gemini, tốc độ, thao tác nhiều đoạn, track mới, schema v2, WSOLA, chuyển tần số mẫu), 15 E2E (thêm chọn nhiều + chỉnh đồng loạt, xuất có tốc độ 2× + thay âm thanh nền + logo + phụ đề gắn vào hình kiểm tra bằng ffprobe/ffmpeg, phụ đề SRT khứ hồi + tạo tự động bằng provider giả), smoke test Electron (thêm âm thanh tải lên).

## 2.2.5 — Phụ đề đi theo đoạn, ảnh nhiều lớp, phân tích theo yêu cầu, dự án mới

**Thay đổi theo yêu cầu**
- **Phụ đề tự đi theo khi sửa đoạn video**: tách, xóa, cắt mép, kéo đổi thứ tự, nhân bản, đổi tốc độ hay "Chuyển Short" lại đều giữ từng dòng phụ đề dính với lời nói của nó (quy đổi qua thời gian của video gốc). Phần lời bị cắt bỏ thì dòng phụ đề ngắn lại hoặc biến mất; đoạn nhân bản có bản sao phụ đề. Vẫn hoàn tác được. File `.srt` xuất ra vẫn theo thời gian timeline.
- **Làn Ảnh nhiều lớp**: ảnh trùng thời gian không còn chồng lên nhau trên một hàng. Ảnh thêm vào trùng thời gian tự sang hàng mới; kéo ảnh lên/xuống để đổi lớp (luôn có một hàng trống phía trên để kéo vào), tối đa 8 lớp; lớp trên nằm đè lớp dưới cả khi xem trước và khi xuất. Cột phải có "Đưa lên lớp trên" / "Đưa xuống lớp dưới". Kéo mép ảnh dừng ở mép ảnh bên cạnh cùng hàng. Dự án cũ có ảnh chồng nhau được tự xếp thành nhiều lớp khi mở.
- **Phân tích video chỉ chạy khi bấm nút**: nạp video xong không tự phân tích. Nút xanh **Chạy phân tích video** nằm ngay dưới khung nhập video (có % tiến độ, nút dừng, "Phân tích tiếp" khi đã dừng giữa chừng). Bấm "Chuyển Short bằng AI" / "Chuyển Short thủ công" khi chưa phân tích thì app hỏi: *Phân tích rồi chạy* / *Chạy luôn, không phân tích* / *Hủy*.
- Nút **Dự án mới** bên phải nút "Lưu": bắt đầu phiên mới (timeline trống, không video). Có thay đổi chưa lưu thì hỏi *Lưu rồi tạo mới* / *Không lưu* / *Hủy*; đang xuất hoặc đang chạy AI thì yêu cầu chờ hoặc hủy trước.
- Nút **Tạo phụ đề tự động AI** chữ màu xanh (màu nhấn của app) cho nổi bật.
- Tùy chọn AI: giữ nguyên hành vi đã có và ghi rõ trong chú thích: *Video không lời* không gửi âm thanh tới ElevenLabs, Gemini chọn đoạn theo hình ảnh; *Cho phép đảo thứ tự* bỏ tích (mặc định) thì các đoạn luôn theo thứ tự thời gian của video gốc. Thêm nút **i** cạnh *Phân tích sâu (nhánh không lời)* mở hướng dẫn: tác dụng, khi nào có hiệu lực, giới hạn thời lượng, dữ liệu gửi đi, khi nào nên bật.

**Khác**
- Hộp xác nhận gửi dữ liệu ghi đúng "Danh sách cảnh" (không ghi "bản chép lời") khi tích Video không lời.
- Tên làn bên trái cuộn dọc cùng timeline khi làn Ảnh có nhiều lớp.
- GitHub Pages: workflow deploy chạy khi push lên **nhánh mặc định** của repo (không cần tạo nhánh `main`) hoặc chạy tay.
- Schema dự án vẫn là version 2; ảnh có thêm trường `row` (không có thì app tự xếp lớp).

**Kiểm thử**: 98 unit test (thêm `subtitleSync.test.ts`, `imageRows.test.ts`), E2E thêm `g7-v225.spec.ts` (5 bài); các bài cũ chuyển sang bấm nút "Chạy phân tích video".

## 2.3.6 — Tab thuộc tính, nhóm, làn video tự do, tối ưu video có thoại, AI học phong cách

**Thay đổi theo yêu cầu**
- **Cột Thuộc tính chia tab như CapCut**: Video / Âm thanh / Ảnh / Phụ đề, tự chuyển theo mục đang chọn. Tab Video có nhóm *Cơ bản* (Tỷ lệ thu phóng 100–400 %, Vị trí X/Y bằng thanh trượt hoặc ô số, nút căn trái/giữa/phải/trên/dưới, **Lật ngang**), *Khung hình* (chế độ khung, keyframe), *Tốc độ*, **Điều chỉnh màu** (độ sáng, tương phản, độ bão hòa — áp cả khi xem trước và khi xuất), *Thông tin*; mỗi nhóm có nút đặt lại. Âm lượng chuyển sang tab Âm thanh.
- **Nhóm (Ctrl+G) / Bỏ nhóm (Ctrl+Shift+G)** trên mọi làn (video, âm thanh, ảnh, phụ đề): Ctrl+click trên làn khác để chọn nhiều làn; bấm một mục là chọn cả nhóm; kéo, xóa cả nhóm. Nút Nhóm / Bỏ nhóm trên thanh timeline; mục trong nhóm có vạch cam.
- **Làn video tự do**: nút **Hút dính** giờ là "nam châm" của làn video, **mặc định tắt** — kéo đoạn video tự do, để khoảng trống (xuất ra màn đen, ảnh/phụ đề/âm thanh thêm vẫn hiện); xóa không dồn đoạn; kéo đè lên đoạn khác thì đẩy đoạn đó sang phải. Bật Hút dính thì dồn liền các đoạn lại và hoạt động như trước (xóa/cắt tự lấp, kéo = đổi thứ tự). Thêm nút **Bắt điểm** (hút mép khi kéo, bật sẵn).
- **Kéo tách âm thanh gốc**: kéo một đoạn trên làn Âm thanh gốc sang trái/phải để tách tiếng khỏi hình (chỗ cũ thành khoảng lặng). Tab Âm thanh có ô "Lệch (giây)" và nút **Gắn lại với hình**. Phụ đề đi theo tiếng.
- **Ảnh trên làn video**: thả ảnh từ thư viện vào làn Video (hoặc nút phim ở dòng ảnh) để chèn ảnh giữa video như một đoạn riêng (mặc định 3 giây, "Vừa khung + nền mờ" hoặc "Lấp đầy khung"); kéo mép đổi thời lượng. Ảnh làm lớp phủ vẫn thả vào làn Ảnh như cũ.
- **Tab "Chuyển Short"** ở cột trái (bên phải Video / Âm thanh / Ảnh) chứa toàn bộ khối Chuyển Short. Thêm nút **Tối ưu video có thoại bằng AI** ở trên nút Chuyển Short bằng AI: hỏi *Xác nhận tối ưu video* / *Hủy, quay lại*; chép lời bằng ElevenLabs (dùng lại bản chép lời đã có nếu có), Gemini đọc bản chép lời tìm đoạn nói lại / nói vấp, quy tắc cục bộ tìm khoảng lặng dài (> 0,6 giây, giữ 0,15 giây quanh lời), tiếng đệm (ừm, ờ, à…), lặp từ, câu nói lại (giữ lần sau cùng), rồi tự cắt. **Nhật ký tối ưu** ngay dưới nút ghi từng đoạn đã cắt (mốc thời gian, lý do, lời bị bỏ; bấm để nhảy tới). Dự án chưa có phụ đề thì tạo luôn phụ đề từ bản chép lời. Có tùy chọn bật/tắt từng loại và ngưỡng khoảng lặng; Hoàn tác được.
- **AI học phong cách** (nút cạnh "Tạo phụ đề tự động AI"): dán link YouTube (bản Windows tải về thư mục tạm bằng công cụ yt-dlp — lần đầu hỏi tải yt-dlp từ GitHub chính thức) hoặc chọn file video trên máy (cả bản web). App đo độ dài mỗi cảnh, nhịp cắt, 3 giây hook đầu, zoom giật / zoom chậm / rung, B-roll, nhạc nền to nhỏ; nếu có key Gemini thì AI xem ~10 khung hình để đọc kiểu phụ đề (vị trí, cỡ, màu, viền, số chữ mỗi dòng, cách nhấn từ) và mô tả hook. Kết quả: bảng tóm tắt tiếng Việt + gợi ý áp dụng, **lưu thành `<tên>.style.json`**, nút "Áp dụng kiểu phụ đề vào dự án". Video tải về bị xóa ngay sau khi phân tích (và khi đóng app); chỉ lưu số liệu và mô tả, không lưu hình, chữ hay nhạc của video gốc.
- **Nút "i" Hướng dẫn sử dụng** (thanh trên): 11 trang có mục lục, nút Trước/Tiếp, phím ←/→.
- **Dòng tác giả** "V2.3.6 by ThachHoang" ở cuối hướng dẫn và cuối cửa sổ Cài đặt.

**Khác**
- Schema dự án lên version 3 (đoạn ảnh trên làn video, khoảng trống, `audioOffset`, `flipH`, `adjust`, `groupId`, nhật ký tối ưu). Dự án cũ mở được (mở với Hút dính tắt; các đoạn vẫn liền nhau). Bản ≤ 2.2.5 sẽ báo cần cập nhật khi mở file 2.3.6.
- Thanh trên gọn hơn trên màn hình hẹp (Hoàn tác/Làm lại chỉ còn biểu tượng dưới 1600 px) để nút Xuất video luôn hiện.
- Xem trước phát liền qua khoảng trống và đoạn ảnh (chạy theo đồng hồ khi không có video).

**Kiểm thử**: 115 unit test (thêm làn tự do, chèn ảnh, âm thanh lệch + phụ đề, tối ưu lời thoại, đo phong cách), E2E thêm `g8-v236.spec.ts` (7 bài, có kiểm tra file xuất bằng ffprobe/ffmpeg), smoke test Electron thêm luồng AI học phong cách với yt-dlp giả lập.

## 2.3.8 — Cột kéo được, tab AI short video / AI edit Video, cắt chuẩn hơn và morph cut, kịch bản cắt sửa được, áp dụng phong cách đầy đủ

**Thay đổi theo yêu cầu**
- **Kéo đổi độ rộng hai cột quanh khung xem trước**: kéo đường ranh giữa cột trái / khung xem trước / cột phải; kéo cả ranh giữa khung xem trước và timeline. Bấm đúp vào ranh để về cỡ mặc định. Khung xem trước luôn rộng ít nhất 320 px. App nhớ cỡ cho lần mở sau (lưu trong trình duyệt, không ghi vào dự án).
- **Tách tab "AI short video" và "AI edit Video"**: tab cũ "Chuyển Short" bị cắt chữ trên cột hẹp. Giờ cột trái có 5 tab (Video, Âm thanh, Ảnh, AI short video, AI edit Video), các tab tự xuống hàng khi cột hẹp, không cắt chữ. "AI short video" chứa Chuyển Short bằng AI / thủ công; "AI edit Video" chứa Tối ưu video có thoại.
- **AI edit Video — cắt chuẩn hơn**:
  - Điểm cắt được dời vào **chỗ âm thanh lặng nhất** gần đó (app đo mức âm 100 lần/giây ngay trên máy). Mốc từ của bản chép lời không bao giờ chính xác tuyệt đối: trước đây cắt có thể lẹm đầu/cuối từ hoặc để sót hơi thở.
  - Khoảng lặng cắt bỏ không còn "ăn" vào phần đầu từ khi bản chép lời ghi mốc từ trễ hơn thực tế.
  - Không cắt khoảng lặng ngắn hơn 0,3 giây (đổi được): cắt 0,2 giây chỉ thêm một chỗ giật mà không gọn hơn bao nhiêu. Mảnh không có lời ngắn hơn 0,35 giây kẹp giữa hai chỗ cắt thì bỏ luôn (trước đây những mảnh này nhấp nháy trên màn hình).
  - Gemini tìm thêm **lời hậu trường**: trao đổi kịch bản với người quay, đọc câu hỏi, "cắt", "làm lại", đếm "3-2-1". Gemini cũng ghi **chủ đề** và **tiêu đề từng phần** cho bản tóm tắt.
  - **Phụ đề được tạo lại** từ lời còn lại sau cắt, không còn mảnh phụ đề vụn hay chữ "à, ừ". Có tùy chọn tắt.
- **AI edit Video — làm mượt điểm cắt (jump cut)**: ô chọn "Làm mượt điểm cắt", mặc định **Morph cut**:
  - **Morph cut – nội suy chuyển động**: app đo luồng chuyển động (optical flow, so khớp khối nhiều tầng có tinh chỉnh dưới điểm ảnh) giữa khung cuối của đoạn trước và khung đầu của đoạn sau. Trong ~0,24 giây đầu đoạn sau, hai khung được uốn (warp) về phía nhau bằng WebGL rồi hòa trộn, nên đầu và vai người nói trượt về vị trí mới thay vì nhảy. Nếu hai khung khác cảnh hẳn thì tự chuyển sang hòa trộn.
  - **Hòa trộn nhanh** (cross-dissolve).
  - **Đổi cỡ khung xen kẽ**: các đoạn xen kẽ được phóng to 112 % rồi về 100 %, kiểu "zoom cut".
  - Nút "Áp dụng cho N điểm cắt" đổi kiểu làm mượt cho mọi điểm cắt đang có. Chuyển cảnh nằm trong đầu đoạn sau nên không đổi thời lượng hay làm lệch tiếng. Xem trước và file xuất vẽ giống nhau.
- **Nút "Tóm tắt kịch bản cắt"**: mở cửa sổ kịch bản dạng văn bản, giống file mẫu tomtat1.txt. Có chủ đề, các đoạn giữ lại kèm mốc nguồn `[ĐOẠN n – tiêu đề | Nguồn: mm:ss.ss - mm:ss.ss]`, các chỗ cắt nhỏ `- Cắt …`, khối cắt bỏ `[CẮT BỎ | Nguồn: … | lý do]` kèm lời bị bỏ, và lời nói theo từng câu. Bấm **Sửa nội dung** để sửa, rồi **Cập nhật**. App hỏi "Bạn có muốn áp dụng cập nhật vào video đang dựng không?"; chọn đồng ý thì app cắt lại cảnh và tạo lại phụ đề. Các cách sửa:
  - xóa dòng lời (hoặc vài từ) để cắt câu hoặc từ đó;
  - sửa mốc "Nguồn" để nới hoặc thu một đoạn;
  - xóa dòng "- Cắt" để giữ lại chỗ đó;
  - đổi `[CẮT BỎ` thành `[GIỮ` để lấy lại cả khối;
  - sửa chữ mà không xóa thì chỉ sửa phụ đề (bản chép lời cũng được sửa theo).
  - Cửa sổ còn có nút Sao chép và Tải `.txt`.
- **Nút "Phụ đề sau cắt"**: toàn bộ phụ đề của bản cắt dạng SRT, giống file mẫu phu_de_C0487.srt. Sửa rồi Cập nhật, app hỏi như trên:
  - xóa cả khối thì câu đó bị cắt khỏi video;
  - xóa vài từ trong khối thì các từ đó bị cắt (khi có bản chép lời);
  - sửa chữ hoặc thời gian chỉ đổi phụ đề.
  - Có Tải `.srt`.
- **AI học phong cách — tải YouTube**: sửa các nguyên nhân làm tải lỗi trên Windows:
  - yt-dlp được yêu cầu ghi UTF-8, và app tìm file bằng cách đọc thư mục tạm. Trước đây tên người dùng hoặc tiêu đề tiếng Việt làm hỏng đường dẫn mà yt-dlp in ra.
  - YouTube nay cần trình chạy JavaScript: chính Electron của app chạy ở chế độ Node.js để làm trình chạy cho yt-dlp (`--js-runtimes node:…`).
  - Khi YouTube không còn bản một file có cả hình và tiếng, app tải hình và tiếng thành hai file rồi phân tích riêng, không cần ffmpeg.
  - yt-dlp cũ được tự cập nhật một lần rồi tải lại.
  - Lỗi hiện lý do bằng tiếng Việt (ví dụ YouTube yêu cầu xác minh "không phải robot", video riêng tư, giới hạn tuổi, HTTP 403, mất mạng, phần mềm diệt virus chặn), kèm "Chi tiết lỗi" (nhật ký yt-dlp, có nút sao chép) và nút **Cập nhật yt-dlp rồi thử lại**.
  - Trước khi lưu, file yt-dlp tải về được kiểm tra để chắc là chương trình, không phải trang web do mạng trả về.
- **AI học phong cách — áp dụng đầy đủ vào video đang dựng**: khối mới "Áp dụng phong cách vào video đang dựng" có ô chọn từng mục, mỗi mục ghi rõ sẽ làm gì hoặc vì sao không làm được:
  - **Nhịp cắt**: đoạn dài được chia ở chỗ ngắt lời gần độ dài cảnh của video mẫu, các phần xen kẽ đổi khung 100 % ↔ 112 %, không cắt mất lời.
  - **Zoom vào/ra** theo số lần mỗi phút của video mẫu (zoom giật hoặc zoom chậm).
  - **Chuyển cảnh**: kiểu chính của video mẫu, đặt ở cùng tỷ lệ điểm cắt.
  - **Rung nhẹ**.
  - **Kiểu phụ đề**.
  - **B-roll**: chèn ảnh trong thư viện thành ảnh phủ toàn khung theo nhịp B-roll của video mẫu.
  - **Nhạc nền**: file nhạc trong thư viện ở mức âm lượng của video mẫu, mờ dần ở đầu và cuối.
  - Áp dụng lại sẽ thay phần đã thêm lần trước; cả lần áp dụng Hoàn tác được bằng một lần Ctrl+Z.
- **AI học phong cách — sửa "Áp dụng kiểu phụ đề"**:
  - Cỡ chữ đo trên khung ngang của video mẫu nay được quy đổi theo cạnh ngắn. Bản 2.3.6 đem 8 % chiều cao khung ngang áp nguyên cho chiều cao khung dọc nên chữ to gấp đôi và chiếm 6 dòng.
  - Dùng màu nền sau chữ đọc từ video mẫu (ví dụ nền vàng) và kiểm tra độ tương phản: không còn chữ đen trên nền xám tối.
  - Chữ tối không có nền thì tự thêm viền sáng.
  - Số chữ mỗi dòng và số dòng mỗi lần hiện được áp dụng: các dòng phụ đề hiện có được chia lại theo đúng mốc từ khi có bản chép lời.
- **AI học phong cách — đo thêm kiểu chuyển cảnh**: quanh mỗi điểm cắt, app lấy 15 khung mỗi giây để nhận ra cắt thẳng, hòa trộn, mờ qua đen, lóe sáng, làm mờ, zoom, lướt nhanh; zoom tách phóng vào / thu ra. Bảng tóm tắt có thêm hàng "Chuyển cảnh". Công thức `.style.json` lên version 2; công thức cũ vẫn mở được.

**Khác**
- Cột Thuộc tính → tab Video có thêm nhóm **Chuyển cảnh & hiệu ứng**: kiểu chuyển cảnh vào đoạn (morph, hòa trộn, mờ qua đen, lóe sáng, làm mờ, zoom, lướt) và độ dài; zoom đầu → cuối đoạn (nút Zoom chậm vào / ra, Zoom giật 112 %); rung nhẹ. Timeline đánh dấu đoạn có chuyển cảnh (dải màu ở mép trái) và có hiệu ứng (⤢).
- Phụ đề có thêm màu nền, độ đậm nền, màu viền, viết hoa, số chữ mỗi dòng, số dòng mỗi lần hiện (dùng khi áp dụng phong cách).
- Schema dự án lên **version 4** (`transitionIn`, `fx`, các trường kiểu phụ đề mới, lý do cắt `offscript` / `manual`, chủ đề và tiêu đề phần trong nhật ký tối ưu). Bản ≤ 2.3.6 sẽ báo cần cập nhật khi mở file 2.3.8.
- Hướng dẫn sử dụng (nút "i") có trang mới "AI edit Video" và "AI short video"; trang AI học phong cách cập nhật.

**Kiểm thử**: unit test thêm optical flow / morph, tinh chỉnh điểm cắt theo âm thanh, kịch bản cắt (tạo, đọc lại, sửa), SRT sửa tay, làm mượt điểm cắt, nhận diện chuyển cảnh, quy đổi kiểu phụ đề, áp dụng phong cách, đọc lỗi yt-dlp, schema v4. E2E thêm `g9-v238.spec.ts`: kéo cột và tab xuống hàng, morph WebGL trong Chromium, làm mượt ở xem trước và file xuất, sửa kịch bản cắt / phụ đề rồi áp dụng, áp dụng phong cách đầy đủ. Smoke test Electron thêm: yt-dlp nhận trình chạy Node của app, UTF-8, tải hình và tiếng riêng, lỗi "không phải robot" có giải thích.

## 2.4 — giai đoạn A: Video phủ, công cụ FFmpeg / yt-dlp, bản cài đặt (chưa đổi số phiên bản, package.json vẫn 2.3.8)

**Video thứ hai và làn "Video phủ"** (bản web và desktop)
- Tab Video ở cột trái có thêm thư viện **Video phụ** cho quay màn hình và B-roll. Thư viện nhận MP4, MOV, WebM, hiện ảnh thu nhỏ, độ phân giải, thời lượng, "không tiếng" và "proxy H.264".
- Bấm "+" hoặc kéo video xuống timeline thì video vào làn mới **Video phủ**, nằm trên video chính. Ảnh cũng đưa được vào làn này bằng nút lớp ở thư viện Ảnh, khi cần khung và keyframe. Làn có nhiều hàng: hàng trên đè hàng dưới, mục chồng thời gian tự xuống hàng mới. Làn có nút ẩn và tắt tiếng.
- Cột Thuộc tính có tab **Video phủ**:
  - bắt đầu, thời lượng, tốc độ, âm lượng riêng;
  - cỡ, vị trí, xoay, độ mờ;
  - keyframe: bật / tắt, nhảy keyframe trước / sau, xóa hết, kiểu chuyển động giữa các keyframe;
  - hiệu ứng vào / ra dựng sẵn bằng keyframe: trượt từ 4 phía, phóng to dần, hiện dần;
  - **khung cửa sổ macOS** (tối / sáng, có tiêu đề) hoặc **khung điện thoại**;
  - bo góc, viền và màu viền, bóng đổ;
  - **nghiêng 3D** (trái / phải, ngả ra sau), có nút dựng sẵn;
  - đưa lên / xuống lớp.
- Kéo trực tiếp trên khung xem trước để di chuyển, kéo góc để đổi cỡ. Khi mục đã có keyframe, thao tác kéo tạo hoặc sửa keyframe tại kim phát (auto keyframe).
- **Xem trước giống file xuất**: cùng một bộ vẽ cho cả hai. Khi xuất, worker mở thêm một `Input` mediabunny cho mỗi video phủ. Tiếng của video phủ được trộn vào file xuất.
- Schema dự án lên **version 5** (`OverlayTrack`, `OverlayClip`, tài sản `video`, `proxyPath`). File cũ (v1–v4) vẫn mở được; bản ≤ 2.3.8 sẽ báo cần cập nhật khi mở file 2.4.

**Bộ quản lý công cụ** (bản desktop)
- Bản cài đặt kèm **FFmpeg 8.1.1** (ffmpeg.exe, ffprobe.exe, bản build "essentials" của gyan.dev, GPL v3) và **yt-dlp** (Unlicense), có file giấy phép và đường dẫn mã nguồn.
- yt-dlp được chép vào thư mục dữ liệu của app và tự cập nhật mỗi tuần.
- **Cài đặt → Công cụ** hiện từng công cụ: phiên bản, nguồn (đi kèm / thư mục dữ liệu / PATH), giấy phép (bấm để mở mã nguồn). Có nút kiểm tra và cập nhật yt-dlp, nút mở thư mục công cụ. Bản portable lite có hướng dẫn chép ffmpeg.exe và ffprobe.exe vào thư mục công cụ.
- **Cập nhật ứng dụng** qua GitHub Releases (electron-updater):
  - bản cài đặt kiểm tra 15 giây sau khi mở, tải và cài khi người dùng bấm (hoặc khi đóng app);
  - bản portable chỉ báo có bản mới và mở trang tải;
  - khi có bản mới, thanh trên cùng hiện nút "Có bản x.y.z".
- Bản web không có các mục này và nói rõ ở Cài đặt và hộp Xuất video.

**FFmpeg trong app** (bản desktop)
- **Video codec lạ** (HEVC / H.265 từ điện thoại, ProRes…) mà Chromium không giải mã được:
  - app hỏi rồi tạo **bản proxy H.264** (giữ cỡ ≤ 4K, có thanh tiến độ, hủy được), lưu trong thư mục dữ liệu và dùng lại lần sau;
  - dự án vẫn ghi file gốc (tên, dung lượng, hash, đường dẫn); mở lại dự án thì dùng proxy luôn, không hỏi lại;
  - áp dụng cho video chính và video phủ; bảng thông tin nguồn ghi "đang dùng bản proxy H.264";
  - file xuất đọc từ proxy (xem KNOWN_ISSUES).
- **Tải YouTube chất lượng tốt nhất** (AI học phong cách): yt-dlp tải hình và tiếng tốt nhất (≤ 1080p, ưu tiên H.264 + AAC) rồi ghép thành một MP4 bằng FFmpeg của app. Thiếu FFmpeg hoặc ghép lỗi thì app quay về cách cũ.
- **Xuất video** có thêm hai tùy chọn:
  - **Chuẩn hóa âm lượng −14 LUFS**: loudnorm 2 lượt, tuyến tính; đo lại bằng ebur128 và báo số trước → sau;
  - **Lọc ồn giọng nói**: highpass 70 Hz + afftdn theo nền ồn.

  Phần hình được chép nguyên, chỉ mã hóa lại tiếng. Lỗi ở bước này không làm hỏng file xuất.

**Đóng gói**
- **Bản cài đặt NSIS** `VideoEditorPCGX-Setup-<version>.exe`:
  - một cú bấm, cài cho người dùng hiện tại vào `%LOCALAPPDATA%\Programs`, **không cần quyền admin**;
  - có lối tắt Desktop và Start Menu;
  - gỡ cài đặt vẫn giữ dữ liệu người dùng;
  - kèm công cụ, nên bộ cài khoảng 200 MB (bản lite khoảng 113 MB).
- **Bản portable lite** `VideoEditorPCGX-<version>-portable-lite.exe` không kèm công cụ.
- `scripts/fetch-tools.mjs` tải FFmpeg và yt-dlp theo phiên bản cố định, kiểm SHA-256, chép giấy phép và `tools.json`.
- Workflow mới `.github/workflows/windows.yml` thay `release.yml`, chạy trên windows-latest:
  - typecheck, unit test, build hai bản;
  - **thử cài im lặng → chạy (công cụ, proxy HEVC, −14 LUFS) → tự cập nhật lên một bản thử nghiệm → gỡ**;
  - tag `v*` thì đăng lên GitHub Release kèm `latest.yml`.

**Spike (chưa vào app)**: chụp lớp HTML/CSS + Web Animations từ cửa sổ Electron offscreen, nền trong suốt, ở 1080×1920.
- Tốc độ 19–24 khung/giây với `capturePage`, 40–43 khung/giây với sự kiện `paint`, trên máy 4 vCPU không GPU.
- Xác định từng byte khi đồng bộ bằng dải đánh dấu số lần tua.
- Kết quả và các bài học cho giai đoạn B ở `docs/ke-hoach-2.4-do-hoa.md` mục 7.1.

**Kiểm thử**
- **Unit test**: thêm Video phủ (keyframe, auto keyframe, hàng, cắt mép, hộp chạm khi nghiêng 3D, schema v5) và bộ công cụ (thứ tự tìm, phiên bản, `latest.yml`, lệnh proxy / loudnorm / ghép YouTube). Có 2 bài chạy FFmpeg thật: loudnorm đưa tiếng ≈ −30 LUFS về −14 ± 1, proxy HEVC ra H.264.
- **E2E `g10-v24.spec.ts`**:
  - quay màn hình trong khung macOS trượt vào bằng keyframe; so khung xem trước với file xuất: sai khác trung bình 2,3 và 1,8 trên 255, trong khi hai thời điểm khác nhau lệch 34,7;
  - làn nhiều hàng, kéo trên khung xem trước tạo keyframe, khung điện thoại và nghiêng 3D, ảnh vào làn Video phủ;
  - tùy chọn âm thanh bị tắt trên bản web.
- **Smoke Electron mới `tests/electron-smoke-24.cjs`** (19 mục): Cài đặt → Công cụ; kiểm tra cập nhật từ `latest.yml` cục bộ; xuất −14 LUFS + lọc ồn rồi đo lại; HEVC → proxy → xuất → mở lại không hỏi; tải YouTube ghép hình + tiếng và nhánh dự phòng.
- **Thử cài trên Windows**: `tests/install-smoke.cjs`, chạy trong workflow.

**Tài liệu**
- `docs/third-party.md` (mới): giấy phép và nguồn của FFmpeg, yt-dlp, electron-updater và các thư viện trong app.
- Hướng dẫn sử dụng (nút "i") có 2 trang mới: "Video phủ: quay màn hình, B-roll" và "Bản Windows: công cụ, proxy, cập nhật". Trang Xuất video ghi thêm hai tùy chọn âm thanh.
- README: bảng so sánh bản cài đặt và bản lite, Cài đặt → Công cụ, cập nhật, workflow mới, cách phát hành bằng tag.
- `docs/timeline-schema.md` cập nhật cho schema v5: làn `overlay`, tài nguyên `video`, `proxyPath`, `exportSettings.loudnorm` / `denoise`.
- Ảnh `docs/screenshots/14-video-phu.png`.

## 2.4 — giai đoạn B: Đồ họa HTML, thư viện font, phụ đề kiểu mới (package.json 2.4.0)

**Làn "Đồ họa"** (xem trước trên web và desktop, xuất trên desktop)
- Cột trái có tab mới **Đồ họa**: mẫu **Chữ** và 8 kiểu có sẵn: Hộp vàng (từ khóa), Serif nhấn (2 tầng, mờ → nét), Tiêu đề pop, Gõ chữ, Gạch ngang vẽ dần, Đếm số, Karaoke, Gradient phát sáng. Bấm để thêm tại kim phát hoặc kéo xuống làn.
- Làn **Đồ họa** nằm trên mọi lớp, có nhiều hàng (hàng trên đè hàng dưới). Kéo, kéo mép, tách (nửa sau chạy tiếp hoạt ảnh thay vì chạy lại), nhóm với các làn khác, xóa, ẩn làn, hoàn tác như mọi làn. Bấm đúp để sửa chữ.
- Cột Thuộc tính có tab **Đồ họa**, **tự sinh từ `schema.json` của mẫu** (43 tham số, 6 nhóm):
  - **Nội dung**: chữ giàu định dạng, thanh công cụ đậm / nghiêng / hộp đánh dấu / gạch / chữ to / màu / font cho đoạn bôi đen;
  - **Font**: font, độ đậm, nghiêng, cỡ, màu, căn lề, viết hoa, giãn chữ, giãn dòng;
  - **Hiệu ứng**: viền, bóng, phát sáng, gradient, hộp nền (bo góc, viên thuốc, theo dòng, từng từ);
  - **Vị trí**: X, Y, độ rộng, xoay;
  - **Hoạt ảnh chữ** theo từng từ / ký tự / dòng: mờ → nét, trượt lên, bật, gõ chữ, quét đánh dấu, gạch ngang vẽ dần, đếm số, karaoke;
  - **Vào / nhấn / ra**: 9 kiểu vào (hiện dần, mờ → nét, trượt 4 hướng, bật, thu nhỏ vào, lau ngang), 5 kiểu nhấn (phập phồng, rung, phát sáng, nảy, lắc), 9 kiểu ra, mỗi phần có thời lượng riêng.
- Bấm một kiểu có sẵn ở đầu tab để đổi cả bộ hiệu ứng; vị trí và chữ đã tự gõ được giữ.
- **Mô hình mẫu đồ họa** (theo kế hoạch mục 5.2, cùng mô hình HyperFrames): mỗi mẫu là `template.html` + `schema.json` + `meta.json`; hoạt ảnh là CSS + Web Animations API, tua theo thời gian timeline (không chạy theo đồng hồ). Mẫu không được chứa script hay file ngoài; app kiểm tra mẫu trước khi dùng.
- **Xem trước**: iframe `sandbox="allow-scripts"` trên khung xem trước, nền trong suốt, cùng cỡ khung với file xuất (rộng 1080, cao theo tỷ lệ).
- **Xuất trên desktop**: một cửa sổ Electron ẩn (offscreen, nền trong suốt) chạy cùng runtime; mỗi khung có đồ họa được tua tới đúng thời điểm, lấy ảnh từ sự kiện `paint` có hàng đánh dấu số lần tua, cắt theo vùng có hình rồi ghép lên khung trong worker xuất. Cửa sổ dùng phiên riêng, chặn mọi kết nối mạng, quyền, điều hướng. Lý do chọn cách này: nhanh gần gấp đôi `capturePage`, cùng thời điểm cho cùng kết quả, alpha đúng, không cần cài thêm.
- **Bản web không xuất được lớp đồ họa**: hộp Xuất video báo trước số mục bị thiếu; khi xuất có thông báo; file vẫn được tạo, không có đồ họa.

**Thư viện font**
- **25 font Google Fonts** (OFL-1.1, qua Fontsource) đã qua script kiểm tra đủ 201 ký tự tiếng Việt ở mọi kiểu chữ đóng gói: không chân (Be Vietnam Pro, Inter, Roboto, Montserrat, Nunito, Lexend, Josefin Sans, Quicksand), tiêu đề (Anton, Oswald, Bungee, Lobster, Paytone One, Chakra Petch), có chân (Playfair Display, Lora, Merriweather, Cormorant Garamond, EB Garamond), viết tay (Dancing Script, Pacifico, Patrick Hand, Charm, Itim, Great Vibes). Bebas Neue và Caveat bị loại vì thiếu dấu. Kết quả ở `docs/font-check.md`.
- Ô chọn font chia nhóm, mỗi font hiện câu mẫu tiếng Việt bằng chính font đó.
- **Nhập font** .ttf / .otf / .woff / .woff2: lưu trên máy (IndexedDB, theo mã băm SHA-256), dự án chỉ ghi tên. Mở dự án thiếu font thì app báo tên font và tên file cần nhập; trong lúc thiếu, chữ dùng tạm Be Vietnam Pro.
- Font dùng được ở cả xem trước và file xuất (cửa sổ xuất nhận đúng các font dự án dùng).

**Phụ đề kiểu mới**
- Tab Phụ đề có **Kiểu phụ đề**: Cổ điển (như trước), **Đánh dấu vàng**, **Serif nhấn**, **Karaoke**; màu nhấn, font chữ, font dòng nhấn (Serif nhấn).
- **Bấm từ để nhấn mạnh**: chọn một dòng, bấm vào từ. Đánh dấu vàng cho từng từ bật lên đúng lúc được nói và hộp màu quét qua từ nhấn; Serif nhấn đưa phần từ nhấn xuống dòng thứ hai chữ có chân nghiêng, hiện từ mờ → nét.
- Karaoke và hoạt ảnh từng từ lấy thời điểm từ bản chép lời; dòng sửa tay không khớp thì chia đều theo độ dài từ.
- Ba kiểu mới do lớp đồ họa vẽ: bản desktop xuất đúng như xem trước; bản web xuất theo kiểu Cổ điển và báo rõ.

**Khác**
- Schema dự án lên **version 6**: track `graphic` (`GraphicClip`), `fonts` (font người dùng nhập), `emph` của dòng phụ đề, `style.preset` / `accent` / `font` / `emphFont`. File v1–v5 vẫn mở được; bản 2.4 giai đoạn A sẽ báo cần cập nhật khi mở file v6.
- Văn bản giấy phép OFL của 25 font gộp vào `licenses/fonts-OFL.txt` trong app.

**Kiểm thử**
- **Unit test**: 27 bài mới (`graphics.test.ts`): đọc chữ giàu định dạng (kể cả chữ tiếng Việt dạng NFD khi tách ký tự), hoạt ảnh vào / ra / tách đôi, trình kiểm tra mẫu (chặn script, file ngoài, khóa lạ), làn nhiều hàng, nhóm, schema v6 và nâng cấp từ v5, dựng cảnh cho runtime, thời điểm từng từ của phụ đề. Tổng 208 bài.
- **E2E mới `g11-v24b.spec.ts`**: thư viện mẫu, sandbox iframe, thanh định dạng, hoàn tác, đổi kiểu giữ vị trí và chữ tự gõ, menu 25 font, hàng mới khi chồng thời gian, tách đôi, xóa / ẩn làn, cảnh báo xuất trên web; các kiểu phụ đề và bấm từ; ảnh chụp tài liệu.
- **Smoke Electron mới `tests/electron-smoke-gfx.cjs`** (12 mục): dựng lại 2 cảnh mẫu ("quá đẳng cấp" hộp vàng, "tạo giao diện editor / không tốn token" serif mờ → nét) và phụ đề Đánh dấu vàng trong dự án 9:16, xuất 1080×1920 rồi so từng điểm ảnh với khung xem trước 1:1 ở 5 thời điểm: sai khác trung bình 1,5–2,6 trên 255, không lệch vị trí. Đo tốc độ: 25,6–31,7 khung/giây có đồ họa so với 48,7–50,7 không đồ họa (máy 4 vCPU không GPU).

**Tài liệu**
- Hướng dẫn sử dụng (nút "i") có 2 trang mới: "Đồ họa: chữ động, tiêu đề, từ khóa" và "Font và phụ đề kiểu mới".
- `docs/timeline-schema.md` lên version 6; `docs/third-party.md` thêm 24 font, fontkit; `docs/font-check.md` (mới).

## 2.4 — giai đoạn C: 34 mẫu đồ họa, bố cục canvas, 2 bộ phong cách, xuất nhanh hơn (package.json vẫn 2.4.0)

**Việc còn lại từ giai đoạn B**
- Nút **Nhập font (.ttf, .otf, .woff2)** nằm ngay đầu danh sách trong ô chọn font.
- Tab trái Đồ họa có mục **Font của tôi**: xem, nhập, xóa font đã nhập.
- Thanh trên cùng gọn lại khi cửa sổ hẹp, để nút **Xuất video** luôn hiện. Áp dụng cho màn 1920×1080 ở 125 % và 150 %, và 1366×768 ở 100 % và 125 %. Cụ thể:
  - ẩn chữ của "Dự án mới" và "Cài đặt" (vẫn có biểu tượng và chú thích khi rê chuột);
  - rút gọn "Tạo phụ đề tự động AI" thành "Phụ đề AI" và "AI học phong cách" thành "Học phong cách";
  - các nút này giữ tên đầy đủ cho trình đọc màn hình (`aria-label`) dù chữ bị ẩn hay rút gọn.
- Ô chọn font trong thanh định dạng chữ không còn bị cắt tên font ("Playfair Displ…").
- Ô đánh dấu (bật/tắt) trong cột Thuộc tính đồ họa nằm cùng dòng với nhãn, thay vì lệch giữa.

**Thư viện Đồ họa: 34 mẫu, 55 mục**
- 33 mẫu mới, cộng mẫu Chữ có sẵn, chia 7 nhóm:
  - **Chữ & tiêu đề**: Tiêu đề lớn, Tiêu đề nhiều kiểu chữ, Chữ pop + lấp lánh, Nhãn đánh dấu.
  - **Thẻ & danh sách**: Thẻ tính năng, Chip / pill, Checklist tích / gạch, Biểu tượng app, Thẻ trích dẫn.
  - **Số liệu**: Giá đếm nhảy, Phần trăm trong vòng tròn, Thanh tiến độ, Biểu đồ cột + số tăng, Thẻ số liệu.
  - **Mạng xã hội**: Ô chat đang gõ, Bình luận + tim, Thẻ follow + con trỏ, Thông báo.
  - **Sơ đồ & quy trình**: Avatar nối đường kẻ, Cây thư mục, Mũi tên nối các bước.
  - **Khung & hiệu ứng**: REC + đồng hồ, Thanh timeline, Khung chọn + con trỏ, Lưới ô trôi, Thẻ nghiêng 3D, Hạt lấp lánh, Khung điện thoại, Khoanh / gạch chân vẽ tay.
  - **Bố cục**: Làm mờ + tối video nền, Chia đôi, Nền toàn màn hình, Phóng to theo từ nhấn.
- Mẫu nào cũng qua bộ kiểm tra mẫu. Không có script, file ngoài hay đồng hồ thật: mọi hoạt ảnh tua theo thời gian timeline.
- Biểu tượng lấy từ lucide (119 biểu tượng, giấy phép ISC), sinh sẵn bằng `scripts/gen-icons.mjs`.
- Không lấy khối mẫu nào của HyperFrames.
- **Ảnh thu nhỏ** của từng mẫu và kiểu do chính runtime đồ họa vẽ (`scripts/gen-thumbs.mjs`), nên giống hệt khi dùng.
- **Ô tìm kiếm** tìm theo tên, nhóm, mô tả và từ khóa, gõ có dấu hay không dấu đều được.
- Có **kéo thả** xuống làn Đồ họa.
- Khi đang dùng một bộ phong cách, nhóm **Gợi ý cho bộ …** hiện đầu thư viện.
- Runtime đồ họa nhận thêm các lệnh viết sẵn trong mẫu:
  - danh sách lặp (`data-list`), biểu tượng (`data-icon`), số đếm (`data-count`), đồng hồ (`data-clock`);
  - hạt lấp lánh theo seed (`data-particles`), màu và số an toàn (`data-color`, `data-num`);
  - biến CSS cho từng tham số (`--p-*`).
- Mỗi mẫu dùng chung các nhóm tham số **Vị trí**, **Vào / nhấn / ra**, **Màu & font (theo bộ phong cách)** và **Video nền khi hiện**.

**Bố cục trên khung hình (xem trước = file xuất)**
- **Làm mờ + tối video nền** khi thẻ hiện, tự bật theo mẫu: Thẻ tính năng, Checklist, Thẻ trích dẫn, Khung điện thoại… Chỉnh được độ mờ và độ tối ở nhóm "Video nền khi hiện" của mọi mẫu có nhóm này.
- **Chia đôi**: đồ họa ở nửa trên; người nói thu vào thẻ bo góc ở nửa dưới (hoặc trên), có bóng đổ, nền gradient. Thẻ thu dần từ toàn khung vào chỗ.
- **Nền toàn màn hình**: gradient, lưới chạy chậm hoặc hạt bay. Hạt bay tính theo seed nên lần nào cũng giống nhau.
- **Phóng to theo từ nhấn**: zoom vào lúc nói các từ được nhấn trong phụ đề; có chế độ giữ nguyên mức zoom.
- Bố cục được vẽ ngay trên khung video, dưới phụ đề và đồ họa, bằng cùng một đoạn mã ở xem trước và ở worker xuất.
- Bản web không xuất bố cục, giống lớp đồ họa (theo quyết định 2). Cảnh báo khi xuất đã ghi rõ.
- Chữ của đồ họa hiện cùng lúc với nền toàn màn hình màu sáng tự đổi sang màu tối của bộ phong cách, trừ khi người dùng tự chọn màu. Màu nhấn phụ quá nhạt cũng được làm đậm lên cho đủ tương phản.

**Bộ phong cách**
- Hai bộ ở đầu tab Đồ họa:
  - **Đen – Vàng**: thẻ tối bo góc, màu nhấn vàng, chữ trắng đậm, phụ đề Đánh dấu vàng.
  - **Kem – Cam Serif**: nền kem, thẻ trắng, cam + xanh bạc hà, tiêu đề serif nghiêng, phụ đề Serif nhấn.
- Có thêm lựa chọn "Mặc định", tức giao diện của giai đoạn B.
- Bấm một bộ thì đổi theo cùng lúc:
  - theme của mọi đồ họa;
  - các màu / font riêng gắn với theme, đưa về theo bộ;
  - kiểu, màu và font phụ đề;
  - chuyển cảnh **mờ → nét** ở các điểm cắt chưa có chuyển cảnh. Chuyển cảnh tự tay, của "Làm mượt điểm cắt" hay của "Áp dụng phong cách" vẫn giữ nguyên.
- **Ctrl+Z một lần** trả về đúng như trước.
- Trường màu / font theo bộ hiện nhãn "(theo bộ phong cách)". Đã tự đổi thì có nút **Theo bộ** để quay về màu / font của bộ.
- Mẫu Chữ: màu hộp đánh dấu giờ theo màu nhấn của bộ. Dự án cũ vẫn giữ màu đã lưu; mặc định vẫn vàng `#F2E36B` như trước.

**Phụ đề Đánh dấu vàng**
- Hộp vàng của một cụm nhiều từ nhấn giờ mọc dần theo từng từ được nói. Trước đây hộp phủ cả cụm ngay từ từ đầu, để lại khoảng trống chưa có chữ.

**Xuất nhanh hơn**
- **Dùng lại khung trước**: khi lớp đồ họa không đổi giữa hai khung (cùng tiến độ hoạt ảnh, số đếm, đồng hồ, font, cỡ), cửa sổ chụp trả lời "giống khung trước" mà không chờ vẽ lại, worker dùng lại ảnh cũ.
- Bố cục **làm mờ** được tính trên bản thu nhỏ rồi phóng lại. Cách này nhanh gấp khoảng 4 lần, và vì đã mờ nên mắt khó thấy khác.
- Cùng dự án 8 giây của giai đoạn B: **37,0–37,9 khung/giây** có đồ họa (giai đoạn B: 25,6–31,7). Mỗi khung có đồ họa tốn thêm 8,3–9,6 ms (trước 12,1–21,3 ms); 120/219 khung được dùng lại.
- Hai đoạn 15 giây có đồ họa gần như suốt và nhiều bố cục: 21,2–23,9 khung/giây; không có đồ họa thì 44,8–52,8. Video 60 giây như vậy xuất mất khoảng 75–85 giây trên máy thử (4 vCPU, không GPU).

**Khác**
- Schema dự án lên **version 7**, thêm 3 mục:
  - `theme`: màu, font, độ bo, bóng của bộ phong cách;
  - `styleKit`: bộ đang dùng;
  - `transitionIn.auto = "kit"`: chuyển cảnh do bộ phong cách đặt.

  File v1–v6 vẫn mở được và giữ nguyên giao diện của giai đoạn B. Tham số đồ họa gắn theme lưu giá trị rỗng, nghĩa là "theo bộ".
- Trang thử đồ họa `?gfxlab` dùng cho script ảnh thu nhỏ, cho test và cho `scripts/gfx-sheet.mjs` (bảng xem nhanh nhiều mẫu).

**Kiểm thử**
- **Unit test**: 23 bài mới trong `graphicsC.test.ts`:
  - theme và 2 bộ phong cách;
  - nhóm tham số dùng chung;
  - mẫu và kiểu: hợp lệ, đủ giấy phép, tham số giải được;
  - lệnh mới của runtime trong trình kiểm tra mẫu;
  - biến CSS, chữ trên nền sáng;
  - thư viện: bỏ dấu, tìm, nhóm, đủ ảnh thu nhỏ;
  - áp bộ phong cách (giữ chuyển cảnh khác, áp lại không đổi gì);
  - trạng thái bố cục theo thời gian;
  - schema v7 và mở file v6.

  Tổng 231 bài.
- **E2E mới `g12-v24c.spec.ts`**:
  - thư viện 55 mục có ảnh thu nhỏ, tìm có / không dấu, thêm và kéo thả;
  - đổi bộ phong cách rồi Ctrl+Z một lần;
  - bố cục làm mờ / chia đôi / nền trên khung xem trước;
  - thanh trên, cột Thuộc tính và thư viện ở 4 cỡ màn hình Windows 125–150 %, không chữ nào bị cắt (kể cả chữ trong ô chọn).
- **Smoke Electron mới `tests/electron-smoke-gfxc.cjs`** (26 mục):
  - dựng lại 2 đoạn 15 giây theo 2 bộ, chỉ dùng mẫu có sẵn;
  - so 1:1 xem trước với file xuất ở 9 khung: 8 mẫu, 4 bố cục; sai khác trung bình 0,7–3,5 trên 255, không lệch vị trí;
  - đo tốc độ có / không đồ họa, có / không dùng lại khung.

**Tài liệu**
- Hướng dẫn sử dụng (nút "i") có trang mới "Mẫu đồ họa, bố cục và bộ phong cách".
- Cập nhật `docs/timeline-schema.md` (version 7), `docs/third-party.md` (biểu tượng lucide trong mẫu), `docs/test-report.md`.
- Ảnh chụp mới `docs/screenshots/21`–`26`.

## 2.4 — giai đoạn C, bổ sung sau thử nghiệm: chữ đuổi, 5 bộ phong cách, tránh mặt, xuất 30 khung/giây (package.json vẫn 2.4.0)

Sửa theo 2 video và ảnh chụp người dùng gửi sau khi thử các mục 1–6.

**Sửa lỗi**
- **Đồ họa che mặt người nói.** Thêm đồ họa tại kim phát thì app nhận diện mặt trên khung đang xem (MediaPipe, chạy offline). Nếu đồ họa che mặt, app dời nó lên hoặc xuống chỗ gần nhất không che mặt, tránh cả dải phụ đề khi còn chỗ. Việc dời là một bước riêng: Ctrl+Z một lần là đặt lại chỗ cũ. Nút **Tránh mặt** trong nhóm "Vị trí" của tab Thuộc tính làm lại việc này bất cứ lúc nào. Không áp dụng cho các mẫu phủ cả khung (bố cục, mẫu có làm mờ / tối nền). Máy không có WebGL (máy ảo, Remote Desktop, đã tắt tăng tốc phần cứng) thì app báo rõ lý do thay vì lỗi chung.
- **Số đếm có khoảng trống** ("+0   %" lúc đang đếm). Giờ cả khối số giữ bề rộng cuối và mọc về phía không có chữ bên cạnh, nên "%" luôn sát số.
- **Phụ đề rớt một chữ xuống dòng.** Dòng hơi dài được thu chữ (tối đa 25 %) để vừa một dòng. Dòng dài hơn thì giữ cỡ chữ và chia dòng đều, không để một chữ đứng một mình. Áp dụng cho phụ đề Cổ điển (vẽ canvas) và các kiểu mới (HTML). Tiêu đề và chữ trong mẫu đồ họa cũng tránh để một chữ cuối đứng riêng.
- **Chữ nhỏ trên nền video sáng khó đọc** (tên người trong Ô chat, nhãn và số của Vòng phần trăm, dòng phụ của Tiêu đề lớn, Tiêu đề nhiều kiểu chữ). Đã thêm bóng đổ mềm; Vòng phần trăm có thêm vầng tối nhẹ sau số.
- **Cửa sổ app tràn quá thanh tác vụ** trên laptop đặt 125–150 %. Cửa sổ giờ mở vừa vùng làm việc của màn hình, phóng to nếu màn hình nhỏ hơn 1440×900; cỡ tối thiểu không vượt quá màn hình.

**Xuất nhanh hơn: 30 khung/giây**
- Video gốc trên 30 khung/giây (50, 59,94, 60…) giờ mặc định xuất ở một nửa: 59,94 → 29,97, 60 → 30, 50 → 25. Số khung phải vẽ giảm một nửa, nên đoạn có đồ họa xuất nhanh gần gấp đôi; bitrate tính theo số khung nên file cũng nhẹ đi khoảng một nửa (bản 60 giây 1080p của người dùng nặng quá giới hạn gửi, một phần vì xuất ở 59,94: khoảng 112 MB ở mức Cân bằng, ở 29,97 còn khoảng 56 MB). Đây là giả định của tôi: 30 khung/giây đủ mượt cho TikTok, Reels, Shorts.
- Hộp Xuất video có lựa chọn **"Theo video gốc"** (tối đa 60) cho ai cần chuyển động mượt như gốc. Lựa chọn lưu trong file dự án (`exportSettings.fps`).
- Video gốc từ 30 khung/giây trở xuống giữ nguyên như trước.

**Phụ đề "Chữ đuổi"**
- Kiểu phụ đề thứ 5: **nói đến đâu chữ hiện đến đó**. Mỗi từ hiện đúng lúc được nói (mờ dần + trượt nhẹ lên). Một ô màu nhấn chạy theo, nằm dưới từ đang nói: trượt nhanh sang từ kế tiếp trên cùng dòng, nhảy thẳng khi sang dòng mới. Từ đang nói đổi sang chữ tối hoặc trắng tùy màu ô, để luôn đọc rõ. Từ đã nói trở lại màu chữ thường.
- Thời điểm từng từ lấy từ bản ghi lời nói (ElevenLabs). Nếu đã sửa chữ trong dòng phụ đề, thời điểm được chia đều theo độ dài từ.
- Chọn màu ô và font như các kiểu mới khác. Bản web xem trước được; file xuất trên web dùng kiểu Cổ điển (giống các kiểu HTML khác).

**5 bộ phong cách mới** (tổng 7 bộ, ở đầu tab Đồ họa)
- **Trắng – Xanh y tế**: thẻ trắng, xanh dương + xanh ngọc, tiêu đề Lexend, phụ đề Chữ đuổi ô xanh, chuyển cảnh hòa tan. Hợp nội dung bệnh viện, tư vấn sức khỏe.
- **Hồng pastel**: hồng phấn + tím oải hương, bo tròn nhiều, Quicksand / Nunito, phụ đề Karaoke hồng. Hợp mẹ và bé, làm đẹp.
- **Neon tím**: nền tím than, xanh lơ + hồng sen, Chakra Petch, phụ đề Chữ đuổi ô hồng, chuyển cảnh phóng to. Hợp công nghệ, mẹo app.
- **Xanh lá tươi**: xanh lá non + vàng nắng, Montserrat đậm, phụ đề Đánh dấu xanh. Hợp dinh dưỡng, lối sống khỏe.
- **Đỏ tin tức**: đỏ + trắng + vàng, Oswald, góc vuông, phụ đề Cổ điển hộp đỏ (xuất được cả trên web), chuyển cảnh lia nhanh. Hợp tin nhanh, cảnh báo.
- Mỗi bộ có danh sách mẫu gợi ý riêng. Màu đã kiểm tra tương phản: chữ tối trên màu nhấn ≥ 4,5:1, chữ trên thẻ ≥ 7:1.

**Kiểm thử**
- Unit test mới `tests/unit/c8.test.ts` (12 bài: tránh mặt, khung/giây xuất, cửa sổ vừa màn hình, phụ đề chia dòng đều và thu chữ); `graphicsC.test.ts` kiểm 7 bộ phong cách (mẫu gợi ý có thật, tương phản màu, font có trong thư viện). Tổng 243/243 đạt.
- E2E mới `tests/e2e/g13-v24c2.spec.ts` (4 bài: Chữ đuổi, Tránh mặt, lựa chọn khung/giây, 5 bộ mới). Tổng 47/47 đạt.
- Smoke Electron giai đoạn C thêm cảnh thứ 3 "Trắng – Xanh y tế" (phụ đề Chữ đuổi, 4 đồ họa, chuyển cảnh hòa tan), so 1:1 xem trước với file xuất ở 4 khung: sai số trung bình 0,46–1,47 trên 255, không lệch. Kiểm nhận diện mặt trong app đóng gói. Tổng 38/38 đạt. Smoke đồ họa giai đoạn B 12/12, smoke gốc và 2.4 A 19/19 đạt.
- Ảnh chụp mới `docs/screenshots/27-phu-de-chu-duoi.png`, `28-bo-phong-cach-y-te.png`.

## 2.4 — giai đoạn D: Âm thanh — hạ nhạc khi có giọng, tiếng hiệu ứng, hòa âm ở điểm cắt (package.json vẫn 2.4.0)

**Hạ nhạc khi có giọng (ducking)**
- Nhạc ở làn Âm thanh thêm tự nhỏ đi khi trong video có người nói, hết nói thì to lại. Nhạc thêm mới bật sẵn; bật / tắt theo từng đoạn.
- Tham số (tab Âm thanh khi chọn đoạn nhạc): mức hạ (mặc định −12 dB), ngưỡng giọng (−40 dBFS), thời gian xuống / lên (0,15 / 0,5 giây), giữ hạ qua khoảng nghỉ ngắn hơn 0,35 giây. Nhạc bắt đầu xuống trước khi có giọng để lời đầu câu không bị lấp.
- Lời thuyết minh tải lên: đánh dấu **Đây là giọng đọc** để nhạc cũng nhỏ đi khi nó phát.
- Một hàm thuần (`src/core/duck.ts`) tính đường âm lượng; xem trước dùng GainNode theo đường đó, file xuất dùng đúng đường đó. Đường vàng trên đoạn nhạc ở timeline cho thấy mức nhạc.

**Tiếng hiệu ứng tạo bằng thuật toán**
- 10 loại: whoosh, swoosh lên, swoosh xuống, pop, click, tick, gõ phím, ding, tiền, lấp lánh. Mỗi loại có biến thể (seed 1–9999), độ dài và độ sáng (trầm / cao).
- Tạo bằng mã TypeScript (`src/audio/sfxSynth.ts`: nhiễu lọc quét, sóng sin tắt dần, bộ lọc biquad), tất định: cùng thông số ra cùng từng mẫu âm thanh. Một hàm (`sfxClipSamples`) cho nghe thử, xem trước và file xuất. Không dùng file tiếng của ai.
- Thư viện **Tiếng hiệu ứng** ở tab Âm thanh cột trái: nghe thử, đổi biến thể, kéo thả lên timeline hoặc bấm + để thêm ở kim phát.
- Làn **Tiếng hiệu ứng** riêng, nhiều hàng: dời, cắt mép, nhóm, tắt tiếng cả làn; dạng sóng vẽ trên từng tiếng. Cột Thuộc tính đổi loại, biến thể, độ dài, độ sáng, âm lượng.
- 34 mẫu đồ họa có trường `"sfx"` trong `meta.json` (tiếng lúc hiện ra, và lúc ẩn đi với 7 mẫu). Tiếng được đặt sao cho điểm "chạm" (đỉnh whoosh, tiếng pop) trùng lúc hoạt ảnh vào gần xong.
- **Tự gắn tiếng hiệu ứng** (mặc định tắt) và **Gắn tiếng cho mọi đồ họa** (một bước hoàn tác). Tiếng tự gắn đi theo đồ họa khi kéo, cắt, tách và bị xóa cùng đồ họa; **Tách khỏi đồ họa** để giữ riêng.
- 4 bộ tiếng: Chuẩn, Pop + whoosh, Tin tức mạnh, Nhẹ nhàng. Bộ phong cách Đen – Vàng (Pop + whoosh), Đỏ tin tức (Tin tức mạnh), Trắng – Xanh y tế (Nhẹ nhàng) có bộ tiếng riêng và gợi ý bật khi áp dụng.
- **Tiếng của bạn**: nhập .wav / .mp3 / .m4a (tối đa 30 giây, 20 MB), giữ trong app trên máy (IndexedDB, khóa SHA-256). Dự án chỉ ghi mã và tên; mở dự án mà máy thiếu file thì app báo.

**Hòa âm ở điểm cắt**
- Hòa âm cân công suất 16 ms (chỉnh 0–40 ms) ở mỗi điểm cắt của âm thanh gốc thay cho fade 5 ms, ở cả xem trước và file xuất. Đoạn trước đọc tiếp từ file nguồn sau điểm cắt và nhỏ dần, đoạn sau to dần; không đoạn nào bị dời nên không lệch khẩu hình.
- Đoạn vừa tách (liền nhau trong nguồn) phát liền một mạch, không còn chỗ hụt 10 ms ở chỗ tách.

**Xuất bản Windows**
- Chuẩn hóa −14 LUFS: sau khi mã hóa, đo lại đỉnh thật; vượt −1 dBTP thì mã hóa lại thấp hơn vừa đủ. Thông báo sau khi xuất ghi độ to trước / sau và đỉnh.
- Đã kiểm lại chuẩn hóa và lọc ồn khi file có nhạc hạ theo giọng và tiếng hiệu ứng: −14,0 LUFS, nhạc dưới giọng vẫn thấp hơn 12 dB.

**Dự án**
- Schema dự án v8: làn `sfx`, trường `audio` (hạ nhạc, hòa âm, tự gắn tiếng), `duck` / `voice` trên đoạn nhạc. Đọc được v1–v7.

**Hướng dẫn sử dụng (nút i)**
- Trang mới "Hạ nhạc khi có giọng, tiếng hiệu ứng"; trang Âm thanh thêm "Hòa âm ở điểm cắt"; trang Xuất video ghi giới hạn đỉnh −1 dBTP; danh sách làn ở trang Timeline có làn Tiếng hiệu ứng và Đồ họa.
- Nội dung trang dùng hết chiều cao hộp thoại. Trước đây nội dung bị giới hạn 60 % chiều cao màn hình nên có thanh cuộn dù bên dưới còn trống. Nay chỉ trang dài hơn khung mới cuộn.

**Kiểm thử**
- Unit test mới: `sfxSynth.test.ts` (13 bài: độ dài, đỉnh, DC, tất định theo seed, tâm phổ whoosh quét đúng chiều, độ sáng), `sfxSets.test.ts` (34 mẫu có "sfx" hợp lệ, thời điểm tiếng theo hoạt ảnh, bộ tiếng, gắn tiếng), `sfxMix.test.ts` (bộ trộn khớp từng mẫu với hàm tạo tiếng), `duck.test.ts` (17 bài: mức hạ, thời gian xuống / lên, giữ qua khoảng nghỉ, không hạ khi không có giọng, đọc / ghi schema v8 và file v7), `xfade.test.ts` (10 bài: cân công suất, tay cầm, tốc độ, gộp đoạn tách, khoảng trống), `toolsCore.test.ts` thêm đỉnh thật với FFmpeg thật. Tổng 298/298 đạt.
- E2E mới `tests/e2e/g14-v24d.spec.ts` (4 bài, đo file xuất bằng ffmpeg): hạ nhạc (xem trước = file xuất), thư viện tiếng hiệu ứng và tự gắn theo đồ họa, tiếng hiệu ứng xem trước = file xuất (dạng sóng, mức) và tiếng của người dùng, hòa âm ở điểm cắt. Tổng 51/51 đạt.
- Smoke Electron mới `tests/electron-smoke-audio.cjs` (10/10): xuất có nhạc hạ theo giọng + tiếng hiệu ứng + chuẩn hóa + lọc ồn, đo bằng ffmpeg.
- Sửa hạ tầng test: phép gán `__pcgx.actions.lastExport = null` không có tác dụng (module namespace), nên khi một trang xuất hai lần, lần sau không được đợi. Thêm `resetLastExport()`; mọi E2E và smoke dùng hàm này.

## 2.4 — giai đoạn E: AI đạo diễn đồ họa, kế hoạch đồ họa, AI học phong cách v3 (package.json vẫn 2.4.0)

**Việc 0: 6 điều chỉnh sau thử nghiệm giai đoạn D**
- Tỉ lệ khung: thứ tự Gốc, 4:3, 3:4, 16:9, 9:16, Tự do. **Gốc** (giữ tỉ lệ video) là mặc định của dự án mới. Chuyển Short trên video ngang đang ở Gốc thì app tự đổi sang 9:16.
- Timeline kiểu CapCut: làn Video, Khung và Âm thanh gốc ghim dưới cùng; các làn khác xếp phía trên (Phụ đề, Đồ họa, Ảnh, Video phủ, Tiếng hiệu ứng, Âm thanh thêm). Mỗi làn có ổ khóa: làn khóa không chọn, kéo, sửa, xóa, thả được. Thông báo dời lên góc trên phải.
- Nút "i" hướng dẫn: nền đỏ, chữ to.
- "AI học phong cách" chuyển vào tab AI short video và AI edit Video, bỏ "Nhịp cắt". Phong cách đã học lưu trong dự án. Các mục đã tích (zoom, chuyển cảnh, rung, phụ đề, B-roll, nhạc) tự áp ngay sau "Chuyển Short bằng AI", "Chuyển Short thủ công" và "Tối ưu video có thoại bằng AI", cùng một bước Hoàn tác.
- Phụ đề trên khung xem trước: bấm để chọn, kéo để dời (hút về giữa), kéo góc để đổi cỡ. Thêm `style.posX`; xem trước, worker xuất và runtime HTML dùng chung một cách tính khối chữ.
- Tab Âm thanh (bản Windows) có "Chuẩn hóa âm lượng −14 LUFS" và "Lọc ồn giọng nói". FFmpeg tạo bản sao video có âm thanh đã xử lý (hình chép nguyên), dùng cho cả xem trước và file xuất, nên nghe trước được. Xuất xong có hộp thoại "Mở thư mục chứa file" / "Về màn hình dựng" (tắt được trong Cài đặt).
- Sửa lỗi: âm thanh đều (LRA đo được = 0) làm loudnorm của FFmpeg chuyển sang chế độ động, vì FFmpeg hiểu `measured_LRA=0` là "chưa đo". Nay kẹp ≥ 0,1.

**Kế hoạch đồ họa `.graphics.json`**
- File liệt kê từng đồ họa: mẫu, kiểu, thời điểm theo giây hoặc theo số thứ tự từ, tham số chữ, từ nhấn, vị trí, bố cục, tiếng hiệu ứng, phóng to. Định dạng mô tả trong `docs/timeline-schema.md`, để nhờ Claude (chat) viết rồi nhập vào app.
- Nút **Xuất kế hoạch đồ họa** / **Nhập kế hoạch đồ họa** ở tab Đồ họa. Khi nhập, app hỏi **Thay toàn bộ** hay **Thêm vào**.
- Bộ kiểm tra / kẹp (`src/graphics/plan.ts`):
  - mẫu và kiểu phải có thật; tham số theo schema của mẫu;
  - chữ ≤ 48 ký tự, chữ định dạng ≤ 90, danh sách ≤ 6 dòng;
  - thời gian 0,8–8 giây và nằm trong video;
  - mật độ Ít / Vừa / Dày (số đồ họa mỗi cửa sổ 60 giây, khoảng cách tối thiểu);
  - không chồng quá số lớp, bố cục không chồng nhau, tránh che mặt.

  Mục sai được bỏ hoặc chỉnh lại, kèm lý do từng mục. File phong cách, file dự án hay file của bản mới hơn được báo rõ.
- Một lần nhập là một bước Hoàn tác, gồm cả tiếng hiệu ứng của đồ họa. Schema dự án v9 thêm `GraphicClip.auto = "ai"` (không bắt buộc).

**AI đạo diễn đồ họa** (tab AI edit Video)
- AI đọc lời nói của phần đã dựng (bản chép lời có mốc từng từ, hoặc phụ đề) cùng danh mục 34 mẫu, bộ phong cách và ảnh / video trong thư viện. Kết quả trả về là kế hoạch đồ họa: tiêu đề hook ở đầu video, thẻ ý chính, số liệu, danh sách, phóng to theo từ nhấn, từ nhấn trong phụ đề, tiếng hiệu ứng.
- Kế hoạch đi qua đúng bộ kiểm tra / kẹp của file `.graphics.json`. Mật độ Ít (3/phút), Vừa (6/phút), Dày (10/phút).
- Chạy lại chỉ thay đồ họa do AI đặt; đồ họa tự thêm giữ nguyên. Có nút **Bỏ bản nháp AI**. Đổi bộ phong cách, đồ họa, tiếng và từ nhấn nằm trong một bước Hoàn tác.
- Chưa có lời nói thì app đề nghị tạo phụ đề trước. Báo cáo ghi số đồ họa, số lần phóng to, số tiếng, số từ nhấn, các mục bị bỏ, model và thời gian.
- Lớp nhà cung cấp (`src/ai/director.ts`): Gemini (có thử lại, model dự phòng) và provider giả lập cho `?mockAI=1`; thêm nhà cung cấp khác (Claude API) sau này chỉ cần viết một provider theo cùng giao diện và chọn nó trong Cài đặt.
- Nút có chữ dài ("Tạo bản nháp đồ họa bằng AI", "Áp dụng + AI đạo diễn đồ họa") tự xuống dòng và cao theo chữ khi cột trái hẹp hoặc màn hình phóng to 125–150 %, không bị cắt chữ.

**AI học phong cách v3 → bộ phong cách**
- App xem 16 khung hình của video mẫu (trước là 10). Một lần gọi Gemini đọc thêm:
  - khung nào có đồ họa, giống mẫu nào, bố cục gì;
  - màu theo vai trò;
  - kiểu chữ tiêu đề / chữ thường;
  - kiểu phụ đề gần nhất;
  - độ bo góc.
- Màu **đo được**: gom cụm màu (OKLab, k-means) trên các khung có đồ họa. Màu AI gọi tên được thay bằng đúng mã của cụm đo được gần nhất.
- Font gần nhất trong 25 font của app; preset phụ đề gần nhất.
- Tần suất từng mẫu, bố cục hay dùng, mật độ đồ họa mỗi phút. Tiếng hiệu ứng ngắn đo từ mức âm (ước lượng).
- Bộ có sẵn gần nhất kèm % giống: bộ học được lấy thêm mẫu ưu tiên và bộ tiếng từ bộ này.
- Lưu `.style.json` **version 3** (trường `kit`); vẫn mở được file v1, v2. Bộ phong cách hỏng thì bỏ qua và báo; file của bản mới hơn bị từ chối.
- Bộ "Học: <tên>" có trong danh sách bộ ở tab Đồ họa và ở AI đạo diễn đồ họa. Hai cách áp dụng:
  - **Áp dụng bộ phong cách**: đổi theme, kiểu phụ đề, chuyển cảnh theo video mẫu. Video mẫu có tiếng hiệu ứng thì bật luôn "Tự gắn tiếng hiệu ứng".
  - **Áp dụng + AI đạo diễn đồ họa**: áp bộ, rồi AI đặt đồ họa theo mẫu hay dùng và mật độ học được. Cả hai là một bước Hoàn tác.

**Hướng dẫn sử dụng (nút i)**
- Trang mới "AI đạo diễn đồ họa và kế hoạch đồ họa"; viết lại trang "AI học phong cách" (trong tab AI, bộ phong cách học được).
- Cập nhật các trang:
  - Bắt đầu: tỉ lệ Gốc;
  - Timeline: làn ghim dưới cùng, khóa làn;
  - Âm thanh: bản sao đã chuẩn hóa / lọc ồn;
  - Phụ đề: kéo, đổi cỡ trên khung xem trước;
  - Bộ phong cách: bộ "Học: …";
  - Xuất video: hộp thoại xuất xong.

**Kiểm thử**
- Unit test mới:
  - `plan.test.ts` (19 bài): kiểm tra / kẹp kế hoạch, mật độ, cửa sổ 60 giây, tránh mặt, đọc / ghi `.graphics.json`;
  - `director.test.ts` (7 bài): danh mục, lời nói, schema, câu trả lời AI, provider giả lập, yêu cầu gửi Gemini qua fetch giả;
  - `styleKit.test.ts` (19 bài): gom cụm màu, vai trò màu, font, preset, mật độ, tiếng hiệu ứng, bộ phong cách, `.style.json` v1 / v2 / v3.
- E2E mới `tests/e2e/g16-v24e.spec.ts` (3 bài): xuất / nhập kế hoạch khứ hồi và một lần Hoàn tác; AI đạo diễn giả lập (video 3 phút + Kem – Cam Serif → bản nháp dày dưới 2 phút); học phong cách v3 từ video thử `kit_ref.mp4` (bộ gần Kem – Cam Serif 97 %), lưu / mở lại v3, áp dụng + đạo diễn, một lần Hoàn tác.
- Fixture mới `kit_ref.mp4` (video tổng hợp màu kem / cam / bạc hà, có tiếng pop), tạo bằng `npm run gen:fixtures`.
- Tổng cuối giai đoạn: typecheck sạch (web + Electron); unit 356/356 (34 file); E2E 60/60; 5 smoke Electron đạt (gốc, 2.4 A 19/19, âm thanh 16/16, đồ họa B 12/12, giai đoạn C 38/38). Chưa thử với Gemini thật (không có key) và chưa thử trên 2 video mẫu thật (không được đính kèm).

## 2.4 — AI edit Video có duyệt: Bước 1 đề xuất → Kịch bản duyệt → Bước 2 cắt (package.json vẫn 2.4.0)

**AI edit Video, mặc định 2 bước có cổng duyệt** (tab AI edit Video, mục "Cách làm"; `src/state/reviewActions.ts`, lõi thuần `src/core/reviewScript.ts`)
- **Bước 1: Chép lời + AI đề xuất**: chép lời (ElevenLabs; dùng lại bản chép lời đã có), luật tự động + Gemini đề xuất chỗ cắt, tìm **tiếng nói không có chữ** theo mức âm thanh (`findUntranscribedSpeech`: ừm / ờ mà bản chép lời bỏ sót, ≥ 0,15 giây, chỉnh được). Timeline **không đổi**; kết quả là **Kịch bản duyệt**.
- **Kịch bản duyệt** (định dạng theo bản tóm tắt mẫu: tiêu đề, `[ĐOẠN n – tiêu đề | Nguồn: mm:ss.cc - mm:ss.cc]`, khối `[CẮT BỎ – lý do | Nguồn: … | n s]` kèm câu bị bỏ):
  - lời giữ lại theo từng câu trong đoạn;
  - chỗ cắt nhỏ đánh dấu ngay trong câu: `[-ừm-]`, `[-…0,8s-]` (khoảng lặng); tiếng nói không có chữ `{ừm? 0,3s}`;
  - sửa trực tiếp: bỏ `[- -]` để giữ, xóa chữ để cắt thêm, sửa chữ chỉ đổi phụ đề, xóa `{ừm?}` để cắt, `[CẮT BỎ` → `[GIỮ` lấy lại cả khối, sửa mốc Nguồn để nới / thu;
  - **Tải .txt** (UTF-8, LF như file mẫu), **Mở .txt…** (kiểm tra đúng là Kịch bản duyệt, cảnh báo khi là của video khác), **Khôi phục bản AI đề xuất**;
  - bản đang sửa lưu cùng dự án (`review` trong file dự án, phiên tự lưu), ngoài lịch sử Hoàn tác; dự án cũ mở bình thường (không đổi schema).
- **Bước 2: Duyệt và cắt**: đọc kịch bản đã duyệt, căn theo mốc từng từ (so khớp chuỗi + độ giống chữ; "à" sát chữ cắt giữa hai từ bên cạnh), dời điểm cắt vào chỗ lặng nhất (`refineCuts`, không cắt vào tiếng nói không có chữ được giữ), cắt, làm mượt, tạo lại phụ đề theo lời giữ lại, áp phong cách đã học — **một bước Hoàn tác**. Hộp xác nhận ghi số chỗ cắt, số giây bớt, chỗ AI đề xuất được giữ, từ cắt thêm, chữ sửa, tiếng không có chữ bị cắt. Chữ sửa ghi vào bản chép lời. Timeline đổi sau Bước 1 thì hỏi trước; Bước 2 chạy lại ngay sau Bước 2 thì thay lần cắt trước.
- **Rà từ đệm còn sót**: từ đệm (ừm, ờ…; "à, ạ, thì, là" là "có thể là từ đệm", không tích sẵn) và tiếng nói không có chữ trong lời giữ lại; **Nghe** thử, tích để cắt, "dài từ … giây" + **Tìm lại**. Trước khi cắt (trong Kịch bản duyệt): đánh dấu `[-…-]` trong bản duyệt. Sau khi cắt (nút dưới tab): cắt thẳng trên timeline, một bước Hoàn tác.
- **Cắt luôn, không duyệt**: chế độ cũ, vẫn chọn được (`runSpeechCleanup`; phần chép lời / đo âm / luật / Gemini nay dùng chung `analyzeSpeech`).
- ElevenLabs: gửi rõ `no_verbatim=false` (giữ từ đệm); tra tài liệu: không có tham số buộc ghi mọi từ đệm, `keyterms` tốn thêm 20 % nên không dùng (KNOWN_ISSUES mục 18).
- Lời dặn Gemini: báo riêng từng tiếng đệm (cả "à, ạ, thì, là" khi chỉ để ngập ngừng), đúng mốc của chính từ đó.

**Phụ đề SRT chỉ là đầu ra, 2 loại ghi rõ trong tên file và hộp thoại**
- **Xuất .srt** hỏi: *SRT sau cắt (giờ video đã dựng, để đăng)* → `<tên>_SRT-sau-cat_gio-video-da-dung.srt`; *SRT bản duyệt (giờ video gốc)* → `<tên>_SRT-ban-duyet_gio-video-goc.srt` (phụ đề đổi về giờ video quay gốc). Kịch bản duyệt có nút xuất SRT bản duyệt trước khi cắt.
- Định dạng như file mẫu: UTF-8 không BOM, xuống dòng **LF** (trước là CRLF).
- **Nhập .srt** trên timeline đã cắt hỏi file tính giờ theo video gốc hay video đã dựng; giờ gốc thì từng dòng dời tới chỗ câu đó nằm trên timeline, dòng thuộc phần đã cắt bị bỏ. Tên file có "gio-video-goc" thì chọn sẵn giờ gốc.
- Sửa lỗi đổi giờ đã dựng → giờ gốc: dòng bắt đầu đúng tại điểm cắt bị gán về cuối đoạn trước (nay bắt đầu thuộc đoạn sau, kết thúc thuộc đoạn trước, dung sai 10 ms).

**Hướng dẫn sử dụng (nút i)**: viết lại trang "AI edit Video (duyệt rồi cắt video có thoại)": cách làm, Bước 1, Kịch bản duyệt, Rà từ đệm, Bước 2, hai loại SRT, cắt luôn.

**Kiểm thử**
- Unit mới `reviewScript.test.ts` (19 bài): bản đề xuất (lời theo đoạn, dấu cắt trong câu, khối [CẮT BỎ]), đọc lại bản chưa sửa đúng danh sách cắt, các kiểu sửa, "à" sát chữ, giữ khoảng lặng, [GIỮ], nới mốc Nguồn, Rà từ đệm đánh dấu trong bản duyệt, đọc dấu trong câu, lỗi định dạng, kiểu tomtat1 "[CẮT BỎ …: mm:ss - mm:ss]", chữ gõ sai nhiều từ, tiếng nói không có chữ (và ồn nền không bị tính), đổi giờ gốc ↔ giờ đã dựng (cả dòng ngay tại điểm cắt), Bước 2 đầy đủ bằng hàm thuần (SRT sau cắt lệch ≤ 0,1 s), lưu / đọc Kịch bản duyệt trong file dự án.
- Unit mới `elevenlabsRequest.test.ts`: yêu cầu gửi ElevenLabs có `no_verbatim=false`, mốc theo từ, `scribe_v2`.
- E2E mới `tests/e2e/g17-review.spec.ts` (3 bài, `?mockAI=1&mockEnergy=1&mockSpeech=review`): Bước 1 không đổi timeline → sửa → Rà từ đệm → Bước 2 → "à" và "ừm" không còn trong video lẫn phụ đề → SRT sau cắt lệch ≤ 0,1 s, SRT bản duyệt theo giờ gốc → nhập SRT giờ gốc → một Hoàn tác về đúng trước Bước 2 → Bước 2 lại cắt y hệt; đóng / mở lại giữ bản sửa, mở lại .txt, bỏ [- -] để giữ; Cắt luôn rồi Rà từ đệm sau cắt (ngưỡng chỉnh được, một Hoàn tác).
- E2E cũ chỉnh theo mặc định mới: các bài "Tối ưu video có thoại" chọn "Cắt luôn, không duyệt" trước; `g6` xuất SRT chọn loại "sau cắt", kiểm tra LF và tên file.
- Fixture mới `speech_review.mp4` (tiếng 200 Hz trên từng từ của bản chép lời giả, một tiếng 150 Hz nhỏ hơn làm "ừm" không có chữ), tạo bằng `npm run gen:fixtures`.
- Kết quả: typecheck đạt; unit 376/376 (36 file); E2E 63/63; SRT sau cắt lệch ≤ 0,001 s so với mốc từ; 5 smoke Electron đạt (gốc, 2.4 A 19/19, âm thanh 16/16, đồ họa B 12/12, giai đoạn C 38/38).
