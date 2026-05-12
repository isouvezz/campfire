# Auto Messages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 클래스 설정 모달에 자동 메시지 탭 추가 — 클래스마다 봇 user 1개 lazy 생성 + 반복 스케줄(매일/주간 preset) + TipTap 메시지 + node-cron 스케줄러.

**Architecture:** 신규 `ClassBot`/`AutoMessage` 모델 + apps/api 컨테이너 내 node-cron 인-프로세스 스케줄러. 봇 메시지 발송은 기존 chat 메시지 흐름 (DB insert + socket emit) 그대로 활용.

**Tech Stack:** Next.js 15 App Router, Prisma 6, TypeScript strict, node-cron, cron-parser, TipTap v3 (starter-kit only), vitest, Tailwind, lucide-react.

**Spec reference:** `docs/superpowers/specs/2026-05-12-auto-messages-design.md`

---

## File Structure

### 신규 파일

```
prisma/migrations/<timestamp>_add_class_bots_and_auto_messages/migration.sql

apps/web/src/lib/
├─ tiptap-to-markdown.ts                                   # TipTap JSON → markdown 변환
└─ tiptap-to-markdown.test.ts

apps/web/src/components/ui/ClassSettingsModal/
├─ tabs/AutoMessagesTab.tsx                                # 메인 탭 컨테이너
├─ tabs/AutoMessagesTab/
│  ├─ BotProfileCard.tsx                                   # 봇 프로필 (이름/아바타)
│  ├─ AutoMessageList.tsx                                  # 메시지 목록 + 추가 버튼
│  ├─ AutoMessageEditor.tsx                                # 추가/편집 sub-modal
│  ├─ ScheduleInput.tsx                                    # 매일/주간 + 시간 picker
│  ├─ _lib.ts                                              # preset ↔ cron 변환·요일 헬퍼
│  └─ _lib.test.ts

apps/web/src/hooks/
└─ useAutoMessages.ts                                      # fetch + mutate

apps/web/src/app/api/v1/classes/[classId]/
├─ bot/route.ts                                            # GET + PUT
└─ auto-messages/
   ├─ route.ts                                             # GET + POST
   └─ [id]/route.ts                                        # PATCH + DELETE

apps/api/src/scheduler/
├─ auto-messages.ts                                        # cron 등록/해제/실행
└─ auto-messages.test.ts                                   # in-process cron 검증
```

### 수정 파일

```
prisma/schema.prisma                                       # ClassBot + AutoMessage + 3 reverse relations
apps/api/package.json                                      # node-cron, cron-parser, @types/node-cron 추가
apps/api/src/server.ts                                     # initAutoMessageScheduler() 호출
apps/web/src/components/ui/ClassSettingsModal.tsx          # 'auto-messages' 탭 렌더
apps/web/src/components/ui/ClassSettingsModal/_lib.ts      # TAB_IDS + TAB_LABELS 확장
packages/shared/src/contracts/index.ts                     # AutoMessageDto + ClassBotDto 추가
```

---

## Task 순서

| # | Task | 의존성 |
|---|---|---|
| 1 | Prisma schema + migration | — |
| 2 | Shared contracts (AutoMessageDto, ClassBotDto) | 1 |
| 3 | tiptap-to-markdown 헬퍼 + 테스트 | 2 |
| 4 | ScheduleInput preset ↔ cron 헬퍼 + 테스트 | 2 |
| 5 | apps/api scheduler 모듈 + 부팅 시 init | 1 |
| 6 | /api/v1/classes/[id]/bot endpoint | 1 |
| 7 | /api/v1/classes/[id]/auto-messages GET + POST | 1, 4, 5, 6 |
| 8 | /api/v1/classes/[id]/auto-messages/[id] PATCH + DELETE | 7 |
| 9 | useAutoMessages 훅 | 7, 8 |
| 10 | BotProfileCard 컴포넌트 | 6 |
| 11 | ScheduleInput 컴포넌트 | 4 |
| 12 | AutoMessageEditor sub-modal | 3, 9, 11 |
| 13 | AutoMessageList + AutoMessagesTab | 10, 12 |
| 14 | ClassSettingsModal 탭 통합 | 13 |
| 15 | 수동 검증 + PR 생성 | 1~14 |

---

## Task 1: Prisma schema + migration

**Files:**
- Modify: `prisma/schema.prisma` (User + Class + Channel reverse relations 추가, ClassBot + AutoMessage 모델 신규)
- Create: `prisma/migrations/<timestamp>_add_class_bots_and_auto_messages/migration.sql`

- [ ] **Step 1: User 모델에 reverse relations 추가**

`prisma/schema.prisma`의 User 모델에서 마지막 relation 라인 다음에 추가:

```prisma
  classBot            ClassBot?
  createdAutoMessages AutoMessage[] @relation("CreatedAutoMessages")
```

- [ ] **Step 2: Class 모델에 reverse relations 추가**

Class 모델 마지막 relation 라인 다음에:

```prisma
  bot          ClassBot?
  autoMessages AutoMessage[]
```

- [ ] **Step 3: Channel 모델에 reverse relation 추가**

Channel 모델 마지막 relation 라인 다음에:

```prisma
  autoMessages AutoMessage[]
```

- [ ] **Step 4: ClassBot + AutoMessage 모델 추가**

schema.prisma 파일 끝부분 (다른 모델 정의 블록 사이) 적당한 위치에 추가:

```prisma
model ClassBot {
  id        String   @id @default(uuid())
  classId   String   @unique @map("class_id")
  userId    String   @unique @map("user_id")
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt       @map("updated_at")

  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("class_bots")
}

model AutoMessage {
  id        String   @id @default(uuid())
  classId   String   @map("class_id")
  channelId String   @map("channel_id")
  cron      String   @db.VarChar(64)
  content   String   @db.Text
  enabled   Boolean  @default(true)
  nextRunAt DateTime? @map("next_run_at")
  lastRunAt DateTime? @map("last_run_at")
  createdBy String   @map("created_by")
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt       @map("updated_at")

  class   Class   @relation(fields: [classId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)
  user    User    @relation("CreatedAutoMessages", fields: [createdBy], references: [id])

  @@index([classId, enabled])
  @@index([nextRunAt])
  @@map("auto_messages")
}
```

- [ ] **Step 5: Migration 생성**

Run:
```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm prisma migrate dev --name add_class_bots_and_auto_messages --create-only
```

Expected: `prisma/migrations/<timestamp>_add_class_bots_and_auto_messages/migration.sql` 생성.

만약 기존 `group_members` FK drift 때문에 막힌다면 `prisma migrate diff` + `prisma migrate deploy` workaround 사용:
```bash
pnpm prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "postgresql://..." \
  > /tmp/diff.sql
# diff.sql 검토 후 신규 migration 폴더 만들고 SQL 복사
```

- [ ] **Step 6: Migration 적용**

```bash
pnpm prisma migrate dev
# 또는 drift 회피 시: pnpm prisma migrate deploy
```

Expected: `Database in sync with schema` + Prisma Client 재생성.

- [ ] **Step 7: 검증**

```bash
pnpm prisma generate
pnpm --filter @campfire/web typecheck
PGPASSWORD=campfire psql -h localhost -U campfire -d campfire -c "\d class_bots"
PGPASSWORD=campfire psql -h localhost -U campfire -d campfire -c "\d auto_messages"
```

