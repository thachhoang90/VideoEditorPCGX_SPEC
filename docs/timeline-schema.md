# Schema file dự án `.timeline.json` (version 9)

Tài liệu này mô tả đầy đủ file dự án của Video Editor PCGX - thsky, để có thể nhờ AI (hoặc tự viết tay) tạo/sửa file rồi mở vào app sửa tiếp.

Nguyên tắc chung:

- File là JSON UTF-8. Mọi thời gian tính bằng **giây** (số thực). Tọa độ khung cắt **chuẩn hóa 0..1** theo khung hình gốc.
- Trường `version` nên có; app hiện ghi `9` (từ 2.4 giai đoạn E) và đọc được `1`–`8` (tự nâng cấp: đoạn có `speed = 1`, thêm các track mới rỗng; file ≤ 2 mở với Hút dính tắt; v3 → v4, v4 → v5, v5 → v6, v6 → v7 và v7 → v8 chỉ thêm trường hoặc track không bắt buộc: file cũ có thêm làn Video phủ, làn Đồ họa và làn Tiếng hiệu ứng rỗng; file v6 mở ra không có bộ phong cách và giữ giao diện của giai đoạn B; file v7 mở ra không hạ nhạc, không có tiếng hiệu ứng, và có hòa âm 16 ms ở điểm cắt; v8 → v9: file ≤ v8 không có `aspect` mở ở 9:16 như trước, không làn nào bị khóa, không có phong cách đã học). File có `version` lớn hơn sẽ bị từ chối kèm thông báo cập nhật app (vì vậy bản 2.3.8 không mở được file 2.4, bản 2.4 giai đoạn A không mở được file có làn Đồ họa, bản 2.4 giai đoạn B không mở được file v7, bản 2.4 giai đoạn C không mở được file v8, bản 2.4 giai đoạn D không mở được file v9).
- Trường không bắt buộc có thể bỏ; app tự điền mặc định khi mở. Trường lạ bị bỏ qua.
- **Không bao giờ** chứa API key.
- Khi mở trên bản web, app yêu cầu chọn lại video nguồn và kiểm tra khớp bằng `source.name` + `source.size` + `source.hash1mb`. Bản Electron dùng `source.path` để tự mở.

## Cấu trúc tổng

| Trường | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `app` | `"video-editor-pcgx"` | không | Dấu nhận diện file |
| `version` | số nguyên | nên có | Phiên bản schema, hiện là `9` |
| `name` | chuỗi | không | Tên dự án (dùng cho tên file xuất) |
| `savedAt` | chuỗi ISO 8601 | không | Thời điểm lưu |
| `source` | object \| null | không | Thông tin video nguồn (xem dưới) |
| `aspect` | object | không | Tỉ lệ khung đầu ra, mặc định 9:16 |
| `tracks` | mảng | có | Danh sách track, phải có ít nhất 1 track `video` |
| `assets` | mảng | không | Thư viện âm thanh / ảnh / video phụ đã nhập (xem dưới) |
| `exportSettings` | object | không | Cài đặt xuất |
| `short` | object | không | Tùy chọn khối "Chuyển Short" |
| `manualShort` | object | không | Tham số "Chuyển Short thủ công" (gồm seed) |
| `aiOptions` | mảng | không | Các phương án AI đã tạo |
| `activeAiOptionId` | chuỗi | không | Phương án AI đang nạp lên timeline |
| `analysis` | object | không | Cache phân tích (thumbnail, waveform, cảnh, khoảng lặng, reframe) |
| `transcript` | object | không | Bản chép lời có mốc thời gian từng từ |
| `fonts` | mảng | không | *(v6)* Font người dùng tự nhập mà dự án dùng: `{ "family", "hash", "name" }` (xem dưới) |
| `theme` | object | không | *(v7)* Màu, font, độ bo, bóng mà mọi đồ họa đọc theo (xem `theme` dưới). Thiếu = theme mặc định (như giai đoạn B) |
| `styleKit` | chuỗi | không | *(v7)* Bộ phong cách đang dùng: `"den-vang"` (Đen – Vàng) hoặc `"kem-cam-serif"` (Kem – Cam Serif). Chỉ để hiện bộ đang chọn trong tab Đồ họa; thứ được vẽ là `theme` |
| `audio` | object | không | *(v8)* Cài đặt âm thanh của dự án: hạ nhạc khi có giọng, hòa âm ở điểm cắt, tự gắn tiếng hiệu ứng (xem `audio` dưới). Thiếu = mặc định |
| `learnedStyle` | object | không | *(v9)* Phong cách đã học ("AI học phong cách" trong tab AI short video / AI edit Video): `{ "formula": <nội dung .style.json>, "auto": { "zoom", "transitions", "shake", "subtitles", "broll", "music": boolean } }`. Các mục `true` được áp dụng ngay sau "Tối ưu video có thoại bằng AI", "Chuyển Short bằng AI" và "Chuyển Short thủ công" (cùng một bước Hoàn tác). Không có mục nhịp cắt. Thiếu hoặc hỏng = không có phong cách |

### `source`

| Trường | Kiểu | Mô tả |
|---|---|---|
| `name` | chuỗi | Tên file gốc |
| `size` | số | Dung lượng (byte) |
| `duration` | số | Thời lượng (giây) |
| `hash1mb` | chuỗi | SHA-256 (hex) của 1 MiB đầu file |
| `width`, `height` | số | Kích thước hiển thị (pixel) |
| `fps` | số | Khung hình/giây |
| `videoCodec`, `audioCodec` | chuỗi \| null | Ví dụ `avc`, `aac` |
| `hasAudio` | boolean | Có track âm thanh giải mã được |
| `path` | chuỗi | Chỉ bản Electron: đường dẫn tuyệt đối |
| `proxyPath` | chuỗi | *(2.4)* Chỉ bản Electron: bản proxy H.264 do FFmpeg tạo vì máy không giải mã được file gốc (HEVC, ProRes…). Xem trước và xuất đọc bản này; `name`, `size`, `hash1mb`, `path`, `videoCodec` vẫn mô tả file gốc. Mất file proxy thì app hỏi tạo lại |
| `audioFx` | object | *(v9, không bắt buộc)* Chỉ bản Electron: xử lý âm thanh gốc bằng hai nút ở tab Âm thanh. `{ "loudnorm": boolean, "denoise": boolean, "path": chuỗi, "before"?: số, "after"?: số }`. `path` là bản sao của video (hình giữ nguyên) với âm thanh đã chuẩn hóa −14 LUFS và/hoặc lọc ồn, nằm trong thư mục dữ liệu của app; xem trước và xuất đọc bản này (xuất không lọc ồn lần nữa). `before`/`after` là độ to đo được (LUFS). Mất file thì app bỏ trường này và báo bấm lại nút. File gốc không bị đổi |

