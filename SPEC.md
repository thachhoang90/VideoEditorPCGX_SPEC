# Video Editor PCGX - thsky: đặc tả build cho Claude Code

## 0. Cách làm việc

- Đọc hết file này trước khi viết code. Sau đó tạo PLAN.md gồm: kiến trúc, cấu trúc thư mục, thư viện chọn dùng (kèm phiên bản), danh sách việc theo từng giai đoạn ở mục 12.
- Build tuần tự theo giai đoạn. Hết mỗi giai đoạn: chạy kiểm thử của giai đoạn đó, commit git với message tiếng Việt, cập nhật CHANGELOG.md.
- Không hỏi lại giữa chừng. Chỉ dừng lại hỏi khi: (a) cần API key để kiểm thử thật, (b) một lựa chọn kỹ thuật trong file này không làm được và phải đổi hướng.
- Một lỗi sửa 3 lần không được thì ghi vào KNOWN_ISSUES.md (mô tả, cách tái hiện, đã thử gì) rồi làm tiếp phần khác.
- Không tự thêm tính năng ngoài file này. Ý tưởng hay thì ghi vào IDEAS.md.
- Trước khi dùng thư viện hoặc API bên ngoài (Mediabunny, MediaPipe, ElevenLabs, Gemini, Electron), đọc tài liệu hiện hành của nó, không viết theo trí nhớ. Tên model Gemini không hard-code, để trong Cài đặt.

## 1. Mục tiêu

Công cụ chuyển video ngang dài (16:9) thành video dọc ngắn cho YouTube Shorts, TikTok, Facebook Reels. Ba việc chính:

1. Tự động reframe: nạp video 16:9, app tự phân tích và đặt khung cắt dọc bám theo chủ thể (khuôn mặt, người), mặc định 9:16.
2. Chọn đoạn: cắt tay trên timeline, hoặc bấm một trong hai nút "Chuyển Short bằng AI" / "Chuyển Short thủ công" để app tự chọn và xếp đoạn lên timeline cho tôi xem lại, sửa tiếp.
3. Xuất MP4 dọc.

Đây không phải bản sao CapCut. Ưu tiên chạy ổn định với video dài (30 đến 120 phút, 1080p, vài GB) hơn là nhiều tính năng.

## 2. Nền tảng và kiến trúc (bắt buộc)

- Một codebase web duy nhất, chạy hoàn toàn trong trình duyệt. Không có server backend, không Python, không Whisper cục bộ. Lý do:
  - Bản web host trên GitHub Pages, nơi chỉ phục vụ file tĩnh.
  - Bản Windows portable là chính web app đó đóng gói bằng Electron, một file .exe chạy không cần cài.
- Stack: Vite + TypeScript + React. State: Zustand hoặc tương đương. Undo/redo bằng lịch sử lệnh.
- Xử lý media: Mediabunny trên WebCodecs (đọc, giải mã, crop, mã hóa, ghi MP4, dùng tăng tốc phần cứng). Chạy trong Web Worker. Không dùng ffmpeg.wasm, trừ khi Mediabunny không làm được một việc cụ thể; khi đó ghi lý do vào PLAN.md (ffmpeg.wasm đa luồng cần SharedArrayBuffer, GitHub Pages không cho đặt header COOP/COEP).
- Trình duyệt mục tiêu: Chrome và Edge bản mới trên Windows. Trình duyệt khác thì hiện cảnh báo, không cần hỗ trợ.
- Video lớn: đọc file theo luồng từ đối tượng File, không nạp toàn bộ vào RAM. Bản web ghi file xuất thẳng ra ổ đĩa bằng File System Access API (showSaveFilePicker); bản Electron dùng hộp thoại lưu file của hệ điều hành qua IPC.
- Codec đầu vào: H.264 bắt buộc chạy được. HEVC/H.265, VP9, AV1: máy không giải mã được thì báo rõ bằng tiếng Việt và gợi ý chuyển đổi trước.
- Nhận diện mặt/người: MediaPipe Tasks Vision. File model đặt trong public/models, không tải từ CDN lúc chạy, để bản portable chạy offline.
- Font Be Vietnam Pro đóng gói cục bộ (woff2), không gọi Google Fonts.
- Mọi chức năng trừ hai lời gọi API (ElevenLabs, Gemini) phải chạy offline.

