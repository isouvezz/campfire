# 콜론(:) 이모지 자동완성 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 입력창에서 `:키워드` 입력 시 디스코드식 이모지 자동완성 피커(표준+커스텀)를 띄워 글리프/`:name:`를 본문에 삽입한다.

**Architecture:** 순수 필터 함수(`emoji-match.ts`)는 단위테스트로 검증하고, raw `@tiptap/suggestion` 플러그인 기반 인라인 Extension이 `:` 트리거를 잡아 본문에 텍스트를 삽입한다. 후보 리스트·선택 상태·키보드 핸들링은 `ChatInput` 컴포넌트가 보유하여, 콜론이 일반 텍스트(URL/시간/`note:`)일 때 Enter 전송을 가로채지 않도록 "후보가 있을 때만" 인터셉트한다.

**Tech Stack:** Next.js 14 / TipTap 3 + `@tiptap/suggestion@3.22.4` / `@emoji-mart/data@1.2.1` / Vitest

---

## 설계 대비 변경점 (구현 시 적용)

스펙(`docs/superpowers/specs/2026-06-03-emoji-colon-autocomplete-design.md`)은 `EmojiSuggestion.ts`·`EmojiPopup.tsx`를 별도 파일로 제안했으나, **기존 `ChatInput.tsx` 컨벤션**(3개 멘션 suggestion·팝업이 모두 인라인, `useScrollSelectedIntoView`/`HighlightedName`가 파일 로컬)에 맞춰 **인라인 배치**한다. 동작은 스펙과 동일하다. 새 파일은 순수 함수 `emoji-match.ts` 하나뿐.

또한 스펙의 forwardRef-handle 팝업 패턴(멘션과 동일)은 **쓰지 않는다**. 콜론은 일반 텍스트에서 매우 흔하므로, 후보 선택 상태를 컴포넌트가 직접 들고 "후보 0개면 키 인터셉트 안 함"으로 처리해야 `note: hello` 입력 후 Enter가 전송으로 동작한다. (멘션은 `@`/`#`가 드물어 이 문제가 없어 handle 패턴을 유지.)

## File Structure

- **Create** `apps/web/src/features/chat/lib/emoji-match.ts` — `EmojiCandidate`/`StandardEmoji`/`CustomEmojiLite` 타입, `flattenStandardEmojis`, `filterEmojis`. 순수·테스트 대상. `matchScore`는 `mention-match.ts`에서 import(DRY).
- **Create** `apps/web/src/features/chat/lib/__tests__/emoji-match.test.ts` — 단위테스트.
- **Modify** `apps/web/src/features/chat/components/ChatInput.tsx` — 인라인 Suggestion Extension, 상태/ref, lazy data load, 후보 계산, 키보드 가드, 팝업 리스트 컴포넌트.

---

## Task 1: 이모지 필터 순수 함수 (`emoji-match.ts`)

**Files:**
- Create: `apps/web/src/features/chat/lib/emoji-match.ts`
- Test: `apps/web/src/features/chat/lib/__tests__/emoji-match.test.ts`
- Reference: `apps/web/src/features/chat/lib/mention-match.ts` (matchScore 재사용)

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/features/chat/lib/__tests__/emoji-match.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { flattenStandardEmojis, filterEmojis, type StandardEmoji } from '../emoji-match';

// @emoji-mart/data 축약 픽스처
const DATA = {
  categories: [], aliases: {}, sheet: { cols: 0, rows: 0 },
  emojis: {
    smile: { id: 'smile', name: 'Grinning Face with Smiling Eyes', keywords: ['happy', 'joy'], skins: [{ unified: '1f604', native: '😄' }], version: 1 },
    smiley: { id: 'smiley', name: 'Smiling Face', keywords: ['happy'], skins: [{ unified: '1f603', native: '😃' }], version: 1 },
    smirk: { id: 'smirk', name: 'Smirking Face', keywords: ['smug'], skins: [{ unified: '1f60f', native: '😏' }], version: 1 },
    fire: { id: 'fire', name: 'Fire', keywords: ['flame', 'lit'], skins: [{ unified: '1f525', native: '🔥' }], version: 1 },
  },
};