Expected: 두 테이블 모두 존재. typecheck exit 0.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/
git commit -m "feat(db): class bots + auto messages schema"
```

---

## Task 2: Shared contracts

**Files:**
- Modify: `packages/shared/src/contracts/index.ts`

- [ ] **Step 1: AutoMessageDto + ClassBotDto + freq 타입 추가**

`packages/shared/src/contracts/index.ts`의 마지막 export 다음에:

```typescript
export interface ClassBotDto {
  userId: string;
  name: string;
  avatarUrl: string | null;
}

export interface AutoMessageDto {
  id: string;
  classId: string;
  channelId: string;
  channelName: string;
  cron: string;
  content: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdAt: string;
}

export const AUTO_MESSAGE_MAX_PER_CLASS = 10;
export const AUTO_MESSAGE_MAX_CONTENT_LENGTH = 2000;
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/shared typecheck
```

Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/contracts/index.ts
git commit -m "feat(shared): auto-message + class-bot dtos"
```

---

## Task 3: tiptap-to-markdown 헬퍼 + 테스트

**Files:**
- Create: `apps/web/src/lib/tiptap-to-markdown.ts`
- Create: `apps/web/src/lib/tiptap-to-markdown.test.ts`

- [ ] **Step 1: 테스트 작성 (실패 확인)**

Create `apps/web/src/lib/tiptap-to-markdown.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { tiptapToMarkdown } from './tiptap-to-markdown';

describe('tiptapToMarkdown', () => {
  it('빈 doc → 빈 문자열', () => {
    expect(tiptapToMarkdown({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe('');
  });
  it('plain text', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '안녕' }] }] };
    expect(tiptapToMarkdown(doc)).toBe('안녕');
  });
  it('bold', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '굵게', marks: [{ type: 'bold' }] }] }] };
    expect(tiptapToMarkdown(doc)).toBe('**굵게**');
  });
  it('italic', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'i', marks: [{ type: 'italic' }] }] }] };
    expect(tiptapToMarkdown(doc)).toBe('*i*');
  });
  it('heading level 2', () => {
    const doc = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'H2' }] }] };
    expect(tiptapToMarkdown(doc)).toBe('## H2');
  });
  it('bullet list', () => {
    const doc = {
      type: 'doc',
      content: [{
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] },
        ],
      }],
    };
    expect(tiptapToMarkdown(doc)).toBe('- A\n- B');
  });
  it('ordered list', () => {
    const doc = {
      type: 'doc',
      content: [{
        type: 'orderedList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'X' }] }] },
        ],
      }],
    };
    expect(tiptapToMarkdown(doc)).toBe('1. X');
  });
  it('blockquote', () => {
    const doc = { type: 'doc', content: [{ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: '인용' }] }] }] };
    expect(tiptapToMarkdown(doc)).toBe('> 인용');
  });
  it('multiple paragraphs join with \\n\\n', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '첫째' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '둘째' }] },
      ],
    };
    expect(tiptapToMarkdown(doc)).toBe('첫째\n\n둘째');
  });
});
```

Run: `pnpm --filter @campfire/web test src/lib/tiptap-to-markdown.test.ts`
Expected: FAIL "Cannot find module './tiptap-to-markdown'".

- [ ] **Step 2: 구현**

Create `apps/web/src/lib/tiptap-to-markdown.ts`:

```typescript
type Mark = { type?: string };
type Node = {
  type?: string;
  attrs?: { level?: number };
  content?: Node[];
  text?: string;
  marks?: Mark[];
};

export function tiptapToMarkdown(doc: unknown): string {
  if (!isNode(doc) || doc.type !== 'doc' || !Array.isArray(doc.content)) return '';
  return doc.content.map(renderBlock).filter(Boolean).join('\n\n');
}

function isNode(x: unknown): x is Node {
  return x !== null && typeof x === 'object';
}

function renderBlock(node: Node): string {
  switch (node.type) {
    case 'paragraph':
      return renderInline(node.content ?? []);
    case 'heading': {
      const lv = Math.min(Math.max(node.attrs?.level ?? 1, 1), 3);
      return '#'.repeat(lv) + ' ' + renderInline(node.content ?? []);
    }
    case 'bulletList':
      return (node.content ?? []).map((li) => '- ' + renderInline(itemContent(li))).join('\n');
    case 'orderedList':
      return (node.content ?? []).map((li, i) => `${i + 1}. ` + renderInline(itemContent(li))).join('\n');
    case 'blockquote':
      return '> ' + (node.content ?? []).map(renderBlock).join('\n> ');
    case 'codeBlock':
      return '```\n' + renderInline(node.content ?? []) + '\n```';
    default:
      return '';
  }
}

function itemContent(li: Node): Node[] {
  // listItem > paragraph > text 패턴 가정. paragraph만 추출
  const first = li.content?.[0];
  if (first?.type === 'paragraph') return first.content ?? [];
  return [];
}

function renderInline(nodes: Node[]): string {
  return nodes.map((n) => {
    if (n.type === 'text' && n.text) {
      let s = n.text;
      if (n.marks?.some((m) => m.type === 'bold')) s = `**${s}**`;
      if (n.marks?.some((m) => m.type === 'italic')) s = `*${s}*`;
      if (n.marks?.some((m) => m.type === 'strike')) s = `~~${s}~~`;
      if (n.marks?.some((m) => m.type === 'code')) s = `\`${s}\``;
      return s;
    }
    if (n.type === 'hardBreak') return '\n';
    return '';
  }).join('');
}
```

- [ ] **Step 3: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test src/lib/tiptap-to-markdown.test.ts`
Expected: 9 tests pass.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/lib/tiptap-to-markdown.ts apps/web/src/lib/tiptap-to-markdown.test.ts
git commit -m "feat(lib): tiptap json → markdown converter"
```

---

## Task 4: ScheduleInput preset ↔ cron 헬퍼 + 테스트

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/_lib.ts`
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/_lib.test.ts`

- [ ] **Step 1: 테스트 작성**

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/_lib.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { toCron, fromCron, formatSchedule } from './_lib';

describe('toCron', () => {
  it('매일 09:00', () => {
    expect(toCron({ freq: 'daily', days: [], hour: 9, minute: 0 })).toBe('0 9 * * *');
  });
  it('평일 09:00', () => {
    expect(toCron({ freq: 'weekly', days: [1, 2, 3, 4, 5], hour: 9, minute: 0 })).toBe('0 9 * * 1,2,3,4,5');
  });
  it('주말 10:30', () => {
    expect(toCron({ freq: 'weekly', days: [0, 6], hour: 10, minute: 30 })).toBe('30 10 * * 0,6');
  });
  it('월수금 14:00 (sort 보장)', () => {
    expect(toCron({ freq: 'weekly', days: [5, 1, 3], hour: 14, minute: 0 })).toBe('0 14 * * 1,3,5');
  });
});

describe('fromCron', () => {
  it('매일', () => {
    expect(fromCron('0 9 * * *')).toEqual({ freq: 'daily', days: [], hour: 9, minute: 0 });
  });
  it('평일', () => {
    expect(fromCron('0 9 * * 1,2,3,4,5')).toEqual({ freq: 'weekly', days: [1, 2, 3, 4, 5], hour: 9, minute: 0 });
  });
  it('주말', () => {
    expect(fromCron('30 10 * * 0,6')).toEqual({ freq: 'weekly', days: [0, 6], hour: 10, minute: 30 });
  });
  it('범위 표기 1-5 도 평일로 파싱', () => {
    expect(fromCron('0 9 * * 1-5')).toEqual({ freq: 'weekly', days: [1, 2, 3, 4, 5], hour: 9, minute: 0 });
  });
  it('preset 아닌 cron은 null', () => {
    expect(fromCron('*/5 * * * *')).toBeNull();
    expect(fromCron('0 9 1 * *')).toBeNull();
    expect(fromCron('invalid')).toBeNull();
  });
});

describe('formatSchedule', () => {
  it('매일 09:00 → 매일 09:00', () => {
    expect(formatSchedule({ freq: 'daily', days: [], hour: 9, minute: 0 })).toBe('매일 09:00');
  });
  it('평일 09:00', () => {
    expect(formatSchedule({ freq: 'weekly', days: [1, 2, 3, 4, 5], hour: 9, minute: 0 })).toBe('평일 09:00');
  });
  it('주말 10:30', () => {
    expect(formatSchedule({ freq: 'weekly', days: [0, 6], hour: 10, minute: 30 })).toBe('주말 10:30');
  });
  it('월·수·금 14:00', () => {
    expect(formatSchedule({ freq: 'weekly', days: [1, 3, 5], hour: 14, minute: 0 })).toBe('월·수·금 14:00');
  });
  it('일 22:00 (단일 요일)', () => {
    expect(formatSchedule({ freq: 'weekly', days: [0], hour: 22, minute: 0 })).toBe('매주 일 22:00');
  });
});
```

