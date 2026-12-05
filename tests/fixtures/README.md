# Dữ liệu thử

Các file video ở đây được tạo bằng `npm run gen:fixtures` (cần ffmpeg trên máy dev) và nằm trong .gitignore.

- `sample_3min.mp4`: 1920×1080, 30 fps, 180 giây. 5 cảnh 36 giây (chuyển cảnh tại 36, 72, 108, 144 s), một khối màu 200×300 di chuyển ngang làm chủ thể, âm thanh beep 880 Hz 1,5 giây xen kẽ 1,5 giây im lặng. Công thức vị trí khối nằm trong `scripts/gen-fixtures.sh` và `tests/e2e/truth.ts`.
- `sample_hevc.mp4`: clip HEVC ngắn để kiểm tra thông báo codec không hỗ trợ.
- `long_60min.mp4`: tạo bằng `bash scripts/gen-fixtures.sh --long`, dùng để đo thời gian phân tích video 60 phút.
- `music.mp3`: 30 giây âm thanh (hai tông 330/495 Hz, 44,1 kHz stereo) để thử thư viện âm thanh, thay âm thanh gốc, trộn và chuyển tần số mẫu.
- `logo.png`: logo 200×100 màu đỏ để thử chèn ảnh.
- `logo2.png`: ảnh 200×100 màu xanh dương, cùng cỡ với `logo.png`, để thử ảnh nhiều lớp (lớp trên đè lớp dưới).
- `zoom_12s.mp4`: 12 giây testsrc2 1280×720 có zoom giật 10 % mỗi 2 giây (5 lần) và tiếng 220 Hz, để thử "AI học phong cách".
- `screen_rec.mp4` (2.4): 8 giây testsrc2 1280×800 (giống bản quay màn hình 16:10) có tiếng 660 Hz nhỏ, để thử làn "Video phủ" (khung cửa sổ macOS, keyframe trượt vào, so khung xem trước với file xuất).
- `yt_audio_only.m4a` (2.4): luồng tiếng tách riêng (440 Hz, 6 giây) như YouTube trả về ở chất lượng cao; yt-dlp giả lập ghép nó với hình của `zoom_12s.mp4` bằng ffmpeg mà app chỉ định.
- `kit_ref.mp4` (2.4 E.3): 20 giây 720×1280 giống video người nói có đồ họa (không có người: một khối nâu đứng thay), màu kiểu "Kem – Cam Serif". Đồ họa hiện 2,5 giây mỗi 4 giây: lần lẻ là thẻ trắng có thanh cam + chip bạc hà trên nền phòng, lần chẵn là nền kem phủ kín. Mỗi lần có tiếng "pop" 1800 Hz ngắn; tiếng 180 Hz nhỏ thay lời nói. BT.709. Dùng để thử "AI học phong cách" v3 (gom cụm màu, đếm khung có đồ họa, tiếng hiệu ứng).
- `speech_review.mp4` (2.4.x): 20 giây 360×640 thay video người nói cho "AI edit Video có duyệt" (`?mockAI=1&mockEnergy=1&mockSpeech=review`). Tiếng 200 Hz (biên độ 0,3) nằm đúng trên từng từ của bản chép lời giả `REVIEW_SPEC` (`src/ai/mock.ts`, mỗi từ 0,26 giây, có "à" sát chữ); tiếng 150 Hz nhỏ hơn (0,09) ở 15,95–16,22 giây là một tiếng "ừm" mà bản chép lời bỏ sót (tiếng nói không có chữ); còn lại là nền ồn rất nhỏ.
