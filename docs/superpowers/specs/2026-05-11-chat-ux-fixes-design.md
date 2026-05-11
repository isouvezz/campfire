# Spec: 채팅 UX fixes 6건 (4 PR)

- **Date**: 2026-05-11
- **Status**: Approved (브레인스토밍 합의)
- **Owner**: AI 에이전트 (Claude)
- **Reviewers**: 재헌
- **병렬 작업**: 다른 세션과 동시 진행 가능. PR 단위 파일 분산.

## 1. Why

운영 사용 중 채팅 영역 6개 결함 발견 — `@all` 멘션 부재, 헤더 디자인, DM 사이드바, 줄바꿈 렌더.

## 2. PR 단위

| PR | 작업 # | 주요 파일 | 병렬 충돌 위험 |
| --- | --- | --- | --- |
| **A** | `@all` 멘션 (#1) | `ChatInput.tsx`, `socket/chat-handler.ts`, 새 fanout | 낮음 |
| **B** | 채널 헤더 (#2 툴팁 + #3 즐겨찾기) | `ChatPanel.tsx` (line 180~260) | 중간 |
| **C** | 사이드바 DM (#4 디자인 + #5 정렬) | `Sidebar.tsx` (line 333~380) | 낮음 |
| **D** | 줄바꿈 렌더 fix (#6) | `MarkdownContent.tsx` | 낮음 |

## 3. PR A — `@all` 멘션

### 정책
- **누구나 사용 가능** (사용자 결정: A 옵션)
- 채널의 모든 enrolled 멤버에게 알림 (본인 제외)
- 비공개 채널: ChannelMember + 관리역할/ADMIN만 알림 (가시 권한자만)

### TipTap Mention suggestion
`ChatInput.tsx`의 mention list 상단에 `@all` 특수 entry 고정:
- id: `'@all'` (sentinel)
- label: `'all'`
- 사용자 검색 결과와 함께 표시. 검색어 빈값일 때 항상 표시. 검색어 입력 시 `'all'`이 contains 매칭이면 노출.

직렬화: TipTap mention 노드의 `attrs.id = '@all'`이라 jsonToMarkdown은 `@all` 그대로 출력 (label 사용).

### 서버 fanout 로직
`socket/chat-handler.ts` 메시지 전송 시:
- 메시지 content에서 `@all` 토큰 정규식 매칭 (`/(^|\s)@all(\s|$)/`)
- 매칭되면 `fanoutAllMentionNotifications(messageId, channelId, classId, isPrivate, senderId)` 호출
- 새 함수 `fanout-all-mention.ts` (별 파일, group-mention-fanout과 같은 패턴)

`fanoutAllMentionNotifications`:
1. 채널이 비공개면 ChannelMember + 관리역할/ADMIN union (group-mention-fanout과 동일 로직)
2. public이면 enrolled 사용자 모두
3. 본인 제외
4. `prisma.notification.createMany`로 `type: 'GROUP_MENTION'` + `metadata.kind = 'all'` 추가

### 알림 표시
notifications 테이블 type `GROUP_MENTION` 재사용. metadata에 `{ kind: 'all' }` 추가해 클라이언트에서 "@all 멘션" 식별 가능.

### 메시지 렌더
`MarkdownContent.tsx` 또는 동등 renderer에서 `@all` 인식 → 오렌지 톤 (그룹 멘션과 같은 스타일). 기존 그룹 멘션은 `@@slug` 형식이고 @all은 `@all` 형식이므로 별도 정규식 분기.

### Out of scope
- @here (active 사용자만) — 백로그
- mute @all (받지 않기 설정) — 백로그

## 4. PR B — 채널 헤더 개선

### 가벼운 툴팁 컴포넌트
`apps/web/src/components/ui/Tooltip.tsx` (신규):

```tsx
'use client';

import { useState, type ReactNode } from 'react';

interface Props {
  text: string;
  children: ReactNode;
  /** 표시 지연 — 기본 200ms */
  delayMs?: number;
}

export function Tooltip({ text, children, delayMs = 200 }: Props) {
  const [shown, setShown] = useState(false);
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout> | null>(null);

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => {
        if (timer) clearTimeout(timer);
        setTimer(setTimeout(() => setShown(true), delayMs));
      }}
      onMouseLeave={() => {
        if (timer) clearTimeout(timer);
        setShown(false);
      }}
    >
      {children}
      {shown && (
        <span className="pointer-events-none absolute top-full left-1/2 z-50 mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 shadow-lg ring-1 ring-zinc-700">
          {text}
        </span>
      )}
    </span>
  );
}
```

### 적용
`ChatPanel.tsx` 우측 상단 7개 버튼(`검색`/`받은 편지함`/`즐겨찾기`/`알림`/`멤버 관리`/`고정`/`멤버 목록`/`그룹 관리`) — `title` 속성 제거하고 `<Tooltip text="...">` wrap.

### 즐겨찾기 위치 이동
현재 line 209 `Star` 버튼이 우측 그룹 안. 채널명 영역(line ~170)으로 이동.

기존 (요약):
```tsx
<div className="flex items-center gap-2">
  <h2>{channelName}</h2>
  {channelDescription && <span>...</span>}
</div>
{/* ... 우측 그룹 ... */}
<button>{isFavorited Star...}</button>
```

변경:
```tsx
<div className="flex items-center gap-2">
  <h2>{channelName}</h2>
  <Tooltip text={isFavorited ? '즐겨찾기 해제' : '즐겨찾기'}>
    <button
      onClick={handleToggleFavorite}
      className="rounded p-1 text-zinc-200 hover:bg-zinc-700 hover:text-yellow-400"
    >
      <Star size={16} fill={isFavorited ? 'currentColor' : 'none'} className={isFavorited ? 'text-yellow-400' : ''} />
    </button>
  </Tooltip>
  {channelDescription && <span>...</span>}
</div>
{/* 우측 그룹에서 Star 제거 */}
```

흰색 아웃라인: non-favorited 시 `text-zinc-200`이라 stroke 흰색 가깝. favorited 시 yellow-400 + fill 유지.

## 5. PR C — 사이드바 DM 개선

### 디자인
`Sidebar.tsx` DM 항목 (line ~349):

기존 (2줄, 굵음):
```tsx
<button className="flex w-full items-center gap-2 rounded px-2 py-1.5 ...">
  <AvatarWithStatus ... size="sm" />
  <div className="flex-1 min-w-0">
    <div className="truncate text-[13px]">{dm.otherUser.name}</div>
    {dm.lastMessage && <div className="truncate text-[11px] text-zinc-600">{dm.lastMessage.content}</div>}
  </div>
  {/* unread */}
</button>
```

변경 (1줄, 일반 채널 항목과 동일 높이):
```tsx
<button className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 pr-7 text-[13px] ...">
  <AvatarWithStatus ... size="sm" />
  <span className="flex-1 truncate text-left">{dm.otherUser.name}</span>
  {/* unread */}
</button>
```

`size="sm"` Avatar는 14~16px라 일반 채널의 Icon size={15}와 비슷한 높이. 따로 패딩 조정 불필요.

### unread 우선 정렬
`Sidebar.tsx`의 `sortedDmList` 변경:

```tsx
const sortedDmList = useMemo(() => [...dmList].sort((a, b) => {
  const aUnread = (unreadCounts.get(a.channelId) ?? 0) > 0 ? 1 : 0;
  const bUnread = (unreadCounts.get(b.channelId) ?? 0) > 0 ? 1 : 0;
  if (aUnread !== bUnread) return bUnread - aUnread;
  return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
}), [dmList, unreadCounts]);
```

unread 그룹 안에서 lastMessageAt desc → unread 채널 중 가장 최근 메시지가 맨 위.

## 6. PR D — 줄바꿈 렌더 fix

### 원인 가설
TipTap Shift+Enter → `splitBlock` (새 paragraph 생성). 빈 paragraph가 `jsonToMarkdown`에서 `''` → `\n\n` join 결과 `text1\n\n\n\ntext2`. react-markdown은 빈 `<p></p>` 렌더 하지만 CSS margin 0이면 시각 공간 없음.

### Fix
`MarkdownContent.tsx`에 CSS 추가 — `<ReactMarkdown components>` 안에 `p` override:

```tsx
components={{
  p({ children, ...props }) {
    // empty paragraph (Shift+Enter로 만든 빈 줄)도 visual 공간 확보
    return <p {...props} className="empty:min-h-[1em]">{children}</p>;
  },
  // ... 기존 pre, code 등 그대로
}}
```

`empty:min-h-[1em]` Tailwind selector — children 없는 p에만 적용.

### 검증
spec/plan 단계 또는 implementer가:
1. ChatInput에서 Shift+Enter 2회 후 메시지 전송
2. 채팅창 본문에 빈 줄 1개 시각적으로 보임
3. Shift+Enter 3회 → 빈 줄 2개

## 7. 영향 받는 파일 (전체)

### 신규
- `apps/web/src/components/ui/Tooltip.tsx` (PR B)
- `apps/api/src/socket/fanout-all-mention.ts` (PR A, group-mention-fanout과 같은 패턴)

### 수정
- `apps/web/src/features/chat/components/ChatInput.tsx` (PR A — @all entry)
- `apps/api/src/socket/chat-handler.ts` (PR A — @all 토큰 감지 + fanout 호출)
- `apps/web/src/features/chat/components/ChatPanel.tsx` (PR B — Tooltip 적용 + 즐겨찾기 이동)
- `apps/web/src/features/chat/components/MarkdownContent.tsx` (PR D — empty p 처리. PR A에서도 @all 렌더 추가 가능 — 충돌 영역 분리 필요)
- `apps/web/src/components/layout/Sidebar.tsx` (PR C)
- `packages/shared/src/markdown/tiptap-to-markdown.ts` (PR A — @all 직렬화 검증, 보통 변경 없음)

### MarkdownContent 충돌 회피
PR A의 `@all` 렌더 + PR D의 empty paragraph 둘 다 MarkdownContent.tsx 수정. **PR A 머지 후 PR D 진행** 또는 **PR D의 empty p CSS만 적용 (renderer override는 별 영역)**. 분리 가능. 

## 8. 작업 순서

- PR A, C, D는 병렬 가능 (영향 파일 분산)
- PR B는 ChatPanel.tsx 단독 변경이라 다른 세션이 같은 파일 안 만지면 OK
- 머지 순서: 모두 main에 머지 후 한 번에 deploy 또는 PR별 deploy. 한 번에 묶는 것이 시간 효율적.

## 9. Out of scope

- @here (active 사용자만)
- DM mute / 그룹 멘션 mute 설정
- 채널 헤더 추가 디자인 변경 (#7의 placeholder는 별 PR로 이미 처리됨)
- TipTap Shift+Enter 동작 자체 변경 (현 splitBlock 유지)

## 10. 위험·완화

| 위험 | 완화 |
| --- | --- |
| @all spam (학생 다수 사용) | 정책상 모두 허용. 운영 사용 패턴 보고 필요 시 권한 제한 (백로그) |
| Tooltip이 모바일에서 동작 X | 모바일은 hover 없음. native title fallback 안 둠. 모바일 사용자엔 툴팁 미표시 (acceptable) |
| PR B 즐겨찾기 이동 후 사용자가 옛 위치 찾음 | 가시성 개선이 목적. 학습 비용은 단기 |
| PR D CSS만으로 부족 (markdown spec이 빈 paragraph strip) | implementer 검증 후 jsonToMarkdown 보강 fallback |
| MarkdownContent 동시 수정 | PR D는 components.p override만, PR A는 별 mention regex. 영역 분리 |

## 11. Success criteria

### PR A
- [ ] ChatInput mention suggestion 첫 행에 `@all` 노출
- [ ] `@all` 입력 후 메시지 전송 → 채널 enrolled 멤버 알림 생성 (본인 제외)
- [ ] 비공개 채널: ChannelMember + 관리역할/ADMIN만 알림
- [ ] 메시지 본문에 `@all` 오렌지 톤 시각화

### PR B
- [ ] 우측 상단 7개 버튼 hover 시 가벼운 툴팁 표시 (200ms delay)
- [ ] 즐겨찾기 Star가 채널명 좌측에 위치
- [ ] non-favorited 상태에서도 zinc-200 톤 (흰색에 가까움)

### PR C
- [ ] DM 항목 높이가 일반 채널과 동일 (1줄)
- [ ] 미리보기 텍스트 사라짐
- [ ] unread 있는 DM이 사이드바 최상단 그룹

### PR D
- [ ] Shift+Enter 2회 → 채팅창 본문에 빈 줄 1개 시각적으로 보임
- [ ] 3회 → 빈 줄 2개

## 12. 노션 batch 갱신 영향

- PR A: 페이지 2 권한 모델 표에 `@all` 한 줄 추가 가능 (선택)
- PR B·C·D: 노션 영향 없음 (UI 개선만)
- 사용자 명시 요청 시 일괄 반영 (memory feedback_notion_handbook_batch_update)
