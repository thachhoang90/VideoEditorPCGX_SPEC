# KNOWN_ISSUES

Lỗi và hạn chế còn tồn tại. Mỗi mục ghi: mô tả, cách tái hiện, đã thử gì.

## 1. Chưa xác minh được CORS của ElevenLabs trên bản web

- **Mô tả:** mạng của môi trường build chặn `api.elevenlabs.io`, nên không gửi được preflight CORS để kiểm tra. Gemini đã kiểm tra thực tế: `generateContent` và `upload/v1beta/files` đều trả `access-control-allow-origin` cho origin GitHub Pages. Nếu ElevenLabs chặn CORS, nút "Kiểm tra kết nối" ElevenLabs trên bản web sẽ báo "Không kết nối được tới máy chủ API… có thể trình duyệt chặn CORS".
- **Tái hiện:** mở bản web → Cài đặt → nhập key ElevenLabs → Kiểm tra kết nối.
- **Đã thử:** preflight bằng curl (bị proxy chặn), đọc typings SDK chính thức (SDK có chế độ token dùng một lần cho frontend, gợi ý API cho phép gọi từ trình duyệt, nhưng chưa xác nhận được).
- **Cách tránh:** bản Windows portable luôn gọi cả hai API qua main process (không phụ thuộc CORS). Bản web vẫn chép lời được bằng Gemini khi không dùng key ElevenLabs (độ chính xác điểm cắt thấp hơn). Không tự dựng server theo SPEC.

## 2. Chưa chạy thử AI thật (không có API key trong môi trường build)

_Cập nhật 1.2.3:_ lỗi Gemini 503 ("model is currently experiencing high demand") người dùng gặp ở bản portable là quá tải tạm thời phía Google; bản 1.2.3 tự thử lại có giãn cách rồi chuyển model dự phòng (kiểm thử bằng unit test giả lập phản hồi 503/429, chưa gọi thật). Nếu cả model chính và dự phòng đều quá tải lâu, app báo rõ và gợi ý thử lại sau hoặc dùng "Chuyển Short thủ công". Tạo phụ đề tự động AI cũng mới kiểm thử bằng provider giả.


- **Mô tả:** không có `.env.local` chứa key nên luồng ElevenLabs/Gemini thật chưa được gọi. Luồng AI được kiểm thử bằng provider giả (`?mockAI=1`), gồm cả JSON lỗi (`?mockAI=bad`), hậu xử lý, thử lại, xác nhận gửi dữ liệu.
- **Tái hiện / kiểm tra khi có key:** Cài đặt → nhập key → Kiểm tra kết nối từng key → nạp video ≤ 2 phút → Chuyển Short bằng AI.
- **Đã thử:** đối chiếu request với typings SDK ElevenLabs (`POST /v1/speech-to-text`, `model_id=scribe_v2`, `timestamps_granularity=word`, `diarize=true`) và discovery document REST của Gemini (`generateContent`, `responseMimeType` + `responseJsonSchema`, dự phòng `responseFormat`, Files API upload multipart).

## 3. Phân tích video dài chậm hơn thực tế trong môi trường kiểm thử

- **Mô tả:** số đo trong README lấy từ Chromium headless trong container Linux 4 nhân, không GPU (vẽ canvas và giải mã bằng phần mềm). Trên Windows có GPU, Chrome/Edge giải mã H.264 bằng phần cứng và vẽ canvas bằng GPU nên nhanh hơn đáng kể; chưa đo được trên máy Windows thật.
- **Đã thử:** tối ưu thứ tự vẽ (một lần downscale khung 1080p cho cả phân tích cảnh và nhận diện), chạy MediaPipe bằng CPU (XNNPACK) thay vì GPU giả lập, detector người chỉ chạy 0,5 lần/giây khi không thấy mặt.

## 4. Bộ cài và bản portable chưa ký số; chưa bấm thử trên máy Windows có màn hình

- **Mô tả:** từ 2.4, bản cài đặt NSIS và bản portable lite được build trên GitHub Actions `windows-latest`. Workflow chạy thử trên máy ảo Windows của GitHub: cài im lặng, mở app, kiểm tra công cụ, tạo proxy HEVC, chuẩn hóa âm lượng, tự cập nhật lên một bản thử, rồi gỡ (`tests/install-smoke.cjs`, 14/14 mục đạt ở lượt chạy 47278251787). Môi trường làm việc không có Windows có màn hình thật nên chưa ai bấm thử giao diện trên Windows; ảnh chụp của CI nằm trong artifact `install-test` nhưng môi trường làm việc không tải về được (mạng chặn kho artifact của GitHub), nên chưa được xem. File không có chữ ký số nên Windows SmartScreen sẽ cảnh báo lần đầu, kể cả khi app tự cập nhật.
- **Cách tránh:** SmartScreen → "More info" → "Run anyway".

## 5. Nhận diện khuôn mặt rất nhỏ

- **Mô tả:** dùng BlazeFace full-range trên khung 384×216. Mặt quá nhỏ (khoảng dưới 5–7% chiều cao khung) có thể không được nhận; khi đó app chuyển sang nhận diện người, rồi vùng chuyển động.
- **Đã thử:** model short-range (không bắt được mặt cỡ vừa trong khung 16:9), full-range (bắt được, đang dùng).

## 6. Xem trước có thể khựng rất ngắn ở điểm nối giữa hai đoạn rời nhau

- **Mô tả:** khi đoạn kế tiếp nằm xa trong video gốc và thẻ video chờ chưa kịp nạp xong (đoạn rất ngắn, dưới ~0,3 giây, hoặc ổ đĩa chậm), có thể khựng vài khung. File xuất không bị ảnh hưởng (xuất giải mã độc lập từng khung).

## 7. Tài liệu chính thức của thư viện được đọc qua nguồn thay thế

