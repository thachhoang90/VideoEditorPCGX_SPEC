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
