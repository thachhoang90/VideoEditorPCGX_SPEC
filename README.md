# Video Editor PCGX - thsky

Công cụ chuyển video ngang dài (16:9) thành video dọc ngắn cho YouTube Shorts, TikTok, Facebook Reels. Chạy hoàn toàn trong trình duyệt (không có server). Trên Windows có **bản cài đặt** (kèm FFmpeg, yt-dlp, tự cập nhật) và **bản portable lite** một file `.exe`.

- **Tự động reframe:** bấm "Chạy phân tích video" để app phân tích và đặt khung dọc (mặc định 9:16) bám theo khuôn mặt, người hoặc vùng chuyển động; nhảy thẳng tại điểm chuyển cảnh.
- **Chọn đoạn:** cắt tay trên timeline, hoặc bấm **Chuyển Short thủ công** (offline, có seed) / **Chuyển Short bằng AI** (ElevenLabs chép lời + Gemini chọn đoạn) để app tự xếp đoạn lên timeline rồi sửa tiếp.
- **Sửa nhanh nhiều đoạn:** chọn nhiều đoạn (Ctrl/Shift+click, kéo vùng, Ctrl+A) để chỉnh đồng loạt tốc độ (0,25–4×, giữ cao độ giọng), âm lượng, chế độ/vị trí khung cắt, zoom; xóa, nhân bản, kéo đổi thứ tự cả nhóm.
- **Thư viện Âm thanh / Ảnh:** tải nhạc nền, giọng đọc, logo, hình minh họa; kéo xuống timeline để thay âm thanh gốc hoặc trộn chung, chèn ảnh lên khung. Làn Ảnh có nhiều lớp (logo + hình minh họa cùng lúc), lớp trên đè lớp dưới.
- **Phụ đề:** "Tạo phụ đề tự động AI" (ElevenLabs), nhập/xuất `.srt`, chỉnh từng dòng trên timeline, gắn phụ đề vào hình khi xuất. Phụ đề tự đi theo lời nói khi cắt, xóa, đổi thứ tự, đổi tốc độ đoạn video.
- **Dựng tự do như CapCut:** làn video kéo tự do (Hút dính mặc định tắt, bật để dồn liền), chèn ảnh giữa video, kéo tách âm thanh gốc khỏi hình, nhóm nhiều mục (Ctrl+G), cột Thuộc tính chia tab Video / Âm thanh / Ảnh / Phụ đề (tỷ lệ, vị trí, lật ngang, chỉnh màu, tốc độ…).
- **AI edit Video (tối ưu video có thoại):** tự cắt khoảng lặng, à/ừ/ừm, lặp từ, nói vấp, câu nói lại (giữ lần sau cùng), lời hậu trường; điểm cắt đặt vào chỗ âm thanh lặng nhất; **morph cut** làm mượt chỗ cắt (không giật hình); **Tóm tắt kịch bản cắt** và **Phụ đề sau cắt** sửa được rồi áp dụng lại vào video. **Mặc định có duyệt, 2 bước**: Bước 1 *Chép lời + AI đề xuất* ra **Kịch bản duyệt** (timeline chưa đổi; chỗ cắt nhỏ đánh dấu `[-ừm-]` ngay trong câu, khối lớn `[CẮT BỎ …]`, tiếng nói không có chữ `{ừm? 0,3s}`), sửa trực tiếp, tải / mở lại `.txt`; **Rà từ đệm còn sót** (nghe thử, tích để cắt) trước và sau khi cắt; Bước 2 *Duyệt và cắt* căn theo mốc từng từ rồi cắt, làm mượt, tạo phụ đề trong một bước Hoàn tác. Hai loại SRT ghi rõ trong tên file: *SRT sau cắt (giờ video đã dựng, để đăng)* và *SRT bản duyệt (giờ video gốc)*. Chế độ cũ *Cắt luôn, không duyệt* vẫn chọn được.
- **AI học phong cách:** đo công thức dựng của một video mẫu (YouTube hoặc file: nhịp cắt, zoom, chuyển cảnh, phụ đề, B-roll, nhạc nền), lưu `.style.json` và **áp dụng vào video đang dựng**. Từ 2.4 nằm trong tab AI short video / AI edit Video, phong cách đã học lưu trong dự án và tự áp sau Chuyển Short, Tối ưu video có thoại. **Bản 2.4 học cả bộ phong cách đồ họa** của video mẫu: bảng màu đo trên các khung có đồ họa, font gần nhất trong 25 font, kiểu phụ đề, mẫu đồ họa hay dùng, mật độ, có tiếng hiệu ứng hay không (`.style.json` v3, vẫn mở được file cũ). Bấm **Áp dụng bộ phong cách** hoặc **Áp dụng + AI đạo diễn đồ họa**.
- **Bố cục kéo được:** kéo đổi độ rộng cột trái / phải và chiều cao timeline.
- **Video phủ (2.4):** đặt bản quay màn hình, B-roll lên trên hình chính, có keyframe vị trí / cỡ / độ mờ / xoay, bo góc, viền, bóng đổ, khung cửa sổ macOS hoặc điện thoại, nghiêng 3D, âm lượng riêng; hiệu ứng vào / ra có sẵn (trượt, phóng to dần, hiện dần). Xem trước và file xuất vẽ cùng một cách.
- **Đồ họa chữ động (2.4):** làn **Đồ họa** nhiều lớp nằm trên cùng, mẫu **Chữ** với 8 kiểu có sẵn (hộp vàng từ khóa, serif hai tầng mờ → nét, tiêu đề pop, gõ chữ, gạch ngang, đếm số, karaoke, gradient phát sáng). Chữ giàu định dạng (đậm, nghiêng, hộp đánh dấu, màu, font từng đoạn), viền, bóng, phát sáng, gradient, hộp nền, hoạt ảnh từng từ / từng ký tự, hiệu ứng vào / nhấn / ra. **Bản Windows xuất đúng như xem trước; bản web chỉ xem trước** (video xuất trên web không có lớp đồ họa, app báo rõ).
- **Thư viện 34 mẫu đồ họa, 55 mục (2.4):** tiêu đề, thẻ tính năng, chip, checklist, trích dẫn, giá đếm, vòng phần trăm, biểu đồ cột, ô chat, bình luận, thông báo, sơ đồ, khung điện thoại, REC, hạt lấp lánh… Có ảnh thu nhỏ, tìm kiếm có / không dấu, kéo thả.
- **Bố cục khung hình (2.4):** làm mờ + tối video nền khi thẻ hiện, chia đôi (người nói thu vào thẻ), nền toàn màn hình (gradient, lưới, hạt), phóng to theo từ nhấn. Xem trước và file xuất vẽ giống nhau.
- **7 bộ phong cách (2.4):** Đen – Vàng, Kem – Cam Serif, Trắng – Xanh y tế, Hồng pastel, Neon tím, Xanh lá tươi, Đỏ tin tức. Bấm một lần là đổi màu, font của mọi đồ họa, kiểu phụ đề và chuyển cảnh ở điểm cắt; Ctrl+Z một lần để về như cũ.
- **AI đạo diễn đồ họa (2.4):** AI đọc lời nói của phần đã dựng, danh mục 34 mẫu, bộ phong cách và thư viện, rồi đặt bản nháp đồ họa: tiêu đề hook, thẻ ý chính, số liệu, danh sách, phóng to theo từ nhấn, từ nhấn trong phụ đề, tiếng hiệu ứng. Mật độ Ít / Vừa / Dày. App kiểm tra và kẹp từng mục (mẫu có thật, chữ không quá dài, thời gian trong video, không che mặt). Một lần Ctrl+Z bỏ cả bản nháp; chạy lại chỉ thay đồ họa do AI đặt.
- **Kế hoạch đồ họa `.graphics.json` (2.4):** xuất / nhập toàn bộ lớp đồ họa dạng văn bản (tab Đồ họa), để sửa tay hoặc nhờ Claude viết rồi nhập vào app; khi nhập chọn **Thay toàn bộ** hay **Thêm vào**. Định dạng ở [docs/timeline-schema.md](docs/timeline-schema.md).
- **Tránh mặt (2.4):** thêm đồ họa thì app nhận diện mặt người nói (offline) và dời đồ họa lên / xuống để không che mặt; Ctrl+Z để đặt lại, nút "Tránh mặt" để làm lại.
- **Xuất 30 khung/giây (2.4):** video gốc 50/60 khung/giây mặc định xuất 25/30 cho nhanh gần gấp đôi; chọn "Theo video gốc" nếu cần mượt như gốc.
- **25 font có dấu tiếng Việt (2.4)**, ô chọn font hiện câu mẫu tiếng Việt; nhập font riêng .ttf / .otf / .woff2 (nút ở đầu danh sách font, hoặc mục "Font của tôi" trong tab Đồ họa).
- **Phụ đề kiểu mới (2.4):** Đánh dấu vàng, Serif nhấn, Karaoke, Chữ đuổi (nói đến đâu chữ hiện đến đó); bấm vào từ để nhấn mạnh. Dòng hơi dài tự thu chữ, dòng dài xuống dòng đều. Các kiểu này xuất được trên bản Windows; bản web xuất theo kiểu Cổ điển.
- **Âm thanh (2.4):** nhạc nền **tự nhỏ đi khi có người nói** (mức hạ, ngưỡng, thời gian xuống / lên chỉnh được, đường mức nhạc vẽ trên timeline). **10 loại tiếng hiệu ứng do app tự tạo** (whoosh, swoosh, pop, click, tick, gõ phím, ding, tiền, lấp lánh), có biến thể, độ dài, độ sáng; dùng tự do không lo bản quyền. Làn **Tiếng hiệu ứng** riêng; bật **Tự gắn tiếng hiệu ứng** thì đồ họa thêm vào có sẵn tiếng khớp hoạt ảnh, tiếng đi theo đồ họa. Nhập tiếng riêng .wav / .mp3 / .m4a. **Hòa âm 16 ms ở điểm cắt** cho hết tiếng "bụp" mà không lệch khẩu hình. Xem trước và file xuất nghe như nhau.
- **Công cụ trên bản Windows (2.4):** video HEVC (quay bằng điện thoại) không mở được thì app hỏi rồi tạo bản proxy H.264 bằng FFmpeg; tải YouTube ghép sẵn hình và tiếng; **chuẩn hóa âm lượng −14 LUFS** (đỉnh giữ ≤ −1 dBTP) và **lọc ồn giọng nói** ở tab Âm thanh: FFmpeg tạo bản sao đã xử lý, nghe trước được và dùng luôn khi xuất.
- **Tiện ích dựng (2.4):** tỉ lệ khung **Gốc** (giữ tỉ lệ video, mặc định của dự án mới; Chuyển Short tự đổi sang 9:16); timeline kiểu CapCut (làn Video, Khung, Âm thanh gốc ghim dưới cùng) và **khóa làn**; kéo phụ đề, kéo góc đổi cỡ ngay trên khung xem trước.
- **Xuất MP4 dọc** H.264 + AAC 720p/1080p, ghi thẳng ra ổ đĩa. Xuất xong có hộp thoại **Về màn hình dựng** (bản Windows thêm **Mở thư mục chứa file**), tắt được trong Cài đặt.