### `aspect`

`{ "preset": "source" | "4:3" | "3:4" | "16:9" | "9:16" | "free", "w": số, "h": số }`. Với `free`, `w:h` là tỉ lệ tự do (0,2 ≤ w/h ≤ 5). *(v9)* `source` = "Gốc": khung theo đúng tỉ lệ video đã nạp (app tính lại `w:h` từ `source.width`/`source.height`, rút gọn, ví dụ 1920×1080 → 16:9); đây là mặc định của dự án mới. Chuyển Short (AI hoặc thủ công) trên video ngang đang ở `source` thì đổi sang `9:16`. File ≤ v8 không có `aspect` mở ở `9:16`.

### `tracks[]`

| Trường | Kiểu | Mô tả |
|---|---|---|
| `id` | chuỗi | Mã track |
| `kind` | `"video"` \| `"audio"` \| `"music"` \| `"sfx"` \| `"overlay"` \| `"image"` \| `"graphic"` \| `"subtitle"` | Loại track (mỗi loại một track; thiếu thì app tự thêm track rỗng). `overlay` = làn Video phủ *(2.4)*, `graphic` = làn Đồ họa *(v6)*, `sfx` = làn Tiếng hiệu ứng *(v8)*. Thứ tự app ghi: video, audio, music, sfx, overlay, image, graphic, subtitle |
| `name` | chuỗi | Tên hiển thị |
| `magnetic` | boolean | Track video chính: nút "Hút dính". `true` = các đoạn xếp liền nhau theo thứ tự mảng, `start` tự tính lại; `false` (mặc định từ 2.3.6) = mỗi đoạn ở đúng `start` của nó, cho phép khoảng trống |
| `linkedTrackId` | chuỗi | Track âm thanh đi kèm trỏ tới track video (âm thanh lấy theo đoạn của track đó) |
| `muted` | boolean | Tắt tiếng track (`audio`, `music`, `sfx`, `overlay`) |
| `hidden` | boolean | Ẩn track (`overlay`, `image`, `graphic`, `subtitle`) |
| `locked` | boolean | *(v9)* `true` = làn bị khóa: không chọn, kéo, cắt, xóa hay thả gì vào được (nút ổ khóa ở đầu làn). Khóa làn Video cũng khóa hàng Khung. Chỉ nhận đúng `true`; thiếu = không khóa |
| `clips` | mảng | Danh sách mục: track `video` là đoạn video, `music` là đoạn âm thanh thêm, `overlay` là video phủ, `image` là ảnh, `subtitle` là dòng phụ đề; track `audio` để rỗng |
| `style` | object | Chỉ track `subtitle`: kiểu phụ đề (xem dưới) |

### `clips[]` (đoạn)

| Trường | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `id` | chuỗi | không | Tự sinh nếu thiếu |
| `sourceStart` | số | có | Điểm vào trong video gốc (giây) |
| `sourceEnd` | số | có | Điểm ra trong video gốc (giây), phải lớn hơn `sourceStart` |
| `start` | số | không | Vị trí trên timeline (giây). Track magnetic tự tính lại; track tự do: đoạn chồng lên đoạn trước sẽ bị đẩy sang phải. Bỏ trống = xếp liền sau đoạn trước |
| `volume` | số | không | 0..2 (0–200 %), mặc định 1 |
| `speed` | số | không | Tốc độ 0,25..4 (mặc định 1), áp cho cả hình và âm thanh gốc của đoạn, giữ cao độ. Thời lượng trên timeline = (`sourceEnd` − `sourceStart`) / `speed` |
| `crop` | object | không | Khung cắt của đoạn (xem dưới) |
| `origin` | `"user"` \| `"ai"` \| `"auto"` | không | Ai tạo đoạn: cắt tay / AI / thuật toán thủ công |
| `reason` | chuỗi | không | Lý do chọn đoạn (hiện khi rê chuột) |
| `kind` | `"video"` \| `"image"` | không | *(2.3.6)* `"image"` = ảnh đặt trên làn video (cần `assetId`); `sourceStart`..`sourceEnd` chỉ là 0..thời lượng, `speed` luôn 1, không có âm thanh |
| `assetId` | chuỗi | khi `kind: "image"` | `id` của ảnh trong `assets[]` |
| `audioOffset` | số | không | *(2.3.6)* Âm thanh gốc bị kéo lệch so với hình (giây, âm = sớm hơn). Bỏ trống = đi liền với hình |
| `flipH` | boolean | không | *(2.3.6)* Lật ngang hình |
| `adjust` | object | không | *(2.3.6)* `{ "brightness": 1, "contrast": 1, "saturation": 1 }` (0..2, 1 = giữ nguyên) |
| `groupId` | chuỗi | không | *(2.3.6)* Mục cùng `groupId` (ở mọi track) là một nhóm: chọn, kéo, xóa cùng nhau. Đoạn âm thanh thêm, ảnh, dòng phụ đề cũng có trường này |
| `transitionIn` | object | không | *(2.3.8)* Chuyển cảnh từ đoạn trước vào đoạn này (chỉ khi hai đoạn liền nhau trên timeline): `{ "kind": "morph" \| "dissolve" \| "fade" \| "flash" \| "blur" \| "zoom" \| "whip", "dur": 0.24, "auto": "cut" \| "style" \| "kit" }`. Vẽ trong `dur` giây đầu của đoạn (không đổi thời lượng). `morph` = morph cut (đo chuyển động giữa hai khung, uốn và hòa trộn); `fade` / `flash` = qua đen / qua trắng; `zoom` = phóng từ 115 % về 100 %; `whip` = lướt ngang. `auto` đánh dấu chuyển cảnh do "Làm mượt điểm cắt" (`cut`), "Áp dụng phong cách" (`style`) hoặc bộ phong cách *(v7, `kit`)* đặt, sẽ bị thay khi chạy lại. Đổi / bỏ bộ phong cách chỉ thay chuyển cảnh `kit`; chuyển cảnh tự tay, `cut` và `style` được giữ |
| `fx` | object | không | *(2.3.8)* Zoom / rung của đoạn: `{ "zoomFrom": 1, "zoomTo": 1.15, "shake": 0.6, "auto": "cut" \| "style" }`. `zoomFrom` / `zoomTo` 1..2 là độ phóng thêm ở đầu / cuối đoạn (bằng nhau = zoom đứng yên, ví dụ zoom giật 1.12); `shake` là biên độ rung theo % bề ngang khung (0..5) |