## 3. Giao diện

Tên app "Video Editor PCGX - thsky". Toàn bộ chữ trên giao diện là tiếng Việt có dấu. Tông tối kiểu CapCut. Bố cục:

- Thanh trên: tên dự án (sửa được), Mở dự án, Lưu, Hoàn tác, Làm lại, Cài đặt, Xuất video.
- Cột trái:
  - Nhập video (nút bấm và kéo thả), thông tin file (độ phân giải, thời lượng, fps, có hay không có tiếng nói).
  - Khối "Chuyển Short": thời lượng mục tiêu (15, 30, 45, 60, 90, 180 giây hoặc tự nhập), ô chủ đề ưu tiên (tùy chọn), số phương án AI (1 đến 3, mặc định 3), hai nút lớn "Chuyển Short bằng AI" và "Chuyển Short thủ công".
  - Danh sách phương án AI (khi có): tiêu đề, câu hook, điểm, thời lượng. Bấm vào phương án nào thì nạp phương án đó lên timeline.
- Giữa: khung xem trước hiển thị đúng khung dọc đầu ra. Nút chuyển "Xem khung gốc" hiện toàn bộ khung 16:9, vùng cắt là hộp kéo được. Chọn tỉ lệ: 9:16 (mặc định), 3:4, Tự do (nhập W:H hoặc kéo mép hộp). Danh sách tỉ lệ để trong file cấu hình để thêm 1:1, 4:5 về sau dễ dàng. Nút phát/dừng, thời gian hiện tại/tổng.
- Cột phải: thuộc tính đoạn đang chọn: điểm vào/ra, âm lượng, chế độ khung (Theo chủ thể / Giữa khung / Thủ công / Vừa khung + nền mờ), mức zoom, lý do AI hoặc thuật toán chọn đoạn (nếu có).
- Dưới: timeline (mục 5).
- Mọi tác vụ dài (phân tích, gọi AI, xuất) có thanh tiến độ và nút Hủy, không khóa giao diện.

## 4. Nạp video và tự động reframe

Khi nạp video, chạy phân tích nền trong Web Worker:

1. Tạo thumbnail cho timeline và waveform âm thanh.
2. Phát hiện chuyển cảnh: so sánh histogram/chênh lệch giữa các khung hình đã thu nhỏ. Kết quả: danh sách cảnh (start, end).
3. Phát hiện khoảng lặng: năng lượng âm thanh theo cửa sổ ngắn. Kết quả: danh sách đoạn im lặng.
4. Theo dõi chủ thể: lấy mẫu 2 đến 4 khung/giây ở độ phân giải thấp. Thứ tự ưu tiên: khuôn mặt, rồi người, rồi vùng chuyển động nhiều nhất, cuối cùng là giữa khung. Tính tâm khung cắt theo thời gian:
   - Làm mượt (trung bình động hoặc Kalman), có vùng chết khoảng 5% bề ngang để khung không rung, giới hạn tốc độ lia.
   - Tại điểm chuyển cảnh thì nhảy thẳng tới vị trí mới, không lia ngang qua cảnh cắt.
   - Nhiều người: chọn khuôn mặt lớn và ổn định nhất. Nếu hai người cách xa, không vừa một khung dọc trong thời gian dài, đánh dấu đoạn đó và gợi ý chế độ "Vừa khung + nền mờ".
   - Kết quả lưu thành keyframe tâm khung. Người dùng kéo hộp cắt thì tạo keyframe thủ công, ghi đè kết quả tự động trong đoạn đó.
5. Kết quả phân tích lưu cache vào dự án; mở lại không phải phân tích lại.

Đo thời gian phân tích thực tế với video 60 phút 1080p và ghi vào README.

## 5. Timeline

