# Báo cáo kiểm thử

## 2.4 — AI edit Video có duyệt: Bước 1 đề xuất → Kịch bản duyệt → Bước 2 cắt (2026-12-05, `package.json` 2.4.0)

Môi trường thử như giai đoạn E: Linux, 4 nhân, không GPU, Chromium của Playwright, ffmpeg 6.1. **Không có key ElevenLabs / Gemini**: chép lời và đề xuất chạy bằng provider giả lập (`?mockAI=1&mockEnergy=1&mockSpeech=review`) trên video tổng hợp `speech_review.mp4` (mỗi từ là một âm 200 Hz dài 0,26 s, một "ừm" không có trong bản chép lời là âm 150 Hz nhỏ hơn ở 15,95–16,22 s). Yêu cầu gửi ElevenLabs chỉ được kiểm tra qua `fetch` giả. Video C0493 người dùng gửi chỉ nằm trong thư mục tạm của phiên, không đưa vào repo và không chép lời được khi không có key.

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | 376/376 đạt (36 file) |
| E2E (Playwright, Chromium) | 63/63 đạt (6,2 phút) trên bản build cuối. Lượt trước 62/63: bài cũ `g6` (nhập `.srt` trên timeline đã cắt và 2× nay hỏi giờ video gốc hay đã dựng, bài test chưa trả lời); đã sửa bài test |
| Smoke Electron (chạy sau E2E) | Đạt cả 5: gốc `ok: true`; 2.4 A 19/19; âm thanh 16/16 (bản sao −14,0 LUFS, đỉnh −5,9 dBTP); đồ họa B 12/12; giai đoạn C 38/38 (23,8 / 26,2 / 26,5 khung/giây có đồ họa). Phiên này không đổi đường xuất video |

### Bài mới

| Test | Kết quả |
|---|---|
| Unit `reviewScript.test.ts` (19): dựng Kịch bản duyệt đúng định dạng mẫu (tiêu đề, `[ĐOẠN … | Nguồn: …]`, câu, `[-ừm-]` và `[-…0,8s-]` trong câu, `{ừm? 0,3s}`, khối `[CẮT BỎ – lý do | Nguồn: … | n s]`); đọc lại bản đã sửa và căn theo mốc từng từ (xóa = cắt, bỏ `[- -]` = giữ, xóa `{ừm?}` = cắt, `[GIỮ …]` lấy lại khối, đổi chữ = sửa chính tả, chữ gõ thêm vào từ bên cạnh, dòng ngoài phần lời bị bỏ qua); đếm chỗ giữ lại theo cụm; tiếng nói không có chữ (ngưỡng theo năng lượng của từ, ≥ 0,15 s, không lấy khoảng lặng); rà từ đệm (chắc chắn / có thể, sát chữ); đánh dấu vào bản duyệt; đổi giờ SRT gốc ↔ đã dựng (dòng trong đoạn đã cắt bị bỏ, mốc ở ranh giới đoạn cắt); lưu / mở dự án giữ bản duyệt, bản duyệt hỏng bị bỏ | Đạt |
| Unit `elevenlabsRequest.test.ts` (1): yêu cầu gửi có `no_verbatim=false`, `scribe_v2`, mốc theo từ, tiếng Việt; "ừm" trả về là một từ riêng | Đạt |
| E2E `g17` Bước 1 → sửa → Bước 2 → Hoàn tác: chế độ mặc định có duyệt, Bước 2 mờ khi chưa có bản duyệt; Bước 1 không đổi timeline và lịch sử (so JSON); bản duyệt đúng dạng mẫu (tiêu đề, `[ĐOẠN 1 – Mở đầu | Nguồn: …]`, `[CẮT BỎ – Nói lại (giữ lần sau) | …]`, "ừm" của bản chép lời đánh dấu `[-ừm-]`); "à" sát chữ để nguyên, "ừm" không có chữ hiện thành `{ừm? 0,3s}`; sửa chính tả "Xin chào, các bạn."; Rà từ đệm: 1 tiếng không có chữ (tích sẵn), "à" là "có thể là từ đệm" (không tích sẵn) → tích → đánh dấu vào bản duyệt; Tải `.txt` đúng nội dung; Bước 2: hộp xác nhận báo sửa chữ 1 từ, cắt 1 chỗ không có chữ, một lần Hoàn tác; sau Bước 2 "à", "ừm", tiếng không có chữ không còn trong video (≤ 0,03 s còn lại) lẫn phụ đề, chữ sửa có trong phụ đề và bản chép lời, các từ giữ lại vẫn phát; xuất 2 loại SRT đúng tên file, LF, đúng mốc; nhập lại SRT giờ gốc → giờ đã dựng; chạy lại Bước 2 thay bước trước; một Hoàn tác về đúng video trước Bước 2 (so JSON) | Đạt |
| E2E `g17` đóng / mở lại cửa sổ giữ bản đang sửa, Khôi phục bản AI đề xuất, mở `.txt` có BOM + CRLF, file sai loại bị từ chối, hộp xác nhận báo "Giữ lại 1 chỗ AI đề xuất cắt" | Đạt |
| E2E `g17` chế độ "Cắt luôn, không duyệt" rồi Rà từ đệm sau cắt: tìm lại với ngưỡng 0,5 s / 0,15 s, cắt chỗ đã tích (một bước Hoàn tác), Hoàn tác trả lại | Đạt |
| E2E cũ `g6`, `g8`, `g9`, `g15`, `screenshots`: chọn "Cắt luôn" trước khi chạy dọn video; xuất SRT chọn "SRT sau cắt", file LF, tên `_SRT-sau-cat_gio-video-da-dung.srt` | Đạt |

### Số đo

| Đo | Kết quả | Ngưỡng đạt |
|---|---|---|
| SRT sau cắt so với mốc từ trên timeline (E2E `g17`) | lệch lớn nhất 0,001 s (4 dòng) | ≤ 0,1 s |
| SRT bản duyệt so với mốc từ của bản chép lời (giờ video gốc) | lệch lớn nhất 0 s (4 dòng) | ≤ 0,1 s |
| Tiếng nói không có chữ trong `speech_review.mp4` | 1 chỗ, 15,95–16,22 s (âm thật ở 15,95–16,22 s); không báo nhầm khoảng lặng hay tiếng ồn nền −61,8 dB | đúng chỗ, ≥ 0,15 s |
| Bước 1 (giả lập, video 20 s) | dưới 1 giây, timeline không đổi | không đổi timeline |

Ảnh chụp: `docs/screenshots/31-kich-ban-duyet.png`, `32-ra-tu-dem-truoc-cat.png`, `33-ai-edit-hai-buoc-sau-cat.png`, `34-xuat-hai-loai-srt.png`, `35-ra-tu-dem-sau-cat.png`.

### Chưa thử được

- ElevenLabs thật với `no_verbatim=false` trên tiếng Việt: số "ừm / ờ / à" trả về, mốc của từ đệm ngắn.
- Gemini thật: đề xuất cắt trên lời nói thật, chủ đề và tên đoạn.
- Ngưỡng tiếng nói không có chữ trên giọng thật có nhạc nền / tiếng ồn; video C0493.
- Tải file `.srt` xuất ra lên YouTube / Facebook; mở Kịch bản duyệt trong Notepad của Windows rồi mở lại.

## 2.4 — giai đoạn E: AI đạo diễn đồ họa, kế hoạch đồ họa, AI học phong cách v3 (2026-12-05, `package.json` 2.4.0)

Môi trường thử như giai đoạn D: Linux, 4 nhân, không GPU, Chromium của Playwright, ffmpeg 6.1. **Không có key Gemini**: AI đạo diễn đồ họa và AI học phong cách chạy bằng provider giả lập (`?mockAI=1`); yêu cầu gửi Gemini chỉ được kiểm tra qua `fetch` giả. **Hai video mẫu không được đính kèm** trong phiên này, nên phần học phong cách được thử trên video tổng hợp `tests/fixtures/kit_ref.mp4` (720×1280, 20 giây, khối màu kem / trắng / cam / bạc hà xen kẽ, 5 tiếng pop), bắt chước kiểu màu của bộ Kem – Cam Serif.

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | 356/356 đạt (34 file) |
| E2E (Playwright, Chromium) | 60/60 đạt, 2 lần chạy: 6,4 phút (trước khi sửa nút xuống dòng) và 6,1 phút (lượt cuối) |
| Smoke Electron (chạy sau E2E) | Đạt cả 5: gốc `ok: true`; 2.4 A 19/19; âm thanh 16/16 (bản sao −14,0 LUFS, đỉnh −5,9 dBTP, hạ nhạc sau chuẩn hóa −12,02 dB, thêm nhạc + tiếng hiệu ứng chậm hơn 5 %); đồ họa B 12/12; giai đoạn C 38/38 (22,7 / 24,6 / 25,1 khung/giây có đồ họa) |

### Bài mới

| Test | Kết quả |
|---|---|
| Unit `plan.test.ts` (19): đọc câu trả lời AI và file `.graphics.json`; báo rõ file không phải JSON, file phong cách, file dự án, bản mới hơn; mẫu không có bị bỏ, kiểu lạ về mặc định; tham số lạ bị bỏ, số bị kẹp; chữ ≤ 48 ký tự, chữ định dạng ≤ 90, danh sách ≤ 6 dòng; thời điểm theo từ, từ ngoài danh sách bị bỏ; thời lượng kẹp 0,8–8 giây, quá cuối video thì bỏ; mật độ (khoảng cách, mọi cửa sổ 60 giây, ưu tiên cao giữ trước); giới hạn lớp, bố cục không chồng nhau; phóng to theo từ; tránh mặt (dời lên / xuống, không vào dải phụ đề); thay đồ họa AI cũ, giữ đồ họa tự thêm; xuất → nhập khứ hồi | Đạt |
| Unit `director.test.ts` (7): danh mục đủ 34 mẫu; lời nói "số thứ tự, chữ, giây" kèm bộ phong cách, mật độ, tỉ lệ khung; schema câu trả lời (danh sách mẫu đóng, tham số key / value); câu trả lời → kế hoạch, đánh dấu "ai"; provider giả lập đúng mật độ, lỗi cố ý bị bắt; lời nói lấy từ phụ đề; yêu cầu gửi Gemini (lời dặn hệ thống, danh mục, lời nói, nhiệt độ 0,6, schema) qua `fetch` giả | Đạt |
| Unit `styleKit.test.ts` (19): gom cụm màu (kem, trắng, cam, bạc hà, mực tách riêng, đúng tỉ lệ, tất định; độ phủ theo khung; chỉ gom trên khung có đồ họa khi AI đánh dấu ≥ 2); vai trò màu bộ sáng / tối; màu AI gọi tên gần cụm đo được thì lấy đúng mã đo; font gần nhất trong 25 font; preset phụ đề; mật độ; tiếng "pop" ngắn, bỏ qua lời nói; đếm mẫu và bố cục; video kem / cam → gần Kem – Cam Serif; thành `StyleKit` (cùng công thức → cùng đối tượng); `kitOf`, danh sách bộ, áp bộ, thư viện; provider giả lập; kiểm tra phần "kit" của câu trả lời AI; `.style.json` v1 / v2 / v3, bộ hỏng bị bỏ kèm ghi chú, bản mới hơn bị từ chối; dự án mở lại giữ bộ | Đạt |
| E2E `g16` kế hoạch đồ họa: xuất `.graphics.json` 2 đồ họa + tiếng, xóa, nhập lại đúng như cũ (cả tiếng vào); một lần Hoàn tác bỏ cả đồ họa lẫn tiếng, Làm lại đặt lại; file có mục sai (mẫu lạ, thời lượng 99 giây, cỡ 9999, chữ dài, tham số lạ) được bỏ / kẹp / rút gọn kèm lý do; hỏi Thay toàn bộ / Thêm vào; file phong cách bị báo lỗi, không đụng dự án | Đạt |
| E2E `g16` AI đạo diễn đồ họa (giả lập): video 3 phút, bộ Kem – Cam Serif, mật độ Dày; chưa có lời nói thì đề nghị tạo phụ đề trước; bản nháp < 2 phút; tiêu đề hook trong 3 giây đầu; khoảng cách ≥ 1,5 giây; mọi cửa sổ 60 giây ≤ 10 đồ họa; đồ họa tự thêm giữ nguyên khi chạy lại; một lần Hoàn tác bỏ cả đồ họa lẫn tiếng | Đạt (số liệu dưới) |
| E2E `g16` AI học phong cách v3 (giả lập) từ `kit_ref.mp4`: bộ gần Kem – Cam Serif ≥ 80 %, sai khác màu theo vai trò < 0,06; Playfair nghiêng; preset Serif; mẫu hay dùng; 9–11/16 khung có đồ họa → Dày; có tiếng hiệu ứng; lưu `.style.json` v3 rồi mở lại ra cùng bộ; Áp dụng + AI đạo diễn đồ họa: bộ "Học: Kem mẫu", preset Serif, bật Tự gắn tiếng hiệu ứng, ≥ 15 đồ họa, > 5 tiếng; một lần Hoàn tác về như cũ | Đạt (số liệu dưới) |
| E2E `g9-v238` (cũ): file `.style.json` lưu ra là version 3, có `kit.colors` | Đạt |