Phiên bản trong mã: **2.4.0** (giai đoạn A, B, C, D và E của kế hoạch 2.4; chưa có Release 2.4, bản phát hành mới nhất là 2.3.8). Xem [CHANGELOG.md](CHANGELOG.md). Trong app, nút **i** trên thanh trên mở hướng dẫn sử dụng đầy đủ.

Mọi chức năng chạy offline, trừ hai lời gọi API (ElevenLabs, Gemini). Video gốc không rời khỏi máy.

![Giao diện sau khi tạo phương án AI](docs/screenshots/05-danh-sach-phuong-an-ai.png)

Thêm ảnh: [Kịch bản duyệt (2.4)](docs/screenshots/31-kich-ban-duyet.png) · [Rà từ đệm còn sót (2.4)](docs/screenshots/32-ra-tu-dem-truoc-cat.png) · [AI edit Video 2 bước sau khi cắt (2.4)](docs/screenshots/33-ai-edit-hai-buoc-sau-cat.png) · [xuất 2 loại SRT (2.4)](docs/screenshots/34-xuat-hai-loai-srt.png) · [AI đạo diễn đồ họa (2.4)](docs/screenshots/29-ai-dao-dien-do-hoa.png) · [bộ phong cách học được từ video mẫu (2.4)](docs/screenshots/30-bo-phong-cach-hoc-duoc.png) · [phụ đề Chữ đuổi (2.4)](docs/screenshots/27-phu-de-chu-duoi.png) · [bộ Trắng – Xanh y tế (2.4)](docs/screenshots/28-bo-phong-cach-y-te.png) · [bộ Đen – Vàng (2.4)](docs/screenshots/21-bo-phong-cach-den-vang.png) · [bộ Kem – Cam Serif (2.4)](docs/screenshots/22-bo-phong-cach-kem-cam.png) · [55 mẫu đồ họa (2.4)](docs/screenshots/26-thu-vien-mau.png) · [dựng lại 15 giây theo bộ Kem – Cam (2.4)](docs/screenshots/24-dung-lai-kem-cam.png) · [làn Đồ họa (2.4)](docs/screenshots/15-do-hoa.png) · [25 font tiếng Việt (2.4)](docs/screenshots/16-font-tieng-viet.png) · [phụ đề kiểu mới (2.4)](docs/screenshots/17-phu-de-kieu-moi.png) · [cảnh mẫu: xem trước | file xuất (2.4)](docs/screenshots/18-canh-mau-hop-vang.png) · [Video phủ khung macOS (2.4)](docs/screenshots/14-video-phu.png) · [AI edit Video (2.3.8)](docs/screenshots/10-toi-uu-video-co-thoai.png) · [tóm tắt kịch bản cắt (2.3.8)](docs/screenshots/12-tom-tat-kich-ban-cat.png) · [áp dụng phong cách (2.3.8)](docs/screenshots/13-ap-dung-phong-cach.png) · [AI học phong cách (2.3.6)](docs/screenshots/11-ai-hoc-phong-cach.png) · [ảnh nhiều lớp (2.2.5)](docs/screenshots/09-anh-nhieu-lop.png) · [chọn nhiều + thư viện + phụ đề](docs/screenshots/08-chon-nhieu-thu-vien-phu-de.png) · [màn hình trống](docs/screenshots/01-man-hinh-trong.png) · [sau khi nạp](docs/screenshots/02-sau-khi-nap.png) · [reframe, xem khung gốc](docs/screenshots/03-sau-reframe-khung-goc.png) · [xác nhận gửi dữ liệu](docs/screenshots/04-xac-nhan-gui-du-lieu.png) · [hộp thoại xuất](docs/screenshots/06-hop-thoai-xuat.png) · [cài đặt](docs/screenshots/07-cai-dat.png)