- Track Video chính (các đoạn cắt từ video gốc, có thumbnail), track Âm thanh đi kèm (waveform), lane keyframe khung cắt ngay dưới track video.
- Thước thời gian, kim phát kéo được, phóng to/thu nhỏ (Ctrl + lăn chuột), cuộn ngang.
- Thao tác: kéo mép để cắt, tách tại kim phát (S), xóa đoạn (Delete) và tự dồn khoảng trống, kéo thả đổi thứ tự, nhân bản (Ctrl+D), hút dính vào mép đoạn khác và kim phát, phát/dừng (Space), Hoàn tác/Làm lại (Ctrl+Z / Ctrl+Y), mũi tên trái/phải nhảy từng khung.
- Đoạn do AI hoặc thuật toán tạo có màu riêng, rê chuột hiện lý do chọn.
- Xem trước phát liền mạch qua các đoạn (bỏ qua phần đã cắt), áp khung crop theo keyframe.
- Cấu trúc dữ liệu timeline thiết kế sẵn cho nhiều track, để thêm phụ đề, chữ, nhạc về sau không phải viết lại.

## 6. Nút "Chuyển Short bằng AI"

Phân vai: ElevenLabs là "tai" (chép lời có mốc thời gian từng từ), Gemini là "não" (chọn đoạn). Điểm cắt chính xác do app tự tính ở bước hậu xử lý cục bộ.

Luồng xử lý:

1. Chuẩn bị: tách âm thanh, nén mono khoảng 64 kbps để giảm dung lượng gửi đi. Dùng kết quả phân tích ở mục 4.
2. Chép lời (khi có key ElevenLabs): gọi Speech to Text, model Scribe v2, language_code "vi" (có tùy chọn tự nhận ngôn ngữ), timestamps_granularity = word, bật diarize. Lưu transcript vào dự án, đã có thì không gọi lại.
   - Không có key ElevenLabs: gửi audio nén cho Gemini chép lời kèm mốc thời gian. Hiện ghi chú cho người dùng rằng độ chính xác điểm cắt thấp hơn.
3. Xác định loại video: số từ/phút dưới ngưỡng (mặc định 20, chỉnh trong Cài đặt) hoặc người dùng chọn "Video không lời" thì đi nhánh không lời.
4. Gửi Gemini:
   - Nhánh có lời: transcript dạng câu (mỗi câu gồm start, end, speaker, text), danh sách cảnh, thời lượng mục tiêu, chủ đề ưu tiên, số phương án.
   - Nhánh không lời: mỗi cảnh một ảnh thumbnail nhỏ, kèm mốc thời gian, chỉ số chuyển động và năng lượng âm thanh của cảnh. Tùy chọn nâng cao "Phân tích sâu": gửi bản proxy 360p qua File API của Gemini, chỉ cho video ngắn hơn ngưỡng cấu hình.
5. Prompt cho Gemini yêu cầu: 3 giây đầu phải có hook, mạch ý trọn vẹn, không cắt giữa câu, ưu tiên khoảnh khắc nhiều cảm xúc hoặc thông tin đắt giá. Mặc định giữ thứ tự gốc; có tùy chọn cho phép đảo thứ tự nếu kể chuyện tốt hơn. Trả về JSON theo schema cố định, dùng structured output của Gemini:

   ```json
   {
     "options": [
       {
         "title": "string",
         "hook": "string",
         "reason": "string",
         "score": 0,
         "segments": [{ "start": 0.0, "end": 0.0, "reason": "string" }]
       }
     ]
   }
   ```

6. Hậu xử lý cục bộ (bắt buộc, không tin tuyệt đối mốc thời gian AI trả về):
   - Kiểm tra mốc hợp lệ, nằm trong thời lượng video, không chồng lấn.
   - Snap điểm cắt vào ranh giới từ gần nhất (theo transcript) hoặc khoảng lặng gần nhất; đệm 0,1 đến 0,2 giây.
   - Gộp đoạn cách nhau dưới 0,3 giây; bỏ đoạn ngắn hơn 1 giây.
   - Tổng thời lượng trong khoảng ±10% mục tiêu; lệch thì cắt bớt hoặc nới ở mép đoạn ít điểm nhất.
   - JSON lỗi: thử lại 1 lần. Vẫn lỗi thì báo bằng tiếng Việt và gợi ý chạy "Chuyển Short thủ công".
