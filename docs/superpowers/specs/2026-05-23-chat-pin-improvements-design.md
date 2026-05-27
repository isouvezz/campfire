# 채팅 핀(고정 메시지) 개선 Spec

> 작성일 2026-05-23. 현재 핀 기능은 이름만 "핀"이고 슬랙/디스코드 핀의 핵심 UX(클릭 점프,
> 패널 내 해제, 고정 상태 가시화, 권한 통제)가 빠져 있다. 본 스펙은 이 5개 결함을 보완해
> 슬랙/디스코드 수준의 "관리형 고정 메시지"로 만든다. **DB 스키마 변경(마이그레이션) 없음** —
> `Message.pinnedAt` 필드는 이미 존재한다.

## 1. 문제 (현행 분석)

- **고정 트리거**: 메시지 호버 툴바의 핀 아이콘 → `pinnedAt` 토글(`pin/route.ts:61`).
- **표시**: 우측 사이드바 "고정된 메시지" 패널 목록(작성자명·날짜·내용).
- **권한**: 채널 접근 권한만 있으면 누구나(학생 포함) 고정·해제 가능.
- **실시간**: `chat:pin:changed` 소켓 브로드캐스트로 패널 자동 갱신은 동작함(유지).

결함:
1. **클릭해도 원본 메시지로 점프 안 됨** — 핀의 본질(중요 메시지로 빠른 이동) 부재. 읽기 전용 북마크 복제 목록에 가까움.
2. **패널에서 직접 고정 해제 불가** — 원본 메시지를 스크롤로 찾아가 토글해야 함.
3. **토글 모호성** — 버튼 1개 토글, 토스트도 "토글되었습니다". 고정/해제 어느 쪽인지 모름. 메시지가 이미 고정됐는지 시각 표시 없음.
4. **권한 무제한** — 클래스당 50~100명에서 학생이 강사 공지 핀을 임의 해제 가능.
5. **빈 상태 안내문 오류** — `PinPanel.tsx:91` "우클릭하여 고정하세요"이나 실제는 호버 툴바 버튼.

## 2. 목표 동작 (슬랙/디스코드 기준)

- 핀 패널에서 항목 클릭 → 해당 채널의 원본 메시지로 스크롤 + 하이라이트(이미 윈도우 밖이면 context 로드).
- 권한자는 패널 항목에서 바로 고정 해제.
- 고정·해제 결과가 토스트로 명확히 구분되고, 타임라인의 고정 메시지는 한눈에 식별(📌 + 툴바 활성색).
- 일반 채널: **강사/보조강사/매니저 + 글로벌 ADMIN**만 고정·해제. 학생은 패널 조회만.
- DM: 참가자 양쪽이 고정·해제(위계 없음).

## 3. 설계 결정 (확정)

- **권한 모델**: 비DM 채널은 management role(`INSTRUCTOR`/`ASSISTANT`/`MANAGER`) 또는 글로벌 `ADMIN`만 토글. DM은 현행 `isDmParticipant` 유지(양쪽 참가자 허용).
- **고정 상태 표시**: 호버 툴바 핀 아이콘 활성색 + 타임라인 메시지에 📌 인라인 마커. → 메시지 목록 API/DTO에 `pinnedAt` 추가 필요(DB 필드 기존재, 마이그레이션 불필요).
- **점프 구현**: 신규 메커니즘 없음. 기존 `onMentionNavigate(channelId, messageId)` → AppShell `setTargetMessageId` → `useMessages` context fetch → `MessageList` 스크롤/하이라이트 경로 재활용.
- **마이그레이션 없음**: "누가 고정했는지"(별도 `pinnedById` 필드)는 스키마 변경이 필요하고 Review Gate 영역이라 본 스펙 범위 제외.

## 4. 설계 (변경 단위)

### D1. 핀 권한 헬퍼 (shared)
신규 순수 함수 `canManagePins(ctx)` — 위계 판정. 비DM 채널 기준.
```ts
// packages/shared/src/permissions/pin-powers.ts
export function canManagePins(role: string | null | undefined, globalRole?: string | null): boolean {
  if (globalRole === 'ADMIN') return true;
  return isManagementRole(role); // INSTRUCTOR/ASSISTANT/MANAGER
}
```
DM은 이 함수를 거치지 않고 `isDmParticipant`로 판정(라우트에서 분기).