## Yêu cầu

- Google Chrome hoặc Microsoft Edge bản mới trên Windows (cần WebCodecs và File System Access). Trình duyệt khác sẽ thấy cảnh báo.
- Video đầu vào: MP4/MOV/MKV với H.264 chạy chắc chắn. HEVC/H.265, VP9, AV1 chỉ chạy nếu máy giải mã được. Nếu không giải mã được:
  - bản Windows có FFmpeg: app hỏi rồi tạo bản proxy H.264 (lưu trong thư mục dữ liệu app, lần sau mở lại dùng luôn);
  - bản web: app báo bằng tiếng Việt và gợi ý chuyển sang H.264 (HandBrake preset "Fast 1080p30" hoặc `ffmpeg -i vao.mkv -c:v libx264 -crf 20 -c:a aac ra.mp4`).

## Dùng bản web

Mở link GitHub Pages: `https://thachhoang90.github.io/VideoEditorPCGX_SPEC/` (workflow "Deploy GitHub Pages" deploy mỗi khi nhánh mặc định của repo được cập nhật, xem mục "Phát hành").

1. **Nhập video:** bấm "Nhập video" hoặc kéo thả file vào cửa sổ. App chỉ đọc thông tin file, **chưa phân tích**. Bấm nút xanh **Chạy phân tích video** ngay dưới khung nhập video khi cần: app tìm chuyển cảnh, khoảng lặng, khuôn mặt/chủ thể (có % tiến độ, dừng được, giao diện vẫn dùng được trong lúc chạy). Kết quả dùng cho khung dọc tự bám chủ thể, ảnh thu nhỏ và sóng âm trên timeline, điểm cắt của "Chuyển Short". Bấm "Chuyển Short" khi chưa phân tích thì app hỏi phân tích trước hay chạy luôn. Nút **Dự án mới** (cạnh "Lưu") đóng dự án hiện tại và bắt đầu phiên mới; có thay đổi chưa lưu thì app hỏi lưu trước.
2. **Xem trước:** khung giữa hiện đúng khung dọc đầu ra. Bấm "Xem khung gốc" để thấy toàn bộ khung 16:9 với hộp cắt: kéo hộp để đặt khung thủ công (tạo keyframe tại kim phát), kéo góc để zoom, ở tỉ lệ "Tự do" kéo mép để đổi tỉ lệ.
3. **Chọn đoạn:**
   - Chọn thời lượng mục tiêu (15/30/45/60/90/180 giây hoặc tự nhập).
   - **Chuyển Short thủ công:** chạy ngay, không cần mạng. Mở "Tùy chọn chọn đoạn thủ công" để chỉnh độ dài mỗi đoạn, kiểu chọn (Rải đều / Ngẫu nhiên / Ưu tiên đoạn sôi động), giữ thứ tự, bỏ qua đầu/cuối, seed. "Trộn lại" đổi seed để ra phương án khác; cùng seed luôn ra cùng kết quả.
   - Chuyển Short nằm trong tab **AI short video**, Tối ưu video có thoại nằm trong tab **AI edit Video** ở cột trái (2.3.8; các tab tự xuống hàng khi cột hẹp).
   - **AI edit Video có duyệt** (mặc định, tab AI edit Video): bấm **Bước 1: Chép lời + AI đề xuất**. App chép lời (ElevenLabs, giữ nguyên từ đệm), Gemini và luật tự động đề xuất chỗ cắt, app tìm thêm tiếng nói không có chữ theo mức âm thanh, rồi mở **Kịch bản duyệt** (định dạng như bản tóm tắt kịch bản: đoạn `[ĐOẠN … | Nguồn: …]`, khối `[CẮT BỎ …]`). Timeline chưa đổi. Bỏ dấu `[- -]` để giữ, xóa chữ để cắt thêm, sửa chữ chỉ đổi phụ đề, xóa `{ừm? …}` để cắt tiếng đó; **Rà từ đệm còn sót** liệt kê từ đệm và tiếng không có chữ còn lại (nghe thử, tích để đánh dấu cắt). **Tải .txt** / **Mở .txt…** để sửa ở chỗ khác. Bấm **Bước 2: Duyệt và cắt**: app cắt theo bản đã duyệt, làm mượt, tạo phụ đề, áp phong cách đã học; một lần Ctrl+Z về đúng trước Bước 2. Sau khi cắt vẫn có nút **Rà từ đệm còn sót** dưới tab (cắt thẳng trên timeline).
   - **Phụ đề SRT** chỉ là đầu ra: **Xuất .srt** hỏi *SRT sau cắt (giờ video đã dựng, để đăng)* hay *SRT bản duyệt (giờ video gốc)*; tên file ghi rõ loại (`<tên>_SRT-sau-cat_gio-video-da-dung.srt`, `<tên>_SRT-ban-duyet_gio-video-goc.srt`), UTF-8, xuống dòng LF. **Nhập .srt** trên timeline đã cắt hỏi file tính giờ theo video gốc hay video đã dựng.
   - **Cắt luôn, không duyệt** (chọn ở mục Cách làm): **Tối ưu video có thoại bằng AI (cắt luôn)**, app hỏi *Xác nhận tối ưu video* / *Hủy, quay lại*. Xác nhận thì app chép lời bằng ElevenLabs (dùng lại bản chép lời đã có nếu có), Gemini đọc bản chép lời tìm câu nói lại / nói vấp, cộng các quy tắc tự động (khoảng lặng dài hơn 0,6 giây, tiếng đệm à/ừ/ừm/ờ, lặp từ), rồi tự cắt. Với câu nói lặp lại, app giữ **lần nói sau cùng**. **Nhật ký tối ưu** ngay dưới nút liệt kê từng chỗ đã cắt (mốc thời gian, lý do, lời bị bỏ); bấm một dòng để nhảy tới. Phụ đề được tạo lại theo lời còn lại (tắt được). "Tùy chọn tối ưu" bật/tắt từng loại, lời hậu trường, ngưỡng khoảng lặng. Hoàn tác được.
     - **Làm mượt điểm cắt** (2.3.8): Morph cut (đo chuyển động, uốn và hòa trộn ~0,24 giây để người nói trượt mượt về vị trí mới), Hòa trộn nhanh, hoặc Đổi cỡ khung xen kẽ 100 % ↔ 112 %.
     - **Tóm tắt kịch bản cắt** / **Phụ đề sau cắt** (2.3.8): xem, sửa, tải về; bấm Cập nhật → đồng ý áp dụng thì app cắt lại video và phụ đề theo nội dung đã sửa.
   - **Chuyển Short bằng AI:** cần key Gemini (xem dưới). Lần đầu gửi dữ liệu, app hỏi xác nhận và ghi rõ dữ liệu nào gửi tới ai, dung lượng ước tính. Kết quả là danh sách phương án (tiêu đề, câu hook, điểm, thời lượng); phương án điểm cao nhất tự nạp lên timeline, bấm phương án khác để nạp.
   - **Tùy chọn AI:** *Video không lời* = không gửi âm thanh tới ElevenLabs, Gemini chọn đoạn theo hình ảnh từng cảnh. *Cho phép đảo thứ tự* = AI được đưa đoạn hay nhất lên đầu; bỏ tích (mặc định) thì các đoạn luôn theo thứ tự thời gian gốc, hợp với video kể chuyện. *Phân tích sâu (nhánh không lời)* = gửi thêm bản 360p cho Gemini xem chuyển động liên tục; bấm nút **i** bên cạnh để xem giải thích đầy đủ.