Run: `pnpm --filter @campfire/web test src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/_lib.test.ts`
Expected: FAIL "Cannot find module './_lib'".

- [ ] **Step 2: 구현**

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/_lib.ts`:

```typescript
export interface ScheduleValue {
  freq: 'daily' | 'weekly';
  days: number[]; // weekly 시 [0(일)~6(토)]
  hour: number;   // 0~23
  minute: number; // 0~59
}

const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

export function toCron(v: ScheduleValue): string {
  const m = v.minute;
  const h = v.hour;
  if (v.freq === 'daily') return `${m} ${h} * * *`;
  const days = [...v.days].sort((a, b) => a - b).join(',');
  return `${m} ${h} * * ${days}`;
}

const WEEKDAYS_SET = '1,2,3,4,5';
const WEEKEND_SET = '0,6';

export function fromCron(cron: string): ScheduleValue | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const [mStr, hStr, dom, mon, dow] = parts;
  if (dom !== '*' || mon !== '*') return null;
  const minute = Number(mStr);
  const hour = Number(hStr);
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;

  if (dow === '*') return { freq: 'daily', days: [], hour, minute };

  // dow 파싱: '1,2,3,4,5' or '1-5' 등
  const expanded = expandDow(dow);
  if (!expanded) return null;
  return { freq: 'weekly', days: expanded, hour, minute };
}

function expandDow(dow: string): number[] | null {
  if (/^\d(-\d)?(,\d(-\d)?)*$/.test(dow) === false) return null;
  const set = new Set<number>();
  for (const part of dow.split(',')) {
    if (part.includes('-')) {
      const [a, b] = part.split('-').map(Number);
      if (a < 0 || a > 6 || b < 0 || b > 6 || a > b) return null;
      for (let i = a; i <= b; i++) set.add(i);
    } else {
      const n = Number(part);
      if (n < 0 || n > 6) return null;
      set.add(n);
    }
  }
  return [...set].sort((a, b) => a - b);
}

export function formatSchedule(v: ScheduleValue): string {
  const hh = String(v.hour).padStart(2, '0');
  const mm = String(v.minute).padStart(2, '0');
  const time = `${hh}:${mm}`;
  if (v.freq === 'daily') return `매일 ${time}`;
  const sorted = [...v.days].sort((a, b) => a - b);
  const key = sorted.join(',');
  if (key === WEEKDAYS_SET) return `평일 ${time}`;
  if (key === WEEKEND_SET) return `주말 ${time}`;
  if (sorted.length === 1) return `매주 ${DAY_KO[sorted[0]!]} ${time}`;
  return `${sorted.map((d) => DAY_KO[d]).join('·')} ${time}`;
}
```

- [ ] **Step 3: 테스트 통과**

Run: `pnpm --filter @campfire/web test src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/_lib.test.ts`
Expected: 14 tests pass.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/_lib.ts \
  apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/_lib.test.ts
git commit -m "feat(lib): preset schedule ↔ cron helpers"
```

---

## Task 5: apps/api scheduler 모듈 + 부팅 시 init

**Files:**
- Modify: `apps/api/package.json` (deps)
- Create: `apps/api/src/scheduler/auto-messages.ts`
- Modify: `apps/api/src/server.ts`

- [ ] **Step 1: 의존성 설치**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm --filter @campfire/api add node-cron@^3.0.3 cron-parser@^4.9.0
pnpm --filter @campfire/api add -D @types/node-cron@^3.0.11
```

Expected: package.json에 3개 deps 추가.

- [ ] **Step 2: scheduler 모듈 작성**

Create `apps/api/src/scheduler/auto-messages.ts`:

```typescript
import cron, { type ScheduledTask } from 'node-cron';
import { parseExpression } from 'cron-parser';
import type { Server } from 'socket.io';
import { prisma } from '../lib/prisma.js';

const jobs = new Map<string, ScheduledTask>();

export async function initAutoMessageScheduler(io: Server): Promise<void> {
  const all = await prisma.autoMessage.findMany({ where: { enabled: true } });
  for (const msg of all) registerJob(msg.id, msg.cron, io);
  console.log(`[scheduler] registered ${all.length} auto-messages`);
}

export function registerJob(autoMessageId: string, cronExpr: string, io: Server): void {
  // 기존 등록 해제
  unregisterJob(autoMessageId);
  const task = cron.schedule(cronExpr, () => { void execute(autoMessageId, io); }, {
    timezone: 'Asia/Seoul',
  });
  jobs.set(autoMessageId, task);
}

export function unregisterJob(autoMessageId: string): void {
  const task = jobs.get(autoMessageId);
  if (task) {
    task.stop();
    jobs.delete(autoMessageId);
  }
}

export function isRegistered(autoMessageId: string): boolean {
  return jobs.has(autoMessageId);
}

async function execute(autoMessageId: string, io: Server): Promise<void> {
  const msg = await prisma.autoMessage.findUnique({
    where: { id: autoMessageId },
    include: { class: { include: { bot: { include: { user: true } } } } },
  });
  if (!msg || !msg.enabled || !msg.class.bot) {
    unregisterJob(autoMessageId);
    return;
  }

  const channel = await prisma.channel.findUnique({ where: { id: msg.channelId } });
  if (!channel) {
    unregisterJob(autoMessageId);
    return;
  }

  const bot = msg.class.bot.user;

  const message = await prisma.message.create({
    data: { channelId: msg.channelId, userId: bot.id, content: msg.content },
    include: { user: { select: { id: true, name: true, globalRole: true, avatarUrl: true } } },
  });

  io.to(`channel:${msg.channelId}`).emit('chat:message:received', {
    id: message.id,
    channelId: message.channelId,
    userId: message.user.id,
    userName: message.user.name,
    userAvatarUrl: message.user.avatarUrl,
    isBot: true,
    content: message.content,
    createdAt: message.createdAt.toISOString(),
  });

  const next = parseExpression(msg.cron, { tz: 'Asia/Seoul' }).next().toDate();
  await prisma.autoMessage.update({
    where: { id: autoMessageId },
    data: { lastRunAt: new Date(), nextRunAt: next },
  });
}

export function calculateNextRunAt(cronExpr: string): Date {
  return parseExpression(cronExpr, { tz: 'Asia/Seoul' }).next().toDate();
}
```

- [ ] **Step 3: server.ts에 init 호출 추가**

`apps/api/src/server.ts`의 socket setup 이후 (httpServer.listen 호출 직전 부근)에 추가:

```typescript
import { initAutoMessageScheduler } from './scheduler/auto-messages.js';

