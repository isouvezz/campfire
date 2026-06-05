# 자동화 메시지 멘션/채널 태그 동작 수정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 알림봇 자동화 메시지에서도 멘션(@사용자/@@그룹/@전체)·채널 태그(#)가 일반 메시지와 동일하게 동작(알림 발송 + 링크 렌더).

**Architecture:** `AutoMessageEditor`가 검증된 `ChatInput`을 **compose 모드**로 재사용(액션 버튼 숨김·Enter=줄바꿈·`getContent()` 핸들)해 채팅과 동일한 멘션/채널 입력을 얻고 **임베드 마크다운**(`[@..](mention:id)` 등)으로 저장한다. 스케줄러(`auto-messages.ts`)가 발송 시 그 임베드를 파싱해 기존 `fanoutUser/Group/All`을 호출(알림·푸시) + broadcast에 멘션 신호 포함. DB 스키마 변경 없음. **멘션 wiring을 복제하지 않고 ChatInput에 옵셔널·additive 변경만 가해 재사용**(회귀 위험 최소화).

**Tech Stack:** tiptap(@tiptap/extension-mention), Next.js, Socket.io(apps/api), Prisma, Vitest.

**스펙:** `docs/superpowers/specs/2026-06-05-automsg-mentions-design.md`

---

## File Structure
신규:
- `packages/shared/src/mentions.ts`에 `extractUserMentionIds` 추가(+ 기존 `parseContentMentions` 옆) — 순수 헬퍼.
- `apps/web/src/features/chat/lib/markdown-to-tiptap.ts` — 임베드 마크다운 → tiptap doc(ChatInput compose 모드 로드용) + 테스트.

수정:
- `apps/api/src/scheduler/auto-messages.ts` — 발송 시 fanout + 푸시 + broadcast 멘션 신호.
- `apps/web/src/features/chat/components/ChatInput.tsx` — **옵셔널·additive**: `composeMode`/`initialContent`/`placeholder` prop + `getContent()` 핸들(기존 채팅 경로 동작 불변).
- `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageEditor.tsx` — 자체 tiptap 제거하고 `<ChatInput composeMode>` 재사용.

미변경: ChatInput 기존 채팅 동작(전송/타이핑/첨부), fanout 함수들, 자동메시지 저장 라우트(content만 저장), DB.

---

## Task 1: `extractUserMentionIds` 순수 헬퍼 (shared)

**Files:**
- Modify: `packages/shared/src/mentions.ts`
- Test: `packages/shared/src/__tests__/mentions.test.ts`

- [ ] **Step 1: 실패 테스트 추가**

`packages/shared/src/__tests__/mentions.test.ts`에 추가:
```ts
import { extractUserMentionIds } from '../mentions';

describe('extractUserMentionIds', () => {
  it('content의 (mention:id) 임베드에서 유저 id 추출(중복 제거·순서 보존)', () => {
    const c = '안녕 [@홍길동](mention:u-1) 그리고 [@김](mention:u-2) 또 [@중복](mention:u-1)';
    expect(extractUserMentionIds(c)).toEqual(['u-1', 'u-2']);
  });
  it('임베드 없으면 빈 배열', () => {
    expect(extractUserMentionIds('일반 텍스트 @홍길동')).toEqual([]);
  });
  it('채널 임베드(channel:)는 무시', () => {
    expect(extractUserMentionIds('[#공지](channel:ch-1) [@나](mention:u-9)')).toEqual(['u-9']);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/shared test -- mentions`
Expected: FAIL (extractUserMentionIds 없음).

- [ ] **Step 3: 구현**

`packages/shared/src/mentions.ts` 끝에 추가:
```ts
/** content의 `[@이름](mention:id)` 임베드에서 유저 멘션 id를 추출(중복 제거·순서 보존). */
export function extractUserMentionIds(content: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  const re = /\(mention:([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const id = m[1];
    if (id && !seen.has(id)) { seen.add(id); ids.push(id); }
  }
  return ids;
}
```

- [ ] **Step 4: 통과 + 커밋**

Run: `pnpm --filter @campfire/shared test -- mentions` (통과) + `pnpm --filter @campfire/shared typecheck`
```bash
git add packages/shared/src/mentions.ts packages/shared/src/__tests__/mentions.test.ts
git commit -m "feat(shared): content에서 유저 멘션 id 추출 헬퍼"
```