4. **Âm thanh, ảnh, phụ đề:**
   - Tab **Âm thanh** (cột trái): tải MP3/WAV/M4A/OGG/FLAC. Kéo file xuống làn **Âm thanh gốc** để *thay* âm thanh nền (tiếng gốc tự tắt, bật lại ở biểu tượng loa đầu làn), hoặc xuống làn **Âm thanh thêm** để trộn chung. Nút "Thay âm thanh gốc" và nút "+" trong danh sách làm việc tương tự tại kim phát. Đoạn âm thanh thêm chỉnh được âm lượng, tốc độ, fade in/out, kéo mép để cắt.
   - Tab **Ảnh**: tải PNG/JPG/WebP/GIF/SVG, kéo xuống làn **Ảnh** hoặc bấm "+". Kéo ảnh và góc ảnh ngay trên khung xem trước để đặt vị trí, cỡ; cột phải có nút "Hiện suốt video", "Vừa khung", "Góc trên phải", độ đậm.
   - **Nhiều ảnh cùng lúc (lớp):** làn Ảnh có nhiều hàng; ảnh ở hàng trên nằm đè ảnh ở hàng dưới. Ảnh thêm vào trùng thời gian với ảnh khác tự sang hàng mới. Kéo ảnh lên/xuống trên timeline để đổi lớp (luôn có một hàng trống phía trên), hoặc dùng "Đưa lên lớp trên" / "Đưa xuống lớp dưới" ở cột phải. Tối đa 8 lớp.
   - **Phụ đề:** bấm **Tạo phụ đề tự động AI** ở thanh trên (cần key ElevenLabs; app chỉ gửi âm thanh của phần đã dựng, hoặc dùng lại bản chép lời đã có trong dự án mà không tốn thêm credit). Có thể nhập/xuất `.srt`, sửa chữ (bấm đúp vào dòng phụ đề), kéo dòng/kéo mép để chỉnh thời gian, đổi cỡ chữ, vị trí, viền, nền mờ. Tùy chọn "Gắn phụ đề vào hình khi xuất" bật sẵn. Sau khi có phụ đề, cứ sửa đoạn video thoải mái: tách, xóa, cắt mép, kéo đổi thứ tự, nhân bản, đổi tốc độ thì phụ đề tự đi theo lời nói.
   - **Đồ họa** (tab Đồ họa ở cột trái): chọn **Bộ phong cách** (7 bộ hoặc Mặc định) ở đầu tab. Tìm mẫu trong thư viện (gõ có dấu hay không dấu đều được), bấm một mẫu để thêm tại kim phát hoặc kéo xuống làn **Đồ họa**. Nhóm **Bố cục** đổi cả khung video: làm mờ nền, chia đôi, nền toàn màn hình, phóng to theo từ nhấn. Chỉnh ở tab **Đồ họa** của cột Thuộc tính: chữ (thanh định dạng: đậm, nghiêng, hộp đánh dấu, gạch, chữ to, màu, font cho đoạn bôi đen), font, hiệu ứng, vị trí, hoạt ảnh chữ, vào / nhấn / ra. Bấm một kiểu có sẵn để đổi nhanh cả bộ hiệu ứng, chữ đã gõ được giữ. Làn có nhiều hàng như làn Ảnh; kéo, cắt mép, tách, nhóm, hoàn tác như các làn khác.
   - **Font:** ô chọn font có 25 font đã kiểm tra đủ dấu tiếng Việt, chia nhóm (không chân, tiêu đề, có chân, viết tay). **Nhập font (.ttf, .otf, .woff2)** ở đầu danh sách, hoặc ở mục **Font của tôi** trong tab Đồ họa: font được giữ trên máy này, dự án chỉ ghi tên; mở trên máy khác thì app báo font cần nhập lại.
   - **Kiểu phụ đề** (tab Phụ đề): Cổ điển, Đánh dấu vàng, Serif nhấn, Karaoke, Chữ đuổi; màu nhấn, font. Chọn một dòng rồi bấm vào từ trong "Bấm từ để nhấn mạnh".
