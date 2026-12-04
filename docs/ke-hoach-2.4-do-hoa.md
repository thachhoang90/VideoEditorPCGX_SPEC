# Kế hoạch nâng cấp 2.4: đồ họa chuyển động, chữ, font, bản cài đặt

Tài liệu này là đầu vào cho các phiên Claude Code tiếp theo (xem `docs/prompts/2.4-cac-giai-doan.md`). Viết ngày 2026-12-04, dựa trên bản 2.3.8 và 2 video mẫu người dùng gửi.

## 0. Quyết định đã chốt (Mr. Thach xác nhận 2026-12-04)

1. **Bản cài NSIS** (~200–250 MB, kèm FFmpeg, ffprobe, yt-dlp, font, tiếng hiệu ứng) + bản **portable "lite"** không kèm công cụ.
2. **Bản web chỉ xem trước đồ họa**; xuất video có đồ họa chỉ ở bản desktop.
3. **AI dùng Gemini**; để sẵn lớp nhà cung cấp cho Claude API sau.
4. **Remotion**: người dùng là cá nhân, không thương mại, nên thuộc diện Giấy phép miễn phí (Free License cho cá nhân). Vẫn không làm lõi vì lý do kỹ thuật (mục 4); có thể dùng ở giai đoạn F. Nếu sau này app phục vụ một tổ chức vì lợi nhuận trên 3 người thì xem lại giấy phép.
5. Lớp đồ họa theo mô hình **HyperFrames** (Apache 2.0), hoạt ảnh bằng Web Animations API, **không GSAP**.
6. Phụ đề: ElevenLabs; Whisper để giai đoạn F.
7. Số phiên bản do người dùng chọn.

## 1. Mục tiêu

Dựng được video ngắn dọc (1080×1920) **giống hai video mẫu**: người nói trước máy, phủ nhiều đồ họa chuyển động (chữ nhấn, thẻ giao diện, danh sách, số đếm, khung điện thoại / cửa sổ máy tính, nền mờ…), nhiều kiểu chữ và font. App phải cho phép:

- dựng tay các hiệu ứng đó trên timeline;
- AI tự đề xuất và đặt đồ họa theo lời nói;
- học phong cách từ video mẫu thành một "bộ phong cách" rồi áp dụng.

## 2. Phân tích hai video mẫu

Đã tách khung hình 1 giây/lần và xem chuyển động 8 khung/giây. Video mẫu **không lưu trong repo** (nội dung của người khác). Ở phiên mới, người dùng đính kèm lại; phiên đó tự tách khung để đối chiếu:

```bash
ffmpeg -v error -i video.mp4 -vf "fps=1,scale=216:-1,tile=8x4" sheet_%02d.png
```