---

## Task 2: 스케줄러 발송 시 fanout + 푸시 + broadcast 멘션 신호

**Files:**
- Modify: `apps/api/src/scheduler/auto-messages.ts`

스케줄러는 발송 시 일반 메시지와 동일하게 멘션을 처리한다. 참조: `apps/api/src/socket/chat-handler.ts`의 fanout 호출부(~300-356)와 푸시 블록(~360-425). 단, 자동메시지 v1은 **멘션 수신자 푸시까지만**(채널 `level=ALL` 구독자 푸시는 스코프 외 — 백로그).

fanout 시그니처(모두 `Promise<string[]>`, 알림 받은 가시 사용자 id 반환):
- `fanoutUserMentionNotifications({ messageId, channelId, classId, isPrivateChannel, senderId, userIds })`
- `fanoutGroupMentionNotifications({ messageId, channelId, classId, isPrivateChannel, senderId, groupIds })`
- `fanoutAllMentionNotifications({ messageId, channelId, classId, isPrivateChannel, senderId })`

- [ ] **Step 1: import 추가**

`auto-messages.ts` 상단에:
```ts
import { parseContentMentions, extractUserMentionIds } from '@campfire/shared';
import { fanoutUserMentionNotifications } from '../socket/fanout-user-mention.js';
import { fanoutGroupMentionNotifications } from '../socket/group-mention-fanout.js';
import { fanoutAllMentionNotifications } from '../socket/fanout-all-mention.js';
import { sendPushToUsers } from '../lib/push/index.js';
import { buildPushPayload } from '../lib/push/payload.js';
import { excludeMutedRecipients } from '../lib/push/mute-filter.js';
```

- [ ] **Step 2: channel select에 멘션 처리용 필드 포함**

`execute()`의 `prisma.channel.findUnique`(현재 `where: { id: msg.channelId }`)를 다음으로:
```ts
const channel = await prisma.channel.findUnique({
  where: { id: msg.channelId },
  select: { id: true, classId: true, isPrivate: true, type: true },
});
```

- [ ] **Step 3: 메시지 생성 후, broadcast 전에 멘션 해석 + fanout 삽입**

`const message = await prisma.message.create(...)` 다음, `io.to(...).emit(...)` **앞에** 삽입:
```ts
      // 멘션 해석 — content 임베드/마커에서 추출(클라가 없으므로 저장 content가 권위).
      const userMentionIds = extractUserMentionIds(msg.content);
      const { groupSlugs, mentionsEveryone } = parseContentMentions(msg.content);
      // @@슬러그 → groupId (해당 클래스의 그룹만)
      const groupIds = groupSlugs.length
        ? (await prisma.group.findMany({
            where: { classId: channel.classId, slug: { in: groupSlugs } },
            select: { id: true },
          })).map((g) => g.id)
        : [];

      const fanoutBase = {
        messageId: message.id,
        channelId: channel.id,
        classId: channel.classId,
        isPrivateChannel: channel.isPrivate,
        senderId: bot.id,
      };
      const userMentioned = userMentionIds.length
        ? await fanoutUserMentionNotifications({ ...fanoutBase, userIds: userMentionIds }) : [];
      const groupMentioned = groupIds.length
        ? await fanoutGroupMentionNotifications({ ...fanoutBase, groupIds }) : [];
      const allMentioned = mentionsEveryone
        ? await fanoutAllMentionNotifications(fanoutBase) : [];

      const broadcastMentionedUserIds = Array.from(new Set([...userMentioned, ...groupMentioned]));
```

- [ ] **Step 4: broadcast payload에 멘션 신호 추가**

`io.to(...).emit('chat:message:received', {...})`의 객체에 추가(기존 필드 유지):
```ts
        mentionedUserIds: broadcastMentionedUserIds,
        mentionsEveryone,
```

- [ ] **Step 5: 멘션 수신자 푸시 (broadcast 뒤, fire-and-forget)**