5. **Sửa trên timeline:** kéo mép đoạn để cắt, `S` tách tại kim phát, `Delete` xóa, `Ctrl+D` nhân bản. Đoạn do AI (tím) hoặc thuật toán (cam) chọn có màu riêng, rê chuột để xem lý do.
   - **Hút dính** (mặc định tắt): kéo đoạn video tự do, có thể để khoảng trống (xuất ra màn đen). Bật Hút dính thì các đoạn dồn liền nhau, xóa/cắt tự lấp chỗ trống và kéo đoạn là đổi thứ tự. **Bắt điểm**: mép đoạn tự dính vào mép đoạn khác và kim phát khi kéo.
   - **Âm thanh gốc** kéo sang trái/phải được để tách tiếng khỏi hình (chỗ cũ thành khoảng lặng); tab Âm thanh bên phải có "Gắn lại với hình".
   - **Tiếng hiệu ứng** (tab Âm thanh ở cột trái, dưới thư viện âm thanh): bấm ▶ để nghe, kéo xuống làn **Tiếng hiệu ứng** hoặc bấm + để thêm ở kim phát. **Tự gắn tiếng hiệu ứng** (mặc định tắt) thêm tiếng cho mỗi đồ họa mới; **Gắn tiếng cho mọi đồ họa** gắn cho đồ họa đang có (một lần Ctrl+Z bỏ hết). **Tiếng của bạn**: nhập file tiếng riêng, giữ trên máy như font nhập.
   - **Ảnh giữa video**: thả ảnh vào làn Video (hoặc nút phim ở dòng ảnh trong thư viện) để chèn ảnh thành một đoạn giữa các đoạn video.
   - **Nhóm**: `Ctrl`+click để chọn mục ở nhiều làn, `Ctrl+G` để nhóm (bấm một mục là chọn cả nhóm, kéo/xóa cùng nhau), `Ctrl+Shift+G` bỏ nhóm.
   - **Cột Thuộc tính** chia tab **Video** (Tỷ lệ thu phóng, Vị trí X/Y, căn, Lật ngang, chế độ khung, tốc độ, Điều chỉnh màu: sáng / tương phản / bão hòa), **Âm thanh** (âm lượng, lệch tiếng, fade, hòa âm ở điểm cắt, hạ nhạc khi có giọng; tiếng hiệu ứng: loại, biến thể, độ dài, độ sáng), **Video phủ**, **Ảnh** (ảnh phủ), **Đồ họa**, **Phụ đề**. Tab tự chuyển theo mục đang chọn.
