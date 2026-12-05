#!/usr/bin/env bash
# Generate test videos with ffmpeg (dev machine only, never bundled in the app).
#
#   tests/fixtures/sample_3min.mp4  1920x1080 30 fps, 180 s, H.264 + AAC
#     - 5 scenes of 36 s (4 cuts at 36, 72, 108, 144 s), different colours
#     - one coloured 200x300 block moving horizontally (the "subject")
#       scene k: x_left(u) = 100 + 1520 * tri(u / P[k] + PHASE[k]), y_top = 390
#       tri(s) = 1 - |2*frac(s) - 1|, u = t - 36k
#       P = [12, 10, 14, 9, 12], PHASE = [0, 0.5, 0.25, 0.75, 0.1]
#     - audio: 880 Hz beep for 1.5 s, then 1.5 s silence, repeating
#   tests/fixtures/sample_hevc.mp4  short HEVC clip (unsupported-codec message; 2.4: H.264 proxy)
#   tests/fixtures/screen_rec.mp4   2.4: 1280x800 "screen recording" for the "Video phủ" lane
#   tests/fixtures/yt_audio_only.m4a 2.4: separate sound stream (fake YouTube merged download)
#   tests/fixtures/kit_ref.mp4      2.4 E.3: reference with cream / orange graphics + pops (style kit)
#   tests/fixtures/speech_review.mp4 2.4.x: tones on the words of the mock review transcript + one "ừm" without a word
#   tests/fixtures/long_60min.mp4   (with --long) the 3-min file looped to 60 min
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=tests/fixtures
mkdir -p "$OUT"

BG=(0x203040 0x3a2a1a 0x1e3d2a 0x3b1f3b 0x2b2b2b)
FG=(0xff5a36 0x36c2ff 0xffe14d 0x7cff4d 0xff4dd2)
P=(12 10 14 9 12)
PH=(0 0.5 0.25 0.75 0.1)
SCENE=36

if [ ! -f "$OUT/sample_3min.mp4" ] || [ "${FORCE:-0}" = "1" ]; then
  inputs=()
  filters=""
  for k in 0 1 2 3 4; do
    inputs+=(-f lavfi -i "color=c=${BG[$k]}:s=1920x1080:r=30:d=${SCENE}")
    inputs+=(-f lavfi -i "color=c=${FG[$k]}:s=200x300:r=30:d=${SCENE}")
    b=$((k * 2)); f=$((k * 2 + 1))
    filters+="[${b}:v][${f}:v]overlay=x='100+1520*(1-abs(2*mod(t/${P[$k]}+${PH[$k]}\,1)-1))':y=390:shortest=1,"
    filters+="drawtext=text='Canh $((k + 1))':x=40:y=40:fontsize=48:fontcolor=white@0.6[v${k}];"
  done
  filters+="[v0][v1][v2][v3][v4]concat=n=5:v=1:a=0[v]"
  ffmpeg -hide_banner -loglevel error -y "${inputs[@]}" \
    -f lavfi -i "aevalsrc=exprs='0.5*sin(2*PI*880*t)*lt(mod(t\,3)\,1.5)':s=48000:d=180" \
    -filter_complex "$filters" -map "[v]" -map 10:a \
    -c:v libx264 -preset veryfast -crf 23 -pix_fmt yuv420p -g 60 -r 30 \
    -c:a aac -b:a 128k -ac 2 -movflags +faststart "$OUT/sample_3min.mp4"
  echo "Đã tạo $OUT/sample_3min.mp4"
fi

if [ ! -f "$OUT/sample_hevc.mp4" ]; then
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=s=1280x720:r=30:d=3" \
    -c:v libx265 -x265-params log-level=error -preset ultrafast -tag:v hvc1 -pix_fmt yuv420p "$OUT/sample_hevc.mp4"
  echo "Đã tạo $OUT/sample_hevc.mp4"
fi