describe('flattenStandardEmojis', () => {
  it('id/name/native/keywords를 추출한다', () => {
    const list = flattenStandardEmojis(DATA);
    const smile = list.find((e) => e.id === 'smile');
    expect(smile).toBeDefined();
    expect(smile!.native).toBe('😄');
    expect(smile!.keywords).toContain('happy');
  });
});

describe('filterEmojis', () => {
  const std: StandardEmoji[] = flattenStandardEmojis(DATA);

  it('1글자 쿼리는 빈 배열(트리거 게이팅)', () => {
    expect(filterEmojis('s', std, [])).toEqual([]);
  });

  it(':smi → smile/smiley/smirk 포함, fire 제외', () => {
    const r = filterEmojis('smi', std, []);
    const ids = r.map((c) => c.label);
    expect(ids).toContain('smile');
    expect(ids).toContain('smiley');
    expect(ids).toContain('smirk');
    expect(ids).not.toContain('fire');
  });

  it('표준 이모지는 native 글리프를 insert/native에 담는다', () => {
    const r = filterEmojis('smile', std, []);
    const smile = r.find((c) => c.label === 'smile')!;
    expect(smile.type).toBe('standard');
    expect(smile.insert).toBe('😄');
    expect(smile.native).toBe('😄');
  });

  it('키워드 매치(happy)도 노출된다', () => {
    const ids = filterEmojis('happy', std, []).map((c) => c.label);
    expect(ids).toContain('smile');
    expect(ids).toContain('smiley');
  });

  it('커스텀 이모지는 :name: 토큰을 insert에 담고 imageUrl을 보존한다', () => {
    const r = filterEmojis('par', std, [{ name: 'partyparrot', imageUrl: 'https://x/p.gif' }]);
    const custom = r.find((c) => c.type === 'custom')!;
    expect(custom.label).toBe('partyparrot');
    expect(custom.insert).toBe(':partyparrot:');
    expect(custom.imageUrl).toBe('https://x/p.gif');
  });

  it('대문자 쿼리도 소문자처럼 매치', () => {
    expect(filterEmojis('SMI', std, []).map((c) => c.label)).toContain('smile');
  });

  it('limit으로 결과 개수를 제한한다', () => {
    expect(filterEmojis('a', std, [], 2).length).toBeLessThanOrEqual(2); // (a는 2글자 미만이 아님? → 아래 주의)
  });

  it('표준 id와 커스텀 name이 같아도 둘 다 노출(key 접두사로 구분)', () => {
    const r = filterEmojis('fire', std, [{ name: 'fire', imageUrl: 'https://x/f.png' }]);
    const keys = r.map((c) => c.key);
    expect(keys).toContain('std:fire');
    expect(keys).toContain('custom:fire');
  });
});
```

주의: 위 `limit` 테스트의 쿼리 `'a'`는 1글자라 게이팅에 걸려 항상 `[]`이 된다. 아래 구현에 맞춰 **이 케이스는 `'fi'`(2글자)로 작성**한다:

```ts
  it('limit으로 결과 개수를 제한한다', () => {
    const many: StandardEmoji[] = Array.from({ length: 10 }, (_, i) => ({
      id: `fire${i}`, name: `f${i}`, native: '🔥', keywords: ['fire'],
    }));
    expect(filterEmojis('fi', many, [], 3).length).toBe(3);
  });
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/features/chat/lib/__tests__/emoji-match.test.ts`
Expected: FAIL — `Cannot find module '../emoji-match'`.

- [ ] **Step 3: 구현**

`apps/web/src/features/chat/lib/emoji-match.ts`:

```ts
// 콜론(:) 이모지 자동완성 — 클라이언트 즉시 필터/랭킹. mention-match와 같은 패턴.
import type { EmojiMartData } from '@emoji-mart/data';
import { matchScore } from './mention-match';