- **Mô tả:** mạng build chặn các trang mediabunny.dev, ai.google.dev, elevenlabs.io, electronjs.org, electron.build. Tài liệu được đọc từ mã nguồn tài liệu trên GitHub, typings/OpenAPI trong gói npm chính thức và discovery document REST của Google (chi tiết ở PLAN.md mục 0). Tên model Gemini mặc định (`gemini-3.8-flash`) lấy từ README `@google/genai` và cookbook chính thức tại thời điểm build; đổi được trong Cài đặt.

## 8. Giới hạn của các tính năng 1.2.3

- **Tốc độ ở bản xuất dùng WSOLA**: giữ cao độ tốt ở 0,5–2×; ở mức cực đoan (0,25× hoặc 3–4×) giọng có thể nghe hơi "rè/lặp" — bản chất của thuật toán đổi tốc độ thời gian thực. Xem trước dùng bộ đổi tốc độ của trình duyệt nên âm sắc có thể hơi khác bản xuất.
- **Âm thanh thêm khi xem trước** được giữ đồng bộ với sai lệch tối đa ~0,25 giây (phát qua thẻ `<audio>`); bản xuất luôn khớp mẫu.
- **Ảnh GIF động** chỉ dùng khung đầu (ảnh tĩnh). SVG được vẽ theo kích thước gốc khai báo trong file.
- **Phụ đề**: thẻ định dạng trong .srt (`<i>`, `<b>`, `<font>`) bị bỏ khi nhập; vị trí từng dòng (`{\an8}`) không hỗ trợ — mọi dòng dùng chung kiểu của làn Phụ đề. _(2.2.5: phụ đề đã tự đi theo khi sửa đoạn, xem mục 9.)_
- **File âm thanh trong dự án**: bản web không nhúng file âm thanh vào `.timeline.json`; mở dự án trên máy/trình duyệt khác cần chọn lại file (thư viện báo "Thiếu file — Chọn lại").

## 9. Giới hạn của các tính năng 2.2.5

- **Phụ đề đi theo đoạn video** tính theo từng dòng, không theo từng từ. Khi cắt ngang giữa một dòng, phần còn lại vẫn hiện đủ chữ của cả dòng trong thời gian ngắn hơn; phần dưới 0,1 giây thì bị bỏ. Muốn khớp lại từng từ, bấm "Tạo phụ đề tự động AI" lần nữa: nếu dự án đã có bản chép lời ElevenLabs thì không tốn credit. Dòng phụ đề nằm hoàn toàn sau điểm kết thúc video giữ nguyên vị trí. Nạp một video khác thì phụ đề cũ giữ nguyên thời gian timeline.
  - **Tái hiện:** tạo phụ đề → kéo mép trái một đoạn cắt vào giữa câu → dòng phụ đề đầu đoạn ngắn lại nhưng chữ không đổi.
- **Làn Ảnh nhiều lớp**: tối đa 8 lớp. Nếu cả 8 lớp đều đã có ảnh tại cùng thời điểm, ảnh mới (hoặc ảnh vừa kéo) nằm lại lớp đang chọn và có thể chồng lên ảnh khác trên timeline. Mở dự án 2.2.5 bằng bản 1.2.3 thì mất thông tin lớp (bản cũ vẽ ảnh theo thứ tự thời gian bắt đầu).
- **Phân tích theo yêu cầu**: khi chưa bấm "Chạy phân tích video", timeline chưa có ảnh thu nhỏ và sóng âm, chế độ khung "Theo chủ thể" tạm đặt khung ở giữa, "Chuyển Short" không biết chuyển cảnh/khoảng lặng (app hỏi trước khi chạy). Kết quả phân tích vẫn được cache theo file: nạp lại đúng video đã phân tích thì không phải chạy lại.
- **Nút Dự án mới** không hoàn tác được (lịch sử hoàn tác bắt đầu lại). Phiên tự lưu trước đó vẫn còn trong trình duyệt cho tới khi dự án mới có video, nên nếu tải lại trang trước khi nạp video, hộp "Khôi phục phiên" có thể hiện dự án cũ.

## 10. Giới hạn của các tính năng 2.3.6

- **AI học phong cách — tải YouTube**: chỉ bản Windows tải được (trình duyệt chặn). App dùng công cụ mã nguồn mở **yt-dlp**; lần đầu hỏi tải yt-dlp (~18 MB) từ trang GitHub chính thức về thư mục dữ liệu của app. YouTube thay đổi thường xuyên nên yt-dlp cũ có thể hỏng: xóa file `yt-dlp.exe` trong thư mục dữ liệu của app (`%APPDATA%\Video Editor PCGX - thsky\bin`) để app tải bản mới. Tải video YouTube có thể trái điều khoản của YouTube với một số video: chỉ phân tích video bạn được phép dùng. Môi trường build không vào được YouTube nên luồng tải chỉ được thử bằng yt-dlp giả lập (smoke test Electron); **chưa thử với YouTube thật**.
- **AI học phong cách — độ chính xác**: zoom/rung, B-roll, nhạc nền là **ước tính** bằng thuật toán (đã kiểm tra trên video tổng hợp: 5/5 zoom giật đúng, 0 báo nhầm trên video có vật chuyển động). Camera cầm tay rung thật cũng được tính là "rung nhẹ". Kiểu phụ đề và mô tả hook chỉ có khi có key Gemini (đọc từ ~10 khung hình), chưa thử với Gemini thật. Video dài hơn 10 phút chỉ đo 10 phút đầu. _(2.3.8: công thức đã áp dụng được nhịp cắt, zoom, chuyển cảnh, rung, B-roll, nhạc nền, xem mục 11.)_
- **Tối ưu video có thoại**: chất lượng phụ thuộc bản chép lời (ElevenLabs chính xác từng từ; không có key ElevenLabs thì Gemini chép lời với mốc gần đúng nên điểm cắt kém hơn). Quy tắc "nói lại" so khớp câu theo từ (≥ 75 % giống nhau, hoặc câu trước là phần đầu của câu sau) trong 3 câu kế tiếp; câu điệp ý cố tình (nhắc lại để nhấn mạnh) cũng có thể bị cắt — xem nhật ký và Hoàn tác nếu cần. "à", "á" chỉ bị coi là tiếng đệm khi đứng riêng giữa hai khoảng nghỉ. Chưa thử với ElevenLabs/Gemini thật (đã thử bằng provider giả).
- **Làn video tự do**: khi Hút dính tắt, kéo đoạn video đè lên đoạn khác thì đoạn bị đè được đẩy sang phải (không có làn video thứ hai để chồng hình). Xem trước qua khoảng trống / đoạn ảnh chạy theo đồng hồ máy; vào lại đoạn video có thể khựng rất ngắn như mục 6. Chuyển Short (AI/thủ công) và Tối ưu luôn xếp đoạn liền nhau.
- **Âm thanh kéo lệch**: khi xem trước, tiếng của đoạn bị kéo lệch được phát bằng một trình phát riêng, lệch tối đa ~0,25 giây; file xuất luôn khớp mẫu. Chỉ dịch được cả đoạn âm thanh (chưa cắt mép âm thanh độc lập với hình).
- **Nhóm**: khi Hút dính bật, đoạn video trong nhóm chỉ đổi thứ tự (các mục khác dịch theo); phụ đề trong nhóm đi theo lời nói của đoạn video chứ không dịch cứng theo nhóm. Nhân bản không giữ nhóm cho bản sao.
- **Điều chỉnh màu / lật ngang**: áp cho đoạn trên làn video (video và ảnh), chưa áp cho ảnh phủ ở làn Ảnh.