### Số đo

| Đo | Kết quả | Ngưỡng đạt |
|---|---|---|
| AI đạo diễn đồ họa (giả lập), video 3 phút, Dày, Kem – Cam Serif | 29 đồ họa, 18 lần phóng to, 24 tiếng hiệu ứng, nhấn 33 từ phụ đề; bỏ 6 mục sai hoặc quá dày, chỉnh 4 giá trị; 514 từ lấy từ phụ đề; 0,2 giây (không tính tạo phụ đề giả lập) | < 2 phút, ≥ 15 đồ họa |
| Học phong cách từ `kit_ref.mp4` | gần "Kem – Cam Serif" 97 %; 10/16 khung có đồ họa → khoảng 13,4 đồ họa/phút (Dày); khoảng 15 tiếng ngắn/phút (5 tiếng pop trong 20 giây) | ≥ 80 %, 9–11 khung |
| Áp dụng + AI đạo diễn đồ họa với bộ học được | 30 đồ họa, 18 lần phóng to, 25 tiếng hiệu ứng, nhấn 33 từ; bỏ 5 mục | ≥ 15 đồ họa, > 5 tiếng |

Tốc độ xuất không đổi so với giai đoạn D: giai đoạn E không đụng đường xuất (smoke giai đoạn C 22,7 / 24,6 / 25,1 khung/giây, giai đoạn D 23,3–28,3).

Bộ học được từ video tổng hợp chỉ cho thấy cách đo đúng hướng: màu được vẽ gần màu của bộ Kem – Cam Serif nên kết quả gần là điều chờ đợi. Video mẫu thật có người nói, nền phức tạp và chữ cháy sẵn, nên kết quả có thể kém hơn. Cần đính kèm lại `video_2.mp4` để đo.

### Chưa thử được

- Gemini thật: chất lượng chữ AI viết, thời gian một lần gọi với 3000 từ, số mục bị bộ kiểm tra bỏ.
- Hai video mẫu thật (xem trên).
- Bản sao Chuẩn hóa / Lọc ồn ở tab Âm thanh trên Windows với video dài (smoke Linux đã đo trên video 12 giây).

## 2.4 — giai đoạn D: Âm thanh (2026-12-04, `package.json` 2.4.0)

Môi trường thử như giai đoạn C: Linux, 4 nhân, không GPU, Chromium của Playwright, ffmpeg 6.1 để đo. "Giọng" là tiếng bíp 880 Hz của video mẫu (1,5 giây có, 1,5 giây không); "nhạc" là `tests/fixtures/music.mp3` (330 + 495 Hz). Không dùng video hay giọng của người dùng.

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | 298/298 đạt (30 file), gồm 2 bài chạy FFmpeg thật |
| E2E (Playwright, Chromium) | 51/51 đạt (5,3–5,6 phút, 3 lần chạy). Lần chạy đầu sau khi thêm làn Tiếng hiệu ứng: 49/50, bài cũ "làn Ảnh nhiều lớp" kéo ảnh ở mép dưới cửa sổ 900 px (làn mới đẩy làn Ảnh xuống) — test nay cuộn làn vào khung trước khi kéo |
| Smoke Electron âm thanh mới `tests/electron-smoke-audio.cjs` | 10/10 đạt (3 lần chạy) |
| Smoke Electron cũ | Đạt: gốc `ok: true`, 2.4 A 19/19, đồ họa B 12/12, giai đoạn C 38/38 |

### Bài mới

| Test | Kết quả |
|---|---|
| Unit `sfxSynth.test.ts` (13): 10 loại tiếng đúng độ dài, đỉnh đúng −3 dBFS và không quá 0 dBFS, không có DC, đủ to, hai đầu về 0; cùng seed ra cùng từng mẫu, seed khác ra tiếng khác; whoosh / swoosh lên có tâm phổ quét lên, swoosh xuống quét xuống; độ sáng cao thì tâm phổ cao | Đạt |
| Unit `sfxSets.test.ts` (12): 34 mẫu hợp lệ, trường "sfx" đúng loại; đọc dạng chuỗi và `{in, out}`; thời điểm tiếng theo hoạt ảnh vào (whoosh chạm ở 60 % hoạt ảnh); tiếng lúc ẩn đi; cắt phần đầu khi đồ họa ở 0 s; 4 bộ tiếng, bộ của bộ phong cách; gắn tiếng bỏ qua đồ họa đã có tiếng; cắt mép tiếng có fade 4 ms; tiếng người dùng đổi tần số mẫu; thiếu file thì im | Đạt |
| Unit `sfxMix.test.ts`: bộ trộn của file xuất cộng tiếng hiệu ứng khớp từng mẫu với hàm tạo tiếng (sai số < 1e-7, khối 7000 mẫu, 2 kênh); tắt làn thì im | Đạt |
| Unit `duck.test.ts` (17): không có giọng thì không đụng nhạc; mức hạ, nhìn trước, giữ, thời gian lên đúng giá trị đặt; khoảng nghỉ ngắn giữ nhạc thấp, khoảng nghỉ dài cho nhạc lên; giọng dưới ngưỡng hoặc tiếng lóe ngắn không hạ; −12 dB = ×0,251; kẹp giá trị sai; giọng theo vị trí, tốc độ, âm lượng của đoạn; giọng đọc đánh dấu là giọng; đọc / ghi schema v8, mở file v7 | Đạt |
| Unit `xfade.test.ts` (10): cắt thật kéo dài đoạn trước 16 ms từ nguồn, đoạn sau không dời; gA² + gB² = 1 trong cửa sổ; tốc độ 2× tính tay cầm theo timeline; hết nguồn hoặc 0 ms thì fade 5 ms; tay cầm bị giới hạn bởi nguồn còn lại và độ dài đoạn sau; đoạn tách cùng âm lượng được gộp, khác âm lượng thì chuyển tuyến tính; khoảng trống, ảnh, clip tắt tiếng, âm thanh kéo lệch thì không hòa âm; đường cong cho GainNode khớp | Đạt |
| Unit `toolsCore.test.ts` thêm: đọc đỉnh thật từ ebur128; mức hạ để đỉnh ≤ −1 dBTP; FFmpeg thật: giọng −23 LUFS + tiếng hiệu ứng đỉnh −2,3 dBFS → −14 ± 1 LUFS, đỉnh ≤ −1 dBTP; file "nóng" (đỉnh > −1 dBTP sau AAC) qua lượt hạ đỉnh thì ≤ −1 dBTP | Đạt |
| E2E `g14` hạ nhạc: nhạc thêm bật sẵn; đường vàng −12 dB; kéo Mức hạ −20 là một bước hoàn tác; đo mức nhạc trên file xuất ở 24 thời điểm so với đường của xem trước | Đạt (bảng dưới) |
| E2E `g14` thư viện tiếng hiệu ứng: nghe thử, đổi biến thể, kéo thả xuống làn, bấm + thêm ở kim phát; đổi biến thể ở cột Thuộc tính rồi hoàn tác; "Tự gắn" mặc định tắt, bật lên thì Tiêu đề lớn có 2 tiếng (vào + ra) trong một bước hoàn tác; tiếng đi theo khi kéo đồ họa, bị xóa cùng đồ họa; "Gắn tiếng cho mọi đồ họa" một bước, bấm lại không gắn thêm; bộ Đỏ tin tức gợi ý bật | Đạt |
| E2E `g14` tiếng hiệu ứng xem trước = file xuất, tiếng của người dùng: 4 tiếng, so tiếng xem trước (OfflineAudioContext, cùng lịch phát với lúc phát thật) với file xuất; phát thật thì đủ 4 tiếng được lên lịch; nhập WAV, thêm vào timeline, dự án chỉ ghi hash; xóa khỏi thư viện thì dự án báo thiếu | Đạt (bảng dưới) |
| E2E `g14` hòa âm: 3 đoạn cắt trong tiếng bíp, lệch pha một phần tư chu kỳ; xem trước ghi 2 lần hòa âm cân công suất 16 ms; ô "Hòa âm ở điểm cắt" về 0 là một bước hoàn tác; xuất 2 bản (16 ms và tắt) rồi đo | Đạt (bảng dưới) |
| Smoke âm thanh: xuất thường 12 giây; thêm nhạc (hạ sẵn) + 3 tiếng hiệu ứng: đo hạ nhạc, tiếng hiệu ứng đúng chỗ, tốc độ; thêm chuẩn hóa + lọc ồn: app và ffmpeg đo −14 LUFS, đỉnh, hạ nhạc sau chuẩn hóa; không lỗi console | 10/10 đạt |

### Số đo

| Đo | Xem trước | File xuất | Ngưỡng đạt |
|---|---|---|---|
| Hạ nhạc, mức nhạc lúc có giọng (24 thời điểm) | −12,00 dB | −11,80 đến −12,00 dB (−11,8 ở sát lúc giọng dừng) | ± 0,5 dB |
| Tiếng hiệu ứng: độ lệch thời gian, tương quan dạng sóng | — | 0 ms, r = 0,981 | ≤ 2 ms, r > 0,97 |
| Mức whoosh / ding / pop | −18,54 / −24,24 / −20,91 dBFS | −18,63 / −24,24 / −20,91 dBFS | ± 0,5 dB |
| Mức tiếng gõ phím | −28,51 dBFS | −30,56 dBFS | ± 3 dB khi dùng AAC wasm (xem KNOWN_ISSUES mục 16) |
| Hòa âm: mức thấp nhất quanh điểm cắt so với mức ổn định | 2 lần hòa âm, 16 ms, cân công suất (ghi lại khi phát) | −0,31 dB (hòa âm) / −11,7 dB (tắt) | > −1,5 dB / < −6 dB |
| Hòa âm: khớp môi | — | Ngoài 16 ms sau điểm cắt, hai bản trùng từng mẫu (lệch 0, r > 0,995); tiếng bíp dừng đúng 2,5 s (± 4 ms) | lệch 0 |
| Smoke: hạ nhạc trên file xuất (330 Hz) | — | −11,98 dB; sau chuẩn hóa −12,02 dB | −12 ± 1,5 dB |
| Smoke: chuẩn hóa + lọc ồn | — | app báo −11,1 → −14,0 LUFS, đỉnh −5,9 dBTP; ffmpeg đo −14,0 LUFS, −5,9 dBTP | −14 ± 1 LUFS, ≤ −1 dBTP |

### Tốc độ xuất

