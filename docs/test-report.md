# Báo cáo kiểm thử

## Bản 2.3.6 (2026-12-03)

Môi trường như các bản trước: container Linux 4 nhân, không GPU, Node 22, Chromium headless (Playwright 1.63), ffmpeg/ffprobe.

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | **115/115 đạt** (15 file) |
| E2E (Playwright, Chromium) | **27/27 đạt** (3,6 phút) |
| Smoke test Electron đóng gói (Linux) | Đạt: nạp, `media://` Range, safeStorage, mở lại theo đường dẫn, phân tích, xuất 1080×1920 4,01 s có audio, âm thanh tải lên giữ đường dẫn; **AI học phong cách** qua yt-dlp giả lập: nhận công cụ, từ chối link không phải YouTube, tải → phân tích qua `media://` → 5 zoom giật đúng → thư mục tạm đã xóa (còn 0 thư mục `pcgx-style-*`) |

Bài mới:

| Test | Kết quả |
|---|---|
| Unit timeline: Hút dính tắt mặc định, xóa để lại khoảng trống, `locate` trả rỗng trong khoảng trống, bật Hút dính dồn lại; cắt mép / đổi thứ tự / nhân bản theo hai chế độ | Đạt |
| Unit `subtitleSync` (thêm 3): làn tự do (xóa, cắt mép đầu, kéo đoạn, chèn ảnh đẩy đoạn sau), âm thanh kéo lệch thì phụ đề theo tiếng, dòng phụ đề trên khoảng trống giữ nguyên | Đạt |
| Unit `speechCleanup.test.ts` (6): khoảng lặng (giữ 0,15 s quanh lời, cắt đầu/cuối), tiếng đệm "ừm" và "à" đứng riêng, lặp 1–3 từ, câu nói lại / bắt đầu hỏng (giữ lần sau), gộp giữ lý do cụ thể, kéo mốc về mép từ, cắt trong từng đoạn và dồn phần sau (giữ khoảng trống cũ) | Đạt |
| Unit `styleMath.test.ts` (7): ước tính zoom 4 % và dịch 2 px; khối màu chạy trên nền phẳng không bị coi là zoom; phân loại zoom giật / zoom chậm / rung; nhịp cắt; nhạc nền thấp hơn giọng ~18 dB; B-roll trong video người nói; bảng tóm tắt 7 hạng mục; áp dụng kiểu phụ đề | Đạt |
| E2E làn video tự do: kéo đoạn thứ hai sang phải 3 s (khoảng trống 4–7 s), chèn ảnh vào khoảng trống ở 4,5 s (đoạn sau bị đẩy), xuất → ffprobe **11,5 s**; điểm ảnh giữa khung lúc 4,25 s **đen**, lúc 6 s **xanh** (ảnh); bật Hút dính → [0, 4, 7]; Ctrl+Z | Đạt |
| E2E kéo tách âm thanh: kéo đoạn âm thanh gốc +4 s (đoạn có viền nét đứt, tab Âm thanh tự mở), đặt đúng 4 s bằng ô số, xuất 10 s: **0,2–3,7 s im lặng (< −50 dB)**, 5–9 s có tiếng beep (> −30 dB); "Gắn lại với hình" | Đạt |
| E2E nhóm: Ctrl+click đoạn video + ảnh phủ (2 mục, nhiều làn) → Ctrl+G cùng `groupId`; bấm ảnh chọn cả nhóm; kéo ảnh 1 s → đoạn video dịch theo; Ctrl+Shift+G; xóa riêng ảnh | Đạt |
| E2E tab Thuộc tính: chọn đoạn → tab Video; Tỷ lệ 150 % (`zoom 1,5`), Lật ngang, Độ sáng 1,3, Vị trí X = 20 %; chọn âm thanh gốc → tab Âm thanh; tab Phụ đề có Nhập .srt | Đạt |
| E2E Tối ưu video có thoại (provider giả): nút nằm trên "Chuyển Short bằng AI"; Hủy không đổi gì; Xác nhận → hộp gửi dữ liệu ghi ElevenLabs; nhật ký có đủ khoảng lặng, "ừm", lặp từ, "Bài học đầu tiên" (nói lại); còn 7–12 s; phụ đề tạo từ bản chép lời không còn "ừm"; Ctrl+Z khôi phục | Đạt |
| E2E AI học phong cách (file `zoom_12s.mp4`, provider giả): ô link YouTube khóa trên bản web; bảng 7 hạng mục; **4–5 zoom giật** (đúng là 5); lưu `Zoom mỗi 2 giây.style.json` (kind `style-formula`, không có ảnh/base64); áp dụng kiểu phụ đề → `posY 0,72` | Đạt |
| E2E hướng dẫn sử dụng: trang 1/11, Tiếp / Trước, dòng "V2.3.6 by ThachHoang" ở chân hướng dẫn và cuối Cài đặt | Đạt |
| E2E cũ cập nhật theo giao diện mới (bật Hút dính ở bài cần dồn đoạn, mở tab Chuyển Short / Phụ đề trước khi bấm) | Đạt |