/** @emoji-mart/data에서 평탄화한 표준 이모지 1건. */
export interface StandardEmoji { id: string; name: string; native: string; keywords: string[]; }

/** 클래스 커스텀 이모지(필터 입력용 최소 형태). */
export interface CustomEmojiLite { name: string; imageUrl: string; }

/** 팝업에 노출/삽입되는 후보. */
export interface EmojiCandidate {
  key: string;       // React key + 중복 구분: 'std:smile' | 'custom:foo'
  label: string;     // 리스트 표시명 (표준=id, 커스텀=name)
  insert: string;    // 본문 삽입 문자열 (표준=native 글리프, 커스텀=:name:)
  type: 'standard' | 'custom';
  native?: string;   // 표준 미리보기 글리프
  imageUrl?: string; // 커스텀 미리보기 이미지
}

/** @emoji-mart/data의 emojis 맵 → StandardEmoji[]. native(글리프)가 없는 항목은 제외. */
export function flattenStandardEmojis(data: EmojiMartData): StandardEmoji[] {
  const out: StandardEmoji[] = [];
  for (const e of Object.values(data.emojis)) {
    const native = e.skins?.[0]?.native;
    if (!native) continue;
    out.push({ id: e.id, name: e.name, native, keywords: e.keywords ?? [] });
  }
  return out;
}

/**
 * `:키워드` 쿼리로 표준+커스텀 이모지를 필터/랭킹. 2글자 미만이면 빈 배열(오발동 방지 2차 방어).
 * 표준은 id+keywords, 커스텀은 name으로 matchScore. 점수 내림차순 → label 길이 → 사전순. 상위 limit개.
 */
export function filterEmojis(
  rawQuery: string,
  standard: StandardEmoji[],
  custom: CustomEmojiLite[],
  limit = 20,
): EmojiCandidate[] {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2) return [];

  const scored: Array<{ c: EmojiCandidate; s: number }> = [];

  for (const e of standard) {
    const s = matchScore([e.id, ...e.keywords], q);
    if (s > 0) {
      scored.push({ c: { key: `std:${e.id}`, label: e.id, insert: e.native, type: 'standard', native: e.native }, s });
    }
  }
  for (const e of custom) {
    const s = matchScore([e.name], q);
    if (s > 0) {
      scored.push({ c: { key: `custom:${e.name}`, label: e.name, insert: `:${e.name}:`, type: 'custom', imageUrl: e.imageUrl }, s });
    }
  }

  scored.sort((a, b) => b.s - a.s || a.c.label.length - b.c.label.length || a.c.label.localeCompare(b.c.label));
  return scored.slice(0, limit).map((x) => x.c);
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/features/chat/lib/__tests__/emoji-match.test.ts`
Expected: PASS (모든 테스트).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/lib/emoji-match.ts apps/web/src/features/chat/lib/__tests__/emoji-match.test.ts
env -u NODE_OPTIONS git commit -m "feat(web): 이모지 콜론 자동완성 필터 함수 + 테스트" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 2: ChatInput에 Suggestion Extension + 상태/데이터 배선

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

이 Task는 트리거·상태·데이터까지 배선하고, 팝업 UI는 Task 3에서 붙인다. Task 2 종료 시점엔 `:smi` 입력해도 팝업은 안 보이지만, 콘솔/리액트 devtools로 `emojiPopup` 상태가 갱신됨을 확인할 수 있고 기존 동작은 깨지지 않는다.

- [ ] **Step 1: import 추가**

`ChatInput.tsx` 상단 import 블록에 추가 (line 16 `PluginKey` import 다음, line 20 mention-match import 옆):

```ts
import Suggestion from '@tiptap/suggestion';
import { filterEmojis, flattenStandardEmojis, type EmojiCandidate, type StandardEmoji, type CustomEmojiLite } from '../lib/emoji-match';
import { useCustomEmojiCtx } from './CustomEmojiContext';
```

- [ ] **Step 2: 표준 이모지 모듈 캐시 추가**

`ChatInput.tsx`에서 `const lowlight = createLowlight(common);`(line 29) 아래에 추가:

```ts
// 표준 이모지(@emoji-mart/data ~100KB)는 첫 ':' 트리거 시 1회만 동적 import + 평탄화 후 모듈 캐시.
let standardEmojiCache: StandardEmoji[] | null = null;
```

- [ ] **Step 3: 컴포넌트 상태/ref 추가**

`ChatInput` 함수 본문에서 채널 멘션 state 선언부(line 96 `const [channelMentionPopup, ...]`) 바로 아래에 추가:

```ts
  // 이모지 콜론(:) 자동완성 — 멘션과 달리 본문에 텍스트(글리프/:name:)를 삽입.
  // 콜론은 일반 텍스트에 흔하므로 선택 상태를 컴포넌트가 직접 보유하고, "후보가 있을 때만"
  // 키 인터셉트한다(후보 0개면 Enter는 전송으로 흘려보냄).
  const [emojiPopup, setEmojiPopup] = useState<{ query: string } | null>(null);
  const [emojiSelectedIndex, setEmojiSelectedIndex] = useState(0);
  const [standardEmojis, setStandardEmojis] = useState<StandardEmoji[]>(() => standardEmojiCache ?? []);
  const emojiCommandRef = useRef<((attrs: { insert: string }) => void) | null>(null);