7. Hiện danh sách phương án, tự nạp phương án điểm cao nhất lên timeline, áp reframe đã phân tích. Người dùng sửa tiếp trên timeline như bình thường.

Quy định thêm:

- Không có key Gemini: nút AI mờ đi, rê chuột hiện hướng dẫn vào Cài đặt.
- Lần đầu gửi dữ liệu: hiện hộp xác nhận nêu rõ dữ liệu nào (audio, ảnh) sẽ gửi tới ElevenLabs/Google và dung lượng ước tính.
- Log lỗi API phải che key.

## 7. Nút "Chuyển Short thủ công" (không cần AI, chạy offline)

Thuật toán chọn đoạn ngẫu nhiên có kiểm soát.

Tham số: thời lượng mục tiêu, độ dài mỗi đoạn (mặc định 2 đến 5 giây), kiểu chọn (Rải đều toàn video / Ngẫu nhiên / Ưu tiên đoạn sôi động), giữ thứ tự gốc (mặc định bật), bỏ qua N giây đầu và cuối (mặc định 0), seed.

Các bước:

1. Lấy danh sách cảnh và khoảng lặng từ mục 4.
2. Tạo ứng viên trong từng cảnh, không vắt qua điểm chuyển cảnh. Điểm đầu/cuối snap vào khoảng lặng hoặc điểm năng lượng âm thanh thấp để không cắt ngang tiếng nói.
3. Chấm điểm ứng viên theo chuyển động và năng lượng âm thanh (dùng cho kiểu "sôi động"). Kiểu "Rải đều" chia video thành K vùng, mỗi vùng lấy một đoạn.
4. Chọn có trọng số theo seed, không chồng lấn, đến khi đạt thời lượng mục tiêu; đoạn cuối cắt cho vừa.

Cùng seed và cùng tham số phải cho kết quả giống hệt (để kiểm thử). Nút "Trộn lại" đổi seed để tạo phương án khác. Seed hiển thị trên giao diện.

## 8. Xuất video

- MP4, H.264 + AAC, mã hóa bằng WebCodecs trong Worker, có thanh tiến độ và nút Hủy.
- Độ phân giải theo cạnh ngắn: 720p hoặc 1080p (9:16 ra 720x1280 / 1080x1920; 3:4 ra 720x960 / 1080x1440; Tự do tính theo tỉ lệ, làm tròn số chẵn). Thêm lựa chọn "Theo độ phân giải gốc của vùng cắt" để tránh phóng to vô ích khi nguồn là 1080p.
- fps giữ theo gốc, tối đa 60. Bitrate 3 mức: Nhẹ / Cân bằng / Chất lượng cao.
- Tên file mặc định: <tên dự án>_<tỉ lệ>_<thời lượng>s.mp4.
- Xuất xong: đọc lại file đầu ra, kiểm tra thời lượng và kích thước khung, báo kết quả.

## 9. Dự án và lưu

- File dự án: <tên>.timeline.json. Chứa: thông tin video nguồn (tên, dung lượng, thời lượng, hash 1 MB đầu để nhận diện lại), danh sách đoạn, keyframe khung cắt, tỉ lệ, cache phân tích, transcript, các phương án AI, cài đặt xuất. Tuyệt đối không chứa API key.
- Tự lưu vào IndexedDB mỗi 30 giây và khi đóng app. Mở lại app thì hỏi có khôi phục phiên gần nhất không.
- Mở dự án: bản web không giữ được đường dẫn file, nên yêu cầu chọn lại video nguồn và kiểm tra khớp bằng tên + dung lượng + hash. Bản Electron lưu đường dẫn tuyệt đối và tự mở.
- Viết docs/timeline-schema.md mô tả đầy đủ schema kèm ví dụ, để sau này tôi nhờ AI tạo hoặc sửa file .timeline.json rồi mở vào app sửa tiếp. Schema có trường "version" để nâng cấp về sau.

## 10. Cài đặt