`io.to(...).emit(...)` 다음에 삽입:
```ts
      // 멘션 수신자에게 모바일 푸시(차단·음소거·발신자 제외). 자동메시지 v1: ALL-구독자 푸시는 스코프 외.
      // 발신자는 bot.id — fanout이 이미 senderId 제외. 차단(userBlock)·NONE은 chat-handler와 동일하게 단일 쿼리로 제외.
      const pushIds = Array.from(new Set([...broadcastMentionedUserIds, ...allMentioned]));
      if (pushIds.length > 0) {
        void (async () => {
          // 발신자(봇)를 차단한 수신자 제외 (단일 쿼리)
          const blocked = await prisma.userBlock.findMany({
            where: { blockedId: bot.id, blockerId: { in: pushIds } },
            select: { blockerId: true },
          });
          const blockedSet = new Set(blocked.map((r) => r.blockerId));
          const notBlocked = pushIds.filter((id) => !blockedSet.has(id));
          if (notBlocked.length === 0) return;
          // 채널 NONE(끄기) 수신자 제외
          const muted = await prisma.channelNotificationSetting.findMany({
            where: { channelId: channel.id, userId: { in: notBlocked }, level: 'NONE' },
            select: { userId: true },
          });
          const notify = excludeMutedRecipients(notBlocked, new Set(muted.map((r) => r.userId)));
          if (notify.length === 0) return;
          const unread = await prisma.notification.groupBy({
            by: ['userId'], where: { userId: { in: notify }, isRead: false }, _count: { _all: true },
          });
          const badge = new Map(unread.map((u) => [u.userId, u._count._all]));
          await sendPushToUsers(notify, buildPushPayload({
            userName: bot.name, content: message.content,
            channelId: channel.id, classId: channel.classId, isDirectMessage: false, mentioned: true,
          }), badge);
        })().catch((e) => console.error('[auto-msg push] 실패', e));
      }
```

- [ ] **Step 6: typecheck + 커밋**

Run: `pnpm --filter @campfire/api typecheck`
Expected: 통과. (`prisma.group`의 `slug` 필드 존재 확인 — 없으면 그룹 식별 필드명에 맞춰 수정.)
```bash
git add apps/api/src/scheduler/auto-messages.ts
git commit -m "feat(api): 자동메시지 발송 시 멘션 fanout+푸시+broadcast 신호"
```

> 참고: 이 시점엔 에디터가 아직 임베드를 저장하지 않으므로(Task 4 전), 실제 동작은 Task 4 후 통합 확인. 단위 검증은 content에 임베드가 있다는 가정으로 코드 경로가 성립함을 typecheck로 확인.

---

## Task 3: `markdownToTiptap` 복원기 (편집 로드용)

**Files:**
- Create: `apps/web/src/features/chat/lib/markdown-to-tiptap.ts`
- Test: `apps/web/src/features/chat/lib/markdown-to-tiptap.test.ts`

노드명은 ChatInput·`jsonToMarkdown`과 일치해야 한다: `mention`{id,label}, `groupMention`{label}, `channelMention`{id,label}.

- [ ] **Step 1: 실패 테스트**

`markdown-to-tiptap.test.ts`:
```ts
import { markdownToTiptap } from './markdown-to-tiptap';

describe('markdownToTiptap', () => {
  it('유저/채널 임베드 + 그룹/@전체 마커 → 노드', () => {
    const doc = markdownToTiptap('안녕 [@홍길동](mention:u-1) [#공지](channel:c-1) @@team @all 끝');
    const p = doc.content[0];
    const types = p.content!.map((n: any) => n.type);
    expect(types).toContain('mention');
    expect(types).toContain('channelMention');
    expect(types).toContain('groupMention');
    const mention = p.content!.find((n: any) => n.type === 'mention');
    expect(mention.attrs).toEqual({ id: 'u-1', label: '홍길동' });
  });
  it('빈/평문은 단일 paragraph text', () => {
    const doc = markdownToTiptap('그냥 텍스트');
    expect(doc.content[0].content![0]).toEqual({ type: 'text', text: '그냥 텍스트' });
  });
  it('jsonToMarkdown ↔ markdownToTiptap 라운드트립(임베드 보존)', async () => {
    const { jsonToMarkdown } = await import('@campfire/shared');
    const md = '[@김](mention:u-2) 와 [#일반](channel:c-3)';
    expect(jsonToMarkdown(markdownToTiptap(md)).trim()).toBe(md);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test -- markdown-to-tiptap`
Expected: FAIL (모듈 없음).

- [ ] **Step 3: 구현**

