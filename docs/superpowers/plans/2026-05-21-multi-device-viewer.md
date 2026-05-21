# 강의 멀티 디바이스 (Viewer 모드) Implementation Plan

**Spec**: `docs/superpowers/specs/2026-05-21-multi-device-viewer.md`

## Goal
강의 LiveKit room에 같은 계정으로 2 device 동시 입장 허용 (1 publisher + N viewer). publisher 1 device 제약은 유지(LiveKit 정책). viewer는 canPublish:false.

## Architecture
- LiveKit identity 형식: publisher=`userId`, viewer=`userId:viewer-{nonce}`
- mode 결정: token route server-side 자동 결정 (`'auto'` default)
- DwellSession: viewer도 기록, metaJson `{mode}` 분리
- 적용 범위: 강의 only (voice/lounge 제외)

---

## Task 0: Setup
- [ ] 브랜치 생성: `git checkout -b feat/multi-device-viewer`
- [ ] baseline verify: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`

## Task 1: livekit-identity helper

**Files**:
- Create: `apps/web/src/lib/livekit-identity.ts`
- Create: `apps/web/src/lib/__tests__/livekit-identity.test.ts`

- [ ] **Step 1: 테스트 작성**

```ts
// __tests__/livekit-identity.test.ts
import { describe, it, expect } from 'vitest';
import { parseUserId, isViewerIdentity, buildViewerIdentity } from '../livekit-identity';

describe('parseUserId', () => {
  it('publisher identity → userId 그대로', () => {
    expect(parseUserId('user-abc')).toBe('user-abc');
  });
  it('viewer identity → userId 추출', () => {
    expect(parseUserId('user-abc:viewer-xyz123')).toBe('user-abc');
  });
  it('userId가 콜론 포함이어도 첫 :viewer- 기준 split', () => {
    expect(parseUserId('user:weird:viewer-nonce')).toBe('user:weird');
  });
});

describe('isViewerIdentity', () => {
  it('viewer prefix면 true', () => {
    expect(isViewerIdentity('user-abc:viewer-xyz')).toBe(true);
  });
  it('아니면 false', () => {
    expect(isViewerIdentity('user-abc')).toBe(false);
  });
});

describe('buildViewerIdentity', () => {
  it('userId:viewer-{nonce} 생성, nonce는 11자 이상', () => {
    const id = buildViewerIdentity('user-abc');
    expect(id.startsWith('user-abc:viewer-')).toBe(true);
    expect(id.length).toBeGreaterThanOrEqual('user-abc:viewer-'.length + 11);
  });
});
```

- [ ] **Step 2: 구현**

```ts
// livekit-identity.ts
const VIEWER_MARKER = ':viewer-';

export function parseUserId(identity: string): string {
  const idx = identity.indexOf(VIEWER_MARKER);
  return idx === -1 ? identity : identity.slice(0, idx);
}

export function isViewerIdentity(identity: string): boolean {
  return identity.includes(VIEWER_MARKER);
}

