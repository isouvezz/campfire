# Class Settings Hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** UserPanel 우측 기어 버튼 → ClassSettingsModal 6탭으로 management+ 사용자가 클래스 브랜딩·멤버·그룹·공지·데일리 팝업·색상을 admin 페이지 우회 없이 자체 관리.

**Architecture:** `Class` 모델 확장 + 신규 `DailyPopup`/`DailyPopupView` 모델, REST API 11개 (PATCH·POST·PUT·DELETE), 컴포넌트 15개 (모달 1 + 탭 6 + 재사용 헬퍼 8). TipTap에 image extension 추가, 기존 `/api/v1/upload` OCI pattern 재사용.

**Tech Stack:** Next.js 15 App Router, Prisma 6, TypeScript strict, NextAuth v5, TipTap v3 (starter-kit + image), @testing-library, vitest, Playwright, Tailwind, lucide-react.

**Spec reference:** `docs/superpowers/specs/2026-05-11-class-settings-hub-design.md`

---

## File Structure

### 신규 파일

```
prisma/migrations/<timestamp>_add_class_settings_hub/migration.sql

apps/web/src/components/ui/
├─ ClassSettingsModal.tsx                            # 메인 모달 컨테이너
├─ ClassSettingsModal/
│  ├─ tabs/GeneralTab.tsx                            # 로고/타이틀/설명
│  ├─ tabs/MembersTab.tsx                            # 멤버 목록 + role/kick
│  ├─ tabs/GroupsTab.tsx                             # 기존 그룹 페이지 흡수
│  ├─ tabs/AnnouncementChannelsTab.tsx              # 채널 type 토글
│  ├─ tabs/DailyPopupTab.tsx                         # TipTap editor
│  ├─ tabs/ColorTab.tsx                              # 8색 preset
│  └─ _lib.ts                                        # 권한·validation 헬퍼
├─ ColorDot.tsx                                      # 클래스명 옆 색 점
├─ DailyPopupViewer.tsx                              # 학생 readonly 모달
└─ LogoRenderer.tsx                                  # branding mode에 따라 image/text 렌더

apps/web/src/hooks/
├─ useClassSettings.ts                               # fetch + mutate
├─ useDailyPopup.ts                                  # 노출 조건 + seen
└─ useClassBranding.ts                               # Sidebar·AppShell 구독

apps/web/src/lib/
├─ branding.ts                                       # resolveBranding chain
├─ branding.test.ts
├─ tiptap-validation.ts                              # contentJson schema validator
├─ tiptap-validation.test.ts
├─ kst-date.ts                                       # KST date helper
└─ kst-date.test.ts

apps/web/src/app/api/v1/classes/[classId]/
├─ settings/route.ts                                 # PATCH class metadata + branding + color
├─ branding/upload/route.ts                          # POST logo image
├─ members/route.ts                                  # GET 리스트
├─ members/[userId]/role/route.ts                    # PATCH role
├─ members/[userId]/route.ts                         # DELETE 강퇴
├─ daily-popup/route.ts                              # GET + PUT
├─ daily-popup/seen/route.ts                         # POST seen
└─ daily-popup/image/route.ts                        # POST image upload

apps/web/src/app/api/v1/channels/[channelId]/type/route.ts  # PATCH channel type

apps/admin/src/app/api/v1/admin/branding/upload/route.ts    # platform default logo upload
```

### 수정 파일

```
prisma/schema.prisma                                  # Class +4 cols, DailyPopup, DailyPopupView
packages/shared/src/contracts/index.ts                # ClassDto·DailyPopupDto 확장
apps/web/package.json                                 # @tiptap/extension-image 추가
apps/web/src/components/layout/Sidebar.tsx            # LogoRenderer + ColorDot + gear button
apps/web/src/components/layout/AppShell.tsx          # 클래스 브랜딩 기반 title + DailyPopupViewer mount
apps/web/src/app/classes/[classId]/groups/page.tsx   # redirect to /classes/[classId]?settings=groups
apps/admin/src/app/settings/page.tsx                  # platform default logo 입력 UI
apps/admin/src/lib/system-settings.ts                # getPlatformLogo() 헬퍼
```

---

## Task 순서

| # | Task | 의존성 |
|---|---|---|
| 1 | Prisma schema + migration | — |
| 2 | KST date / branding / TipTap validation 헬퍼 | 1 |
| 3 | Platform default logo (admin app) | 1, 2 |
| 4 | LogoRenderer + branding API + Sidebar/AppShell integration | 1, 2, 3 |
| 5 | ClassSettingsModal shell + gear button + permission gate | 1 |
| 6 | GeneralTab (PATCH settings + branding upload) | 4, 5 |
| 7 | ColorTab + ColorDot in sidebar | 5 |
| 8 | MembersTab (GET members + PATCH role + DELETE kick) | 5 |
| 9 | AnnouncementChannelsTab (PATCH channel type) | 5 |
| 10 | GroupsTab (기존 페이지 흡수) | 5 |
| 11 | DailyPopupTab (TipTap + image extension + PUT) | 2, 5 |
| 12 | DailyPopupViewer (학생 노출 + POST seen) | 1, 2, 11 |
| 13 | 그룹 페이지 redirect | 10 |
| 14 | Socket emit 통합 (class:settingsUpdated, channel:typeChanged) | 6, 9 |
| 15 | Playwright E2E | 1~14 |

---

## Task 1: Prisma schema + migration

**Files:**
- Modify: `prisma/schema.prisma:64-95` (User 모델에 reverse relations 추가)
- Modify: `prisma/schema.prisma:97-112` (Class 모델에 4컬럼 + 2 relations)
- Create: `prisma/migrations/<timestamp>_add_class_settings_hub/migration.sql`

- [ ] **Step 1: User 모델에 reverse relations 추가**

`prisma/schema.prisma:93` 직후 `favorites UserChannelFavorite[]` 라인 다음에:

```prisma
  dailyPopupsUpdated DailyPopup[]      @relation("DailyPopupUpdatedBy")
  dailyPopupViews    DailyPopupView[]
```

- [ ] **Step 2: Class 모델에 branding 컬럼 + relations 추가**

`prisma/schema.prisma:97-112`을 다음으로 교체:

```prisma
model Class {
  id          String   @id @default(uuid())
  name        String
  description String?
  isArchived  Boolean  @default(false) @map("is_archived")
  brandingMode  String  @default("inherit") @map("branding_mode")
  brandingText  String? @db.VarChar(40) @map("branding_text")
  brandingImage String? @db.VarChar(500) @map("branding_image")
  colorPreset   String? @db.VarChar(16) @map("color_preset")
  createdAt   DateTime @default(now()) @map("created_at")
  updatedAt   DateTime @updatedAt @map("updated_at")

  enrollments      Enrollment[]
  channels         Channel[]
  attendance       Attendance[]
  recordings       Recording[]
  groups           Group[]
  dailyPopup       DailyPopup?
  dailyPopupViews  DailyPopupView[]

  @@map("classes")
}
```

- [ ] **Step 3: DailyPopup 모델 추가**

`prisma/schema.prisma`의 `model UserChannelFavorite { ... }` 블록 직후에 추가:

```prisma
model DailyPopup {
  id          String   @id @default(uuid())
  classId     String   @unique @map("class_id")
  enabled     Boolean  @default(true)
  contentJson Json     @map("content_json")
  updatedBy   String   @map("updated_by")
  createdAt   DateTime @default(now()) @map("created_at")
  updatedAt   DateTime @updatedAt @map("updated_at")

  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  user  User  @relation("DailyPopupUpdatedBy", fields: [updatedBy], references: [id])

  @@map("daily_popups")
}

model DailyPopupView {
  userId       String   @map("user_id")
  classId      String   @map("class_id")
  lastSeenDate DateTime @db.Date @map("last_seen_date")

  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@id([userId, classId])
  @@map("daily_popup_views")
}
```

- [ ] **Step 4: Migration 생성 (개발 DB에 적용)**

Run:
```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm prisma migrate dev --name add_class_settings_hub --create-only
```

Expected: `prisma/migrations/<timestamp>_add_class_settings_hub/migration.sql` 파일 생성.

- [ ] **Step 5: Migration SQL 검토 (jsonb 강제)**

생성된 SQL을 열고 `content_json` 컬럼 타입을 `JSONB`로 명시 (Prisma default가 jsonb이지만 명시 권장):

```sql
-- AlterTable
ALTER TABLE "classes" ADD COLUMN "branding_mode" TEXT NOT NULL DEFAULT 'inherit';
ALTER TABLE "classes" ADD COLUMN "branding_text" VARCHAR(40);
ALTER TABLE "classes" ADD COLUMN "branding_image" VARCHAR(500);
ALTER TABLE "classes" ADD COLUMN "color_preset" VARCHAR(16);

-- CreateTable
CREATE TABLE "daily_popups" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "content_json" JSONB NOT NULL,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_popups_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "daily_popup_views" (
    "user_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "last_seen_date" DATE NOT NULL,

    CONSTRAINT "daily_popup_views_pkey" PRIMARY KEY ("user_id","class_id")
);

CREATE UNIQUE INDEX "daily_popups_class_id_key" ON "daily_popups"("class_id");

ALTER TABLE "daily_popups" ADD CONSTRAINT "daily_popups_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_popups" ADD CONSTRAINT "daily_popups_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "daily_popup_views" ADD CONSTRAINT "daily_popup_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_popup_views" ADD CONSTRAINT "daily_popup_views_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

- [ ] **Step 6: Migration 적용**

Run:
```bash
pnpm prisma migrate dev
```

Expected: `Database in sync with schema` + Prisma Client 재생성.

- [ ] **Step 7: 타입체크**

Run:
```bash
pnpm --filter @campfire/web typecheck
```

Expected: 에러 0건.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/
git commit -m "feat(db): class settings hub schema — branding columns + daily popup tables"
```

---

## Task 2: 헬퍼 라이브러리 (KST date, branding chain, TipTap validation)

**Files:**
- Create: `apps/web/src/lib/kst-date.ts`
- Create: `apps/web/src/lib/kst-date.test.ts`
- Create: `apps/web/src/lib/branding.ts`
- Create: `apps/web/src/lib/branding.test.ts`
- Create: `apps/web/src/lib/tiptap-validation.ts`
- Create: `apps/web/src/lib/tiptap-validation.test.ts`
- Modify: `packages/shared/src/contracts/index.ts` (ClassDto 확장 + DailyPopupDto 추가)

- [ ] **Step 1: KST date helper 테스트 작성**

Create `apps/web/src/lib/kst-date.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { toKSTDate, isSameKSTDate } from './kst-date';

describe('toKSTDate — YYYY-MM-DD KST', () => {
  it('UTC 자정 직후는 KST 09:00 → 같은 날짜', () => {
    expect(toKSTDate(new Date('2026-05-11T00:00:00Z'))).toBe('2026-05-11');
  });
  it('UTC 15:00은 KST 자정 → 다음 날', () => {
    expect(toKSTDate(new Date('2026-05-10T15:00:00Z'))).toBe('2026-05-11');
  });
  it('UTC 14:59:59는 KST 23:59:59 → 같은 날', () => {
    expect(toKSTDate(new Date('2026-05-10T14:59:59Z'))).toBe('2026-05-10');
  });
});

describe('isSameKSTDate', () => {
  it('동일 KST 일자면 true', () => {
    const a = new Date('2026-05-10T15:30:00Z'); // KST 5/11 0:30
    const b = new Date('2026-05-11T13:00:00Z'); // KST 5/11 22:00
    expect(isSameKSTDate(a, b)).toBe(true);
  });
  it('KST 자정 경계 넘으면 false', () => {
    const a = new Date('2026-05-10T14:00:00Z'); // KST 5/10 23:00
    const b = new Date('2026-05-10T15:30:00Z'); // KST 5/11 0:30
    expect(isSameKSTDate(a, b)).toBe(false);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test src/lib/kst-date.test.ts`
Expected: FAIL "Cannot find module './kst-date'".

- [ ] **Step 3: KST date helper 구현**

Create `apps/web/src/lib/kst-date.ts`:

```typescript
const KST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toKSTDate(date: Date): string {
  return KST_FORMATTER.format(date);
}

export function isSameKSTDate(a: Date, b: Date): boolean {
  return toKSTDate(a) === toKSTDate(b);
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test src/lib/kst-date.test.ts`
Expected: 5 tests pass.

- [ ] **Step 5: Branding chain 테스트 작성**

Create `apps/web/src/lib/branding.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { resolveBranding, type BrandingResolution } from './branding';

const platform = { mode: 'text' as const, text: 'Campfire', image: null };

describe('resolveBranding', () => {
  it('클래스 없으면 platform default text 사용', () => {
    expect(resolveBranding(null, platform)).toEqual({
      mode: 'text',
      text: 'Campfire',
      image: null,
    } satisfies BrandingResolution);
  });

  it("class.brandingMode === 'inherit'이면 platform 사용", () => {
    const cls = { brandingMode: 'inherit', brandingText: 'foo', brandingImage: 'bar', name: 'classA' };
    expect(resolveBranding(cls, platform).text).toBe('Campfire');
  });

  it("class.brandingMode === 'text'이면 class.brandingText", () => {
    const cls = { brandingMode: 'text', brandingText: '내반', brandingImage: null, name: 'classA' };
    expect(resolveBranding(cls, platform)).toEqual({ mode: 'text', text: '내반', image: null });
  });

  it("class.brandingMode === 'image'이면 class.brandingImage", () => {
    const cls = { brandingMode: 'image', brandingText: null, brandingImage: 'https://oci/x.png', name: 'classA' };
    expect(resolveBranding(cls, platform)).toEqual({
      mode: 'image',
      text: 'classA',
      image: 'https://oci/x.png',
    });
  });

  it('platform mode가 image이고 class가 inherit이면 platform image 사용', () => {
    const platformImg = { mode: 'image' as const, text: 'Campfire', image: 'https://oci/p.png' };
    const cls = { brandingMode: 'inherit', brandingText: null, brandingImage: null, name: 'classA' };
    expect(resolveBranding(cls, platformImg)).toEqual({
      mode: 'image',
      text: 'Campfire',
      image: 'https://oci/p.png',
    });
  });

  it('platform 미설정이면 fallback "🔥 Campfire"', () => {
    const empty = { mode: 'text' as const, text: '', image: null };
    expect(resolveBranding(null, empty)).toEqual({
      mode: 'text',
      text: '🔥 Campfire',
      image: null,
    });
  });
});
```

