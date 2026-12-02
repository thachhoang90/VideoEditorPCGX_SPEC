# HANDOFF — Video Editor PCGX - thsky

## 1. Mục tiêu và mốc hiện tại

Web app (Vite + React + TS, chạy hoàn toàn trong trình duyệt) + bản Windows portable (Electron) chuyển video ngang dài thành video dọc ngắn, theo `SPEC.md`. Mốc hiện tại **v2.2.5** (`package.json`; người dùng chọn số này, nhảy từ 1.2.3). Gồm G1–G5, các bổ sung 1.2.3 và 6 yêu cầu của 2.2.5 (mục 2).

Phiên trước (1.2.3) đã phát hành: tag `v1.2.3` → commit `55ecd75`, workflow "Release Windows portable" run 46793602870 thành công, Release `v1.2.3` có `VideoEditorPCGX-1.2.3-portable.exe` (kiểm lại đầu phiên 2.2.5 qua `gh api`).

## 2. Đã làm trong 2.2.5

Người dùng chốt 4 câu hỏi của 1.2.3: giữ "Gắn phụ đề vào hình khi xuất" = bật; model dự phòng `gemini-3.5-flash-lite` giữ nguyên (đã cắt được); **phụ đề phải tự đi theo khi sửa đoạn**; merge `main`/Pages giao cho Claude quyết (xem mục 6).

**Phụ đề đi theo đoạn** — `src/core/subtitleSync.ts` (mới), gắn vào `store.commit` và `store.liveUpdate` (`src/state/store.ts`).
- Cue vẫn lưu theo thời gian timeline (xem trước, xuất, .srt không đổi). Khi bố cục đoạn video đổi (so `sameLayout`: id, sourceStart/End, speed theo thứ tự), mỗi cue được quy về thời gian nguồn qua bố cục cũ rồi chiếu sang bố cục mới: vào đoạn cùng id, hoặc đoạn mới xuất hiện (nửa phải khi tách, bản nhân bản, đoạn của "Chuyển Short"). Mảnh liền nhau được nối lại; mảnh < 0,1 s bị bỏ; trùng chữ + vị trí thì chỉ giữ một.
- Không đụng tới cue khi: chính thao tác đó sửa phụ đề; đổi sang video khác (hash khác); timeline cũ rỗng (nhập .srt trước khi có video); cue nằm hẳn sau điểm cuối video.
- Trong lúc kéo (gesture) luôn tính từ `gestureBase` để không cộng dồn sai số.

**Làn Ảnh nhiều lớp** — `ImageClip.row` (0 = dưới cùng, tối đa `MAX_IMAGE_ROWS = 8`), `src/core/tracks.ts`: `resolveImageRows`, `moveImages`, `shiftImageRows`, `imageTrimBounds`, `assignImageRows`, `imagesInDrawOrder`.
- Vẽ theo `row` rồi `start` ở `media/player.ts`, `media/export.worker.ts`, `ui/ImageOverlay.tsx` (DOM cuối = trên cùng, nhận chuột trước).
- Timeline (`ui/timeline/Timeline.tsx`): bố cục làn động (`buildLayout`), làn Ảnh cao `số lớp × 26 px` + 1 hàng trống phía trên; số hàng tính trên `gestureBase` để làn không giãn dưới con trỏ khi kéo; kéo dọc đổi lớp; kéo mép dừng ở ảnh kề cùng hàng; thả từ thư viện vào hàng nào thì vào lớp đó (bận thì sang lớp gần nhất); khung chọn lọc theo hàng; cột tên làn cuộn dọc theo timeline.
- `ui/RightPanel.tsx`: "Lớp: n / m", nút Đưa lên lớp trên / Đưa xuống lớp dưới; đổi thời điểm/thời lượng/"Hiện suốt video" tự gỡ chồng lớp.
- `core/project.ts`: file không có `row` (≤ 1.2.3) → `assignImageRows` xếp ảnh chồng nhau thành nhiều lớp. Schema vẫn version 2.