```

- [ ] **Step 4: 커스텀 이모지 후보 + 후보 계산 + 스테일 클로저용 ref**

`ChatInput` 본문에서 `const { members: mentionMembers, ... } = useMentionData(classId ?? null);`(line 424) 아래에 추가:

```ts
  // 커스텀 이모지(클래스별) — EmojiPicker와 동일 컨텍스트. :name: 토큰으로 삽입/렌더된다.
  const { items: customEmojiItems } = useCustomEmojiCtx();
  const customEmojis = useMemo<CustomEmojiLite[]>(
    () => customEmojiItems.map((e) => ({ name: e.name, imageUrl: e.imageUrl })),
    [customEmojiItems],
  );
  // 현재 쿼리에 대한 후보 — 팝업 렌더 + 키보드 핸들링 공용.
  const emojiCandidates = useMemo<EmojiCandidate[]>(
    () => (emojiPopup ? filterEmojis(emojiPopup.query, standardEmojis, customEmojis) : []),
    [emojiPopup, standardEmojis, customEmojis],
  );
  // editorProps.handleKeyDown / Suggestion.onKeyDown은 useEditor 초기화 클로저(=stale)라 ref로 최신값 접근.
  const emojiCandidatesRef = useRef(emojiCandidates);
  emojiCandidatesRef.current = emojiCandidates;
  const emojiSelectedIndexRef = useRef(emojiSelectedIndex);
  emojiSelectedIndexRef.current = emojiSelectedIndex;
  const emojiHasItemsRef = useRef(false);
  emojiHasItemsRef.current = emojiCandidates.length > 0;

  // 쿼리 변경 시 선택 인덱스 초기화.
  useEffect(() => { setEmojiSelectedIndex(0); }, [emojiPopup?.query]);

  // 첫 ':' 트리거 시 표준 이모지 데이터 1회 로드(번들 초기 영향 0). 실패 시 커스텀만 동작.
  useEffect(() => {
    if (!emojiPopup || standardEmojiCache) return;
    let cancelled = false;
    void import('@emoji-mart/data').then((m) => {
      standardEmojiCache = flattenStandardEmojis(m.default);
      if (!cancelled) setStandardEmojis(standardEmojiCache);
    }).catch(() => { /* 데이터 로드 실패: 커스텀 이모지만 노출 */ });
    return () => { cancelled = true; };
  }, [emojiPopup]);
