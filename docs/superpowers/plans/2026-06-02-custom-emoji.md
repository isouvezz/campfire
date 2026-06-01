# 클래스 커스텀 이모지 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 클래스 구성원이 이미지(GIF 포함)를 업로드해 `:이름:`으로 메시지·리액션에 쓰는 슬랙식 커스텀 이모지.

**Architecture:** `:name:`은 콘텐츠/리액션에 그대로 저장하고 표시 시점에 클래스 커스텀 이모지 맵으로 `<img>` 치환. 신규 `CustomEmoji` 모델 + 업로드/조회/삭제 API + 표시 통합. 업로드는 기존 OCI/로컬 헬퍼 재사용.

**Tech Stack:** Next.js 14, Prisma, emoji-mart, react-markdown, vitest.

**Spec:** `docs/superpowers/specs/2026-06-02-custom-emoji-design.md`

**환경 주의:** stale NODE_OPTIONS로 node/husky가 깨짐 — 모든 pnpm/git-commit 앞에 `unset NODE_OPTIONS`. commitlint: **한글 subject**(대문자 라틴 시작 거부), body 줄 ≤100자. 빌드는 lint도 강제하므로 커밋 전 `pnpm --filter @campfire/web lint`도 확인.

---

## File Structure

**신규**
- `packages/shared/src/custom-emoji.ts` — name 정규식·검증·상수.
- `packages/shared/src/__tests__/custom-emoji.test.ts`
- `prisma/migrations/<ts>_add_custom_emoji/migration.sql`
- `apps/web/src/app/api/v1/classes/[classId]/custom-emoji/route.ts` — GET/POST.
- `apps/web/src/app/api/v1/classes/[classId]/custom-emoji/[emojiId]/route.ts` — DELETE.
- `apps/web/src/features/chat/hooks/useCustomEmoji.ts` — 맵 로드/캐시.
- `apps/web/src/features/chat/components/CustomEmojiContext.tsx` — provider + `useCustomEmojiMap()`.
- `apps/web/src/features/chat/components/CustomEmojiUploadModal.tsx` — 등록/목록/삭제 UI.
- `apps/web/src/features/chat/lib/render-custom-emoji.tsx` — `:name:`→이미지 토큰 치환 순수 헬퍼 + 테스트.

**수정**
- `prisma/schema.prisma` — CustomEmoji + Class/User 역참조.
- `apps/web/src/features/chat/components/EmojiPicker.tsx` — custom 주입 + "이모지 추가" + onSelect `:name:`.
- `apps/web/src/features/chat/components/MarkdownContent.tsx` — `:name:` 이미지 렌더.
- `apps/web/src/features/chat/components/ReactionBar.tsx` — 커스텀 리액션 이미지.
- `apps/web/src/features/chat/components/ChatPanel.tsx` — CustomEmojiProvider로 감싸기(classId).

---

## Task 1: 공유 검증 `custom-emoji`

**Files:** Create `packages/shared/src/custom-emoji.ts` + `packages/shared/src/__tests__/custom-emoji.test.ts`. Modify `packages/shared/src/index.ts`(barrel가 wildcard면 불필요 — 확인).

- [ ] **Step 1: 실패 테스트**
```ts
import { describe, it, expect } from 'vitest';
import { isValidCustomEmojiName, CUSTOM_EMOJI_MAX_BYTES, CUSTOM_EMOJI_PER_CLASS_MAX, CUSTOM_EMOJI_ALLOWED_MIME } from '../custom-emoji';

describe('isValidCustomEmojiName', () => {
  it('유효: 소문자 영숫자 _ - 2~31자', () => {
    expect(isValidCustomEmojiName('party_parrot')).toBe(true);
    expect(isValidCustomEmojiName('lgtm-2')).toBe(true);
    expect(isValidCustomEmojiName('ab')).toBe(true);
  });
  it('무효: 대문자·콜론·공백·시작기호·1자·31자초과', () => {
    expect(isValidCustomEmojiName('Party')).toBe(false);
    expect(isValidCustomEmojiName(':x:')).toBe(false);
    expect(isValidCustomEmojiName('a b')).toBe(false);
    expect(isValidCustomEmojiName('_x')).toBe(false);
    expect(isValidCustomEmojiName('a')).toBe(false);
    expect(isValidCustomEmojiName('a'.repeat(32))).toBe(false);
  });
  it('상수', () => {
    expect(CUSTOM_EMOJI_MAX_BYTES).toBe(256 * 1024);
    expect(CUSTOM_EMOJI_PER_CLASS_MAX).toBe(200);
    expect(CUSTOM_EMOJI_ALLOWED_MIME).toContain('image/gif');
  });
});
```