**Phân tích theo yêu cầu** — `state/actions.ts importVideo` bỏ `startAnalysis()`; `ui/LeftPanel.tsx AnalysisBox`: nút "Chạy phân tích video" (`btn primary big`, testid `run-analysis`), % tiến độ, nút dừng (`stop-analysis`), "Phân tích tiếp video", dòng "Đã phân tích" (`analysis-done`). `state/analysisActions.ts`: `ANALYSIS_TASK_LABEL`, `isAnalysed`, `waitForAnalysis`, `analysisBeforeShort(what)` (hỏi *Phân tích rồi chạy / Chạy luôn / Hủy*, hoặc *Chờ xong / Chạy ngay / Hủy* nếu đang chạy) dùng ở `runAiShort` và `runManualShortWithAnalysis`.

**Dự án mới** — `state/actions.ts createNewProject` (hỏi qua `state/choice.ts` + `ui/ChoiceDialog.tsx`: Lưu rồi tạo mới / Không lưu / Hủy; chặn khi đang có tác vụ khác phân tích), `saveProject` trả `boolean`. Nút ở `ui/TopBar.tsx` (testid `new-project`).

**Khác**: nút phụ đề AI class `accent-text`; `ui/InfoButton.tsx` + popup "i" cho Phân tích sâu (`ShortPanel.tsx DeepAnalysisInfo`, đọc ngưỡng từ Cài đặt); chú thích rõ hành vi "Video không lời" / "Cho phép đảo thứ tự" (đã đúng từ trước: `needTranscript = !noSpeech…`, `keepOrder: !allowReorder` → `aiPostprocess` sắp xếp lại); hộp xác nhận ghi "Danh sách cảnh" khi không lời; `.github/workflows/pages.yml` deploy khi push nhánh mặc định.

**Kiểm thử mới**: `tests/unit/subtitleSync.test.ts` (11), `tests/unit/imageRows.test.ts` (7), `tests/e2e/g7-v225.spec.ts` (5); helper `runAnalysis()`; fixture `logo2.png` (xanh dương); g2/g3/screenshots/electron-smoke bấm nút phân tích; ảnh chụp mới `09-anh-nhieu-lop.png`.

## 3. Kết quả kiểm thử (phiên 2.2.5)

Xem `docs/test-report.md` mục 2.2.5. Chạy lại:

```bash
npm ci && npm run gen:fixtures && npm run build
```

```bash
npm run typecheck && npm run test:unit && npm run test:e2e
```

Smoke Electron (Linux, cần xvfb): `npm run build:electron && xvfb-run -a npm run test:electron`.

## 4. Chưa kiểm thử được

`KNOWN_ISSUES.md` mục 1 (CORS ElevenLabs trên web), 2 (chưa gọi ElevenLabs/Gemini thật), 4 (.exe chưa chạy trên Windows thật), 8–9 (giới hạn 1.2.3 và 2.2.5). Thao tác chuột thật trên Windows (kéo ảnh giữa các lớp, cuộn dọc timeline) mới thử bằng Playwright.

## 5. Trạng thái release

- Commit 2.2.5 nằm trên nhánh `claude/dazzling-brown-3ywxr6` (cũng là nhánh mặc định của repo). Cloud không push được tag (403) → **người dùng cần push tag `v2.2.5`** để workflow build `.exe` và tạo Release.
- Pages: workflow giờ chạy khi push nhánh mặc định. Nếu run báo lỗi cấu hình Pages, người dùng cần đặt Settings → Pages → Source = "GitHub Actions" (phiên cloud không đọc được `/pages` qua proxy).

## 6. Quyết định đã chốt và lý do

