#!/bin/bash
# A/B 녹화 테스트용 학생 시뮬 미디어 생성 (ffmpeg).
# 학생별로 색을 다르게 → 녹화 mp4에서 "큰 화면(포커스)"이 강사인지 학생인지 색으로 구분.
#   - 강사는 실제 브라우저(진짜 화면/얼굴)라 별도 미디어 불필요.
#   - 학생 비디오: 단색(초록/빨강/주황) .ivf(VP8). 1명은 오디오(.ogg/opus)도 — B 테스트의 "말하는 학생".
#
# 사용: ./gen-media.sh   (ffmpeg 필요: brew install ffmpeg)
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)/media"
mkdir -p "$DIR"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg 필요 — brew install ffmpeg" >&2
  exit 1
fi

# 단색 비디오(VP8/.ivf). 180초 = 테스트 윈도우 커버. drawtext 미사용(폰트 의존 회피) — 색으로 식별.
mkvid() {  # 1=name 2=color
  ffmpeg -y -loglevel error -f lavfi -i "color=c=$2:s=640x480:d=180,format=yuv420p" \
    -c:v libvpx -b:v 700k -r 15 "$DIR/$1.ivf"
  echo "  ✓ $1.ivf ($2)"
}
# 오디오(opus/.ogg) — sine tone = 활성 화자로 인식됨.
mkaud() { # 1=name 2=freq
  ffmpeg -y -loglevel error -f lavfi -i "sine=frequency=$2:duration=180" -c:a libopus "$DIR/$1.ogg"
  echo "  ✓ $1.ogg (${2}Hz)"
}

echo "미디어 생성 → $DIR"
mkvid student1 green
mkvid student2 red
mkvid student3 orange
mkaud talker 600   # B 테스트: 학생1이 이 오디오로 "말함"
echo "완료. (강사는 실제 브라우저라 미디어 불필요)"
