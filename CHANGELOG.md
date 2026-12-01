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