| Cảnh | Giai đoạn C | Giai đoạn D |
|---|---|---|
| Smoke âm thanh, 12 giây 720p: chỉ tiếng gốc | — | 3,9–4,3 giây (83,7–93,1 khung/giây), 3 lần chạy |
| Cùng cảnh + nhạc hạ theo giọng + 3 tiếng hiệu ứng | — | 4,1–4,7 giây: chậm hơn 6 %, 14 %, 7 % ở 3 lần chạy (thêm 0,3–0,6 giây) |
| Cùng cảnh + chuẩn hóa + lọc ồn (FFmpeg sau khi ghi) | — | thêm 1,9 giây |
| Smoke giai đoạn C, 3 cảnh 15 giây 1080×1920 có đồ họa | 21,6 / 22,3 / 24,2 khung/giây | 23,7 / 23,3 / 26,0; 24,8 / 25,6 / 26,4; 27,0 / 26,4 / 28,3 khung/giây (3 lần chạy) |

Các cảnh của smoke giai đoạn C không có tiếng hiệu ứng (tự gắn mặc định tắt), nên số khung/giây chỉ cho thấy phần âm thanh mới không làm chậm đường xuất cũ. Chênh lệch nằm trong mức dao động giữa các lần chạy.

### Phát hiện khi đo

- **Bộ mã hóa AAC dạng wasm** (máy không có AAC sẵn, như máy test) làm nhòe đầu các cú gõ phím. Tiếng "Gõ phím" trong file xuất nhỏ hơn xem trước khoảng 2 dB. Bộ trộn đúng từng mẫu (unit `sfxMix`); FFmpeg AAC giữ được đầu cú gõ. Windows dùng AAC của hệ điều hành, chưa đo.
- **Tiếng hiệu ứng to hơn hẳn giọng**: thử với tiếng giả lập (giọng −29 LUFS, tiếng pop gần 0 dBFS), loudnorm không đạt −14 LUFS mà dừng ở −17 LUFS, vì phải giữ đỉnh −1,5 dBTP. Với tỉ lệ thường gặp (giọng −23 LUFS, tiếng hiệu ứng đỉnh −2,3 dBFS) thì đạt −14,4 LUFS, đỉnh −1,1 dBTP. Lượt hạ đỉnh mới bảo đảm đỉnh ≤ −1 dBTP sau AAC.
- **Hạ tầng test**: `__pcgx.actions.lastExport = null` không có tác dụng (module namespace không gán được), nên khi một trang xuất hai lần, test không đợi lần thứ hai. Phát hiện khi bài hòa âm đọc ra hai file giống hệt nhau. Đã thêm `resetLastExport()`. Smoke giai đoạn C (xuất nhiều lần trong một trang) vẫn đạt 38/38 khi đợi đúng.

### Ảnh chụp

Ảnh trong `test-results/` (không vào repo): `v24d-duck.png` (bảng Hạ nhạc khi có giọng, đường vàng), `v24d-sfx.png` và `v24d-sfx-lib.png` (thư viện, làn Tiếng hiệu ứng, cột Thuộc tính), `v24d-sfx-zoom.png` (dạng sóng trên làn), `v24d-xfade.png` (ô Hòa âm ở điểm cắt), `v24d-electron-audio.png`. Đã xem: chữ không bị cắt, dấu tiếng Việt đủ. Làn Tiếng hiệu ứng ở mức phóng 3 phút chỉ là vạch mảnh; phóng to thì thấy dạng sóng và tên tiếng.

Hướng dẫn sử dụng (chụp riêng ở 1440×900 và 1280×640, không vào repo): trang mới "Hạ nhạc khi có giọng, tiếng hiệu ứng" bị thanh cuộn che dòng cuối trong khi bên dưới còn trống. Nguyên nhân: nội dung giới hạn 60 % chiều cao màn hình, còn danh sách 18 trang bên trái cao hơn. Đã sửa: nội dung dùng đúng chiều cao của danh sách và chỉ cuộn khi dài hơn. Đo lại cả 18 trang: chỉ trang 9 (Bộ phong cách) dài hơn khung và cuộn. Ở cửa sổ thấp 640 px, cả hộp thoại cuộn như trước.

### Chưa kiểm thử được

- Nghe thật bằng tai và trên loa / tai nghe: test chỉ đo số.
- Bản Windows: bộ mã hóa AAC của Windows với tiếng gõ phím; chuẩn hóa + lọc ồn + hạ nhạc trên video thật có lời nói.
- Hạ nhạc với video gốc có tiếng ồn hoặc nhạc nền sẵn.

## 2.4-C bổ sung sau thử nghiệm (2026-12-04, `package.json` 2.4.0)

Làm theo 2 video người dùng xuất bằng app (60 giây 720p 59,94 khung/giây, và 30 giây 1080p 25 khung/giây) và một ảnh chụp app. Khung hình của 2 video chỉ được xem trong thư mục tạm của phiên, không đưa vào repo. Môi trường thử như giai đoạn C.

### Đánh giá 2 video người dùng gửi

| Thấy trong video | Nguyên nhân | Xử lý |
|---|---|---|
| Thẻ biểu đồ, ô chat, số đếm nằm đè lên mặt bác sĩ | Mẫu đặt ở giữa khung theo mặc định; app chưa biết mặt người ở đâu | **Tránh mặt**: nhận diện mặt khi thêm, dời lên / xuống; nút làm lại |
| Số đếm hiện "+0   %" có khoảng trống lúc đang đếm | Mỗi số giữ sẵn bề rộng của số cuối, căn trái | Giữ bề rộng ở cả khối, căn về phía không có chữ bên cạnh |
| Phụ đề có dòng chỉ một chữ | Chia dòng tham lam: dòng hơi quá khổ thì đẩy một chữ xuống | Thu chữ tối đa 25 % nếu vừa một dòng; không thì chia dòng đều |
| Tên trong Ô chat, nhãn của Vòng phần trăm khó đọc trên tường trắng | Chữ trắng mảnh, bóng quá nhẹ | Bóng chữ 2 lớp; vầng tối sau số phần trăm |
| Bản 60 giây 1080p quá nặng để gửi (người dùng phải gửi bản 720p) | Một phần vì xuất giữ 59,94 khung/giây của video gốc: gấp đôi số khung so với 30. Bitrate tính theo số khung nên file nặng gần gấp đôi, và đoạn có đồ họa xuất lâu gần gấp đôi | Mặc định xuất tối đa 30 khung/giây (file và thời gian xuất giảm khoảng một nửa), có lựa chọn "Theo video gốc" |
| Cửa sổ app tràn xuống dưới thanh tác vụ (ảnh chụp) | Cửa sổ cố định 1440×900, tối thiểu 1100×680 | Cửa sổ theo vùng làm việc của màn hình, phóng to khi màn nhỏ |
| Các thanh chữ vàng ở video 30 giây | Là phụ đề đã cháy sẵn trong video gốc, không phải lỗi app | Ghi vào việc có thể làm: che phụ đề có sẵn |

Đánh giá chung: đồ họa, bộ phong cách và bố cục chạy đúng như xem trước. Lỗi chính là bố trí (che mặt, dòng lẻ) và độ đọc rõ trên nền sáng. Các lỗi này đã sửa ở mức tự động, kèm nút để làm lại.

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | 243/243 đạt (25 file) |
| E2E (Playwright, Chromium) | 47/47 đạt (5,2 phút). Lần chạy đầu 46/47: ô màu của Chữ đuổi bắt đầu trượt 0,1 giây trước khi từ kế tiếp được nói; đã sửa cho ô trượt đúng lúc từ bắt đầu, chạy lại đạt |
| Smoke Electron giai đoạn C `tests/electron-smoke-gfxc.cjs` (3 cảnh) | 38/38 đạt. Lần chạy đầu 37/38: máy test không có GPU nên không có WebGL, MediaPipe không đọc được ảnh và Tránh mặt trả về lỗi khó hiểu. Đã sửa: app nhận ra trường hợp này và báo rõ; smoke chạy thêm lần thứ hai với WebGL phần mềm (SwiftShader) và nhận diện chạy được |
| Smoke Electron giai đoạn B, gốc, 2.4 A | Đạt: smoke đồ họa giai đoạn B 12/12, smoke gốc `ok: true`, smoke 2.4 A 19/19 |
| Ảnh thu nhỏ | Sinh lại 6 ảnh của 4 mẫu có thêm bóng chữ (các ảnh khác không đổi điểm ảnh nào); `--check` đạt |
| Workflow Windows `windows.yml` | Lượt 47369726992 (commit `105da4d`, 7 phút 21 giây): **đạt** mọi bước: typecheck, unit, build bộ cài 2.4.0 + bản lite, thử cài → chạy → cập nhật → gỡ. Bài thử cài vẫn là bài của giai đoạn A: chưa xuất video có đồ họa, chưa thử Tránh mặt trên Windows |

### Bài mới

| Test | Kết quả |
|---|---|
| Unit `c8.test.ts` (12 bài): tránh mặt (không che thì giữ, che thì dời và không còn che, tránh dải phụ đề, không có chỗ tốt hơn thì giữ); khung/giây (59,94 → 29,97; 60 → 30; 50 → 25; 120 → 30; "theo gốc"; lưu / đọc lại); cửa sổ vừa màn hình; phụ đề chia dòng đều, thu chữ, giữ cỡ khi quá dài | Đạt |
| Unit `graphicsC.test.ts` cập nhật: 7 bộ phong cách, mẫu gợi ý có thật, tương phản màu nhấn / chữ thẻ, font có trong thư viện | Đạt |
| E2E `g13` Chữ đuổi: từ đầu hiện, chữ tối trên ô xanh; từ chưa nói ẩn; ô màu nằm dưới từ đang nói; từ đã nói trở lại màu trắng; hết câu thì hiện đủ; câu dài chia dòng đều (dòng cuối ≥ 2 từ); ảnh 27 | Đạt |
| E2E `g13` Tránh mặt: mô hình thật tải và chạy trên khung xem trước; với mặt giả lập ở giữa khung, mẫu Chữ thêm vào bị dời > 10 % và có thông báo; Ctrl+Z một lần trả về vị trí mẫu; nút "Tránh mặt" dời lại; không có mặt thì báo và không dời; máy không có WebGL thì báo "WebGL bị tắt" và không dời | Đạt |
| E2E `g13` khung/giây: video 30 khung/giây không hiện lựa chọn; video 59,94 hiện "29.97 (nhanh, khuyên dùng)" và "Theo video gốc (59.94)", lưu vào dự án | Đạt |
| E2E `g13` 5 bộ mới: thấy đủ, tên không bị cắt; Trắng – Xanh y tế đặt font Lexend + phụ đề Chữ đuổi ô xanh; Đỏ tin tức đặt phụ đề Cổ điển hộp đỏ (vẽ lại bằng canvas); ảnh 28 | Đạt |
| Smoke gfxc thêm: nhận diện mặt trong app đóng gói (máy test không có GPU: lần chạy chính phải báo "no-webgl", lần chạy thứ hai với WebGL phần mềm SwiftShader phải nhận diện được); cảnh "Trắng – Xanh y tế" 15 giây (Thông báo, Thẻ số liệu, Vòng phần trăm, Checklist, phụ đề Chữ đuổi 3 câu, chuyển cảnh hòa tan) so 1:1 xem trước với file xuất | Đạt |

### So xem trước với file xuất: cảnh "Trắng – Xanh y tế" (Chữ đuổi)

So ở cỡ 1080×1920 trên vùng đồ họa và phụ đề (điểm ảnh mà file xuất có đồ họa khác file xuất không đồ họa quá 40). "Sai số TB" là chênh lệch trung bình (thang 0–255), "Điểm sai" là tỉ lệ điểm chênh quá 48. Thử dịch ±2 điểm ảnh: không hướng nào khớp hơn, tức không lệch. Ngưỡng đạt: sai số TB < 8, điểm sai < 3 %, không lệch.

