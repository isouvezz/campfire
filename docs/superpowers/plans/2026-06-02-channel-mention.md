# 채널 멘션(`#채널`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 입력창에서 `#`으로 채널을 자동완성·멘션하고, 전송 메시지에서 클릭하면 해당 채널로 이동하는 디스코드식 채널 멘션을 구현한다.

**Architecture:** 기존 @/@@ 멘션 인프라(TipTap Mention 노드, 클라 즉시필터 팝업, `mention-match`, `useMentionData`)를 그대로 복제·확장. 멘션은 `[#채널명](channel:채널id)`로 직렬화(id 임베드)하고, `MarkdownContent`가 `channel:` href를 채널 칩 링크로 렌더해 클릭 시 라우팅. 알림 없음.

**Tech Stack:** TipTap(@tiptap/extension-mention), React, ReactMarkdown + rehype-sanitize, Vitest, Next.js App Router.

스펙: `docs/superpowers/specs/2026-06-02-channel-mention-design.md`

---

### Task 1: 채널 멘션 직렬화 (shared)

`channelMention` TipTap 노드를 `[#label](channel:id)` 마크다운으로 직렬화. id 임베드로 채널명 변경에도 링크 정확.

**Files:**
- Modify: `packages/shared/src/markdown/tiptap-to-markdown.ts` (`case 'groupMention'` 다음에 추가)
- Test: `packages/shared/src/markdown/tiptap-to-markdown.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`tiptap-to-markdown.test.ts`에 추가:
```ts
it('channelMention → [#name](channel:id) 직렬화 (id 임베드)', () => {
  const node = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'channelMention', attrs: { id: 'ch-123', label: '공지사항' } },
  ] }] };
  expect(jsonToMarkdown(node as never)).toBe('[#공지사항](channel:ch-123)');
});

it('channelMention label의 대괄호는 제거(링크 깨짐 방지)', () => {
  const node = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'channelMention', attrs: { id: 'ch-1', label: 'a]b[c' } },
  ] }] };
  expect(jsonToMarkdown(node as never)).toBe('[#abc](channel:ch-1)');
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd apps/web && npx vitest run ../../packages/shared/src/markdown/tiptap-to-markdown.test.ts` (또는 `pnpm --filter @campfire/shared test`)
Expected: FAIL — channelMention 분기 없어 빈 문자열 반환.

- [ ] **Step 3: 구현**

`tiptap-to-markdown.ts`의 `case 'groupMention': { ... }` 블록 바로 다음에 추가:
```ts
    case 'channelMention': {
      // ChatInput에서 별도 노드(`channelMention`, `#` trigger)로 등록.
      // id 임베드 링크로 직렬화 — 채널명 변경/중복에도 정확히 이동. label의 []는 링크 문법 깨지므로 제거.
      const id = String(node.attrs?.['id'] ?? '');
      const label = String(node.attrs?.['label'] ?? '').replace(/[[\]]/g, '');
      return `[#${label}](channel:${id})`;
    }
```

- [ ] **Step 4: 통과 확인**

Run: `cd apps/web && npx vitest run ../../packages/shared/src/markdown/tiptap-to-markdown.test.ts`
Expected: PASS.

- [ ] **Step 5: shared 빌드 (web이 dist 참조 시)**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/shared build`
Expected: 성공. (web typecheck가 shared 타입 참조)

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src/markdown/tiptap-to-markdown.ts packages/shared/src/markdown/tiptap-to-markdown.test.ts
env -u NODE_OPTIONS git commit -m "feat(shared): channelMention 노드 마크다운 직렬화([#name](channel:id))"
```

---

### Task 2: 채널 후보 필터 (mention-match)

기존 `matchScore`(부분일치·초성·prefix 랭킹)를 재사용해 채널 필터 함수 추가.

**Files:**
- Modify: `apps/web/src/features/chat/lib/mention-match.ts` (`MentionGroup` 다음에 추가)
- Test: `apps/web/src/features/chat/lib/mention-match.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`mention-match.test.ts`에 추가:
```ts
import { filterChannels, type MentionChannel } from './mention-match';

describe('filterChannels', () => {
  const channels: MentionChannel[] = [
    { id: 'c1', name: '공지사항', type: 'ANNOUNCEMENT' },
    { id: 'c2', name: '문의게시판', type: 'TEXT' },
    { id: 'c3', name: '자유게시판', type: 'TEXT' },
  ];
  it('부분일치 "게시판" → 2건', () => {
    expect(filterChannels(channels, '게시판').map((c) => c.id)).toEqual(['c2', 'c3']);
  });
  it('초성 "ㄱㅈ" → 공지사항', () => {
    expect(filterChannels(channels, 'ㄱㅈ').map((c) => c.id)).toContain('c1');
  });
  it('빈 쿼리 → 전체(이름순)', () => {
    expect(filterChannels(channels, '')).toHaveLength(3);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd apps/web && npx vitest run src/features/chat/lib/mention-match.test.ts`