Thứ tự phát = thứ tự thời gian (`start`). Có thể dùng một đoạn nguồn nhiều lần hoặc đảo thứ tự. Chỗ trống giữa các đoạn (khi `magnetic: false`) xuất ra màn đen; ảnh, phụ đề, âm thanh thêm vẫn hiện.

### `clips[].crop`

| Trường | Kiểu | Mô tả |
|---|---|---|
| `mode` | `"track"` \| `"center"` \| `"manual"` \| `"fit-blur"` | Theo chủ thể (dùng keyframe tự động trong `analysis.reframe`) / Giữa khung / Thủ công (dùng `keyframes` bên dưới) / Vừa khung + nền mờ |
| `zoom` | số 1..4 | 1 = khung lớn nhất của tỉ lệ vừa trong khung gốc |
| `keyframes` | mảng `{t, x, y}` | Keyframe thủ công: `t` là thời gian **nguồn** (giây), `x`,`y` là tâm khung cắt chuẩn hóa 0..1. Nội suy tuyến tính, giữ nguyên ngoài hai đầu |

### Track `music` — `clips[]` (âm thanh thêm)

| Trường | Kiểu | Mô tả |
|---|---|---|
| `assetId` | chuỗi | `id` của tài nguyên âm thanh trong `assets` |
| `sourceStart`, `sourceEnd` | số | Điểm vào/ra trong file âm thanh (giây) |
| `start` | số | Vị trí bắt đầu trên timeline (giây) |
| `volume` | số | 0..2 |
| `speed` | số | 0,25..4, giữ cao độ |
| `fadeIn`, `fadeOut` | số | Thời gian fade (giây) |
| `duck` | boolean | *(v8)* `true` = hạ xuống khi có giọng (cài đặt ở `audio.duck`). Nhạc thêm mới vào có sẵn `true`; thiếu = không hạ |
| `voice` | boolean | *(v8)* `true` = đoạn này là lời thuyết minh: tính là "giọng" khi hạ nhạc, và chính nó không bị hạ |

Khi "thay âm thanh gốc", app đặt `muted: true` cho track `audio` và thêm một đoạn vào track `music`.

### Track `sfx` — `clips[]` (Tiếng hiệu ứng, v8)

| Trường | Kiểu | Mô tả |
|---|---|---|
| `id` | chuỗi | Mã mục |
| `start` | số | Vị trí trên timeline (giây) |
| `duration` | số | Độ dài phát (giây), tối đa bằng độ dài tiếng trừ `offset` |
| `offset` | số | Bỏ qua bấy nhiêu giây đầu của tiếng (khi cắt mép trái) |
| `row` | số nguyên | Hàng trong làn (0 = dưới cùng); hai tiếng cùng hàng không chồng thời gian |
| `volume` | số | 0..2 |
| `sound` | object | Tiếng phát: **tiếng tạo bằng thuật toán** `{ "gen": "whoosh" \| "swoosh-up" \| "swoosh-down" \| "pop" \| "click" \| "tick" \| "type" \| "ding" \| "cash" \| "sparkle", "seed": 1..9999, "len": giây, "bright": 0..1 }` (cùng số → cùng từng mẫu âm thanh ở mọi máy, ở xem trước và file xuất), hoặc **tiếng của người dùng** `{ "user": "<SHA-256 hex>", "name": "tên file", "duration": giây }` (file nằm trong kho của app trên máy, dự án chỉ ghi hash và tên; máy khác không có thì tiếng im và app báo thiếu khi mở) |
| `graphicId` | chuỗi | Tiếng gắn với một mục của làn Đồ họa: đi theo khi kéo / cắt mép, bị xóa khi xóa đồ họa |
| `at` | `"in"` \| `"out"` | Lúc đồ họa hiện ra hay ẩn đi |
| `groupId` | chuỗi | Nhóm (Ctrl+G) |

Mẫu đồ họa gợi ý tiếng qua trường `"sfx"` trong `meta.json` của mẫu: một loại (`"pop"`, tiếng lúc hiện ra) hoặc `{ "in": "whoosh", "out": "swoosh-down" }`. Tiếng được đặt sao cho điểm "chạm" của nó (đỉnh whoosh, tiếng pop) trùng lúc hiệu ứng vào gần xong.

### `audio` (cài đặt âm thanh, v8)

| Trường | Kiểu | Mô tả |
|---|---|---|
| `duck` | object | Hạ nhạc khi có giọng: `{ "depthDb": -12, "thresholdDb": -40, "attack": 0.15, "release": 0.5, "hold": 0.35 }`. `depthDb` âm, hạ bao nhiêu dB; `thresholdDb` mức RMS (10 ms) coi là có giọng; `attack` / `release` giây để xuống / lên lại; `hold` khoảng lặng ngắn hơn bấy nhiêu giây thì giữ nhạc ở mức thấp. "Giọng" = âm thanh gốc của các đoạn video và các đoạn `music` có `voice: true`. Thiếu trường nào thì dùng mặc định ở ví dụ |
| `xfadeMs` | số | Hòa âm cân công suất ở mỗi điểm cắt của âm thanh gốc, 0–40 ms, mặc định 16. Đoạn trước kéo dài thêm bấy nhiêu ms (đọc tiếp từ file nguồn) và nhỏ dần theo cos, đoạn sau to dần theo sin; vị trí hai đoạn trên timeline không đổi (không lệch khẩu hình). Hai đoạn liền nhau cả trong nguồn (vừa tách) được phát liền một mạch. `0` = tắt (fade 5 ms như trước 2.4 D) |
| `autoSfx` | boolean | "Tự gắn tiếng hiệu ứng": thêm đồ họa thì thêm tiếng mẫu gợi ý. Thiếu = tắt |
| `sfxSet` | chuỗi | Bộ tiếng cho tiếng tự gắn: `"chuan"`, `"pop-whoosh"`, `"tin-tuc"`, `"nhe"`. Thiếu = bộ của bộ phong cách đang dùng, không có thì `"chuan"` |

### Track `image` — `clips[]` (ảnh, logo)

| Trường | Kiểu | Mô tả |
|---|---|---|
| `assetId` | chuỗi | `id` của tài nguyên ảnh |
| `start`, `duration` | số | Thời điểm hiện và thời lượng (giây, theo timeline) |
| `x`, `y` | số | Tâm ảnh trong khung đầu ra (0..1) |
| `w` | số | Bề ngang ảnh / bề ngang khung đầu ra; chiều cao theo tỉ lệ ảnh |
| `opacity` | số | 0..1 |
| `row` | số nguyên | Lớp trong làn Ảnh, 0..7 (0 = dưới cùng). Ảnh lớp trên vẽ đè ảnh lớp dưới. Hai ảnh cùng lớp không trùng thời gian. Thiếu trường này (file ≤ 1.2.3) thì app tự xếp các ảnh trùng thời gian vào các lớp khác nhau. *(từ 2.2.5)* |