```

주의: `m.default`의 타입. `@emoji-mart/data`의 기본 export는 `EmojiMartData`로 추론되지 않을 수 있다. Step 8(검증)에서 typecheck 시 `m.default` 타입 에러가 나면 `flattenStandardEmojis(m.default as unknown as import('@emoji-mart/data').EmojiMartData)`로 캐스팅한다(`any` 금지 — `unknown` 경유).

- [ ] **Step 5: Suggestion Extension을 extensions 배열에 인라인 추가**

`ChatInput.tsx` extensions 배열에서 채널 멘션 블록 끝(line 306 `}),`) 다음, 배열 닫힘 `],`(line 307) 직전에 추가:

```ts
      // 이모지 콜론(:) 자동완성 — Mention(노드/칩)이 아니라 raw Suggestion 플러그인으로
      // 본문에 텍스트(글리프 or :name:)를 삽입한다. 잔여 노드 타입을 만들지 않는다.
      Extension.create({
        name: 'emojiColonSuggestion',
        addProseMirrorPlugins() {
          return [
            Suggestion<string, { insert: string }>({
              editor: this.editor,
              char: ':',
              pluginKey: new PluginKey('emojiColon'),
              allowSpaces: false,
              startOfLine: false,
              // ':' 직전이 영숫자면 차단 → http:// (p:) · 3:30 등 오발동 방지.
              allow: ({ state, range }) => {
                const before = state.doc.textBetween(Math.max(0, range.from - 1), range.from, undefined, '￼');
                return !/[A-Za-z0-9]/.test(before);
              },
              items: ({ query }) => [query], // 실제 필터는 컴포넌트가 수행(프리로드 캐시 접근).
              command: ({ editor: e, range, props }) => {
                // 글리프/:name: 뒤에 공백 1개 — 다음 입력 분리(디스코드 동일).
                e.chain().focus().insertContentAt(range, `${props.insert} `).run();
              },
              render: () => ({
                onStart: (props) => { emojiCommandRef.current = props.command; setEmojiPopup({ query: props.query }); },
                onUpdate: (props) => { emojiCommandRef.current = props.command; setEmojiPopup({ query: props.query }); },
                onKeyDown: ({ event }) => {
                  const cands = emojiCandidatesRef.current;
                  if (cands.length === 0) return false; // 후보 없으면 일반 키 동작(전송 등) 유지
                  const key = event.key;
                  if (key === 'Escape') { setEmojiPopup(null); return true; }
                  if (key === 'ArrowDown') { setEmojiSelectedIndex((i) => Math.min(i + 1, cands.length - 1)); return true; }
                  if (key === 'ArrowUp') { setEmojiSelectedIndex((i) => Math.max(i - 1, 0)); return true; }
                  if (key === 'Enter' || key === 'Tab') {
                    const sel = cands[emojiSelectedIndexRef.current];
                    if (sel) emojiCommandRef.current?.({ insert: sel.insert });
                    setEmojiPopup(null);
                    return true;
                  }
                  return false;
                },
                onExit: () => { emojiCommandRef.current = null; setEmojiPopup(null); },
              }),
            }),
          ];
        },
      }),
```

- [ ] **Step 6: handleKeyDown 가드에 이모지 후보 조건 추가**

`ChatInput.tsx` editorProps.handleKeyDown의 멘션 가드(line 352)를 수정:

```ts
        // mention/group/channel popup 또는 이모지 후보가 있으면 Enter/Tab/Arrow를 suggestion onKeyDown에 양보.
        // 이모지는 "후보가 있을 때만"(emojiHasItemsRef) — 콜론이 일반 텍스트일 땐 전송을 막지 않는다.
        if (mentionPopupRef.current || groupMentionPopupRef.current || channelMentionPopupRef.current || emojiHasItemsRef.current) {
          return false;
        }
