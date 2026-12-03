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