6. **AI học phong cách** (mục "AI học phong cách" trong tab AI short video hoặc AI edit Video, nút **Học từ video mẫu…**): dán link YouTube (bản Windows tự tải về thư mục tạm bằng yt-dlp; lần đầu app hỏi tải yt-dlp từ GitHub) hoặc chọn file video trên máy. App đo độ dài mỗi cảnh, nhịp cắt, hook 3 giây đầu, zoom/rung, B-roll, nhạc nền, tiếng hiệu ứng ngắn; gom cụm màu trên 16 khung hình. Có key Gemini thì AI xem 16 khung hình để đọc kiểu phụ đề, hook, khung nào có đồ họa, giống mẫu nào, font. Xem bảng tóm tắt tiếng Việt và **bộ phong cách học được** (bảng màu, font, kiểu phụ đề, mẫu hay dùng, mật độ, bộ có sẵn gần nhất), đặt tên rồi **Lưu công thức (.style.json)**. **Áp dụng bộ phong cách** đổi màu, font, kiểu phụ đề, chuyển cảnh; **Áp dụng + AI đạo diễn đồ họa** đặt thêm bản nháp đồ họa theo mẫu và mật độ học được (một lần Ctrl+Z bỏ hết). Video tải về bị xóa ngay sau khi phân tích; chỉ lưu số liệu và mô tả. Chỉ phân tích video bạn được phép dùng.
7. **AI đạo diễn đồ họa** (tab AI edit Video): chọn mật độ và bộ phong cách, bấm **Tạo bản nháp đồ họa bằng AI**. Cần lời nói (bản chép lời hoặc phụ đề); chưa có thì app đề nghị tạo phụ đề trước. Xem báo cáo, sửa từng đồ họa như bình thường, hoặc **Bỏ bản nháp AI**.
8. **Xuất video:** bấm "Xuất video", chọn 720p / 1080p / theo độ phân giải gốc của vùng cắt và mức chất lượng, chọn nơi lưu. Xuất xong app đọc lại file để kiểm tra thời lượng và kích thước khung. **Bản web không xuất được lớp đồ họa, bố cục** và phụ đề kiểu mới (vẽ thành kiểu Cổ điển): hộp Xuất video ghi rõ số mục bị thiếu. Dùng bản Windows để xuất đủ.
9. **Lưu dự án:** "Lưu" (`Ctrl+S`) ghi file `<tên>.timeline.json` (không chứa API key). App còn tự lưu vào trình duyệt mỗi 30 giây và khi đóng; lần mở sau sẽ hỏi khôi phục. Bản web không giữ được đường dẫn file nên khi mở lại dự án cần chọn lại video nguồn; app kiểm tra khớp bằng tên + dung lượng + hash 1 MB đầu. Schema file mô tả ở [docs/timeline-schema.md](docs/timeline-schema.md) để có thể nhờ AI tạo/sửa file rồi mở vào app.

### Phím tắt

| Phím | Tác dụng |
|---|---|
| Space | Phát / dừng |
| ← / → | Lùi / tiến 1 khung (Shift: 10 khung) |
| Click / Ctrl+click / Shift+click | Chọn một / thêm-bớt / chọn dải đoạn (mọi làn) |
| Kéo trên vùng trống của làn | Chọn nhiều đoạn bằng khung chọn |
| Ctrl+A | Chọn tất cả đoạn trong làn đang chọn |
| S | Tách tại kim phát (đoạn video, hoặc ảnh/âm thanh/phụ đề đang chọn) |
| Delete | Xóa các đoạn đang chọn (video tự dồn khoảng trống) |
| Ctrl+D | Nhân bản các đoạn đang chọn |
| Ctrl+G / Ctrl+Shift+G | Nhóm / bỏ nhóm các mục đang chọn (nhiều làn) |
| Esc | Bỏ chọn / đóng hộp thoại |
| Ctrl+Z / Ctrl+Y | Hoàn tác / Làm lại |
| Ctrl+S | Lưu dự án (Ctrl+Shift+S: lưu thành file khác) |
| Ctrl + lăn chuột | Phóng to / thu nhỏ timeline |

## Dùng bản Windows

Từ 2.4 có hai bản trên trang **Releases** của repo:

| | Bản cài đặt `VideoEditorPCGX-Setup-<phiên bản>.exe` (khuyên dùng) | Bản portable lite `VideoEditorPCGX-<phiên bản>-portable-lite.exe` |
|---|---|---|
| Cài | Cài cho tài khoản Windows đang dùng, **không cần quyền admin**, vào `%LOCALAPPDATA%\Programs`. Có lối tắt Desktop và Start Menu | Không cần cài, chạy thẳng file `.exe` |
| FFmpeg, ffprobe, yt-dlp | Có sẵn (FFmpeg 8.1.1, yt-dlp tự cập nhật) | Không kèm. Tự chép `ffmpeg.exe`, `ffprobe.exe` vào thư mục công cụ (Cài đặt → Công cụ → Mở thư mục công cụ) hoặc đặt trong `PATH`; yt-dlp tải được bằng nút "Tải yt-dlp" |
| Cập nhật | Tự kiểm tra GitHub Releases khi mở; bấm "Tải bản mới" rồi "Cài đặt và khởi động lại" (hoặc tự cài khi đóng app) | Chỉ báo có bản mới và mở trang tải |
| Dung lượng | Bộ cài khoảng 200 MB (có FFmpeg, ffprobe, yt-dlp) | Khoảng 113 MB |

1. File chưa có chữ ký số nên lần đầu Windows SmartScreen có thể cảnh báo: bấm "More info" → "Run anyway".
2. Gỡ cài đặt: Settings → Apps → Installed apps → "Video Editor PCGX - thsky". Gỡ xong vẫn giữ cài đặt, API key, bản proxy và yt-dlp đã cập nhật trong `%APPDATA%\Video Editor PCGX - thsky`; xóa thư mục này nếu muốn sạch hẳn.
3. Cài đặt → **Công cụ**: xem phiên bản và nơi lấy từng công cụ (đi kèm bản cài đặt / thư mục dữ liệu của app / `PATH`), giấy phép và nguồn, kiểm tra và cập nhật yt-dlp, mở thư mục công cụ, kiểm tra bản app mới.
4. Cách dùng giống bản web. Khác biệt: lưu/xuất dùng hộp thoại của Windows; dự án lưu đường dẫn tuyệt đối của video nên mở lại tự nạp video; API key được mã hóa bằng `safeStorage` của Windows; mọi lời gọi API đi qua tiến trình chính (không bị giới hạn CORS); có proxy HEVC, chuẩn hóa âm lượng và lọc ồn khi xuất (cần FFmpeg); **xuất được lớp đồ họa, bố cục và phụ đề kiểu mới** (đoạn có đồ họa xuất chậm hơn, khoảng một nửa tốc độ thường).

Giấy phép FFmpeg (GPL v3), yt-dlp (Unlicense), 25 font (SIL OFL 1.1) và các thư viện khác: [docs/third-party.md](docs/third-party.md).

## Lấy API key