export function buildViewerIdentity(userId: string): string {
  // nonce: crypto.randomUUID 4글자 + base36 timestamp — server/client 양쪽 사용 가능
  const nonce = (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return `${userId}${VIEWER_MARKER}${nonce}${Date.now().toString(36)}`;
}
```

- [ ] **Step 3: 테스트 통과 확인**
```bash
cd apps/web && pnpm test --run src/lib/__tests__/livekit-identity.test.ts
```

- [ ] **Step 4: commit**
```
feat(livekit): identity helper (publisher/viewer 구분)
```

---

## Task 2: token route mode 파라미터 + server-side 자동 결정

**Files**: Modify `apps/web/src/app/api/livekit/token/route.ts`

- [ ] **Step 1**: POST body 파싱 — `mode?: 'auto' | 'publisher' | 'viewer'` (default 'auto')
- [ ] **Step 2**: mode='auto'이면 LiveKit `RoomService.listParticipants(roomName)` 호출, 본인 publisher(identity==userId) 활성 시 → viewer 강제
- [ ] **Step 3**: viewer 결정 시 identity = `buildViewerIdentity(userId)`, addGrant에 `canPublish: false, canPublishSources: []`
- [ ] **Step 4**: response에 `mode: 'publisher' | 'viewer'` 필드 추가 (클라가 알 수 있게)
- [ ] **Step 5**: typecheck + commit
```
feat(livekit): token route에 publisher/viewer mode 자동 결정
```

---

## Task 3: webhook syncParticipantDwell — parseUserId + metaJson mode

**Files**: Modify `apps/web/src/app/api/v1/livekit/webhook/route.ts`

- [ ] **Step 1**: import `parseUserId, isViewerIdentity from '@/lib/livekit-identity'`
- [ ] **Step 2**: `syncParticipantDwell`에서 `const userId = parseUserId(event.participant?.identity ?? '')`로 변경 (raw identity 그대로 쓰던 부분 교체)
- [ ] **Step 3**: VIDEO_LECTURE dwell open 시 metaJson에 `{ mode: isViewerIdentity(identity) ? 'viewer' : 'publisher' }` 저장. 기존 Prisma.JsonNull → 객체로 변경
- [ ] **Step 4**: typecheck + commit
```
feat(webhook): viewer dwell 기록 + metaJson mode 분리
```

---

## Task 4: lecture-attendance API mode 응답 추가

**Files**: Modify `apps/web/src/app/api/v1/classes/[classId]/lecture-attendance/route.ts`

- [ ] **Step 1**: select에 `metaJson` 추가
- [ ] **Step 2**: response item에 `mode: 'publisher' | 'viewer'` 추가 (metaJson?.mode || 'publisher' fallback — 기존 row 호환)
- [ ] **Step 3**: typecheck + commit
```
feat(api): lecture-attendance에 mode 필드 추가
```

---

## Task 5: useLiveKit/useVideoConnection mode state + 자동 결정 호출

**Files**: Modify `apps/web/src/features/video/hooks/useLiveKit.ts` (또는 connect 호출처)

- [ ] **Step 1**: token 요청 body에 `mode: requestedMode ?? 'auto'` 추가
- [ ] **Step 2**: 응답에서 `mode` 받아 state 저장 (`currentMode: 'publisher' | 'viewer'`)
- [ ] **Step 3**: connect 함수에 명시 mode 파라미터 추가 (`connect(classId, mode?: 'publisher')`)
- [ ] **Step 4**: typecheck + commit
```
feat(video): useLiveKit mode 자동 결정 + state
```

---

## Task 6: VideoRoom viewer banner + 모드 전환 모달

**Files**: Modify `apps/web/src/features/video/components/VideoRoom.tsx`

- [ ] **Step 1**: useLocalParticipant identity로 isViewer 판단 (또는 useLiveKit currentMode prop으로 받음)
- [ ] **Step 2**: viewer면 화면 상단에 banner mount — "📱 다른 디바이스에서 카메라 사용 중 · 시청 전용 모드" + "[카메라 모드로 전환]" 버튼
- [ ] **Step 3**: 전환 버튼 클릭 → confirm 모달 ("현재 모바일 카메라가 끊깁니다. 전환하시겠습니까?") → onConnect(classId, 'publisher') 호출 + reconnect
- [ ] **Step 4**: cam/mic 컨트롤 버튼 — viewer 모드면 disabled (실제로 token level canPublish:false라 LiveKit이 차단, UI 친화성)
- [ ] **Step 5**: typecheck + 직접 manual smoke (dev에서 mode='viewer' 강제 발급으로 banner 확인)
- [ ] **Step 6**: commit
```
feat(video): viewer banner + publisher 전환 모달
```

---

## Task 7: ParticipantsPanel viewer 분리 표시

**Files**: Modify `apps/web/src/features/video/components/ParticipantsPanel.tsx`

- [ ] **Step 1**: `useParticipants()` 결과를 publisher/viewer로 분류 (`isViewerIdentity`)
- [ ] **Step 2**: 상단 "참가자 (publisher 수)" — viewer 제외
- [ ] **Step 3**: viewer 별도 섹션 (canModerate이거나 본인이면 표시) — "👁 시청 중 (N)"
- [ ] **Step 4**: AbsentMemberRow 로직에서 publisher 입장만 카운트 (parseUserId로 publisher identity 집합 만들어 absent 계산 정확)
- [ ] **Step 5**: typecheck + commit
```
feat(video): ParticipantsPanel viewer 분리 표시
```

---

## Task 8: LectureAttendanceModal mode 뱃지

**Files**: Modify `apps/web/src/features/video/components/LectureAttendanceModal.tsx`

- [ ] **Step 1**: AttendanceItem 인터페이스에 `mode: 'publisher' | 'viewer'` 추가
- [ ] **Step 2**: 각 row에 mode 아이콘 표시 — publisher=📹, viewer=👁
- [ ] **Step 3**: typecheck + commit
```
feat(video): 출입 기록에 publisher/viewer 모드 뱃지
```

---

## Task 9: 운영 검증 + PR

- [ ] **Step 1**: `pnpm verify` (전체 lint + typecheck + test)
- [ ] **Step 2**: dev local에서 2 device 시뮬 시나리오 검증
  - 디바이스 A(브라우저 1): publisher 진입
  - 디바이스 B(브라우저 2 다른 계정 또는 시크릿): 같은 계정으로 진입 → 자동 viewer
  - banner 노출, ParticipantsPanel에 viewer 분리
- [ ] **Step 3**: PR 생성 (또는 main 직접 push, 사용자 결정)
- [ ] **Step 4**: 운영 배포 (사용자 명시 요청 후)

## 검증 기준 (Definition of Done)
- `pnpm verify` exit 0
- Task 1 단위 테스트 12+ 케이스 통과
- 운영 시뮬 시나리오 A/B 통과
- 출입 기록 UI에 viewer mode 뱃지 정상 표시