| Khung | Nội dung | Điểm so | Sai số TB | Điểm sai | Lệch |
|---|---|---|---|---|---|
| 60 | Thông báo + Chữ đuổi giữa câu | 238.847 | 1,43 | 0,01 % | 0, 0 |
| 170 | Thẻ số liệu + Chữ đuổi sang dòng 2 | 321.991 | 0,61 | 0 % | 0, 0 |
| 320 | Vòng phần trăm (chữ có bóng) + ô màu đang trượt giữa hai từ | 153.037 | 1,47 | 0 % | 0, 0 |
| 420 | Checklist | 449.859 | 0,46 | 0 % | 0, 0 |

Tốc độ xuất cảnh này (15 giây, 450 khung, 4 nhân không GPU): 24,2 khung/giây khi có đồ họa, 52,8 khi không có; 31,7 ms chụp mỗi khung đồ họa. Cảnh có phụ đề Chữ đuổi đổi hình gần như mỗi khung nên ít khung dùng lại được (20 so với 109 của Đen – Vàng). Hai cảnh cũ giữ tốc độ như giai đoạn C (21,6 và 22,3 khung/giây).

`docs/third-party.md` không đổi: không thêm thư viện, font hay mô hình mới (MediaPipe, BlazeFace và 7 font của các bộ mới đã có sẵn trong danh sách).

### Người dùng cần thử trên Windows

1. Cài bản Setup 2.4.0 mới nhất từ artifact `windows-builds` của lượt workflow mới nhất trên nhánh. Mở app trên laptop (125 % hoặc 150 %): cửa sổ phải nằm gọn trên thanh tác vụ.
2. Nạp video bác sĩ nói, đưa kim phát tới lúc thấy mặt, bấm một mẫu đặt giữa khung (Thẻ số liệu, Ô chat, Vòng phần trăm). Đồ họa phải tự dời khỏi mặt và có thông báo; Ctrl+Z trả về chỗ cũ; nút **Tránh mặt** (tab Thuộc tính → Vị trí) dời lại.
3. Tạo phụ đề bằng ElevenLabs, chọn kiểu **Chữ đuổi**. Phát thử: chữ hiện theo lời, ô màu chạy theo từ đang nói. Xem thêm dòng dài: không còn dòng chỉ một chữ.
4. Thử 5 bộ mới (Trắng – Xanh y tế, Hồng pastel, Neon tím, Xanh lá tươi, Đỏ tin tức); Ctrl+Z một lần sau mỗi lần đổi.
5. Thêm **Vòng phần trăm**: lúc đếm, số và "%" phải sát nhau.
6. **Xuất 60 giây** video 59,94 khung/giây ở 1080p với mặc định (29,97), ghi lại thời gian xuất; thử thêm một lần "Theo video gốc" để so.
7. (Còn từ giai đoạn C) Nhập một font .ttf, dùng cho tiêu đề rồi xuất.

**Kết quả người dùng thử (2026-12-04):** cơ bản đạt, không có lỗi cần sửa ngay. Chưa có số liệu chi tiết từng bước (thời gian xuất 60 giây, tránh mặt với video thật).

## 2.4 — giai đoạn C (2026-12-04, `package.json` 2.4.0)

Môi trường như giai đoạn B: container Linux 4 vCPU Xeon 2,1 GHz, không GPU, Node 22, Chromium headless (Playwright 1.63), Electron 45.5.0 trong xvfb, ffmpeg/ffprobe 6.1.1. Không có Windows. Video thử là video tổng hợp bằng ffmpeg (ô màu cam trên nền tối, có tiếng), không dùng video mẫu của người dùng. Ảnh khung hình video mẫu người dùng gửi chỉ dùng để học phong cách, không đưa vào repo.

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | **231/231 đạt** (24 file; 23 bài mới trong `graphicsC.test.ts`) |
| E2E (Playwright, Chromium) | **43/43 đạt** (4,9 phút, trên mã cuối cùng; 4 bài mới trong `g12-v24c.spec.ts`). Lượt đầu 42/43: bài G1 "lưu dự án" còn kỳ vọng schema 6. Đã sửa bài test thành 7 rồi chạy lại toàn bộ |
| Smoke Electron giai đoạn C `tests/electron-smoke-gfxc.cjs` (Linux, xvfb) | **26/26 đạt** (3 lượt, lượt 3 trên mã cuối cùng, sau E2E) |
| Smoke Electron giai đoạn B `tests/electron-smoke-gfx.cjs` (chạy lại trên mã mới) | **12/12 đạt** |
| Smoke Electron gốc và 2.4 A (`electron-smoke.cjs`, `electron-smoke-24.cjs`) | Đạt (smoke gốc thoát mã 0; smoke 2.4 19/19) |
| Workflow Windows `windows.yml` | Lượt 47332770259 (commit `dfd22fd`): **14/15**. Bài thử cài báo lỗi "Chạy app đã cài": không tìm thấy nút tên "Cài đặt". Cửa sổ app trên máy CI hẹp hơn 1320 px, chữ "Cài đặt" bị ẩn, nên tên của nút thành dòng chú thích. Sửa: gắn `aria-label` cố định cho các nút có chữ ẩn / rút gọn; E2E `g12` kiểm tra tên nút ở cả 4 cỡ màn hình. Lượt chạy lại 47335294826 (commit `98bd0d4`): **đạt**. Gồm typecheck, unit (229 đạt, 2 bài cần FFmpeg trong PATH được bỏ qua như các lượt trước), build bộ cài 2.4.0 + bản lite, và thử cài → chạy → cập nhật → gỡ **14/14**. Bài thử cài vẫn là bài của giai đoạn A: **chưa xuất video có đồ họa / bố cục trên Windows** |
| Ảnh thu nhỏ `node scripts/gen-thumbs.mjs --check` | Đạt: 55/55 mục có ảnh, không thừa ảnh |
| Trình kiểm tra mẫu | 34/34 mẫu hợp lệ, 21 kiểu có sẵn giải được tham số; `tpl-problems` không hiện |

### Dựng lại khoảng 15 giây theo mỗi bộ phong cách

Hai dự án dựng trong smoke, chỉ dùng mẫu và kiểu có sẵn của thư viện, đổi chữ theo nội dung. Mỗi dự án lấy 15 giây đầu của video thử, có một điểm cắt ở 7,5 s, khung 9:16, xuất 1080×1920. Mỗi dự án có 2 dòng phụ đề có từ nhấn và bật "Gắn phụ đề vào hình".

**Đen – Vàng** (phụ đề Đánh dấu vàng, chuyển cảnh mờ → nét 0,35 s do bộ đặt ở điểm cắt):

- 0,2 s **Tiêu đề lớn** (kiểu "Có dòng phụ"): "MẸO DỰNG VIDEO / Cắt video **nhanh gấp 3**". Video nền mờ 14 và tối 40 %.
- 3,4 s **Thẻ tính năng**: lưới 2×2 thẻ tối, thẻ đang nói được viền vàng. Video nền tự mờ.
- 7,6 s **Phóng to theo từ nhấn**: zoom vào lúc nói "nút" và "tiếng".
- 7,8 s **Chip** (kiểu "Một chip"): "Nhanh gấp 3" có biểu tượng tia sét.
- 11,3 s **Giá đếm nhảy**: "CHỈ CÒN 499.000đ (gạch) → 199.000đ", nhãn −60 %.

**Kem – Cam Serif** (phụ đề Serif nhấn, chuyển cảnh mờ → nét 0,4 s):

- 0 s **Nền toàn màn hình** (gradient kem), trên đó là **Tiêu đề nhiều kiểu chữ** "MẸO GIÚP BẠN / *edit video* / *đỉnh như nào?*" có nét gạch chân vẽ tay.
- 4,0 s **Chia đôi**: người nói thu vào thẻ ở nửa dưới. 4,2 s **Biểu đồ cột + số tăng** ở nửa trên: "Engagement", +41 %.
- 8,4 s **Thẻ trích dẫn** trên video làm mờ.
- 12,2 s **Nền toàn màn hình** kiểu lưới, trên đó là **Phần trăm trong vòng tròn** (87 %).

Ảnh dải khung của file đã xuất (thu nhỏ). Ô màu cam là video thử:

| Bộ | Ảnh |
|---|---|
| Đen – Vàng: khung 45, 168, 252, 306, 408 | ![Dựng lại theo bộ Đen – Vàng](screenshots/23-dung-lai-den-vang.png) |
| Kem – Cam Serif: khung 60, 168, 300, 420 | ![Dựng lại theo bộ Kem – Cam Serif](screenshots/24-dung-lai-kem-cam.png) |

Xem ảnh, thấy và sửa các lỗi sau trong lúc làm:

- **Chữ kem trên nền kem**: tiêu đề nằm trên nền toàn màn hình màu sáng thì gần như không đọc được. Sửa: chữ của đồ họa hiện cùng lúc với nền sáng tự lấy màu chữ tối của bộ, màu nhấn phụ được làm đậm lên. Người dùng tự chọn màu thì app giữ màu đó.
- **Hộp vàng của phụ đề phủ cả cụm từ nhấn ngay từ từ đầu**, để lại khoảng trống chưa có chữ. Sửa: hộp mọc dần theo từng từ được nói.
- **Màu hộp đánh dấu của mẫu Chữ** luôn vàng, không theo bộ. Sửa: màu hộp theo màu nhấn của bộ.

### So xem trước với file xuất ở cỡ 1:1

Cách so giống giai đoạn B:

- Khung xem trước đặt đúng 1080×1920.
- Vùng so là chỗ khác nhau giữa bản xuất có đồ họa và bản đối chứng (ẩn làn Đồ họa, tắt phụ đề). Bố cục cũng tắt ở bản đối chứng, nên vùng bị làm mờ, chia đôi hay phóng to cũng được so.
- Ngưỡng đạt: sai khác trung bình < 8 trên 255, điểm lệch quá 40 < 3 %, lệch vị trí (0, 0).
- Số liệu của lượt 2. Lượt 1 và lượt 3 (mã cuối cùng) cho cùng kết quả: sai khác lệch nhau ≤ 0,03.

| Bộ | Khung | Nội dung | Số điểm so | Sai khác TB | Điểm lệch > 40 | Lệch vị trí |
|---|---|---|---|---|---|---|
| Đen – Vàng | 45 | tiêu đề lớn trên video làm mờ + tối | 72.303 | 2,79 | 0 % | (0, 0) |
| Đen – Vàng | 168 | thẻ tính năng, nền mờ | 43.666 | 3,47 | 0 % | (0, 0) |
| Đen – Vàng | 252 | phóng to theo từ nhấn + chip + phụ đề Đánh dấu vàng | 189.846 | 2,42 | 0 % | (0, 0) |
| Đen – Vàng | 306 | chip + phụ đề dòng 2 | 149.067 | 2,26 | 0 % | (0, 0) |
| Đen – Vàng | 408 | giá đếm nhảy | 58.051 | 3,10 | 0 % | (0, 0) |
| Kem – Cam Serif | 60 | nền kem toàn màn hình + tiêu đề nhiều kiểu chữ | 2.058.615 | 1,02 | 0 % | (0, 0) |
| Kem – Cam Serif | 168 | chia đôi + biểu đồ cột + phụ đề serif | 1.221.771 | 1,02 | 0 % | (0, 0) |
| Kem – Cam Serif | 300 | thẻ trích dẫn trên video làm mờ | 432.964 | 0,68 | 0 % | (0, 0) |
| Kem – Cam Serif | 420 | nền lưới + vòng phần trăm | 2.061.130 | 1,30 | 0 % | (0, 0) |

Kết quả gồm **8 mẫu**: Tiêu đề lớn, Thẻ tính năng, Chip, Giá đếm nhảy, Tiêu đề nhiều kiểu chữ, Biểu đồ cột, Thẻ trích dẫn, Phần trăm trong vòng tròn. Và **4 bố cục**: làm mờ + tối, phóng to theo từ nhấn, nền toàn màn hình, chia đôi. Yêu cầu là ít nhất 6 mẫu và 3 bố cục.

