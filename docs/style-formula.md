# Công thức phong cách `.style.json` (version 3, từ 2.4 E)

File do nút **AI học phong cách** tạo. Chỉ chứa số liệu đo được và mô tả cách dựng của video mẫu; **không** chứa hình, chữ, lời thoại hay âm thanh của video gốc.

| Trường | Nội dung |
|---|---|
| `kind`, `version` | `"style-formula"`, `3` (2.4 E, thêm `kit`). File `2` (2.3.8) và `1` (2.3.6, thiếu `transitions`, `zoomIns`/`zoomOuts`, `boxColor`) vẫn mở được, chỉ không có bộ phong cách. File phiên bản lớn hơn 3 bị từ chối kèm lời nhắc cập nhật app |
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
| `kit` *(2.4 E, version 3)* | Bộ phong cách học được, xem bảng dưới. Trường hỏng (màu sai dạng, thiếu font) thì app bỏ cả `kit` khi mở và báo; số ngoài khoảng bị kẹp |

## Bộ phong cách `kit` (version 3)

| Trường | Nội dung |
|---|---|
| `palette` | Tối đa 8 cụm màu đo được `{ hex, share }` (share = tỉ lệ điểm ảnh), nhiều nhất trước |
| `colors` | Màu của bộ theo vai trò: `bg` (nền đồ họa phủ kín), `bg2`, `card` (thẻ), `cardText` (chữ trên thẻ), `text` (chữ đặt trên video), `accent`, `accent2`, `primary`, `muted` — đều `#RRGGBB` |
| `snapped` | Vai trò mà AI gọi tên màu và app đã thay bằng đúng mã của cụm đo được gần nhất |
| `fonts` | `title`, `body` (một trong 25 font của app), `titleWeight`, `titleItalic`, `titleNote` / `bodyNote` (mô tả kiểu chữ AI thấy) |
| `subtitlePreset` | `classic` / `highlight` / `serif` / `karaoke` / `follow` |
| `templates` | `{ id, count, share }`: mẫu đồ họa trong danh mục của app mà AI thấy giống, số khung và tỉ lệ trên các khung có đồ họa |
| `layouts` | Tỉ lệ bố cục trên các khung có đồ họa: `none` (thẻ trên video), `blur` (nền video mờ), `split`, `fullscreen`, `punch` (phóng to) |
| `density` | `perMinute` (ước lượng đồ họa/phút), `level` (`low` / `mid` / `high` = Ít / Vừa / Dày), `withGraphics` / `sampled` (số khung có đồ họa / số khung đã xem) |
| `sfx` | `present`, `perMinute`: tiếng hiệu ứng ngắn nghe được (ước lượng) |
| `radius` | Bo góc thẻ (px trên khung rộng 1080) |
| `basedOn` | Bộ có sẵn gần nhất `{ id, name, similarity }` (0..1): mẫu ưu tiên còn thiếu và bộ tiếng lấy từ bộ này |
| `reader` | Ai đọc khung hình cho phần bộ phong cách (`null` = chỉ đo màu) |

Cách học bộ phong cách (`src/graphics/styleKit.ts`):
- App lấy 16 khung (3 khung hook + 13 khung rải đều). Mỗi khung có một bản 512 px gửi AI và một bản 64 px để đo màu. Các bản này chỉ nằm trong bộ nhớ khi phân tích, không lưu.
- **AI đọc khung** (Gemini, cùng lần gọi đọc kiểu phụ đề). Với mỗi khung, AI cho biết có đồ họa dựng thêm không, giống mẫu nào trong danh mục, và bố cục gì. AI cũng đọc màu theo vai trò, kiểu chữ tiêu đề / chữ thường, preset phụ đề gần nhất và độ bo góc.
- **Gom cụm màu**: chỉ dùng các khung có đồ họa (nếu AI đánh dấu được ít nhất 2 khung). App lập histogram 5 bit mỗi kênh, lấy hạt giống ở các ô đông nhất (cách nhau ≥ 0,04 trong không gian OKLab), chạy k-means 10 cụm, gộp các cụm cách nhau < 0,03 và bỏ cụm < 0,5 %.
- Màu AI gọi tên mà cách cụm đo được ≤ 0,1 thì lấy đúng mã màu đo được. Vai trò không ai gọi tên thì app tự chọn:
  - màu nhấn là màu bão hòa dễ thấy nhất;
  - màu nhấn 2 là màu kế tiếp, khác sắc ≥ 35°;
  - bộ sáng: thẻ là màu sáng nhất, nền là màu sáng kế tiếp, chữ trên thẻ là màu tối nhất;
  - bộ tối thì ngược lại.
- **Font**: chọn trong 25 font của app theo loại (không chân / có chân / tiêu đề / viết tay), độ đậm, nghiêng, bo tròn, cô đặc.
- **Mật độ**: số đồ họa/phút ≈ tỉ lệ khung có đồ họa × 60 / 2,8 (một đồ họa hiện khoảng 2,8 giây). Từ 8 trở lên là Dày; từ 4,5 đến dưới 8 là Vừa; dưới 4,5 là Ít.
- **Tiếng hiệu ứng**: app tìm trong mức âm các tiếng ngắn đạt cả 4 điều kiện:
  - tăng ≥ 12 dB trong 40 ms;
  - đủ to;
  - hẹp (≤ 120 ms ở mức đỉnh − 6 dB);
  - giảm ≥ 10 dB trong 0,3 giây.

  Có ít nhất 2 tiếng như vậy và ≥ 1 tiếng/phút thì tính là có tiếng hiệu ứng. Âm tiết lời nói thường dài hơn nên không bị đếm; tiếng "vút" dài thì bị bỏ sót.

**Dùng bộ phong cách**: bộ học được có mã `hoc` trong `styleKit` của dự án; giá trị của nó nằm trong `learnedStyle.formula.kit`.
- **Áp dụng bộ phong cách** chỉ đổi giao diện, giống chọn một bộ có sẵn: đổi theme, kiểu phụ đề, chuyển cảnh ở điểm cắt (dùng đúng kiểu của video mẫu; video mẫu cắt thẳng thì không thêm).
- **Áp dụng + AI đạo diễn đồ họa**: áp bộ, rồi để AI đặt đồ họa với mẫu ưu tiên, mô tả bố cục và mật độ học được. Toàn bộ là một bước Hoàn tác.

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