```

- [ ] **Step 7: 타입체크(팝업 없이) 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS. 실패 시 Step 4 주의의 `unknown` 캐스팅 적용. `emojiSelectedIndex`/`customEmojis`가 아직 JSX에서 미사용이라 "unused" 경고가 날 수 있으나 Task 3에서 사용하므로, 이 단계에서 lint가 unused로 막으면 Step만 통과시키기 위해 Task 3을 곧장 진행한다(커밋은 Task 3 끝에서 함께).

- [ ] **Step 8: 빌드 깨지지 않음 확인 후 다음 Task로**

이 Task는 단독 커밋하지 않고 Task 3 완료 후 함께 커밋한다(UI 미연결 상태의 중간 커밋 방지). 진행: Task 3.

---

## Task 3: 이모지 팝업 리스트 UI + 마운트

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

- [ ] **Step 1: 팝업 리스트 컴포넌트 추가**

`ChatInput.tsx` 파일 하단, `ChannelMentionPopupWrapper` 정의(line 1020 `});`) 다음에 추가. `useScrollSelectedIntoView`(line 933)는 같은 파일이라 그대로 호출 가능:

```tsx
// 이모지 콜론(:) 후보 리스트. 멘션 팝업과 달리 선택 상태는 부모(ChatInput)가 들고,
// 여기선 표시 + hover/click만 담당한다(forwardRef handle 불필요).
function EmojiPopupList({
  items, selectedIndex, onHover, onSelect,
}: {
  items: EmojiCandidate[];
  selectedIndex: number;
  onHover: (index: number) => void;
  onSelect: (item: EmojiCandidate) => void;
}) {
  const listRef = useScrollSelectedIntoView(selectedIndex);
  if (items.length === 0) return null;
  return (
    <div ref={listRef} className="absolute bottom-full left-0 right-0 mb-1 w-auto sm:w-72 sm:right-auto max-h-64 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl z-50">
      <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-zinc-500">이모지</div>
      {items.map((item, i) => (
        <button
          key={item.key}
          type="button"
          data-idx={i}
          onMouseEnter={() => onHover(i)}
          onClick={() => onSelect(item)}
          className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm ${
            i === selectedIndex ? 'bg-zinc-700 text-white' : 'text-zinc-300 hover:bg-zinc-700/50'
          }`}
        >
          {item.type === 'custom' ? (
            <img src={item.imageUrl} alt="" className="h-6 w-6 shrink-0 object-contain" draggable={false} />
          ) : (
            <span className="w-6 shrink-0 text-center text-lg leading-none">{item.native}</span>
          )}
          <span className="min-w-0 flex-1 truncate">:{item.label}:</span>
          {item.type === 'custom' && (
            <span className="shrink-0 rounded bg-indigo-500/20 px-1 text-[9px] text-indigo-300">커스텀</span>
          )}
        </button>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: 팝업 마운트(JSX)**

`ChatInput.tsx` 채널 멘션 팝업 마운트 블록(line 690~700) 다음에 추가:

```tsx
      {/* 이모지 콜론(:) 후보 */}
      {emojiPopup && emojiCandidates.length > 0 && (
        <EmojiPopupList
          items={emojiCandidates}
          selectedIndex={emojiSelectedIndex}
          onHover={setEmojiSelectedIndex}
          onSelect={(item) => { emojiCommandRef.current?.({ insert: item.insert }); setEmojiPopup(null); }}
        />
      )}
```

- [ ] **Step 3: 타입체크 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS — `emojiSelectedIndex`/`customEmojis`/`emojiCandidates` 모두 사용됨.

- [ ] **Step 4: lint 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web lint`
Expected: PASS (no errors).

- [ ] **Step 5: 전체 web 단위테스트 통과 확인(회귀 없음)**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/features/chat`
Expected: PASS — 기존 chat 테스트 + 새 emoji-match 테스트 전부 통과.

- [ ] **Step 6: 커밋(Task 2+3 함께)**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx
env -u NODE_OPTIONS git commit -m "feat(web): 채팅 입력창 콜론(:) 이모지 자동완성 피커" \
  -m "디스코드식 — :키워드 입력 시 표준+커스텀 이모지 후보 노출, 방향키/마우스 선택, 글리프/:name: 삽입." \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: 로컬 빌드 검증 + 수동/E2E 확인

**Files:** (없음 — 검증만)

- [ ] **Step 1: web 빌드 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web build`
Expected: 빌드 성공. `@emoji-mart/data`가 별도 청크로 분리(동적 import)되어 메인 번들 크기 증가 없음.

- [ ] **Step 2: 수동 시나리오 점검(로컬 dev 또는 배포 후 운영 Playwright)**

다음을 확인:
1. `:smi` 입력 → 후보 팝업에 smile/smiley/smirk류 노출, 각 행에 글리프 + `:label:`.
2. ArrowDown/ArrowUp으로 선택 이동 + 하단 도달 시 스크롤 따라옴.
3. Enter 또는 클릭 → 글리프가 본문에 삽입되고 팝업 닫힘.
4. 커스텀 이모지 있는 클래스에서 `:커스텀명` → `:name:` 삽입 → 전송 후 메시지에 이미지로 렌더.
5. **오발동 없음**: `http://example` 입력 시 `:` 직후에도 팝업 미노출. `note: 안녕` 입력 후 Enter → 정상 전송(팝업이 Enter를 가로채지 않음).
6. 기존 `@`/`@@`/`#` 멘션 자동완성 정상 동작(회귀 없음).

- [ ] **Step 3: 최종 코드리뷰 → 머지 → 배포**

`superpowers:finishing-a-development-branch` 또는 세션 흐름에 따라 PR 생성 → 사용자 승인 후 머지 → 운영 배포 + 검증.

---

## Self-Review (작성자 점검 결과)

**1. 스펙 커버리지:**
- 콜론+키워드 후보 실시간 → Task 2(Suggestion onUpdate) + Task 3(팝업). ✅
- `:smi`→smile/smiley/smirk → Task 1 `filterEmojis` + 테스트. ✅
- 방향키/마우스 탐색 + 미리보기+이름 → Task 3(`EmojiPopupList`, `useScrollSelectedIntoView`, hover). ✅
- 엔터/클릭 삽입 + 닫힘 → Task 2 onKeyDown/command + Task 3 onSelect. ✅
- 표준+커스텀 둘 다 → Task 1 `filterEmojis`(custom 인자) + Task 2 `customEmojis`. ✅
- 2글자 게이팅 + 공백 종료 + URL/시간 방어 → Task 1 length<2, Task 2 `allowSpaces:false`/`allow`. ✅
- 표준=글리프 / 커스텀=`:name:` 삽입 → Task 1 `insert` 필드. ✅
- lazy data load → Task 2 Step 4 effect + 모듈 캐시. ✅

**2. 플레이스홀더 스캔:** 모든 코드 스텝에 실제 코드 포함. "적절히 처리" 류 없음. ✅

**3. 타입 일관성:** `EmojiCandidate`/`StandardEmoji`/`CustomEmojiLite` 정의(Task 1)와 사용(Task 2/3) 일치. `filterEmojis(query, standard, custom, limit)` 시그니처 일관. `emojiCommandRef`는 `{ insert: string }`로 통일. `Suggestion<string, { insert: string }>` 제네릭과 `command`/`onKeyDown`의 `{ insert }` 일치. ✅

**4. 비범위(YAGNI) 준수:** 최근 사용/스킨톤/이모티콘 치환/카테고리 그룹핑 제외. ✅