![Chia đôi: xem trước (trái) và file xuất (phải), khung 168](screenshots/25-so-sanh-chia-doi.png)

### Tốc độ xuất

Cùng máy, 1080×1920, 30 khung/giây. Số khung/giây tính trên toàn bộ lượt xuất (giải mã, vẽ, mã hóa). Bảng ghi hai lượt dạng "lượt 1 / lượt 2". Mã của hai lượt chỉ khác mã cuối cùng ở trang hướng dẫn và `aria-label` của thanh trên. Lượt 3 chạy trên mã cuối cùng, kết quả nằm trong cùng khoảng:

- Đen – Vàng: 23,7 khung/giây; Kem – Cam Serif: 22,6; không đồ họa: 49,4–49,7.
- Tắt dùng lại khung: 21,2, tức dùng lại khung lợi 10,8 %.
- Dự án của giai đoạn B: 37,9 khung/giây, so với 49,2 khi không có đồ họa.

| Dự án | Có đồ họa | Không đồ họa (đối chứng) | Ghi chú |
|---|---|---|---|
| Dự án 8 s của giai đoạn B, **mã giai đoạn C** | **37,0 / 37,6 khung/giây** | 54,8 / 52,5 | 219/240 khung có đồ họa; thêm ≈ 9,6 / 8,3 ms mỗi khung có đồ họa |
| Dự án 8 s của giai đoạn B, mã giai đoạn B (ghi ở dưới) | 25,6–31,7 | 48,7–50,7 | thêm ≈ 12,1–21,3 ms mỗi khung |
| Đen – Vàng 15 s | **22,1 / 23,9** | 49,5 / 52,8 | 430/450 khung có đồ họa, 274 khung có bố cục; 109 khung dùng lại; chụp 25,4 / 23,8 ms/khung |
| Kem – Cam Serif 15 s | **21,2 / 23,4** | 44,8 / 50,1 | 433/450 khung có đồ họa, 428 khung có bố cục; 136 khung dùng lại; chụp 25,6 / 23,5 ms/khung |
| Đen – Vàng 15 s, **tắt dùng lại khung** (`PCGX_GFX_NO_REUSE`) | 20,7 / 22,0 | — | chụp 31,7 / 30,0 ms/khung |
| Đen – Vàng 15 s, trước khi tối ưu làm mờ | 14,9 | — | lượt đo giữa phiên |
| Kem – Cam Serif 15 s, trước khi tối ưu làm mờ | 16,8 | — | lượt đo giữa phiên |

Nhận xét:

- **Làm mờ trên bản thu nhỏ** là thay đổi có tác dụng lớn nhất. Trước đó, làm mờ khung 1080×1920 mất khoảng 63 ms mỗi khung; sau khi tính trên bản thu nhỏ rồi phóng lại, tốc độ tăng từ 14,9 lên 22,1–23,9 khung/giây.
- **Dùng lại khung trước** lợi 6,4 %, 7,8 % và 10,8 % ở ba lượt trên. Một lượt đo giữa phiên lợi 16,7 %. Con số dao động vì máy ảo dùng chung CPU, và các đoạn có hoạt ảnh liên tục (số đếm, hạt, lưới chạy) vẫn phải chụp mọi khung.
- Dự án của giai đoạn B nhanh hơn 17–48 % trên mã mới, nhờ dùng lại khung khi chữ đã đứng yên.
- Ước tính video 60 giây (1800 khung) có đồ họa và bố cục suốt cả video mất khoảng 75–85 giây để xuất trên máy này, thay vì 34–40 giây khi không có đồ họa. Máy Windows có GPU chưa đo.

### Thư viện, bộ phong cách, giao diện ở màn hình Windows 125–150 %

| Ảnh | Nội dung |
|---|---|
| ![Bộ Đen – Vàng](screenshots/21-bo-phong-cach-den-vang.png) | Bộ Đen – Vàng đang bật. Tiêu đề trong khung xem trước đổi sang màu của bộ; thông báo ghi số mục đã đổi và "Ctrl+Z để hoàn tác"; mục "Font của tôi" ở tab Đồ họa |
| ![Bộ Kem – Cam Serif](screenshots/22-bo-phong-cach-kem-cam.png) | Bộ Kem – Cam Serif đang bật |
| ![55 ảnh thu nhỏ](screenshots/26-thu-vien-mau.png) | 55 ảnh thu nhỏ do runtime vẽ, ghép thành một bảng |

Kiểm tra tự động trong E2E `g12` ở 4 cỡ khung trình duyệt: 1536×864 (1920×1080 ở 125 %), 1280×720 (150 %), 1366×768 (100 %) và 1093×614 (1366×768 ở 125 %). Ở mỗi cỡ, app chọn lần lượt 5 mẫu khác nhau. Sau đó đo mọi chữ trong thanh trên cùng, cột Thuộc tính và thư viện: nút, nhãn, tiêu đề nhóm, và chữ đang hiện trong ô chọn (đo bằng canvas). Không chữ nào được rộng hơn ô chứa nó.

Các lỗi bài kiểm tra này tìm ra và đã sửa:

- **Thanh trên cùng tràn** ở 1280 px và 1093 px, làm nút Xuất video bị đẩy ra ngoài. Sửa: ẩn chữ của "Dự án mới" và "Cài đặt", rút gọn hai nút AI.
- **Ô chọn font trên thanh định dạng** cắt tên font ("Playfair Displ…"). Sửa: ô tự giãn, không còn giới hạn 110 px.
- **Ô đánh dấu nằm lệch** dưới nhãn của nó trong cột Thuộc tính. Sửa: ô và nhãn nằm cùng dòng.
- **Nút mất tên khi chữ bị ẩn** (workflow Windows phát hiện, xem bảng đầu mục): thêm `aria-label`, và E2E kiểm tra nút "Cài đặt", "Dự án mới", "AI học phong cách", "Xuất video" tìm được theo tên ở mọi cỡ.

Ảnh 26 (bảng 55 ảnh thu nhỏ) đã xem bằng mắt: dấu tiếng Việt đủ ở mọi mục, không có ô vuông, không chữ bị cắt.

### Bài mới

| Test | Kết quả |
|---|---|
| Unit `graphicsC.test.ts` (23 bài):<ul><li>theme chuẩn hóa và biến CSS; 2 bộ phong cách có font trong thư viện;</li><li>nhóm tham số dùng chung được mở ra;</li><li>34 mẫu hợp lệ, 21 kiểu giải được tham số;</li><li>trình kiểm tra chặn tham số theme không phải màu / font;</li><li>`paramVars` chỉ đặt `--th-*` khi người dùng tự chọn;</li><li>chữ trên nền sáng (`onBackgroundVars`, `applyBackgroundContrast`);</li><li>theme đi vào cảnh;</li><li>thư viện: bỏ dấu, tìm, nhóm, đủ ảnh thu nhỏ;</li><li>áp bộ phong cách: báo cáo số mục, áp lại không đổi gì, giữ chuyển cảnh "Làm mượt điểm cắt", bỏ bộ;</li><li>trạng thái bố cục theo thời gian: mờ 12, tối 0,45, chia đôi, nền, phóng to;</li><li>làn ẩn không vẽ bố cục;</li><li>schema v7: theme sai → mặc định, bộ lạ bị bỏ, file v6 mở được</li></ul> | Đạt |
| E2E `g12` thư viện: 55 thẻ, ảnh 320×200; nhóm; tìm "biểu đồ" / "bieu do" / "BIEU DO" cho cùng kết quả; không có kết quả thì báo; bấm thêm tại kim phát; kéo thả xuống làn Đồ họa | Đạt |
| E2E `g12` bộ phong cách:<ul><li>bật Đen – Vàng rồi Kem – Cam Serif; biến `--th-accent`, `--th-card`, `--th-title-style` trong khung xem trước đổi theo;</li><li>Ctrl+Z một lần trả về đúng dự án lúc dùng Đen – Vàng (so JSON), lần nữa về ban đầu;</li><li>ảnh 21, 22</li></ul> | Đạt |
| E2E `g12` bố cục trên khung xem trước: làm mờ giảm độ sắc cạnh và độ sáng, hoàn tác trả lại; chia đôi có thẻ bo góc; nền toàn màn hình che video | Đạt |
| E2E `g12` 4 cỡ màn hình: không chữ nào bị cắt; các nút trên thanh trên tìm được theo tên (xem trên) | Đạt |
| E2E cũ cập nhật: `g11` kỳ vọng 55 thẻ, có mẫu Chữ và đủ 8 kiểu | Đạt |
| Smoke giai đoạn C:<ul><li>không mẫu lỗi;</li><li>khung 1080×1920;</li><li>2 dự án: bộ, số đồ họa, phụ đề, chuyển cảnh do bộ đặt;</li><li>xem trước có vẽ bố cục;</li><li>file H.264 + AAC 15 s;</li><li>số khung đồ họa và bố cục khi xuất; bản đối chứng không vẽ;</li><li>đo tốc độ; 9 khung so 1:1;</li><li>đủ 6 mẫu + 3 bố cục;</li><li>dùng lại khung: có khi bật, không có khi tắt;</li><li>không lỗi console</li></ul> | 26/26 đạt |

**Chưa kiểm thử được**:

- xuất có đồ họa và bố cục trên Windows thật, có GPU và không GPU, và tốc độ xuất trên đó;
- giao diện trên Windows thật ở 125 % và 150 % (mới thử bằng cỡ khung trình duyệt tương đương);
- dựng bằng video người nói thật: bố cục Chia đôi và Phóng to mới thử với video tổng hợp.

### Người dùng cần thử trên Windows

1. Cài bản Setup 2.4.0 từ artifact `windows-builds` của lượt workflow mới nhất trên nhánh. Mở app, nạp video người nói, chọn khung 9:16.
2. **Màn hình 125 % hoặc 150 %** (Settings → Display → Scale): xem thanh trên cùng (nút Xuất video phải hiện), tab Đồ họa và cột Thuộc tính. Ghi lại nếu có chữ bị cắt.
3. Tab **Đồ họa**: cuộn xem thư viện, gõ "bieu do", "chat", "gia" vào ô tìm. Bấm vài mẫu, kéo thả một mẫu xuống làn Đồ họa.
4. Bấm bộ **Đen – Vàng** rồi phát thử. Sau đó bấm **Kem – Cam Serif**, rồi bấm **Ctrl+Z** một lần: mọi thứ phải về như lúc dùng Đen – Vàng.
5. Thêm **Làm mờ + tối video nền**, **Chia đôi** (kèm một Biểu đồ cột) và **Phóng to theo từ nhấn**. Với Phóng to, cần nhấn vài từ trong phụ đề trước.
6. **Xuất 1080p** khoảng 30–60 giây. Ghi lại thời gian xuất và thời lượng video. Mở file xuất và so với xem trước.
7. **Font của tôi** (tab Đồ họa) hoặc ô chọn font → **Nhập font…** ở đầu danh sách. Nhập một file .ttf, dùng cho một tiêu đề rồi xuất.

## 2.4 — giai đoạn B (2026-12-04, `package.json` 2.4.0)

