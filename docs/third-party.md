# Thành phần bên thứ ba và giấy phép

Danh sách mọi thứ được đóng gói hoặc tải về cùng app, giấy phép và nguồn. Cập nhật lần cuối: 2.4 giai đoạn E (2026-12-05). Giai đoạn D và E không thêm thư viện, font hay công cụ nào. Kiểm tra bằng `package.json` của từng gói trong `node_modules`, file LICENSE và README của bản build.

## 1. Công cụ đi kèm bản cài đặt Windows (từ 2.4)

Bản cài đặt (`VideoEditorPCGX-Setup-<version>.exe`) có kèm các công cụ dưới đây, nằm trong `resources/tools`. Bản portable lite không kèm. App gọi chúng như **chương trình riêng** (tiến trình con), không liên kết mã của chúng vào app. Script `scripts/fetch-tools.mjs` tải đúng phiên bản và kiểm tra SHA-256. Bộ cài chép theo cả giấy phép và `tools.json` (phiên bản, nguồn, mã băm) vào `resources/tools/licenses`.

| Thành phần | Phiên bản | Giấy phép | Nguồn / mã nguồn |
|---|---|---|---|
| FFmpeg (`ffmpeg.exe`, `ffprobe.exe`), bản build "essentials" của gyan.dev | 8.1.1-essentials_build-www.gyan.dev | **GPL v3** (bản build bật libx264, libx265… nên toàn bộ theo GPL v3) | Mã nguồn đúng phiên bản: https://github.com/FFmpeg/FFmpeg/commit/239f2c733d · Bản build: https://www.gyan.dev/ffmpeg/builds/ · File tải: https://github.com/GyanD/codexffmpeg/releases/download/8.1.1/ffmpeg-8.1.1-essentials_build.zip (SHA-256 `6f58ce889f59c311410f7d2b18895b33c03456463486f3b1ebc93d97a0f54541`) |
| yt-dlp (`yt-dlp.exe`) | 2026.11.23 (tự cập nhật sau khi cài) | **Unlicense** (phạm vi công cộng). File .exe đóng gói bằng PyInstaller có kèm Python (PSF-2.0) và các thư viện khác, gồm mutagen (GPL-2.0+), certifi (MPL-2.0), curl-cffi, requests, urllib3, websockets… Danh sách đủ ở `THIRD_PARTY_LICENSES.txt` của yt-dlp, được chép vào `licenses/yt-dlp-THIRD_PARTY_LICENSES.txt` | https://github.com/yt-dlp/yt-dlp/tree/2026.11.23 · https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp.exe (SHA-256 `622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c`) |

Ghi chú về GPL của FFmpeg:

- Phân phối bản build GPL cần kèm văn bản giấy phép và cách lấy mã nguồn tương ứng. Bộ cài kèm `FFmpeg-LICENSE-GPLv3.txt`, `FFmpeg-build-README.txt` (cấu hình build và danh sách thư viện) và liên kết tới commit mã nguồn. Cài đặt → Công cụ cũng có nút mở trang mã nguồn.
- App (mã của Video Editor PCGX) chỉ chạy FFmpeg như chương trình riêng, nên không phải chuyển sang GPL.
- Nếu sau này cần bản build chỉ LGPL, thay link tải trong `scripts/fetch-tools.mjs` bằng bản "lgpl" của BtbN. Khi đó mất libx264: proxy phải dùng bộ mã hóa khác.

## 2. Thư viện trong app (đóng gói vào `app.asar`)

