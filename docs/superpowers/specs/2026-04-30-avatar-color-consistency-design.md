# 아바타 색상 일관성 정책 — Design

- **작성일**: 2026-04-30
- **작성자**: Claude (재헌 위임 자율 작업)
- **상태**: Approved (브레인스토밍 §1~§4 합의)
- **Tier**: 2 (UI 일관성 / auth·schema·data 변경 없음)

## 1. 문제

프로필 이미지를 설정하지 않은 사용자의 아바타 배경색이 영역별로 달라 보인다. 사용자가 지목한 영역:

1. 사이드바 하단 본인 프로필
2. 채팅 메시지 아바타
3. 사용자 목록(MemberPanel)

코드 조사 결과 더 넓은 범위에 걸친 두 종류의 실제 결함이 있다.

- **결함 A — `NotificationInbox`**: `<Avatar>`에 `userId` prop을 전혀 전달하지 않아 모든 항목이 빈 문자열을 hash → 항상 동일한 색(`bg-red-600`)으로 표시된다.
- **결함 B — `Sidebar UserPanel`**: 세션 로딩 직후 `userId`가 빈 문자열로 들어가 본인 아바타가 잠깐 다른 색으로 깜빡일 수 있다(스켈레톤 분기로 대부분 가려지지만 빈 문자열이 흘러갈 여지가 남아 있음).
- 그 외 7개 호출 지점(Sidebar DM, MessageList, MemberPanel, ChannelMembersModal, UserProfilePopup, UserStatusPopup, ProfileSettingsModal, ParticipantsPanel)은 이미 정책을 준수하나 **컴포넌트 계약이 정책을 강제하지 않아** 미래 회귀 위험이 있다.

## 2. 정책

> **같은 사용자는 어디서나 같은 색을 가진다. userId가 없으면 회색(`bg-zinc-600`)이다.**

- 키: DB `User.id` 한 가지로 고정.
- LiveKit `participant.identity`는 토큰 발급 시 `session.user.id`로 설정되므로 동일하다(`apps/web/src/app/api/livekit/token/route.ts:37` 외 2 파일에서 보장).
- 색 산출: 12색 팔레트(`bg-{red,orange,amber,emerald,teal,cyan,blue,violet,purple,pink,rose,indigo}-600`)에 djb2 해시.
- Falsy userId(빈 문자열·null·undefined): `bg-zinc-600` 고정.

## 3. 접근

**컴포넌트 계약을 정책의 단일 진원지로 만든다.**

- `lib/avatar-color.ts` `getAvatarColor`가 falsy 입력에 회색을 반환하도록 수정.
- `Avatar.tsx` props에서 `userId`를 optional(`string | null | undefined`)로 변경.
- 호출 지점 10곳 일괄 점검 — 실제 결함만 수정, 나머지는 변경 없음(이미 준수).
- ESLint 등 가드레일은 false positive 비용을 감안해 도입하지 않는다. 회귀가 반복되면 그때 보강.

## 4. 변경 사항

### 4.1 `apps/web/src/lib/avatar-color.ts`

```ts
// 정책: 같은 userId = 어디서나 같은 색. userId 없음 = bg-zinc-600.
const FALLBACK_COLOR = 'bg-zinc-600';
const AVATAR_COLORS = [
  'bg-red-600', 'bg-orange-600', 'bg-amber-600', 'bg-emerald-600',
  'bg-teal-600', 'bg-cyan-600', 'bg-blue-600', 'bg-violet-600',
  'bg-purple-600', 'bg-pink-600', 'bg-rose-600', 'bg-indigo-600',
] as const;

export function getAvatarColor(userId: string | null | undefined): string {
  if (!userId) return FALLBACK_COLOR;
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = ((hash << 5) - hash + userId.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]!;
}
```

### 4.2 `apps/web/src/components/ui/Avatar.tsx`

- `AvatarProps.userId`: `string` → `string | null | undefined` (optional).
- JSDoc 한 줄 추가: 앱 전체에서 사용자 아바타는 이 컴포넌트로만 렌더한다.

### 4.3 호출 지점 패치

| 파일:라인 | 작업 |
|---|---|
| `NotificationInbox.tsx:157` | `<Avatar userId={m.userId} ... />` 추가 (mention 항목, API는 이미 `userId` 반환) |
| `NotificationInbox.tsx:189` | `<Avatar userId={n.replyAuthor.id} ... />` 추가 |
| `Sidebar.tsx:497` UserPanel | `userId={userId}` → `userId={userId || undefined}` (빈 문자열 차단) |
| `ParticipantsPanel.tsx:203` | identity == userId 보장 주석 한 줄 추가 |

나머지 6개 호출 지점은 변경 없음.

## 5. Edge case

- **이미지 로드 실패**: `Avatar`의 `imgError` 분기로 colored initial 표시(현재 동작 유지).
- **이름 빈 문자열**: 글자 없는 colored circle. 색은 정책대로 산출. 별도 처리 불필요.
- **봇/시스템 메시지**: `msg.userId`가 가상 ID(`__BOT_*` 등)면 hash로 색 산출. BOT 뱃지가 별도 표시되므로 혼동 없음.
- **삭제된 사용자**: soft delete여도 userId 보존 → 색 안정적.

## 6. 검증

1. **유닛 테스트**: `apps/web/src/lib/__tests__/avatar-color.test.ts`
   - falsy 입력 → `bg-zinc-600`
   - 같은 입력 → 같은 색 (deterministic)
   - 다른 입력 → 분포 확인 (sample 충돌 외)
2. **typecheck**: `pnpm -w typecheck` 통과.
3. **build**: `pnpm -w build` 통과 (web 앱).
4. **런타임 수동 검증**: dev 서버 기동 후 프로필 이미지 미설정 사용자 한 명을 골라 다음 5개 영역에서 같은 색인지 스크린샷 비교.
   - 사이드바 본인 패널, 채팅 메시지, MemberPanel, DM 목록, 알림함(스레드 답글)
5. **재발 방지**: ESLint 규칙 미도입. JSDoc + spec 문서로 충분.

## 7. 비목표

- 12색 팔레트 자체 변경 없음.
- ESLint·CI 가드레일 도입 없음.
- 프로필 이미지 업로드/표시 로직 변경 없음.
