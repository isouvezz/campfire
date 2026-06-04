#!/usr/bin/env bash
# 부하 테스트 실행 — 봇 VM에서 실행. 라인 깨짐 방지용 래퍼.
# 사용법: export LOADTEST_AGENT_SECRET=...  먼저, 그 다음:
#   bash run-loadtest.sh smoke
#   bash run-loadtest.sh burst300 | burst400 | burst500 | burst600
#   bash run-loadtest.sh class25 [목표인원]      # 25구독캡(큰방) 모델, 기본 300
#   bash run-loadtest.sh custom <목표인원> [방인원] [maxsub] [coarse]
# 옵션: export REALROOM="voice-...."  하면 1번 방을 그 실제 룸으로 (URL 체감용)
set -uo pipefail

# node가 비대화형 셸(nohup/ssh) PATH에 없을 수 있음 — 흔한 설치 위치를 탐색해 PATH 보강.
for d in /usr/local/bin /usr/bin /snap/bin "$HOME"/.nvm/versions/node/*/bin "$HOME"/.fnm/aliases/default/bin; do
  if [ -x "$d/node" ]; then case ":$PATH:" in *":$d:"*) ;; *) PATH="$d:$PATH";; esac; fi
done
export PATH

SECRET="${LOADTEST_AGENT_SECRET:-}"
if [ -z "$SECRET" ]; then echo "❌ LOADTEST_AGENT_SECRET 미설정 — export 먼저 하세요"; exit 1; fi
RAMP="${RAMP:-/tmp/lt/ramp.mjs}"
BOTS="loadtest-1=10.0.1.171,loadtest-2=10.0.1.214,loadtest-3=10.0.1.212,loadtest-4=10.0.1.254"
# 실서비스 체감용 — 1번 방을 항상 실제 음성채널로 (운영자가 URL로 입장해 부하 중 UX 확인).
# 끄려면: REALROOM= bash run-loadtest.sh ...  (빈값 export)
REALROOM="${REALROOM-voice-2022abc1-1e7f-4f69-a23a-d97dd8756143}"

scn="${1:-}"
PPC=5; MAXSUB=999; STEP=7; DUR=3600; COARSE=25; MAX=0
case "$scn" in
  smoke)    MAX=50 ;;
  burst300) MAX=300 ;;
  burst400) MAX=400 ;;
  burst500) MAX=500 ;;
  burst600) MAX=600 ;;
  burst800) MAX=800; COARSE=50 ;;
  burst1000) MAX=1000; COARSE=50 ;;
  burst1200) MAX=1200; COARSE=50 ;;
  class25)  PPC=26; MAXSUB=25; COARSE=52; MAX="${2:-300}" ;;
  custom)   MAX="${2:?목표인원 필요}"; PPC="${3:-5}"; MAXSUB="${4:-999}"; COARSE="${5:-$((PPC*5))}" ;;
  *) echo "사용법: bash run-loadtest.sh {smoke|burst300|burst400|burst500|burst600|class25 [max]|custom <max> [ppc] [maxsub] [coarse]}"; exit 1 ;;
esac

ARGS=(--bots "$BOTS" --coarse-step "$COARSE" --coarse-until 99999 --fine-step "$COARSE"
  --max-people "$MAX" --step-interval "$STEP" --duration-sec "$DUR"
  --people-per-channel "$PPC" --max-sub "$MAXSUB")
[ -n "$REALROOM" ] && ARGS+=(--real-room "$REALROOM")

echo ">> [$scn] 목표 ${MAX}명 / 방인원 ${PPC} / 구독캡 ${MAXSUB} / 스텝 ${COARSE}명·${STEP}초 / 수명 ${DUR}초"
[ -n "$REALROOM" ] && echo ">> 1번 방 = 실제 룸 $REALROOM"
echo ">> Ctrl-C 로 정리·종료. 측정은 다른 창에서 measure-loadtest.py"
echo ""
exec env LOADTEST_AGENT_SECRET="$SECRET" node "$RAMP" "${ARGS[@]}"