# Background music (MP3, 44.1 kHz stereo: tests resampling to the video's 48 kHz) and a logo.
if [ ! -f "$OUT/music.mp3" ]; then
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "sine=f=330:d=30:sample_rate=44100" -f lavfi -i "sine=f=495:d=30:sample_rate=44100" \
    -filter_complex "[0:a][1:a]amix=inputs=2,volume=1.6[a]" -map "[a]" -ac 2 -c:a libmp3lame -b:a 128k "$OUT/music.mp3"
  echo "Đã tạo $OUT/music.mp3"
fi
if [ ! -f "$OUT/logo.png" ]; then
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "color=c=0xff2020:s=200x100:d=1" -frames:v 1 "$OUT/logo.png"
  echo "Đã tạo $OUT/logo.png"
fi
# 2.3.6: "AI học phong cách" — a textured clip with a punch-in zoom every 2 s
# (zoom 1.00 → 1.10 → 1.00 …), 12 s, H.264 + AAC tone with a quieter bed
if [ ! -f "$OUT/zoom_12s.mp4" ]; then
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=s=1280x720:r=30:d=12" \
    -f lavfi -i "sine=f=220:d=12:sample_rate=48000" \
    -vf "scale=w='trunc(1280*(1+0.1*mod(floor(t/2),2))/2)*2':h=-2:eval=frame,crop=1280:720" \
    -c:v libx264 -pix_fmt yuv420p -preset veryfast -c:a aac -b:a 96k -shortest "$OUT/zoom_12s.mp4"
  echo "Đã tạo $OUT/zoom_12s.mp4"
fi
# 2.2.5: a second (blue) picture of the same size, to test image layers
if [ ! -f "$OUT/logo2.png" ]; then
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "color=c=0x2040ff:s=200x100:d=1" -frames:v 1 "$OUT/logo2.png"
  echo "Đã tạo $OUT/logo2.png"
fi

# 2.4: a "screen recording" for the "Video phủ" lane (16:10, detailed moving
# picture to compare preview and export frames) with a quiet 660 Hz tone
if [ ! -f "$OUT/screen_rec.mp4" ]; then
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=s=1280x800:r=30:d=8" \
    -f lavfi -i "sine=f=660:d=8:sample_rate=48000" \
    -filter_complex "[1:a]volume=0.12[a]" -map 0:v -map "[a]" \
    -c:v libx264 -pix_fmt yuv420p -preset veryfast -crf 20 -g 30 -c:a aac -b:a 96k -ac 2 -shortest -movflags +faststart "$OUT/screen_rec.mp4"
  echo "Đã tạo $OUT/screen_rec.mp4"
fi
# 2.4: what YouTube serves for "best quality" comes as two streams; the fake
# yt-dlp merges this sound with the picture of zoom_12s.mp4 using the app's ffmpeg
if [ ! -f "$OUT/yt_audio_only.m4a" ]; then
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "sine=f=440:d=6:sample_rate=48000" -vn -c:a aac -b:a 96k "$OUT/yt_audio_only.m4a"
  echo "Đã tạo $OUT/yt_audio_only.m4a"
fi

