# 버스트 부하 테스트 런북 (혼자 돌리기용)

> 목표: 동시입장 버스트 시나리오를 혼자 돌리고 결과를 뽑는다.
> 도구: `ramp.mjs`(드라이버) + `run-loadtest.sh`(실행 래퍼) + `measure-loadtest.py`(측정).

## 0. 사전 준비 (1회)

### 봇 VM에 파일 올리기 (네 맥에서)
```
WT=/Users/likelion/Desktop/campfire/.claude/worktrees/loadtest-ramp/infra/loadtest
ssh ubuntu@130.162.141.243 'mkdir -p /tmp/lt/lib'
scp "$WT"/ramp.mjs "$WT"/run-loadtest.sh "$WT"/measure-loadtest.py "$WT"/cleanup.py "$WT"/count.py "$WT"/campaign.sh ubuntu@130.162.141.243:/tmp/lt/
scp "$WT/lib/ramp-plan.mjs" ubuntu@130.162.141.243:/tmp/lt/lib/
```

### 시크릿 (봇 VM 접속 후 1회, 세션마다)
```
ssh ubuntu@130.162.141.243
export LOADTEST_AGENT_SECRET=3355635177c7998e8320233d803b1478d0b01260cb7f3e59
```

## ★ 무인 캠페인 (자동 — 각 1시간 + 리포트 자동) ★

여러 시나리오를 **각 1시간씩 자동으로** 돌리고 정리·측정·리포트까지 한 번에:

```
ssh ubuntu@130.162.141.243
export LOADTEST_AGENT_SECRET=3355635177c7998e8320233d803b1478d0b01260cb7f3e59
nohup bash /tmp/lt/campaign.sh > /tmp/lt/campaign.log 2>&1 &
tail -f /tmp/lt/campaign.log      # 진행 보기 (Ctrl-C로 보기만 종료, 캠페인은 계속)
```

- 기본 시나리오: `burst300 → burst400 → burst500 → class25 300 → class25 450` (각 1시간 = 총 ~5시간)
- 편집: `campaign.sh` 상단 `SCENARIOS=(...)` 배열. 재현성 보려면 `burst400` 여러 번 추가.
- **빠른 점검**(파이프라인 동작 확인)은 1시간 대신 5분씩: `PER_TEST_SEC=300 nohup bash /tmp/lt/campaign.sh ...`
- 각 테스트: **사전정리 → 1시간 부하 → 15분마다 점검 → 종료·정리 → 전구간 리포트** 자동.
- 리포트: `/tmp/lt/reports/<시각>-<시나리오>.txt` (시계열 + 피크 요약).
- 캠페인 통째 중단: `pkill -f campaign.sh` 후 `python3 /tmp/lt/cleanup.py`.

### 리포트 회수 (네 맥에서)
```
scp -r ubuntu@130.162.141.243:/tmp/lt/reports ~/Desktop/loadtest-reports
```
각 파일 맨 아래 **"피크 요약"** 이 핵심 (OUT손실 피크 = 실유저 체감).

> ⚠️ 캠페인은 프로덕션 LiveKit에 N시간 연속 부하. cls-loadtest 전용이라 안전하지만, **저트래픽 시간(휴일/심야)에** 돌리고 끝나면 reports 확인. 정리 실패 대비 각 job은 `--duration-sec` 만료로도 자동 종료.

---

## 1. 수동 실행 (봇 VM) — 개별 테스트용

한 줄이면 끝 (라인 깨짐 없음):
```
bash /tmp/lt/run-loadtest.sh burst400
```

| 명령 | 시나리오 |
|---|---|
| `bash /tmp/lt/run-loadtest.sh smoke` | 50명 동작 확인 |
| `... burst300` / `burst400` / `burst500` / `burst600` | 5명방 버스트(인당 구독4) |
| `... class25 400` | **25구독캡 큰방 모델**(방26명·구독25), 목표 400명 |
| `... custom 350 5 999 25` | 직접: 목표350·방5명·구독캡999·스텝25명 |