Môi trường như giai đoạn A: container Linux 4 vCPU Xeon 2,1 GHz, không GPU, Node 22, Chromium headless (Playwright 1.63), Electron 45.5.0 chạy trong xvfb, ffmpeg/ffprobe 6.1.1. Không có Windows; không có video mẫu của người dùng (dùng video thử tạo bằng ffmpeg).

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | **208/208 đạt** (23 file; 27 bài mới trong `graphics.test.ts`) |
| E2E (Playwright, Chromium) | **39/39 đạt** (5,0 phút, một lượt chạy toàn bộ trên mã cuối cùng; 4 bài mới trong `g11-v24b.spec.ts`) |
| Smoke Electron đồ họa `tests/electron-smoke-gfx.cjs` (Linux, xvfb) | **12/12 đạt**, chạy sau E2E trên mã cuối cùng (chi tiết dưới) |
| Workflow Windows `windows.yml` | **Đạt** ở lượt 47308012719 (commit `293d808`, 7,5 phút): typecheck, unit, build bộ cài 2.4.0 + bản lite, thử cài → chạy → cập nhật → gỡ. Bài thử cài là bài của giai đoạn A: **chưa xuất video có đồ họa trên Windows** |
| Kiểm tra font `scripts/fonts-catalog.mjs` | **25/27 font đạt** đủ 201 ký tự tiếng Việt ở mọi kiểu chữ đóng gói; Bebas Neue và Caveat bị loại (`docs/font-check.md`) |

### Dựng lại 2 cảnh mẫu, so xem trước với file xuất

Dự án thử: video 8 giây, khung 9:16, xuất 1080p (1080×1920), bật "Gắn phụ đề vào hình". Trên làn Đồ họa có hai mục dựng bằng kiểu có sẵn, không chỉnh tay. Thêm một dòng phụ đề kiểu "Đánh dấu vàng".

- **Cảnh 1 "quá đẳng cấp"** (kiểu Hộp vàng, 0,5–3,5 s). Chữ đen rất đậm (Be Vietnam Pro 900), chữ thường, nằm giữa khung. Hộp vàng bo góc nằm sau chữ, quét từ trái sang phải trong 0,35 giây. Cả khối bật vào (pop) trong 0,3 giây và mờ dần khi ra. Dấu của "đẳng", "cấp" đủ, nằm gọn trong hộp.
- **Cảnh 2 "tạo giao diện editor / không tốn token"** (kiểu Serif nhấn, 3,6–6,6 s). Dòng trên là chữ không chân trắng (Be Vietnam Pro 600), cỡ vừa. Dòng dưới là Playfair Display nghiêng đậm, to gấp 1,75 lần. Từng từ hiện từ mờ sang nét trong 0,5 giây, từ sau cách từ trước 0,14 giây. Có bóng nhẹ; khi ra, chữ chuyển từ nét sang mờ.
- **Phụ đề "Phụ đề có từ nhấn mạnh"** (6,2–7,9 s). Kiểu Đánh dấu vàng, nhấn hai từ "từ nhấn". Chữ trắng viền đen, hai từ nhấn nằm chung một hộp vàng, chữ đen, không viền. Dòng tự xuống hàng ở "mạnh".

Ảnh dưới đây ghép **khung xem trước (trái)** với **khung của file MP4 đã xuất (phải)**, cùng thời điểm, thu nhỏ 50 %. Ô màu cam là nội dung của video thử.

| Khung | Ảnh |
|---|---|
| 75 (2,5 s): hộp vàng đủ | ![Hộp vàng: xem trước và file xuất](screenshots/18-canh-mau-hop-vang.png) |
| 165 (5,5 s): serif đủ hai tầng | ![Serif nhấn: xem trước và file xuất](screenshots/19-canh-mau-serif.png) |
| 222 (7,4 s): phụ đề Đánh dấu vàng | ![Phụ đề Đánh dấu vàng: xem trước và file xuất](screenshots/20-phu-de-danh-dau-vang-xuat.png) |

**Cách so**:

- Khung xem trước được đặt đúng 1080×1920, tức cỡ 1:1 với file xuất.
- Chỉ so trong vùng có đồ họa. Vùng này lấy từ chỗ khác nhau giữa bản xuất có đồ họa và một bản xuất đối chứng: ẩn làn Đồ họa, tắt phụ đề.
- Mỗi khung báo ba số: sai khác trung bình trên 255, tỷ lệ điểm lệch quá 40, độ lệch vị trí tốt nhất trong ±2 px.
- Ngưỡng đạt: sai khác < 8, điểm lệch < 3 %, lệch vị trí (0, 0).
- Số liệu dưới đây của lượt chạy cuối; lượt trước cho cùng kết quả (sai khác lệch nhau ≤ 0,01).

| Khung | Lúc | Số điểm so | Sai khác TB | Điểm lệch > 40 | Lệch vị trí |
|---|---|---|---|---|---|
| 36 | hộp vàng đang bật + quét | 115.821 | 2,42 | 0 % | (0, 0) |
| 75 | hộp vàng đủ | 115.084 | 2,64 | 0 % | (0, 0) |
| 120 | serif: dòng 1 đã hiện, dòng 2 đang mờ → nét | 10.235 | 2,05 | 0 % | (0, 0) |
| 165 | serif đủ hai tầng | 36.568 | 1,68 | 0 % | (0, 0) |
| 222 | phụ đề Đánh dấu vàng | 91.099 | 1,47 | 0 % | (0, 0) |

Phần sai khác còn lại nằm ở mép chữ, do nén H.264 (yuv420p). Lần thử trước, khung xem trước bị thu còn 843×1498. Khi đó chữ serif nghiêng mảnh cho sai khác 15–17, dù lượng "mực" của chữ giống nhau trong khoảng 2 %. Nguyên nhân: ở khung nhỏ, chữ được vẽ ở cỡ nhỏ hơn nên mép chữ khác. Vì vậy smoke so ở cỡ 1:1, và giới hạn này được ghi ở KNOWN_ISSUES mục 13.

### Tốc độ xuất có đồ họa

Cùng dự án 8 giây, 1080×1920, 30 khung/giây: 240 khung, trong đó 219 khung có đồ họa hoặc phụ đề kiểu mới. Lượt cuối chạy trên mã cuối cùng; lượt trước chạy trên cùng máy, mã chỉ khác ở phần giao diện.

| Chỉ số | Lượt cuối | Lượt trước |
|---|---|---|
| Xuất có đồ họa | **31,7 khung/giây** (7,6 s) | 25,6 khung/giây (9,4 s) |
| Xuất không đồ họa (đối chứng) | 48,9 khung/giây (4,9 s) | 50,7 khung/giây (4,7 s) |
| Thời gian thêm mỗi khung có đồ họa | ≈ 12,1 ms | ≈ 21,3 ms |
| Chụp ở main process (tua + vẽ + cắt vùng) | ≈ 28,0 ms/khung | ≈ 35,8 ms/khung |
| Worker phải chờ ảnh (tổng) | 2,1 s | 3,3 s |
| Lần chụp lại / khung trống | 0 / 3 | 0 / 3 |

Worker hỏi trước khung kế tiếp, nên phần lớn thời gian chụp chạy song song với mã hóa. Cửa sổ chụp dùng tỷ lệ 1: cửa sổ ẩn 1080×1921 không bị giới hạn trong xvfb 2000×2600.

Các lượt khác trong phiên này cho 25,6–31,7 khung/giây khi có đồ họa và 48,7–50,7 khung/giây khi không có. Như vậy đoạn có đồ họa mất khoảng 1,5–2 lần thời gian. Ước tính video 60 giây có đồ họa suốt mất khoảng 55–70 giây để xuất, thay vì 35 giây trên máy này. Máy Windows có GPU chưa đo.

### Bài mới

| Test | Kết quả |
|---|---|
| Unit `graphics.test.ts` (27): đọc chữ giàu định dạng: thẻ lồng nhau, thẻ sai giữ nguyên chữ, giá trị font / cỡ / độ đậm / màu, tách từ giữ xuống dòng, tách ký tự giữ nguyên chữ tiếng Việt có dấu (cả dạng NFD), số cho hoạt ảnh đếm; hoạt ảnh: hoạt ảnh ra chỉ `fill: forwards`, nửa sau của mục bị tách chạy tiếp theo `_offset`, mọi hoạt ảnh ra kết thúc ở trạng thái ẩn, thời điểm bắt đầu so le; trình kiểm tra mẫu: mẫu đi kèm hợp lệ, chặn `<script>`, URL ngoài, khóa lạ, mặc định sai kiểu, hoạt ảnh ra `both`; ép kiểu tham số; làn Đồ họa: chồng thời gian → hàng mới, kéo / cắt mép theo hàng, tách đôi, nhóm và chọn nhiều làn, nhãn bỏ thẻ; schema v6 đọc / ghi, file v5 mở với làn Đồ họa rỗng và kiểu Cổ điển, giá trị sai bị bỏ; dựng cảnh: thứ tự vẽ, font trong thẻ `[f=]`, làn ẩn, phụ đề Cổ điển không vào runtime, từ / từ nhấn / thời điểm từ bản chép lời, chia đều khi không khớp, bật / tắt từ nhấn | Đạt |
| E2E `g11` làn Đồ họa: thư viện có 9 thẻ (mẫu Chữ + 8 kiểu); thêm Hộp vàng; iframe có `sandbox="allow-scripts"`; `.rt-hl` trong iframe đúng chữ; nút hộp đánh dấu bọc đoạn bôi đen; tích Nghiêng rồi hoàn tác từng bước; đổi sang Serif nhấn giữ vị trí; **chữ tự gõ được giữ khi đổi sang Tiêu đề pop**, hai lần hoàn tác trả lại; menu font ≥ 25 mục có câu mẫu → chọn Lobster; mục thứ hai chồng thời gian → hàng 1; tách đôi → nửa sau `_offset` 1,5 s, không chạy lại hoạt ảnh vào; xóa / hoàn tác; ẩn làn; bản web: hộp Xuất video cảnh báo số mục thiếu, xuất xong có thông báo, file vẫn được tạo | Đạt |
| E2E `g11` phụ đề: nạp .srt; kiểu Đánh dấu vàng; bấm từ 1, 2 → một hộp `.rt-hl` chứa "đẳng cấp"; Serif nhấn hiện ô "Font dòng nhấn"; Karaoke ẩn ô chọn từ; Cổ điển → runtime không có mục nào | Đạt |
| E2E `g11` ảnh chụp tài liệu (deviceScaleFactor 2): `15-do-hoa.png`, `17-phu-de-kieu-moi.png`, `16-font-tieng-viet.png` (25 font, `document.fonts.check` đạt cả 25) | Đạt |
| E2E cũ cập nhật: G1 kỳ vọng schema 6; `g10` thứ tự làn có `graphic`; `g8` dòng tác giả lấy theo `package.json` | Đạt |
| Smoke đồ họa: dự án thử, khung xem trước đúng 1080×1920, file xuất H.264 + AAC 1080×1920 8 s, số khung chụp khớp đoạn có đồ họa (219, 0 lần chụp lại), bản đối chứng không gọi lớp đồ họa, đo tốc độ, 5 khung so điểm ảnh, không có lỗi console | 12/12 đạt (2 lượt) |

**Xem ảnh chụp, sửa lỗi hiển thị**:

- menu chọn font bị cột Thuộc tính cắt: chuyển thành danh sách nằm trong cột, tự cuộn tới;
- ô chọn font trên thanh định dạng bị cắt chữ: chỉnh chiều cao;
- phụ đề Đánh dấu vàng: chữ trong hộp vàng còn viền đen nên nhòe: bỏ viền và bóng trong hộp;
- nhãn hoàn tác "Đổi "Chữ (Enter = xuống dòng)"": bỏ phần trong ngoặc;
- mục đồ họa mới thêm nằm dưới đáy timeline: tự cuộn tới.

Ảnh 25 font (`docs/screenshots/16-font-tieng-viet.png`): mọi font hiện đủ dấu, không có ô vuông hay dấu rời.

**Chưa kiểm thử được**:

- chụp lớp đồ họa trên Windows thật, có GPU và không GPU;
- nhánh tự mở lại cửa sổ chụp ở tỷ lệ 2 khi Windows giới hạn cỡ cửa sổ ẩn;
- font .ttf / .otf thật của người dùng (test dùng font của gói Fontsource);
- dựng cảnh bằng video người nói thật (không có video mẫu);
- karaoke với bản chép lời thật của ElevenLabs.

### Người dùng cần thử trên Windows