- Các mục: API key ElevenLabs, API key Gemini, tên model Gemini (mặc định là model Flash hiện hành theo tài liệu Google tại thời điểm build), ngôn ngữ chép lời, ngưỡng "không lời", ngưỡng video cho "Phân tích sâu".
- Nút "Kiểm tra kết nối" cho từng key.
- Lưu key: bản web lưu trong localStorage của trình duyệt đó; bản Electron mã hóa bằng safeStorage. Không bao giờ ghi key vào code, repo, file dự án hay log. Khi kiểm thử dùng .env.local và đưa vào .gitignore.
- Kiểm tra CORS: xác minh API ElevenLabs và Gemini gọi được trực tiếp từ trình duyệt. API nào chặn CORS thì bản Electron gọi qua main process; bản web ghi rõ hạn chế vào README và KNOWN_ISSUES.md, không tự dựng server.

## 11. Ngoài phạm vi (không làm cho tới khi tôi yêu cầu)

Phụ đề burn-in, chữ và mẫu chữ, nhạc nền, hiệu ứng âm thanh, chuyển cảnh, bộ lọc màu, track lớp phủ, xuất 4K, tự cắt khoảng lặng, tự hạ nhạc khi nói.

## 12. Giai đoạn

- G1: Khung app, nạp video, xem trước, timeline cơ bản (cắt, tách, xóa, undo/redo), chọn tỉ lệ, crop thủ công, xuất MP4, lưu/mở dự án, tự lưu.
- G2: Phân tích (thumbnail, waveform, chuyển cảnh, khoảng lặng, theo dõi chủ thể), tự động reframe, nút "Chuyển Short thủ công".
- G3: Cài đặt API, nút "Chuyển Short bằng AI" (ElevenLabs + Gemini + hậu xử lý), danh sách phương án.
- G4: Đóng gói Electron portable cho Windows. GitHub Actions: (a) push nhánh main thì build và deploy GitHub Pages, đặt base path đúng tên repo; (b) push tag v* thì build file .exe portable và gắn vào GitHub Releases.
- G5: README tiếng Việt (cách dùng bản web, cách chạy bản portable, cách lấy API key ElevenLabs và Gemini), hoàn thiện kiểm thử, dọn KNOWN_ISSUES.md.

## 13. Tự kiểm và tiêu chí nghiệm thu

Dữ liệu thử:

- Dùng ffmpeg trên máy dev (chỉ để kiểm thử, không đóng gói vào app) tạo video mẫu 16:9 1080p dài 3 phút: một khối màu di chuyển ngang làm chủ thể, 4 lần chuyển cảnh, âm thanh xen kẽ tiếng beep và khoảng lặng. Lưu ở tests/fixtures, file lớn đưa vào .gitignore.
- Nếu thư mục samples/ có video thật của tôi thì dùng thêm để thử reframe và AI.
- AI: có .env.local chứa key thì chạy thử thật với đoạn ngắn không quá 2 phút để tiết kiệm credit. Không có key thì dùng provider giả trả JSON mẫu.

Kiểm thử tự động:

- Unit test (Vitest): snap điểm cắt; thuật toán chọn đoạn thủ công (cùng seed ra cùng kết quả); làm mượt khung với chuỗi tọa độ giả lập (có rung, có nhảy cảnh); đọc/ghi .timeline.json; hậu xử lý JSON từ AI, gồm cả JSON lỗi và mốc ngoài phạm vi.
- E2E (Playwright, Chromium): nạp video mẫu, reframe tự động, tách, xóa, undo/redo, chạy "Chuyển Short thủ công" 20 giây, xuất 1080x1920. Dùng ffprobe xác nhận: thời lượng 20 ± 0,5 giây, kích thước 1080x1920, có audio.
- Reframe: với video mẫu, tâm khung cắt phải bám khối màu (qua nhánh vùng chuyển động). Claude Code tự đặt sai số cho phép và ghi vào báo cáo.
- Chụp ảnh màn hình các trạng thái chính (màn hình trống, sau khi nạp, sau reframe, danh sách phương án AI, hộp thoại xuất) lưu vào docs/screenshots.
- Build bản Electron và mở thử được app.

Bàn giao: báo cáo ngắn gồm việc đã làm, kết quả từng bài kiểm thử, đường dẫn ảnh chụp màn hình, link GitHub Pages (nếu đã có repo), lỗi còn tồn tại, và các việc tôi cần tự làm (tạo repo, bật Pages, nhập key).