## 11. Giới hạn của các tính năng 2.3.8

- **Tải YouTube**: môi trường build vẫn không vào được YouTube, nên các thay đổi chỉ được thử bằng yt-dlp giả lập trong smoke test Electron. Các thay đổi gồm: ghi UTF-8, tìm file trong thư mục, Electron làm trình chạy JavaScript, tải hình và tiếng riêng, tự cập nhật, giải thích lỗi. **Chưa thử với YouTube thật và yt-dlp thật.** Ảnh lỗi người dùng gửi kèm yêu cầu 2.3.8 chưa đến được phiên làm việc (ảnh thứ 3 là bảng kết quả phân tích), nên nguyên nhân cụ thể trên máy người dùng chưa được xác nhận; các sửa đổi nhắm vào những nguyên nhân hay gặp nhất trên Windows. Nếu vẫn lỗi, bấm "Sao chép nhật ký" trong khung lỗi và gửi lại.
  - Trình chạy JavaScript dùng chính file Electron của app ở chế độ Node.js (đã thử: Electron 45 trả về Node v24). Nếu yt-dlp vẫn báo thiếu trình chạy, có thể cài Deno (deno.com); yt-dlp tự dùng Deno khi có.
  - Video yêu cầu đăng nhập (giới hạn tuổi, hội viên) hoặc bị YouTube đòi xác minh "không phải robot" không tải tự động được: tải về máy rồi chọn file.
- **Morph cut**:
  - Chỉ hợp với cùng một cảnh quay, máy đứng yên, người nói xê dịch hoặc nghiêng đầu ít. Khi người nói quay hẳn đầu, tay che mặt hoặc đổi tư thế lớn, phần uốn hình có thể méo hoặc có bóng mờ trong khoảng 0,2 giây. Khi đó chọn "Hòa trộn nhanh" hoặc "Đổi cỡ khung xen kẽ" cho điểm cắt đó (cột Thuộc tính → Chuyển cảnh & hiệu ứng).
  - Chuyển động được đo trên ảnh thu nhỏ (cạnh dài 192 px), nên chi tiết rất nhỏ như ngón tay hay khẩu hình không được nội suy riêng.
  - Morph cut cần WebGL2; máy không có WebGL thì app tự hòa trộn thay. Đã thử trên Chromium headless (SwiftShader).
- **Xem trước chuyển cảnh**: chuyển cảnh chỉ hiện khi phát qua điểm cắt. Dừng rồi nhảy thẳng vào giữa một chuyển cảnh thì thấy hình của đoạn sau như khi chưa có chuyển cảnh. File xuất luôn đúng.
- **Âm thanh ở điểm cắt** vẫn nối thẳng, chỉ có fade 5 ms để không kêu tách; không hòa âm hai bên điểm cắt.
- **Đặt điểm cắt theo mức âm**: nền ồn hoặc nhạc nền to làm "chỗ lặng nhất" kém rõ; khi đó điểm cắt gần như theo mốc của bản chép lời như 2.3.6. Ở chế độ AI giả lập (`?mockAI=1`) bước đo mức âm được bỏ qua vì bản chép lời giả không khớp âm thanh thật (bật lại bằng `&mockEnergy=1`).
- **Tóm tắt kịch bản cắt**:
  - Áp dụng sẽ dựng lại làn Video từ văn bản. Đoạn mới lấy khung, tốc độ, âm lượng, màu, zoom của đoạn cũ ở cùng thời điểm. Nhóm (Ctrl+G) và âm thanh kéo lệch (audioOffset) của các đoạn video không được giữ.
  - Thêm chữ mới không tạo ra được lời nói: chữ thêm chỉ vào phụ đề.
  - Phần sửa chữ được ghi vào bản chép lời của dự án. Ctrl+Z trả lại video và phụ đề nhưng không trả lại chữ trong bản chép lời.
  - Một đoạn không còn dòng lời nào vẫn được giữ nguyên. Muốn bỏ cả đoạn thì xóa từ dòng [ĐOẠN …].
- **Phụ đề sau cắt**: các khối được khớp theo số thứ tự. Nếu đánh số lại cả file, app coi mọi khối là đã sửa. Khi không có bản chép lời, xóa vài từ trong khối chỉ đổi chữ, không cắt hình.
- **Áp dụng phong cách**:
  - "Nhịp cắt" tạo điểm đổi khung (100 % ↔ 112 %) ở chỗ ngắt lời, không cắt bỏ nội dung.
  - Kiểu chuyển cảnh được đoán từ khung hình nên có thể nhầm, ví dụ chuyển động nhanh trong cảnh dễ bị coi là "lướt".
  - B-roll chỉ lấy ảnh đã có trong thư viện, không tự tìm ảnh.
  - Nhạc nền lấy file âm thanh đầu tiên của thư viện, không lặp lại khi nhạc ngắn hơn video.
  - Phần hook không áp dụng tự động.
  - Công thức lưu bằng 2.3.6 không có số liệu chuyển cảnh: phân tích lại video mẫu.