// ... 기존 socket setup 이후
await initAutoMessageScheduler(io);
```

정확한 삽입 위치는 `io = new Server(...)` 와 `httpServer.listen(...)` 사이. 다른 register handlers 호출 다음 라인.

- [ ] **Step 4: typecheck + build**

```bash
pnpm --filter @campfire/api typecheck
```

Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/api/package.json apps/api/pnpm-lock.yaml apps/api/src/scheduler/ apps/api/src/server.ts
git commit -m "feat(api): node-cron scheduler for auto messages"
```

---

## Task 6: /api/v1/classes/[id]/bot endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/bot/route.ts`

- [ ] **Step 1: GET + PUT endpoint 작성**

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { hash } from 'bcryptjs';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

export const GET = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment) return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const bot = await prisma.classBot.findUnique({
    where: { classId },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
  });
  if (!bot) return NextResponse.json({ data: { bot: null } });

  return NextResponse.json({
    data: {
      bot: {
        userId: bot.user.id,
        name: bot.user.name,
        avatarUrl: bot.user.avatarUrl,
      },
    },
  });
});

export const PUT = withErrorHandler(async (req: Request, { params }: Ctx) => {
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

  const cls = await prisma.class.findUnique({ where: { id: classId } });
  if (!cls) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Class not found' } }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const name: string | undefined = typeof body.name === 'string' ? body.name.trim() : undefined;
  const avatarUrl: string | null | undefined =
    body.avatarUrl === null ? null : typeof body.avatarUrl === 'string' ? body.avatarUrl : undefined;

  if (name !== undefined && (name.length < 1 || name.length > 40)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '봇 이름은 1-40자' } }, { status: 400 });
  }

  let bot = await prisma.classBot.findUnique({ where: { classId }, include: { user: true } });

  if (!bot) {
    // Lazy create
    const passwordHash = await hash(randomUUID(), 12);
    const user = await prisma.user.create({
      data: {
        email: `class-bot-${classId}@campfire.internal`,
        name: name ?? `${cls.name} 봇`,
        passwordHash,
        globalRole: 'BOT',
        apiKey: randomUUID(),
        avatarUrl: avatarUrl ?? null,
      },
    });
    bot = await prisma.classBot.create({
      data: { classId, userId: user.id },
      include: { user: true },
    });
  } else {
    // Update existing user row
    const update: Record<string, unknown> = {};
    if (name !== undefined) update.name = name;
    if (avatarUrl !== undefined) update.avatarUrl = avatarUrl;
    if (Object.keys(update).length > 0) {
      await prisma.user.update({ where: { id: bot.userId }, data: update });
    }
    bot = await prisma.classBot.findUnique({ where: { classId }, include: { user: true } });
  }

  return NextResponse.json({
    data: {
      bot: {
        userId: bot!.user.id,
        name: bot!.user.name,
        avatarUrl: bot!.user.avatarUrl,
      },
    },
  });
});
```

- [ ] **Step 2: typecheck + lint**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```

Expected: 0 errors.

- [ ] **Step 3: 수동 검증 (Optional)**

dev server 띄우고:
```bash
# GET (미인증)
curl -i http://localhost:3000/api/v1/classes/cls-frontend-7/bot
# 401 expected
```

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/app/api/v1/classes/\[classId\]/bot/
git commit -m "feat(api): class bot endpoint — get + put with lazy create"
```

---

## Task 7: /auto-messages GET + POST endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/auto-messages/route.ts`

- [ ] **Step 1: Endpoint 작성**

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { hash } from 'bcryptjs';
import { parseExpression } from 'cron-parser';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole, AUTO_MESSAGE_MAX_PER_CLASS, AUTO_MESSAGE_MAX_CONTENT_LENGTH } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

export const GET = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment) return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const rows = await prisma.autoMessage.findMany({
    where: { classId },
    include: { channel: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  });

  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      classId: r.classId,
      channelId: r.channelId,
      channelName: r.channel.name,
      cron: r.cron,
      content: r.content,
      enabled: r.enabled,
      nextRunAt: r.nextRunAt?.toISOString() ?? null,
      lastRunAt: r.lastRunAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

export const POST = withErrorHandler(async (req: Request, { params }: Ctx) => {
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

  const cls = await prisma.class.findUnique({ where: { id: classId } });
  if (!cls) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Class not found' } }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const channelId = typeof body.channelId === 'string' ? body.channelId : '';
  const cron = typeof body.cron === 'string' ? body.cron : '';
  const content = typeof body.content === 'string' ? body.content : '';
  const enabled = typeof body.enabled === 'boolean' ? body.enabled : true;

  if (!channelId || !cron || !content) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'channelId, cron, content required' } }, { status: 400 });
  }

  if (content.length < 1 || content.length > AUTO_MESSAGE_MAX_CONTENT_LENGTH) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `content는 1-${AUTO_MESSAGE_MAX_CONTENT_LENGTH}자` } }, { status: 400 });
  }

  // cron 검증
  let nextRunAt: Date;
  try {
    nextRunAt = parseExpression(cron, { tz: 'Asia/Seoul' }).next().toDate();
  } catch {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '잘못된 cron 식' } }, { status: 400 });
  }

  // 채널 검증
  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel || channel.classId !== classId) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '같은 클래스의 채널만 가능' } }, { status: 400 });
  }
  if (channel.type !== 'TEXT' && channel.type !== 'ANNOUNCEMENT') {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'TEXT/ANNOUNCEMENT 채널만 가능' } }, { status: 400 });
  }
  if (channel.isPrivate) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '비공개 채널은 지원하지 않습니다' } }, { status: 400 });
  }

  // 10개 cap
  const count = await prisma.autoMessage.count({ where: { classId } });
  if (count >= AUTO_MESSAGE_MAX_PER_CLASS) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `자동 메시지는 최대 ${AUTO_MESSAGE_MAX_PER_CLASS}개` } }, { status: 400 });
  }

  // 봇 lazy 생성
  let bot = await prisma.classBot.findUnique({ where: { classId } });
  if (!bot) {
    const passwordHash = await hash(randomUUID(), 12);
    const botUser = await prisma.user.create({
      data: {
        email: `class-bot-${classId}@campfire.internal`,
        name: `${cls.name} 봇`,
        passwordHash,
        globalRole: 'BOT',
        apiKey: randomUUID(),
      },
    });
    bot = await prisma.classBot.create({ data: { classId, userId: botUser.id } });
  }

  const created = await prisma.autoMessage.create({
    data: {
      classId,
      channelId,
      cron,
      content,
      enabled,
      nextRunAt,
      createdBy: session.user.id,
    },
    include: { channel: { select: { name: true } } },
  });

  // Scheduler register via socket emit to api (web cannot directly import api module)
  // → Phase 1 단순화: web 컨테이너에서 직접 socket emit 으로 scheduler에 신호
  //   대신 다음 dev/restart 시 부팅 init이 다시 등록. 즉시 효과 필요하면 API endpoint 호출.
  //   여기서는 web → api 알림 endpoint 호출.
  await notifyScheduler('register', created.id, created.cron);

  return NextResponse.json({
    data: {
      autoMessage: {
        id: created.id,
        classId: created.classId,
        channelId: created.channelId,
        channelName: created.channel.name,
        cron: created.cron,
        content: created.content,
        enabled: created.enabled,
        nextRunAt: created.nextRunAt?.toISOString() ?? null,
        lastRunAt: null,
        createdAt: created.createdAt.toISOString(),
      },
    },
  }, { status: 201 });
});