- [ ] **Step 6: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test src/lib/branding.test.ts`
Expected: FAIL "Cannot find module './branding'".

- [ ] **Step 7: Branding 구현**

Create `apps/web/src/lib/branding.ts`:

```typescript
export interface BrandingInput {
  brandingMode: string;
  brandingText: string | null;
  brandingImage: string | null;
  name: string;
}

export interface PlatformBranding {
  mode: 'text' | 'image';
  text: string;
  image: string | null;
}

export interface BrandingResolution {
  mode: 'text' | 'image';
  text: string;
  image: string | null;
}

const FALLBACK_TEXT = '🔥 Campfire';

export function resolveBranding(
  cls: BrandingInput | null,
  platform: PlatformBranding,
): BrandingResolution {
  if (!cls || cls.brandingMode === 'inherit') {
    if (platform.mode === 'image' && platform.image) {
      return { mode: 'image', text: platform.text || FALLBACK_TEXT, image: platform.image };
    }
    return { mode: 'text', text: platform.text || FALLBACK_TEXT, image: null };
  }
  if (cls.brandingMode === 'image' && cls.brandingImage) {
    return { mode: 'image', text: cls.name, image: cls.brandingImage };
  }
  if (cls.brandingMode === 'text' && cls.brandingText) {
    return { mode: 'text', text: cls.brandingText, image: null };
  }
  return { mode: 'text', text: platform.text || FALLBACK_TEXT, image: null };
}
```

- [ ] **Step 8: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test src/lib/branding.test.ts`
Expected: 6 tests pass.

- [ ] **Step 9: TipTap validation 테스트 작성**

Create `apps/web/src/lib/tiptap-validation.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { validateTipTapContent, isContentNonEmpty, countImages, extractTextLength } from './tiptap-validation';

const empty = { type: 'doc', content: [{ type: 'paragraph' }] };
const text = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] };
const withImage = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'hi' }] },
    { type: 'image', attrs: { src: 'https://oci/a.png' } },
  ],
};

describe('isContentNonEmpty', () => {
  it('empty doc → false', () => expect(isContentNonEmpty(empty)).toBe(false));
  it('text 있으면 true', () => expect(isContentNonEmpty(text)).toBe(true));
  it('image 있으면 true', () => expect(isContentNonEmpty(withImage)).toBe(true));
});

describe('countImages', () => {
  it('이미지 0 → 0', () => expect(countImages(text)).toBe(0));
  it('이미지 1 → 1', () => expect(countImages(withImage)).toBe(1));
});

describe('extractTextLength', () => {
  it('hi → 2', () => expect(extractTextLength(text)).toBe(2));
  it('empty → 0', () => expect(extractTextLength(empty)).toBe(0));
});

describe('validateTipTapContent', () => {
  it('정상은 ok=true', () => {
    expect(validateTipTapContent(text, { maxTextLength: 5000, maxImages: 5 })).toEqual({ ok: true });
  });
  it('5001자면 ok=false', () => {
    const big = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(5001) }] }] };
    expect(validateTipTapContent(big, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'TEXT_TOO_LONG',
    });
  });
  it('이미지 6개면 ok=false', () => {
    const many = {
      type: 'doc',
      content: Array.from({ length: 6 }, () => ({ type: 'image', attrs: { src: 'x' } })),
    };
    expect(validateTipTapContent(many, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'TOO_MANY_IMAGES',
    });
  });
  it('알 수 없는 node type이면 ok=false', () => {
    const bad = { type: 'doc', content: [{ type: 'script', content: [{ type: 'text', text: 'x' }] }] };
    expect(validateTipTapContent(bad, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'INVALID_NODE_TYPE',
    });
  });
  it('루트가 doc이 아니면 ok=false', () => {
    expect(validateTipTapContent({ type: 'paragraph' }, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'NOT_A_DOC',
    });
  });
});
```

- [ ] **Step 10: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test src/lib/tiptap-validation.test.ts`
Expected: FAIL "Cannot find module './tiptap-validation'".

- [ ] **Step 11: TipTap validation 구현**

Create `apps/web/src/lib/tiptap-validation.ts`:

```typescript
const ALLOWED_NODE_TYPES = new Set([
  'doc', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem',
  'blockquote', 'codeBlock', 'image', 'text', 'hardBreak', 'mention',
]);

const ALLOWED_MARK_TYPES = new Set(['bold', 'italic', 'strike', 'code', 'link']);

type Node = { type?: string; content?: Node[]; text?: string; marks?: Array<{ type?: string }> };

export function isContentNonEmpty(doc: Node): boolean {
  if (!doc?.content) return false;
  return doc.content.some(hasMeaningfulContent);
}

function hasMeaningfulContent(node: Node): boolean {
  if (node.type === 'text' && node.text && node.text.trim().length > 0) return true;
  if (node.type === 'image') return true;
  if (node.content) return node.content.some(hasMeaningfulContent);
  return false;
}

export function countImages(doc: Node): number {
  let n = 0;
  const visit = (node: Node): void => {
    if (node.type === 'image') n++;
    if (node.content) node.content.forEach(visit);
  };
  visit(doc);
  return n;
}

export function extractTextLength(doc: Node): number {
  let len = 0;
  const visit = (node: Node): void => {
    if (node.type === 'text' && node.text) len += node.text.length;
    if (node.content) node.content.forEach(visit);
  };
  visit(doc);
  return len;
}

export type ValidationResult =
  | { ok: true }
  | { ok: false; reason: 'NOT_A_DOC' | 'INVALID_NODE_TYPE' | 'INVALID_MARK_TYPE' | 'TEXT_TOO_LONG' | 'TOO_MANY_IMAGES' };

export function validateTipTapContent(
  doc: Node,
  opts: { maxTextLength: number; maxImages: number },
): ValidationResult {
  if (doc?.type !== 'doc') return { ok: false, reason: 'NOT_A_DOC' };

  let invalidNode: string | null = null;
  let invalidMark: string | null = null;
  const visit = (node: Node): void => {
    if (node.type && !ALLOWED_NODE_TYPES.has(node.type)) invalidNode = node.type;
    if (node.marks) for (const m of node.marks) if (m.type && !ALLOWED_MARK_TYPES.has(m.type)) invalidMark = m.type;
    if (node.content) node.content.forEach(visit);
  };
  visit(doc);
  if (invalidNode) return { ok: false, reason: 'INVALID_NODE_TYPE' };
  if (invalidMark) return { ok: false, reason: 'INVALID_MARK_TYPE' };

  if (extractTextLength(doc) > opts.maxTextLength) return { ok: false, reason: 'TEXT_TOO_LONG' };
  if (countImages(doc) > opts.maxImages) return { ok: false, reason: 'TOO_MANY_IMAGES' };

  return { ok: true };
}
```

- [ ] **Step 12: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test src/lib/tiptap-validation.test.ts`
Expected: 13 tests pass.

- [ ] **Step 13: 공유 DTO 확장**

Modify `packages/shared/src/contracts/index.ts` — `ClassDto` 인터페이스에 컬럼 추가, 신규 `DailyPopupDto` 추가. 기존 ClassDto가 어디 정의되어 있는지 grep으로 찾아 다음 필드 추가:

```typescript
export interface ClassDto {
  id: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  brandingMode: 'inherit' | 'text' | 'image';
  brandingText: string | null;
  brandingImage: string | null;
  colorPreset: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DailyPopupDto {
  id: string;
  classId: string;
  enabled: boolean;
  contentJson: unknown;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export const COLOR_PRESETS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const;
export type ColorPreset = typeof COLOR_PRESETS[number];
```

- [ ] **Step 14: 전체 typecheck + test 실행**

```bash
pnpm typecheck
pnpm test
```

Expected: 모두 통과.

- [ ] **Step 15: Commit**

```bash
git add apps/web/src/lib/kst-date.ts apps/web/src/lib/kst-date.test.ts \
  apps/web/src/lib/branding.ts apps/web/src/lib/branding.test.ts \
  apps/web/src/lib/tiptap-validation.ts apps/web/src/lib/tiptap-validation.test.ts \
  packages/shared/src/contracts/index.ts
git commit -m "feat(lib): kst-date + branding chain + tiptap validation helpers"
```

---

## Task 3: Platform default logo (admin app)

**Files:**
- Modify: `apps/admin/src/lib/system-settings.ts` — `getPlatformLogo()` 추가
- Create: `apps/admin/src/app/api/v1/admin/branding/upload/route.ts`
- Modify: `apps/admin/src/app/settings/page.tsx` — 로고 모드 + 이미지 업로드 UI

- [ ] **Step 1: getPlatformLogo 추가**

`apps/admin/src/lib/system-settings.ts`의 파일 끝에:

```typescript
export interface PlatformLogo {
  mode: 'text' | 'image';
  text: string;
  image: string | null;
}

export async function getPlatformLogo(): Promise<PlatformLogo> {
  try {
    const map = await loadAll();
    const text = readString(map.get('site.name')) ?? 'Campfire';
    const modeRaw = readString(map.get('site.logoMode'));
    const mode: 'text' | 'image' = modeRaw === 'image' ? 'image' : 'text';
    const image = readString(map.get('site.logoImage'));
    return { mode, text: text.trim() || 'Campfire', image };
  } catch {
    return { mode: 'text', text: 'Campfire', image: null };
  }
}
```

- [ ] **Step 2: Web에도 동일 헬퍼 복제**

`apps/web/src/lib/system-settings.ts`의 파일 끝에 동일한 `getPlatformLogo` 함수 추가 (web에서도 사이드바 렌더 시 사용). 두 파일이 sync 되어야 하므로 추후 packages/shared로 옮길 후보.

- [ ] **Step 3: Admin branding upload endpoint 작성**

Create `apps/admin/src/app/api/v1/admin/branding/upload/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { randomUUID } from 'crypto';
import { withErrorHandler } from '@/lib/api-error';
import { env } from '@/lib/env';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIME_TO_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 2 * 1024 * 1024;

export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'admin only' } }, { status: 403 });
  }

  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'file 필요' } }, { status: 400 });
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'jpg/png/webp만 허용' } }, { status: 400 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.byteLength > MAX_BYTES) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '2MB 초과' } }, { status: 400 });
  }

  const ext = MIME_TO_EXT[file.type];
  const key = `platform-branding/${randomUUID()}.${ext}`;

  const useOci = !!(env.oci.namespace && env.oci.accessKey && env.oci.secretKey);
  let url: string;
  if (useOci) {
    const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
    const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;
    const s3 = new S3Client({
      region: 'us-east-1',
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
    });
    await s3.send(new PutObjectCommand({ Bucket: env.oci.bucket, Key: key, Body: buffer, ContentType: file.type }));
    url = `https://objectstorage.${env.oci.region}.oraclecloud.com/n/${env.oci.namespace}/b/${env.oci.bucket}/o/${encodeURIComponent(key)}`;
  } else {
    const { writeFile, mkdir } = await import('fs/promises');
    const { join } = await import('path');
    const uploadDir = join(process.cwd(), 'public', 'uploads', 'platform-branding');
    await mkdir(uploadDir, { recursive: true });
    const filename = `${randomUUID()}.${ext}`;
    await writeFile(join(uploadDir, filename), buffer);
    url = `/uploads/platform-branding/${filename}`;
  }

  return NextResponse.json({ data: { url } });
});
```

- [ ] **Step 4: Admin settings page에 로고 UI 추가**

`apps/admin/src/app/settings/page.tsx`의 "사이트 설정" 섹션에 다음 UI 추가 (기존 `site.name` 입력 옆 또는 아래):

```tsx
<div className="space-y-2">
  <label className="block text-sm font-medium text-zinc-200">로고 모드</label>
  <div className="flex gap-3">
    <label className="flex items-center gap-1">
      <input type="radio" name="logoMode" value="text"
        checked={settings['site.logoMode'] !== 'image'}
        onChange={() => setSetting('site.logoMode', 'text')} />
      <span className="text-sm text-zinc-300">텍스트</span>
    </label>
    <label className="flex items-center gap-1">
      <input type="radio" name="logoMode" value="image"
        checked={settings['site.logoMode'] === 'image'}
        onChange={() => setSetting('site.logoMode', 'image')} />
      <span className="text-sm text-zinc-300">이미지</span>
    </label>
  </div>