- **Cỡ cột** lưu riêng cho từng trình duyệt hoặc từng máy (localStorage), không theo dự án.

## 12. Giới hạn của giai đoạn A (2.4)

- **Proxy H.264 cho HEVC / ProRes**:
  - Video HDR (10-bit, HLG hoặc PQ, hay gặp ở iPhone) được đổi sang 8-bit SDR **không có bước chuyển màu HDR → SDR** (tone mapping), nên màu có thể nhạt hoặc gắt. Muốn màu chuẩn thì tắt HDR khi quay, hoặc tự chuyển sang SDR bằng phần mềm khác trước khi nhập.
  - Khi đã dùng proxy, **file xuất đọc từ proxy** (H.264 chất lượng CRF 18), không đọc lại file gốc. Mất chất lượng rất ít nhưng có.
  - Proxy nằm trong `%APPDATA%\Video Editor PCGX - thsky\proxies`, mỗi video một file. App chưa tự dọn: xóa tay khi cần chỗ trống (xóa rồi thì lần mở sau app hỏi tạo lại).
  - Bản web không có FFmpeg nên không tạo được proxy: app vẫn báo lỗi codec kèm gợi ý chuyển sang MP4 H.264.
- **Video phủ**:
  - Keyframe tính theo thời gian từ đầu mục. Cắt mép trái của mục thì keyframe không dời theo, nên hiệu ứng vào có thể bị cắt mất. Cắt mép phải có thể làm mất hiệu ứng ra: bấm lại "Áp hiệu ứng vào / ra".
  - Nghiêng 3D vẽ bằng lưới tam giác (phối cảnh xấp xỉ), giới hạn ±45°.
  - Chưa thử quá 3 video phủ chạy cùng lúc. Mỗi video phủ dùng một bộ giải mã riêng ở xem trước và khi xuất, nên máy yếu có thể giật ở xem trước. File xuất vẫn đúng, chỉ chậm hơn.
  - Bản web: video phủ có đường dẫn trên máy không được lưu lại; video ≤ 300 MB được giữ trong IndexedDB để mở lại phiên. Video lớn hơn thì khi mở lại dự án phải chọn lại file.
- **Chuẩn hóa −14 LUFS / Lọc ồn**:
  - Chỉ có ở bản desktop có FFmpeg (bản cài đặt, hoặc bản lite đã chép ffmpeg.exe vào thư mục công cụ).
  - Lọc ồn chỉ giảm tốt tiếng ồn nền đều (quạt, điều hòa, xì). Tiếng ồn thay đổi liên tục (xe, người nói chuyện) giảm được ít.
  - Đoạn xuất rất ngắn (vài giây) đo độ to kém chính xác hơn.
- **Tải YouTube ghép hình + tiếng**: chỉ thử bằng yt-dlp giả lập, vì môi trường build không vào được YouTube. Bản ghép giới hạn ở 1080p vì video chỉ dùng để đo phong cách rồi bị xóa.
- **Cập nhật ứng dụng**:
  - Chỉ bản cài đặt tự cài được bản mới; bản portable chỉ báo có bản mới và mở trang tải.
  - Bản cập nhật được kiểm tra bằng mã SHA-512 trong `latest.yml`, chưa có chữ ký số (xem mục 4).
  - Kiểm tra bản mới cần vào được github.com.
  - Số phiên bản do người dùng quyết định. Từ giai đoạn B, `package.json` là 2.4.0 (người dùng tự đặt); chưa có tag hay Release 2.4.
  - Các Release đã có trên GitHub (đến v2.3.8) chỉ có file portable, không có `latest.yml`. Cho đến khi có Release 2.4 do workflow mới đăng, bản cài đặt báo "Bản phát hành mới nhất trên GitHub chưa có file cập nhật" ở Cài đặt → Cập nhật ứng dụng (không hiện hộp lỗi). Release mới phải có số lớn hơn 2.3.8.
- **yt-dlp tự cập nhật** (`yt-dlp -U`) ghi đè file trong thư mục dữ liệu; phần mềm diệt virus có thể chặn. Khi đó bấm "Cập nhật yt-dlp" trong Cài đặt → Công cụ, hoặc xóa `yt-dlp.exe` trong `%APPDATA%\Video Editor PCGX - thsky\bin` để app chép lại bản đi kèm.
- **Bản portable lite** không tự tải FFmpeg: phải tự tải ffmpeg.exe và ffprobe.exe rồi chép vào thư mục công cụ (Cài đặt → Công cụ → Mở thư mục công cụ). Nếu không làm, các chức năng proxy, −14 LUFS, lọc ồn và ghép YouTube sẽ tắt.
- **Spike chụp HTML** mới đo trên Linux không GPU; chưa đo trên Windows thật (xem `docs/ke-hoach-2.4-do-hoa.md` mục 7.1).

## 13. Giới hạn của giai đoạn B (2.4)

- **Bản web không xuất được lớp đồ họa.** Xem trước đủ, nhưng video xuất trên web thiếu mọi mục trên làn Đồ họa, và phụ đề kiểu Đánh dấu vàng / Serif nhấn / Karaoke được vẽ theo kiểu Cổ điển. Hộp Xuất video và thông báo khi xuất ghi rõ số mục bị thiếu. Đây là quyết định của kế hoạch (bản web chỉ xem trước), không phải lỗi.
- **Chụp lớp đồ họa mới thử trên Linux** (Electron 45, xvfb, không GPU). Chưa chạy trên Windows thật. Hai điểm cần xác nhận:
  - Windows có thể giữ cửa sổ ẩn nhỏ hơn màn hình. Video dọc 1080×1920 trên màn hình 1080p có thể bị giới hạn chiều cao. App kiểm tra cỡ ảnh nhận được và tự mở lại ở nửa cỡ, mỗi điểm CSS = 2 điểm ảnh. Nhánh này chưa xảy ra trong môi trường test, nên chưa được thử thật.
  - Máy có GPU có thể cho tốc độ khác (nhanh hơn hoặc chậm hơn) so với số đo dưới đây.
