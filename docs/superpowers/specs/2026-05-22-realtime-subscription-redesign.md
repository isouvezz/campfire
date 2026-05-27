# 실시간 구독(소켓 room) 재설계 Spec

> 작성일 2026-05-22. 채팅/DM 새 메시지의 사이드바 unread·하이라이트가 "됐다 안 됐다" 하는
> 구조적 결함을 근본 해결한다. 슬랙/디스코드식 — 클라이언트가 무엇을 열어봤는지와 무관하게,
> 접속해 있으면 내가 멤버인 모든 채널·DM의 새 메시지가 실시간 반영된다.

## 1. 문제 (구조적 결함)

현재 실시간 메시지 전달은 **클라이언트가 해당 채널 socket room(`channel:${id}`)에 join했는지**에 의존한다. join은 클라이언트 주도 이벤트(`socket-join-channels` → `chat:channels:join-batch`, 채널 열 때 `chat:channel:join`)로만 일어난다.

결과:
- **채널**: join 보강이 3중(init + 클래스전환 + 채널 오픈)이라 대체로 되지만 reconnect·타이밍에 따라 간헐 실패.
- **DM**: 보강이 init 1회뿐 → 거의 항상 실시간 실패 (새로고침해야 unread 복원).
- 재연결(reconnect) 후 현재 열려있지 않은 채널·DM은 재join 경로가 없거나 불안정.

→ "정상 동작 조건을 알 수 없는" race. join 보강 추가는 race를 줄일 뿐 제거하지 못하는 **땜질**.

## 2. 목표 동작 (예측 가능, 슬랙/디스코드 기준)

- 사용자가 접속(소켓 연결)해 있으면, **내가 접근 가능한 모든 채널 + 참여 중인 모든 DM**에 새 메시지가 오면 사이드바 unread 카운트가 증가하고 하이라이트된다.
- 단, **현재 보고 있는 채널**은 unread 증가 제외(즉시 읽음).
- 채널을 과거에 열어본 적 있는지, 탭 전환, **재연결과 무관**하게 항상 동작.
- 새 채널 생성·DM 시작·권한 부여 즉시 그 채널도 실시간 대상이 된다.
- 채널 삭제·권한 회수·강퇴 시 더 이상 알림 받지 않는다.

## 3. 근본 원인과 해결 원칙

**원인**: room 구독을 클라이언트가 주도 → 신뢰 불가.

**원칙**: room 구독을 **서버가 주도**한다. 서버는 "누가 어떤 채널의 멤버인지"를 권위 있게 알고 있으므로, 소켓 연결 시점에 그 사용자의 모든 접근 채널·DM room에 직접 `socket.join` 시킨다. 클라이언트는 무엇을 구독할지 결정하지 않는다.

이미 존재하는 자산:
- 연결 시 `user:${userId}` room 자동 join (`server.ts:142`).
- 접근 채널 판정 로직 `canAccessChannelContent` + enrollment 조회 (chat-handler batch에 구현됨).
- 동적 알림 이벤트: `channel:created`/`channel:deleted`(멤버 user room fanout, `chat-handler.ts:592-621`), `dm:created`(`:573`), `channel:typeChanged`, `channel:member:added` 등.

## 4. 설계

### D1. 연결 시 서버 주도 auto-join
소켓 인증 직후(`server.ts` connection 핸들러), 그 사용자의 구독 대상 room을 서버가 계산해 일괄 join:
- **채널**: 사용자 enrollment의 모든 클래스에서 `type != 'DM'` 채널 조회 → `canAccessChannelContent`로 필터(비공개·그룹 케이스 정확히) → 통과분 `socket.join('channel:'+id)`.
- **DM**: `type='DM' AND name contains userId` 조회 → `socket.join`.
- 기존 `user:${userId}` join은 유지.
- 이 로직은 chat-handler의 batch join 권한 판정(`:128-167`)을 공통 함수로 추출해 재사용.

reconnect는 새 connection이므로 **자동으로 전 구독 재join** → "됐다 안 됐다" 근절.

### D2. 동적 join/leave (연결 중 변화)
서버가 멤버십 변화를 room에 반영. 클라가 emit하는 relay 이벤트 처리 시점에 서버가 join/leave도 수행:
- **채널 생성** (`channel:created` relay): 대상 멤버의 **현재 연결된 소켓**을 그 채널 room에 join. (Socket.io: `io.in('user:'+memberId).socketsJoin('channel:'+channelId)`)
- **채널 삭제** (`channel:deleted`): `io.in('channel:'+id).socketsLeave(...)` 또는 멤버 소켓 leave.
- **DM 생성** (`dm:created`): 양 참여자 소켓을 DM channel room에 join.
- **권한 변경/멤버 추가·제거** (`channel:member:added`, `channel:typeChanged`, 비공개↔공개, 강퇴): 영향받는 사용자 소켓의 해당 room join/leave 재평가.
- 멱등 보장 — 이미 join/leave된 상태면 no-op.