</div>
{settings['site.logoMode'] === 'image' && (
  <div className="space-y-2">
    <label className="block text-sm font-medium text-zinc-200">로고 이미지 (jpg/png/webp, 최대 2MB)</label>
    {settings['site.logoImage'] && (
      <img src={settings['site.logoImage']} alt="현재 로고" className="h-12 w-auto rounded border border-zinc-700" />
    )}
    <input type="file" accept="image/jpeg,image/png,image/webp"
      onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const fd = new FormData();
        fd.append('file', f);
        const res = await fetch('/api/v1/admin/branding/upload', { method: 'POST', body: fd });
        if (res.ok) {
          const { data } = await res.json();
          setSetting('site.logoImage', data.url);
        } else {
          const err = await res.json().catch(() => null);
          alert(err?.error?.message ?? '업로드 실패');
        }
      }}
      className="text-sm text-zinc-300" />
  </div>
)}
```

`setSetting` 헬퍼가 기존 page에 있다고 가정 — 없으면 페이지의 기존 패턴(직접 fetch PATCH)에 맞춰 조정.

- [ ] **Step 5: Lint + typecheck**

```bash
pnpm --filter @campfire/admin lint
pnpm --filter @campfire/admin typecheck
```

Expected: 에러 0건.

- [ ] **Step 6: Commit**

```bash
git add apps/admin/src/lib/system-settings.ts apps/web/src/lib/system-settings.ts \
  apps/admin/src/app/api/v1/admin/branding/upload/route.ts \
  apps/admin/src/app/settings/page.tsx
git commit -m "feat(admin): platform default logo (mode + image upload)"
```

---

## Task 4: LogoRenderer + Sidebar/AppShell integration

**Files:**
- Create: `apps/web/src/components/ui/LogoRenderer.tsx`
- Create: `apps/web/src/components/ui/LogoRenderer.test.tsx`
- Create: `apps/web/src/hooks/useClassBranding.ts`
- Create: `apps/web/src/app/api/v1/classes/[classId]/route.ts` (GET if 없으면)
- Modify: `apps/web/src/components/layout/Sidebar.tsx:216` (LogoRenderer 치환)
- Modify: `apps/web/src/components/layout/AppShell.tsx:140, 458` (브랜딩 기반 title/fallback)

- [ ] **Step 1: GET /classes/[classId] endpoint 확인**

Run: `ls apps/web/src/app/api/v1/classes/\[classId\]/route.ts` — 없으면 다음 단계에서 생성. 있으면 응답에 brandingMode/Text/Image/colorPreset 포함되도록 확장.

확인:
```bash
grep -n "brandingMode\|colorPreset" apps/web/src/app/api/v1/classes/\[classId\]/route.ts 2>/dev/null
```

없으면 다음 step.

- [ ] **Step 2: GET /classes/[classId] 신규 또는 확장**

`apps/web/src/app/api/v1/classes/[classId]/route.ts` 신규 또는 확장:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const cls = await prisma.class.findUnique({ where: { id: classId } });
  if (!cls) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Class not found' } }, { status: 404 });
  }

  return NextResponse.json({
    data: {
      id: cls.id,
      name: cls.name,
      description: cls.description,
      isArchived: cls.isArchived,
      brandingMode: cls.brandingMode,
      brandingText: cls.brandingText,
      brandingImage: cls.brandingImage,
      colorPreset: cls.colorPreset,
      createdAt: cls.createdAt.toISOString(),
      updatedAt: cls.updatedAt.toISOString(),
    },
  });
});
```

- [ ] **Step 3: useClassBranding 훅 작성**

Create `apps/web/src/hooks/useClassBranding.ts`:

```typescript
import { useEffect, useState } from 'react';
import { resolveBranding, type BrandingResolution, type PlatformBranding } from '@/lib/branding';

interface ClassBrandingFetched {
  brandingMode: string;
  brandingText: string | null;
  brandingImage: string | null;
  name: string;
}

const REFRESH_EVENT = 'campfire:class-branding:refresh';

export function dispatchClassBrandingRefresh(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(REFRESH_EVENT));
  }
}

export function useClassBranding(classId: string | null): BrandingResolution {
  const [resolution, setResolution] = useState<BrandingResolution>({
    mode: 'text', text: '🔥 Campfire', image: null,
  });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const platformRes = await fetch('/api/v1/platform/branding').then((r) => r.ok ? r.json() : null).catch(() => null);
      const platform: PlatformBranding = platformRes?.data ?? { mode: 'text', text: 'Campfire', image: null };

      let cls: ClassBrandingFetched | null = null;
      if (classId) {
        const r = await fetch(`/api/v1/classes/${classId}`).then((r) => r.ok ? r.json() : null).catch(() => null);
        cls = r?.data ?? null;
      }
      if (cancelled) return;
      setResolution(resolveBranding(cls, platform));
    }
    load();
    const handler = () => { void load(); };
    window.addEventListener(REFRESH_EVENT, handler);
    return () => { cancelled = true; window.removeEventListener(REFRESH_EVENT, handler); };
  }, [classId]);

  return resolution;
}
```

- [ ] **Step 4: Platform branding endpoint 추가**

Create `apps/web/src/app/api/v1/platform/branding/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { getPlatformLogo } from '@/lib/system-settings';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async () => {
  const logo = await getPlatformLogo();
  return NextResponse.json({ data: logo });
});
```

- [ ] **Step 5: LogoRenderer 컴포넌트 작성**

Create `apps/web/src/components/ui/LogoRenderer.tsx`:

```tsx
'use client';

import { useState } from 'react';
import type { BrandingResolution } from '@/lib/branding';

interface LogoRendererProps {
  branding: BrandingResolution;
  className?: string;
}

export function LogoRenderer({ branding, className }: LogoRendererProps) {
  const [imageFailed, setImageFailed] = useState(false);

  if (branding.mode === 'image' && branding.image && !imageFailed) {
    return (
      <img
        src={branding.image}
        alt={branding.text}
        className={`h-6 w-auto max-w-[140px] object-contain ${className ?? ''}`}
        onError={() => setImageFailed(true)}
      />
    );
  }
  return <h1 className={`text-sm font-bold text-white ${className ?? ''}`}>{branding.text}</h1>;
}
```

- [ ] **Step 6: LogoRenderer 테스트**

Create `apps/web/src/components/ui/LogoRenderer.test.tsx`:

```tsx
import { describe, it, expect } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { LogoRenderer } from './LogoRenderer';

describe('LogoRenderer', () => {
  it('text 모드면 h1 텍스트 렌더', () => {
    const { getByText } = render(<LogoRenderer branding={{ mode: 'text', text: '내반', image: null }} />);
    expect(getByText('내반')).toBeTruthy();
  });

  it('image 모드면 img 렌더', () => {
    const { container } = render(
      <LogoRenderer branding={{ mode: 'image', text: 'alt-x', image: 'https://x/a.png' }} />,
    );
    const img = container.querySelector('img');
    expect(img).toBeTruthy();
    expect(img?.getAttribute('src')).toBe('https://x/a.png');
    expect(img?.getAttribute('alt')).toBe('alt-x');
  });

  it('이미지 로드 실패 시 텍스트 fallback', () => {
    const { container, getByText } = render(
      <LogoRenderer branding={{ mode: 'image', text: 'alt-x', image: 'https://x/a.png' }} />,
    );
    const img = container.querySelector('img');
    fireEvent.error(img!);
    expect(getByText('alt-x')).toBeTruthy();
  });
});
```

Run: `pnpm --filter @campfire/web test src/components/ui/LogoRenderer.test.tsx`
Expected: 3 tests pass.

- [ ] **Step 7: Sidebar.tsx:216에 LogoRenderer 적용**

Modify `apps/web/src/components/layout/Sidebar.tsx`:

Line 5 import에 추가:
```typescript
import { LogoRenderer } from '@/components/ui/LogoRenderer';
import { useClassBranding } from '@/hooks/useClassBranding';
```

Sidebar 컴포넌트 본문 시작부 (state hook 모음 근처)에:
```typescript
const branding = useClassBranding(selectedClassId);
```

Line 214-217 ("헤더" 블록)을 다음으로 교체:
```tsx
        {/* 헤더 */}
        <div className="border-b border-[#202225] px-4 py-3">
          <LogoRenderer branding={branding} />
        </div>
```

- [ ] **Step 8: AppShell.tsx의 document.title 변경**

Modify `apps/web/src/components/layout/AppShell.tsx:135-141`:

기존:
```typescript
useEffect(() => {
  let total = 0;
  for (const count of unreadCounts.values()) total += count;
  document.title = total > 0 ? `(${total > 99 ? '99+' : total}) Campfire` : 'Campfire';
}, [unreadCounts]);
```

다음으로 교체:
```typescript
const branding = useClassBranding(selectedClassId);
useEffect(() => {
  let total = 0;
  for (const count of unreadCounts.values()) total += count;
  const base = branding.text;
  document.title = total > 0 ? `(${total > 99 ? '99+' : total}) ${base}` : base;
}, [unreadCounts, branding.text]);
```

상단 import 추가:
```typescript
import { useClassBranding } from '@/hooks/useClassBranding';
```

Line 458 (`'Campfire'` 하드코딩) 부분도 `branding.text`로 교체:
```tsx
              : branding.text}
```

- [ ] **Step 9: 빌드 + 런타임 확인**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web test
```

수동 확인: `pnpm dev` 후 브라우저 접속 → 클래스 미선택 시 platform default(`🔥 Campfire`), 클래스 선택 시 클래스 이름 또는 브랜딩 텍스트.

- [ ] **Step 10: Commit**

```bash
git add apps/web/src/components/ui/LogoRenderer.tsx apps/web/src/components/ui/LogoRenderer.test.tsx \
  apps/web/src/hooks/useClassBranding.ts \
  apps/web/src/app/api/v1/classes/\[classId\]/route.ts \
  apps/web/src/app/api/v1/platform/branding/route.ts \
  apps/web/src/components/layout/Sidebar.tsx \
  apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(web): LogoRenderer + class branding integration (sidebar + title + mobile header)"
```

---

## Task 5: ClassSettingsModal shell + gear button + permission gate

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal.tsx`
- Create: `apps/web/src/components/ui/ClassSettingsModal/_lib.ts`
- Create: `apps/web/src/components/ui/ClassSettingsModal/_lib.test.ts`
- Modify: `apps/web/src/components/layout/Sidebar.tsx` (UserPanel에 기어 버튼)

- [ ] **Step 1: 권한 헬퍼 테스트 작성**

Create `apps/web/src/components/ui/ClassSettingsModal/_lib.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { canEditClassSettings, canManageMember } from './_lib';

describe('canEditClassSettings', () => {
  it.each([
    ['INSTRUCTOR', false, true],
    ['ASSISTANT', false, true],
    ['MANAGER', false, true],
    ['MENTOR', false, false],
    ['STUDENT', false, false],
    ['STUDENT', true, true],     // ADMIN bypass
    [undefined, true, true],
    [undefined, false, false],
  ])('role=%s isAdmin=%s → %s', (role, isAdmin, expected) => {
    expect(canEditClassSettings(role, isAdmin)).toBe(expected);
  });
});

describe('canManageMember', () => {
  it.each([
    // 매니지먼트가 학생 변경/강퇴 → 허용
    ['INSTRUCTOR', 'STUDENT', false, true],
    ['ASSISTANT', 'STUDENT', false, true],
    ['MANAGER', 'MENTOR', false, true],
    // 매니지먼트 ↔ 매니지먼트 → 불가
    ['INSTRUCTOR', 'INSTRUCTOR', false, false],
    ['INSTRUCTOR', 'ASSISTANT', false, false],
    ['MANAGER', 'MANAGER', false, false],
    // 학생이 변경 시도 → 불가
    ['STUDENT', 'STUDENT', false, false],
    // ADMIN도 매니지먼트는 admin 페이지로 안내
    ['STUDENT', 'INSTRUCTOR', true, false],
    ['STUDENT', 'STUDENT', true, true],
  ])('actor=%s target=%s isAdmin=%s → %s', (a, t, isAdmin, expected) => {
    expect(canManageMember(a, t, isAdmin)).toBe(expected);
  });
});
```

Run: `pnpm --filter @campfire/web test src/components/ui/ClassSettingsModal/_lib.test.ts`
Expected: FAIL "Cannot find module './_lib'".

- [ ] **Step 2: 권한 헬퍼 구현**

Create `apps/web/src/components/ui/ClassSettingsModal/_lib.ts`:

```typescript
import { isManagementRole } from '@campfire/shared';

export function canEditClassSettings(role: string | undefined, isAdmin: boolean): boolean {
  if (isAdmin) return true;
  return isManagementRole(role);
}

export function canManageMember(
  actorRole: string | undefined,
  targetRole: string | undefined,
  isAdmin: boolean,
): boolean {
  if (isManagementRole(targetRole)) return false;
  if (isAdmin) return true;
  return isManagementRole(actorRole);
}

export const TAB_IDS = ['general', 'members', 'groups', 'announcements', 'daily-popup', 'color'] as const;
export type TabId = typeof TAB_IDS[number];

export const TAB_LABELS: Record<TabId, string> = {
  general: '일반',
  members: '멤버',
  groups: '그룹',
  announcements: '공지 채널',
  'daily-popup': '데일리 팝업',
  color: '클래스 색상',
};
```

Run tests again: `pnpm --filter @campfire/web test src/components/ui/ClassSettingsModal/_lib.test.ts`
Expected: 9 tests pass.

- [ ] **Step 3: ClassSettingsModal 컨테이너 작성**

Create `apps/web/src/components/ui/ClassSettingsModal.tsx`:

```tsx
'use client';

import { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { TAB_IDS, TAB_LABELS, type TabId } from './ClassSettingsModal/_lib';

interface ClassSettingsModalProps {
  classId: string;
  initialTab?: TabId;
  onClose: () => void;
}

export function ClassSettingsModal({ classId, initialTab = 'general', onClose }: ClassSettingsModalProps) {
  const [tab, setTab] = useState<TabId>(initialTab);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="flex max-h-[90vh] w-[860px] max-w-[95vw] flex-col overflow-hidden rounded-lg bg-[#2c2e35] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="클래스 설정"
      >
        <header className="flex items-center justify-between border-b border-[#202225] px-5 py-3">
          <h2 className="text-base font-semibold text-white">클래스 설정</h2>
          <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white" aria-label="닫기">
            <X size={18} />
          </button>
        </header>

        <div className="flex flex-1 overflow-hidden">
          <nav className="flex w-48 flex-col gap-0.5 border-r border-[#202225] bg-[#26282d] p-2">
            {TAB_IDS.map((id) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`rounded px-3 py-2 text-left text-sm transition-colors ${
                  tab === id ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                }`}
              >
                {TAB_LABELS[id]}
              </button>
            ))}
          </nav>

          <main className="flex-1 overflow-y-auto p-5">
            {tab === 'general' && <PlaceholderTab name="일반" classId={classId} />}
            {tab === 'members' && <PlaceholderTab name="멤버" classId={classId} />}
            {tab === 'groups' && <PlaceholderTab name="그룹" classId={classId} />}
            {tab === 'announcements' && <PlaceholderTab name="공지 채널" classId={classId} />}
            {tab === 'daily-popup' && <PlaceholderTab name="데일리 팝업" classId={classId} />}
            {tab === 'color' && <PlaceholderTab name="클래스 색상" classId={classId} />}
          </main>
        </div>
      </div>
    </div>
  );
}

function PlaceholderTab({ name, classId }: { name: string; classId: string }) {
  return (
    <div className="text-sm text-zinc-400">
      <p>탭: {name}</p>
      <p className="mt-1 text-xs text-zinc-600">classId: {classId}</p>
      <p className="mt-3 text-xs text-zinc-600">실제 컨텐츠는 후속 task에서 구현됩니다.</p>
    </div>
  );
}
```

각 탭의 실제 컨텐츠는 다음 task에서 import해서 교체.

- [ ] **Step 4: Sidebar UserPanel에 기어 버튼 추가**

`apps/web/src/components/layout/Sidebar.tsx`의 UserPanel(line 561~)을 수정 — 다만 `selectedClassId`와 `userRole` props가 UserPanel에 전달되어야 함.

UserPanel function signature 변경:

```typescript
function UserPanel({
  selectedClassId,
  enrollmentRole,
  onOpenClassSettings,
}: {
  selectedClassId: string | null;
  enrollmentRole: string | undefined;
  onOpenClassSettings: () => void;
}) {
```

`<UserPanel />` 호출 부분(line 496)을 다음으로 교체:
```tsx
<UserPanel
  selectedClassId={selectedClassId}
  enrollmentRole={classes.find((c) => c.classId === selectedClassId)?.role}
  onOpenClassSettings={() => setShowClassSettings(true)}
/>
```

Sidebar 상위 state에 `showClassSettings` 추가:
```typescript
const [showClassSettings, setShowClassSettings] = useState(false);
```

Sidebar 컴포넌트 import에 추가:
```typescript
import { ClassSettingsModal } from '@/components/ui/ClassSettingsModal';
import { canEditClassSettings } from '@/components/ui/ClassSettingsModal/_lib';
import { useSession } from 'next-auth/react'; // 이미 import 되어 있으면 생략
```

UserPanel 함수 내부 — `return ( <div ref={panelRef} ... >`에 ⚙ 버튼 추가. 기존 `<button onClick={handleTogglePopup}>` 다음에:

```tsx
{selectedClassId && canEditClassSettings(enrollmentRole, session?.user?.role === 'ADMIN') && (
  <button
    onClick={onOpenClassSettings}
    className="ml-1 rounded p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"
    title="클래스 설정"
    aria-label="클래스 설정 열기"
  >
    <Settings size={16} />
  </button>
)}
```

UserPanel 내 `useSession()` 호출은 이미 존재하므로 재사용. Sidebar 메인 컴포넌트 render 마지막(닫는 `</aside>` 직전 또는 직후):

```tsx
{showClassSettings && selectedClassId && (
  <ClassSettingsModal classId={selectedClassId} onClose={() => setShowClassSettings(false)} />
)}
```

- [ ] **Step 5: Build + lint**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```

Expected: 0 errors.

- [ ] **Step 6: 수동 확인**

`pnpm dev` 후:
- 학생 계정 로그인 → 사이드바 좌측 하단 프로필 영역에 기어 버튼 **안 보임**.
- 매니저 계정 로그인 → 클래스 선택 → 기어 버튼 **표시** → 클릭 → 모달 열림 → 6 탭 보임 → Esc로 닫힘 → 외부 클릭으로 닫힘.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/ui/ClassSettingsModal.tsx \
  apps/web/src/components/ui/ClassSettingsModal/_lib.ts \
  apps/web/src/components/ui/ClassSettingsModal/_lib.test.ts \
  apps/web/src/components/layout/Sidebar.tsx
git commit -m "feat(sidebar): ClassSettingsModal shell + gear button (management+ gated)"
```

---

## Task 6: GeneralTab (로고/타이틀/설명)

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx`
- Create: `apps/web/src/app/api/v1/classes/[classId]/settings/route.ts`
- Create: `apps/web/src/app/api/v1/classes/[classId]/branding/upload/route.ts`
- Create: `apps/web/src/hooks/useClassSettings.ts`
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx` (placeholder → GeneralTab)

- [ ] **Step 1: PATCH /settings endpoint 작성**

Create `apps/web/src/app/api/v1/classes/[classId]/settings/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole, COLOR_PRESETS } from '@campfire/shared';

interface Body {
  name?: unknown;
  description?: unknown;
  brandingMode?: unknown;
  brandingText?: unknown;
  brandingImage?: unknown;
  colorPreset?: unknown;
}

export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';

  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  const body: Body = await req.json().catch(() => ({}));
  const update: Record<string, unknown> = {};

  if (typeof body.name === 'string') {
    if (body.name.length < 1 || body.name.length > 50) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '클래스 이름은 1-50자' } }, { status: 400 });
    }
    update.name = body.name;
  }
  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== 'string') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'description은 string or null' } }, { status: 400 });
    }
    if (typeof body.description === 'string' && body.description.length > 500) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '설명은 500자 이하' } }, { status: 400 });
    }
    update.description = body.description;
  }
  if (body.brandingMode !== undefined) {
    if (!['inherit', 'text', 'image'].includes(String(body.brandingMode))) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'brandingMode 잘못됨' } }, { status: 400 });
    }
    update.brandingMode = body.brandingMode;
  }
  if (body.brandingText !== undefined) {
    if (body.brandingText !== null && typeof body.brandingText !== 'string') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'brandingText 타입' } }, { status: 400 });
    }
    if (typeof body.brandingText === 'string' && (body.brandingText.length < 1 || body.brandingText.length > 40)) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '로고 텍스트는 1-40자' } }, { status: 400 });
    }
    update.brandingText = body.brandingText;
  }
  if (body.brandingImage !== undefined) {
    if (body.brandingImage !== null && typeof body.brandingImage !== 'string') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'brandingImage 타입' } }, { status: 400 });
    }
    update.brandingImage = body.brandingImage;
  }
  if (body.colorPreset !== undefined) {
    if (body.colorPreset !== null && !COLOR_PRESETS.includes(body.colorPreset as never)) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'colorPreset 잘못됨' } }, { status: 400 });
    }
    update.colorPreset = body.colorPreset;
  }

  // exclusive 강제
  if (update.brandingMode === 'text') update.brandingImage = null;
  if (update.brandingMode === 'image') update.brandingText = null;
  if (update.brandingMode === 'inherit') { update.brandingText = null; update.brandingImage = null; }

  const updated = await prisma.class.update({ where: { id: classId }, data: update });

  return NextResponse.json({
    data: {
      class: {
        id: updated.id,
        name: updated.name,
        description: updated.description,
        isArchived: updated.isArchived,
        brandingMode: updated.brandingMode,
        brandingText: updated.brandingText,
        brandingImage: updated.brandingImage,
        colorPreset: updated.colorPreset,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    },
  });
});
```

- [ ] **Step 2: Branding upload endpoint 작성**

Create `apps/web/src/app/api/v1/classes/[classId]/branding/upload/route.ts`:

(Task 3 step 3의 admin 버전과 거의 동일, prefix만 다름)

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { withErrorHandler } from '@/lib/api-error';
import { env } from '@/lib/env';
import { isManagementRole } from '@campfire/shared';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIME_TO_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 2 * 1024 * 1024;

export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'file 필요' } }, { status: 400 });
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'jpg/png/webp만 허용' } }, { status: 400 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.byteLength > MAX_BYTES) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '2MB 초과' } }, { status: 400 });
  }

  const ext = MIME_TO_EXT[file.type];
  const key = `class-branding/${classId}/${randomUUID()}.${ext}`;

  const useOci = !!(env.oci.namespace && env.oci.accessKey && env.oci.secretKey);
  let url: string;
  if (useOci) {
    const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
    const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;
    const s3 = new S3Client({
      region: 'us-east-1',
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
    });
    await s3.send(new PutObjectCommand({ Bucket: env.oci.bucket, Key: key, Body: buffer, ContentType: file.type }));
    url = `https://objectstorage.${env.oci.region}.oraclecloud.com/n/${env.oci.namespace}/b/${env.oci.bucket}/o/${encodeURIComponent(key)}`;
  } else {
    const { writeFile, mkdir } = await import('fs/promises');
    const { join } = await import('path');
    const uploadDir = join(process.cwd(), 'public', 'uploads', 'class-branding', classId);
    await mkdir(uploadDir, { recursive: true });
    const filename = `${randomUUID()}.${ext}`;
    await writeFile(join(uploadDir, filename), buffer);
    url = `/uploads/class-branding/${classId}/${filename}`;
  }

  return NextResponse.json({ data: { url } });
});
```

- [ ] **Step 3: useClassSettings 훅**

Create `apps/web/src/hooks/useClassSettings.ts`:

```typescript
import { useCallback, useEffect, useState } from 'react';
import type { ClassDto } from '@campfire/shared';
import { dispatchClassBrandingRefresh } from './useClassBranding';

export function useClassSettings(classId: string) {
  const [data, setData] = useState<ClassDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/classes/${classId}`)
      .then((r) => r.json())
      .then((j) => { if (!cancelled) setData(j.data); })
      .catch((e) => { if (!cancelled) setError(String(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classId]);

  const update = useCallback(async (patch: Partial<ClassDto>) => {
    const res = await fetch(`/api/v1/classes/${classId}/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? '저장 실패');
    setData(json.data.class);
    dispatchClassBrandingRefresh();
    return json.data.class as ClassDto;
  }, [classId]);

  const uploadBranding = useCallback(async (file: File): Promise<string> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`/api/v1/classes/${classId}/branding/upload`, { method: 'POST', body: fd });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? '업로드 실패');
    return json.data.url;
  }, [classId]);

  return { data, loading, error, update, uploadBranding };
}
```

- [ ] **Step 4: GeneralTab 컴포넌트**

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx`:

```tsx
'use client';

import { useState, useEffect } from 'react';
import { useClassSettings } from '@/hooks/useClassSettings';

export function GeneralTab({ classId }: { classId: string }) {
  const { data, loading, update, uploadBranding } = useClassSettings(classId);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [brandingMode, setBrandingMode] = useState<'inherit' | 'text' | 'image'>('inherit');
  const [brandingText, setBrandingText] = useState('');
  const [brandingImage, setBrandingImage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setName(data.name);
    setDescription(data.description ?? '');
    setBrandingMode(data.brandingMode as 'inherit' | 'text' | 'image');
    setBrandingText(data.brandingText ?? '');
    setBrandingImage(data.brandingImage);
  }, [data]);

  async function onSave() {
    setSaving(true);
    setErr(null);
    try {
      await update({
        name, description: description || null,
        brandingMode,
        brandingText: brandingMode === 'text' ? brandingText : null,
        brandingImage: brandingMode === 'image' ? brandingImage : null,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : '저장 실패');
    } finally {
      setSaving(false);
    }
  }

  async function onUpload(file: File) {
    setErr(null);
    try {
      const url = await uploadBranding(file);
      setBrandingImage(url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '업로드 실패');
    }
  }

  if (loading || !data) return <div className="text-sm text-zinc-500">로딩 중…</div>;

  return (
    <div className="space-y-5">
      <div>
        <label className="block text-sm font-medium text-zinc-200">클래스 이름</label>
        <input
          type="text" maxLength={50} value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-zinc-200">설명 (선택)</label>
        <textarea
          rows={3} maxLength={500} value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="mt-1 w-full rounded border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white"
        />
        <p className="mt-1 text-[11px] text-zinc-500">{description.length}/500</p>
      </div>

      <div>
        <label className="block text-sm font-medium text-zinc-200">로고</label>
        <div className="mt-2 flex gap-3">
          {(['inherit', 'text', 'image'] as const).map((m) => (
            <label key={m} className="flex items-center gap-1">
              <input type="radio" name="brandingMode" value={m} checked={brandingMode === m}
                onChange={() => setBrandingMode(m)} />
              <span className="text-sm text-zinc-300">{m === 'inherit' ? '기본 (플랫폼)' : m === 'text' ? '텍스트' : '이미지'}</span>
            </label>
          ))}
        </div>
        {brandingMode === 'text' && (
          <input
            type="text" maxLength={40} value={brandingText}
            onChange={(e) => setBrandingText(e.target.value)}
            placeholder="🚀 마이클래스"
            className="mt-2 w-full rounded border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white"
          />
        )}
        {brandingMode === 'image' && (
          <div className="mt-2 space-y-2">
            {brandingImage && (
              <img src={brandingImage} alt="현재 로고" className="h-12 w-auto rounded border border-zinc-700" />
            )}
            <input type="file" accept="image/jpeg,image/png,image/webp"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void onUpload(f); }}
              className="text-sm text-zinc-300" />
            <p className="text-[11px] text-zinc-500">jpg/png/webp, 최대 2MB</p>
          </div>
        )}
      </div>

      {err && <div className="rounded border border-red-700 bg-red-950 px-3 py-2 text-sm text-red-200">{err}</div>}

      <div className="flex justify-end pt-2">
        <button onClick={onSave} disabled={saving}
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50">
          {saving ? '저장 중…' : '저장'}
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: ClassSettingsModal에서 GeneralTab import**

`apps/web/src/components/ui/ClassSettingsModal.tsx` 상단 import에 추가:
```typescript
import { GeneralTab } from './ClassSettingsModal/tabs/GeneralTab';
```

기존 `{tab === 'general' && <PlaceholderTab ...>}` 라인을 다음으로 교체:
```tsx
{tab === 'general' && <GeneralTab classId={classId} />}
```

- [ ] **Step 6: 빌드 + 수동 확인**

```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test
```

`pnpm dev` 후: 매니저 계정 → 기어 → 일반 탭 → 이름 변경 → 저장 → 사이드바 헤더 즉시 갱신 확인. 텍스트/이미지 모드 전환 + 업로드 확인.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx \
  apps/web/src/app/api/v1/classes/\[classId\]/settings/route.ts \
  apps/web/src/app/api/v1/classes/\[classId\]/branding/upload/route.ts \
  apps/web/src/hooks/useClassSettings.ts \
  apps/web/src/components/ui/ClassSettingsModal.tsx
git commit -m "feat(settings): GeneralTab — class name/description/logo (PATCH + branding upload)"
```

---

## Task 7: ColorTab + ColorDot in sidebar

**Files:**
- Create: `apps/web/src/components/ui/ColorDot.tsx`
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ColorTab.tsx`
- Modify: `apps/web/src/components/layout/Sidebar.tsx` (클래스 목록에 ColorDot)
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx` (placeholder → ColorTab)
- Modify: `apps/web/src/app/api/v1/classes/route.ts` (응답에 colorPreset 포함 — 또는 EnrollmentDto)

- [ ] **Step 1: 색상 매핑 + ColorDot 작성**

Create `apps/web/src/components/ui/ColorDot.tsx`:

```tsx
const PRESET_HEX: Record<string, string> = {
  red:    '#ef4444',
  orange: '#f97316',
  yellow: '#eab308',
  green:  '#22c55e',
  teal:   '#14b8a6',
  blue:   '#3b82f6',
  purple: '#a855f7',
  pink:   '#ec4899',
};

export function ColorDot({ color, size = 8 }: { color: string | null; size?: number }) {
  if (!color || !PRESET_HEX[color]) return null;
  return (
    <span
      className="inline-block rounded-full"
      style={{ backgroundColor: PRESET_HEX[color], width: size, height: size }}
      aria-hidden
    />
  );
}

export function getColorHex(preset: string | null): string | null {
  if (!preset) return null;
  return PRESET_HEX[preset] ?? null;
}
```

- [ ] **Step 2: ColorTab 작성**

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/ColorTab.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { COLOR_PRESETS, type ColorPreset } from '@campfire/shared';
import { useClassSettings } from '@/hooks/useClassSettings';
import { ColorDot } from '@/components/ui/ColorDot';

export function ColorTab({ classId }: { classId: string }) {
  const { data, loading, update } = useClassSettings(classId);
  const [selected, setSelected] = useState<ColorPreset | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (data) setSelected(data.colorPreset as ColorPreset | null); }, [data]);

  async function onPick(c: ColorPreset | null) {
    setSelected(c);
    setSaving(true);
    setErr(null);
    try {
      await update({ colorPreset: c });
    } catch (e) {
      setErr(e instanceof Error ? e.message : '저장 실패');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="text-sm text-zinc-500">로딩 중…</div>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-400">클래스 색상은 사이드바 클래스 목록에서 좌측 dot으로 표시됩니다.</p>
      <div className="flex flex-wrap gap-3">
        <button onClick={() => onPick(null)}
          className={`flex h-10 w-10 items-center justify-center rounded border ${
            selected === null ? 'border-white bg-zinc-700' : 'border-zinc-600 bg-zinc-800'
          }`}
          aria-label="색상 없음">
          <span className="text-xs text-zinc-400">없음</span>
        </button>
        {COLOR_PRESETS.map((c) => (
          <button key={c} onClick={() => onPick(c)}
            className={`flex h-10 w-10 items-center justify-center rounded border-2 ${
              selected === c ? 'border-white' : 'border-transparent hover:border-zinc-500'
            }`}
            aria-label={`색상 ${c}`}>
            <ColorDot color={c} size={20} />
          </button>
        ))}
      </div>
      {saving && <p className="text-xs text-zinc-500">저장 중…</p>}
      {err && <div className="rounded border border-red-700 bg-red-950 px-3 py-2 text-sm text-red-200">{err}</div>}
    </div>
  );
}
```

- [ ] **Step 3: ClassSettingsModal에 ColorTab 연결**

`apps/web/src/components/ui/ClassSettingsModal.tsx`:
```typescript
import { ColorTab } from './ClassSettingsModal/tabs/ColorTab';
```
교체:
```tsx
{tab === 'color' && <ColorTab classId={classId} />}
```

- [ ] **Step 4: GET /classes 응답에 colorPreset 포함**

`apps/web/src/app/api/v1/classes/route.ts` 또는 enrollments fetch endpoint를 grep으로 찾아 — 사용자 클래스 목록을 반환하는 endpoint의 응답 select에 `colorPreset: true` 추가.

```bash
grep -rn "enrollments\.\(role\|class\)" apps/web/src/app/api/v1/classes apps/web/src/app/api/v1/users 2>/dev/null | head -10
```

대표 후보: `apps/web/src/app/api/v1/users/me/classes/route.ts` 또는 `/classes/route.ts`. 해당 파일의 select clause에 `colorPreset: true` 추가 (스키마 확인 후 정확한 필드명 적용).

- [ ] **Step 5: Sidebar 클래스 목록 item에 ColorDot 추가**

`apps/web/src/components/layout/Sidebar.tsx`의 클래스 목록 렌더 부분 (line 229-240 부근, `{classes.map((cls) => ...`):

```tsx
{classes.map((cls) => (
  <li key={cls.classId}>
    <button
      onClick={() => onClassSelect(cls.classId)}
      className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] transition-colors ${
        visualSelectedClassId === cls.classId
          ? 'bg-zinc-700/60 text-white'
          : 'text-zinc-400 hover:bg-[#35373c] hover:text-zinc-200'
      }`}
    >
      <ColorDot color={cls.colorPreset ?? null} />
      <span className="truncate">{cls.className}</span>
    </button>
  </li>
))}
```

Sidebar import에 ColorDot 추가:
```typescript
import { ColorDot } from '@/components/ui/ColorDot';
```

EnrollmentDto에 `colorPreset?: string | null` 필드 없으면 `packages/shared/src/contracts/index.ts`에 추가.

- [ ] **Step 6: typecheck + 수동 확인**

```bash
pnpm typecheck
```

`pnpm dev` 후: 색상 탭에서 색 선택 → 즉시 저장 → 사이드바 클래스 목록에 dot 표시.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/ui/ColorDot.tsx \
  apps/web/src/components/ui/ClassSettingsModal/tabs/ColorTab.tsx \
  apps/web/src/components/ui/ClassSettingsModal.tsx \
  apps/web/src/components/layout/Sidebar.tsx \
  apps/web/src/app/api/v1/ \
  packages/shared/src/contracts/index.ts
git commit -m "feat(settings): ColorTab + ColorDot in sidebar class list"
```

---

## Task 8: MembersTab (GET members + PATCH role + DELETE kick)

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/members/route.ts`
- Create: `apps/web/src/app/api/v1/classes/[classId]/members/[userId]/role/route.ts`
- Create: `apps/web/src/app/api/v1/classes/[classId]/members/[userId]/route.ts`
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/MembersTab.tsx`
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx` (placeholder → MembersTab)

- [ ] **Step 1: GET members endpoint**

Create `apps/web/src/app/api/v1/classes/[classId]/members/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment) return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }
  const url = new URL(req.url);
  const search = url.searchParams.get('search')?.trim() ?? '';
  const role = url.searchParams.get('role') ?? '';

  const where: Parameters<typeof prisma.enrollment.findMany>[0]['where'] = {
    classId,
    ...(role ? { role: role as 'STUDENT' | 'MENTOR' | 'MANAGER' | 'ASSISTANT' | 'INSTRUCTOR' } : {}),
    ...(search ? { user: { OR: [
      { name: { contains: search, mode: 'insensitive' as const } },
      { email: { contains: search, mode: 'insensitive' as const } },
    ] } } : {}),
  };

  const rows = await prisma.enrollment.findMany({
    where,
    include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
    orderBy: [{ role: 'asc' }, { user: { name: 'asc' } }],
  });

  return NextResponse.json({
    data: rows.map((r) => ({
      userId: r.user.id, name: r.user.name, email: r.user.email,
      avatarUrl: r.user.avatarUrl, role: r.role, joinedAt: r.enrolledAt.toISOString(),
    })),
  });
});
```

- [ ] **Step 2: PATCH role endpoint**

Create `apps/web/src/app/api/v1/classes/[classId]/members/[userId]/role/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

const ALLOWED_TARGET_ROLES = new Set(['STUDENT', 'MENTOR']);

export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string; userId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId, userId } = await params;
  const isAdmin = session.user.role === 'ADMIN';

  if (!isAdmin) {
    const actor = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!actor || !isManagementRole(actor.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  if (userId === session.user.id) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '자기 자신의 역할은 변경할 수 없습니다' } }, { status: 400 });
  }

  const target = await prisma.enrollment.findUnique({ where: { userId_classId: { userId, classId } } });
  if (!target) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '대상 enrollment 없음' } }, { status: 404 });
  if (isManagementRole(target.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '관리권한 역할은 어드민 페이지에서 관리하세요' } }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const newRole = typeof body.role === 'string' ? body.role : '';
  if (!ALLOWED_TARGET_ROLES.has(newRole)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '역할은 STUDENT or MENTOR' } }, { status: 400 });
  }

  const updated = await prisma.enrollment.update({
    where: { userId_classId: { userId, classId } },
    data: { role: newRole as 'STUDENT' | 'MENTOR' },
  });

  return NextResponse.json({ data: { enrollment: { userId, classId, role: updated.role } } });
});
```

- [ ] **Step 3: DELETE kick endpoint**

Create `apps/web/src/app/api/v1/classes/[classId]/members/[userId]/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

export const DELETE = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string; userId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId, userId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const actor = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!actor || !isManagementRole(actor.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }
  if (userId === session.user.id) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '자기 자신은 강퇴할 수 없습니다' } }, { status: 400 });
  }
  const target = await prisma.enrollment.findUnique({ where: { userId_classId: { userId, classId } } });
  if (!target) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '대상 enrollment 없음' } }, { status: 404 });
  if (isManagementRole(target.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '관리권한 역할은 어드민 페이지에서 관리하세요' } }, { status: 403 });
  }

  await prisma.enrollment.delete({ where: { userId_classId: { userId, classId } } });

  return new NextResponse(null, { status: 204 });
});
```

- [ ] **Step 4: MembersTab 컴포넌트**

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/MembersTab.tsx`:

```tsx
'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { getRoleLabel } from '@campfire/shared';
import { canManageMember } from '../_lib';

interface Member {
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  joinedAt: string;
}

export function MembersTab({ classId }: { classId: string }) {
  const { data: session } = useSession();
  const isAdmin = session?.user?.role === 'ADMIN';
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    const res = await fetch(`/api/v1/classes/${classId}/members?${params.toString()}`);
    const json = await res.json();
    setMembers(json.data ?? []);
    setLoading(false);
  }, [classId, search]);

  useEffect(() => { void reload(); }, [reload]);

  async function changeRole(userId: string, role: 'STUDENT' | 'MENTOR') {
    setErr(null);
    const res = await fetch(`/api/v1/classes/${classId}/members/${userId}/role`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      setErr(j?.error?.message ?? '변경 실패');
      return;
    }
    void reload();
  }

  async function kick(userId: string, name: string) {
    if (!confirm(`${name}님을 클래스에서 제외하시겠습니까?\n이 사용자가 보낸 메시지는 유지되지만 클래스 접근이 즉시 차단됩니다.`)) return;
    setErr(null);
    const res = await fetch(`/api/v1/classes/${classId}/members/${userId}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) {
      const j = await res.json().catch(() => null);
      setErr(j?.error?.message ?? '강퇴 실패');
      return;
    }
    void reload();
  }

  return (
    <div className="space-y-3">
      <input
        type="text" value={search} placeholder="이름·이메일 검색"
        onChange={(e) => setSearch(e.target.value)}
        className="w-full rounded border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white"
      />
      {err && <div className="rounded border border-red-700 bg-red-950 px-3 py-2 text-sm text-red-200">{err}</div>}
      {loading && <div className="text-sm text-zinc-500">로딩…</div>}
      <ul className="divide-y divide-zinc-800 rounded border border-zinc-800">
        {members.map((m) => {
          const isSelf = m.userId === session?.user?.id;
          const canManage = !isSelf && canManageMember('INSTRUCTOR', m.role, isAdmin);
          // actor role 정확 판단은 enrollment fetch 필요 — 매니저+/admin면 어차피 모달 접근 가능하므로 actor를 management로 가정
          return (
            <li key={m.userId} className="flex items-center gap-3 px-3 py-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-700 text-xs font-bold text-white">
                {m.name.charAt(0)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="truncate text-sm text-zinc-100">{m.name}</div>
                <div className="truncate text-[11px] text-zinc-500">{m.email}</div>
              </div>
              <div className="text-xs text-zinc-400">{getRoleLabel(m.role)}</div>
              {canManage ? (
                <div className="flex gap-1">
                  {m.role === 'STUDENT' && (
                    <button onClick={() => changeRole(m.userId, 'MENTOR')}
                      className="rounded bg-zinc-700 px-2 py-1 text-[11px] text-white hover:bg-zinc-600">
                      → 멘토
                    </button>
                  )}
                  {m.role === 'MENTOR' && (
                    <button onClick={() => changeRole(m.userId, 'STUDENT')}
                      className="rounded bg-zinc-700 px-2 py-1 text-[11px] text-white hover:bg-zinc-600">
                      → 학생
                    </button>
                  )}
                  <button onClick={() => kick(m.userId, m.name)}
                    className="rounded bg-red-900 px-2 py-1 text-[11px] text-red-100 hover:bg-red-800">
                    강퇴
                  </button>
                </div>
              ) : (
                <span className="text-[10px] text-zinc-600">
                  {isSelf ? '본인' : '어드민 페이지에서 관리'}
                </span>
              )}
            </li>
          );
        })}
        {!loading && members.length === 0 && (
          <li className="px-3 py-8 text-center text-sm text-zinc-500">멤버 없음</li>
        )}
      </ul>
    </div>
  );
}
```

- [ ] **Step 5: ClassSettingsModal에 MembersTab 연결**

`ClassSettingsModal.tsx`:
```typescript
import { MembersTab } from './ClassSettingsModal/tabs/MembersTab';
```
교체:
```tsx
{tab === 'members' && <MembersTab classId={classId} />}
```

- [ ] **Step 6: typecheck + 수동 확인**

```bash
pnpm typecheck && pnpm --filter @campfire/web test
```

수동: 매니저 계정 → 멤버 탭 → 학생 → 멘토 전환 → 강퇴 확인. management 사용자 row는 버튼 없이 "어드민 페이지에서 관리" 메시지 노출.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/app/api/v1/classes/\[classId\]/members/ \
  apps/web/src/components/ui/ClassSettingsModal/tabs/MembersTab.tsx \
  apps/web/src/components/ui/ClassSettingsModal.tsx
git commit -m "feat(settings): MembersTab — list/search/role-change/kick (STUDENT/MENTOR only)"
```

---

## Task 9: AnnouncementChannelsTab (PATCH channel type)

**Files:**
- Create: `apps/web/src/app/api/v1/channels/[channelId]/type/route.ts`
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/AnnouncementChannelsTab.tsx`
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx`

- [ ] **Step 1: PATCH type endpoint**

Create `apps/web/src/app/api/v1/channels/[channelId]/type/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

const ALLOWED_NEW_TYPES = new Set(['TEXT', 'ANNOUNCEMENT']);

export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { channelId } = await params;
  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  if (channel.type === 'DM' || channel.type === 'VOICE') {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'DM/VOICE 채널은 type 변경 불가' } }, { status: 400 });
  }
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }
  const body = await req.json().catch(() => ({}));
  const newType = typeof body.type === 'string' ? body.type : '';
  if (!ALLOWED_NEW_TYPES.has(newType)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'type은 TEXT 또는 ANNOUNCEMENT' } }, { status: 400 });
  }
  const updated = await prisma.channel.update({
    where: { id: channelId },
    data: { type: newType as 'TEXT' | 'ANNOUNCEMENT' },
  });
  return NextResponse.json({
    data: {
      channel: {
        id: updated.id, classId: updated.classId, name: updated.name,
        description: updated.description, type: updated.type, isPrivate: updated.isPrivate,
        position: updated.position, createdAt: updated.createdAt.toISOString(),
      },
    },
  });
});
```

- [ ] **Step 2: AnnouncementChannelsTab 컴포넌트**

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/AnnouncementChannelsTab.tsx`:

```tsx
'use client';

import { useEffect, useState, useCallback } from 'react';
import { Hash, Megaphone } from 'lucide-react';

interface ChannelRow {
  id: string;
  name: string;
  type: string;
}

export function AnnouncementChannelsTab({ classId }: { classId: string }) {
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/v1/classes/${classId}/channels`);
    const json = await res.json();
    setChannels((json.data ?? []).filter((c: ChannelRow) => c.type === 'TEXT' || c.type === 'ANNOUNCEMENT'));
    setLoading(false);
  }, [classId]);

  useEffect(() => { void reload(); }, [reload]);

  async function toggle(ch: ChannelRow) {
    const newType = ch.type === 'TEXT' ? 'ANNOUNCEMENT' : 'TEXT';
    const message = newType === 'ANNOUNCEMENT'
      ? `"${ch.name}" 채널을 공지 채널로 전환하면 학생은 메시지를 작성할 수 없습니다. 기존 메시지는 보존됩니다. 진행할까요?`
      : `"${ch.name}" 채널을 일반 채널로 전환하면 모든 멤버가 메시지를 작성할 수 있게 됩니다. 진행할까요?`;
    if (!confirm(message)) return;
    setErr(null);
    const res = await fetch(`/api/v1/channels/${ch.id}/type`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: newType }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      setErr(j?.error?.message ?? '전환 실패');
      return;
    }
    void reload();
  }

  if (loading) return <div className="text-sm text-zinc-500">로딩…</div>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-400">공지 채널은 management+ 멤버만 메시지를 작성할 수 있습니다.</p>
      {err && <div className="rounded border border-red-700 bg-red-950 px-3 py-2 text-sm text-red-200">{err}</div>}
      <ul className="divide-y divide-zinc-800 rounded border border-zinc-800">
        {channels.map((ch) => (
          <li key={ch.id} className="flex items-center gap-3 px-3 py-2">
            {ch.type === 'ANNOUNCEMENT' ? <Megaphone size={16} className="text-orange-400" /> : <Hash size={16} className="text-zinc-500" />}
            <span className="flex-1 truncate text-sm text-zinc-100">{ch.name}</span>
            <span className="text-[11px] text-zinc-500">{ch.type === 'ANNOUNCEMENT' ? '공지' : '일반'}</span>
            <button onClick={() => toggle(ch)}
              className="rounded bg-zinc-700 px-3 py-1 text-xs text-white hover:bg-zinc-600">
              {ch.type === 'ANNOUNCEMENT' ? '일반으로' : '공지로'}
            </button>
          </li>
        ))}
        {channels.length === 0 && (
          <li className="px-3 py-8 text-center text-sm text-zinc-500">전환 가능한 채널 없음</li>
        )}
      </ul>
    </div>
  );
}
```

- [ ] **Step 3: ClassSettingsModal 연결**

```typescript
import { AnnouncementChannelsTab } from './ClassSettingsModal/tabs/AnnouncementChannelsTab';
```
```tsx
{tab === 'announcements' && <AnnouncementChannelsTab classId={classId} />}
```

- [ ] **Step 4: typecheck + 수동 확인**

```bash
pnpm typecheck
```

수동: 매니저 → 공지 채널 탭 → TEXT → ANNOUNCEMENT 전환 confirm dialog → 학생 계정으로 해당 채널에서 메시지 작성 시도 → 거부 확인.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/channels/\[channelId\]/type/route.ts \
  apps/web/src/components/ui/ClassSettingsModal/tabs/AnnouncementChannelsTab.tsx \
  apps/web/src/components/ui/ClassSettingsModal.tsx
git commit -m "feat(settings): AnnouncementChannelsTab — TEXT<->ANNOUNCEMENT toggle with warning"
```

---

## Task 10: GroupsTab (기존 페이지 흡수)

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/GroupsTab.tsx`
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx`
- Reference: `apps/web/src/app/classes/[classId]/groups/page.tsx` (기존 페이지 콘텐츠 추출)

- [ ] **Step 1: 기존 groups page 콘텐츠 분석**

Read `apps/web/src/app/classes/[classId]/groups/page.tsx` 전체 — 어떤 UI/state/API 호출이 있는지 파악. 모달 친화적으로 재구성.

- [ ] **Step 2: GroupsTab 컴포넌트 작성**

기존 page.tsx의 핵심 로직을 GroupsTab으로 추출. 페이지 wrapper(layout)·페이지 헤더 제외하고 컨텐츠만 옮김. API 호출(`/api/v1/classes/[classId]/groups/*`)은 그대로 사용.

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/GroupsTab.tsx`:

```tsx
'use client';

import { useCallback, useEffect, useState } from 'react';

interface Group { id: string; name: string; slug: string; description: string | null; memberCount: number; }

export function GroupsTab({ classId }: { classId: string }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/v1/classes/${classId}/groups`);
    const json = await res.json();
    setGroups(json.data ?? []);
    setLoading(false);
  }, [classId]);

  useEffect(() => { void reload(); }, [reload]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const res = await fetch(`/api/v1/classes/${classId}/groups`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, slug }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      setErr(j?.error?.message ?? '그룹 생성 실패');
      return;
    }
    setName(''); setSlug('');
    void reload();
  }

  async function remove(groupId: string, groupName: string) {
    if (!confirm(`그룹 "${groupName}"을 삭제하시겠습니까?`)) return;
    setErr(null);
    const res = await fetch(`/api/v1/classes/${classId}/groups/${groupId}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) {
      const j = await res.json().catch(() => null);
      setErr(j?.error?.message ?? '삭제 실패');
      return;
    }
    void reload();
  }

  return (
    <div className="space-y-4">
      <form onSubmit={create} className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="그룹 이름" required
          className="flex-1 rounded border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white" />
        <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="slug (영문)" required
          className="w-32 rounded border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white" />
        <button type="submit" className="rounded bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500">
          추가
        </button>
      </form>
      {err && <div className="rounded border border-red-700 bg-red-950 px-3 py-2 text-sm text-red-200">{err}</div>}
      {loading ? <div className="text-sm text-zinc-500">로딩…</div> : (
        <ul className="divide-y divide-zinc-800 rounded border border-zinc-800">
          {groups.map((g) => (
            <li key={g.id} className="flex items-center gap-3 px-3 py-2">
              <span className="flex-1 truncate text-sm text-zinc-100">
                @@{g.slug} · {g.name}
                {g.description && <span className="ml-2 text-xs text-zinc-500">— {g.description}</span>}
              </span>
              <span className="text-[11px] text-zinc-500">{g.memberCount}명</span>
              <button onClick={() => remove(g.id, g.name)} className="rounded bg-red-900 px-2 py-1 text-[11px] text-red-100 hover:bg-red-800">
                삭제
              </button>
            </li>
          ))}
          {groups.length === 0 && <li className="px-3 py-8 text-center text-sm text-zinc-500">그룹 없음</li>}
        </ul>
      )}
    </div>
  );
}
```

**Note:** 기존 page.tsx의 멤버 관리(그룹 내 멤버 추가/제거) UI가 더 복잡할 수 있음. Step 1에서 확인 후 필요시 모달 안의 모달(서브 드로어) 또는 expandable row로 확장. 본 step은 그룹 CRUD 기본만 다룸.

- [ ] **Step 3: ClassSettingsModal 연결**

```typescript
import { GroupsTab } from './ClassSettingsModal/tabs/GroupsTab';
```
```tsx
{tab === 'groups' && <GroupsTab classId={classId} />}
```

- [ ] **Step 4: typecheck + 수동 확인**

```bash
pnpm typecheck
```

수동: 매니저 → 그룹 탭 → 그룹 생성 → 삭제 → 기존 `/classes/[classId]/groups` 페이지와 동일 결과 (멤버 관리는 page에서만 가능 상태 — 다음 task에서 redirect로 모달 진입).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/GroupsTab.tsx \
  apps/web/src/components/ui/ClassSettingsModal.tsx
git commit -m "feat(settings): GroupsTab — basic CRUD absorbed into modal"
```

---

## Task 11: DailyPopupTab (TipTap + image extension + PUT)

**Files:**
- Modify: `apps/web/package.json` (add `@tiptap/extension-image`)
- Create: `apps/web/src/app/api/v1/classes/[classId]/daily-popup/route.ts`
- Create: `apps/web/src/app/api/v1/classes/[classId]/daily-popup/image/route.ts`
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/DailyPopupTab.tsx`
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx`