Expected: FAIL — `filterChannels` export 없음.

- [ ] **Step 3: 구현**

`mention-match.ts`의 `MentionGroup` 인터페이스/`filterGroups` 사이(또는 파일 끝의 export 전)에 추가:
```ts
export interface MentionChannel { id: string; name: string; type?: string; }

export function filterChannels(channels: MentionChannel[], query: string): MentionChannel[] {
  return channels
    .map((c) => ({ c, s: matchScore([c.name], query) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name, 'ko'))
    .map((x) => x.c);
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd apps/web && npx vitest run src/features/chat/lib/mention-match.test.ts`
Expected: PASS (기존 + 신규 전부).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/lib/mention-match.ts apps/web/src/features/chat/lib/mention-match.test.ts
env -u NODE_OPTIONS git commit -m "feat(web): mention-match에 filterChannels 추가"
```

---

### Task 3: 채널 프리로드 (useMentionData)

채널 진입 시 접근 가능한 TEXT/ANNOUNCEMENT 채널을 1회 프리로드해 캐시.

**Files:**
- Modify: `apps/web/src/features/chat/hooks/useMentionData.ts`

> 참고: `GET /api/v1/classes/{classId}/channels`는 `{ data: [{ id, name, type, isPrivate, ... }] }`를 반환하며 `type != DM`. (접근 불가 비공개 채널 제외 여부는 구현 중 확인 — 미제외면 클라에서 필터.)

- [ ] **Step 1: 타입·로더 확장**

`useMentionData.ts` 상단 import에 `MentionChannel` 추가:
```ts
import type { MentionUser, MentionGroup, MentionChannel } from '../lib/mention-match';
```
`MentionData` 인터페이스에 `channels` 추가:
```ts
interface MentionData { members: MentionUser[]; groups: MentionGroup[]; channels: MentionChannel[] }
```
`load()`를 3개 fetch 병렬로 확장:
```ts
async function load(classId: string): Promise<MentionData> {
  const [u, g, c] = await Promise.all([
    fetch(`/api/v1/users/search?q=&classId=${classId}`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] })),
    fetch(`/api/v1/classes/${classId}/groups/suggestions?q=`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] })),
    fetch(`/api/v1/classes/${classId}/channels`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] })),
  ]);
  // 멘션 대상은 TEXT/ANNOUNCEMENT만(음성/DM 제외).
  const channels: MentionChannel[] = (c.data ?? [])
    .filter((ch: { type?: string }) => ch.type === 'TEXT' || ch.type === 'ANNOUNCEMENT')
    .map((ch: { id: string; name: string; type: string }) => ({ id: ch.id, name: ch.name, type: ch.type }));
  return { members: u.data ?? [], groups: g.data ?? [], channels };
}
```

- [ ] **Step 2: 빈 기본값·반환 갱신**

`useState` 초기값/빈 반환을 `{ members: [], groups: [], channels: [] }`로 모두 교체 (3곳: `useState` initial, `!classId` 분기, return fallback).

- [ ] **Step 3: 타입체크**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/chat/hooks/useMentionData.ts
env -u NODE_OPTIONS git commit -m "feat(web): useMentionData에 채널(TEXT/ANNOUNCEMENT) 프리로드 추가"
```

---

### Task 4: ChatInput — `#` 채널 멘션 노드 + 팝업

`@`(mention)·`@@`(groupMention)와 동일 패턴으로 `#`(channelMention) 노드 + 클라 즉시필터 팝업 추가.

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

- [ ] **Step 1: state·ref·핸들 타입 추가**

`mentionPopup`/`groupMentionPopup` state 옆에 추가:
```ts
const [channelMentionPopup, setChannelMentionPopup] = useState<{ query: string } | null>(null);
const channelMentionCommandRef = useRef<((attrs: { id: string; label: string }) => void) | null>(null);
const channelMentionPopupRef = useRef<ChannelMentionPopupHandle | null>(null);
```
`useMentionData` 구조분해에 `channels` 추가:
```ts
const { members: mentionMembers, groups: mentionGroups, channels: mentionChannels } = useMentionData(classId ?? null);
```