| Gói | Phiên bản | Giấy phép | Dùng để |
|---|---|---|---|
| react, react-dom | 19.3.1 | MIT | Giao diện |
| zustand | 5.1.0 | MIT | Trạng thái |
| lucide-react | 1.85.0 | ISC | Biểu tượng của giao diện. Từ 2.4 C, `scripts/gen-icons.mjs` còn chép 119 biểu tượng (chỉ phần SVG, không sửa hình) vào `src/graphics/icons.generated.ts` để mẫu đồ họa dùng qua `data-icon`. Không có biểu tượng thương hiệu (YouTube, TikTok…) |
| mediabunny, @mediabunny/aac-encoder | 1.66.5 | MPL-2.0 | Đọc / ghi MP4, giải mã / mã hóa qua WebCodecs (nhiều `Input` cho Video phủ) |
| @mediapipe/tasks-vision (+ model `blaze_face_full_range.tflite`, `efficientdet_lite0.tflite`) | 1.2.3 | Apache-2.0 | Nhận diện mặt / người |
| @fontsource/be-vietnam-pro | 5.3.0 | OFL-1.1 | Font giao diện và phụ đề |
| **electron-updater** (mới ở 2.4) | 6.8.11 | MIT | Tự cập nhật bản cài đặt từ GitHub Releases |
| **24 font Google Fonts qua Fontsource** (mới ở 2.4 B): `@fontsource/{anton, bungee, chakra-petch, charm, cormorant-garamond, great-vibes, itim, lobster, pacifico, patrick-hand, paytone-one}` và `@fontsource-variable/{dancing-script, eb-garamond, inter, josefin-sans, lexend, lora, merriweather, montserrat, nunito, oswald, playfair-display, quicksand, roboto}` | 5.3.0 | OFL-1.1 | Thư viện font cho đồ họa và phụ đề. Chỉ đóng gói tập ký tự `latin` + `vietnamese` dạng woff2 (1992 KB cả 25 font kể cả Be Vietnam Pro). Danh sách kiểu chữ và kết quả kiểm tra ký tự ở `docs/font-check.md` |

Font và OFL-1.1: giấy phép cho phép đóng gói kèm phần mềm, kể cả phần mềm bán, với điều kiện kèm bản quyền và văn bản giấy phép, không bán riêng file font, và bản sửa đổi không dùng "Reserved Font Name". App dùng nguyên file woff2 của Fontsource (đã cắt tập ký tự sẵn, không sửa thêm). Văn bản giấy phép của từng font được gộp vào `public/licenses/fonts-OFL.txt` (sinh bởi `scripts/fonts-catalog.mjs` từ file LICENSE trong từng gói), Vite chép vào `dist/licenses/` nên có trong `app.asar` và bản web.

**Mẫu đồ họa** (`src/graphics/templates`, 34 mẫu từ 2.4 C) và hai bộ phong cách là mã của dự án. Mẫu chỉ học phong cách từ ảnh khung hình video mẫu người dùng gửi (bố cục, màu, kiểu chữ), không chép hình người, chữ hay logo của video đó. Chữ mẫu trong mẫu (tên "Thạch Hoàng", giá, số liệu…) là chữ ví dụ, người dùng sửa được. **Không lấy khối mẫu (block) nào của HyperFrames**, nên không có mục ghi công cho HyperFrames. Ảnh thu nhỏ của thư viện (`src/graphics/thumbs/*.webp`) do chính runtime của app vẽ từ các mẫu đó.

Font người dùng tự nhập (.ttf, .otf, .woff, .woff2) chỉ lưu trên máy của họ (IndexedDB), không nằm trong file dự án và không được app phân phối. Quyền dùng font đó là trách nhiệm của người dùng.

Các gói electron-updater kéo theo, được bundle vào `dist-electron/main.cjs` (đều là giấy phép dễ dãi):

| Gói | Phiên bản | Giấy phép |
|---|---|---|
| builder-util-runtime | 9.7.0 | MIT |
| fs-extra | 10.1.0 | MIT |
| graceful-fs | 4.2.12 | BlueOak-1.0.0 |
| jsonfile | 6.2.1 | MIT |
| universalify | 2.0.1 | MIT |
| js-yaml | 4.3.2 | MIT |
| argparse | 2.0.1 | Python-2.0 |
| lazy-val | 1.0.5 | MIT |
| lodash.escaperegexp | 4.1.2 | MIT |
| lodash.isequal | 4.5.0 | MIT |
| semver | 7.8.6 | ISC |
| tiny-typed-emitter | 2.1.0 | MIT |
| debug | 4.4.3 | MIT |
| ms | 2.1.3 | MIT |
| sax | 1.6.1 | BlueOak-1.0.0 |

Chưa làm: app chưa kèm một file tổng hợp văn bản giấy phép (THIRD_PARTY_NOTICES) của các gói npm đã bundle. Các giấy phép MIT / ISC / BlueOak yêu cầu giữ thông báo bản quyền khi phân phối, nên cần thêm ở bản phát hành sau, ví dụ sinh tự động khi build.

## 3. Nền tảng và công cụ build