// notifyScheduler — web → api scheduler 통지 (Phase 1 stub)
async function notifyScheduler(action: 'register' | 'update' | 'unregister', autoMessageId: string, cron?: string) {
  // Phase 1: 다음 api 컨테이너 재시작 시 자동 적용. 즉시성 필요하면 추후 api에 internal endpoint 추가.
  // 사용자가 web/api 둘 다 같은 호스트에서 도는 dev에서는 api에 직접 호출하는 것이 가능.
  void action; void autoMessageId; void cron;
}
```

**중요 노트:** web과 api가 별도 컨테이너라 web의 REST endpoint가 api의 scheduler 함수를 직접 호출할 수 없음. Phase 1에서는:
- 새 AutoMessage row가 추가되면 다음 api 컨테이너 재시작 시 부팅 init이 자동 등록 (개발 서버에선 nodemon-like restart 가능)
- 즉시성 필요하면 별도 internal endpoint (`POST /internal/scheduler/register`)를 api에 추가하고 web에서 호출 — Phase 2

대안 (간단): web과 api 모두 같은 prisma DB를 polling — api 스케줄러가 1분마다 DB의 `auto_messages` 변경사항을 sync. 추후 검토.

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/api/v1/classes/\[classId\]/auto-messages/route.ts
git commit -m "feat(api): auto-messages list + create endpoint"
```

---

## Task 8: /auto-messages/[id] PATCH + DELETE endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/auto-messages/[id]/route.ts`

- [ ] **Step 1: Endpoint 작성**

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { parseExpression } from 'cron-parser';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole, AUTO_MESSAGE_MAX_CONTENT_LENGTH } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string; id: string }> };

async function guard(session: Awaited<ReturnType<typeof auth>>, classId: string) {
  if (!session?.user) return { error: 'UNAUTHORIZED' as const };
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment || !isManagementRole(enrollment.role)) return { error: 'FORBIDDEN' as const };
  }
  return { ok: true };
}

export const PATCH = withErrorHandler(async (req: Request, { params }: Ctx) => {
  const session = await auth();
  const { classId, id } = await params;
  const g = await guard(session, classId);
  if (g.error === 'UNAUTHORIZED') return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  if (g.error === 'FORBIDDEN') return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });

  const existing = await prisma.autoMessage.findUnique({ where: { id } });
  if (!existing || existing.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: '대상 없음' } }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const update: Record<string, unknown> = {};

  if (typeof body.enabled === 'boolean') update.enabled = body.enabled;

  if (typeof body.cron === 'string') {
    try {
      const next = parseExpression(body.cron, { tz: 'Asia/Seoul' }).next().toDate();
      update.cron = body.cron;
      update.nextRunAt = next;
    } catch {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '잘못된 cron 식' } }, { status: 400 });
    }
  }

  if (typeof body.content === 'string') {
    if (body.content.length < 1 || body.content.length > AUTO_MESSAGE_MAX_CONTENT_LENGTH) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `content 1-${AUTO_MESSAGE_MAX_CONTENT_LENGTH}자` } }, { status: 400 });
    }
    update.content = body.content;
  }

  if (typeof body.channelId === 'string') {
    const channel = await prisma.channel.findUnique({ where: { id: body.channelId } });
    if (!channel || channel.classId !== classId) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '같은 클래스 채널만' } }, { status: 400 });
    }
    if (channel.type !== 'TEXT' && channel.type !== 'ANNOUNCEMENT') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'TEXT/ANNOUNCEMENT만' } }, { status: 400 });
    }
    if (channel.isPrivate) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '비공개 채널 미지원' } }, { status: 400 });
    }
    update.channelId = body.channelId;
  }

  const updated = await prisma.autoMessage.update({
    where: { id },
    data: update,
    include: { channel: { select: { name: true } } },
  });

  return NextResponse.json({
    data: {
      autoMessage: {
        id: updated.id,
        classId: updated.classId,
        channelId: updated.channelId,
        channelName: updated.channel.name,
        cron: updated.cron,
        content: updated.content,
        enabled: updated.enabled,
        nextRunAt: updated.nextRunAt?.toISOString() ?? null,
        lastRunAt: updated.lastRunAt?.toISOString() ?? null,
        createdAt: updated.createdAt.toISOString(),
      },
    },
  });
});

export const DELETE = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const session = await auth();
  const { classId, id } = await params;
  const g = await guard(session, classId);
  if (g.error === 'UNAUTHORIZED') return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  if (g.error === 'FORBIDDEN') return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });

  const existing = await prisma.autoMessage.findUnique({ where: { id } });
  if (!existing || existing.classId !== classId) {
    return new NextResponse(null, { status: 204 });
  }
  await prisma.autoMessage.delete({ where: { id } });
  return new NextResponse(null, { status: 204 });
});
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/api/v1/classes/\[classId\]/auto-messages/\[id\]/
git commit -m "feat(api): auto-messages patch + delete"
```

---

## Task 9: useAutoMessages 훅

**Files:**
- Create: `apps/web/src/hooks/useAutoMessages.ts`

- [ ] **Step 1: 훅 작성**

```typescript
import { useCallback, useEffect, useState } from 'react';
import type { AutoMessageDto } from '@campfire/shared';

export function useAutoMessages(classId: string) {
  const [data, setData] = useState<AutoMessageDto[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/v1/classes/${classId}/auto-messages`);
    if (res.ok) {
      const json = await res.json();
      setData(json.data ?? []);
    }
    setLoading(false);
  }, [classId]);

  useEffect(() => { void reload(); }, [reload]);

  const create = useCallback(async (body: { channelId: string; cron: string; content: string; enabled?: boolean }) => {
    const res = await fetch(`/api/v1/classes/${classId}/auto-messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? '생성 실패');
    await reload();
    return json.data.autoMessage as AutoMessageDto;
  }, [classId, reload]);

  const update = useCallback(async (id: string, body: Partial<{ channelId: string; cron: string; content: string; enabled: boolean }>) => {
    const res = await fetch(`/api/v1/classes/${classId}/auto-messages/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? '수정 실패');
    await reload();
    return json.data.autoMessage as AutoMessageDto;
  }, [classId, reload]);

  const remove = useCallback(async (id: string) => {
    const res = await fetch(`/api/v1/classes/${classId}/auto-messages/${id}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) {
      const j = await res.json().catch(() => null);
      throw new Error(j?.error?.message ?? '삭제 실패');
    }
    await reload();
  }, [classId, reload]);

  return { data, loading, create, update, remove, reload };
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/hooks/useAutoMessages.ts
git commit -m "feat(hooks): useAutoMessages"
```

---

## Task 10: BotProfileCard 컴포넌트

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/BotProfileCard.tsx`

- [ ] **Step 1: 컴포넌트 작성**

