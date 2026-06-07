# 강의 자동 재접속 (Lecture Auto-Rejoin) 설계 — 2026-06-07

## 문제

배포(또는 새로고침)가 강의 진행 중 발생하면, Next.js buildId 스큐로 다음 내비게이션이 **풀 하드 리로드**가 되어 `(app)` 레이아웃+AppShell이 remount되고, `useLiveKit` state에 있던 강의 연결이 통째로 사라진다(LiveKit CLIENT_INITIATED disconnect). 배포 중이면 100% 재현. (근본원인 조사 결과 — `react` 에러 0건/디스커넥트 reason=1로 확정)

## 목표

페이지가 리로드되어도(배포/새로고침/슬립 복귀 후 첫 내비) **강의에 자동으로 다시 입장**해, 사용자 체감상 강의가 끊기지 않게 한다. 하드 리로드 자체를 막는 게 아니라(클라가 새 버전을 받는 건 정상), 리로드 후 강의 연결을 **회복**한다.

## 핵심 메커니즘

`useLiveKit.connect(classId, 'auto')` 한 번이면 토큰 재발급 + publisher/viewer 자동판정(서버가 deviceId로 결정)까지 끝난다. 토큰/roomName/serverUrl/deviceId는 별도 복원 불필요. 따라서 재접속 = "리로드 후 적절한 시점에 `connectLectureWithGuard(classId, 'auto')`를 1회 호출".

문제는 "리로드 직전에 강의에 있었다"는 신호가 메모리 state라 리로드로 사라진다는 것 → **세션 마커**(탭별 영속)를 둔다.

## 컴포넌트

### 1. 마커 라이브러리 — `apps/web/src/features/video/lecture-rejoin.ts` (신규)
`@/lib/storage`의 `safeSessionStorage`(탭별, 새로고침 생존, 탭 닫으면 소멸) 사용. localStorage 직접접근 금지 규칙 준수.

```
interface RejoinMarker { classId: string; cameraEnabled: boolean; ts: number }
const KEY = 'campfire:lecture-rejoin:v1';
const TTL_MS = 5 * 60_000;  // 5분 — 배포/리로드 윈도우보다 충분히 길고, 좀비 마커 차단
saveRejoinMarker(classId, cameraEnabled): void   // ts=now 직렬화 저장
readRejoinMarker(): RejoinMarker | null          // 파싱 실패·TTL 초과 시 null(+자동 삭제)
clearRejoinMarker(): void
```
순수 로직(스토리지 래퍼만 의존) → 단위 테스트 대상.

### 2. 자동 재접속 훅 — `apps/web/src/features/video/hooks/useLectureAutoRejoin.ts` (신규)
AppShell이 1회 호출. 입력: `{ connection, isConnecting, error, selectedClassId, lastDisconnectReason, connectLecture }`. (`connectLecture = (classId) => connectLectureWithGuard(classId, 'auto')`)

책임(effect들):
- **마커 유지**: `connection`이 non-null이 되면 마커 저장(classId = roomName(`class-…`)에서 추출 ?? selectedClassId, cameraEnabled = `useCameraStore.getState().userEnabled`). 강의 중 카메라 토글 시 마커 갱신(camera store 구독).
- **마커 삭제**: `connection`이 non-null→null 전이 시, `lastDisconnectReason !== 'lost'`(= 명시퇴장 undefined 또는 'ended')면 삭제. ('lost'는 유지)
- **마운트 1회 재접속**: `ranOnceRef`로 1회. 조건 `connection===null && marker=readRejoinMarker() && marker.classId === selectedClassId`. 충족 시 `setUserEnabled(marker.cameraEnabled)` → `connectLecture(marker.classId)`. (route classId가 곧 stamp classId라 출석 정확)
- **실패 정리**: 재접속 시도 후 `isConnecting` false인데 `connection`이 여전히 null + `error` 있으면(닫힌강의 403 등) 마커 삭제.

### 3. AppShell 배선 — `apps/web/src/components/layout/AppShell.tsx` (수정 최소)
`livekit`/`connectLectureWithGuard` 정의 이후 `useLectureAutoRejoin({...})` 1줄 추가. 그 외 변경 없음.

## 안전장치 ↔ 사용자 플로우

| 플로우 | 처리 |
|---|---|
| 강의 풀스크린/PiP 중 리로드(같은 클래스) | marker.classId===selectedClassId → 재접속 (route가 video면 full, chat이면 pip) |
| 카메라 OFF 유지 | marker.cameraEnabled 저장·토글동기화·복원, 폴백 OFF |
| 명시 퇴장 / 강사 종료 후 리로드 | reason undefined/'ended' → 마커삭제 → 재접속 안함 |
| 닫힌 강의로 재접속 시도 | 토큰 403 → 마커삭제, ranOnce로 루프 차단 |
| 멀티탭(다른 탭만 리로드) | sessionStorage 탭별 → 그 탭만 재접속, 타 탭 무영향(DUPLICATE_IDENTITY 회피) |
| 탭 닫고 재오픈 | sessionStorage 소멸 → 재접속 안함 |
| 다른 클래스 보던 중 리로드 | marker.classId≠selectedClassId → skip(출석 오귀속 방지) |
| 음성채널 중 리로드 | 강의 마커 없음 → 강의 재접속 안함 |
| 음성 동시참여 충돌 | connectLectureWithGuard 경유 → 단일컨텍스트 가드 유지 |
| 좀비 마커(오래됨) | TTL 5분 초과 시 무효 |

## 비범위 / 사전존재 리스크
- **단독 모더레이터 리로드 → last-publisher-leave 웹훅이 강의 종료**: 서버 측 별도 사안. 본 기능은 그 경우 403으로 안전 포기만. (서버 empty-room 유예/모더레이터 재접속 윈도우는 후속 과제)
- 'lost'(네트워크) 발생 시 **인-플레이스 자동 재연결**은 비범위(마커는 유지하되 리로드 시에만 재접속). 리로드 없는 mid-session 'lost'는 기존 프리조인 배너로 수동 재입장.
- 하드 내비게이션 자체 억제(RSC 폴백 차단)는 비범위 — 회복 전략으로 갈음.

## 검증
- `lecture-rejoin.test.ts`: 저장/읽기/TTL초과/파싱실패/삭제 단위 테스트.
- `pnpm verify` green.
- 적대 리뷰: 위 플로우 매트릭스 전수 + 출석 오귀속·프라이버시·멀티탭·루프 회귀 점검.
