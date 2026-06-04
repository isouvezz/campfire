#!/bin/bash
# 강사 고정 녹화 A/B 검증 — 학생(시뮬)을 강의 룸에 투입.
# 강사는 사람이 실제 브라우저(https://campfire.likelion.net/c/<class>/video)로 접속한다.
#
#   A 테스트(정상 강의): 학생 전원 비디오만(침묵). 강사가 화면공유/발화 → 강사가 메인 녹화 기대.
#       ./ab-students.sh
#   B 테스트(학생 소음): 학생1이 오디오 publish(말함), 강사는 카메라만·침묵.
#       → speaker 레이아웃 포커스가 학생으로 튀는지 확인.
#       ./ab-students.sh --talker
#
# 옵션:
#   --talker        학생1에 오디오 추가(말하는 학생) → B 테스트
#   --count N        학생 수 (기본 3, 최대 3 = 미디어 개수)
#   --duration SEC   유지 시간(기본 180)
#   CLASS=loadtest-1 룸 class-<CLASS> (기본 loadtest-1)
#
# 전제: gen-media.sh 실행해 media/*.ivf 생성. .env.loadtest에 LIVEKIT_URL/KEY/SECRET.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SCRIPT_DIR/../.env.loadtest" ] && source "$SCRIPT_DIR/../.env.loadtest"

TALKER=0; COUNT=3; DURATION=180
while [ $# -gt 0 ]; do
  case "$1" in
    --talker) TALKER=1 ;;
    --count) COUNT="$2"; shift ;;
    --duration) DURATION="$2"; shift ;;
    *) echo "알 수 없는 인자: $1" >&2; exit 1 ;;
  esac
  shift
done

CLASS="${CLASS:-loadtest-1}"
ROOM="class-$CLASS"
URL="${LIVEKIT_URL:-wss://campfire.likelion.net/livekit/}"
KEY="${LIVEKIT_API_KEY:?LIVEKIT_API_KEY 미설정 (.env.loadtest)}"
SECRET="${LIVEKIT_API_SECRET:?LIVEKIT_API_SECRET 미설정 (.env.loadtest)}"
MEDIA="$SCRIPT_DIR/media"
COLORS=(student1 student2 student3)

if [ ! -f "$MEDIA/student1.ivf" ]; then
  echo "미디어 없음 — 먼저 ./gen-media.sh 실행" >&2; exit 1
fi

echo "=== A/B 학생 투입 ==="
echo "  room=$ROOM  url=$URL  학생 ${COUNT}명  $([ $TALKER = 1 ] && echo 'B(학생1 말함)' || echo 'A(전원 침묵)')  ${DURATION}s"
echo "  → 강사는 지금 브라우저로 https://campfire.likelion.net/c/$CLASS/video 접속(화면공유/카메라 ON)"
echo

pids=()
join() {  # 1=identity  2=video  3=audio(opt)
  local args=(room join --url "$URL" --api-key "$KEY" --api-secret "$SECRET"
              --identity "$1" --room "$ROOM" --publish "$2")
  [ -n "${3:-}" ] && args+=(--publish "$3")
  lk "${args[@]}" > "/tmp/lk-$1.log" 2>&1 &
  pids+=($!)
  echo "  ✓ join $1 ($2${3:+ + $3})"
}

for i in $(seq 1 "$COUNT"); do
  name="${COLORS[$((i-1))]}"
  if [ "$i" = 1 ] && [ "$TALKER" = 1 ]; then
    join "student-$i" "$MEDIA/$name.ivf" "$MEDIA/talker.ogg"   # 말하는 학생
  else
    join "student-$i" "$MEDIA/$name.ivf"                        # 침묵 학생
  fi
  sleep 1
done

echo
echo "학생 ${#pids[@]}명 투입됨. 녹화는 강사 카메라/화면공유 publish 시 자동 시작(webhook)."
echo "${DURATION}초 유지 — 강사가 화면공유/발화 시연. Ctrl-C 또는 종료 시 학생 정리."
trap 'echo; echo "정리..."; for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; exit 0' INT TERM
sleep "$DURATION"
echo "시간 종료 — 학생 정리"
for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done
