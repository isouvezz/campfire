#!/usr/bin/env bash
# 무인 부하 테스트 캠페인 — 각 시나리오 1시간씩, 정리/측정/리포트 자동.
# 봇 VM(loadtest-1)에서 실행:
#   export LOADTEST_AGENT_SECRET=3355635177c7998e8320233d803b1478d0b01260cb7f3e59
#   nohup bash /tmp/lt/campaign.sh > /tmp/lt/campaign.log 2>&1 &
#   tail -f /tmp/lt/campaign.log         # 진행 보기
# 리포트: /tmp/lt/reports/<시각>-<시나리오>.txt
set -uo pipefail
DIR=/tmp/lt
[ -z "${LOADTEST_AGENT_SECRET:-}" ] && { echo "❌ LOADTEST_AGENT_SECRET 미설정"; exit 1; }
REPORTS=$DIR/reports; mkdir -p "$REPORTS"
PER_TEST_SEC=${PER_TEST_SEC:-3600}     # 테스트당 시간(기본 1시간). 빠른 점검은 PER_TEST_SEC=300 으로.
CHECK_EVERY=${CHECK_EVERY:-900}        # 중간 점검 간격(기본 15분)
COOLDOWN=${COOLDOWN:-180}              # 시나리오 사이 쿨다운(기본 3분) — 노드 안정화

# ===== 돌릴 시나리오 =====
# SCN_LIST 환경변수(공백구분)를 주면 그걸 사용 (단어1개 시나리오만 — class25는 공백 있어 SCN_LIST 불가).
# 예: SCN_LIST="burst500 burst800 burst1000 burst1200 burst1500" bash campaign.sh
if [ -n "${SCN_LIST:-}" ]; then
  read -ra SCENARIOS <<< "$SCN_LIST"
else
  SCENARIOS=("burst300" "burst400" "burst500" "class25 300" "class25 450")
fi

cur_count() { python3 "$DIR/count.py" 2>/dev/null || echo -1; }

clean_and_wait() {   # job 정리 + 참가자 ~0 될 때까지 최대 3분
  python3 "$DIR/cleanup.py" 2>/dev/null || true
  for _ in $(seq 1 18); do
    n=$(cur_count); [ "${n:-1}" -ge 0 ] && [ "${n:-1}" -lt 10 ] && { echo "  정리완료 (참가자 $n)"; return 0; }
    sleep 10
  done
  echo "  ⚠ 정리 후에도 참가자 잔존 — 계속 진행"
}

mins_since() { echo $(( ( $(date +%s) - $1 ) / 60 )); }

echo "===== 캠페인 시작 $(date -u '+%Y-%m-%d %H:%M UTC') : ${#SCENARIOS[@]}개 × $((PER_TEST_SEC/60))분 ====="
total_est=$(( ${#SCENARIOS[@]} * (PER_TEST_SEC + 300) / 60 ))
echo "예상 총 소요: 약 ${total_est}분"
i=0
for scn in "${SCENARIOS[@]}"; do
  i=$((i+1))
  tag="$(date -u +%H%M)-$(echo "$scn" | tr ' ' '_')"
  report="$REPORTS/$tag.txt"
  echo ""; echo "########## [$i/${#SCENARIOS[@]}] '$scn'  $(date -u '+%H:%M UTC') ##########"

  echo ">> 사전 정리..."; clean_and_wait

  echo ">> 시작: $scn (${PER_TEST_SEC}초)"
  bash "$DIR/run-loadtest.sh" $scn > "$DIR/last-driver.log" 2>&1 &
  DPID=$!
  start=$(date +%s)
  { echo "##### 리포트: '$scn' #####"; echo "시작(UTC): $(date -u '+%H:%M:%S')  (시각은 measure 출력이 KST)"; echo "PER_TEST=${PER_TEST_SEC}초"; } > "$report"

  # 진행 중 주기 점검
  while kill -0 $DPID 2>/dev/null && [ $(( $(date +%s) - start )) -lt $PER_TEST_SEC ]; do
    sleep "$CHECK_EVERY"
    el=$(( $(date +%s) - start )); [ $el -ge $PER_TEST_SEC ] && break
    { echo ""; echo "----- 경과 $((el/60))분 점검 -----"; python3 "$DIR/measure-loadtest.py" $(( el/60 + 3 )) 2>/dev/null | tail -8; } >> "$report"
    echo "   [$scn] 경과 $((el/60))분, 참가자 $(cur_count)"
  done

  echo ">> 종료 + 정리: $scn"
  kill -INT $DPID 2>/dev/null; sleep 8; clean_and_wait

  # 최종 전구간 리포트
  { echo ""; echo "===== 최종 전구간 ($((PER_TEST_SEC/60))분) ====="; python3 "$DIR/measure-loadtest.py" $(( PER_TEST_SEC/60 + 4 )) 2>/dev/null; echo "종료(UTC): $(date -u '+%H:%M:%S')"; } >> "$report"
  echo ">> 리포트 저장: $report"

  # 다음 시나리오 전 쿨다운 (마지막 시나리오면 생략)
  if [ "$i" -lt "${#SCENARIOS[@]}" ]; then
    echo ">> 쿨다운 ${COOLDOWN}초 (노드 안정화)..."
    sleep "$COOLDOWN"
  fi
done

echo ""; echo "===== 캠페인 완료 $(date -u '+%H:%M UTC') ====="
echo "리포트 목록:"; ls -1 "$REPORTS"
echo ""; echo "각 리포트의 '피크 요약' 만 모아보기:"
for f in "$REPORTS"/*.txt; do echo "### $(basename "$f")"; grep -A6 "피크 요약" "$f" | tail -7; echo; done