### D2. 핀 토글 권한 게이트 (API)
`apps/web/src/app/api/v1/messages/[messageId]/pin/route.ts`:
- DM 채널: 현행 `isDmParticipant` 유지.
- 비DM 채널: 기존 enrollment + `canAccessChannelContent` 확인에 더해, **`canManagePins(enrollment.role, session.user.role)` 가 false면 403** 반환.
- 응답은 기존 `{ data: { action: 'pinned' | 'unpinned' } }` 유지(토스트 분기에 사용).

### D3. 메시지 DTO에 pinnedAt 추가 (API + 프론트 타입)
- 메시지 목록 라우트 + `messages/[messageId]/context` 라우트의 SELECT에 `pinnedAt` 추가, 응답 매핑에 `pinnedAt: m.pinnedAt?.toISOString() ?? null` 포함.
- `useMessages.ts` 의 Message 타입에 `pinnedAt?: string | null` 추가. 소켓 수신 메시지에도 일관 적용.

### D4. 타임라인 고정 표시 + 토글 명확화 (MessageList)
`apps/web/src/features/chat/components/MessageList.tsx`:
- 메시지에 `pinnedAt`이 있으면 작은 📌 인라인 마커 렌더(작성자명 옆 또는 메시지 메타 라인).
- 호버 툴바 핀 버튼: `pinnedAt` 있으면 활성색(orange) + title "고정 해제", 없으면 기본색 + title "고정".
- 토글 POST 응답의 `action`으로 토스트 분기: `pinned` → "메시지를 고정했습니다", `unpinned` → "고정을 해제했습니다".
- **권한 없는 사용자(비management·비DM참가자)에게는 핀 버튼 미표시.** 권한 플래그를 prop으로 받음.

### D5. 핀 패널 점프 + 해제 + 문구 (PinPanel)
`apps/web/src/features/chat/components/PinPanel.tsx`:
- 항목 클릭 → `onJump(messageId)` 콜백 호출 후 패널 닫기. (ChatPanel가 `onMentionNavigate(channelId, messageId)`로 연결)
- 항목에 고정 해제 버튼(권한자에게만 노출) → `POST /messages/{id}/pin` → 소켓 브로드캐스트로 목록 자동 갱신. 낙관적으로 즉시 목록에서 제거해도 됨.
- 빈 상태 문구: "고정된 메시지가 없습니다" 유지 + 보조문구 "메시지에 마우스를 올려 핀 버튼으로 고정하세요"로 수정.
- 항목 헤더: 표시되는 이름이 **작성자**임을 명확히(현 상태 유지하되 혼동 없게). 고정 시각 대신 작성일 표기 유지.

### D6. 배선 (ChatPanel)
`apps/web/src/features/chat/components/ChatPanel.tsx`:
- PinPanel에 `onJump={(msgId) => onMentionNavigate?.(channelId, msgId)}` 전달.
- 권한 플래그(`canManagePins`) 계산해 MessageList·PinPanel에 전달. 현재 채널 enrollment role + 글로벌 role은 ChatPanel/AppShell 컨텍스트에 존재하는 값 활용(없으면 prop 추가).

## 5. 테스트

- **pin route 권한**(vitest): 비DM 채널 — 학생 403, 강사/보조강사/매니저 200, ADMIN 200. DM — 참가자 200, 비참가자 403.
- **`canManagePins`**(vitest): ADMIN globalRole true, INSTRUCTOR/ASSISTANT/MANAGER true, STUDENT false, null false.
- **메시지 DTO**: 목록/context 응답에 `pinnedAt` 포함(고정 메시지 not null, 일반 null) 검증.
- **PinPanel**(컴포넌트 테스트, 기존 패턴 확인 후): 항목 클릭 시 `onJump(messageId)` 호출, 권한 false면 해제 버튼 미렌더.
- **MessageList**: `pinnedAt` 있는 메시지에 📌/활성색 렌더, 권한 false면 핀 버튼 미렌더(스냅샷 또는 쿼리).

## 6. 비범위 (YAGNI)

- "누가 고정했는지" 표시 / 고정 시스템 메시지 — `pinnedById` 마이그레이션 필요(Review Gate). 제외.
- 핀 개수 상한, 핀 정렬 커스터마이즈, 핀 알림 — 요청 범위 아님.
- 실시간 핀 동기화 인프라 — 이미 `chat:pin:changed`로 동작. 변경 없음.

## 7. 영향 / 주의

- 금지 영역 미수정: Prisma 마이그레이션 없음, Socket.io room/event 핸들러 변경 없음(기존 `chat:pin:changed` 그대로).
- 권한 강화로 기존에 학생이 고정해 둔 핀은 유지되나, 학생은 더 이상 해제 불가 → 의도된 동작.
- 활동/체류 데이터(dwell/activity)와 무관 — 영향 없음.