### Track `overlay` — `clips[]` (Video phủ, 2.4)

Video thứ hai (quay màn hình, B-roll) hoặc ảnh trong thư viện, vẽ trong một "thẻ" đè lên hình chính, dưới ảnh và phụ đề. Thứ tự vẽ: video chính → video phủ (lớp 0 → 5) → ảnh → phụ đề.

| Trường | Kiểu | Mô tả |
|---|---|---|
| `id` | chuỗi | Tự sinh nếu thiếu |
| `assetId` | chuỗi | `id` của tài nguyên `video` (hoặc `image`) trong `assets[]` |
| `sourceStart`, `sourceEnd` | số | Điểm vào / ra trong file (giây). Ảnh: 0..thời lượng hiện |
| `start` | số | Vị trí trên timeline (giây). Thời lượng trên timeline = (`sourceEnd` − `sourceStart`) / `speed` |
| `speed` | số | 0,25..4, mặc định 1 (ảnh luôn 1) |
| `volume` | số | 0..2, âm lượng riêng của video phủ, trộn với âm thanh gốc và âm thanh thêm |
| `row` | số nguyên | Lớp trong làn, 0..5 (0 = dưới cùng). Hai mục cùng lớp không trùng thời gian |
| `x`, `y` | số | Tâm thẻ trong khung đầu ra (0..1; ra ngoài −1..2 để trượt vào / ra) |
| `w` | số | Bề ngang cả thẻ (gồm khung) / bề ngang khung đầu ra (0,03..3); chiều cao theo tỉ lệ video + khung |
| `rotation` | số | Xoay trong mặt phẳng (độ) |
| `opacity` | số | 0..1 |
| `keyframes` | mảng | Rỗng = đứng yên ở `x`, `y`, `w`, `rotation`, `opacity`. Mỗi keyframe `{ "t", "x", "y", "w", "rotation", "opacity", "ease" }`: `t` tính bằng giây **từ đầu video phủ trên timeline**; `ease` là kiểu chuyển động tới keyframe sau: `"ease"` (mặc định, mượt), `"linear"`, `"in"` (chậm → nhanh), `"out"` (nhanh → chậm). Trước keyframe đầu và sau keyframe cuối giữ nguyên tư thế |
| `radius` | số | Bo góc: tỉ lệ theo cạnh ngắn của thẻ (0..0,5), mặc định 0,04 |
| `border` | số | Độ dày viền / bề ngang khung đầu ra (0..0,03), mặc định 0 |
| `borderColor` | `#RRGGBB` | Màu viền, mặc định `#ffffff` |
| `shadow` | số | Bóng đổ 0..1, mặc định 0,5 |
| `frame` | `"none"` \| `"mac"` \| `"phone"` | Khung: không / cửa sổ macOS (thanh tiêu đề có 3 chấm) / điện thoại |
| `frameTheme` | `"dark"` \| `"light"` | Khung macOS tối (mặc định) hoặc sáng |
| `frameTitle` | chuỗi | Tiêu đề cửa sổ macOS (≤ 80 ký tự) |
| `tiltX`, `tiltY` | số | Nghiêng 3D (độ): quanh trục ngang (ngả trước / sau) và trục dọc (trái / phải). File nhận −60..60; giao diện cho chỉnh −45..45 |
| `groupId` | chuỗi | Nhóm (xem `clips[]` của track video) |

Hiệu ứng vào / ra có sẵn trong app (trượt 4 hướng, phóng to dần, hiện dần) chỉ là keyframe ở đầu / cuối đoạn, không có trường riêng.

### Track `graphic` — `clips[]` (Đồ họa, v6)

Mỗi mục là một đồ họa HTML dựng từ một **mẫu** (template) có sẵn trong app. Lớp đồ họa nằm trên mọi lớp khác (video, video phủ, ảnh, phụ đề).

| Trường | Kiểu | Mô tả |
|---|---|---|
| `id` | chuỗi | Mã mục |
| `templateId` | chuỗi `a-z0-9-` (≤ 40) | Mẫu đồ họa, ví dụ `"chu"` (mẫu Chữ). Mẫu không có trong bản app đang mở thì mục vẫn được giữ trong file, xem trước hiện dòng "Thiếu mẫu đồ họa" |
| `start` | số (giây) | Thời điểm bắt đầu trên timeline |
| `duration` | số (giây) | Thời lượng, 0,1..600 |
| `row` | số nguyên | Hàng trong làn (0 = dưới cùng, tối đa 8 hàng). Hàng cao đè hàng thấp. Hai mục chồng thời gian không cùng hàng |
| `params` | object | Tham số theo `schema.json` của mẫu: khóa `^[a-zA-Z][a-zA-Z0-9_]{0,39}$`, giá trị chuỗi (≤ 4000 ký tự), số hữu hạn hoặc boolean. Tham số thiếu lấy giá trị mặc định của mẫu, sai kiểu thì bị bỏ |
| `groupId` | chuỗi | Nhóm (xem `clips[]` của track video) |
| `auto` | `"ai"` | *(v9, không bắt buộc)* Đồ họa do "AI đạo diễn đồ họa" đặt. Chạy lại AI đạo diễn thì các đồ họa này (và tiếng hiệu ứng gắn với chúng) được thay bằng bản nháp mới; đồ họa tự thêm giữ nguyên |

*(v7)* Tham số gắn với theme (trong `schema.json` có `"theme": "accent"`…, ví dụ `thAccent`, `thCard`, `thTitleFont`, hay `hlColor` của mẫu Chữ) có mặc định là chuỗi rỗng `""`, nghĩa là **theo bộ phong cách**: app lấy giá trị từ `theme` của dự án. Ghi một màu / font vào đó thì mục này giữ màu / font riêng. Áp một bộ phong cách sẽ xóa các giá trị riêng đó.

Khóa bắt đầu bằng `_` là của app, không hiện trong form: `_offset` (giây) là phần đã trôi qua của mục gốc khi mục được tách đôi, để hoạt ảnh của nửa sau chạy tiếp thay vì chạy lại từ đầu.

Chữ giàu định dạng (`params.text` của mẫu Chữ) dùng thẻ trong ngoặc vuông:

| Thẻ | Nghĩa |
|---|---|
| `[b]…[/b]`, `[i]…[/i]` | Đậm, nghiêng |
| `[w=900]…[/w]` | Độ đậm 100..1000 |
| `[c=#RRGGBB]…[/c]` | Màu chữ |
| `[f=Tên font]…[/f]` | Font khác cho đoạn này |
| `[s=1.5]…[/s]` | Cỡ chữ gấp bao nhiêu lần (0,3..4) |
| `[hl]…[/hl]`, `[hl=#RRGGBB]…[/hl]` | Hộp đánh dấu sau chữ (màu mặc định theo tham số `hlColor`) |
| `[del]…[/del]` | Gạch ngang |

Xuống dòng là ký tự `\n`. Thẻ sai hoặc không đóng được hiện như chữ thường.

Mẫu Chữ (`src/graphics/templates/chu/schema.json`) có 43 tham số, chia nhóm Nội dung, Font, Hiệu ứng, Vị trí, Hoạt ảnh chữ, Vào / nhấn / ra. Một số tham số chính:

- `text`, `font`, `weight`, `italic`, `size` (px trên khung rộng 1080), `color`, `align`, `uppercase`, `letterSpacing`, `lineHeight`;
- hiệu ứng: `outline`, `shadow`, `glow`, `gradient` + `gradTo` + `gradAngle`, `box` (`none` / `box` / `pill` / `line` / `word`);
- `x`, `y` (% khung), `width` (% khung), `rotate`;
- `textAnim` (hoạt ảnh từng chữ / từng ký tự: `blur`, `slideUp`, `pop`, `typewriter`, `sweep`, `strike`, `count`, `karaoke`), `animBy`, `stagger`, `textDur`, `textDelay`;
- `in`, `inDur`, `emph`, `emphAt`, `emphDur`, `out`, `outDur`.

Ví dụ:

```json
{ "id": "g_1", "templateId": "chu", "start": 2.0, "duration": 3, "row": 0,
  "params": { "text": "[hl]quá đẳng cấp[/hl]", "size": 118, "textAnim": "sweep", "in": "pop", "y": 50 } }
```

**Các mẫu khác** *(v7, 2.4 C)*: thư mục `src/graphics/templates/<id>` (34 mẫu, ví dụ `tieu-de-lon`, `the-tinh-nang`, `chip`, `gia-dem`, `bieu-do-cot`, `the-trich-dan`, `vong-phan-tram`, `o-chat`, `dien-thoai`…). Tham số của từng mẫu nằm trong `schema.json` của mẫu đó. Hầu hết mẫu dùng thêm các nhóm chung:

- **Vị trí**: `x`, `y` (% khung), `width` (%), `scale`, `rotate`.
- **Vào / nhấn / ra**: `in`, `inDur`, `emph`, `emphAt`, `emphDur`, `out`, `outDur`.
- **Màu & font (theo bộ phong cách)**: `thAccent`, `thPrimary`, `thCard`, `thCardText`, `thText`, `thTitleFont`, `thBodyFont`. Mặc định `""` là theo bộ.
- **Video nền khi hiện**: `bgBlur` (0..40 px trên khung rộng 1080) và `bgDim` (0..0,9), làm mờ / tối video dưới đồ họa trong lúc mục hiện.

Tham số dạng danh sách (ví dụ `cards` của Thẻ tính năng) là chuỗi nhiều dòng; mỗi dòng là một mục, các trường cách nhau bằng `|`.

**Mẫu bố cục** (nhóm "Bố cục") thay đổi cả khung video, được vẽ dưới phụ đề và đồ họa:

| `templateId` | Bố cục | Tham số chính |
|---|---|---|
| `lam-mo-nen` | Làm mờ + tối video nền | `bgBlur`, `bgDim`, `inDur` |
| `chia-doi` | Người nói thu vào thẻ bo góc ở nửa dưới / trên, nền gradient | `pos`, `cardH`, `cardW`, `radius`, `focusY`, `bgFrom`, `bgTo`, `inDur`, `label` |
| `nen-toan-man-hinh` | Nền che hết video | `kind` (`gradient` / `grid` / `particles` / `solid`), `bgFrom`, `bgTo`, `lineColor`, `count`, `seed`, `inDur`. Màu để trống thì theo bộ |
| `phong-to` | Phóng to video | `mode` (`emph`: ở mỗi từ nhấn của phụ đề; `hold`: suốt thời gian của mục), `zoom`, `ax`, `ay` |

Ví dụ một thẻ tính năng theo bộ phong cách, video nền mờ 12 và tối 35 %:

```json
{ "id": "g_2", "templateId": "the-tinh-nang", "start": 3.4, "duration": 3.8, "row": 0,
  "params": { "cards": "Aa | Phụ đề đẹp | Font, màu\nzap | Nhanh | Gấp 3 lần", "bgBlur": 12, "bgDim": 0.35 } }
```

### `theme` (v7)

```json
{ "primary": "#FFFFFF", "accent": "#F2E36B", "accent2": "#7EF0C8", "text": "#FFFFFF",
  "card": "#1C1C1E", "cardText": "#FFFFFF", "muted": "#A1A1AA", "bg": "#111114", "bg2": "#2A2A31",
  "titleFont": "Be Vietnam Pro", "bodyFont": "Be Vietnam Pro", "titleWeight": 800, "titleItalic": false,
  "radius": 28, "shadow": 0.35 }
```

Đây là theme mặc định. Màu là `#RRGGBB`. `text` là màu chữ đặt thẳng trên video hoặc nền, `cardText` là chữ trên thẻ, `bg` / `bg2` là màu nền toàn màn hình. `titleWeight` 100..900, `radius` 0..120 px (trên khung rộng 1080), `shadow` 0..1. Trường sai hoặc thiếu lấy theo theme mặc định. Runtime đưa các giá trị này vào biến CSS `--th-*` để mẫu dùng.

### `fonts[]` (font người dùng nhập, v6)

`{ "family": "Bé Bự-Bold", "hash": "<SHA-256 64 ký tự hex của file font>", "name": "Bé Bự-Bold.ttf" }`. File font **không** nằm trong dự án: app giữ nó trong kho riêng trên máy (IndexedDB, theo mã băm). Mở dự án trên máy chưa nhập font đó thì app báo tên font và tên file cần nhập lại; trong lúc thiếu, đồ họa dùng tạm Be Vietnam Pro.

### Track `subtitle` — `clips[]` và `style`

Mỗi dòng: `{ "id", "start", "end", "text" }`, thời gian theo **timeline** (giống file .srt xuất ra), `\n` là xuống dòng. Từ 2.2.5, khi đoạn video bị tách, xóa, cắt mép, đổi thứ tự, nhân bản hoặc đổi tốc độ trong app, app tự tính lại `start`/`end` để dòng phụ đề đi theo lời nói (quy đổi qua thời gian video gốc); file vẫn lưu thời gian timeline.

