# 부하 테스트 — 작업 상태 / 핸드오프

> 다음 세션에서 "시나리오 만들어 테스트하자" 하면 이 문서로 바로 이어서 진행.
> 최종 갱신: 2026-06-04. 도구·결과·운영법·교훈 전부 여기.

## 1. 한 줄 현황

LiveKit 부하 한계를 lk perf 봇으로 측정. **1노드 실사용 한계 ~500-800명(동시 카메라), 1000명에서 서비스 붕괴(OUT 손실 33%, 대역폭 바운드). 2노드 스케일아웃하면 동일 부하 손실 0%.**

## 2. 측정된 결과 (Notion "부하 테스트 실험" DB에 페이지별 정리)

| 라운드 | 핵심 결과 |
|---|---|
| 점진 램프 (5명방) | 정상상태 810명 여유, CPU 66% |
| 버스트 300/400/500 (1노드) | downlink 손실 임계 540~720 참가자 |
| 캠페인 5종 + 25캡 (1노드) | 25캡 실모델 ~300명(561참가자)부터 손실 3% |
| **분산 2노드** | 1노드서 손실 나던 모든 부하 → 2노드 **손실 0%** (용량 ~2배) |
| **1노드 죽음탐색** | **~1000명 서비스 붕괴(OUT 33%), CPU 74%(미포화) = 대역폭(1.3Gbps/노드) 바운드** |

**핵심 수치 (1노드, 실인원 기준)**: 500명=손실3.6% / 800명=7.5% / 1000명=33%(붕괴).

## 3. 인프라 / 접속

- **봇 4대** (lk perf 생성기, VCN): loadtest-1 `130.162.141.243`(priv 10.0.1.171), loadtest-2 `217.142.146.128`(10.0.1.214), loadtest-3 `132.145.85.248`(10.0.1.212), loadtest-4 `193.122.99.124`(10.0.1.254). agent 포트 8080.
- **봇 capacity**: 봇당 내부 700 (pub+sub), 4대 = 2800. → 5명방 최대 ~311방(burst1555), class25(방51) 최대 ~54방.
- **LiveKit**: livekit-1 `10.0.1.188`, livekit-2 `10.0.1.157`(2노드 테스트 시). 각 16 vCPU. 노드 수는 terraform `livekit_host_count`.
- **시크릿**: `LOADTEST_AGENT_SECRET` (값은 `~/Desktop/campfire/.env.loadtest-secret` 또는 `.env`).
- **실행 위치**: 봇 8080·DB는 **VCN 전용** → 드라이버는 **봇 VM 안에서**(loadtest-1) 실행. `--bots`로 private IP 직접 지정(DB 불필요).
- **Prometheus(공개)**: `https://campfire.likelion.net/prometheus` — 인증 없음, **로컬/어디서나 접근 가능** → 결과 재구성은 여기서.

## 4. 도구 (소스: `infra/loadtest/`, 봇VM 배포: `/tmp/lt/`)

- `ramp.mjs` — 드라이버. `--bots`(DB-free) / `--real-room`(1번방=실제 음성채널) / `--max-sub`(25캡) / keep-alive(nohup 유지).
- `run-loadtest.sh` — 시나리오 래퍼. `bash run-loadtest.sh <시나리오>`. **REALROOM 기본=voice-2022abc1-…(실서비스 체감용 항상 포함).** node PATH 자동 보강.
- `campaign.sh` — 무인 캠페인. `SCN_LIST="..."` env로 시나리오 주입, `PER_TEST_SEC`(테스트당 초), `COOLDOWN`(사이 쿨다운), 자동 정리+리포트(`/tmp/lt/reports/`).
- `measure-loadtest.py [분]` — Prometheus 시계열(IN/OUT 손실·NACK·Q10·CPU·egress). 2노드 대응(참가자 sum, CPU max-node).
- `cleanup.py` — agent API로 4대 job 일괄 DELETE (SSH 불필요).
- `count.py` — 현재 클러스터 참가자 수.

### 가용 시나리오 (run-loadtest.sh)
`smoke`(50) · `burst300/400/500/600/800/1000/1200` · `class25 [목표]`(25구독캡 큰방) · `custom <목표> [방인원] [maxsub] [coarse]`

## 5. 실행법 (요약)