- **Xuất chậm hơn ở đoạn có đồ họa** (số đo giai đoạn B; giai đoạn C nhanh hơn, xem mục 14): thêm khoảng 12–21 ms cho mỗi khung có đồ họa ở 1080×1920. Số đo được: 25,6–31,7 khung/giây, so với 48,7–50,7 khi không có đồ họa (4 vCPU, không GPU). Video 60 giây có đồ họa suốt cả video mất khoảng 55–70 giây để xuất, thay vì 35 giây. Đoạn không có đồ họa xuất nhanh như cũ.
- **Xem trước ở khung nhỏ** vẽ chữ ở cỡ nhỏ hơn rồi mới hiển thị, nên nét chữ mảnh (ví dụ serif nghiêng) có thể trông hơi khác file xuất ở mép chữ. Vị trí, cỡ và màu vẫn khớp. Phép so điểm ảnh tự động dùng khung xem trước đúng cỡ file xuất (1:1) vì lý do này.
- **Font nhập**:
  - Không kiểm tra đủ dấu tiếng Việt như 25 font đi kèm. Font thiếu ký tự thì trình duyệt tự lấy ký tự từ font khác, nên dấu có thể lệch kiểu.
  - Mỗi file là một font riêng, đặt tên theo tên file. Nhập file "…-Bold.ttf" tạo một font riêng, không gộp vào cùng họ với bản thường. Nút Đậm / Nghiêng trên font nhập chỉ là đậm / nghiêng giả lập của trình duyệt.
  - File font không nằm trong dự án. Mở dự án trên máy khác thì phải nhập lại font; nếu không nhập, cả xem trước và file xuất đều dùng Be Vietnam Pro.
  - Giới hạn 25 MB mỗi file.
- ~~Chỉ có một mẫu đồ họa~~ — giai đoạn C đã thêm 33 mẫu (xem mục 14). Vẫn chưa cho người dùng tự thêm mẫu.
- **Karaoke và hoạt ảnh từng từ** của phụ đề cần bản chép lời có mốc thời gian từng từ. Phụ đề nhập từ .srt, hoặc dòng đã sửa chữ không còn khớp lời, thì thời gian chia đều theo độ dài từ, nên có thể lệch với tiếng nói.
- **Từ nhấn** đếm theo từ tách bằng dấu cách. Sửa chữ của dòng làm thứ tự từ thay đổi thì từ nhấn có thể rơi vào từ khác; bấm lại trong "Bấm từ để nhấn mạnh".
- **Bố cục mặc định**: timeline cao 340 px, nên làn Đồ họa và làn Phụ đề nằm cuối và phải cuộn xuống mới thấy. Mục mới thêm được tự cuộn tới. Kéo thanh chia phía trên timeline để thấy nhiều làn hơn.
- **Làn Đồ họa tối đa 8 hàng** (như làn Ảnh). Khi cả 8 hàng đều có mục ở cùng thời điểm, mục thêm vào sẽ nằm chung hàng và chồng lên mục khác; dời nó sang thời điểm khác để tách ra.
- **File dự án v6** (có làn Đồ họa hoặc phụ đề kiểu mới) không mở được ở bản 2.4 giai đoạn A trở về trước.


## 14. Giới hạn của giai đoạn C (2.4)

- **Bố cục chưa chạy trên Windows thật.** Tốc độ chưa đo trên Windows thật. Bố cục là các mẫu "Làm mờ + tối video nền", "Chia đôi", "Nền toàn màn hình", "Phóng to theo từ nhấn", và nhóm "Video nền khi hiện" của mọi mẫu.
- **Bản web không xuất bố cục**, giống như không xuất lớp đồ họa. Xem trước trên web vẫn đủ. File xuất trên web không có làm mờ, chia đôi, nền toàn màn hình hay phóng to. Cảnh báo khi xuất có ghi rõ.
- **Tốc độ xuất có đồ họa** đo trên Linux, 4 vCPU, không GPU, video 1080×1920:
  - đoạn có đồ họa gần như suốt và nhiều bố cục: 21–24 khung/giây, so với 45–53 khi không có đồ họa;
  - video 60 giây như vậy xuất mất khoảng 75–85 giây, thay vì 34–40 giây.

  Phần lớn thời gian nằm ở bước chụp cửa sổ đồ họa, khoảng 24–26 ms mỗi khung. Mức lợi của "dùng lại khung trước" dao động 6–17 % giữa các lần đo, vì nó còn phụ thuộc vào máy.
- **Chưa có tham số ảnh.** Mẫu "Lưới ô trôi ngang" và "Thẻ nghiêng 3D" dùng ô màu có biểu tượng, chưa cho chọn ảnh của người dùng vào từng ô.
- **Chưa lấy khối mẫu nào của HyperFrames.** Mọi mẫu đều do app tự viết theo mô hình HyperFrames: HTML + CSS + Web Animations, tua theo thời gian.
- **Chữ trên nền toàn màn hình màu sáng** chỉ tự đổi màu cho đồ họa. Phụ đề giữ màu của kiểu phụ đề. Chọn kiểu phụ đề có nền (Đánh dấu vàng, Hộp đen) nếu cần đọc rõ trên nền kem.
- **Hộp vàng của phụ đề Đánh dấu vàng** cần khoảng 0,22 giây để phủ hết một từ vừa nói. Trong khoảng đó, phần chữ tối của từ có thể nằm một phần ngoài hộp.
- **Ảnh thu nhỏ trong thư viện** vẽ bằng màu mặc định. Khi đang dùng một bộ phong cách, đồ họa thật sẽ khác màu với ảnh thu nhỏ.
- **Tìm kiếm trong thư viện** khớp theo chuỗi con trong tên, nhóm, mô tả và từ khóa, nên kết quả khá rộng. Ví dụ gõ "gia dem" ra khoảng 12 mục, vì "gia" cũng nằm trong "giao", "giây"… và "dem" nằm trong "đếm", "đêm"….
- **Màn hình 1366×768 ở 125 %** (khung trình duyệt khoảng 1093×614):
  - khung xem trước khá nhỏ;
  - thanh công cụ timeline xuống dòng;
  - thanh trên cùng chỉ còn biểu tượng cho "Dự án mới" và "Cài đặt".

  Không có chữ nào bị cắt (đã kiểm tra tự động), nhưng nên kéo rộng cột giữa hoặc thu nhỏ timeline nếu thấy chật.
