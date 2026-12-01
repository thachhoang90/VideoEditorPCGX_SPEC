# Báo cáo kiểm thử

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

`docs/screenshots/`: `01-man-hinh-trong.png`, `02-sau-khi-nap.png`, `03-sau-reframe-khung-goc.png`, `04-xac-nhan-gui-du-lieu.png`, `05-danh-sach-phuong-an-ai.png`, `06-hop-thoai-xuat.png`, `07-cai-dat.png`.

## Chưa kiểm thử được

- Gọi API thật ElevenLabs/Gemini (không có key); CORS của ElevenLabs (host bị chặn trong môi trường build). Xem KNOWN_ISSUES.md mục 1–2.
- Chạy `.exe` trên Windows thật và đo thời gian phân tích với giải mã phần cứng. Xem KNOWN_ISSUES.md mục 3–4.