1. Cài bản Setup 2.4.0 từ artifact `windows-builds` của lượt workflow 47308012719 (hoặc lượt mới hơn trên nhánh), rồi mở app. Dòng tác giả ghi "V2.4.0 by …".
2. Nạp video người nói, chọn khung 9:16. Ở cột trái, mở tab **Đồ họa** và bấm **Hộp vàng**, sau đó bấm **Serif nhấn** ở một thời điểm khác. Phát thử: chữ đủ dấu, hộp vàng quét, dòng serif hiện từ mờ sang nét.
3. Bấm đúp mục đồ họa để sửa chữ. Bôi đen một từ rồi bấm nút hộp đánh dấu; đổi font trong ô chọn font (xem câu mẫu); thử đổi kiểu có sẵn: chữ đã gõ phải được giữ.
4. **Xuất 1080p** trên màn hình 1080p (khung dọc 1080×1920 cao hơn màn hình). Mở file xuất và so với xem trước: vị trí, cỡ chữ, màu, hoạt ảnh. Ghi lại thời gian xuất và thời lượng video. Nếu lỗi, chụp thông báo lỗi.
5. Phụ đề: tạo phụ đề (hoặc nhập .srt), vào tab Phụ đề → **Đánh dấu vàng**, chọn một dòng và bấm 1–2 từ. Thử **Karaoke**. Xuất rồi xem phụ đề trong file.
6. Nhập một font .ttf của máy (ví dụ trong `C:\Windows\Fonts`, chỉ để thử), dùng cho một mục đồ họa rồi xuất. Lưu dự án, đóng, mở lại: chữ vẫn dùng font đó.
7. Bản web (GitHub Pages) với cùng dự án: hộp Xuất video có dòng cảnh báo vàng "Bản web không xuất được lớp đồ họa…".

**Kết quả Mr. Thach thử trên Windows** (2026-12-04, bản Setup 2.4.0 của lượt 47308012719, video người nói thật). Số mục theo danh sách 6 bước gửi trong chat; bước 1–4 ở đó tương ứng mục 1–5 ở trên:

- Mục 1–5 ở trên: **đạt** (cài đặt, Hộp vàng và Serif nhấn trên video 9:16, sửa và định dạng chữ, xuất 1080p, phụ đề kiểu mới). Người dùng chưa gửi số đo thời gian xuất.
- Mục 6 (nhập font): **không tìm thấy nút nhập font**. Nút nằm ở cuối danh sách 25 font trong ô chọn font, phải cuộn xuống mới thấy. Đây là lỗi dễ dùng; sẽ sửa ở giai đoạn C (`docs/prompts/2.4-giai-doan-C.md`, việc 0). Phần nhập font trên Windows vì vậy chưa được thử.
- Mục 7 (cảnh báo bản web): chưa thử, người dùng cho bỏ qua.

---

## 2.4 — giai đoạn A (2026-12-04, `package.json` vẫn 2.3.8)

Môi trường: container Linux 4 vCPU Xeon 2,1 GHz, không GPU, Node 22, Chromium headless (Playwright 1.63), Electron 45.5.0, ffmpeg/ffprobe 6.1.1 của Ubuntu. Bộ cài Windows build và chạy thử trên GitHub Actions `windows-latest`.

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | **181/181 đạt** (22 file) |
| E2E (Playwright, Chromium) | **35/35 đạt** (3,7 phút, một lượt chạy toàn bộ) |
| Smoke Electron cũ `tests/electron-smoke.cjs` (Linux) | Đạt toàn bộ như 2.3.8. Tải YouTube giờ đi đường "hình + tiếng tốt nhất, ghép bằng FFmpeg" (ffmpeg có sẵn trong PATH); nhánh tách hình / tiếng và lỗi "không phải robot" vẫn đúng |
| Smoke Electron 2.4 `tests/electron-smoke-24.cjs` (Linux) | **19/19 đạt** (chi tiết dưới) |
| Workflow Windows `windows.yml` (build bộ cài + lite, cài → chạy → cập nhật → gỡ) | **Đạt** ở lượt chạy 47278251787 (commit `cc1566a`, 6,5 phút): typecheck, unit 179 đạt + 2 bỏ qua (2 bài cần ffmpeg trong PATH), build hai bản, **thử cài 14/14 mục đạt** (chi tiết dưới). Lượt 47279430377 (commit `9f53906`, sửa thông báo cập nhật) cũng đạt 14/14 |
| Spike chụp HTML | Đạt cả 3 tiêu chí (xem `docs/ke-hoach-2.4-do-hoa.md` mục 7.1) |

Thử cài trên `windows-latest` (`tests/install-smoke.cjs`, lượt 47278251787):

| Mục | Kết quả |
|---|---|
| `VideoEditorPCGX-Setup-2.3.8.exe /S` cài im lặng, không hỏi quyền admin | Đạt, 17 giây; registry HKCU, Publisher "thsky" |
| Thư mục cài `%LOCALAPPDATA%\Programs\video-editor-pcgx` | Đạt |
| Có app, `app.asar`, `app-update.yml`, ffmpeg.exe, ffprobe.exe, yt-dlp.exe, `tools.json`, giấy phép (9 file) | Đạt |
| Lối tắt Desktop và Start Menu | Đạt |
| App đã cài nhận FFmpeg đi kèm: bản "full", ffmpeg và ffprobe 8.1.1-essentials, yt-dlp 2026.11.23 (đã chép sang thư mục dữ liệu để tự cập nhật) | Đạt |
| `canInstall: true` (bản cài đặt tự cập nhật được) | Đạt |
| Proxy H.264 từ HEVC 720p bằng ffmpeg.exe đi kèm, lưu trong `%APPDATA%\Video Editor PCGX - thsky\proxies` | Đạt |
| Chuẩn hóa + lọc ồn: tiếng −52,6 LUFS → −14,0 LUFS (đo lại bằng ebur128: −14) | Đạt |
| Nạp video HEVC qua giao diện: Chromium trên Windows không giải mã được → hộp "Tạo bản proxy H.264" → nạp xong, dự án ghi codec gốc `hevc` | Đạt |
| Tự cập nhật 2.3.8 → 99.0.0 từ máy chủ cập nhật cục bộ (`latest.yml` + bộ cài thử): tải, cài im lặng, registry ghi 99.0.0 | Đạt, 10,6 giây |
| Gỡ im lặng: hết mục registry, hết file chương trình | Đạt, 3,4 giây |
| Gỡ xong còn thư mục dữ liệu `%APPDATA%\Video Editor PCGX - thsky` | Đạt |
| Dung lượng: bộ cài 200 MB, bản lite 113 MB | Đạt (lite < 70 % bộ cài) |

Hai lượt trước hỏng do lỗi trong script test, không phải lỗi bộ cài: PowerShell trả mã 1 khi chưa có mục registry nào, và electron-builder không ghi `InstallLocation` cho bản cài per-user. Cả hai đã sửa (commit `3d0224e`, `85bfb8a`). Ảnh chụp trên Windows (`install-app.png`, `install-proxy-dialog.png`, `install-settings-tools.png`) nằm trong artifact `install-test` của lượt chạy; môi trường làm việc không tải về được (mạng chặn kho artifact của GitHub) nên **chưa xem ảnh chụp trên Windows**.

Bài mới:

| Test | Kết quả |
|---|---|
| Unit `overlay.test.ts` (16): thời lượng mặc định, âm lượng, thời gian nguồn theo tốc độ; đường easing đơn điệu; nội suy và giữ ngoài keyframe; auto keyframe (có keyframe thì sửa / thêm tại kim phát, không có thì sửa tư thế tĩnh); xóa keyframe cuối giữ tư thế; hiệu ứng vào trượt từ dưới, ra trượt đi; tách mục giữ chuyển động hai phía; cắt mép video trong phạm vi file, ảnh đổi độ dài; xếp hàng khi chồng thời gian, cắt mép dừng ở mục bên cạnh; khung mac / điện thoại / không khung; phép chiếu nghiêng và affine tam giác; hộp chạm bao trọn hình đã nghiêng; đọc / ghi schema v5, file v4 có làn Video phủ rỗng, giá trị sai bị kẹp hoặc bỏ | Đạt |
| Unit `toolsCore.test.ts` (16): thứ tự tìm công cụ (bản đi kèm → thư mục dữ liệu → PATH; yt-dlp ngược lại; biến môi trường đứng đầu; bản lite); đọc phiên bản FFmpeg / yt-dlp; so phiên bản app (có bản beta) và đọc `latest.yml`; tiến độ `-progress`; tên proxy ổn định; lệnh proxy, loudnorm 2 lượt, ebur128, ghép YouTube; giải thích lỗi FFmpeg tiếng Việt. **Chạy FFmpeg thật**: tiếng nhỏ có tiếng xì được loudnorm + lọc ồn đưa về **−14 ± 1 LUFS** (trước < −24), hình chép nguyên H.264; proxy của `sample_hevc.mp4` là H.264 cùng 1280×720, yuv420p, có tiến độ | Đạt |
| E2E `g10` quay màn hình trong khung macOS trượt vào (keyframe 0 → 0,5 s), xuất 720p: 150 khung có video phủ, 0 khung thiếu; ffprobe 6,0 s có tiếng. **So khung xem trước với file xuất** (cỡ canvas xem trước 224×398): sai khác trung bình **2,26** (khung 36, giữa lúc trượt) và **1,74** (khung 90, đã dừng) trên thang 0–255. Để đối chứng, cùng phép so giữa hai thời điểm khác nhau cho **34,65**, nên mức khớp trên là có ý nghĩa | Đạt |
| E2E `g10` làn nhiều hàng (2 mục cùng lúc → hàng 0 và 1), khung điện thoại + "Quay sang trái" (nghiêng 18°), kéo trên khung xem trước khi chưa có keyframe → đổi tư thế tĩnh; bật keyframe, sang giây khác kéo tiếp → keyframe thứ hai; bộ vẽ báo có hình nghiêng; Ctrl+Z lùi từng bước; ảnh vào làn Video phủ; thứ tự làn `video, audio, music, overlay, image, subtitle` | Đạt |
| E2E `g10` bản web: hai ô "Chuẩn hóa âm lượng" và "Lọc ồn" bị tắt, có dòng "chỉ có trong ứng dụng desktop" | Đạt |
| E2E cũ cập nhật: G1 kỳ vọng schema version 5 | Đạt |
| Smoke 2.4 — công cụ: ffmpeg / ffprobe tìm qua biến môi trường, đọc được phiên bản 6.1.1; yt-dlp giả 2099.01.01; bản Linux chưa đóng gói công cụ → `lite` | Đạt |
| Smoke 2.4 — cập nhật: `latest.yml` cục bộ ghi 99.0.0 → trạng thái "có bản mới", bản này không tự cài (`canInstall: false`); thanh trên cùng hiện "Có bản 99.0.0"; Cài đặt → Công cụ có 3 dòng kèm phiên bản; Cập nhật ứng dụng có nút "Mở trang tải" | Đạt |
| Smoke 2.4 — xuất 5 giây 720p có "Chuẩn hóa −14 LUFS" + "Lọc ồn": app báo số trước → sau, đo lại file bằng ebur128 ≈ −14 LUFS (sai số < 1); file còn H.264 + AAC, dài 5,01 s | Đạt |
| Smoke 2.4 — HEVC: nạp `sample_hevc.mp4` → Chromium của Electron không giải mã được → hộp "Tạo bản proxy H.264" → proxy H.264 3 s; dự án vẫn ghi tên, đường dẫn và codec `hevc` của file gốc; bảng nguồn ghi "đang dùng bản proxy H.264"; xuất được (H.264, 3,0 s); mở lại dự án dùng lại proxy, **không hỏi lại** (90 ms) | Đạt |
| Smoke 2.4 — YouTube (yt-dlp giả): đúng 1 lần gọi `-f bv*+ba/b --merge-output-format mp4 --ffmpeg-location <ffmpeg của app>`; file nhận được có cả `video:h264` và `audio:aac` (12 s); chế độ ghép lỗi → app quay về `b[ext=mp4][height<=720]…` và vẫn tải được | Đạt |