- **Bộ phong cách**:
  - Có 7 bộ dựng sẵn (2 bộ đầu + 5 bộ thêm sau thử nghiệm, xem mục 15).
  - Chưa lưu được bộ của riêng người dùng.
  - Chưa lấy màu tự động từ video mẫu (AI học phong cách vẫn chỉ đo nhịp cắt, phụ đề, âm thanh như trước).
- **Áp bộ phong cách** đưa các màu / font gắn theme của mọi đồ họa về theo bộ. Màu đã tự chọn ở các trường đó sẽ mất, nhưng Ctrl+Z lấy lại được. Các màu không gắn theme (ví dụ màu đường kẻ riêng của một mẫu) giữ nguyên.
- **File dự án v7** (có bộ phong cách hoặc chuyển cảnh do bộ đặt) không mở được ở bản 2.4 giai đoạn B trở về trước.

## 15. Giới hạn của phần bổ sung sau thử nghiệm (2.4 C)

- **Tránh mặt**:
  - Chỉ nhìn khung đang hiện ở kim phát lúc thêm (hoặc lúc bấm nút). Người nói di chuyển nhiều trong lúc đồ họa hiện thì vẫn có thể bị che ở đoạn sau. Khi đó, đưa kim phát tới đoạn đó rồi bấm **Tránh mặt** lần nữa.
  - Chỉ dời lên / xuống, không dời ngang, không thu nhỏ đồ họa.
  - Tự chạy khi thêm bằng cách bấm thẻ trong thư viện, vì lúc đó đồ họa nằm ở kim phát. Kéo thả xuống một chỗ khác trên timeline thì không tự chạy. Dùng nút nếu cần.
  - Mặt rất nhỏ (dưới khoảng 1 % bề ngang khung) bị bỏ qua.
  - Cần WebGL (card đồ họa có trình điều khiển). Máy ảo, phiên Remote Desktop hoặc máy đã tắt tăng tốc phần cứng có thể không có WebGL. Khi đó app báo "Máy này không chạy được nhận diện mặt…", không dời gì; kéo đồ họa bằng tay. App không tự bật WebGL phần mềm (SwiftShader) vì Chromium đã bỏ cách này vì lý do an toàn.
  - Video mẫu dùng để kiểm thử không có người. Test tự động chỉ xác nhận mô hình nhận diện tải và chạy được (web, và app đóng gói chạy với WebGL phần mềm vì máy test không có GPU). Phần dời được kiểm bằng vị trí mặt giả lập. Cần Mr. Thach thử trên video thật.
- **Chữ đuổi**:
  - Từ hiện đúng lúc nói khi có bản ghi lời nói (ElevenLabs) và chữ trong dòng phụ đề chưa bị sửa. Phụ đề nhập từ file SRT hoặc dòng đã sửa chữ thì thời điểm được chia đều theo độ dài từ, nên có thể lệch nhẹ.
  - Kiểu này không dùng viền chữ (chỉ có bóng đổ), vì viền đen làm từ đang nói trên ô màu khó đọc.
- **Xuất 30 khung/giây là mặc định mới** cho video gốc trên 30 khung/giây. Dự án cũ với video 50/60 khung/giây sẽ xuất ở 25/30 nếu không đổi lại "Theo video gốc" trong hộp Xuất video.
- **Phụ đề tự thu chữ** tối đa 25 %, chỉ khi thu xong vừa một dòng. Dòng dài hơn thì giữ cỡ và xuống dòng đều.
- **Màu của các bộ mới** chưa thử trên nhiều loại video. Video quá sáng (tường trắng bệnh viện) làm thẻ trắng của bộ Trắng – Xanh y tế ít nổi; nên bật "Làm mờ video nền" hoặc tăng độ tối ở nhóm "Video nền khi hiện".
- **Cửa sổ app**: trên màn hình nhỏ hơn 1440×900 (vùng làm việc), app mở ở chế độ phóng to. Chưa thử trên Windows thật.


## 16. Giới hạn của giai đoạn D (2.4, âm thanh)

- **Hạ nhạc khi có giọng**:
  - "Giọng" là mọi âm thanh to hơn ngưỡng trong âm thanh gốc (và các đoạn đánh dấu "Đây là giọng đọc"). App không phân biệt lời nói với tiếng động, tiếng nhạc có sẵn trong video gốc; video gốc ồn hoặc có nhạc nền thì nhạc thêm vào bị hạ gần như suốt. Khi đó tăng **Ngưỡng giọng** (ví dụ −30 dBFS) hoặc tắt hạ nhạc cho đoạn đó.
  - Mức giọng được đo một lần cho mỗi video nguồn (vài giây, chạy nền) rồi giữ trong bộ nhớ. Lần đầu bấm phát ngay sau khi thêm nhạc có thể chưa hạ cho tới khi đo xong; file xuất luôn đợi đo xong.
  - Âm thanh gốc kéo lệch khỏi hình (Lệch giây) vẫn được tính là giọng ở đúng chỗ nó phát.