- [ ] **Step 2: TipTap 노드 등록**

`groupMention` `Mention.extend(...)` 블록 다음(같은 `extensions` 배열 안)에 추가. `mention` 블록을 복제하되 char `#`, name `channelMention`, pluginKey `channelMention`, 칩 클래스는 채널용으로:
```ts
      Mention.extend({ name: 'channelMention' }).configure({
        HTMLAttributes: { class: 'rounded bg-indigo-500/20 px-0.5 text-indigo-300 font-medium' },
        renderHTML({ options, node }) {
          return ['span', options.HTMLAttributes, `#${(node.attrs as Record<string, string>)['label'] ?? ''}`];
        },
        suggestion: {
          char: '#',
          pluginKey: new PluginKey('channelMention'),
          // 줄 시작이든 중간이든 # 직후 채널 자동완성. 공백 입력 시 suggestion 종료(→ 제목 입력룰이 처리).
          items: ({ query }: { query: string }) => [query],
          render: () => ({
            onStart: (props: { query: string; command: (attrs: { id: string; label: string }) => void }) => {
              channelMentionCommandRef.current = props.command;
              setChannelMentionPopup({ query: props.query });
            },
            onUpdate: (props: { query: string; command: (attrs: { id: string; label: string }) => void }) => {
              channelMentionCommandRef.current = props.command;
              setChannelMentionPopup({ query: props.query });
            },
            onKeyDown: (props: { event: KeyboardEvent }) => {
              const handle = channelMentionPopupRef.current;
              const key = props.event.key;
              if (key === 'Escape') { setChannelMentionPopup(null); return true; }
              if (key === 'ArrowDown') { handle?.selectNext(); return true; }
              if (key === 'ArrowUp') { handle?.selectPrev(); return true; }
              if (key === 'Enter' || key === 'Tab') {
                const selected = handle?.getSelected();
                if (selected && channelMentionCommandRef.current) {
                  channelMentionCommandRef.current({ id: selected.id, label: selected.name });
                }
                setChannelMentionPopup(null);
                return true;
              }
              return false;
            },
            onExit: () => { channelMentionCommandRef.current = null; setChannelMentionPopup(null); },
          }),
        },
      }),
```

- [ ] **Step 3: 팝업 렌더 추가**

그룹 멘션 팝업 렌더(`{groupMentionPopup && (...)}`) 다음에 추가:
```tsx
      {channelMentionPopup && (
        <ChannelMentionPopupWrapper
          ref={channelMentionPopupRef}
          query={channelMentionPopup.query}
          channels={mentionChannels}
          onSelect={(ch) => {
            channelMentionCommandRef.current?.({ id: ch.id, label: ch.name });
            setChannelMentionPopup(null);
          }}
        />
      )}