- [ ] **Step 2:** `unset NODE_OPTIONS && pnpm --filter @campfire/shared test -- custom-emoji` → FAIL.

- [ ] **Step 3: 구현** `packages/shared/src/custom-emoji.ts`:
```ts
/** 커스텀 이모지 이름: 소문자 영숫자로 시작, 2~31자, _ - 허용. 콜론 없이 저장. */
export const CUSTOM_EMOJI_NAME_RE = /^[a-z0-9][a-z0-9_-]{1,30}$/;
export function isValidCustomEmojiName(name: string): boolean {
  return CUSTOM_EMOJI_NAME_RE.test(name);
}
export const CUSTOM_EMOJI_MAX_BYTES = 256 * 1024;
export const CUSTOM_EMOJI_PER_CLASS_MAX = 200;
export const CUSTOM_EMOJI_ALLOWED_MIME = ['image/png', 'image/webp', 'image/jpeg', 'image/gif'] as const;
export const CUSTOM_EMOJI_MIME_EXT: Record<string, string> = {
  'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/gif': 'gif',
};
```
`packages/shared/src/index.ts`가 명시적 re-export 목록이면 `export * from './custom-emoji';` 추가(다른 모듈 패턴 따름).

- [ ] **Step 4:** test PASS. **Step 5: 커밋** `feat(shared): 커스텀 이모지 이름 검증·상수`.

---

## Task 2: Prisma 마이그레이션 (⚠️ Review Gate — 적용은 오너 승인 후)

**Files:** Modify `prisma/schema.prisma`; Create migration.

- [ ] **Step 1: 모델 추가** — `prisma/schema.prisma`:
```prisma
model CustomEmoji {
  id          String   @id @default(uuid())
  classId     String   @map("class_id")
  name        String   @db.VarChar(48)
  imageUrl    String   @map("image_url") @db.VarChar(500)
  mimeType    String   @map("mime_type") @db.VarChar(64)
  createdById String   @map("created_by_id")
  createdAt   DateTime @default(now()) @map("created_at")

  class     Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  createdBy User  @relation("CustomEmojiCreator", fields: [createdById], references: [id])

  @@unique([classId, name])
  @@index([classId])
  @@map("custom_emojis")
}
```
`Class`에 `customEmojis CustomEmoji[]`, `User`에 `customEmojis CustomEmoji[] @relation("CustomEmojiCreator")` 추가.

- [ ] **Step 2: 오프라인 마이그레이션 생성** ([[reference_offline_prisma_migration]]):
```bash
unset NODE_OPTIONS
mkdir -p prisma/migrations/20260602120000_add_custom_emoji
pnpm prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/20260602120000_add_custom_emoji/migration.sql || true
```
diff가 DB/shadow 필요로 실패하면 손으로 SQL 작성:
```sql
-- CreateTable
CREATE TABLE "custom_emojis" (
  "id" TEXT NOT NULL,
  "class_id" TEXT NOT NULL,
  "name" VARCHAR(48) NOT NULL,
  "image_url" VARCHAR(500) NOT NULL,
  "mime_type" VARCHAR(64) NOT NULL,
  "created_by_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "custom_emojis_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "custom_emojis_class_id_name_key" ON "custom_emojis"("class_id", "name");
CREATE INDEX "custom_emojis_class_id_idx" ON "custom_emojis"("class_id");
ALTER TABLE "custom_emojis" ADD CONSTRAINT "custom_emojis_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "custom_emojis" ADD CONSTRAINT "custom_emojis_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```
READ 생성된 SQL이 custom_emojis만 만드는지 확인(다른 테이블 변경 시 STOP/보고).