Key chỉ lưu trên máy của bạn (bản web: localStorage của trình duyệt; bản portable: mã hóa bằng safeStorage). Nhập trong **Cài đặt** rồi bấm **Kiểm tra kết nối**. Tên menu trên trang của nhà cung cấp có thể thay đổi theo thời gian.

### Gemini (bắt buộc cho nút AI)

1. Vào Google AI Studio (`aistudio.google.com`), đăng nhập tài khoản Google.
2. Chọn **Get API key** → **Create API key** (chọn hoặc tạo một Google Cloud project).
3. Copy key (thường bắt đầu bằng `AIza`) và dán vào ô "API key Gemini".
4. Bấm "Kiểm tra kết nối": app tải danh sách model vào ô gợi ý. Model mặc định là `gemini-3.8-flash` (model Flash hiện hành theo tài liệu Google lúc build); có thể đổi trong Cài đặt.
5. Khi Google báo **503 "model is currently experiencing high demand"** (quá tải tạm thời) hoặc **429** (giới hạn lượt gọi), app tự chờ và thử lại tối đa 4 lần (2–30 giây, theo gợi ý của Google), sau đó chuyển sang **model dự phòng** (mặc định `gemini-3.5-flash-lite`, đổi trong Cài đặt). Tiến trình chờ hiện ngay trên thanh tác vụ, bấm Hủy được.

### ElevenLabs (để chép lời chính xác và tạo phụ đề tự động)

1. Đăng nhập `elevenlabs.io`, vào phần **Developers / API Keys** (hoặc biểu tượng tài khoản → API Keys).
2. Tạo key mới, cấp quyền **Speech to Text** (nếu có chọn quyền).
3. Copy key (thường bắt đầu bằng `sk_`) và dán vào ô "API key ElevenLabs".

Không có key ElevenLabs thì app gửi âm thanh nén cho Gemini chép lời (cả cho nút AI và phụ đề); độ chính xác mốc thời gian sẽ thấp hơn.

### Dữ liệu gửi đi khi dùng AI

| Gửi tới | Dữ liệu | Dung lượng ước tính |
|---|---|---|
| ElevenLabs (hoặc Google nếu không có key ElevenLabs) | Âm thanh AAC mono ~64 kbps | ~0,5 MB mỗi phút video |
| Google | Bản chép lời theo câu + danh sách cảnh (văn bản) | vài chục KB |
| Google (video không lời) | Ảnh 320×180 mỗi cảnh (tối đa 120 ảnh) | ~14 KB mỗi ảnh |
| Google (Phân tích sâu, video ngắn) | Bản 360p của video | ~3,7 MB mỗi phút |
| ElevenLabs + Google (Tối ưu video có thoại) | Âm thanh để chép lời; bản chép lời dạng văn bản | ~0,5 MB mỗi phút + vài chục KB |
| Google (AI học phong cách, nếu bật AI) | 16 ảnh khung hình 512 px của video mẫu + số liệu đo (2.3.x: ~10 ảnh) | ~0,5–1 MB |
| Google (AI đạo diễn đồ họa) | Lời nói của phần đã dựng (tối đa 3000 từ, có mốc thời gian) + danh mục mẫu, tên bộ phong cách, tên file trong thư viện. Không gửi hình, tiếng | vài chục KB |
| ElevenLabs (Tạo phụ đề tự động) | Âm thanh của phần đã dựng (AAC mono ~64 kbps) | ~0,5 MB mỗi phút đã dựng |

Bản chép lời được lưu trong dự án, lần sau không gọi lại.

## Thời gian phân tích

Đo bằng Chromium headless trong container Linux 4 nhân, không GPU (giải mã video và vẽ canvas bằng phần mềm). Trên Windows có GPU, Chrome/Edge giải mã H.264 bằng phần cứng nên dự kiến nhanh hơn; chưa đo được trên máy Windows thật.

| Video | Thời lượng | Thời gian phân tích | Ghi chú |
|---|---|---|---|
| `sample_3min.mp4` 1920×1080, 30 fps, H.264 | 3 phút | 41–44 giây | 5 cảnh, 60 khoảng lặng, 180 thumbnail |
| `long_60min.mp4` 1920×1080, 30 fps, H.264 | 60 phút | **14 phút 5 giây** (845 giây) | 108 000 khung, 100 cảnh, 1 200 khoảng lặng, 801 thumbnail |

Phân bổ thời gian cho video 60 phút: vẽ/thu nhỏ khung 1080p lên canvas 461 giây, nhận diện khuôn mặt 174 giây, nhận diện người 136 giây, chờ giải mã 45 giây, âm thanh 15 giây. Phần lớn là vẽ canvas bằng phần mềm, phần việc mà GPU trên máy Windows làm nhanh hơn nhiều. Trong lúc đo có vài phút máy bận đóng gói Electron nên con số có thể cao hơn một chút. Kết quả phân tích lưu trong dự án (khoảng 2,7 MB cho video 60 phút) và cache theo file, mở lại không phân tích lại.

## Phát triển

```bash
npm install
```

```bash
npm run dev
```