```tsx
'use client';

import { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';

interface Props { classId: string; }

interface BotState { userId: string; name: string; avatarUrl: string | null; }

export function BotProfileCard({ classId }: Props) {
  const { toast } = useToast();
  const [bot, setBot] = useState<BotState | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}/bot`)
      .then((r) => r.ok ? r.json() : null)
      .then((j) => {
        if (cancelled) return;
        if (j?.data?.bot) {
          setBot(j.data.bot);
          setName(j.data.bot.name);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [classId]);

  async function onSave() {
    if (!name.trim()) {
      toast('봇 이름을 입력하세요', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/bot`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? '저장 실패');
      setBot(json.data.bot);
      toast('봇 프로필 저장됨', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center gap-3 rounded-lg bg-[#2c2e35] p-3">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-zinc-300">
        {bot?.avatarUrl
          ? <img src={bot.avatarUrl} alt={bot.name} className="h-full w-full object-cover" />
          : <Bot size={20} />}
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">봇 이름</label>
        <input
          type="text"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="예: 출석봇"
          className="w-full rounded-lg bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
      </div>
      <button
        onClick={onSave}
        disabled={saving || !name.trim()}
        className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50"
      >
        {saving ? '저장 중…' : '저장'}
      </button>
    </div>
  );
}
```

- [ ] **Step 2: typecheck + lint**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```

Expected: 0 errors.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/BotProfileCard.tsx
git commit -m "feat(auto): bot profile card"
```

---

## Task 11: ScheduleInput 컴포넌트

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/ScheduleInput.tsx`

- [ ] **Step 1: 컴포넌트 작성**

```tsx
'use client';

import type { ScheduleValue } from './_lib';

interface Props {
  value: ScheduleValue;
  onChange: (v: ScheduleValue) => void;
}

const DAYS = [
  { idx: 0, label: '일' },
  { idx: 1, label: '월' },
  { idx: 2, label: '화' },
  { idx: 3, label: '수' },
  { idx: 4, label: '목' },
  { idx: 5, label: '금' },
  { idx: 6, label: '토' },
];

export function ScheduleInput({ value, onChange }: Props) {
  function toggleDay(idx: number) {
    const has = value.days.includes(idx);
    const next = has ? value.days.filter((d) => d !== idx) : [...value.days, idx];
    onChange({ ...value, days: next });
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {(['daily', 'weekly'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => onChange({ ...value, freq: f })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              value.freq === f
                ? 'border-orange-500/40 bg-orange-500/10 text-orange-200'
                : 'border-zinc-700 bg-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
            }`}
          >
            {f === 'daily' ? '매일' : '특정 요일'}
          </button>
        ))}
      </div>

      {value.freq === 'weekly' && (
        <div className="flex gap-1">
          {DAYS.map((d) => {
            const active = value.days.includes(d.idx);
            return (
              <button
                key={d.idx}
                type="button"
                onClick={() => toggleDay(d.idx)}
                className={`h-9 w-9 rounded-lg border text-xs font-medium transition-colors ${
                  active
                    ? 'border-orange-500/40 bg-orange-500/10 text-orange-200'
                    : 'border-zinc-700 bg-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                }`}
              >
                {d.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-2">
        <span className="text-xs text-zinc-400">시간</span>
        <input
          type="time"
          value={`${String(value.hour).padStart(2, '0')}:${String(value.minute).padStart(2, '0')}`}
          onChange={(e) => {
            const [hStr, mStr] = e.target.value.split(':');
            const hour = Math.max(0, Math.min(23, Number(hStr ?? '0')));
            const minute = Math.max(0, Math.min(59, Number(mStr ?? '0')));
            onChange({ ...value, hour, minute });
          }}
          className="rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
        <span className="text-[10px] text-zinc-600">(KST)</span>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/ScheduleInput.tsx
git commit -m "feat(auto): schedule input — daily/weekly + time"
```

---

## Task 12: AutoMessageEditor sub-modal

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageEditor.tsx`

- [ ] **Step 1: 컴포넌트 작성**

```tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { Bold, Italic, Heading2, List, ListOrdered, Quote, X } from 'lucide-react';
import type { AutoMessageDto, ChannelDto } from '@campfire/shared';
import { tiptapToMarkdown } from '@/lib/tiptap-to-markdown';
import { useToast } from '@/components/ui/Toast';
import { toCron, fromCron, formatSchedule, type ScheduleValue } from './_lib';

interface Props {
  classId: string;
  existing?: AutoMessageDto | null;
  onClose: () => void;
  onSave: (body: { channelId: string; cron: string; content: string; enabled: boolean }) => Promise<void>;
}

const DEFAULT_SCHEDULE: ScheduleValue = { freq: 'daily', days: [], hour: 9, minute: 0 };

export function AutoMessageEditor({ classId, existing, onClose, onSave }: Props) {
  const { toast } = useToast();
  const [channels, setChannels] = useState<ChannelDto[]>([]);
  const [channelId, setChannelId] = useState(existing?.channelId ?? '');
  const [schedule, setSchedule] = useState<ScheduleValue>(
    existing ? fromCron(existing.cron) ?? DEFAULT_SCHEDULE : DEFAULT_SCHEDULE,
  );
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const [saving, setSaving] = useState(false);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder: '자동 발송할 메시지를 작성하세요…' }),
    ],
    content: existing?.content ? { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: existing.content }] }] } : { type: 'doc', content: [{ type: 'paragraph' }] },
    editorProps: {
      attributes: { class: 'daily-popup-editor focus:outline-none' },
    },
  });

  useEffect(() => {
    fetch(`/api/v1/classes/${classId}/channels`)
      .then((r) => r.ok ? r.json() : null)
      .then((j) => {
        const list = (j?.data ?? []).filter((ch: ChannelDto) => (ch.type === 'TEXT' || ch.type === 'ANNOUNCEMENT') && !ch.isPrivate);
        setChannels(list);
        if (!existing && list.length > 0 && !channelId) setChannelId(list[0].id);
      })
      .catch(() => {});
  }, [classId, existing, channelId]);

  const cron = useMemo(() => toCron(schedule), [schedule]);
  const previewLabel = useMemo(() => formatSchedule(schedule), [schedule]);

  async function handleSubmit() {
    if (!editor) return;
    if (!channelId) {
      toast('채널을 선택하세요', 'error');
      return;
    }
    if (schedule.freq === 'weekly' && schedule.days.length === 0) {
      toast('요일을 선택하세요', 'error');
      return;
    }
    const content = tiptapToMarkdown(editor.getJSON()).trim();
    if (!content) {
      toast('메시지 내용을 입력하세요', 'error');
      return;
    }
    if (content.length > 2000) {
      toast('메시지는 2000자 이하', 'error');
      return;
    }
    setSaving(true);
    try {
      await onSave({ channelId, cron, content, enabled });
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 animate-fade-in" onClick={onClose}>
      <div className="flex h-[640px] max-h-[90vh] w-[680px] max-w-[95vw] flex-col overflow-hidden rounded-xl bg-[#313338] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between border-b border-[#202225] px-5 py-4">
          <h3 className="text-base font-semibold text-white">{existing ? '자동 메시지 편집' : '자동 메시지 추가'}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white" aria-label="닫기">
            <X size={18} />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 rounded border-zinc-600 bg-[#2c2e35] text-orange-500 focus:ring-1 focus:ring-orange-500" />
            활성화
          </label>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">채널</label>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="w-full rounded-lg bg-[#2c2e35] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-orange-500"
            >
              <option value="" disabled>채널을 선택하세요</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.type === 'ANNOUNCEMENT' ? '📢' : '#'} {ch.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">스케줄</label>
            <ScheduleInputInline value={schedule} onChange={setSchedule} />
            <p className="mt-2 text-xs text-zinc-500">→ {previewLabel} 발송</p>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">메시지</label>
            <Toolbar editor={editor} />
            <EditorContent editor={editor} />
          </div>
        </main>

        <footer className="flex justify-end gap-2 border-t border-[#202225] px-5 py-3">
          <button onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-zinc-400 hover:text-white">취소</button>
          <button onClick={handleSubmit} disabled={saving} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50">
            {saving ? '저장 중…' : '저장'}
          </button>
        </footer>
      </div>
    </div>
  );
}

function ScheduleInputInline(props: { value: ScheduleValue; onChange: (v: ScheduleValue) => void }) {
  // Inline import to avoid circular: re-export ScheduleInput here
  const { ScheduleInput } = require('./ScheduleInput') as typeof import('./ScheduleInput');
  return <ScheduleInput {...props} />;
}

function Toolbar({ editor }: { editor: ReturnType<typeof useEditor> }) {
  if (!editor) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-0.5 rounded-lg bg-[#2c2e35] p-1">
      <ToolbarBtn active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} label="굵게"><Bold size={15} /></ToolbarBtn>
      <ToolbarBtn active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} label="기울임"><Italic size={15} /></ToolbarBtn>
      <ToolbarBtn active={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} label="제목"><Heading2 size={15} /></ToolbarBtn>
      <span className="mx-1 h-5 w-px bg-zinc-700/60" />
      <ToolbarBtn active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} label="목록"><List size={15} /></ToolbarBtn>
      <ToolbarBtn active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} label="번호"><ListOrdered size={15} /></ToolbarBtn>
      <ToolbarBtn active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()} label="인용"><Quote size={15} /></ToolbarBtn>
    </div>
  );
}

function ToolbarBtn({ active, onClick, label, children }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${active ? 'bg-orange-500/20 text-orange-200' : 'text-zinc-400 hover:bg-zinc-700 hover:text-white'}`}
    >
      {children}
    </button>
  );
}
```

**Note:** `ScheduleInputInline`의 `require` 패턴은 ScheduleInput을 같은 디렉터리 import. ES module이라 동적 require가 불가능하면 그냥 `import { ScheduleInput } from './ScheduleInput';`을 상단에 직접 둠. require 라인 제거하고:
```tsx
import { ScheduleInput } from './ScheduleInput';
```
사용하고 `ScheduleInputInline` 함수 삭제.

- [ ] **Step 2: ScheduleInputInline 제거 + 직접 import**

상단 import에 추가:
```tsx
import { ScheduleInput } from './ScheduleInput';
```

JSX에서 `<ScheduleInputInline ...>` → `<ScheduleInput ...>` 으로 교체.

`ScheduleInputInline` 함수 정의 블록 삭제.

- [ ] **Step 3: typecheck + lint**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```

Expected: 0 errors.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageEditor.tsx
git commit -m "feat(auto): editor sub-modal — channel/schedule/tiptap"
```

---

## Task 13: AutoMessageList + AutoMessagesTab

**Files:**
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageList.tsx`
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab.tsx`

- [ ] **Step 1: AutoMessageList 컴포넌트 작성**

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageList.tsx`:

```tsx
'use client';

import { useState } from 'react';
import { Bot, Plus, Pencil, Trash2 } from 'lucide-react';
import type { AutoMessageDto } from '@campfire/shared';
import { AUTO_MESSAGE_MAX_PER_CLASS } from '@campfire/shared';
import { useAutoMessages } from '@/hooks/useAutoMessages';
import { useToast } from '@/components/ui/Toast';
import { AutoMessageEditor } from './AutoMessageEditor';
import { fromCron, formatSchedule } from './_lib';

interface Props { classId: string; }

export function AutoMessageList({ classId }: Props) {
  const { data, loading, create, update, remove } = useAutoMessages(classId);
  const { toast } = useToast();
  const [editing, setEditing] = useState<AutoMessageDto | null | 'new'>(null);

  async function handleSave(body: { channelId: string; cron: string; content: string; enabled: boolean }) {
    if (editing === 'new') {
      await create(body);
      toast('자동 메시지가 추가되었습니다', 'success');
    } else if (editing) {
      await update(editing.id, body);
      toast('자동 메시지가 수정되었습니다', 'success');
    }
  }

  async function onToggle(msg: AutoMessageDto) {
    try {
      await update(msg.id, { enabled: !msg.enabled });
      toast(msg.enabled ? '비활성화됨' : '활성화됨', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '실패', 'error');
    }
  }

  async function onDelete(msg: AutoMessageDto) {
    if (!confirm(`이 자동 메시지를 삭제하시겠습니까?\n#${msg.channelName} — ${msg.content.slice(0, 40)}`)) return;
    try {
      await remove(msg.id);
      toast('삭제되었습니다', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '삭제 실패', 'error');
    }
  }

  const canAdd = data.length < AUTO_MESSAGE_MAX_PER_CLASS;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">자동 메시지</h3>
        <button
          onClick={() => setEditing('new')}
          disabled={!canAdd}
          className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-500 disabled:opacity-50"
        >
          <Plus size={13} /> 추가
        </button>
      </div>
      {!canAdd && (
        <p className="text-[11px] text-zinc-500">최대 {AUTO_MESSAGE_MAX_PER_CLASS}개까지 등록 가능합니다.</p>
      )}

      {loading && <p className="text-sm text-zinc-500">로딩…</p>}

      {!loading && data.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-lg bg-[#2c2e35] py-10 text-center">
          <Bot size={28} className="text-zinc-600" />
          <p className="text-sm text-zinc-500">아직 등록된 자동 메시지가 없습니다.</p>
        </div>
      )}

      <ul className="space-y-2">
        {data.map((msg) => {
          const sched = fromCron(msg.cron);
          const schedLabel = sched ? formatSchedule(sched) : msg.cron;
          return (
            <li key={msg.id} className="rounded-lg bg-[#2c2e35] p-3">
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <input
                    type="checkbox"
                    checked={msg.enabled}
                    onChange={() => void onToggle(msg)}
                    className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900 text-orange-500 focus:ring-1 focus:ring-orange-500"
                  />
                  활성
                </label>
                <span className="text-xs font-medium text-zinc-200">#{msg.channelName}</span>
                <span className="text-[11px] text-zinc-500">·</span>
                <span className="text-[11px] text-zinc-400">{schedLabel}</span>
                <div className="ml-auto flex gap-1">
                  <button onClick={() => setEditing(msg)} title="편집" className="rounded p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white"><Pencil size={13} /></button>
                  <button onClick={() => onDelete(msg)} title="삭제" className="rounded p-1.5 text-zinc-400 hover:bg-red-600/20 hover:text-red-400"><Trash2 size={13} /></button>
                </div>
              </div>
              <p className="mt-2 line-clamp-2 text-xs text-zinc-300">{msg.content}</p>
              {msg.nextRunAt && (
                <p className="mt-1.5 text-[10px] text-zinc-600">다음 발송: {new Date(msg.nextRunAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</p>
              )}
            </li>
          );
        })}
      </ul>

      {editing !== null && (
        <AutoMessageEditor
          classId={classId}
          existing={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 2: AutoMessagesTab 컴포넌트 작성**

Create `apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab.tsx`:

```tsx
'use client';

import { BotProfileCard } from './AutoMessagesTab/BotProfileCard';
import { AutoMessageList } from './AutoMessagesTab/AutoMessageList';

export function AutoMessagesTab({ classId }: { classId: string }) {
  return (
    <div className="space-y-5">
      <BotProfileCard classId={classId} />
      <AutoMessageList classId={classId} />
    </div>
  );
}
```

- [ ] **Step 3: typecheck + lint**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
```

Expected: 0 errors.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab.tsx \
  apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageList.tsx
git commit -m "feat(auto): list + tab container"
```

---

## Task 14: ClassSettingsModal 탭 통합

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/_lib.ts`
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx`

- [ ] **Step 1: TAB_IDS + TAB_LABELS 확장**

`apps/web/src/components/ui/ClassSettingsModal/_lib.ts`:

```typescript
export const TAB_IDS = ['general', 'members', 'groups', 'announcements', 'daily-popup', 'auto-messages', 'color'] as const;
export type TabId = typeof TAB_IDS[number];

export const TAB_LABELS: Record<TabId, string> = {
  general: '일반',
  members: '멤버',
  groups: '그룹',
  announcements: '공지 채널',
  'daily-popup': '데일리 팝업',
  'auto-messages': '자동 메시지',
  color: '클래스 색상',
};
```

- [ ] **Step 2: ClassSettingsModal에 탭 렌더 추가**

`apps/web/src/components/ui/ClassSettingsModal.tsx` 상단 import에 추가:

```typescript
import { AutoMessagesTab } from './ClassSettingsModal/tabs/AutoMessagesTab';
```

`<main>` 내부의 tab 분기에서, 'color' 분기 직전에 추가:

```tsx
{tab === 'auto-messages' && <AutoMessagesTab classId={classId} />}
```

- [ ] **Step 3: 권한 헬퍼 테스트 추가 (가능 시)**

`apps/web/src/components/ui/ClassSettingsModal/_lib.test.ts` (있다면)에 TAB_IDS가 7개인지 확인하는 케이스 추가:

```typescript
import { TAB_IDS } from './_lib';
it('TAB_IDS has 7 tabs including auto-messages', () => {
  expect(TAB_IDS).toContain('auto-messages');
  expect(TAB_IDS).toHaveLength(7);
});
```

- [ ] **Step 4: typecheck + lint + 단위 테스트**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
pnpm --filter @campfire/web test src/components/ui/ClassSettingsModal
```

Expected: 0 errors, all tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/ui/ClassSettingsModal.tsx \
  apps/web/src/components/ui/ClassSettingsModal/_lib.ts \
  apps/web/src/components/ui/ClassSettingsModal/_lib.test.ts
git commit -m "feat(settings): wire auto-messages tab"
```

---

## Task 15: 수동 검증 + PR 생성

- [ ] **Step 1: 로컬 dev 재시작**

```bash
pkill -9 -f "turbo dev" 2>/dev/null
pkill -9 -f "next-server" 2>/dev/null
pkill -9 -f "tsx watch" 2>/dev/null
sleep 3
pnpm dev > /tmp/dev-auto-msg.log 2>&1 &
sleep 20
lsof -i :3000 -i :3001 | grep node
```

Expected: web :3000 + api :3001 모두 listen.

- [ ] **Step 2: 시드 + 수동 검증**

브라우저:
1. instructor@likelion.org / password123 로그인
2. 클래스 선택 → ⚙ → "자동 메시지" 탭 표시
3. 봇 이름 입력 → 저장 → toast 성공
4. 추가 → 채널 선택 → 매일 09:00 → 메시지 입력 → 저장 → 목록에 표시
5. 활성 toggle off → 다시 on
6. 편집 → 시간 변경 → 저장 → nextRunAt 갱신 확인
7. 삭제 → confirm → 목록에서 제거
8. 10개까지 추가 → 11번째 시 + 버튼 disabled + 안내
9. DB 확인: `PGPASSWORD=campfire psql -h localhost -U campfire -d campfire -c "SELECT * FROM auto_messages"`

cron 발생 검증 (선택):
```bash
# 짧은 cron으로 변경 후 1분 대기, 채팅 채널에 봇 메시지 등장 확인
PGPASSWORD=campfire psql -h localhost -U campfire -d campfire -c "UPDATE auto_messages SET cron = '* * * * *' WHERE id = '<id>'"
# api 컨테이너 재시작 후 초기화
pnpm --filter @campfire/api dev
# 1분 후 채팅 채널 확인
```

- [ ] **Step 3: 전체 verify**

```bash
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
pnpm --filter @campfire/web test
pnpm --filter @campfire/api typecheck
```

Expected: 0 errors.

- [ ] **Step 4: PR 생성**

```bash
git push origin main
# 또는 feature 브랜치로 push 후 PR

gh pr create --title "feat: auto messages — per-class bot + recurring scheduler" --body "$(cat <<'EOF'
## Summary
- 클래스마다 봇 user 1개 lazy 생성 + 매니저가 이름·아바타 설정
- 클래스 설정 모달에 '자동 메시지' 탭 추가 (7탭)
- 매일 / 특정 요일 + 시간 picker로 반복 메시지 등록 (최대 10개)
- TipTap 에디터로 메시지 작성 (markdown 변환 후 저장)
- apps/api 컨테이너 내 node-cron 스케줄러로 KST 기준 발송
- 봇 메시지는 기존 chat 메시지 흐름 (DB insert + socket emit) 그대로

## Spec & Plan
- Spec: `docs/superpowers/specs/2026-05-12-auto-messages-design.md`
- Plan: `docs/superpowers/plans/2026-05-12-auto-messages.md`

## Test plan
- [ ] 매니저 로그인 → 자동 메시지 탭 표시
- [ ] 봇 프로필 카드: 이름 입력 + 저장 → ClassBot + User row 생성
- [ ] 자동 메시지 추가: 평일 09:00 + 일반 채널 + "출석" → 저장 → 목록 반영
- [ ] 다음 발송 시각 표시 정상
- [ ] cron `* * * * *`로 임시 변경 → api 재기동 → 1분 뒤 봇 메시지 등장
- [ ] 메시지에 isBot 배지 표시
- [ ] 활성/비활성 토글
- [ ] 편집 → nextRunAt 즉시 갱신
- [ ] 11개째 추가 시도 → + 버튼 disabled
- [ ] 학생 계정 → 자동 메시지 탭 hidden (canEditClassSettings)

## Known limitations
- 새 AutoMessage는 api 컨테이너 재시작 후 실제 스케줄링 시작 (Phase 1)
- 즉시 등록 필요시 추후 internal endpoint 추가 (Phase 2)

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

---

## Self-Review

**1. Spec coverage:** 각 spec 섹션 매핑 확인
- Spec §3 아키텍처 → Tasks 1, 5, 14 (전체 구조 + scheduler + 탭 통합)
- Spec §4 데이터 모델 → Task 1
- Spec §5 API → Tasks 6, 7, 8
- Spec §6 스케줄러 → Task 5
- Spec §7 컴포넌트 → Tasks 10, 11, 12, 13
- Spec §8 error/edge → Tasks 6, 7, 8 (가드 코드 포함)
- Spec §9 testing → Tasks 3, 4 (단위 테스트), Task 15 (수동)

**2. Placeholder scan:**
- Task 7의 `notifyScheduler` stub은 의도된 Phase 1 단순화 (재시작 시 자동 등록). 명시 완료.
- Task 12의 `ScheduleInputInline` `require` 대안 제거 step 명시 (Step 2). ES module 호환.
- migration `<timestamp>` placeholder는 prisma가 자동 생성하므로 OK.

**3. Type consistency:**
- `ScheduleValue` Task 4에서 정의, Task 11/12에서 사용 — 일관
- `AutoMessageDto`, `ClassBotDto` Task 2에서 정의, Task 9/10/12/13에서 사용 — 일관
- `toCron`/`fromCron`/`formatSchedule` Task 4에서 정의, Task 11/12/13에서 사용 — 일관

검토 통과.

---

**Plan complete and saved to** `docs/superpowers/plans/2026-05-12-auto-messages.md`.