- [ ] **Step 3:** `unset NODE_OPTIONS && pnpm prisma generate && pnpm --filter @campfire/web typecheck` → 0 errors.
- [ ] **Step 4: 커밋** `feat(db): 커스텀 이모지 테이블 (Review Gate)`.

> 컨트롤러: 운영 적용 전 오너 승인.

---

## Task 3: 커스텀 이모지 API (GET/POST/DELETE)

**Files:** Create route.ts (GET/POST) + [emojiId]/route.ts (DELETE).

> 업로드는 `apps/web/src/app/api/v1/upload/route.ts`의 `uploadToOci`/`uploadToLocal`/`USE_OCI_STORAGE` 패턴을 그대로 따른다(구현 subagent가 그 파일을 읽고 복제). 권한 가드는 messages route GET의 enrollment+`canAccessChannelContent` 대신, 클래스 멤버십(enrollment) 확인만으로 충분(이모지는 클래스 전체 공유).

- [ ] **Step 1: GET/POST** `apps/web/src/app/api/v1/classes/[classId]/custom-emoji/route.ts`
  - GET: auth → enrollment(클래스) 확인(없으면 403) → `prisma.customEmoji.findMany({ where:{classId}, orderBy:{createdAt:'desc'}, select:{id,name,imageUrl,mimeType} })` → `{ data: { emojis } }`.
  - POST: auth → enrollment(누구나) → `formData`(file + name). 검증: `isValidCustomEmojiName(name)`(400), mime ∈ `CUSTOM_EMOJI_ALLOWED_MIME`(400), `file.size ≤ CUSTOM_EMOJI_MAX_BYTES`(400), `(classId,name)` 기존 존재 시 409, 클래스 개수 ≥ `CUSTOM_EMOJI_PER_CLASS_MAX` 시 409. 업로드(`custom-emoji/{classId}/{uuid}.{ext}` — ext는 `CUSTOM_EMOJI_MIME_EXT[mime]`) → `prisma.customEmoji.create` → 201 + emoji DTO. `@campfire/shared`에서 검증 상수 import.

- [ ] **Step 2: DELETE** `.../custom-emoji/[emojiId]/route.ts`
  - auth → emoji 조회(classId 일치) → 권한: `emoji.createdById === session.user.id` 또는 `isManagementRole(enrollment.role)` 또는 ADMIN. 아니면 403. → `prisma.customEmoji.delete`. (스토리지 객체 삭제는 생략 — best-effort 미구현, 비범위.)

- [ ] **Step 3:** `unset NODE_OPTIONS && pnpm --filter @campfire/web typecheck` → 0. (DB 의존이라 단위테스트 대신 typecheck + 배포 후 런타임 검증.)
- [ ] **Step 4: 커밋** `feat(web): 커스텀 이모지 등록·조회·삭제 API`.

---

## Task 4: `:name:`→이미지 토큰 치환 순수 헬퍼

**Files:** Create `apps/web/src/features/chat/lib/render-custom-emoji.tsx` + 테스트.

> MarkdownContent·ReactionBar가 공유할 순수 변환. 문자열 + 맵 → ReactNode 배열(`:name:`은 `<img>`, 나머지는 문자열). 코드펜스 처리는 호출처(MarkdownContent는 code 컴포넌트에서 텍스트만 처리하므로 inline code는 자동 제외; 단순 토큰 스캔으로 충분).