Đo thêm: AI học phong cách trên video 3 phút 1080p mất ~50–57 giây trong container (phân tích ~45 s + đo chuyển động); video 12 s mất ~6 s. Trên video tổng hợp khối màu chạy: 0 zoom báo nhầm.

Ảnh chụp mới: `10-toi-uu-video-co-thoai.png`, `11-ai-hoc-phong-cach.png` (toàn bộ ảnh chụp lại theo giao diện 2.3.6). Chưa kiểm thử được: YouTube thật (proxy chặn), ElevenLabs/Gemini thật, `.exe` 2.3.6 trên Windows thật.

---

## Bản 2.2.5 (2026-12-02)

Môi trường như các bản trước: container Linux 4 nhân, không GPU, Node 22, Chromium headless (Playwright 1.63), ffmpeg/ffprobe.

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | **98/98 đạt** (13 file) |
| E2E (Playwright, Chromium) | **20/20 đạt** (3,3 phút); sau bản sửa cuối (kéo ảnh giữa các lớp) chạy lại g6 + g7: 8/8 đạt |
| Smoke test Electron đóng gói (Linux) | Đạt: nạp video không tự phân tích (`autoAnalysis: false`), bấm nút → 5 cảnh, detector CPU; xuất qua IPC 1080×1920, 4,01 s, có audio |

Bài mới:

| Test | Kết quả |
|---|---|
| Unit `subtitleSync.test.ts` (11): phụ đề đi theo khi đổi thứ tự, xóa đoạn trước, cắt mép, đổi tốc độ 2×, tách rồi đảo hai nửa (một dòng thành hai), nhân bản, "Chuyển Short" cắt lại theo nguồn; bỏ phần dư < 0,1 s; không đụng tới phụ đề khi thao tác tự sửa phụ đề, khi đổi video, khi chỉ đổi âm lượng; giữ dòng sau điểm cuối video; khi kéo luôn tính từ trạng thái đầu thao tác | Đạt |
| Unit `imageRows.test.ts` (7): ảnh trùng thời gian tự lên lớp trống gần nhất; giữ lớp được chọn nếu trống; kéo đổi lớp (cả nhóm, chặn trong 0..7); Đưa lên/xuống lớp; kéo mép dừng ở ảnh kề cùng lớp; nhân bản không chồng; mở dự án 1.2.3 tự xếp lớp, dự án 2.2.5 giữ nguyên lớp | Đạt |
| E2E nạp video không tự phân tích (`analysis` rỗng, không có tác vụ, Tiếng nói "Chưa phân tích"); nút "Chạy phân tích video" màu nhấn; Chuyển Short thủ công khi chưa phân tích → hộp hỏi → "Chạy luôn" ra đoạn; chạy rồi dừng phân tích; "Phân tích rồi chạy" rồi dừng → không chạy Short | Đạt |
| E2E Dự án mới: nằm bên phải nút Lưu; có thay đổi → hỏi; Hủy giữ nguyên; Không lưu → nguồn `none`, timeline rỗng, tên "Dự án mới", lịch sử hoàn tác trống; dự án trống thì không hỏi; nạp video tiếp bình thường | Đạt |
| E2E phụ đề đi theo: tách 3 đoạn, nhập .srt 2 dòng → xóa đoạn đầu (dòng lùi 10 s) → đoạn đầu 2× (dòng co lại, dòng sau lùi) → kéo đoạn dài lên trước (dòng theo đoạn: 2–3 s và 161–162 s) → Ctrl+Z khôi phục; nút Tạo phụ đề tự động AI chữ `rgb(34, 211, 197)` | Đạt |
| E2E ảnh nhiều lớp: 2 ảnh cùng thời điểm, cùng vị trí → lớp 0 và 1, làn Ảnh cao thêm; kéo ảnh đỏ lên 2 hàng → lớp 2; "Đưa xuống lớp dưới" (lớp 1 bận → lớp 0), "Đưa lên lớp trên" → lớp 2; xuất 1080×1920 3 giây → điểm ảnh tại tâm ảnh màu **đỏ** (lớp trên đè lớp xanh) | Đạt |
| E2E Tùy chọn AI (provider giả): nút **i** mở popup Phân tích sâu (không đổi ô tích); tích Video không lời → hộp xác nhận **không có ElevenLabs**, ghi "nhánh video không lời"; không tạo bản chép lời; mọi phương án có đoạn tăng dần theo thời gian (không cho đảo thứ tự) | Đạt |
| E2E cũ g2/g3/ảnh chụp chuyển sang bấm "Chạy phân tích video"; nghiệm thu reframe + Chuyển Short thủ công 20 s + xuất 1080×1920 vẫn đạt | Đạt |