`apps/web/src/features/chat/lib/markdown-to-tiptap.ts`:
```ts
type Node = { type: string; text?: string; attrs?: Record<string, unknown>; content?: Node[] };

// 줄 단위로 paragraph, 줄 안에서 임베드 패턴을 노드로 분해.
const TOKEN = /\[@([^\]]+)\]\(mention:([^)]+)\)|\[#([^\]]+)\]\(channel:([^)]+)\)|@@([a-z0-9][a-z0-9-]*[a-z0-9]|[a-z0-9])/g;

function inline(line: string): Node[] {
  const nodes: Node[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(line)) !== null) {
    if (m.index > last) nodes.push({ type: 'text', text: line.slice(last, m.index) });
    if (m[2]) nodes.push({ type: 'mention', attrs: { id: m[2], label: m[1] } });
    else if (m[4]) nodes.push({ type: 'channelMention', attrs: { id: m[4], label: m[3] } });
    else if (m[5]) nodes.push({ type: 'groupMention', attrs: { label: m[5] } });
    last = m.index + m[0].length;
  }
  if (last < line.length) nodes.push({ type: 'text', text: line.slice(last) });
  return nodes.length ? nodes : [];
}

/** 임베드 마크다운 → tiptap doc(편집 시 chip 복원). @all은 노드 아님(텍스트 유지). */
export function markdownToTiptap(content: string): { type: 'doc'; content: Node[] } {
  const lines = content.split('\n');
  const paragraphs: Node[] = lines.map((line) => {
    const c = inline(line);
    return c.length ? { type: 'paragraph', content: c } : { type: 'paragraph' };
  });
  return { type: 'doc', content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }] };
}
```

- [ ] **Step 4: 통과 + 커밋**

Run: `pnpm --filter @campfire/web test -- markdown-to-tiptap` (통과)
```bash
git add apps/web/src/features/chat/lib/markdown-to-tiptap.ts apps/web/src/features/chat/lib/markdown-to-tiptap.test.ts
git commit -m "feat(web): 임베드 마크다운 → tiptap 복원기(자동메시지 편집용)"
```

---

## Task 4: ChatInput compose 모드 재사용 (멘션/채널 입력)

검증된 `ChatInput`을 자동메시지 에디터에 **재사용**한다. ChatInput에는 기존 채팅 경로 동작을 바꾸지 않는 **옵셔널·additive 변경**만 가하고(`composeMode`로 분기), `AutoMessageEditor`는 자체 tiptap을 걷어내고 `<ChatInput>`을 렌더한다.

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageEditor.tsx`

> `AutoMessageEditor`는 이미 `classId: string` prop을 받는다(현 코드 line 14-23) — 별도 주입 불필요.

### 4A. ChatInput additive 변경

- [ ] **Step 1: props 추가**

`ChatInputProps`(line 43-52)에 추가:
```ts
  /** 자동메시지 등 작성 전용 모드: 액션 버튼(첨부/투표/전송) 숨김, Enter=줄바꿈, getContent()로 내용 읽기. */
  composeMode?: boolean;
  /** composeMode 초기 내용(임베드 마크다운). 편집 로드용. */
  initialContent?: string;
  /** placeholder 오버라이드(compose 모드 등). */
  placeholder?: string;