- [ ] **Step 1: 실패 테스트**
```tsx
import { describe, it, expect } from 'vitest';
import { renderWithCustomEmoji } from '../render-custom-emoji';

const map = new Map([['parrot', { url: 'https://x/p.gif', mimeType: 'image/gif' }]]);
describe('renderWithCustomEmoji', () => {
  it('매칭되는 :name:은 img 노드, 나머지는 문자열', () => {
    const out = renderWithCustomEmoji('hi :parrot: there', map);
    // out: ['hi ', <img>, ' there'] — img alt가 :parrot:
    const img = out.find((n: any) => n && n.type === 'img');
    expect(img).toBeTruthy();
    expect(out[0]).toBe('hi ');
  });
  it('미매칭 :foo:는 문자열 그대로', () => {
    const out = renderWithCustomEmoji('a :foo: b', map);
    expect(out.join('')).toContain(':foo:');
  });
  it('맵 비면 원문 1개', () => {
    expect(renderWithCustomEmoji('plain', new Map())).toEqual(['plain']);
  });
});
```

- [ ] **Step 2:** FAIL.

- [ ] **Step 3: 구현** `render-custom-emoji.tsx`:
```tsx
import type { ReactNode } from 'react';

export interface CustomEmojiEntry { url: string; mimeType: string; }

/** 문자열에서 :name: 토큰을 클래스 맵으로 이미지화. 미매칭/일반 텍스트는 문자열 유지. */
export function renderWithCustomEmoji(text: string, map: Map<string, CustomEmojiEntry>): ReactNode[] {
  if (!text) return [text];
  const parts = text.split(/(:[a-z0-9][a-z0-9_-]{1,30}:)/g);
  if (parts.length === 1) return [text];
  return parts.map((part, i) => {
    const m = /^:([a-z0-9][a-z0-9_-]{1,30}):$/.exec(part);
    const hit = m ? map.get(m[1]) : undefined;
    if (hit) {
      return (
        <img
          key={i}
          src={hit.url}
          alt={part}
          title={part}
          className="inline-block h-5 w-5 align-text-bottom"
          draggable={false}
        />
      );
    }
    return part;
  });
}
```

- [ ] **Step 4:** test PASS. **Step 5: 커밋** `feat(web): 커스텀 이모지 :name: 이미지 치환 헬퍼`.

---

## Task 5: `useCustomEmoji` 훅 + Context

**Files:** Create `hooks/useCustomEmoji.ts` + `components/CustomEmojiContext.tsx`.

- [ ] **Step 1: 훅** `useCustomEmoji.ts`
```ts
'use client';
import { useCallback, useEffect, useState } from 'react';
import type { CustomEmojiEntry } from '../lib/render-custom-emoji';

export interface CustomEmojiItem { id: string; name: string; imageUrl: string; mimeType: string; }

export function useCustomEmoji(classId: string | null) {
  const [items, setItems] = useState<CustomEmojiItem[]>([]);
  const load = useCallback(async () => {
    if (!classId) { setItems([]); return; }
    try {
      const res = await fetch(`/api/v1/classes/${classId}/custom-emoji`);
      if (res.ok) { const j = await res.json() as { data: { emojis: CustomEmojiItem[] } }; setItems(j.data.emojis); }
    } catch { /* ignore */ }
  }, [classId]);
  useEffect(() => { void load(); }, [load]);
  // 등록/삭제 후 갱신 신호
  useEffect(() => {
    function onChanged() { void load(); }
    window.addEventListener('custom-emoji-changed', onChanged);
    return () => window.removeEventListener('custom-emoji-changed', onChanged);
  }, [load]);
  const map = new Map<string, CustomEmojiEntry>(items.map((e) => [e.name, { url: e.imageUrl, mimeType: e.mimeType }]));
  return { items, map, reload: load };
}
```

