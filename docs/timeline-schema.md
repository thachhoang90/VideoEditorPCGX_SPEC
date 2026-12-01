# Schema file dự án `.timeline.json` (version 1)

Tài liệu này mô tả đầy đủ file dự án của Video Editor PCGX - thsky, để có thể nhờ AI (hoặc tự viết tay) tạo/sửa file rồi mở vào app sửa tiếp.

Nguyên tắc chung:

- File là JSON UTF-8. Mọi thời gian tính bằng **giây** (số thực). Tọa độ khung cắt **chuẩn hóa 0..1** theo khung hình gốc.
- Trường `version` bắt buộc nên có; app hiện đọc được `1`. File có `version` lớn hơn sẽ bị từ chối kèm thông báo cập nhật app.
- Trường không bắt buộc có thể bỏ; app tự điền mặc định khi mở. Trường lạ bị bỏ qua.
- **Không bao giờ** chứa API key.
- Khi mở trên bản web, app yêu cầu chọn lại video nguồn và kiểm tra khớp bằng `source.name` + `source.size` + `source.hash1mb`. Bản Electron dùng `source.path` để tự mở.

## Cấu trúc tổng

| Trường | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `app` | `"video-editor-pcgx"` | không | Dấu nhận diện file |
| `version` | số nguyên | nên có | Phiên bản schema, hiện là `1` |
| `name` | chuỗi | không | Tên dự án (dùng cho tên file xuất) |
| `savedAt` | chuỗi ISO 8601 | không | Thời điểm lưu |
| `source` | object \| null | không | Thông tin video nguồn (xem dưới) |
| `aspect` | object | không | Tỉ lệ khung đầu ra, mặc định 9:16 |
| `tracks` | mảng | có | Danh sách track, phải có ít nhất 1 track `video` |
| `exportSettings` | object | không | Cài đặt xuất |
| `short` | object | không | Tùy chọn khối "Chuyển Short" |
| `manualShort` | object | không | Tham số "Chuyển Short thủ công" (gồm seed) |
| `aiOptions` | mảng | không | Các phương án AI đã tạo |
| `activeAiOptionId` | chuỗi | không | Phương án AI đang nạp lên timeline |
| `analysis` | object | không | Cache phân tích (thumbnail, waveform, cảnh, khoảng lặng, reframe) |
| `transcript` | object | không | Bản chép lời có mốc thời gian từng từ |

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

### `aspect`

`{ "preset": "9:16" | "3:4" | "free", "w": số, "h": số }`. Với `free`, `w:h` là tỉ lệ tự do (0,2 ≤ w/h ≤ 5).

### `tracks[]`

| Trường | Kiểu | Mô tả |
|---|---|---|
| `id` | chuỗi | Mã track |
| `kind` | `"video"` \| `"audio"` \| `"subtitle"` \| `"text"` \| `"music"` | Loại track. Hiện app dùng `video` và `audio`; các loại còn lại dành cho bản sau |
| `name` | chuỗi | Tên hiển thị |
| `magnetic` | boolean | Track video chính: các đoạn xếp liền nhau, `start` tự tính lại |
| `linkedTrackId` | chuỗi | Track âm thanh đi kèm trỏ tới track video (âm thanh lấy theo đoạn của track đó) |
| `muted` | boolean | Tắt tiếng track |
| `clips` | mảng | Danh sách đoạn (track `audio` kèm theo để rỗng) |

### `clips[]` (đoạn)

| Trường | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `id` | chuỗi | không | Tự sinh nếu thiếu |
| `sourceStart` | số | có | Điểm vào trong video gốc (giây) |
| `sourceEnd` | số | có | Điểm ra trong video gốc (giây), phải lớn hơn `sourceStart` |
| `start` | số | không | Vị trí trên timeline. Track magnetic tự tính lại, có thể bỏ |
| `volume` | số | không | 0..2 (0–200 %), mặc định 1 |
| `crop` | object | không | Khung cắt của đoạn (xem dưới) |
| `origin` | `"user"` \| `"ai"` \| `"auto"` | không | Ai tạo đoạn: cắt tay / AI / thuật toán thủ công |
| `reason` | chuỗi | không | Lý do chọn đoạn (hiện khi rê chuột) |

Thứ tự phát = thứ tự trong mảng. Có thể dùng một đoạn nguồn nhiều lần hoặc đảo thứ tự.

### `clips[].crop`

| Trường | Kiểu | Mô tả |
|---|---|---|
| `mode` | `"track"` \| `"center"` \| `"manual"` \| `"fit-blur"` | Theo chủ thể (dùng keyframe tự động trong `analysis.reframe`) / Giữa khung / Thủ công (dùng `keyframes` bên dưới) / Vừa khung + nền mờ |
| `zoom` | số 1..4 | 1 = khung lớn nhất của tỉ lệ vừa trong khung gốc |
| `keyframes` | mảng `{t, x, y}` | Keyframe thủ công: `t` là thời gian **nguồn** (giây), `x`,`y` là tâm khung cắt chuẩn hóa 0..1. Nội suy tuyến tính, giữ nguyên ngoài hai đầu |

### `exportSettings`

`{ "resolution": "720" | "1080" | "source", "quality": "light" | "balanced" | "high" }`

### `short`

`{ "targetDuration": 30, "topic": "", "optionCount": 3, "noSpeech": false, "allowReorder": false, "deepAnalysis": false }`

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
  "version": 1,
  "name": "Bai giang so 3",
  "aspect": { "preset": "9:16", "w": 9, "h": 16 },
  "tracks": [
    {
      "id": "v1",
      "kind": "video",
      "magnetic": true,
      "clips": [
        { "sourceStart": 12.4, "sourceEnd": 18.9, "reason": "Câu mở đầu gây tò mò" },
        { "sourceStart": 95.0, "sourceEnd": 104.2, "crop": { "mode": "fit-blur" } },
        {
          "sourceStart": 300.5,
          "sourceEnd": 312.0,
          "volume": 1.2,
          "crop": { "mode": "manual", "zoom": 1.3, "keyframes": [{ "t": 300.5, "x": 0.35, "y": 0.45 }, { "t": 310, "x": 0.6, "y": 0.45 }] }
        }
      ]
    },
    { "id": "a1", "kind": "audio", "linkedTrackId": "v1", "clips": [] }
  ],
  "exportSettings": { "resolution": "1080", "quality": "balanced" }
}
```

Mở file này trong app: bấm **Mở dự án**, chọn file, rồi chọn video nguồn. Vì file không có `source`, app nhận video được chọn mà không kiểm tra khớp; đoạn vượt quá thời lượng video sẽ bị cắt về cuối video.

## Ví dụ đầy đủ (rút gọn phần cache)

```json
{
  "app": "video-editor-pcgx",
  "version": 1,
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