`style`: `{ "size": 0.05, "posY": 0.78, "color": "#ffffff", "outline": true, "box": false, "maxCharsPerLine": 32 }` — `size` là cỡ chữ theo tỉ lệ chiều cao khung, `posY` là vị trí dọc của khối chữ (0 = trên, 1 = dưới), `maxCharsPerLine` dùng khi tạo phụ đề tự động. *(2.3.8, không bắt buộc)* `boxColor` (`#RRGGBB`, màu nền sau chữ, mặc định đen), `boxOpacity` (0..1, mặc định 0.55), `outlineColor` (`#RRGGBB`, mặc định đen), `uppercase` (viết hoa), `wordsPerLine` (số chữ mỗi dòng khi chia phụ đề, thay cho `maxCharsPerLine`), `maxLines` (số dòng mỗi lần hiện, mặc định 2).

*(v9, không bắt buộc)* `posX` (0,05..0,95, mặc định 0,5): vị trí ngang của tâm khối chữ, theo tỉ lệ chiều rộng khung. Kéo phụ đề trên khung xem trước đổi `posX`/`posY` (hút về giữa khi gần 0,5); kéo góc đổi `size` (0,02..0,16). Bề rộng tối đa của dòng chữ co lại khi khối chữ gần mép để không tràn khung.

*(v6, không bắt buộc)* Kiểu phụ đề:

- `style.preset`: `"classic"` (mặc định, vẽ bằng canvas như trước), `"highlight"` (Đánh dấu vàng), `"serif"` (Serif nhấn, hai tầng), `"karaoke"`, *(2.4 C)* `"follow"` (Chữ đuổi: từ hiện khi được nói, ô màu nhấn chạy theo từ đang nói; không dùng viền). Các kiểu khác `"classic"` do lớp đồ họa HTML vẽ, nên chỉ bản desktop xuất được; bản web xuất theo kiểu Cổ điển. Thêm giá trị mới không đổi version schema: bản cũ gặp giá trị lạ thì dùng `"classic"`.
- `style.accent` (`#RRGGBB`): màu nhấn (hộp vàng, chữ nhấn, từ đang nói).
- `style.font`, `style.emphFont`: font chữ và font của dòng nhấn (kiểu Serif nhấn).
- Mỗi dòng có thể có `emph`: mảng chỉ số từ được nhấn (đếm từ 0 theo từ tách bằng dấu cách), ví dụ `"emph": [1, 2]`. Kiểu Đánh dấu vàng đặt các từ này trong hộp màu nhấn; kiểu Serif nhấn bắt đầu dòng thứ hai từ từ nhấn đầu tiên.
- Thời điểm từng từ lấy từ bản chép lời (`transcript.words`) khi chữ khớp từng từ với dòng phụ đề; không khớp thì chia đều theo độ dài từ.

### `assets[]` (thư viện)

| Trường | Kiểu | Mô tả |
|---|---|---|
| `id` | chuỗi | Mã tài nguyên |
| `kind` | `"audio"` \| `"image"` \| `"video"` | Loại. `video` *(2.4)* = video phụ cho làn Video phủ |
| `name`, `size`, `hash1mb`, `mime` | | Tên, dung lượng, SHA-256 1 MB đầu (để nhận lại file), MIME |
| `duration` | số | Âm thanh, video: thời lượng (giây) |
| `width`, `height` | số | Ảnh, video: kích thước |
| `fps`, `hasAudio`, `videoCodec` | số, boolean, chuỗi | *(2.4)* Chỉ video: khung hình/giây, có tiếng, codec hình |
| `proxyPath` | chuỗi | *(2.4)* Chỉ video, bản Electron: bản proxy H.264 (như `source.proxyPath`) |
| `path` | chuỗi | Chỉ Electron: đường dẫn tuyệt đối |
| `embed` | chuỗi | Ảnh ≤ 400 KB: data URL nhúng sẵn (dự án mở trên máy khác vẫn có ảnh) |

File âm thanh và video không nhúng vào dự án. Bản web tự lấy lại từ bộ nhớ đệm của trình duyệt nếu đã từng nhập trên máy đó; nếu không, thư viện hiện "Thiếu file — Chọn lại".

### `exportSettings`

`{ "resolution": "720" | "1080" | "source", "quality": "light" | "balanced" | "high", "burnSubtitles": true, "loudnorm": false, "denoise": false }` — `burnSubtitles`: gắn phụ đề vào hình khi xuất. *(2.4, chỉ bản Electron có FFmpeg)* `loudnorm`: chuẩn hóa độ to file xuất về −14 LUFS (2 lượt); `denoise`: lọc ồn nền dưới giọng nói. Bản web bỏ qua hai trường này. *(2.4 C)* `fps`: `"auto"` hoặc thiếu = tối đa 30 khung/giây (video gốc nhanh hơn được chia một số nguyên: 59,94 → 29,97, 60 → 30, 50 → 25); `"source"` = giữ khung/giây của video gốc, tối đa 60.

### `short`

`{ "targetDuration": 30, "topic": "", "optionCount": 3, "noSpeech": false, "allowReorder": false, "deepAnalysis": false, "cleanup": { "silence": true, "fillers": true, "repeats": true, "retakes": true, "maxPause": 0.6, "pad": 0.15 } }` — `cleanup` *(2.3.6, không bắt buộc)*: tùy chọn "Tối ưu video có thoại". *(2.3.8)* thêm `offscript` (cắt lời hậu trường), `minCut` (không cắt khoảng lặng ngắn hơn, giây, mặc định 0.3), `minKeep` (mảnh không lời ngắn hơn giữa hai chỗ cắt thì cắt luôn, mặc định 0.35), `smooth` (`"morph"` \| `"dissolve"` \| `"zoom-alt"` \| `"none"`), `smoothDur` (giây, mặc định 0.24), `regenSubs` (tạo lại phụ đề theo lời sau cắt, mặc định true).

### `cleanupLog` *(2.3.6, không bắt buộc)*

Nhật ký lần "Tối ưu video có thoại" gần nhất: `{ "at": "ISO time", "source": "ElevenLabs Scribe v2 + Gemini", "removed": 41.2, "cuts": [{ "start", "end", "reason": "silence" | "filler" | "repeat" | "retake" | "stumble", "text", "by": "local" | "gemini" }] }` — mốc theo thời gian video gốc. *(2.3.8)* `reason` thêm `"offscript"` (lời hậu trường) và `"manual"` (cắt theo kịch bản / phụ đề sửa tay, `by: "user"`); thêm `topic` (chủ đề), `sections` (`[{ "start", "title" }]`, tiêu đề từng phần do Gemini đặt, dùng cho "Tóm tắt kịch bản cắt") và `smooth` (`{ "kind", "dur" }`, cách làm mượt đã dùng).