Ảnh chụp mới (thư mục `test-results/`, không đưa vào repo): `v24-overlay-mac.png`, `v24-overlay-phone-tilt.png`, `v24-export-dialog-web.png`, `v24-electron-tools.png`, `v24-electron-export-dialog.png`, `v24-electron-proxy-dialog.png`, `spike-html-*.png`. Đã xem và sửa 3 lỗi hiển thị:

- thanh tab cột phải tràn, chữ "Phụ đề" bị cắt → tab tự xuống hàng;
- tên làn hiện "Vid…" → tên làn và số hàng xếp thành hai dòng;
- khung kéo trên xem trước không theo hình đã nghiêng 3D → khung bao theo các góc sau khi chiếu.

Ảnh trong `docs/screenshots/` được chụp lại theo giao diện mới.

Chưa kiểm thử được:

- bấm tay bộ cài và app trên Windows có màn hình; xem ảnh chụp của CI trên Windows;
- video HEVC thật từ điện thoại, kể cả HDR;
- YouTube thật với yt-dlp thật;
- spike trên máy có GPU;
- ElevenLabs / Gemini thật.

### Người dùng cần thử trên Windows

1. Tải artifact `windows-builds` của lượt chạy workflow mới nhất, hoặc Release khi đã có tag. Chạy `VideoEditorPCGX-Setup-….exe`: không hỏi quyền admin, có lối tắt Desktop. Mở Cài đặt → Công cụ: FFmpeg 8.1.1, ffprobe, yt-dlp có phiên bản, nguồn "Đi kèm bản cài đặt".
2. Nhập một video quay bằng iPhone hoặc Android (HEVC). App hỏi tạo bản proxy; tạo xong video phát được; đóng rồi mở lại dự án thì không hỏi lại.
3. Nạp video người nói. Ở tab Video → "Video phụ", thêm một bản quay màn hình rồi bấm "+". Ở tab "Video phủ": chọn "Cửa sổ macOS", hiệu ứng vào "Trượt từ dưới lên", bấm "Áp hiệu ứng vào". Kéo trên khung xem trước cho vừa ý, xuất 1080p, rồi so file xuất với xem trước.
4. Xuất có bật "Chuẩn hóa âm lượng −14 LUFS" và "Lọc ồn giọng nói": thông báo cuối ghi số LUFS trước → sau.
5. AI học phong cách với một link YouTube: tải được, có hình và tiếng. Nếu lỗi, sao chép nhật ký gửi lại.
6. Bản portable lite: chạy được; Cài đặt → Công cụ báo thiếu FFmpeg và có hướng dẫn.
7. Khi đã có tag phát hành, bản cài đặt cũ sẽ báo "Có bản …" ở thanh trên cùng sau khoảng 15 giây.

---

## Bản 2.3.8 (2026-12-03)

Môi trường như các bản trước: container Linux 4 nhân, không GPU, Node 22, Chromium headless (Playwright 1.63, WebGL qua SwiftShader), ffmpeg/ffprobe.

| Hạng mục | Kết quả |
|---|---|
| Typecheck (web + Electron) | Đạt |
| Unit test | **149/149 đạt** (20 file) |
| E2E (Playwright, Chromium) | **32/32 đạt**. Lượt chạy toàn bộ: 31/32 (3,8 phút); bài còn lại là bài cũ của G1 kỳ vọng schema version 3, đã sửa thành 4. Chạy lại G1 + 2.3.6 + 2.3.8 + ảnh chụp: 17/17 đạt (2,0 phút) |
| Smoke test Electron đóng gói (Linux) | Đạt: các bước của 2.3.6 (nạp, `media://` Range, safeStorage, mở lại theo đường dẫn, phân tích 5 cảnh, xuất 1080×1920 4,01 s có audio, âm thanh giữ đường dẫn, AI học phong cách qua yt-dlp giả lập, thư mục tạm đã xóa). Thêm: mọi lần gọi yt-dlp có `--encoding utf-8` và `-P <thư mục>`; có `--js-runtimes node:<Electron của app>` kèm `ELECTRON_RUN_AS_NODE=1`; tình huống không có bản một file → đúng 3 lần gọi (một file → hình `bv*` → tiếng `ba`), phân tích được cả nhạc nền từ file tiếng riêng, thư mục tạm đã xóa; tình huống YouTube đòi "không phải robot" → thông báo tiếng Việt, có nhật ký và nút "Cập nhật yt-dlp rồi thử lại" |

Bài mới:

| Test | Kết quả |
|---|---|
| Unit `flow.test.ts` (3): khối có vân dịch (7, 4) px trên nền đứng yên → flow trong khối ≈ (7, 4), nền ≈ 0, sai số sau bù < 60 % ban đầu; morph ở giữa đặt khối ở nửa đường, sai số nhỏ hơn hòa trộn; hai cảnh khác nhau → hòa trộn, hai khung giống nhau → không cần | Đạt |
| Unit `cleanupRefine.test.ts` (4): ngưỡng tiếng nói và mép tiếng (không đi quá 0,35 s), khoảng lặng không ăn đầu từ khi bản chép lời ghi mốc trễ 0,2 s, bỏ khoảng lặng < 0,3 s, cắt luôn mảnh không lời < 0,35 s giữa hai chỗ cắt, mép cắt tiếng đệm dời về chỗ lặng | Đạt |
| Unit `cutScript.test.ts` (11): định dạng mốc mm:ss.ss; kịch bản có chủ đề, [ĐOẠN – tiêu đề | Nguồn], [CẮT BỎ | … | Hậu trường], "- Cắt" tiếng đệm, không còn "ừm" trong lời; khứ hồi không sửa → cùng các đoạn; xóa câu thì cắt câu đó, [GIỮ] lấy lại khối, xóa "- Cắt" giữ lại tiếng đệm, các đoạn liền từ 0; sửa chữ chỉ đổi phụ đề, xóa từ thì cắt; báo lỗi mốc sai; SRT khứ hồi không đổi; xóa khối thì cắt lời, xóa từ thì cắt từ, sửa chữ chỉ đổi chữ; cắt theo timeline chỉ đụng đúng đoạn; làm mượt (morph ở điểm cắt nhảy, không ở chỗ liền mạch; zoom xen kẽ; giữ chuyển cảnh đặt tay); phụ đề tạo lại không còn lời đã cắt | Đạt |
| Unit `styleApply.test.ts` (7): đủ mục khi thư viện có ảnh và nhạc; áp dụng một lần: nhịp cắt chỉ cắt giữa các từ, xen kẽ 112 %, thời lượng giữ nguyên 60 s, chuyển cảnh "làm mờ" ≤ 40 % điểm cắt, rung, phụ đề nền vàng ≤ 3 chữ/dòng, B-roll phủ toàn khung, nhạc nền 20 %; áp dụng lại không nhân đôi; giữ chuyển cảnh/zoom đặt tay; yt-dlp: `--js-runtimes` từ 2025.11.12, giải thích lỗi tiếng Việt (robot, định dạng, 403, riêng tư, JavaScript), đuôi nhật ký bỏ dòng tiến độ | Đạt |
| Unit `styleMath.test.ts` (thêm 5): cỡ chữ 8 % khung 1280×720 → 4,5 % khung 1080×1920; giữ nền vàng, chữ đen trên nền tối được đổi màu cho đủ tương phản, chữ tối không nền thêm viền trắng; nhận diện cắt thẳng / hòa trộn / mờ qua đen / lóe sáng / làm mờ; thống kê chuyển cảnh | Đạt |
| Unit `projectV4.test.ts` (4): lưu/mở giữ `transitionIn`, `fx`, kiểu phụ đề mới, lý do `offscript`/`manual`, chủ đề, tiêu đề phần, cách làm mượt; bỏ chuyển cảnh lạ và hiệu ứng rỗng; từ chối file version 5; tách đoạn thì tách cả zoom, chuyển cảnh ở phần trái | Đạt |
| E2E kéo cột: trái 300 → > 410 px, phải 290 → > 380 px, khung xem trước hẹp lại > 200 px; tải lại vẫn giữ; kéo quá tay thì khung xem trước vẫn ≥ 318 px và cột phải ≥ 218 px; bấm đúp về 300 / 290; kéo timeline cao thêm > 60 px | Đạt |
| E2E tab: cột trái 220 px → 5 tab xuống nhiều hàng, không tab nào bị cắt chữ ("AI short video", "AI edit Video" đủ chữ); tab AI short video chỉ có Chuyển Short, tab AI edit Video chỉ có Tối ưu | Đạt |
| E2E morph WebGL trong Chromium (`morphSelfTest`): có WebGL2, vẽ bằng morph, sai số ở giữa chuyển cảnh **14,5** so với hòa trộn **26,5** | Đạt |
| E2E AI edit Video (provider giả): mặc định Morph cut; sau tối ưu ≥ 3 điểm cắt có morph 0,05–0,25 s, timeline có dải đánh dấu; phát xem trước qua các điểm cắt → bộ vẽ chuyển cảnh chạy (12 khung hòa trộn: khối màu trong video thử nhảy quá xa nên tự hòa trộn); xuất 720p → **7 khung morph + 7 khung hòa trộn, không khung nào rơi về hòa trộn vì thiếu WebGL trong worker**, thời lượng ffprobe lệch < 0,25 s; đổi sang Đổi cỡ khung xen kẽ → hết chuyển cảnh, ≥ 2 đoạn 112 % | Đạt |
| E2E Tóm tắt kịch bản cắt: có chủ đề, [ĐOẠN 1 – Mở đầu | Nguồn: mm:ss.ss - mm:ss.ss], "Bài học đầu tiên", [CẮT BỎ … Nói lại]; chỉ đọc cho tới khi bấm Sửa nội dung; xóa dòng "Cảm ơn các bạn đã xem." → Cập nhật → hỏi "Bạn có muốn áp dụng cập nhật vào video đang dựng không?"; "Chưa, sửa tiếp" giữ cửa sổ và video; đồng ý → video ngắn hơn > 1,2 s, phụ đề không còn "Cảm ơn" | Đạt |
| E2E Phụ đề sau cắt: SRT đánh số từ 1; sửa chữ khối 1, xóa khối 2 → khối 1 đổi chữ, câu của khối 2 biến mất khỏi phụ đề, video ngắn hơn > 0,5 s; một Ctrl+Z trả lại | Đạt |
| E2E AI học phong cách áp dụng đầy đủ (file `zoom_12s.mp4`, thư viện 1 ảnh + 1 nhạc): khối "Áp dụng phong cách vào video đang dựng" bật sẵn Zoom và Phụ đề; báo cáo có Zoom và Phụ đề; có đoạn được thêm zoom; phụ đề `posY 0,72`, 4 chữ/dòng, cỡ < 6 %; công thức lưu ra là version 2, có `transitions`, có zoom vào/ra; một Ctrl+Z bỏ hết | Đạt |
| E2E cũ cập nhật: nút Tối ưu ở tab AI edit Video; bảng phong cách ≥ 7 hàng; áp dụng kiểu phụ đề qua khối mới; dòng "V2.3.8 by ThachHoang"; schema 4 | Đạt |

Ảnh chụp mới: `12-tom-tat-kich-ban-cat.png`, `13-ap-dung-phong-cach.png`; `10-toi-uu-video-co-thoai.png` chụp lại với tab AI edit Video (toàn bộ ảnh chụp lại theo giao diện 2.3.8).

Chưa kiểm thử được: YouTube thật với yt-dlp thật (proxy chặn), ElevenLabs/Gemini thật, morph cut trên video người nói thật, `.exe` 2.3.8 trên Windows thật.

---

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
