# 활동 데이터 신뢰도 개선 Spec

> 작성일 2026-05-22. 클래스 활동 리포트·대시보드·멤버 상세·admin 모니터링에 표시되는
> 사용자 행동 데이터의 신뢰도가 낮다는 문제 제기에 따른 전면 감사 결과와 개선 설계.

## 1. 배경

캠프파이어의 핵심 가치 중 하나는 "사용자 행동을 로그·세션으로 쌓아 관리자(강사)에게 정리해 보여주는 것"이다. 그러나 현재 같은 지표(예: 채널 체류 시간)가 화면마다 다른 값으로 표시되고, 일부 수치(활동 시간·출석·DM·인기 채널)가 부풀려지거나 누락되어 데이터를 신뢰하기 어렵다.

선행 수정(PR #282)으로 활동 리포트의 DM 전역 합산·인기 채널 부분합 두 건은 해결했으나, 같은 구조적 결함이 다른 경로에 다수 잔존함이 감사로 확인되었다.

## 2. 근본 원인 (감사 결과)

### RC1. 동일 행동의 중복 기록 (이중·삼중 추적)
채팅 채널 진입 한 번이 세 테이블에 동시 기록된다:
- `ActivitySession` — 클래스 단위 ref-count 체류 세션 (`activity-session.ts`)
- `DwellSession(type='CHAT_CHANNEL')` — type별 dwell (`dwell-session.ts`)
- `ChannelDwellSession` — 채널 단위 체류 (TEXT/ANN 전용, `channel-dwell-session.ts`)

화면마다 읽는 테이블이 다르다:
- 리포트 인기채널·topChannels·대시보드 → `dwell_sessions`
- 멤버 상세 채널·"오늘 채널" → `channel_dwell_sessions`
- 리포트 활동시간(activityMs)·출석 → `activity_sessions`

→ 같은 "채널 체류 시간"이 화면마다 다른 소스·다른 open 처리로 계산되어 **구조적으로 불일치**.

### RC2. cleanup 비대칭 + open 세션 NOW 보간
모든 집계가 열린 세션을 `COALESCE(ended_at, NOW())`로 현재까지 보간한다. 그런데 orphan(미종료) 세션 cleanup cron이:
- `DwellSession` → startup + **5분 cron** (`server.ts`, type별 6~24h cap)
- `ActivitySession`·`ChannelDwellSession` → **startup 1회만**

→ 브라우저 강제종료·소켓 누락으로 안 닫힌 세션이 재시작 전까지 무한 누적되며, NOW 보간과 결합해 활동시간·출석·채널 체류가 계속 부풀어 오른다. (PR #282에서 고친 DM 버그와 동일 구조가 `ActivitySession`엔 무방비)

### RC3. 파생 지표를 출처가 다른 값의 뺄셈으로 역산
`buildTypeRows`(MonitoringChannelPopularity.tsx)가 채팅 채널 시간을
`activityMs − voiceDurationSec − loungeDurationSec − videoMs`로 계산한다.
네 값의 출처가 모두 다른 테이블(activity_sessions / dwell / dwell / audit_logs)이라 뺄셈 결과가 음수→0 clamp되거나 과대·과소.
**정작 `dwell_sessions`의 `CHAT_CHANNEL` 직접 집계값은 API 내부에서 계산되는데 응답에 싣지 않고 버린다.**

## 3. 그 외 확인된 이슈

| ID | 이슈 | 위치 | 영향 |
|----|------|------|------|
| I1 | 대시보드 히트맵/시계열이 동시 dwell type을 무필터 SUM | dashboard/route.ts:89-113 | 음성+채팅 동시 시 같은 1분이 2배 |
| I2 | `topChannels` 멤버별 top3 부분합 → 멤버상세 전수와 불일치 | report/route.ts:159-182 | 멤버 표시 채널시간 불일치 |
| I3 | batch join이 idempotency 검사 생략하고 직접 create | chat-handler.ts:179-194 | 중복 orphan 세션 |
| I4 | `attendance` 테이블 write 경로(클라이언트 호출) 없음 — dead path | attendance/* | 신뢰하면 빈/stale 값 |
| I5 | video 시간 이중 소스: audit_logs(4h cap) vs dwell VIDEO_LECTURE(8h cap) | report/route.ts:124,149 | 두 video 지표 불일치 |
| I6 | 단위 혼재: 한 응답에 ms(activityMs)·sec(voiceDurationSec)·ms(topChannels) | contracts + charts | 차트 변환 휴먼에러 |
| I7 | 멀티탭 클래스 이동 시 refCount 무시하고 close | activity-session.ts:100 | 다른 클래스 체류 끊김(과소) |

## 4. 목표 / 비목표

**목표**
- 같은 지표는 화면 어디서나 동일 값 (단일 소스·단일 집계 규칙).
- 미종료 세션이 무한 누적되어 수치를 부풀리지 않음.
- 파생 지표를 출처가 일관된 직접 집계로 산출.
- 단위·스코프 규칙 명문화.

**비목표**
- 과거에 이미 부풀려져 저장된 row의 소급 보정 (PoC 단계 — 신규 집계 정확성 우선, 필요 시 별도 백필).
- 새로운 분석 지표 추가 (기존 지표 신뢰도 회복에 한정).
- DM을 리포트에 다시 포함 (PR #282 결정 유지 — DM은 클래스 무관 전역이라 제외).

## 5. 설계 결정

### D1. 채널 체류 단일 소스 → `DwellSession`으로 일원화 (`ChannelDwellSession` 폐기)

**선택**: 채널 체류 시간의 단일 소스를 `DwellSession`(type='CHAT_CHANNEL' / 'VOICE_CHANNEL')으로 통일하고, `ChannelDwellSession` 기록·조회를 단계적으로 제거한다.

**근거**:
- `DwellSession`은 CHAT_CHANNEL + VOICE_CHANNEL + LOUNGE + VIDEO_LECTURE를 통합 관리하고, type별 차등 cleanup·트랜잭션 idempotency가 이미 잘 구현됨.
- `ChannelDwellSession`은 TEXT/ANN 채널만 기록(VOICE 누락)하고 cleanup이 startup뿐이라 약함. 인기 채널은 CHAT+VOICE 둘 다 필요하므로 ChannelDwellSession만으로는 불충분.
- 멤버 상세·"오늘 채널"을 `DwellSession`(targetId=channelId) 기반으로 옮기면 리포트와 같은 소스가 되어 RC1 해소.

**Trade-off / 대안**:
- (대안) `ChannelDwellSession`을 단일 소스로 하고 VOICE도 거기 기록 + cleanup cron 추가 — 그러나 LOUNGE/VIDEO_LECTURE는 채널이 아니라 별도 테이블이 또 필요해져 통합도가 낮음. 기각.
- DwellSession.targetId는 FK가 아니라 string이므로, 채널명 조인은 현재 report route처럼 별도 lookup으로 처리(이미 구현됨).

### D2. cleanup을 모든 세션 테이블에 주기 cron으로 통일
`ActivitySession`·(잔존 기간의)`ChannelDwellSession`에도 `DwellSession`과 동일한 주기 cron cleanup을 추가한다. cap 기준은 각 세션 의미에 맞게(클래스 체류 24h 등).

### D3. 파생 지표는 직접 집계
`CHAT_CHANNEL` 시간은 역산하지 않고 `dwell_sessions type='CHAT_CHANNEL'` 합을 API 응답(`chatChannelDurationSec`)으로 직접 제공. `buildTypeRows`는 이 값을 그대로 사용.

### D4. 단위 규칙 명문화
집계 API 응답의 시간 단위는 **밀리초(ms) 단일**로 통일하고 필드명에 `Ms` 접미사. (현재 sec/ms 혼재 → ms 표준). 프론트 변환은 표시 직전 한 곳에서만.

### D5. 대시보드 동시 type 중복 제거
히트맵/시계열의 "활동 시간"은 동시 다중 type 합산이 아니라 **`ActivitySession`(클래스 단위 단일 세션)** 기반으로 산출하거나, dwell을 쓰되 wall-clock 겹침을 제거(타입 우선순위 1개만 카운트). → 구현 난이도 따라 plan에서 택1.

### D6. dead path 정리
`attendance` 테이블·라우트는 출석이 `activity_sessions`에서 derive되므로 제거하거나, 유지 시 "미사용" 명시. plan에서 제거 범위 확정.

## 6. 범위 (우선순위)

**P0 — 신뢰도 직격, 작은 변경/큰 효과**
- D2: ActivitySession·ChannelDwellSession 주기 cron cleanup 추가
- D3: 채팅 시간 직접 집계 (역산 제거)

**P1 — 화면 간 정합성**
- D1: 채널 체류 단일 소스화 (멤버상세·오늘채널을 DwellSession 기반으로, ChannelDwellSession 기록 제거)
- D5: 대시보드 동시 type 중복 제거
- I2: topChannels도 전수 기반 정합

**P2 — 방어·정리**
- D4: 단위 ms 표준화
- I3: batch join idempotency
- I5: video 이중 소스 일원화
- D6: attendance dead path 정리
- I7: 멀티탭 refCount 처리

## 7. 검증 기준 (Definition of Done)

- 같은 멤버·같은 채널의 체류 시간이 리포트·멤버상세·오늘채널에서 동일.
- 24h 이상 미종료 세션이 모든 집계에서 cap 적용 (orphan 누적 시뮬레이션으로 확인).
- 채팅 시간이 음수 clamp 없이 dwell 직접 집계와 일치.
- `pnpm verify` exit 0 + 활동 리포트/대시보드 영역 테스트 통과.
- 단위 변환은 표시 레이어 1곳에 집중 (응답은 ms 단일).