### `manualShort`

`{ "targetDuration": 30, "segMin": 2, "segMax": 5, "mode": "even" | "random" | "lively", "keepOrder": true, "skipHead": 0, "skipTail": 0, "seed": 1 }`

### `aiOptions[]`

`{ "id", "title", "hook", "reason", "score", "duration", "segments": [{ "start", "end", "reason" }] }` — mốc thời gian là thời gian nguồn sau hậu xử lý.

### `analysis` (cache, có thể bỏ; app sẽ phân tích lại)

| Trường | Mô tả |
|---|---|
| `version` | Phiên bản thuật toán phân tích |
| `done` | `{ audio: boolean, video: boolean }` |
| `thumbs` | `{ interval, width, height, images: [dataURL JPEG] }` |
| `audio` | `{ rate, peaks (base64 Uint8), energy (base64 Uint8, -80..0 dB → 0..255), silences: [{start,end}], speechLikely, speechRatio }` |
| `scenes` | `[{ start, end, motion, energy }]` |
| `reframe` | `{ keyframes: [{t,x,y}], wideIntervals: [{start,end}], samples: [...] }` |

### `transcript`

`{ "provider": "elevenlabs" | "gemini" | "mock", "language": "vi", "approximate": false, "createdAt": "...", "words": [{ "text", "start", "end", "speaker" }] }`

## Ví dụ tối thiểu (viết tay)

```json
{
  "version": 3,
  "name": "Bai giang so 3",
  "aspect": { "preset": "9:16", "w": 9, "h": 16 },
  "tracks": [
    {
      "id": "v1",
      "kind": "video",
      "magnetic": true,
      "clips": [
        { "sourceStart": 12.4, "sourceEnd": 18.9, "reason": "Câu mở đầu gây tò mò" },
        { "sourceStart": 95.0, "sourceEnd": 104.2, "speed": 1.5, "crop": { "mode": "fit-blur" } },
        {
          "sourceStart": 300.5,
          "sourceEnd": 312.0,
          "volume": 1.2,
          "crop": { "mode": "manual", "zoom": 1.3, "keyframes": [{ "t": 300.5, "x": 0.35, "y": 0.45 }, { "t": 310, "x": 0.6, "y": 0.45 }] }
        }
      ]
    },
    { "id": "a1", "kind": "audio", "linkedTrackId": "v1", "clips": [] },
    {
      "id": "s1",
      "kind": "subtitle",
      "clips": [
        { "start": 0.2, "end": 3.0, "text": "Bạn có biết\nđiều này?" },
        { "start": 3.0, "end": 6.4, "text": "Hãy xem đến cuối nhé" }
      ],
      "style": { "size": 0.055, "posY": 0.75, "box": true }
    }
  ],
  "exportSettings": { "resolution": "1080", "quality": "balanced", "burnSubtitles": true }
}
```

Mở file này trong app: bấm **Mở dự án**, chọn file, rồi chọn video nguồn. Vì file không có `source`, app nhận video được chọn mà không kiểm tra khớp; đoạn vượt quá thời lượng video sẽ bị cắt về cuối video.

## Ví dụ đầy đủ (rút gọn phần cache)

```json
{
  "app": "video-editor-pcgx",
  "version": 3,
  "name": "Phong van BS Lan",
  "savedAt": "2026-12-01T08:00:00.000Z",
  "source": {
    "name": "phong-van.mp4",
    "size": 1843200000,
    "duration": 3605.4,
    "hash1mb": "c68dac91ef88261b375327f833f9a04b7413fe5f87ec38c19fef0902fae242ad",
    "width": 1920,
    "height": 1080,
    "fps": 29.97002997002997,
    "videoCodec": "avc",
    "audioCodec": "aac",
    "hasAudio": true
  },
  "aspect": { "preset": "9:16", "w": 9, "h": 16 },
  "tracks": [
    {
      "id": "v1",
      "kind": "video",
      "name": "Video chính",
      "magnetic": true,
      "clips": [
        {
          "id": "c_1",
          "sourceStart": 421.32,
          "sourceEnd": 428.9,
          "start": 0,
          "volume": 1,
          "crop": { "mode": "track", "zoom": 1, "keyframes": [] },
          "origin": "ai",
          "reason": "Hook: câu hỏi gây tò mò về thói quen ăn sáng"
        }
      ]
    },
    { "id": "a1", "kind": "audio", "name": "Âm thanh", "linkedTrackId": "v1", "clips": [] }
  ],
  "exportSettings": { "resolution": "1080", "quality": "balanced" },
  "short": { "targetDuration": 30, "topic": "dinh dưỡng", "optionCount": 3, "noSpeech": false, "allowReorder": false, "deepAnalysis": false },
  "manualShort": { "targetDuration": 30, "segMin": 2, "segMax": 5, "mode": "even", "keepOrder": true, "skipHead": 0, "skipTail": 0, "seed": 1 },
  "aiOptions": [
    {
      "id": "opt_1",
      "title": "3 sai lầm khi ăn sáng",
      "hook": "Bạn có đang bỏ bữa sáng mỗi ngày?",
      "reason": "Mạch ý trọn vẹn, có số liệu cụ thể",
      "score": 87,
      "duration": 30.4,
      "segments": [{ "start": 421.32, "end": 428.9, "reason": "Hook" }]
    }
  ],
  "activeAiOptionId": "opt_1"
}
```

## File kế hoạch đồ họa `.graphics.json` *(2.4 E)*

Danh sách đồ họa để đặt lên làn Đồ họa. App ghi file này bằng nút **Xuất kế hoạch đồ họa** (tab Đồ họa) và đọc lại bằng **Nhập kế hoạch đồ họa**; "AI đạo diễn đồ họa" trả về cùng định dạng (không có các trường `app`, `kind`, `version`). File chỉ chứa tên mẫu, thời gian và tham số, không chứa hình, tiếng hay chữ của video.