# 2.4 E.3: a talking-head "reference" with graphics in cream / orange / mint
# colours (no person: a block stands in), for "AI học phong cách" v3. 720x1280,
# 20 s. Graphics show 2,5 s every 4 s (from 1 s): odd ones a white card with
# an orange bar and a mint chip over the room, even ones a cream full-screen
# background. A short 1800 Hz "pop" marks each graphic; a quiet 180 Hz tone
# with a 4 Hz swell stands in for speech. BT.709, limited range.
if [ ! -f "$OUT/kit_ref.mp4" ]; then
  A1="between(t,1,3.5)+between(t,9,11.5)+between(t,17,19.5)"
  B1="between(t,5,7.5)+between(t,13,15.5)"
  POP="0"
  for s in 1 5 9 13 17; do POP="${POP}+0.9*sin(2*PI*1800*t)*exp(-max(t-${s}\,0)*60)*between(t\,${s}\,${s}+0.12)"; done
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "color=c=0x3A4048:s=720x1280:r=30:d=20" \
    -f lavfi -i "aevalsrc=exprs='0.08*sin(2*PI*180*t)*(0.55+0.45*sin(2*PI*4*t))+${POP}':s=48000:d=20" \
    -vf "drawbox=x=210:y=500:w=300:h=700:color=0x7A5A48:t=fill,\
drawbox=x=80:y=300:w=560:h=360:color=0xFFFFFF:t=fill:enable='${A1}',\
drawbox=x=80:y=300:w=560:h=80:color=0xFF8A3D:t=fill:enable='${A1}',\
drawbox=x=110:y=420:w=400:h=30:color=0x2B2420:t=fill:enable='${A1}',\
drawbox=x=110:y=570:w=240:h=60:color=0x7ED6B5:t=fill:enable='${A1}',\
drawbox=x=0:y=0:w=720:h=1280:color=0xF7EFE2:t=fill:enable='${B1}',\
drawbox=x=60:y=400:w=600:h=90:color=0xFF8A3D:t=fill:enable='${B1}',\
drawbox=x=60:y=540:w=500:h=40:color=0x2B2420:t=fill:enable='${B1}',\
drawbox=x=60:y=700:w=600:h=300:color=0xFFFFFF:t=fill:enable='${B1}',\
scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" \
    -c:v libx264 -preset veryfast -crf 18 -g 30 -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
    -c:a aac -b:a 128k -ac 2 -movflags +faststart "$OUT/kit_ref.mp4"
  echo "Đã tạo $OUT/kit_ref.mp4"
fi

# 2.4.x "AI edit Video có duyệt": a talking-head stand-in for the review tests
# (?mockAI=1&mockEnergy=1&mockSpeech=review). 360x640, 20 s. A 200 Hz tone
# (0,3) sits on each word of the mock transcript REVIEW_SPEC (src/ai/mock.ts,
# 0,26 s each); a quieter 150 Hz tone (0,09) at 15,95–16,22 s is an "ừm" the
# transcript left out (speech without words); a faint noise floor elsewhere.
if [ ! -f "$OUT/speech_review.mp4" ]; then
  W="1.0 1.3 1.6 1.9 3.6 4.3 4.6 4.9 5.2 5.5 5.8 6.1 8.0 8.3 8.6 8.9 10.5 10.8 11.1 11.4 11.7 12.0 12.3 12.6 12.9 13.2 15.3 15.6 16.3 16.6 16.9 17.2"
  ON="0"
  for s in $W; do ON="${ON}+between(t\,${s}\,${s}+0.26)"; done
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "color=c=0x2E3A46:s=360x640:r=30:d=20" \
    -f lavfi -i "aevalsrc=exprs='0.3*sin(2*PI*200*t)*(${ON})+0.09*sin(2*PI*150*t)*between(t\,15.95\,16.22)+0.0015*(2*random(0)-1)':s=48000:d=20" \
    -vf "drawbox=x=110:y=220:w=140:h=320:color=0x9A7A64:t=fill,drawtext=text='%{pts\:hms}':x=20:y=20:fontsize=28:fontcolor=white@0.8" \
    -c:v libx264 -preset veryfast -crf 24 -g 30 -pix_fmt yuv420p -c:a aac -b:a 128k -ac 1 -shortest -movflags +faststart "$OUT/speech_review.mp4"
  echo "Đã tạo $OUT/speech_review.mp4"
fi

if [ "${1:-}" = "--long" ] && [ ! -f "$OUT/long_60min.mp4" ]; then
  ffmpeg -hide_banner -loglevel error -y -stream_loop 19 -i "$OUT/sample_3min.mp4" -c copy -movflags +faststart "$OUT/long_60min.mp4"
  echo "Đã tạo $OUT/long_60min.mp4"
fi
