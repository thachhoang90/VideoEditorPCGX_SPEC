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