| | Video 1 (48,6 s) | Video 2 (86,8 s) |
|---|---|---|
| Thông số | 1080×1920, 30 fps, H.264 + AAC 44,1 kHz | như video 1 |
| Tông màu | nền tối / đen, nhấn **vàng chanh** (~#F2E36B), chữ trắng | nền **kem – cam đất**, kính mờ cam, chữ trắng và cam |
| Font | sans đậm, chữ khít (kiểu SF Pro / Inter Bold) | sans đậm + **serif nghiêng đậm** cho từ nhấn (kiểu Playfair Display Bold Italic) |
| Phụ đề | 1–2 dòng; từ khóa trong **hộp vàng chữ đen**; dòng nhỏ trắng + dòng to vàng | dòng nhỏ sans trắng + dòng to serif nghiêng; **hiện từng từ, mờ → nét** (blur-in) |
| Mật độ đồ họa | gần như liên tục, đổi mỗi 2–4 giây | tương tự |

**Danh mục thành phần đồ họa thấy trong video** (đây là danh sách mẫu cần làm):

1. **Chữ / phụ đề**:
   - hộp đánh dấu vàng sau từ khóa;
   - chữ hai tầng (nhỏ + to);
   - từ nhấn bằng serif nghiêng;
   - hiện từng từ mờ → nét;
   - chữ "pop" to giữa khung kèm lấp lánh ("tiện!");
   - tiêu đề lớn đầu cảnh ("Chỉnh rồi render");
   - chữ có bóng nhẹ / phát sáng.
2. **Thẻ giao diện (UI)**:
   - chip/pill ("edit video", "chất lượng cao");
   - thẻ tính năng có biểu tượng xếp lưới (Typography / Graphic / Motion / Âm thanh), hiện lần lượt;
   - ô chat đang gõ chữ + nút gửi, rồi gạch ngang dòng chữ;
   - checklist gạch ngang / tích xanh;
   - bong bóng bình luận kiểu TikTok + tim;
   - thẻ "follow" có con trỏ bấm;
   - biểu tượng app + chú thích ("bộ skill Edit Video");
   - avatar hai người nối bằng đường kẻ (Mike — AI).
3. **Số liệu**:
   - giá đếm nhảy ("0 đô" → "20 đô") trong thẻ;
   - phần trăm đếm lên trong vòng tròn ("20%" → "100%");
   - thanh tiến độ "60%";
   - đồng hồ "REC 00:21";
   - thanh timeline màu vàng chạy.
4. **Sơ đồ**: cây thư mục hiện dần với đường nối ("Bước 2/5", RAW / References / Done); mũi tên nối các bước ("chưa ưng → bắt sửa → ghi quy tắc").
5. **Khung chứa media**:
   - cửa sổ macOS (3 chấm) chứa video quay màn hình;
   - khung điện thoại chứa ảnh/video;
   - thẻ nghiêng 3D bay quanh người nói;
   - lưới ảnh thu nhỏ trôi ngang (marquee);
   - khung chọn có tay nắm + kích thước kiểu Figma ("457 × 237") + con trỏ.
6. **Bố cục**:
   - **làm mờ + tối video nền** khi hiện thẻ;
   - **chia đôi màn hình**: màn hình máy tính ở trên, người nói trong thẻ bo góc ở dưới, nền gradient kem;
   - thẻ toàn màn hình nền gradient / lưới / chấm hạt (cam, đen).
7. **Máy quay**: phóng to (punch-in) ở câu nhấn; đẩy chậm.
8. **Chuyển cảnh**: chủ yếu mờ → nét (blur), trượt + mờ; chữ ra vào bằng mờ.
9. **Âm thanh** (chưa xác minh, cần nghe): nhiều khả năng có tiếng hiệu ứng (whoosh, pop, click, gõ phím) đi kèm đồ họa và nhạc nền nhỏ.

Nhận xét: phần cắt ghép và người nói không có gì đặc biệt. **Gần như toàn bộ "chất" của video nằm ở lớp đồ họa HTML/CSS-like**: thẻ bo góc, kính mờ, bóng đổ, font đẹp, chuyển động mờ → nét, đếm số. Đây đúng là kiểu đồ họa mà HyperFrames / Remotion làm (người làm video mẫu nói họ dựng bằng Claude + các công cụ đó).

## 3. Hiện trạng app 2.3.8 so với yêu cầu

| Hạng mục | 2.3.8 có gì | Thiếu so với video mẫu |
|---|---|---|
| Vẽ khung | Canvas 2D, xem trước và xuất dùng chung code; WebCodecs H.264 qua mediabunny | Không có lớp đồ họa động |
| Nguồn video | **Một video nguồn** mỗi dự án (`doc.source`) + ảnh tĩnh | Cần video thứ hai (quay màn hình, B-roll video) đặt trong khung |
| Chữ | Một làn phụ đề, **một kiểu cho cả làn**, một font (Be Vietnam Pro 700) | Không có lớp chữ tiêu đề, không có kiểu theo từng từ, không có hoạt ảnh chữ, không chọn font |
| Ảnh phủ | Ảnh tĩnh: vị trí, cỡ, độ đậm, lớp | Không có keyframe, bóng, bo góc, khung thiết bị |
| Hiệu ứng | Chuyển cảnh (morph, hòa trộn, mờ qua đen, lóe sáng, làm mờ, zoom, lướt), zoom/rung theo đoạn | Không có thẻ, hình khối, biểu tượng, hạt lấp lánh, làm mờ nền khi có thẻ, chia đôi màn hình |
| Âm thanh | Nhạc thêm (fade), âm lượng | Không có thư viện tiếng hiệu ứng, không tự hạ nhạc khi có giọng (ducking), không chuẩn hóa độ lớn |
| AI | Cắt lời, phụ đề, học phong cách (số liệu nhịp / zoom / chuyển cảnh / kiểu phụ đề) | Không đặt đồ họa theo lời; học phong cách chưa có bảng màu, font, loại thành phần |
| Đóng gói | Windows **portable** (giải nén ~300 MB vào thư mục tạm mỗi lần mở); yt-dlp tải khi cần | Chưa có FFmpeg; portable không tự cập nhật được |

## 4. Đánh giá 5 công cụ

Dữ kiện đã kiểm tra ngày 2026-12-04 (README / LICENSE trên GitHub, trang giấy phép):

| Công cụ | Là gì | Giấy phép | Đề xuất cho app |
|---|---|---|---|
| **FFmpeg** | Bộ xử lý video/âm thanh dòng lệnh | LGPL / GPL (bản build có x264 là GPL) | **Đóng gói sẵn** trong bản cài. Dùng để: <br>• nhập mọi codec (HEVC, ProRes… mà trình duyệt không giải mã được → tạo bản proxy); <br>• ghép hình + tiếng cho yt-dlp; <br>• chuẩn hóa độ lớn (loudnorm, −14 LUFS cho Shorts); <br>• lọc ồn giọng (afftdn / arnndn); <br>• hạ nhạc theo giọng (sidechaincompress); <br>• tùy chọn xuất x264 / NVENC chất lượng cao. <br>Kèm file giấy phép + link mã nguồn. |
| **yt-dlp** | Tải video/âm thanh/phụ đề từ YouTube, TikTok… | Unlicense | Đã có (2.3.8). Có FFmpeg thì tải được bản chất lượng tốt nhất (ghép hình + tiếng). Đóng gói sẵn, tự cập nhật. |
| **HyperFrames** (heygen-com/hyperframes) | Dựng video bằng HTML + CSS + JS hoạt ảnh tua được (GSAP, CSS, WAAPI, Anime.js, Lottie…); render bằng Chrome headless + FFmpeg, kết quả xác định; ~450 khối mẫu (chuyển cảnh, lớp phủ, tiêu đề, chữ động, phụ đề, biểu đồ…); cần Node ≥ 22.19 | **Apache 2.0** | **Dùng mô hình của nó làm lõi lớp đồ họa**: mẫu đồ họa = HTML/CSS + hoạt ảnh tua được, dữ liệu tham số; AI (Claude/Gemini) viết mẫu mới dễ. Có thể tham khảo / chuyển một phần khối mẫu (giữ ghi công Apache 2.0). Xem 5.2 về GSAP. |
| **Remotion** | Dựng video bằng React, render bằng Chrome headless + FFmpeg | **Remotion License** (mã nguồn xem được, không phải nguồn mở): miễn phí cho cá nhân, tổ chức vì lợi nhuận ≤ 3 người, tổ chức phi lợi nhuận; tổ chức lớn hơn cần mua Company License. Người dùng app là cá nhân, không thương mại → thuộc diện miễn phí | **Không dùng làm lõi** (lý do kỹ thuật): trùng vai trò với HyperFrames, cần bước build React. Để giai đoạn F nếu cần, ví dụ "nhập dự án Remotion". |
| **Whisper** (openai/whisper) | Chép lời offline | MIT | Không cần ngay (đã có ElevenLabs). Tùy chọn sau: **whisper.cpp** (MIT, nhẹ hơn bản Python) làm "Chép lời offline" khi không có mạng/key. Tiếng Việt cần model lớn, CPU chậm. |

## 5. Kiến trúc đề xuất

### 5.1. Chuyển sang bản cài đặt

**Nên chuyển** sang trình cài NSIS (electron-builder `nsis`, cài cho người dùng hiện tại, không cần quyền admin). Lý do:

- Đóng gói FFmpeg (~80–120 MB), font, tiếng hiệu ứng: bản portable phải giải nén tất cả mỗi lần mở (chậm).
- Tự cập nhật (electron-updater + GitHub Releases) chỉ chạy với bản cài.
- Có shortcut, gắn file `.timeline.json` với app.

Có thể giữ thêm một bản "portable lite" (không kèm công cụ, tải khi cần).

### 5.2. Lớp đồ họa (quyết định chính)

**Dữ liệu là của app (JSON), cách vẽ là HTML/CSS theo mô hình HyperFrames:**

- **Làn mới "Đồ họa"** nhiều lớp (như làn Ảnh). Mỗi mục là một `GraphicClip`, gồm:
  - `templateId`, `start`, `duration`, `row`;
  - `params`: chữ, màu, vị trí, ảnh, số…;
  - `theme`: dùng biến màu/font của bộ phong cách;
  - `anim`: vào / nhấn / ra, độ dài, kiểu.
- **Mẫu đồ họa** (`src/graphics/templates/<id>/`):
  - `template.html` + CSS dùng biến CSS;
  - `schema.json`: tham số, kiểu, mặc định, giới hạn — để sinh form chỉnh ở cột Thuộc tính và để AI điền;
  - `meta.json`: nhóm, thời lượng mặc định, tiếng hiệu ứng gợi ý, giấy phép / nguồn;
  - ảnh thu nhỏ.
- **Runtime đồ họa** (`graphicsRuntime`):
  - dựng DOM của các mục đang hiện;
  - hoạt ảnh tua được theo thời gian timeline (`seek(t)`) bằng **Web Animations API / CSS keyframes** (và Anime.js — MIT — nếu cần);
  - chờ font và ảnh sẵn sàng trước khi chụp.
  - **Không đưa GSAP vào app**: giấy phép "Standard No Charge" của GSAP (từ 2025) có điều khoản cấm dùng trong công cụ cho người dùng tạo hoạt ảnh không cần code cạnh tranh với Webflow. Văn bản các nguồn chưa thống nhất, nên tránh rủi ro. Khối mẫu HyperFrames nào dùng GSAP thì chuyển sang WAAPI.
- **Xem trước**: một lớp `<iframe sandbox>` (cùng kích thước khung xuất, thu theo tỉ lệ) đặt trên canvas xem trước; mỗi khung hình engine gọi `seek(t)`.
- **Xuất (bản desktop)**: mỗi khung hình, sau khi vẽ hình nền (code hiện tại), lấy ảnh lớp đồ họa tại thời điểm t rồi vẽ đè, trước phụ đề cũ. Có hai cách lấy ảnh, phiên làm phải thử cả hai và đo:
  - (A, đề xuất) cửa sổ Electron **offscreen, nền trong suốt**, cùng Chromium với xem trước nên giống hệt; không phải tải thêm Chrome.
  - (B) `@hyperframes/engine` (Puppeteer + chrome-headless-shell) render lớp đồ họa ra chuỗi PNG có kênh alpha rồi ghép.
  - Chọn theo: đúng từng khung (xác định), tốc độ (mục tiêu ≥ 10 khung/giây ở 1080×1920), dung lượng bản cài.
- **Bản web**: xem trước đồ họa được; xuất có đồ họa chỉ ở bản desktop (báo rõ). Phụ đề kiểu cũ (canvas) vẫn xuất được trên web.
- **Bố cục và nền** tác động lên pixel của video, nên làm trong pipeline canvas hiện có, không làm bằng HTML: làm mờ + tối video nền, chia đôi màn hình, người nói trong thẻ bo góc, nền gradient / lưới / hạt, khung điện thoại / cửa sổ chứa **video thứ hai**. Đây là `LayoutClip` + mở rộng `ClipMotionFx`, vẽ chung cho xem trước và xuất như chuyển cảnh 2.3.8.
- **Nhiều nguồn video**: thêm video vào thư viện (quay màn hình, B-roll) và làn "Video phủ" có keyframe vị trí / cỡ / bo góc / bóng / khung thiết bị. Worker xuất mở nhiều `Input` của mediabunny.

### 5.3. Chữ và font

- **Thư viện font**:
  - đóng gói khoảng 20–25 font Google Fonts (OFL) có bộ ký tự tiếng Việt, gồm sans, display, serif (có nghiêng đậm như Playfair Display) và viết tay;
  - **kiểm tra tự động** rằng mỗi font có đủ glyph tiếng Việt (ặ ữ ỹ Đ…); không đủ thì loại;
  - người dùng **nhập font riêng** (.ttf / .otf / .woff2), lưu trong thư mục dữ liệu app, dự án ghi tên + hash;
  - ô chọn font có xem trước câu tiếng Việt.
- **Chữ giàu định dạng**:
  - mỗi đoạn chữ là các "span" có font / độ đậm / nghiêng / màu / cỡ / nền đánh dấu riêng;
  - viền, bóng, phát sáng, gradient, giãn chữ, VIẾT HOA, hộp nền (pill, bo góc, đánh dấu theo dòng).
- **Hoạt ảnh chữ** (theo từ hoặc ký tự): mờ → nét, trượt lên, pop, gõ chữ, quét đánh dấu, gạch ngang vẽ dần, đếm số, karaoke (từ đang nói đổi màu), sóng, nảy.
- **Phụ đề kiểu mới** (preset): "Đánh dấu vàng" (video 1), "Serif nhấn" (video 2), karaoke, cổ điển (2.3.8). Từ nhấn do AI chọn hoặc người dùng bấm vào từ để đổi.

### 5.4. Âm thanh

- **Tiếng hiệu ứng**:
  - tạo bằng thuật toán (WebAudio: whoosh = nhiễu lọc quét, pop, click, gõ phím, ding), không lo bản quyền;
  - thêm thư mục tiếng của người dùng;
  - mỗi mẫu đồ họa gợi ý tiếng khi vào/ra, có công tắc tự gắn.
- **Hạ nhạc khi có giọng** (ducking): đường âm lượng nhạc theo mức giọng; xem trước bằng GainNode, xuất trong `audioMix`.
- **Chuẩn hóa độ lớn** (−14 LUFS) và **lọc ồn giọng** bằng FFmpeg khi xuất (desktop).

### 5.5. AI

- **"AI đạo diễn đồ họa"**:
  - Đầu vào: bản chép lời (mốc từng từ), bộ phong cách, danh mục mẫu + schema, các file media có trong thư viện.
  - Đầu ra: **kế hoạch đồ họa JSON** gồm sự kiện (mẫu, thời điểm theo từ, tham số chữ đã rút gọn), từ nhấn, điểm phóng to, bố cục (ví dụ có video quay màn hình thì chia đôi), tiếng hiệu ứng.
  - App kiểm tra và kẹp lại (mẫu tồn tại, tham số hợp lệ, không chồng quá số lớp, mật độ theo phong cách), rồi đặt lên timeline để sửa tay.
  - Dùng Gemini (đã có key); để ngỏ thêm Claude API làm nhà cung cấp thứ hai.
- **"AI học phong cách" v3 → bộ phong cách (style kit)**: ngoài số liệu 2.3.8, học thêm:
  - bảng màu (gom cụm màu trên khung có đồ họa);
  - loại font (Gemini nhận dạng: sans đậm, serif nghiêng…; app gợi ý font gần nhất trong thư viện);
  - preset phụ đề;
  - tần suất từng loại thành phần (Gemini gán nhãn khung theo danh mục mẫu);
  - bố cục hay dùng; mật độ đồ họa mỗi phút.
  - Lưu `.style.json` v3 = theme (màu, font) + preset + mật độ + mẫu ưu tiên. Áp dụng = đổi theme + chạy đạo diễn đồ họa với ràng buộc đó.
  - Làm sẵn **hai bộ phong cách** theo hai video mẫu: "Đen – Vàng" và "Kem – Cam Serif".
- **Cho Claude Code sửa dự án**: tài liệu hóa schema đồ họa trong `docs/timeline-schema.md` và cho xuất/nhập `kế hoạch đồ họa` dạng JSON, để có thể nhờ Claude (chat) viết kế hoạch rồi nhập vào app — đúng cách làm của người dựng video mẫu.

## 6. Lộ trình (mỗi giai đoạn một phiên, mỗi phiên một bản phát hành)

| GĐ | Nội dung | Kết quả nghiệm thu chính |
|---|---|---|
| A | Bản cài NSIS + bộ quản lý công cụ (FFmpeg, ffprobe, yt-dlp đóng gói, cập nhật); FFmpeg cho nhập codec lạ (proxy), ghép yt-dlp, loudnorm; **video thứ hai trong thư viện** + làn Video phủ (keyframe, bo góc, bóng, khung điện thoại / cửa sổ) | Cài / gỡ / cập nhật trên Windows; mở được HEVC; tải YouTube chất lượng tốt nhất; đặt video quay màn hình trong khung cửa sổ trên video người nói, xuất đúng |
| B | Runtime đồ họa (xem trước iframe + xuất desktop, chọn A/B ở 5.2 bằng đo); làn Đồ họa; thư viện font + nhập font; chữ giàu định dạng + hoạt ảnh chữ; phụ đề preset mới | Một mẫu chữ "Serif nhấn mờ → nét" và "Đánh dấu vàng" giống video mẫu ở xem trước và file xuất (so khung hình); 20+ font tiếng Việt hiển thị đúng |
| C | Thư viện ~35 mẫu theo danh mục mục 2; bố cục (làm mờ nền, chia đôi, thẻ người nói, nền toàn màn hình); phóng to theo câu nhấn; 2 bộ phong cách | Dựng lại được một đoạn 15 giây mỗi video mẫu chỉ bằng mẫu có sẵn |
| D | Tiếng hiệu ứng (tạo bằng thuật toán + thư mục người dùng), ducking, loudnorm, lọc ồn giọng | Nghe thử; đo LUFS file xuất ≈ −14 |
| E | AI đạo diễn đồ họa; AI học phong cách v3 (bộ phong cách); xuất/nhập kế hoạch đồ họa | Từ video người nói + bộ phong cách → bản nháp đủ đồ họa trong < 2 phút, sửa được từng mục |
| F (tùy chọn) | Whisper.cpp chép lời offline; nhập/xuất composition HyperFrames; (Remotion nếu cần) | — |

## 7. Rủi ro và cách xử lý

- **Chụp lớp HTML khi xuất chậm hoặc không xác định**: đo sớm ở GĐ B; có phương án B (engine HyperFrames). Hoạt ảnh chỉ dựa trên thời gian timeline, không dùng `requestAnimationFrame` / đồng hồ thật.
- **Font**: chỉ dùng font có giấy phép OFL / Apache, kiểm tra glyph tiếng Việt bằng script; font người dùng nhập là trách nhiệm của họ (ghi chú).
- **GSAP**: không đóng gói (xem 5.2).
- **Dung lượng bản cài** ~200–250 MB: chấp nhận được; có bản lite.
- **FFmpeg GPL**: đóng gói bản build chính thức (gyan.dev hoặc BtbN), kèm LICENSE + link mã nguồn trong màn "Giới thiệu".
- **Không có Windows trong môi trường build**: trình cài được build trên GitHub Actions `windows-latest` và chạy thử bằng smoke test ở đó; người dùng kiểm tra trên máy thật.

### 7.1. Kết quả spike chụp lớp HTML (giai đoạn A, 2026-12-04)

Mục đích: xem cách A ở mục 5.2 (cửa sổ Electron offscreen, nền trong suốt) có đủ nhanh và đúng từng khung để GĐ B dùng khi xuất hay không. Spike chưa đưa vào app. Script: `scripts/spike-html-capture.cjs`, chạy bằng `npx electron scripts/spike-html-capture.cjs` (Linux cần `xvfb-run -a -s "-screen 0 1920x2100x24"`). Kết quả ghi ra `test-results/spike-html-capture.json` và 3 khung PNG trên nền ô cờ.

**Trang thử** giống một composition HyperFrames, chỉ dùng HTML + CSS + WAAPI, không đọc đồng hồ thật. Trang gồm:

- tiêu đề chuyển từ mờ sang nét (`filter: blur`), font Be Vietnam Pro có dấu và chữ serif nhấn;
- dải bút dạ vàng chạy bằng custom property;
- vòng SVG vẽ nét bằng `stroke-dashoffset` và số đếm phần trăm;
- quả cầu gradient có `drop-shadow`;
- thẻ tên (lower third) có bóng, trượt vào rồi trượt ra.

Mỗi khung được tua về giây t bằng cách dừng mọi animation và đặt `currentTime = t`, khung hình 1080×1920, tổng 90 khung (3 giây ở 30 khung/giây).

**Máy đo**: container Linux 4 vCPU Xeon 2,1 GHz, không có GPU (Chromium tự chuyển sang vẽ phần mềm), Electron 45.5.0 / Chromium 156. Chạy 3 lần, số liệu ổn định:

| Chỉ số | Kết quả |
|---|---|
| A1 `capturePage()` (gồm tua + đọc bitmap BGRA) | 19–24 khung/giây (42–52 ms/khung) |
| A2 sự kiện `paint` của cửa sổ offscreen (`setFrameRate(240)`) | 40–43 khung/giây (≈ 24 ms/khung) |
| Riêng phần tua (style + layout + vẽ, chưa đọc ảnh) | 10–23 ms/khung |
| Gửi 1 khung (7,9 MB) từ main process sang renderer qua IPC | ≈ 10 ms/khung |
| Xác định: cùng t → cùng pixel (tua tiến, tua lùi, thứ tự ngẫu nhiên, cửa sổ mới) | 90/90, 90/90, 90/90, 6/6 khớp từng byte |
| A1 và A2 cho cùng ảnh | 90/90 |
| Nền trong suốt | alpha 0 ở góc trống; 234 trong thẻ (nền thẻ đục 0,9); bóng có alpha từng phần (≈ 4.700 điểm mẫu) |
| Font tiếng Việt | đủ dấu sau khi gọi `document.fonts.load()` |

**Kết luận**: cách A đạt cả ba tiêu chí của mục 5.2 ngay trên máy không có GPU.

- Tốc độ gấp 2–4 lần mục tiêu ≥ 10 khung/giây.
- Ảnh xác định đúng từng byte.
- Kênh alpha đúng.

GĐ B nên dùng cách A với sự kiện `paint` (A2) làm đường chính và `capturePage` làm dự phòng. Chưa cần thử engine HyperFrames (cách B) trừ khi máy Windows thật cho số liệu kém hơn nhiều.

Ước tính lớp đồ họa cộng thêm khoảng 35 ms mỗi khung có đồ họa (24 ms chụp + 10 ms IPC). Khung không có mục đồ họa nào thì bỏ qua. Khung giống khung trước (71 khung khác nhau trên 90) có thể dùng lại ảnh cũ.

**Bài học bắt buộc cho runtime đồ họa GĐ B** (đều gặp thật trong spike):

1. **Đồng bộ khung**: chờ hai lần `requestAnimationFrame` sau khi tua là **không đủ**. Lần chạy đầu, `capturePage` thỉnh thoảng trả về khung của lần tua trước: 1–6 khung trên 90 sai, trông như "không xác định". Cách sửa đã kiểm chứng:
   - làm cửa sổ cao thêm 1 px và đặt một dải đánh dấu ở hàng cuối, mang số thứ tự lần tua (mã hóa vào màu RGB);
   - chỉ nhận ảnh có số khớp, rồi cắt bỏ hàng đó.

   Với cách này thì 100% khung khớp, trung bình 0,02 lần chụp lại mỗi khung.
2. **Font**: Chromium chặn font `file://` trên trang `file://` (CORS), nên chữ lặng lẽ rơi về font mặc định. Cần phục vụ font qua giao thức riêng của app (`app://`) hoặc data URL. Fontsource chia font thành nhiều tập ký tự, nên phải nạp cả tập `latin` và `vietnamese` (theo `unicode-range`). Trước khi chụp phải gọi `document.fonts.load()` cho từng kiểu chữ dùng trong mẫu.
3. **Custom property có hoạt ảnh** (ví dụ `--k` cho dải bút dạ): phải `CSS.registerProperty` **trước** khi tạo animation, với `inherits: true` nếu `::before` / `::after` đọc nó. Nếu không, dải vàng không hiện.
4. **Hoạt ảnh "ra"** phải dùng `fill: 'forwards'`, không dùng `'both'`. Với `'both'`, keyframe đầu của hoạt ảnh ra đè lên hoạt ảnh vào ngay từ giây 0, làm thẻ tên hiện sớm. Trình kiểm tra mẫu ở GĐ B nên bắt lỗi này.
5. Ảnh từ cửa sổ offscreen là BGRA **premultiplied alpha**. Khi vẽ lên canvas xuất phải đổi thứ tự kênh và giữ đúng kiểu alpha, nếu không viền chữ và bóng sẽ bị tối hoặc sáng sai.

**Chưa đo** (cần ở GĐ B):

- trên Windows thật, có GPU và không có GPU;
- tổng thời gian xuất khi lớp đồ họa chạy cùng giải mã / mã hóa video;
- trang có nhiều mục đồ họa cùng lúc và ảnh lớn.

Script spike chạy được trên Windows bằng cùng lệnh, không cần `xvfb-run`.

### 7.2. Kết quả giai đoạn B (2026-12-04)

Đã chọn **cách A, sự kiện `paint`** cho bản desktop (`electron/graphics.ts`). Chưa cần `capturePage` làm dự phòng, cũng chưa cần engine HyperFrames.

Năm bài học của spike đều đã áp dụng:

1. hàng đánh dấu số lần tua;
2. font gửi vào trang dạng base64 rồi `FontFace`, không qua `file://`;
3. `CSS.registerProperty` trước khi tạo hoạt ảnh;
4. trình kiểm tra mẫu bắt hoạt ảnh ra `fill: 'both'`;
5. đổi BGRA premultiplied sang RGBA thường trong worker.

Đo trong app thật (smoke `tests/electron-smoke-gfx.cjs`): dự án 9:16, xuất 1080×1920, 8 giây = 240 khung, 219 khung có đồ họa. Máy đo như 7.1: Linux 4 vCPU, không GPU.

| Chỉ số | Kết quả |
|---|---|
| Xuất có đồ họa / không đồ họa | 25,6–31,7 / 48,7–50,7 khung/giây (nhiều lượt) |
| Thời gian thêm mỗi khung có đồ họa (tính trên tổng thời gian xuất) | ≈ 12–21 ms. Worker hỏi trước khung kế tiếp nên phần chụp chạy song song với mã hóa |
| Thời gian chụp ở main process (tua + vẽ + cắt vùng) | ≈ 28–36 ms/khung |
| Lần chụp lại | 0 |
| Xem trước (khung 1080×1920) so với file xuất, 5 thời điểm, chỉ tính vùng có đồ họa | sai khác trung bình 1,5–2,6 trên 255, 0 % điểm lệch quá 40, không lệch vị trí |

So với ước tính 35 ms ở 7.1: thời gian chụp đúng như ước tính. Thời gian cộng thêm vào tổng thời gian xuất thấp hơn, vì phần chụp chạy song song với mã hóa.

**Còn phải đo trên Windows thật**:

- có GPU và không có GPU;
- cửa sổ ẩn bị giới hạn theo cỡ màn hình: app tự chuyển sang tỷ lệ 2, nhưng nhánh này chưa xảy ra trên Linux nên chưa được thử thật.