```
함수 시그니처 구조분해(line 67)에 `composeMode, initialContent, placeholder` 추가:
```ts
export const ChatInput = forwardRef<ChatInputHandle, ChatInputProps>(function ChatInput({ onSend, onTyping, onTypingStop, disabled, classId, channelId, channelName, channelType, composeMode, initialContent, placeholder }, ref) {
```

- [ ] **Step 2: import + 에디터 초기 content**

상단 import에 추가(line 27 근처):
```ts
import { markdownToTiptap } from '../lib/markdown-to-tiptap';
```
`useEditor({ ... })`(line 119~)에 `content` 옵션을 추가(현재 없음 → 빈 에디터). extensions 배열 닫힌 뒤, `editorProps` 형제로:
```ts
    content: composeMode && initialContent ? markdownToTiptap(initialContent) : undefined,
```

- [ ] **Step 3: placeholder 오버라이드**

`Placeholder.configure`(line 156-161)의 `placeholder:` 식 맨 앞에 오버라이드 우선:
```ts
        placeholder: placeholder
          ? placeholder
          : channelName
          ? channelType === 'DM'
            ? `@${channelName}에게 메시지 보내기`
            : `# ${channelName}에 메시지 보내기`
          : '메시지를 입력하세요...',
```

- [ ] **Step 4: Enter=줄바꿈 (compose 모드는 전송 안 함)**

`editorProps.handleKeyDown`의 Enter→전송 블록(line 417-420 `if (event.key === 'Enter' && !event.shiftKey) { ...; formRef.current?.requestSubmit(); ... }`)을 compose 모드에서 건너뛴다. 조건 맨 앞에 `!composeModeRef.current &&` 추가:
```ts
        if (!composeModeRef.current && event.key === 'Enter' && !event.shiftKey) {
```
`handleKeyDown`은 useEditor 초기화 클로저(stale)라 ref 경유(line 497 주석 패턴과 동일). 다른 ref들(`classIdRef` 등) 옆에 추가:
```ts
  const composeModeRef = useRef(composeMode);
  composeModeRef.current = composeMode;
```
이렇게 두면 compose 모드 Enter는 ProseMirror 기본 동작(새 단락)으로 떨어진다.

- [ ] **Step 5: getContent 핸들 + handleSubmit 가드**

`ChatInputHandle`(line 62-65)에 추가:
```ts
  getContent?: () => { content: string; mentionedUserIds: string[] };
```
`useImperativeHandle`(line 538~)의 반환 객체에 추가:
```ts
    getContent: () => {
      const json = editor?.getJSON() ?? { type: 'doc', content: [] };
      return { content: jsonToMarkdown(json).trim(), mentionedUserIds: collectMentionUserIds(json) };
    },
```
(`jsonToMarkdown`·`collectMentionUserIds`는 이미 import됨 — line 18, 27.)
`handleSubmit`(line 662~) 시작에 가드 추가(compose 모드는 폼 제출 무시):
```ts
    if (composeMode) return;
```

- [ ] **Step 6: 액션 버튼 숨김(첨부/투표/전송)**

JSX의 액션 버튼 3개를 `!composeMode`로 게이트. (이모지는 콘텐츠 삽입이라 유지.)
- 첨부 버튼 `<button ... title="파일 첨부">…</button>` + 그 아래 `<input ref={fileInputRef} .../>`(line 905-915) → `{!composeMode && (<>…</>)}`로 감싼다.
- 투표 버튼 `<button ... title="투표 만들기">…</button>`(line 952-961) → `{!composeMode && (…)}`.
- 전송 버튼 `<button type="submit" ... aria-label="전송">…</button>`(line 963-974) → `{!composeMode && (…)}`.

- [ ] **Step 7: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 통과.

- [ ] **Step 8: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx
git commit -m "feat(web): ChatInput compose 모드(자동메시지 재사용용 additive)"
```

### 4B. AutoMessageEditor가 ChatInput 재사용

- [ ] **Step 1: import 교체**

`AutoMessageEditor.tsx` 상단:
```ts
// 삭제: import { useEditor, EditorContent, type Editor } from '@tiptap/react';
// 삭제: import StarterKit from '@tiptap/starter-kit';
// 삭제: import Placeholder from '@tiptap/extension-placeholder';
// 삭제: import { tiptapToMarkdown } from '@/lib/tiptap-to-markdown';
// 삭제: Bold/Italic/Heading2/List/ListOrdered/Quote (lucide) — Toolbar 제거로 미사용
import { ChatInput, type ChatInputHandle } from '@/features/chat/components/ChatInput';
```
`X`(닫기 아이콘)는 유지.

- [ ] **Step 2: useEditor 제거 + ref 추가**

`const editor = useEditor({...})`(line 34-46) 블록 전체 삭제. 대신:
```ts
  const chatRef = useRef<ChatInputHandle>(null);
```
(`useRef`는 이미 import됨.) `useMemo`가 다른 곳에서 쓰이면 유지, 아니면 import 정리.

- [ ] **Step 3: handleSubmit 내용 추출 교체**

`handleSubmit`(line 62~)에서:
```ts
    if (!editor) return;                                  // 삭제
    ...
    const content = tiptapToMarkdown(editor.getJSON()).trim();   // 교체 ↓
```
→
```ts
    const content = (chatRef.current?.getContent().content ?? '').trim();
```
(나머지 검증·`onSave` 호출 그대로.)

- [ ] **Step 4: 에디터 JSX 교체**

메시지 블록(line 128-132)의 `<Toolbar editor={editor} />` + `<EditorContent editor={editor} />`를:
```tsx
            <div className="rounded-lg bg-[#2c2e35] [&_.ProseMirror]:min-h-[120px] [&_.ProseMirror]:px-3 [&_.ProseMirror]:py-2">
              <ChatInput
                ref={chatRef}
                composeMode
                classId={classId}
                channelName={null}
                initialContent={existing?.content ?? undefined}
                placeholder="자동 발송할 메시지를 작성하세요…"
                onSend={async () => {}}
              />
            </div>
```

- [ ] **Step 5: Toolbar/ToolbarBtn 데드코드 제거**

`Toolbar`(line 146-159)와 그 헬퍼 `ToolbarBtn`(있다면) 함수 정의 삭제(이 변경으로 호출처가 사라짐 — 내가 만든 orphan만 제거).

- [ ] **Step 6: typecheck + 수동 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 통과(미사용 import 없음).
수동(코드 리뷰): 모달 메시지 영역에 ChatInput 렌더(첨부/투표/전송 버튼 없음), `@`/`@@`/`#` 팝업·chip 동작, 저장 시 `getContent().content`가 `[@..](mention:id)` 임베드 생성, 편집 재로드 시 `initialContent`로 chip 복원, Enter=줄바꿈.

- [ ] **Step 7: 커밋**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageEditor.tsx
git commit -m "feat(web): 자동메시지 에디터를 ChatInput compose 모드로 교체(멘션/채널 지원)"
```

---

## Task 5: 통합 검증

- [ ] **Step 1: verify**

Run: `pnpm typecheck && pnpm lint`
Expected: typecheck 0, lint 0 error.

- [ ] **Step 2: 변경 도메인 테스트**

Run:
```
pnpm --filter @campfire/shared test -- mentions
pnpm --filter @campfire/web test -- markdown-to-tiptap
```
Expected: 통과.

- [ ] **Step 3: 회귀 점검(코드 리뷰)**
- ChatInput 기존 채팅 경로 불변: `composeMode` 미지정(undefined) 시 전송/Enter/첨부/투표/타이핑 모두 종전과 동일(분기는 전부 `composeMode` 가드 뒤).
- 비-멘션 자동메시지 발송 불변(fanout 0건 경로).
- 봇 발송 멘션이 fanout 가시성 필터(채널 접근권) 따름.

---

## 실행 후
- prod 실증: 자동메시지에 @멘션/#채널 설정 → cron 발송 시 대상자 알림(뱃지/푸시) + 채널 링크 렌더 + 편집 재로드 chip.

### 백로그 / 알려진 한계 (최종 적대적 리뷰 반영)
- **v1 스코프 외**: 자동메시지의 채널 `level=ALL` 구독자 푸시(멘션 수신자에게만 푸시).
- **편집 재로드 시 리치 포맷은 평문 마크다운으로 표시**: `markdownToTiptap`은 멘션/채널/그룹 임베드 + 단락만 노드로 복원한다. 굵게(`**`)·목록(`- `)·제목(`# `)·코드블록은 편집 화면에서 원시 마크다운 텍스트로 보인다(기존 에디터도 편집 시 전체 평문이라 회귀 아님·개선). **발송된 메시지는 `MarkdownContent`가 정상 렌더**하고, 저장 content도 `\n\n` 분리 수정으로 빈 줄 누적 없음. 완전 WYSIWYG 라운드트립이 필요하면 (a) compose 모드에서 리치 블록/마크 비활성 또는 (b) `markdownToTiptap`을 블록 마크다운까지 파싱하도록 확장.
- **`Message.mentions` 컬럼 미기록(LOW)**: 스케줄러는 chat-handler와 달리 `Message.mentions`를 채우지 않는다. 뱃지·하이라이트 권위는 `Notification` 행 + content 임베드라 기능 영향 없음. `Message.mentions`를 읽는 미래 소비처가 생기면 채워야 함.
- 그룹 슬러그 정규식 상한이 두 파서에서 다름(NIT): `markdown-to-tiptap`은 무제한, `parseContentMentions`는 40자. 슬러그가 짧아 라운드트립 무해.