Ảnh chụp: toàn bộ `docs/screenshots/` chụp lại theo giao diện 2.2.5, thêm `09-anh-nhieu-lop.png`. Chưa kiểm thử được: gọi ElevenLabs/Gemini thật, chạy `.exe` 2.2.5 trên Windows thật.

---

## Bản 1.2.3 (2026-12-02)

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | **80/80 đạt** (11 file) |
| E2E (Playwright, Chromium) | **15/15 đạt** |
| Smoke test Electron đóng gói (Linux) | Đạt (thêm: nhập âm thanh giữ đường dẫn tuyệt đối) |

Bài mới:

| Test | Kết quả |
|---|---|
| Unit `retry.test.ts`: 503 → thử lại cùng model rồi thành công; 503 liên tục → chuyển model dự phòng; mọi model bận → lỗi quá tải rõ ràng; 400 không phải lỗi schema → không thử lại; đọc `RetryInfo`/`Retry-After` | Đạt |
| Unit `modelV2.test.ts`: tốc độ đổi thời lượng, định vị, tách; di chuyển/nhân bản/cập nhật nhiều đoạn; track âm thanh thêm/ảnh/phụ đề; xóa tài nguyên xóa luôn mục dùng nó; nâng cấp dự án v1 → v2; đọc/ghi khứ hồi | Đạt |
| Unit `timeStretch.test.ts`: WSOLA 0,5×/1,5×/2× đúng thời lượng (±3%), giữ tần số 440 Hz (±15 Hz), không tràn biên độ; chuyển 44,1 → 48 kHz giữ tần số | Đạt |
| E2E chọn nhiều: Ctrl+click 2 đoạn → tốc độ 2× cho cả 2 (timeline 180 → 176 s); vị trí khung Ngang áp cho cả 2 đoạn rồi hoàn tác một bước; Shift+click chọn dải 4 đoạn; kéo khung chọn trên vùng trống làn video chọn đủ 4; Ctrl+A trên làn âm thanh gốc + "Tắt tiếng" cả 4 rồi hoàn tác; xóa 2 đoạn cùng lúc | Đạt |
| E2E xuất tổng hợp: đoạn 8 s ở tốc độ 2× + thay âm thanh nền bằng `music.mp3` + logo góc trên phải + phụ đề nhập từ .srt gắn vào hình → ffprobe: **4,00 giây, 1080×1920, có audio**; mức âm trung bình > −25 dB (nhạc liên tục thay tiếng beep); điểm ảnh tâm logo màu đỏ; vùng phụ đề (78% chiều cao) có chữ trắng | Đạt |
| E2E phụ đề: tạo tự động bằng provider giả (hộp xác nhận ghi ElevenLabs) → mỗi dòng ≤ 2 hàng; sửa một dòng; xuất .srt (định dạng chuẩn, đủ số dòng, có dòng đã sửa) | Đạt |

Ảnh chụp mới: `docs/screenshots/08-chon-nhieu-thu-vien-phu-de.png`. Chưa kiểm thử được: gọi ElevenLabs/Gemini thật (không có key), chạy `.exe` trên Windows thật.

---

## Bản 0.1.0 (G1–G5)

Ngày chạy: 2026-12-01. Môi trường: container Linux 4 nhân, không GPU, Node 22, Chromium headless (Playwright 1.63), ffmpeg 6.1 để tạo dữ liệu thử và ffprobe để kiểm tra file xuất.

## Tổng hợp

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test (Vitest) | **61/61 đạt** (8 file) |
| E2E (Playwright, Chromium) | **12/12 đạt** |
| Smoke test bản Electron đóng gói (Linux) | Đạt |
| Build `.exe` portable Windows | Build được (trên Linux, không cần Wine); chưa chạy trên Windows thật |

## Dữ liệu thử