```

- [ ] **Step 4: 핸들 타입 + 팝업 컴포넌트 정의**

`GroupMentionPopupHandle` 타입 옆에 추가:
```ts
type ChannelMentionPopupHandle = {
  selectNext(): void;
  selectPrev(): void;
  getSelected(): { id: string; name: string } | null;
};
```
import에 `filterChannels`, `MentionChannel` 추가:
```ts
import { filterUsers, filterGroups, filterChannels, highlightParts, type MentionUser, type MentionGroup, type MentionChannel } from '../lib/mention-match';
```
`MentionPopupWrapper` 정의 다음에 `GroupMentionPopupWrapper`를 복제한 채널 버전 추가(즉시필터 + `HighlightedName` 재사용):
```tsx
const ChannelMentionPopupWrapper = forwardRef<ChannelMentionPopupHandle, {
  query: string;
  channels: MentionChannel[];
  onSelect: (channel: { id: string; name: string }) => void;
}>(function ChannelMentionPopupWrapper({ query, channels, onSelect }, ref) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const filtered = useMemo(() => filterChannels(channels, query), [channels, query]);
  useEffect(() => { setSelectedIndex(0); }, [query, channels]);
  useImperativeHandle(ref, () => ({
    selectNext: () => setSelectedIndex((i) => (filtered.length === 0 ? 0 : Math.min(i + 1, filtered.length - 1))),
    selectPrev: () => setSelectedIndex((i) => Math.max(i - 1, 0)),
    getSelected: () => filtered[selectedIndex] ?? null,
  }), [filtered, selectedIndex]);
  if (filtered.length === 0) return null;
  const visible = filtered.slice(0, 8);
  return (
    <div className="absolute bottom-full left-0 right-0 mb-1 w-auto sm:w-72 sm:right-auto max-h-64 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl z-50">
      <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-zinc-500">채널</div>
      {visible.map((ch, i) => (
        <button
          key={ch.id}
          type="button"
          onMouseEnter={() => setSelectedIndex(i)}
          onClick={() => onSelect(ch)}
          className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm ${
            i === selectedIndex ? 'bg-zinc-700 text-white' : 'text-zinc-300 hover:bg-zinc-700/50'
          }`}
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-700/40 text-[13px] font-bold text-indigo-300">#</div>
          <div className="min-w-0 flex-1 truncate text-sm"><HighlightedName name={ch.name} query={query} /></div>
        </button>
      ))}
      {filtered.length > visible.length && (
        <div className="px-3 py-1 text-[10px] text-zinc-500">+ {filtered.length - visible.length}건 — 더 좁히려면 입력</div>
      )}
    </div>
  );
});
```

- [ ] **Step 5: 타입체크**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 6: 수동 확인 (#/제목 공존)**

로컬 dev에서 입력창에 `#` → 채널 드롭다운 노출, 타이핑 시 필터, 선택 시 `#채널명` 칩 삽입 확인. 별도로 `# 제목`(공백) 입력 → 드롭다운 닫히고 H1 제목 되는지 확인. 안 되면 `allow`로 줄-시작+직후-공백 케이스 보정.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx
env -u NODE_OPTIONS git commit -m "feat(web): 입력창 # 채널 멘션 자동완성(클라 즉시필터)"
```

---

### Task 5: MarkdownContent — 채널 칩 링크 렌더

`[#name](channel:id)`를 클릭 가능한 채널 칩으로 렌더. rehype-sanitize가 `channel:` 스킴을 제거하므로 스키마 확장 필요.

**Files:**
- Modify: `apps/web/src/features/chat/components/MarkdownContent.tsx`
- Test: `apps/web/src/features/chat/components/MarkdownContent.test.tsx` (없으면 생성)

- [ ] **Step 1: 실패 테스트 작성**

`MarkdownContent.test.tsx` 생성(또는 기존에 추가):
```tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MarkdownContent } from './MarkdownContent';

afterEach(cleanup);

describe('MarkdownContent 채널 멘션', () => {
  it('[#name](channel:id) → 클릭 시 onChannelMentionClick(id)', () => {
    const onChannelMentionClick = vi.fn();
    render(<MarkdownContent content="안녕 [#공지사항](channel:ch-123) 보세요" onChannelMentionClick={onChannelMentionClick} />);
    const chip = screen.getByText('#공지사항');
    fireEvent.click(chip);
    expect(onChannelMentionClick).toHaveBeenCalledWith('ch-123');
  });
  it('일반 http 링크는 새 탭 a로 유지', () => {
    render(<MarkdownContent content="[google](https://google.com)" />);
    const a = screen.getByText('google').closest('a');
    expect(a?.getAttribute('href')).toBe('https://google.com');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd apps/web && npx vitest run src/features/chat/components/MarkdownContent.test.tsx`
Expected: FAIL — 채널 칩 없음(`channel:` href가 sanitize로 제거되거나 일반 링크로 렌더).

- [ ] **Step 3: sanitize 스키마 확장 + a 컴포넌트 분기 + prop 추가**

`MarkdownContent.tsx` 상단 import 변경:
```ts
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
```
파일 상단(컴포넌트 밖)에 스키마 정의:
```ts
// 채널 멘션 링크(channel:id)가 sanitize에 살아남도록 href 프로토콜에 'channel' 허용.
const SANITIZE_SCHEMA = {
  ...defaultSchema,
  protocols: { ...defaultSchema.protocols, href: [...(defaultSchema.protocols?.href ?? []), 'channel'] },
};
```
`MarkdownContentProps`에 prop 추가:
```ts
  onChannelMentionClick?: (channelId: string) => void;
```
컴포넌트 시그니처·`useMemo` deps에 `onChannelMentionClick` 추가. `rehypePlugins`를 `[[rehypeSanitize, SANITIZE_SCHEMA], rehypeHighlight]`로 변경.
`a` 컴포넌트를 채널 분기 추가로 교체:
```tsx
          a({ href, children }) {
            if (href && href.startsWith('channel:')) {
              const channelId = href.slice('channel:'.length);
              return (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onChannelMentionClick?.(channelId); }}
                  className="cursor-pointer rounded bg-indigo-500/20 px-1 font-medium text-indigo-300 transition-colors hover:bg-indigo-500/30 hover:text-indigo-200"
                >
                  {children}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-400 underline hover:text-blue-300">
                {children}
              </a>
            );
          },
```

- [ ] **Step 4: 통과 확인**

Run: `cd apps/web && npx vitest run src/features/chat/components/MarkdownContent.test.tsx`
Expected: PASS (채널 칩 클릭 + 일반 링크 유지).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/components/MarkdownContent.tsx apps/web/src/features/chat/components/MarkdownContent.test.tsx
env -u NODE_OPTIONS git commit -m "feat(web): MarkdownContent 채널 멘션 칩 링크 렌더(channel: 스킴 허용)"
```

---

### Task 6: 채널 멘션 클릭 → 채널 이동 (prop 배선)

`onChannelMentionClick`을 메시지 렌더 경로로 전달하고 ChatPanel에서 라우팅.

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`
- Modify: `apps/web/src/features/chat/components/MessageList.tsx`
- Modify: `apps/web/src/features/chat/components/ThreadPanel.tsx`, `PinPanel.tsx` (MarkdownContent 렌더하는 곳 전부)

- [ ] **Step 1: 핸들러 정의 (ChatPanel)**

ChatPanel에 `useRouter`는 이미 import됨(`router`). `classId`도 props. 핸들러 추가:
```ts
const handleChannelMentionClick = useCallback((channelId: string) => {
  if (classId) router.push(`/c/${classId}/chat/${channelId}`);
}, [classId, router]);
```

- [ ] **Step 2: prop 전달 (기존 onUserMentionClick 체인 그대로 미러)**

`onUserMentionClick`이 흐르는 경로(ChatPanel→MessageList→MarkdownContent, ThreadPanel/PinPanel 동일)에 `onChannelMentionClick={handleChannelMentionClick}`를 같은 자리에 추가. 각 컴포넌트 Props 인터페이스에 `onChannelMentionClick?: (channelId: string) => void;` 추가하고 MarkdownContent로 패스스루.

> 확인: `rg -n "onUserMentionClick" apps/web/src/features/chat/components` 로 전달 지점 전수 확인 후 동일 위치마다 추가.

- [ ] **Step 3: 타입체크**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/chat/components/
env -u NODE_OPTIONS git commit -m "feat(web): 채널 멘션 클릭 시 해당 채널로 이동(prop 배선)"
```

---

### Task 7: 통합 검증

**Files:** (없음 — 검증)

- [ ] **Step 1: 전체 테스트 + 타입체크**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web --filter @campfire/shared typecheck && cd apps/web && npx vitest run src/features/chat/lib/mention-match.test.ts src/features/chat/components/MarkdownContent.test.tsx`
Expected: 전부 PASS.

- [ ] **Step 2: 로컬 dev 엔드투엔드**

`#` → 드롭다운(초성·부분일치·랭킹) → 선택 → 칩 삽입 → 전송 → 메시지에 `#채널명` 칩 링크 → 클릭 → 해당 채널 이동. `# 제목`(공백) → 제목 정상. 다른 사용자에게 알림 안 가는지(네트워크/소켓 확인).

- [ ] **Step 3: 배포 후 운영 검증**

prod에서 위 플로우 + 접근 가능 채널만 노출 확인.

---

## 자기 검토 메모
- 스펙 커버리지: 자동완성(Task4)·필터/초성(Task2)·프리로드(Task3)·칩삽입(Task4)·직렬화 id임베드(Task1)·클릭링크/이동(Task5,6)·#제목공존(Task4 Step6)·접근채널만(Task3)·알림없음(설계상 멘션은 링크일 뿐, 별도 발송 코드 없음 → Task7 Step2 확인) 전부 매핑됨.
- 타입 일관성: `MentionChannel{id,name,type?}` Task2 정의 → Task3/4에서 동일 사용. `onChannelMentionClick(channelId)` Task5 정의 → Task6 동일 시그니처.
- 리스크: (a) `#`/제목 suggestion 공존(Task4 Step6에서 검증·보정), (b) rehype-sanitize의 `channel:` 허용(Task5 Step3에서 스키마 확장).