- **Tiếng hiệu ứng**:
  - 10 loại tiếng do app tự tạo, kiểu "tiếng điện tử" sạch. Chưa có tiếng thu thật (giấy, cửa, tiếng người). Cần tiếng khác thì nhập vào **Tiếng của bạn**.
  - Tiếng gõ phím, click: bản web trên máy không có bộ mã hóa AAC sẵn (máy test Linux) dùng bộ mã hóa AAC dạng wasm, làm nhòe đầu các cú gõ nên trong file xuất nghe nhỏ hơn khi xem trước khoảng 2 dB. Bộ trộn đúng từng mẫu (đã kiểm bằng test); whoosh, ding, pop lệch không quá 0,1 dB. Windows dùng bộ mã hóa AAC của hệ điều hành, chưa đo.
  - Tiếng tự gắn chỉ đặt theo hoạt ảnh vào / ra mặc định của mẫu. Đổi kiểu hiệu ứng vào thành "Không" sau khi gắn thì tiếng không tự dời; bấm **Gắn tiếng cho mọi đồ họa** không gắn lại cho đồ họa đã có tiếng — xóa tiếng cũ rồi gắn lại.
  - Đồ họa có thời lượng 0,6 giây trở xuống không có tiếng lúc ẩn đi (quá sát tiếng lúc hiện ra).
- **Tiếng của bạn**: tối đa 30 giây, 20 MB mỗi file; được giải mã thành một kênh (mono) khi phát và khi xuất. File nằm trong kho của app trên từng máy (như font nhập); chuyển dự án sang máy khác thì phải nhập lại đúng file (app nhận ra qua mã SHA-256, đổi tên file vẫn nhận).
- **Hòa âm ở điểm cắt**:
  - Hòa âm nằm **sau** điểm cắt: đoạn trước đọc tiếp vài mili giây từ file nguồn. Đoạn trước kết thúc đúng cuối file nguồn thì không có gì để đọc tiếp, app dùng fade 5 ms như trước.
  - Ở xem trước, việc chuyển giữa hai thẻ video phụ thuộc trình duyệt (lệch vài chục mili giây so với file xuất là bình thường, như trước 2.4 D). Đường cong âm lượng giống file xuất nhưng thời điểm bắt đầu theo lúc chuyển thẻ. File xuất thì đúng từng mẫu.
  - Hai đoạn liền nhau cả trên timeline và trong nguồn (vừa tách, khác âm lượng): âm lượng chuyển dần trong 16 ms thay vì nhảy bậc.
- **Chuẩn hóa −14 LUFS (bản Windows)**:
  - Khi tiếng hiệu ứng to hơn hẳn giọng nói (tiếng hiệu ứng là phần to nhất của video), không đưa được về −14 LUFS mà không bóp méo tiếng hiệu ứng. FFmpeg (loudnorm) khi đó dừng ở mức thấp hơn (thử với tiếng giả lập: −17 LUFS). Thông báo sau khi xuất ghi đúng con số đo được. Cách xử lý: giảm âm lượng tiếng hiệu ứng (mặc định 80 %) rồi xuất lại.
  - Đỉnh được giữ ≤ −1 dBTP: loudnorm nhắm −1,5 dBTP; sau khi mã hóa AAC mà đo vẫn vượt −1 dBTP thì app mã hóa lại một lần, thấp hơn vừa đủ (độ to giảm tương ứng, thường dưới 0,5 dB). Mất thêm một lượt FFmpeg (khoảng 1–2 giây cho video 1 phút).
  - Bản web không có hai lựa chọn này (cần FFmpeg).

## 17. Giới hạn của giai đoạn E (2.4, AI đạo diễn đồ họa, AI học phong cách v3)

- **Chưa gọi Gemini thật**: môi trường làm việc không có API key.
  - AI đạo diễn đồ họa và phần đọc bộ phong cách của AI học phong cách mới chạy bằng provider giả lập (`?mockAI=1`).
  - Yêu cầu gửi Gemini (lời dặn, danh mục mẫu, lời nói, schema) được kiểm bằng unit test với fetch giả. Chưa biết Gemini thật bám schema và mật độ tốt đến đâu.
  - Bộ kiểm tra / kẹp luôn chạy sau câu trả lời. Mục sai bị bỏ hoặc chỉnh, và thông báo liệt kê từng mục.
- **Hai video mẫu không được đính kèm trong phiên này**, nên chưa nghiệm thu trên video thật:
  - video người nói + bộ Kem – Cam Serif;
  - `video_2.mp4` → bộ gần Kem – Cam Serif.

  Thay vào đó dùng video tổng hợp `tests/fixtures/kit_ref.mp4` có màu kem / cam / bạc hà và tiếng pop. Kết quả: bộ gần Kem – Cam Serif 97 %, sai lệch màu dưới 0,06 (OKLab).
- **AI đạo diễn đồ họa**:
  - Gửi tối đa 3000 từ (khoảng 15–20 phút lời nói). Phần sau không được đặt đồ họa.
  - Tránh mặt chỉ dùng khi đã chạy phân tích video (cần vị trí mặt). Chưa phân tích thì đồ họa đặt theo vị trí AI chọn.
  - Lời dặn cấm AI bịa số liệu, nhưng chữ trên đồ họa vẫn cần người dựng đọc lại trước khi xuất.
  - Chữ dài bị rút gọn theo giới hạn của bộ kiểm tra (48 ký tự, chữ định dạng 90), có thể cắt giữa ý. Sửa lại ở cột Thuộc tính.