- [ ] **Step 2: Context** `CustomEmojiContext.tsx`
```tsx
'use client';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { useCustomEmoji, type CustomEmojiItem } from '../hooks/useCustomEmoji';
import type { CustomEmojiEntry } from '../lib/render-custom-emoji';

interface Ctx { classId: string | null; items: CustomEmojiItem[]; map: Map<string, CustomEmojiEntry>; reload: () => Promise<void>; }
const CustomEmojiCtx = createContext<Ctx>({ classId: null, items: [], map: new Map(), reload: async () => {} });

export function CustomEmojiProvider({ classId, children }: { classId: string | null; children: ReactNode }) {
  const { items, map, reload } = useCustomEmoji(classId);
  return <CustomEmojiCtx.Provider value={{ classId, items, map, reload }}>{children}</CustomEmojiCtx.Provider>;
}
export function useCustomEmojiCtx(): Ctx { return useContext(CustomEmojiCtx); }
```
(provider 밖에서 쓰는 컴포넌트는 빈 맵 → 커스텀 미표시, 안전.)

- [ ] **Step 3:** typecheck 0. **Step 4: 커밋** `feat(web): 커스텀 이모지 훅·컨텍스트`.

---

## Task 6: ChatPanel에 Provider 연결

**Files:** Modify `ChatPanel.tsx`.

- [ ] **Step 1:** ChatPanel 최상위 반환 JSX를 `<CustomEmojiProvider classId={classId}>...</CustomEmojiProvider>`로 감싼다(메시지·리액션·피커가 모두 하위에 있도록). import 추가.
- [ ] **Step 2:** typecheck 0. **Step 3: 커밋** `feat(web): 채팅 패널에 커스텀 이모지 컨텍스트 연결`.

---

## Task 7: MarkdownContent — `:name:` 이미지 렌더

**Files:** Modify `MarkdownContent.tsx`.

> 현재 `p` 컴포넌트가 `highlightMentions(children)`로 문자열을 처리한다. 멘션 처리 후 남는 문자열 조각에 커스텀 이모지 치환을 적용한다.

- [ ] **Step 1:** `useCustomEmojiCtx()`로 맵을 얻고, `highlightMentions`가 반환하는 문자열 part들(멘션이 아닌 일반 텍스트)에 `renderWithCustomEmoji(part, map)`를 적용하도록 확장. 구체: `highlightMentions`의 `return part;`(일반 텍스트 분기)와 split의 비멘션 조각을 `renderWithCustomEmoji`로 감싼다. 멘션 토큰은 그대로 유지. 맵이 비면 `renderWithCustomEmoji`가 원문 배열 반환이라 무영향.
  - `MarkdownContent`가 memo라 `map`을 deps에 포함해야 갱신됨 — `useMemo` deps에 map(또는 items 길이/식별자) 추가. map 객체는 매 렌더 새로 생성되므로, context에서 `items`를 deps로 쓰거나 map을 useMemo로 안정화(컨텍스트 훅에서 `map`을 useMemo로 만들 것 — Task 5 보완: useCustomEmoji에서 `const map = useMemo(()=>..., [items])`).
- [ ] **Step 2:** typecheck 0 + (있으면) MarkdownContent 테스트 갱신: 커스텀 맵 provider로 감싸 `:parrot:`이 img로 렌더되는지.
- [ ] **Step 3: 커밋** `feat(web): 메시지 본문 커스텀 이모지 이미지 렌더`.

> Task 5의 `useCustomEmoji`에서 `map`을 `useMemo(() => new Map(...), [items])`로 감싸도록 수정(렌더 안정성). 이 Task에서 함께 처리.

---

## Task 8: ReactionBar — 커스텀 리액션 이미지

**Files:** Modify `ReactionBar.tsx`.

- [ ] **Step 1:** `useCustomEmojiCtx()` 맵 사용. 칩의 `<span>{r.emoji}</span>`를: `r.emoji`가 `/^:([a-z0-9][a-z0-9_-]{1,30}):$/` 매칭 + 맵에 있으면 `<img src={url} alt={r.emoji} className="inline-block h-4 w-4 align-text-bottom" />`, 아니면 기존 `<span>`. `aria-label`도 emoji 텍스트 유지.
- [ ] **Step 2:** typecheck 0. **Step 3: 커밋** `feat(web): 리액션 칩 커스텀 이모지 이미지 표시`.

---

## Task 9: EmojiPicker custom 주입 + onSelect `:name:` + "이모지 추가"