| Lệnh | Việc |
|---|---|
| `npm run dev` | Dev server (Vite) |
| `npm run build` | Build bản web vào `dist/` (đặt `BASE_PATH=/ten-repo/` khi build cho GitHub Pages) |
| `npm run typecheck` | Kiểm tra kiểu TypeScript (web + Electron) |
| `npm run test:unit` | Unit test (Vitest) |
| `npm run gen:fixtures` | Tạo video mẫu bằng ffmpeg vào `tests/fixtures/` (cần ffmpeg) |
| `npm run test:e2e` | E2E (Playwright, Chromium) — chạy `npm run build` và `npm run gen:fixtures` trước |
| `npm run build:electron` | Build web cho Electron + bundle main/preload |
| `npm run electron:start` | Chạy bản Electron từ mã nguồn |
| `npm run fetch:tools` | Tải FFmpeg 8.1.1 + yt-dlp (đúng mã SHA-256) vào `build/tools/win/` cho bộ cài |
| `npm run dist:win` | Đóng gói bộ cài NSIS (kèm công cụ) và bản portable lite vào `release/` (chạy trên Windows) |
| `npm run dist:win:setup` / `npm run dist:win:lite` | Chỉ bộ cài / chỉ bản lite |
| `npx playwright test` + `node tests/electron-smoke.cjs` + `node tests/electron-smoke-24.cjs` | E2E và smoke Electron (cần `npm run build:electron`, ffmpeg trong `PATH`) |
| `node tests/electron-smoke-gfx.cjs` | Smoke lớp đồ họa: xuất 1080×1920 rồi so từng điểm ảnh với xem trước, đo tốc độ (Linux: `xvfb-run -a -s "-screen 0 2000x2600x24"`; chạy sau E2E vì Playwright xóa `test-results/`) |
| `node tests/electron-smoke-audio.cjs` | Smoke âm thanh giai đoạn D: xuất có nhạc hạ theo giọng + tiếng hiệu ứng + chuẩn hóa −14 LUFS + lọc ồn, đo bằng ffmpeg (độ to, đỉnh thật, mức hạ nhạc), đo tốc độ (Linux: `xvfb-run -a`; chạy sau E2E) |
| `node tests/electron-smoke-gfxc.cjs` | Smoke giai đoạn C: dựng lại 3 đoạn 15 giây theo 3 bộ phong cách (có phụ đề Chữ đuổi), kiểm tra mô hình nhận diện mặt, so 1:1 với xem trước, đo tốc độ có / không dùng lại khung (cùng lệnh xvfb như trên) |
| `node scripts/gen-thumbs.mjs` | Sinh ảnh thu nhỏ của thư viện đồ họa bằng chính runtime (`--check`: báo lỗi khi thiếu ảnh) |
| `node scripts/gen-icons.mjs` | Sinh bộ biểu tượng lucide dùng trong mẫu đồ họa |
| `node scripts/fonts-catalog.mjs` | Kiểm tra dấu tiếng Việt của các font ứng viên, sinh danh mục font, `docs/font-check.md` và `public/licenses/fonts-OFL.txt` |
| `node tests/install-smoke.cjs release release-next` | Test cài → chạy → cập nhật → gỡ (chỉ Windows; CI tự chạy) |
| `node scripts/spike-html-capture.cjs` | Spike đo chụp HTML offscreen (kết quả ở `docs/ke-hoach-2.4-do-hoa.md` mục 7.1) |

Kiểm thử AI không cần key: mở app với `?mockAI=1` (provider giả, không gửi dữ liệu ra ngoài) hoặc `?mockAI=bad` (giả lập Gemini trả JSON lỗi). Có key thật thì tạo `.env.local` (đã nằm trong `.gitignore`) và chạy thử với video ngắn không quá 2 phút.

Kiến trúc và lựa chọn kỹ thuật: [PLAN.md](PLAN.md). Kết quả kiểm thử: [docs/test-report.md](docs/test-report.md). Lỗi còn tồn tại: [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

### Phát hành

- Push lên **nhánh mặc định** của repo (hiện là `claude/dazzling-brown-3ywxr6`; nếu sau này đổi sang `main` thì là `main`) → workflow **Deploy GitHub Pages** build và deploy (base path tự lấy theo tên repo). Push nhánh khác không deploy. Có thể chạy tay ở Actions → Deploy GitHub Pages → Run workflow.
- Mỗi lần push (trừ thay đổi chỉ ở `.md` / `docs/`) → workflow **Windows build, install test, release** trên `windows-latest`: typecheck, unit test, build bộ cài + bản lite, rồi test cài im lặng → mở app → tự cập nhật lên một bản thử 99.0.0 (không phát hành) → gỡ cài đặt. Ảnh chụp và `install-smoke.json` nằm trong artifact `install-test`; file `.exe` trong `windows-builds`.
- Push tag `v*` (ví dụ `git tag v2.4.0` rồi `git push origin v2.4.0`) → cùng workflow build và đăng lên GitHub Releases: bộ cài, `.blockmap`, `latest.yml` (app đọc file này để tự cập nhật) và bản lite. Số trong tag phải lớn hơn bản người dùng đang cài thì app mới thấy bản mới.

## Việc cần tự làm

1. GitHub Pages: kiểm tra Settings → Pages → Build and deployment → Source là **GitHub Actions**. Workflow "Deploy GitHub Pages" chạy mỗi khi nhánh mặc định được cập nhật và deploy lên `https://thachhoang90.github.io/VideoEditorPCGX_SPEC/`. Không cần tạo nhánh `main` (nếu muốn dùng `main`, đặt `main` làm nhánh mặc định; workflow tự theo).
2. Bản Windows: mỗi tag `v*` được GitHub Actions build thành bộ cài + bản lite và gắn vào trang Releases. Chọn số phiên bản (ví dụ 2.4.0), sửa `version` trong `package.json`, rồi push tag trỏ vào commit đó (môi trường build tự động không được phép đẩy tag).
3. Chưa có chữ ký số cho `.exe`: SmartScreen sẽ cảnh báo lần đầu (xem mục "Dùng bản Windows").
4. Nhập key Gemini (và ElevenLabs nếu có) trong Cài đặt, bấm "Kiểm tra kết nối", thử "Chuyển Short bằng AI" với một video ngắn (≤ 2 phút) trước.
5. Trên bản web, kiểm tra "Kiểm tra kết nối" ElevenLabs: nếu báo lỗi CORS thì dùng bản portable cho ElevenLabs (xem KNOWN_ISSUES.md mục 1).

## Giới hạn hiện tại

Chưa cho người dùng tự thêm mẫu đồ họa; bộ phong cách chỉ tự tạo được bằng cách học từ video mẫu (chưa sửa tay từng màu). Mẫu chưa nhận ảnh của người dùng. AI đạo diễn đồ họa và AI học phong cách v3 chưa được thử với key Gemini thật trong môi trường build (chỉ chạy provider giả lập). Bản web không xuất được lớp đồ họa và bố cục. Chưa có bộ lọc màu, xuất 4K. Xem [KNOWN_ISSUES.md](KNOWN_ISSUES.md).