- [ ] **Step 1: TipTap image extension 추가**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm --filter @campfire/web add @tiptap/extension-image@^3.22.4
```

Expected: `apps/web/package.json`에 `"@tiptap/extension-image": "^3.22.4"` 추가.

- [ ] **Step 2: GET + PUT /daily-popup endpoint**

Create `apps/web/src/app/api/v1/classes/[classId]/daily-popup/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';
import { validateTipTapContent, isContentNonEmpty } from '@/lib/tiptap-validation';
import { toKSTDate } from '@/lib/kst-date';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment) return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const popup = await prisma.dailyPopup.findUnique({ where: { classId } });
  if (!popup) return NextResponse.json({ data: { popup: null, shouldShow: false } });

  const view = await prisma.dailyPopupView.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  const todayKST = toKSTDate(new Date());
  const lastSeenKST = view ? toKSTDate(view.lastSeenDate) : null;
  const shouldShow = popup.enabled && isContentNonEmpty(popup.contentJson as never) && lastSeenKST !== todayKST;

  return NextResponse.json({
    data: {
      popup: {
        id: popup.id, classId: popup.classId, enabled: popup.enabled,
        contentJson: popup.contentJson, updatedBy: popup.updatedBy,
        createdAt: popup.createdAt.toISOString(), updatedAt: popup.updatedAt.toISOString(),
      },
      shouldShow,
    },
  });
});

export const PUT = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }
  const body = await req.json().catch(() => ({}));
  const enabled = typeof body.enabled === 'boolean' ? body.enabled : true;
  const contentJson = body.contentJson;
  if (!contentJson || typeof contentJson !== 'object') {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'contentJson 필요' } }, { status: 400 });
  }
  const v = validateTipTapContent(contentJson, { maxTextLength: 5000, maxImages: 5 });
  if (!v.ok) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `contentJson 검증 실패: ${v.reason}` } }, { status: 400 });
  }
  const popup = await prisma.dailyPopup.upsert({
    where: { classId },
    update: { enabled, contentJson, updatedBy: session.user.id },
    create: { classId, enabled, contentJson, updatedBy: session.user.id },
  });
  return NextResponse.json({
    data: {
      popup: {
        id: popup.id, classId: popup.classId, enabled: popup.enabled,
        contentJson: popup.contentJson, updatedBy: popup.updatedBy,
        createdAt: popup.createdAt.toISOString(), updatedAt: popup.updatedAt.toISOString(),
      },
    },
  });
});
```

- [ ] **Step 3: POST /daily-popup/image endpoint**

Create `apps/web/src/app/api/v1/classes/[classId]/daily-popup/image/route.ts`:

(Task 6 step 2와 거의 동일 패턴, prefix `class-daily/`, max 5MB)

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { withErrorHandler } from '@/lib/api-error';
import { env } from '@/lib/env';
import { isManagementRole } from '@campfire/shared';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIME_TO_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 5 * 1024 * 1024;

export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }
  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'file 필요' } }, { status: 400 });
  if (!ALLOWED_MIME.has(file.type)) return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'jpg/png/webp만' } }, { status: 400 });
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.byteLength > MAX_BYTES) return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '5MB 초과' } }, { status: 400 });
  const ext = MIME_TO_EXT[file.type];
  const key = `class-daily/${classId}/${randomUUID()}.${ext}`;
  const useOci = !!(env.oci.namespace && env.oci.accessKey && env.oci.secretKey);
  let url: string;
  if (useOci) {
    const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
    const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;
    const s3 = new S3Client({
      region: 'us-east-1', endpoint, forcePathStyle: true,
      credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
    });
    await s3.send(new PutObjectCommand({ Bucket: env.oci.bucket, Key: key, Body: buffer, ContentType: file.type }));
    url = `https://objectstorage.${env.oci.region}.oraclecloud.com/n/${env.oci.namespace}/b/${env.oci.bucket}/o/${encodeURIComponent(key)}`;
  } else {
    const { writeFile, mkdir } = await import('fs/promises');
    const { join } = await import('path');
    const uploadDir = join(process.cwd(), 'public', 'uploads', 'class-daily', classId);
    await mkdir(uploadDir, { recursive: true });
    const filename = `${randomUUID()}.${ext}`;
    await writeFile(join(uploadDir, filename), buffer);
    url = `/uploads/class-daily/${classId}/${filename}`;
  }
  return NextResponse.json({ data: { url } });
});
```

- [ ] **Step 4: DailyPopupTab 컴포넌트**

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/DailyPopupTab.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { validateTipTapContent } from '@/lib/tiptap-validation';

export function DailyPopupTab({ classId }: { classId: string }) {
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Image.configure({ inline: false, allowBase64: false }),
      Placeholder.configure({ placeholder: '오늘의 공지·과제·일정을 작성하세요…' }),
    ],
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    editorProps: {
      attributes: {
        class: 'min-h-[280px] rounded border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white prose prose-invert max-w-none focus:outline-none',
      },
    },
  });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const res = await fetch(`/api/v1/classes/${classId}/daily-popup`);
      const json = await res.json();
      if (cancelled || !editor) return;
      if (json.data.popup) {
        setEnabled(json.data.popup.enabled);
        editor.commands.setContent(json.data.popup.contentJson);
      } else {
        setEnabled(true);
        editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] });
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [classId, editor]);

  async function onAddImage(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`/api/v1/classes/${classId}/daily-popup/image`, { method: 'POST', body: fd });
    const json = await res.json();
    if (!res.ok) {
      setErr(json?.error?.message ?? '이미지 업로드 실패');
      return;
    }
    editor?.chain().focus().setImage({ src: json.data.url }).run();
  }

  async function onSave() {
    if (!editor) return;
    setErr(null); setInfo(null);
    const content = editor.getJSON();
    const v = validateTipTapContent(content, { maxTextLength: 5000, maxImages: 5 });
    if (!v.ok) {
      const reasons: Record<string, string> = {
        NOT_A_DOC: '문서 구조 오류',
        INVALID_NODE_TYPE: '허용되지 않은 노드',
        INVALID_MARK_TYPE: '허용되지 않은 서식',
        TEXT_TOO_LONG: '본문이 5000자를 초과합니다',
        TOO_MANY_IMAGES: '이미지는 최대 5장까지',
      };
      setErr(reasons[v.reason] ?? v.reason);
      return;
    }
    setSaving(true);
    const res = await fetch(`/api/v1/classes/${classId}/daily-popup`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled, contentJson: content }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      setErr(j?.error?.message ?? '저장 실패');
    } else {
      setInfo('저장됨');
    }
    setSaving(false);
  }

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm text-zinc-300">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        활성화 (체크 해제 시 학생에게 노출 안 됨)
      </label>

      <div className="flex gap-2">
        <button onClick={() => editor?.chain().focus().toggleBold().run()}
          className="rounded bg-zinc-700 px-2 py-1 text-xs text-white hover:bg-zinc-600">B</button>
        <button onClick={() => editor?.chain().focus().toggleItalic().run()}
          className="rounded bg-zinc-700 px-2 py-1 text-xs italic text-white hover:bg-zinc-600">I</button>
        <button onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
          className="rounded bg-zinc-700 px-2 py-1 text-xs text-white hover:bg-zinc-600">H2</button>
        <button onClick={() => editor?.chain().focus().toggleBulletList().run()}
          className="rounded bg-zinc-700 px-2 py-1 text-xs text-white hover:bg-zinc-600">목록</button>
        <label className="rounded bg-zinc-700 px-2 py-1 text-xs text-white hover:bg-zinc-600 cursor-pointer">
          이미지
          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void onAddImage(f); }} />
        </label>
      </div>

      <EditorContent editor={editor} />

      {err && <div className="rounded border border-red-700 bg-red-950 px-3 py-2 text-sm text-red-200">{err}</div>}
      {info && <div className="text-sm text-green-400">{info}</div>}

      <div className="flex justify-end">
        <button onClick={onSave} disabled={saving}
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50">
          {saving ? '저장 중…' : '저장'}
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: ClassSettingsModal 연결**

```typescript
import { DailyPopupTab } from './ClassSettingsModal/tabs/DailyPopupTab';
```
```tsx
{tab === 'daily-popup' && <DailyPopupTab classId={classId} />}
```

- [ ] **Step 6: typecheck + 수동 확인**

```bash
pnpm typecheck
```

수동: 매니저 → 데일리 팝업 탭 → 본문 작성 + 이미지 추가 + 저장 → DB에 jsonb row 들어가는지 확인 (다음 task에서 학생 노출 검증).

- [ ] **Step 7: Commit**

```bash
git add apps/web/package.json apps/web/pnpm-lock.yaml \
  apps/web/src/app/api/v1/classes/\[classId\]/daily-popup/ \
  apps/web/src/components/ui/ClassSettingsModal/tabs/DailyPopupTab.tsx \
  apps/web/src/components/ui/ClassSettingsModal.tsx
git commit -m "feat(settings): DailyPopupTab — TipTap editor with image upload + validation"
```

---

## Task 12: DailyPopupViewer (학생 노출 + POST seen)

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/daily-popup/seen/route.ts`
- Create: `apps/web/src/components/ui/DailyPopupViewer.tsx`
- Create: `apps/web/src/hooks/useDailyPopup.ts`
- Modify: `apps/web/src/components/layout/AppShell.tsx` (Viewer mount)

- [ ] **Step 1: POST /seen endpoint**

Create `apps/web/src/app/api/v1/classes/[classId]/daily-popup/seen/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { toKSTDate } from '@/lib/kst-date';

export const POST = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
  if (!enrollment) return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });

  const today = toKSTDate(new Date()); // 'YYYY-MM-DD'
  await prisma.dailyPopupView.upsert({
    where: { userId_classId: { userId: session.user.id, classId } },
    update: { lastSeenDate: new Date(`${today}T00:00:00Z`) },
    create: { userId: session.user.id, classId, lastSeenDate: new Date(`${today}T00:00:00Z`) },
  });
  return new NextResponse(null, { status: 204 });
});
```

- [ ] **Step 2: useDailyPopup 훅**

Create `apps/web/src/hooks/useDailyPopup.ts`:

```typescript
import { useCallback, useEffect, useState } from 'react';

interface PopupData {
  popup: { id: string; contentJson: unknown; enabled: boolean } | null;
  shouldShow: boolean;
}

export function useDailyPopup(classId: string | null) {
  const [data, setData] = useState<PopupData | null>(null);

  useEffect(() => {
    if (!classId) { setData(null); return; }
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}/daily-popup`)
      .then((r) => r.ok ? r.json() : null)
      .then((j) => { if (!cancelled) setData(j?.data ?? null); })
      .catch(() => { if (!cancelled) setData(null); });
    return () => { cancelled = true; };
  }, [classId]);

  const markSeen = useCallback(async () => {
    if (!classId) return;
    await fetch(`/api/v1/classes/${classId}/daily-popup/seen`, { method: 'POST' });
    setData((d) => d ? { ...d, shouldShow: false } : d);
  }, [classId]);

  return { data, markSeen };
}
```

- [ ] **Step 3: DailyPopupViewer 컴포넌트**

Create `apps/web/src/components/ui/DailyPopupViewer.tsx`:

```tsx
'use client';

import { useMemo } from 'react';
import { useEditor, EditorContent, generateHTML } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { useDailyPopup } from '@/hooks/useDailyPopup';