실제 룸 체감까지 하려면 실행 전에:
```
export REALROOM="voice-2022abc1-1e7f-4f69-a23a-d97dd8756143"
```
→ 1번 방이 그 URL 룸이 됨. (`https://campfire.likelion.net/c/cls-loadtest-3/chat/2022abc1-1e7f-4f69-a23a-d97dd8756143` 입장해 체감)

## 2. 측정 (다른 창 / 맥에서 — 인터넷만 되면 됨)

```
python3 /tmp/lt/measure-loadtest.py 15      # 최근 15분 시계열
```
출력: 시각별 참가자 / **IN·OUT 손실 p95** / NACK / Quality p10 / CPU / egress + 피크 요약.

**⚠️ 측정은 입장 직후만 보지 말고 유지 구간까지 충분히 (테스트 끝나고 `measure ... 20` 으로 전구간) — 유지 중 반복 스파이크가 진짜 신호.**

## 3. 결과 읽는 법

| 지표 | 의미 |
|---|---|
| **OUT(downlink) 손실 p95** | **실유저 체감 손실.** 0~1% 안정 / 3%+ 반복이면 망 나쁜 사용자 버벅 |
| IN(uplink) 손실 | 높으면(>2%) **봇 생성기 한계 = 측정 아티팩트** (서버 아님) |
| Quality p10 | <4 = 위험(Round 1 기준). worst 10% 품질 |
| NACK/s | 손실과 동반. 전체 패킷 대비 비율로 (>1% 주의) |
| CPU% | per-node 패널은 코어당100%(16코어=1600%). 70%(1120%)부터 주의 |

## 4. 정리 (필수!)

테스트 끝나면 **반드시** 정리 (안 하면 봇이 `--duration-sec`까지 계속 부하):
- 1순위: 드라이버 터미널 `Ctrl-C` → `정리 완료` 확인
- 안 먹으면 **네 맥에서**(봇VM 아님):
```
for ip in 130.162.141.243 217.142.146.128 132.145.85.248 193.122.99.124; do ssh -o StrictHostKeyChecking=no ubuntu@$ip 'pkill -9 -f "perf load-test"; pkill -9 -f ramp.mjs'; done
```
- 확인: `python3 measure-loadtest.py 5` → 참가자 0

## 5. 추천 실행 순서 (수요일)

각 테스트 사이 **반드시 정리 + 참가자 0 확인** 후 다음.

1. `smoke` → 동작/봇 online 확인
2. **반복성**: `burst400` 을 **3번** (각 ~5분 유지 후 정리) → measure로 OUT손실 피크 3개 비교 (노이즈 확인)
3. **곡선**: `burst300` → `burst500` → `burst600` 각 1회 → OUT손실 피크로 부하-손실 곡선
4. **⭐ 진짜 모델**: `class25 300` → `class25 450` → 25구독캡에서 OUT손실/egress (이게 실수업 한계)
5. (선택) `REALROOM` 켜고 `burst400` → 네가 URL 입장해 실제 체감 vs 수치 대조

## 주의 / 한계 (보고서에 꼭)

- 5명방(sub4)은 실제 25구독캡보다 **인당 ~6배 가벼움** → `class25`가 진짜 워크로드.
- 봇↔서버 **VCN 내부망**(거의 무손실) + lk perf **시뮬 클라이언트** → 실유저 인터넷보다 낙관적(베스트케이스).
- **단일 런은 노이즈** — 같은 조건 3회+ 로 분포 확인 (burst400 3회가 그 목적).
- 봇 4대 내부 capacity = 2,800(pub+sub). 5명방 ~311방까지. `class25`(방51부하)는 ~54방까지.
- 자세한 배경: Notion "부하 테스트 실험" DB / 설계 `docs/superpowers/specs/2026-06-02-loadtest-voice-ramp-driver-design.md`.