**Files:** Modify `EmojiPicker.tsx`; Create `CustomEmojiUploadModal.tsx`.

> emoji-mart `custom` prop 형식: `[{ id, name, emojis: [{ id: name, name, keywords:[name], skins:[{ src: url }] }] }]`. 커스텀 선택 시 `onEmojiSelect`의 emoji 객체엔 `native`가 없고 `src`/`id`가 있다 — 그걸로 분기해 `:id:`(=`:name:`) 산출. 구현 subagent가 emoji-mart 실제 콜백 객체 형태를 콘솔/타입으로 확인 후 분기.

- [ ] **Step 1: EmojiPicker custom 주입**
  - `useCustomEmojiCtx()`로 items 획득 → `custom` prop 구성해 `<Picker custom={...} />`.
  - `onEmojiSelect`: native 있으면 `onSelect(emoji.native)`(기존), 없으면(커스텀) `onSelect(':' + emoji.id + ':')`.
  - provider 밖(상태팝업 등)에선 items 빈 배열 → custom 없음(무영향).

- [ ] **Step 2: "이모지 추가" 버튼 + 모달**
  - 피커 컨테이너(포털 내부, Picker 아래)에 "+ 이모지 추가" 버튼 → `CustomEmojiUploadModal` 오픈.
  - `CustomEmojiUploadModal.tsx`: 탭 2개 — (a) 등록: 이미지 파일 선택(accept png/webp/jpg/gif) + 미리보기(GIF 동작) + name 입력(실시간 `isValidCustomEmojiName` + 길이/형식 안내) → `POST .../custom-emoji`(multipart) → 성공 시 `window.dispatchEvent(new CustomEvent('custom-emoji-changed'))` + 토스트. 409(중복/한도)·400(검증) 메시지 표시. (b) 목록: items 렌더 + 삭제 버튼(작성자/매니저 — 서버가 권한 검증, 클라는 일단 노출하고 403 시 토스트). classId는 `useCustomEmojiCtx().classId`.

- [ ] **Step 3:** typecheck 0 + lint 0 + 기존 EmojiPicker 사용처(채팅 반응·ChatInput·상태팝업) 깨지지 않는지 typecheck.
- [ ] **Step 4: 커밋** `feat(web): 이모지 피커 커스텀 주입·등록 모달`.

---

## Task 10: 전체 검증

- [ ] **Step 1:** `unset NODE_OPTIONS && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/shared typecheck` → 0.
- [ ] **Step 2:** `unset NODE_OPTIONS && pnpm --filter @campfire/web lint && pnpm --filter @campfire/shared lint` → 0 errors(빌드 게이트).
- [ ] **Step 3:** `unset NODE_OPTIONS && pnpm --filter @campfire/shared test -- custom-emoji && pnpm --filter @campfire/web test -- render-custom-emoji` → PASS.
- [ ] **Step 4:** 배포 후 런타임 QA 항목 보고: ① 피커 "이모지 추가"→GIF 업로드→피커에 노출 ② 메시지에 `:name:` 전송→이미지 렌더 ③ 리액션으로 커스텀 선택→칩 이미지 ④ 미존재 `:foo:`는 텍스트 ⑤ 작성자/매니저 삭제, 타인 삭제 403.

---

## Self-Review 메모
- **Spec 커버리지**: 검증(T1)·모델(T2)·API(T3)·렌더헬퍼(T4)·훅/컨텍스트(T5·T6)·본문(T7)·리액션(T8)·피커·등록(T9) 전부 매핑.
- **타입 일관성**: `CustomEmojiEntry{url,mimeType}`·`CustomEmojiItem{id,name,imageUrl,mimeType}`·`:name:` 정규식(헬퍼·ReactionBar·picker 동일). `useCustomEmoji.map`은 useMemo 안정화(T5/T7).
- **Review Gate**: T2 마이그레이션. 소켓·LiveKit·NextAuth 미수정.
- **빌드 lint 게이트**: 각 Task typecheck+lint, 미사용 import 주의(지난 배포 실패 교훈).