export function DailyPopupViewer({ classId }: { classId: string | null }) {
  const { data, markSeen } = useDailyPopup(classId);

  const html = useMemo(() => {
    if (!data?.popup?.contentJson) return '';
    try {
      return generateHTML(data.popup.contentJson as never, [StarterKit, Image]);
    } catch {
      return '';
    }
  }, [data]);

  if (!data?.shouldShow || !data.popup) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="flex max-h-[85vh] w-[640px] max-w-[95vw] flex-col overflow-hidden rounded-lg bg-[#2c2e35] shadow-2xl">
        <header className="border-b border-[#202225] px-5 py-3">
          <h2 className="text-base font-semibold text-white">오늘의 공지</h2>
        </header>
        <div
          className="flex-1 overflow-y-auto px-5 py-4 prose prose-invert max-w-none text-sm"
          dangerouslySetInnerHTML={{ __html: html }}
        />
        <footer className="flex justify-end gap-2 border-t border-[#202225] px-5 py-3">
          <button onClick={() => void markSeen()}
            className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500">
            확인
          </button>
        </footer>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: AppShell에 Viewer mount**

`apps/web/src/components/layout/AppShell.tsx`의 JSX 최상위 또는 main render의 children에 추가:

```tsx
import { DailyPopupViewer } from '@/components/ui/DailyPopupViewer';
```

JSX에 sidebar+main 영역 뒤(혹은 사이드바 안에 있는 ClassSettingsModal과 같은 레벨):

```tsx
<DailyPopupViewer classId={selectedClassId} />
```

- [ ] **Step 5: typecheck + 수동 확인**

```bash
pnpm typecheck
```

수동: 매니저 계정에서 데일리 팝업 작성 → 학생 계정으로 로그인 → 클래스 진입 → 팝업 노출 → "확인" 클릭 → 같은 날 재진입 시 노출 안 됨. KST 자정 지나면 다시 노출됨 (DB의 `last_seen_date` 강제 변경으로 시뮬레이션 가능).

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/api/v1/classes/\[classId\]/daily-popup/seen/route.ts \
  apps/web/src/components/ui/DailyPopupViewer.tsx \
  apps/web/src/hooks/useDailyPopup.ts \
  apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(daily): DailyPopupViewer for students + seen tracking (KST daily reset)"
```

---

## Task 13: 그룹 페이지 redirect

**Files:**
- Modify: `apps/web/src/app/classes/[classId]/groups/page.tsx` (전체 교체 → redirect)
- Modify: `apps/web/src/components/layout/AppShell.tsx` 또는 Sidebar — URL param 감지

- [ ] **Step 1: 기존 page → redirect로 교체**

`apps/web/src/app/classes/[classId]/groups/page.tsx`을 다음으로 교체 (server component redirect):

```tsx
import { redirect } from 'next/navigation';

export default async function GroupsRedirect({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  redirect(`/classes/${classId}?settings=groups`);
}
```

- [ ] **Step 2: AppShell이 URL param 감지하여 모달 열기**

`apps/web/src/components/layout/AppShell.tsx`에서 `useSearchParams`로 `?settings=` 파라미터 감지:

```typescript
import { useSearchParams, useRouter } from 'next/navigation';
import type { TabId } from '@/components/ui/ClassSettingsModal/_lib';
import { TAB_IDS } from '@/components/ui/ClassSettingsModal/_lib';

// component 본문 안에
const searchParams = useSearchParams();
const router = useRouter();
const [initialSettingsTab, setInitialSettingsTab] = useState<TabId | null>(null);

useEffect(() => {
  const tab = searchParams.get('settings');
  if (tab && (TAB_IDS as readonly string[]).includes(tab)) {
    setInitialSettingsTab(tab as TabId);
    // URL clean: query param 제거
    const next = new URL(window.location.href);
    next.searchParams.delete('settings');
    router.replace(next.pathname + next.search);
  }
}, [searchParams, router]);
```

Sidebar 컴포넌트에 `initialSettingsTab` prop을 prop drilling 하거나, 또는 Sidebar 내부에서 `useSearchParams` 직접 사용. 단순성을 위해 후자 선택. Sidebar.tsx의 UserPanel `showClassSettings` 토글 로직을 URL param에 반응하도록 확장:

```typescript
const searchParams = useSearchParams();

useEffect(() => {
  const tab = searchParams?.get('settings');
  if (tab && selectedClassId) {
    setShowClassSettings(true);
  }
}, [searchParams, selectedClassId]);
```

그리고 `<ClassSettingsModal ... initialTab={(searchParams?.get('settings') ?? undefined) as TabId | undefined} />` 식으로 전달.

- [ ] **Step 3: 수동 확인**

`pnpm dev` 후 직접 `/classes/<id>/groups` 접속 → `/classes/<id>?settings=groups`로 redirect → 모달이 그룹 탭으로 열린 채 표시.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/app/classes/\[classId\]/groups/page.tsx \
  apps/web/src/components/layout/Sidebar.tsx \
  apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(groups): redirect /classes/[id]/groups → settings modal"
```

---

## Task 14: Socket emit 통합 (실시간 갱신)

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/settings/route.ts` (emit `class:settingsUpdated`)
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/type/route.ts` (emit `channel:typeChanged`)
- Modify: `apps/web/src/components/layout/AppShell.tsx` 또는 socket subscriber 위치

- [ ] **Step 1: Socket 인프라 확인**

기존 socket emit 패턴 확인:
```bash
grep -rn "socketServer\|emit.*class\|emit.*channel" apps/web/src/app/api 2>/dev/null | head -10
```

기존 emit 함수 이름·import 경로를 위 검색으로 확인 후, 동일 패턴 사용.

- [ ] **Step 2: settings PATCH에 emit 추가**

`apps/web/src/app/api/v1/classes/[classId]/settings/route.ts`의 success response 직전에:

```typescript
import { getSocketServer } from '@/lib/socket-server'; // 기존 경로에 맞춰 조정

// ... update 후
const io = getSocketServer();
if (io) {
  io.to(`class:${classId}`).emit('class:settingsUpdated', {
    classId,
    name: updated.name,
    description: updated.description,
    brandingMode: updated.brandingMode,
    brandingText: updated.brandingText,
    brandingImage: updated.brandingImage,
    colorPreset: updated.colorPreset,
  });
}
```

(socket-server 모듈 경로는 기존 코드 확인 후 적용.)

- [ ] **Step 3: channel type PATCH에 emit 추가**

`apps/web/src/app/api/v1/channels/[channelId]/type/route.ts`의 success response 직전에:

```typescript
const io = getSocketServer();
if (io) {
  io.to(`class:${channel.classId}`).emit('channel:typeChanged', {
    channelId, classId: channel.classId, type: newType,
  });
}
```

- [ ] **Step 4: 클라이언트 subscriber 추가**

`apps/web/src/components/layout/AppShell.tsx`의 socket listener 등록 부분 (기존 패턴 따라):

```typescript
useEffect(() => {
  const socket = getSocket(); // 기존 helper
  if (!socket) return;
  const onSettingsUpdated = () => {
    dispatchClassBrandingRefresh();
    // 채널 목록도 새로고침
    window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
  };
  const onChannelTypeChanged = () => {
    window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
  };
  socket.on('class:settingsUpdated', onSettingsUpdated);
  socket.on('channel:typeChanged', onChannelTypeChanged);
  return () => {
    socket.off('class:settingsUpdated', onSettingsUpdated);
    socket.off('channel:typeChanged', onChannelTypeChanged);
  };
}, []);
```

- [ ] **Step 5: 수동 확인 (브라우저 2개)**

- 매니저(A 탭) + 학생(B 탭) 동시 로그인 (같은 클래스).
- A에서 클래스 이름 변경 → 저장 → B에서 사이드바 즉시 갱신 확인.
- A에서 채널 type 토글 → B에서 사이드바 아이콘 즉시 갱신 확인.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/api/v1/classes/\[classId\]/settings/route.ts \
  apps/web/src/app/api/v1/channels/\[channelId\]/type/route.ts \
  apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(settings): socket emit for class:settingsUpdated + channel:typeChanged"
```

---

## Task 15: Playwright E2E

**Files:**
- Create: `apps/web/tests/e2e/class-settings-hub.spec.ts`

- [ ] **Step 1: E2E 시나리오 작성**

기존 Playwright 패턴 확인:
```bash
ls apps/web/tests/e2e 2>/dev/null | head -10
```

기존 패턴에 맞춰 setup·login helper 재사용. 시나리오 5개:

```typescript
import { test, expect } from '@playwright/test';
import { loginAs, gotoClass } from './_helpers'; // 기존 helper 위치 확인 후 조정

test.describe('Class Settings Hub', () => {
  test('매니저가 로고 이미지 변경 → 사이드바 즉시 반영', async ({ page }) => {
    await loginAs(page, 'manager@example.com');
    await gotoClass(page, 'class-a');
    await page.getByRole('button', { name: '클래스 설정 열기' }).click();
    await page.getByRole('button', { name: '일반' }).click();
    await page.getByRole('radio', { name: '이미지' }).check();
    await page.setInputFiles('input[type=file]', 'apps/web/tests/fixtures/logo.png');
    await page.getByRole('button', { name: '저장' }).click();
    await expect(page.getByRole('img', { name: /alt/i })).toBeVisible();
  });

  test('학생이 데일리 팝업 노출 → 확인 → 같은 날 재진입 시 미노출', async ({ page, context }) => {
    // 매니저로 작성
    await loginAs(page, 'manager@example.com');
    await gotoClass(page, 'class-a');
    await page.getByRole('button', { name: '클래스 설정 열기' }).click();
    await page.getByRole('button', { name: '데일리 팝업' }).click();
    await page.locator('.ProseMirror').click();
    await page.keyboard.type('오늘의 공지: 과제 제출 마감 21시');
    await page.getByRole('button', { name: /^저장/ }).click();
    await context.clearCookies();
    // 학생으로 진입
    await loginAs(page, 'student@example.com');
    await gotoClass(page, 'class-a');
    await expect(page.getByText('오늘의 공지: 과제 제출 마감 21시')).toBeVisible();
    await page.getByRole('button', { name: '확인' }).click();
    await page.reload();
    await expect(page.getByText('오늘의 공지: 과제 제출 마감 21시')).not.toBeVisible();
  });

  test('TEXT → ANNOUNCEMENT 전환 → 학생 작성 거부', async ({ page, context }) => {
    await loginAs(page, 'manager@example.com');
    await gotoClass(page, 'class-a');
    await page.getByRole('button', { name: '클래스 설정 열기' }).click();
    await page.getByRole('button', { name: '공지 채널' }).click();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: '공지로' }).first().click();
    // 학생으로 전환
    await context.clearCookies();
    await loginAs(page, 'student@example.com');
    await gotoClass(page, 'class-a');
    // 해당 채널 진입 → 입력창 disabled 또는 권한 거부 toast 확인
    await expect(page.getByText(/메시지를 작성할 권한이 없습니다|읽기 전용/)).toBeVisible();
  });

  test('STUDENT → MENTOR 역할 변경', async ({ page }) => {
    await loginAs(page, 'manager@example.com');
    await gotoClass(page, 'class-a');
    await page.getByRole('button', { name: '클래스 설정 열기' }).click();
    await page.getByRole('button', { name: '멤버' }).click();
    await page.getByRole('button', { name: '→ 멘토' }).first().click();
    await expect(page.getByText('멘토')).toBeVisible();
  });

  test('매니저가 다른 매니저 강퇴 시도 → 차단', async ({ page }) => {
    await loginAs(page, 'manager@example.com');
    await gotoClass(page, 'class-a');
    await page.getByRole('button', { name: '클래스 설정 열기' }).click();
    await page.getByRole('button', { name: '멤버' }).click();
    // 다른 매니저 row에는 "어드민 페이지에서 관리" 메시지 보임
    await expect(page.getByText('어드민 페이지에서 관리')).toBeVisible();
  });
});
```

- [ ] **Step 2: 테스트 실행**

```bash
pnpm --filter @campfire/web exec playwright test class-settings-hub.spec.ts
```

Expected: 5 tests pass.

- [ ] **Step 3: 전체 검증**

```bash
pnpm verify
```

Expected: lint + typecheck + test 모두 exit 0.

- [ ] **Step 4: Commit + push + PR**

```bash
git add apps/web/tests/e2e/class-settings-hub.spec.ts
git commit -m "test(e2e): class settings hub — logo/popup/announcement/role/kick scenarios"
```

```bash
git push -u origin feature/class-settings-hub
gh pr create --title "feat: class settings hub — UserPanel gear + 6 tabs" --body "$(cat <<'EOF'
## Summary
- ClassSettingsModal 신규 — 일반/멤버/그룹/공지/데일리/색상 6탭
- 클래스 브랜딩 (로고 image/text exclusive + per-class override)
- 데일리 팝업 (TipTap + image, KST 매일 reset)
- TEXT↔ANNOUNCEMENT 토글, 멤버 role/kick, 그룹 페이지 흡수, 색상 8 preset

## Spec & Plan
- Spec: `docs/superpowers/specs/2026-05-11-class-settings-hub-design.md`
- Plan: `docs/superpowers/plans/2026-05-11-class-settings-hub.md`

## Test plan
- [ ] 매니저 로그인 → 기어 버튼 → 일반 탭 → 로고 이미지 업로드 → 사이드바 반영
- [ ] 매니저 → 데일리 팝업 작성 (TipTap + 이미지) → 학생 입장 시 노출 → 확인 → 미노출
- [ ] 매니저 → TEXT → ANNOUNCEMENT 전환 → 학생 작성 거부
- [ ] 매니저 → 학생 → 멘토 역할 변경
- [ ] 매니저가 다른 매니저 강퇴 시도 → 차단 + 안내
- [ ] 색상 선택 → 사이드바 dot 즉시 표시
- [ ] 그룹 탭에서 그룹 CRUD
- [ ] `/classes/[id]/groups` URL → 모달 자동 오픈

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

---

## Self-Review

이 plan을 spec 대비 검토 후 발견·수정한 사항:

**Spec coverage 점검:**
- 섹션 2 결정 사항 10개 → Task 1~14가 모두 커버.
- 섹션 4 데이터 모델 → Task 1.
- 섹션 5 API 11개 → Task 1, 3, 4, 6, 8, 9, 11, 12.
- 섹션 6 컴포넌트 구조 → Task 4, 5, 6, 7, 8, 9, 10, 11, 12.
- 섹션 7 error handling → Task 6, 8, 9, 11 (validation·확인 dialog 포함).
- 섹션 8 testing → Task 2 (unit), 6/8/9/11/12 (API tests in each commit), Task 15 (E2E).
- 섹션 11 Future work는 backlog로 적재 (spec 11절에 기록 완료).

**놓친 spec 요구사항 보완:**
- E2E의 `loginAs`·`gotoClass` helper 경로는 기존 코드 확인 후 조정 필요 (Step 1에 명시).
- `apps/web/src/app/api/v1/classes/route.ts`의 colorPreset select 추가 step (Task 7 step 4)는 grep으로 정확한 위치 확정 후 적용.

**Placeholder scan:**
- "TBD"·"appropriate handling" 등 일반 placeholder 없음.
- 단 Task 13 step 2에서 "Sidebar 컴포넌트에 prop drilling 하거나 ... 후자 선택" — 의도 명확하지만 모호한 표현. 모든 step 코드 자체는 구체적.
- Task 10 step 1에서 "기존 page.tsx 콘텐츠 분석" — 이건 분석 step이라 의도된 reading task.

**Type consistency:**
- `BrandingResolution`, `PlatformBranding`, `BrandingInput`, `ColorPreset`, `ClassDto`, `DailyPopupDto`, `TabId` 등 모든 type이 정의된 위치와 사용된 위치 일관.
- `dispatchClassBrandingRefresh()` Task 4에서 정의, Task 6에서 import. 일치.
- `canEditClassSettings`, `canManageMember` Task 5에서 정의, Task 5 UI + Task 8 UI에서 사용. 일치.

검토 통과.

---

**Plan complete and saved to** `docs/superpowers/plans/2026-05-11-class-settings-hub.md`.