`npm run gen:fixtures` tạo `tests/fixtures/sample_3min.mp4`: 1920×1080, 30 fps, 180 giây, 5 cảnh nền màu khác nhau (chuyển cảnh tại 36, 72, 108, 144 s), một khối màu 200×300 di chuyển ngang (vị trí theo công thức trong `tests/e2e/truth.ts`), âm thanh beep 880 Hz 1,5 giây xen 1,5 giây im lặng. Thêm `sample_hevc.mp4` (HEVC) và `long_60min.mp4` (lặp 20 lần, đo thời gian). Thư mục `samples/` không có video thật nên reframe khuôn mặt được thử thêm bằng một video ghép từ ảnh chân dung mẫu của MediaPipe (chạy cục bộ, không đưa vào repo).

## Unit test

| File | Nội dung | Số test |
|---|---|---|
| `timeline.test.ts` | đóng gói track, định vị thời gian, tách, xóa dồn, cắt mép (kẹp, độ dài tối thiểu), đổi thứ tự, nhân bản, hút dính, keyframe thủ công, lịch sử lệnh undo/redo | 10 |
| `crop.test.ts` | kích thước khung theo tỉ lệ, kẹp khung, nội suy keyframe, chế độ khung, bố cục Vừa khung + nền mờ, kích thước xuất 720/1080/gốc/Tự do (số chẵn), tên file, chuẩn hóa fps | 8 |
| `project.test.ts` | đọc/ghi `.timeline.json` khứ hồi, không chứa API key, file viết tay tối thiểu, kẹp mốc theo thời lượng, thông báo lỗi tiếng Việt (JSON hỏng, phiên bản mới hơn, đoạn sai, thiếu track video) | 5 |
| `reframe.test.ts` | làm mượt với chuỗi giả lập: rung ±3% bị khử (dao động < 2%), nhảy cảnh không lia qua điểm cắt, giới hạn tốc độ lia, bám chủ thể di chuyển, giữ vị trí khi mất dấu, rút gọn keyframe; ưu tiên mặt → người → chuyển động → giữa khung; chọn mặt ổn định và cờ hai người xa nhau | 8 |
| `manualShort.test.ts` | cùng seed cho cùng kết quả, khác seed khác kết quả; 3 kiểu chọn đều đúng thời lượng mục tiêu, không chồng lấn, không vắt qua điểm cắt; Rải đều phủ toàn video; Sôi động ưu tiên đoạn nhiều chuyển động; bỏ qua đầu/cuối; đảo thứ tự; snap điểm cắt vào ranh giới từ (đệm, không lấn từ bên cạnh), khoảng lặng | 11 |
| `analysis.test.ts` | khoảng lặng beep/im lặng, ước tính tiếng nói, phát hiện chuyển cảnh bằng histogram, tâm vùng chuyển động | 4 |
| `aiPostprocess.test.ts` | JSON từ AI: JSON thường, có rào ``` , mốc dạng chuỗi MM:SS, JSON lỗi, thiếu `options`; mốc ngoài phạm vi, chồng lấn, snap từ, gộp < 0,3 s, bỏ < 1 s, khớp ±10% (cắt/nới đoạn ít điểm nhất, giữ hook), đảo thứ tự không dùng lại một khoảng; transcript → câu, Gemini segment → từ, lọc từ ElevenLabs, đọc phản hồi Gemini | 13 |
| `secrets.test.ts` | che key trong log | 1 |

## E2E (Playwright)

| Test | Kết quả |
|---|---|
| Báo lỗi tiếng Việt khi máy không giải mã được HEVC | Đạt |
| Tách, xóa, hoàn tác, làm lại, xuất 5 giây 1080×1920 (ffprobe) | Đạt |
| Lưu dự án, mở lại, yêu cầu chọn lại video nguồn và kiểm tra khớp | Đạt |
| Mở `.timeline.json` viết tay (không có `source`) rồi gắn video | Đạt |
| **Nghiệm thu chính:** nạp video mẫu → phân tích → reframe tự động → tách/xóa/undo/redo → Chuyển Short thủ công 20 giây (2 lần cùng seed ra cùng kết quả) → xuất 1080×1920 | Đạt |
| Nút AI mờ khi chưa có key Gemini, rê chuột hiện hướng dẫn | Đạt |
| AI (provider giả): hộp xác nhận gửi dữ liệu, 3 phương án sắp theo điểm, thời lượng trong ±10%, nạp phương án, undo, lần 2 không hỏi lại và dùng lại transcript | Đạt |
| AI JSON lỗi: thử lại 1 lần rồi báo tiếng Việt, gợi ý Chuyển Short thủ công | Đạt |
| Key chỉ lưu localStorage, không vào dữ liệu dự án | Đạt |
| Tự lưu IndexedDB, mở lại hỏi khôi phục, khôi phục đúng 3 đoạn | Đạt |
| Hủy xuất: dừng worker, xóa file dở | Đạt |
| Chụp ảnh màn hình các trạng thái chính | Đạt |

### Kết quả đo của bài nghiệm thu chính

File xuất (ffprobe): **20,011 giây, 1080×1920, có audio** (yêu cầu 20 ± 0,5 giây, 1080×1920, có audio).

Chuyển cảnh phát hiện: **36, 72, 108, 144 s** (đúng cả 4 điểm, sai số cho phép ±0,15 s).

Reframe (nhánh vùng chuyển động, 535/540 mẫu dùng chuyển động, 5 mẫu đầu cảnh dùng giữa khung). Sai số tính trên tâm khung 9:16 đã kẹp trong biên khung hình, lấy mẫu mỗi 0,1 giây:

| Chỉ số | Đo được | Ngưỡng tự đặt |
|---|---|---|
| Sai số trung bình tâm khung | **2,5%** bề ngang (48 px trên 1920) | < 5% |
| Sai số phân vị 95 | **5,6%** | < 10% |
| Sai số lớn nhất | 18,1% (ngay sau điểm cắt, trước khi có đủ 0,3 giây để đo chuyển động) | không đặt |
| Khối màu nằm trọn trong khung cắt | **99,4%** thời gian | > 95% |

Lý do chọn ngưỡng: khung 9:16 trên nguồn 1920×1080 rộng 31,6% bề ngang, khối rộng 10,4%; khối còn nằm trọn trong khung khi tâm khung lệch tâm khối không quá ±10,6%. Vùng chết 5% cộng làm mượt nên sai số trung bình dưới 5% và phân vị 95 dưới 10% là mức "bám tốt"; chỉ số quyết định là khối nằm trọn trong khung trên 95% thời gian.

Reframe khuôn mặt (video ghép từ ảnh chân dung di chuyển ngang, chạy cục bộ): 84/84 mẫu nhận được mặt (BlazeFace full-range), sai số trung bình 1,0%, phân vị 95 5,0%; cảnh có hai người ở hai mép được gắn cờ "hai người xa nhau" đúng khoảng 20–27,7 s.

## Smoke test bản Electron (`npm run test:electron`)

Bản Linux đóng gói từ cùng mã nguồn, mở bằng Playwright `_electron`:

- Tải app từ `app://bundle/index.html`, `window.pcgx` có mặt, tiêu đề đúng.
- Nạp video qua ô chọn file, lấy được đường dẫn tuyệt đối (`webUtils.getPathForFile`).
- `media://` trả `206` + `Content-Range: bytes 0-1023/2611040`.
- safeStorage mã hóa/giải mã key thành công.
- Mở lại video theo đường dẫn tuyệt đối (luồng "Mở dự án" của Electron), phân tích chạy trong worker qua `media://` (5 cảnh, MediaPipe CPU).
- Xuất qua IPC ghi file theo vị trí: ffprobe 4,011 giây, 1080×1920, H.264 + AAC.

