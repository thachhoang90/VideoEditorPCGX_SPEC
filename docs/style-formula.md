# Công thức phong cách `.style.json` (2.3.6)

File do nút **AI học phong cách** tạo. Chỉ chứa số liệu đo được và mô tả cách dựng của video mẫu; **không** chứa hình, chữ, lời thoại hay âm thanh của video gốc.

| Trường | Nội dung |
|---|---|
| `kind`, `version` | `"style-formula"`, `1` |
| `name`, `createdAt` | Tên do người dùng đặt (cũng là tên file), thời điểm tạo |
| `source` | `type` (`youtube` / `file`), `label` (link hoặc tên file), `duration`, `analysedSeconds` (tối đa 600), `width`, `height`, `fps` |
| `pacing` | `shots`, `avgShot`, `medianShot`, `minShot`, `maxShot` (giây), `cutsPerMinute`, `shortShare` (tỉ lệ cảnh < 2 giây), `rhythm` (đều / thất thường / nhanh dần / chậm dần) |
| `hook` | Phần 3 giây đầu: `cuts`, `motion` (cao / vừa / thấp), `louderDb`, `speechAtStart`, `faceAtStart`, `zoomInHook`, `description` (AI, nếu có) |
| `subtitles` | `found`, `position` (trên / giữa / dưới), `posY` (0..1), `sizePct` (chiều cao chữ / chiều cao khung), `color`, `outline`, `outlineColor`, `box`, `wordsPerLine`, `linesPerCue`, `uppercase`, `emphasis`, `emphasisColor`, `fontStyle`, `animation` — đọc bằng AI (Gemini) từ ~10 khung hình; không có key thì `found: false` |
| `motion` | `punchIns` (zoom giật khi cắt), `smoothZooms` (zoom chậm), `shakes` (đoạn rung), `zoomsPerMinute`, `shakesPerMinute`, `zoomInterval` (giây) |
| `broll` | `applicable` (video dạng người nói trước máy), `count`, `share` (tỉ lệ thời lượng), `avgLength`, `interval` (giây giữa hai lần chèn), `description` (AI) |
| `music` | `present`, `belowVoiceDb` (nhạc thấp hơn giọng bao nhiêu dB), `relative` (0..1), `loudness`, `description` |
| `tips` | Gợi ý ngắn (từ số liệu + AI) |
| `aiReader` | `"Gemini"`, `"provider giả lập"` hoặc `null` (chỉ số liệu) |

Cách đo (tóm tắt): cảnh và khuôn mặt dùng lại bộ phân tích của app (chuyển cảnh theo histogram màu, MediaPipe BlazeFace); zoom/rung so từng cặp khung hình 4 lần/giây ở cỡ 128 px (tìm phóng 0,8–1,25 kết hợp dịch ±6 px; chỉ tính là zoom khi giải thích cả khung tốt hơn hẳn phép dịch, ở ít nhất 3/4 góc khung); nhạc nền ước lượng từ mức âm giữa các câu nói (bách phân vị 15 %) so với giọng (bách phân vị 90 %); B-roll = cảnh gần như không có mặt người trong video mà phần lớn thời gian có mặt người.