| Thành phần | Phiên bản | Giấy phép | Ghi chú |
|---|---|---|---|
| Electron (kèm Chromium, Node.js) | 45.5.0 | MIT (Chromium: BSD và các giấy phép khác) | electron-builder chép `LICENSE.electron.txt` và `LICENSES.chromium.html` vào thư mục cài |
| electron-builder (NSIS, portable) | 26.18.0 | MIT | Chỉ dùng khi build. Bộ cài NSIS dùng NSIS (zlib/libpng license) |
| Vite, TypeScript, esbuild, Vitest, Playwright | xem `package.json` | MIT / Apache-2.0 | Chỉ dùng khi build và test |
| fontkit (devDependency, mới ở 2.4 B) | 3.0.0 | MIT | Chỉ dùng trong `scripts/fonts-catalog.mjs` để đọc bảng ký tự của font. Không đóng gói vào app |
| @fontsource/bebas-neue, @fontsource-variable/caveat (devDependency) | 5.3.0 | OFL-1.1 | Ứng viên bị script loại vì thiếu ký tự tiếng Việt; giữ trong devDependencies để báo cáo kiểm tra tái lập được. Không đóng gói |

## 4. Đã xem xét nhưng không đưa vào

- **GSAP**: giấy phép "Standard No Charge" có điều khoản hạn chế dùng trong công cụ tạo hoạt ảnh không cần code. Đồ họa dùng HTML + CSS + Web Animations API (xem `docs/ke-hoach-2.4-do-hoa.md` mục 5.2).
- **Remotion**: Free License cho cá nhân. Chưa đưa vào; chỉ cân nhắc ở giai đoạn F.
- **Khối mẫu (blocks) của HyperFrames**: kế hoạch cho phép chép có ghi công nếu bỏ GSAP. Giai đoạn C không chép khối nào, vì các khối dựa vào GSAP timeline, và viết lại theo tham số của app thì gọn hơn.
- **HyperFrames engine** (Puppeteer + chrome-headless-shell): không đưa vào. App dùng cùng mô hình (HTML + CSS + Web Animations API, tua theo thời gian) nhưng tự viết runtime nhỏ (`src/graphics/runtime`, mã của dự án) và chụp bằng cửa sổ Electron offscreen có sẵn: nhanh hơn capturePage gần gấp đôi, cho cùng kết quả với cùng thời điểm, không phải tải thêm trình duyệt.
- **Bebas Neue, Caveat**: OFL-1.1 nhưng không có bộ ký tự tiếng Việt, bị script kiểm tra loại.
- **Thư viện tiếng hiệu ứng có sẵn (freesound, Pixabay, Zapsplat…)** *(2.4 D)*: không đưa vào. Giấy phép mỗi tiếng một khác (CC-BY cần ghi công trong từng video, một số cấm phân phối lại trong phần mềm). 10 loại tiếng hiệu ứng của app (whoosh, swoosh lên / xuống, pop, click, tick, gõ phím, ding, tiền, lấp lánh) được **tạo bằng thuật toán** trong `src/audio/sfxSynth.ts` (mã của dự án: nhiễu lọc dải, sóng sin tắt dần, bộ lọc biquad), nên không có file âm thanh nào của bên thứ ba và người dùng dùng tự do trong video. Tiếng người dùng tự nhập ("Tiếng của bạn") nằm trên máy họ, không đi kèm app.
- **Thư viện gom cụm màu, đổi hệ màu, k-means** *(2.4 E)*: không đưa vào. Gom cụm màu (OKLab, k-means trên histogram), đo tiếng hiệu ứng trong mức âm, chọn font gần nhất là mã của dự án (`src/graphics/styleKit.ts`). AI đạo diễn đồ họa và AI học phong cách v3 gọi Gemini API bằng `fetch` như các tính năng AI cũ, không thêm SDK.

## 5. Dữ liệu thử

Video, ảnh và tiếng dùng trong test được tạo bằng ffmpeg (`scripts/gen-fixtures.sh`, nguồn `testsrc2`, `sine`, `anoisesrc`) và không nằm trong repo. Tiếng thử của 2.4 D (file WAV tiếng chuông, tiếng giọng + tiếng hiệu ứng để đo độ to) cũng được tạo ngay trong test. Video thử `kit_ref.mp4` của 2.4 E (khối màu kem / trắng / cam / bạc hà vẽ bằng `drawbox`, tiếng pop tạo bằng `aevalsrc`) cũng tạo bằng script này; nó chỉ bắt chước kiểu màu của bộ Kem – Cam Serif, không có hình hay chữ của video mẫu. Video mẫu của người dùng không được đưa vào repo.