```bash
# (맥) 배포
WT=~/Desktop/campfire/.claude/worktrees/loadtest-ramp/infra/loadtest   # 또는 머지 후 정식 경로
ssh ubuntu@130.162.141.243 'mkdir -p /tmp/lt/lib'
scp "$WT"/*.mjs "$WT"/*.sh "$WT"/*.py ubuntu@130.162.141.243:/tmp/lt/
scp "$WT"/lib/ramp-plan.mjs ubuntu@130.162.141.243:/tmp/lt/lib/

# (봇VM 안) 단일 테스트
export LOADTEST_AGENT_SECRET=<시크릿>
bash /tmp/lt/run-loadtest.sh burst500          # 실제 음성채널 자동 포함

# (봇VM 안) 무인 캠페인 (점증 죽음탐색 예)
SCN_LIST="burst500 burst800 burst1000 burst1200 burst1500" PER_TEST_SEC=900 \
  nohup bash /tmp/lt/campaign.sh > /tmp/lt/campaign.log 2>&1 &

# (어디서나) 측정 — 또는 Claude가 Prometheus로 직접 재구성
python3 /tmp/lt/measure-loadtest.py 20

# (맥, 확실한 정리)
ssh ubuntu@130.162.141.243 'LOADTEST_AGENT_SECRET=<시크릿> python3 /tmp/lt/cleanup.py; pkill -9 -f ramp.mjs'
```

## 6. 새 시나리오 만드는 법

- **간단**: `run-loadtest.sh`의 `case` 문에 한 줄 추가 (예: `burst2000) MAX=2000; COARSE=50 ;;`).
- **즉석**: `custom <목표인원> [방인원] [구독캡] [스텝]` (예: `custom 700 5 999 50`).
- **25캡 변형**: `class25 <목표>` 또는 custom으로 방인원·maxsub 조정.
- **캠페인 묶음**: `SCN_LIST="..."`(공백구분, 단어1개 시나리오만).

## 7. 교훈 / 함정 (반복 회피)

- **긴 명령 줄바꿈 깨짐**: ssh 인라인 긴 명령은 끝이 `& echo`로 끝나게 하거나 **스크립트로**. `< /dev/null` 같은 리다이렉트가 줄끝에 오면 깨짐.
- **node PATH**: nohup/비대화형 ssh엔 node가 PATH에 없음 → `run-loadtest.sh`가 자동 보강(해결됨).
- **keep-alive**: 드라이버 무한대기는 비TTY에서 조기종료 → `setInterval` 추가로 해결(해결됨).
- **시크릿 전파**: 캠페인 launch 시 `export` 누락하면 매 시나리오 즉시 종료(부하0). cleanup은 `LOADTEST_AGENT_SECRET=... python3 cleanup.py`로 인라인이 확실.
- **실인원 ≠ 참가자**: LiveKit 참가자 메트릭은 subscriber-sim 포함 → **실인원 = 참가자 ÷ 1.8(5명방)**. 보고는 실인원 기준.
- **멀티노드 참가자 과대계상**: 2노드에선 sum(participant)이 과대 → **방 수 기준** 분석.
- **OUT vs IN 손실**: OUT(downlink)=실유저 체감/서버. IN(uplink)=봇 생성기 한계(아티팩트). 반드시 구분.
- **봇이 먼저 죽을 수 있음**: class25 큰방은 봇 업로드 부담 큼(IN 손실↑). 5명방은 봇에 가벼움.

## 8. 다음 후보 (열린 항목)

- [ ] **2노드 진짜 상한**: burst1500까지도 2노드 0%였는지 미확인(봇 4대 생성 한계가 먼저일 수 있음 ~burst1555). 봇 증설 시 더 높이.
- [ ] **NIC 대역폭 정밀**: 1노드 1.3Gbps에서 손실 → 정확한 NIC 상한 + 인스턴스 대역폭 스펙 교차.
- [ ] **반복성**: 동일 조건 3회로 피크 손실 분포.
- [ ] **네트워크 임페어먼트**: 실유저 인터넷 손실 1~2% 주입.
- [ ] **3노드** 확장 곡선.

## 9. 코드 위치

- 소스: `infra/loadtest/` (이 worktree / PR #85 / 브랜치 `feature/loadtest-voice-ramp-driver`).
- 설계: `docs/superpowers/specs/2026-06-02-loadtest-voice-ramp-driver-design.md`.
- 기존 Round1 자료: `docs/loadtest-round1-2026-05-21.md`(WIP 커밋 aadd1ad0), `docs/loadtest-handoff-2026-05-20.md`.