## Thời gian phân tích

| Video | Thời gian |
|---|---|
| 3 phút 1080p30 | 41–44 giây (Electron: 25 giây) |
| 60 phút 1080p30 | 845 giây (14 phút 5 giây) |

Chi tiết và giải thích ở README mục "Thời gian phân tích".

## Ảnh chụp màn hình

`docs/screenshots/`: `01-man-hinh-trong.png`, `02-sau-khi-nap.png`, `03-sau-reframe-khung-goc.png`, `04-xac-nhan-gui-du-lieu.png`, `05-danh-sach-phuong-an-ai.png`, `06-hop-thoai-xuat.png`, `07-cai-dat.png`. (từ 1.2.3: `08-chon-nhieu-thu-vien-phu-de.png`; từ 2.2.5: `09-anh-nhieu-lop.png`; từ 2.3.6: `10-toi-uu-video-co-thoai.png`, `11-ai-hoc-phong-cach.png`).

## Chưa kiểm thử được

- Gọi API thật ElevenLabs/Gemini (không có key); CORS của ElevenLabs (host bị chặn trong môi trường build). Xem KNOWN_ISSUES.md mục 1–2.
- Chạy `.exe` trên Windows thật và đo thời gian phân tích với giải mã phần cứng. Xem KNOWN_ISSUES.md mục 3–4.