```json
{
  "app": "video-editor-pcgx",
  "kind": "graphics-plan",
  "version": 1,
  "createdAt": "2026-12-05T04:30:00.000Z",
  "styleKit": "kem-cam-serif",
  "density": "high",
  "timeline": { "duration": 58.4, "name": "phong-van.mp4" },
  "items": [
    { "template": "tieu-de-lon", "start": 0.4, "duration": 3, "params": { "title": "3 điều cần nhớ" }, "emphasis": ["3"], "sfx": "whoosh" },
    { "template": "chu", "preset": "hop-vang", "word": 42, "wordEnd": 46, "params": { "text": "Giữ ấm cho trẻ" }, "position": "top", "sfx": "pop", "priority": 3, "auto": "ai" },
    { "template": "so-lieu", "start": 20.5, "duration": 3.5, "params": { "value": "90%", "label": "trẻ khỏi sau 3 ngày" }, "layout": "blur", "sfx": "auto" }
  ],
  "zooms": [{ "word": 12, "wordEnd": 15, "zoom": 1.2, "mode": "hold" }],
  "emphasis": [{ "word": 43 }, { "start": 31.2, "end": 31.6 }]
}
```

| Trường | Kiểu | Mô tả |
|---|---|---|
| `kind` | `"graphics-plan"` | Bắt buộc với file (thiếu thì vẫn đọc, để nhận câu trả lời của AI). `version` lớn hơn 1 thì app báo cần cập nhật |
| `styleKit`, `density` | chuỗi | Bộ phong cách và mật độ (`low` / `mid` / `high` = Ít / Vừa / Dày) lúc làm kế hoạch; chỉ để tham khảo |
| `timeline.duration` | số (giây) | Độ dài timeline lúc làm kế hoạch. Lệch > 1 giây so với timeline đang mở thì app báo; đồ họa quá thời lượng bị cắt hoặc bỏ |
| `items[]` | mảng (≤ 200) | Mỗi mục một đồ họa (bảng dưới) |
| `zooms[]` | mảng | Phóng to theo từ: thành mẫu `phong-to`. `word` / `wordEnd` hoặc `start` / `end` (giây), `zoom` 1,02..2 (mặc định 1,18), `mode` `hold` (giữ phóng to, mặc định) hoặc `emph` (nhấp ở từng từ nhấn) |
| `emphasis[]` | mảng | Từ nhấn trong phụ đề: `word` hoặc `start` / `end`. App đánh dấu từ đó trong dòng phụ đề (`emph`), kiểu phụ đề Đánh dấu vàng / Serif nhấn tô nó, mẫu `phong-to` chế độ `emph` nhấp theo nó |

Một mục `items[]`:

| Trường | Kiểu | Mô tả |
|---|---|---|
| `template` | chuỗi | Mã mẫu (thư mục `src/graphics/templates/<id>`). Mẫu không có thì mục bị bỏ |
| `preset` | chuỗi | Kiểu có sẵn của mẫu (ví dụ `hop-vang` của mẫu `chu`); không có thì dùng mặc định |
| `start`, `duration` | số (giây) | Thời gian trên timeline. Thiếu `duration` thì lấy của kiểu / mẫu |
| `word`, `wordEnd` | số nguyên | Thay cho `start`: chỉ số từ trong bản chép lời *trên timeline* (sau khi cắt), đếm từ 0. Đồ họa vào 0,12 giây trước từ `word`, ở tới hết từ `wordEnd` + 0,3 giây. Chỉ số ngoài danh sách thì mục bị bỏ (trừ khi có `start`) |
| `params` | object | Tham số theo `schema.json` của mẫu. Khóa lạ bị bỏ; số kẹp trong giới hạn; lựa chọn / màu sai về mặc định; chữ ≤ 48 ký tự, chữ định dạng ≤ 90 ký tự (không tính thẻ), danh sách ≤ 6 dòng — dài hơn thì cắt ở ranh giới từ và thêm "…" |
| `emphasis` | mảng chuỗi (≤ 6) | Từ trong chữ của đồ họa được tô màu nhấn của bộ phong cách (`[c=accent]…[/c]`) |
| `position` | `top` / `middle` / `bottom` | Vị trí dọc (`y` = 20 / 50 / 70 %), cho mẫu có tham số `y` |
| `layout` | `"blur"` | Làm mờ (14) và tối (35 %) video nền khi thẻ hiện, cho mẫu có `bgBlur` / `bgDim` |
| `sfx` | chuỗi | Tiếng khi vào: một tiếng tạo bằng thuật toán (`whoosh`, `swoosh-up`, `swoosh-down`, `pop`, `click`, `tick`, `type`, `ding`, `cash`, `sparkle`), `auto` (tiếng gợi ý của mẫu, mặc định) hoặc `none`. Âm lượng, biến thể theo bộ tiếng của dự án |
| `priority` | 1..3 | Mục ưu tiên cao được giữ trước khi kế hoạch quá dày (mặc định 2) |
| `row` | số nguyên | Hàng mong muốn trong làn; bận thì app chọn hàng trống thấp nhất |
| `note` | chuỗi | Lý do (chỉ để đọc) |
| `auto` | `"ai"` | Đồ họa do AI đặt (xem `auto` của làn Đồ họa) |

**Kiểm tra và kẹp.** Trước khi đụng vào dự án, app kiểm tra từng mục như trên, rồi:

- thời lượng 0,8..8 giây (bố cục `chia-doi`, `nen-toan-man-hinh`, `lam-mo-nen` ≤ 12 giây, `phong-to` ≤ 20 giây), cắt cho vừa cuối timeline;
- với AI đạo diễn đồ họa (không áp cho file nhập): mật độ Ít / Vừa / Dày = tối đa 3 / 6 / 10 đồ họa mỗi phút, hai đồ họa vào cách nhau ít nhất 6 / 3 / 1,5 giây, cùng lúc tối đa 1 / 2 / 2 đồ họa (thẻ nằm trên một nền toàn màn hình không tính), phóng to tối đa 2 / 4 / 6 lần mỗi phút; hai bố cục (chia đôi, nền, làm mờ) không chồng nhau;
- tránh mặt: khi video đã phân tích có khuôn mặt, đồ họa có vị trí dọc nằm đè lên mặt được dời lên trên hoặc xuống dưới mặt, không vào dải phụ đề.

Mỗi mục bị bỏ hoặc bị chỉnh được liệt kê trong thông báo. Toàn bộ kế hoạch (đồ họa, tiếng của chúng, từ nhấn) vào dự án trong **một bước Hoàn tác**. Nhập file khi timeline đã có đồ họa thì app hỏi **Thay toàn bộ** hay **Thêm vào**.

Xuất: mỗi đồ họa ghi `template`, `start`, `duration`, `row`, toàn bộ `params` riêng, `sfx` (tiếng vào đang gắn, hoặc `none`), `auto`; từ nhấn của phụ đề ghi vào `emphasis` theo giây. Nhập lại file vừa xuất cho đúng các đồ họa đó.

