# Công thức phong cách `.style.json` (version 2, từ 2.3.8)

File do nút **AI học phong cách** tạo. Chỉ chứa số liệu đo được và mô tả cách dựng của video mẫu; **không** chứa hình, chữ, lời thoại hay âm thanh của video gốc.

| Trường | Nội dung |
|---|---|
| `kind`, `version` | `"style-formula"`, `2` (2.3.8; file `1` của 2.3.6 vẫn mở được, chỉ thiếu `transitions`, `zoomIns`/`zoomOuts`, `boxColor`) |
| `name`, `createdAt` | Tên do người dùng đặt (cũng là tên file), thời điểm tạo |
| `source` | `type` (`youtube` / `file`), `label` (link hoặc tên file), `duration`, `analysedSeconds` (tối đa 600), `width`, `height`, `fps` |
| `pacing` | `shots`, `avgShot`, `medianShot`, `minShot`, `maxShot` (giây), `cutsPerMinute`, `shortShare` (tỉ lệ cảnh < 2 giây), `rhythm` (đều / thất thường / nhanh dần / chậm dần) |
| `hook` | Phần 3 giây đầu: `cuts`, `motion` (cao / vừa / thấp), `louderDb`, `speechAtStart`, `faceAtStart`, `zoomInHook`, `description` (AI, nếu có) |
| `subtitles` | `found`, `position` (trên / giữa / dưới), `posY` (0..1), `sizePct` (chiều cao chữ / chiều cao khung), `color` (màu chữ), `outline`, `outlineColor`, `box`, `boxColor` *(2.3.8, màu nền sau chữ)*, `wordsPerLine`, `linesPerCue`, `uppercase`, `emphasis`, `emphasisColor`, `fontStyle`, `animation` — đọc bằng AI (Gemini) từ ~10 khung hình; không có key thì `found: false` |
| `motion` | `punchIns` (zoom giật khi cắt), `smoothZooms` (zoom chậm), `zoomIns` / `zoomOuts` *(2.3.8, phóng vào / thu ra)*, `shakes` (đoạn rung), `zoomsPerMinute`, `shakesPerMinute`, `zoomInterval` (giây) |
| `transitions` *(2.3.8)* | `checked` (số điểm cắt đã xem, tối đa 30), `counts` (`cut`, `dissolve`, `fade`, `flash`, `blur`, `zoom`, `whip`), `main` (kiểu chuyển cảnh mềm hay dùng nhất hoặc `null`), `share` (tỉ lệ điểm cắt có chuyển cảnh mềm), `avgDur` (giây) |
| `broll` | `applicable` (video dạng người nói trước máy), `count`, `share` (tỉ lệ thời lượng), `avgLength`, `interval` (giây giữa hai lần chèn), `description` (AI) |
| `music` | `present`, `belowVoiceDb` (nhạc thấp hơn giọng bao nhiêu dB), `relative` (0..1), `loudness`, `description` |
| `tips` | Gợi ý ngắn (từ số liệu + AI) |
| `aiReader` | `"Gemini"`, `"provider giả lập"` hoặc `null` (chỉ số liệu) |

Cách đo (tóm tắt): cảnh và khuôn mặt dùng lại bộ phân tích của app (chuyển cảnh theo histogram màu, MediaPipe BlazeFace); zoom/rung so từng cặp khung hình 4 lần/giây ở cỡ 128 px (tìm phóng 0,8–1,25 kết hợp dịch ±6 px; chỉ tính là zoom khi giải thích cả khung tốt hơn hẳn phép dịch, ở ít nhất 3/4 góc khung); nhạc nền ước lượng từ mức âm giữa các câu nói (bách phân vị 15 %) so với giọng (bách phân vị 90 %); B-roll = cảnh gần như không có mặt người trong video mà phần lớn thời gian có mặt người.

**Đo kiểu chuyển cảnh (2.3.8)**: quanh mỗi điểm cắt (tối đa 30, rải đều), app lấy 19 khung trong ±0,6 giây (15 khung/giây, ảnh xám 128 px) rồi xét theo thứ tự:
- **lóe sáng**: có khung sáng hơn hẳn cả hai bên;
- **mờ qua đen**: có khung tối hẳn;
- **hòa trộn**: ≥ 2 khung giữa là pha trộn tuyến tính của khung trước và khung sau, tỉ lệ pha tăng dần;
- **lướt nhanh / zoom / làm mờ**: ≥ 2 khung mờ hẳn (độ nét Laplacian < 50 % hai bên), phân biệt bằng dịch ngang lớn hoặc đổi tỉ lệ giữa các khung mờ;
- **zoom** không mờ: ≥ 3 cặp khung đổi tỉ lệ ≥ 2,5 %;
- còn lại là **cắt thẳng**.

**Áp dụng vào dự án (2.3.8)**: xem `src/core/styleApply.ts`.
- **Nhịp cắt**: chia đoạn dài ở khoảng ngắt giữa hai từ (ưu tiên cuối câu) gần độ dài cảnh trung vị, phần xen kẽ phóng 112 %.
- **Zoom**: bổ sung tới đủ số lần mỗi phút; tỉ lệ zoom giật / zoom chậm và hướng phóng vào / thu ra theo video mẫu.
- **Chuyển cảnh**: `main` đặt ở `share` điểm cắt, rải đều, dài `avgDur`.
- **Rung**: biên độ 0,6 %.
- **Phụ đề**: `sizePct` quy đổi theo cạnh ngắn của khung mẫu sang cạnh ngắn của khung đầu ra; kiểm tra tương phản chữ / nền / viền; chia lại dòng theo `wordsPerLine` × `linesPerCue`.
- **B-roll**: ảnh thư viện phủ toàn khung, dài `avgLength`, cách nhau `interval`.
- **Nhạc nền**: file âm thanh đầu tiên của thư viện ở `relative` âm lượng.

Phần đã thêm được đánh dấu (`auto: "style"`, mã `sb_` / `sm_`) để lần áp dụng sau thay thế.