- (1.2.3, vẫn giữ) Phụ đề lưu theo thời gian timeline; tạo phụ đề dùng lại transcript có sẵn; tốc độ âm thanh gốc gắn với đoạn hình; ảnh ≤ 400 KB nhúng data URL; `burnSubtitles` mặc định bật (người dùng đã xác nhận).
- **Phụ đề đi theo đoạn bằng cách tính lại khi bố cục đổi**, không đổi định dạng lưu: không phải sửa xem trước/xuất/.srt/timeline, file cũ dùng ngay. Đổi lại: chữ không cắt theo từ (KNOWN_ISSUES mục 9).
- **Lớp ảnh = trường `row`** trong cùng một track ảnh, không tạo nhiều track: giữ schema v2, các hàm `items(doc,'image')` cũ vẫn dùng được. Hàng trên = vẽ đè (giống Premiere/CapCut).
- **Không tạo nhánh `main`**: repo public, nhánh mặc định đã là `claude/dazzling-brown-3ywxr6`, phiên cloud không tạo được nhánh khác, môi trường `github-pages` mặc định chỉ nhận deploy từ nhánh mặc định → cho workflow Pages deploy khi nhánh mặc định được push. Nếu sau này đổi nhánh mặc định sang `main`, workflow tự theo.
- Hỏi trước khi "Chuyển Short" lúc chưa phân tích (thay vì tự chạy phân tích): tôn trọng yêu cầu "chỉ phân tích khi bấm", nhưng không để AI chạy thiếu dữ liệu mà người dùng không biết.

**Đã thử nhưng loại:** đếm số hàng ảnh theo `doc` hiện tại khi kéo → làn giãn dưới con trỏ, ảnh lệch một hàng so với chuột → đếm theo `gestureBase`. Thông báo "đã đặt ở lớp n" mỗi lần bấm "+" → quá nhiều toast → chỉ báo khi thả vào một hàng cụ thể mà hàng đó bận. (Các mục "đã thử" của 1.2.3 vẫn đúng: một WasmFileset cho nhiều task MediaPipe lỗi, GPU headless chậm, selector zustand trả mảng mới gây React #185, `pointer-events: none` cho làn, push tag từ cloud 403.)

## 7. Lệnh và hạn chế môi trường

- `npm run dev` · `npm run typecheck` · `npm run test:unit` · `npm run build` · `npm run test:e2e` (cần build + fixtures) · `npm run build:electron` · `npm run dist:win`.
- Playwright ghim `@playwright/test` 1.63.0 khớp Chromium cài sẵn.
- Cloud: không push tag, không tạo nhánh khác; không có API key ElevenLabs/Gemini (AI chỉ test bằng `?mockAI=1` / `?mockAI=bad`); proxy chặn trang tài liệu, `api.elevenlabs.io` và `GET /repos/.../pages`; không có Windows. Lưu ý `package-lock.json` có gói `@mediapipe/tasks-vision` cũng mang version `1.2.3` — đừng thay chuỗi version hàng loạt.

## 8. Bước tiếp theo (ưu tiên giảm dần)

1. Người dùng push tag `v2.2.5`; kiểm tra workflow "Release Windows portable" và trang Releases; kiểm tra run "Deploy GitHub Pages" và link web.
2. Nhận phản hồi chạy `.exe` 2.2.5 trên Windows: kéo ảnh giữa các lớp, phụ đề đi theo khi sửa đoạn, nút Chạy phân tích video, Dự án mới.
3. Nếu có key: thử AI thật với video ≤ 2 phút (cả nhánh không lời + Phân tích sâu), ghi vào `docs/test-report.md`, cập nhật `KNOWN_ISSUES.md` mục 1–2.
4. Có thể cải tiến: phụ đề cắt theo từ khi có transcript từng từ (dùng `transcript.words`), ghim tiêu đề thước thời gian khi cuộn dọc timeline.

**Câu hỏi cần người dùng quyết định:** không có câu hỏi chặn. Có thể hỏi: có muốn đổi nhánh mặc định sang `main` cho gọn không (workflow đã tự theo nhánh mặc định).