- **AI học phong cách v3**:
  - **Màu**: không có AI đánh dấu khung có đồ họa thì app gom màu trên mọi khung. Tường sáng, áo trắng có thể bị lấy làm màu thẻ hoặc màu nền. Có AI thì chỉ dùng các khung có đồ họa.
  - **Mật độ**: ước lượng từ 16 khung, với giả định mỗi đồ họa hiện khoảng 2,8 giây. Sai số vài đồ họa mỗi phút; mức Ít / Vừa / Dày thường đúng.
  - **Tiếng hiệu ứng**: chỉ bắt tiếng ngắn (pop, click, ting). Bỏ sót tiếng "vút" dài; nhạc có trống dồn có thể bị đếm nhầm. Đây là ước lượng, nên bảng tóm tắt ghi "ước lượng".
  - **Font**: chỉ chọn được trong 25 font của app. Font riêng của video mẫu không dựng lại được; tiêu đề nghiêng chỉ có khi font gần nhất có kiểu nghiêng.
  - **Mẫu đồ họa**: nhãn mẫu do AI gán theo danh mục 34 mẫu. Đồ họa không có mẫu tương tự trong app sẽ không học được.
  - **Đổi phong cách khi đang dùng bộ "Học: …"**: học hoặc mở một phong cách khác thì giao diện đồ họa chưa đổi ngay. Bấm "Áp dụng bộ phong cách" (hoặc chạy AI đạo diễn đồ họa, nó tự áp lại) để đổi.
- Bản web xem trước được đồ họa do AI đặt. Xuất video có đồ họa vẫn chỉ ở bản Windows (quyết định 2).

## 18. Giới hạn của "AI edit Video" có duyệt (2.4, Bước 1 / Bước 2)

- **ElevenLabs và từ đệm**: tài liệu Speech to Text (SDK `@elevenlabs/elevenlabs-js` 2.81.0, trường `no_verbatim`) ghi: `true` thì bản chép lời bỏ từ đệm, câu nói hỏng và tiếng không phải lời; hỗ trợ từ `scribe_v2`. App gửi rõ `no_verbatim=false` để giữ từ đệm (mặc định của API cũng là giữ). Không có tham số nào buộc Scribe ghi **mọi** tiếng "ừm": tiếng nhỏ, ngắn hoặc dính vào chữ bên cạnh vẫn có thể bị bỏ. App bù bằng tìm **tiếng nói không có chữ** theo mức âm thanh.
  - `keyterms` (thiên về các từ cho trước) có, nhưng tính thêm 20 % phí và dùng cho thuật ngữ, không phải từ đệm: không bật.
  - `tag_audio_events` để `false`: tiếng cười, vỗ tay không vào lời.
  - Môi trường làm việc không gọi được ElevenLabs / Gemini thật (proxy chặn `api.elevenlabs.io`, không có key). Unit test chỉ kiểm tra yêu cầu gửi đi qua fetch giả; luồng 2 bước chạy bằng provider giả lập.
- **Tiếng nói không có chữ** tìm theo mức âm thanh giữa hai từ: mức thấp hơn lời nói (trung vị) 6–22 dB và trên ồn nền, dài từ 0,15 giây (chỉnh được).
  - Tiếng thở mạnh, tiếng động sát micro, tiếng cười ngắn có thể bị báo là `{ừm?}`. Nghe thử trước khi cắt.
  - Tiếng "ừm" rất nhỏ (gần mức ồn nền) hoặc ngắn hơn ngưỡng bị bỏ sót.
  - Không xét 0,12 giây sau đuôi và 0,06 giây trước đầu mỗi từ, vì mốc chép lời không tuyệt đối chính xác: "ừm" dính sát chữ có thể không thấy.
  - Tiếng nằm trong khoảng lặng dài mà AI đã đề xuất cắt thì cắt cùng khoảng lặng, không hiện riêng.
  - Chế độ giả lập (`?mockAI=1`) không đo mức âm thanh, trừ khi thêm `&mockEnergy=1`.
- **Đổi ngưỡng "dài từ … giây" trước khi cắt** viết lại Kịch bản duyệt (giữ các chỗ đã sửa). Tiếng không còn đạt ngưỡng mất dấu `{ừm?}`; chỗ đó do luật khoảng lặng quyết định.
- **Đọc Kịch bản duyệt**: chữ được căn với từng từ của bản chép lời bằng so khớp chuỗi và độ giống chữ.
  - Gõ thêm chữ không có trong lời nói thì bị bỏ (không thêm được lời).
  - Sửa nhiều chữ liền nhau ở một chỗ có thể ghép nhầm từ: xem hộp xác nhận (số từ cắt thêm, số chữ sửa) trước khi cắt.
  - Không đổi được thứ tự đoạn: thứ tự theo mốc **Nguồn**.
- **Bước 2 tính theo timeline lúc chạy Bước 1.** Timeline đổi sau Bước 1 (cắt, kéo, thêm đoạn) thì app hỏi: Hủy, chạy lại Bước 1, hoặc "Vẫn cắt theo bản duyệt" (chỉ cắt thêm, không lấy lại phần đã cắt). Riêng Bước 2 chạy lại ngay sau Bước 2 thì thay lần cắt trước (một Hoàn tác vẫn về trước khi cắt).
- **Rà từ đệm**: "à, ạ, thì, là…" chỉ ghi "có thể là từ đệm" và không tích sẵn, vì app không phân biệt được nghĩa. Từ đệm bị bản chép lời gộp vào từ khác thì không thấy.
- **Nghe thử** trong Rà từ đệm phát trên timeline (1 giây trước, 0,6 giây sau). Chỗ đã bị cắt không nghe được.
- **SRT**: theo định dạng file mẫu (UTF-8 không BOM, xuống dòng LF, số thứ tự, `00:00:00,000 --> 00:00:01,900`). Bản trước xuất CRLF. Tên file không dấu (`…_SRT-sau-cat_gio-video-da-dung.srt`, `…_SRT-ban-duyet_gio-video-goc.srt`) để tải lên nền tảng không lỗi tên.
  - SRT bản duyệt xuất từ phụ đề trên timeline: dòng vắt qua chỗ cắt kéo dài qua cả phần đã cắt (giờ gốc).
  - Nhập SRT giờ gốc: dòng vắt qua chỗ cắt hiện ở chỗ đầu tiên câu đó còn lại; dòng nằm trọn trong phần cắt bị bỏ (thông báo ghi số dòng bị bỏ).
- **Bản chép lời có sẵn** trong dự án được dùng lại (không gửi lại âm thanh). Muốn chép lời lại (ví dụ để chắc có `no_verbatim=false`), mở video lại vào dự án mới.