### D3. 클라이언트 구독 코드 제거 — ⚠️ 후속 spec으로 분리 (이번 구현 범위 제외)
> `chat:channels:join-batch`·`chat:channel:join`은 room 구독뿐 아니라 **dwell·activity-session open도 트리거**한다. 클라 join 코드를 지금 제거하면 출석·활동시간 집계가 회귀한다. dwell/activity 책임을 명확한 경로로 분리한 뒤 별도 spec에서 청소한다. **이번 구현은 D1·D2(서버 auto-join)만으로 버그를 해결**하고, 기존 클라 join 코드는 그대로 둔다(auto-join과 멱등 중복, 무해).
- (후속) `socket-join-channels` 커스텀 이벤트 + `chat:channels:join-batch` emit 제거 — 서버가 알아서 함.
- `useMessages`의 `chat:channel:join`/`leave` emit: 활성 채널 표시(typing 등)에만 필요하면 최소 유지, room 구독 목적이면 제거. (typing은 채널 room 기반이므로 활성 채널 join은 유지 검토 — 단 구독은 서버 auto-join이 보장하므로 unread엔 영향 없음.)
- 클라의 `chat:message:received` 수신 → unread 증가 로직(`useUnreadCounts`)은 그대로. 이제 모든 구독 채널에서 안정적으로 이벤트가 도달한다.

### D5. unread를 클래스 스코프에서 분리 (전역)
`useUnreadCounts`가 `classId`에 묶여 글로벌 DM 화면(`classId=null`)에선 fetch 안 함 + 클래스 전환 시 카운트 전체 교체로 리셋됨. → 전역 unread API(`/api/v1/unread`, 모든 접근 채널 + DM)로 1회 fetch하고 classId 의존 제거. 실시간 증가·표시는 그대로. **unread 표시 레이어만 — dwell/activity 무관.** auto-join(D1·D2)이 "실시간 도착"을, D5가 "모든 화면에서 유지"를 담당해 함께 슬랙/디스코드 동작 완성.

### D4. 메시지 broadcast 유지
서버의 `socket.to('channel:'+id).emit('chat:message:received', ...)` 구조는 **변경 없음**. join이 신뢰성 있어지면 기존 broadcast가 모든 멤버에게 정확히 도달한다. (membership fanout으로 바꾸는 대안은 매 메시지 멤버 조회 비용이 크므로 채택 안 함 — auto-join + 기존 room broadcast가 더 효율적.)

## 5. 비목표
- 메시지 본문 전달 방식 변경 (현행 channel room broadcast 유지).
- 푸시 알림·이메일 등 오프라인 알림 (별개).
- unread 카운트 계산 로직·API 변경 (이미 정상).

## 6. 엣지 케이스 / 검증

- **reconnect**: 끊겼다 재연결 시 모든 구독 자동 복원 (connection 재실행).
- **다중 탭**: 각 탭이 독립 소켓 → 각자 auto-join. 한 탭에서 채널 생성해도 다른 탭 소켓도 user room 통해 join.
- **권한 회수 중 메시지**: leave 후 도착한 메시지는 안 받음 (정상).
- **대량 채널**: 클래스당 50~100채널 × 멤버. 연결 시 join 비용 — Redis adapter에서 room join은 가벼우나, 채널 수가 매우 많으면 연결 시 N join 지연 측정 필요(목표: 연결 후 1s 내 구독 완료).
- **검증 시나리오 (수동, 2 계정/2 탭 필수)**:
  1. A·B 두 계정. B가 채널 X를 한 번도 안 열어본 상태에서 A가 X에 메시지 → B 사이드바 unread 즉시 +1.
  2. B가 DM 화면을 안 열어본 상태에서 A가 B에게 DM → B DM unread 즉시 +1·하이라이트.
  3. B의 소켓 reconnect(네트워크 끊김/탭 백그라운드) 후 A가 메시지 → B unread 갱신.
  4. A가 새 채널 생성 → B(멤버) 즉시 그 채널에 메시지 받으면 unread.
  5. 현재 보고 있는 채널은 unread 증가 안 함.

## 7. Definition of Done
- 위 검증 시나리오 1~5 모두 통과 (수동, 2 계정).
- 클라이언트 join 보강 코드 제거 후에도 실시간 정상.
- reconnect 후 구독 자동 복원 확인.
- `pnpm verify` exit 0.
- 연결 시 auto-join 지연이 체감되지 않음 (대량 채널 클래스에서 측정).
