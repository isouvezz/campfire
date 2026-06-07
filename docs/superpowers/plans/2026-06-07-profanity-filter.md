# 비속어 필터 + Slack 알림 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 메시지의 비속어를 서버에서 저장 직전 `*`로 마스킹하고, 감지 시 관리자 Slack 채널로 알림(원문·작성자·채널·딥링크)을 보낸다.

**Architecture:** `@campfire/shared`에 순수함수 `scanProfanity(text, words?) → { masked, matches }`와 Slack 본문 포매터 `formatProfanitySlackPayload`를 둔다. 마스킹·감지는 순수함수로 공유하고, 실제 Slack 발송(fetch)·딥링크·스로틀·설정은 각 앱(`apps/api`, `apps/web`)의 얇은 sender가 담당한다. Socket·REST의 메시지 전송/수정 4개 지점에서 `scanProfanity`로 저장값을 마스킹하고, `matches`가 있으면 해당 프로세스 sender를 fire-and-forget 호출한다.

**Tech Stack:** TypeScript, vitest, Next.js API Routes, Socket.io, Prisma, Node 20 내장 `fetch`. 신규 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-06-07-profanity-filter-design.md`

---

## File Structure

| 파일 | 책임 |
|---|---|
| `packages/shared/src/profanity-filter.ts` (생성) | `PROFANITY_WORDS` + `scanProfanity`/`maskProfanity` + `formatProfanitySlackPayload` 순수함수 |
| `packages/shared/src/profanity-filter.test.ts` (생성) | 위 순수함수 단위 테스트 |
| `packages/shared/src/index.ts` (수정) | re-export |
| `apps/api/src/config/env.ts` (수정) | `SLACK_MODERATION_WEBHOOK_URL`, `APP_BASE_URL` 추가 |
| `apps/web/src/lib/env.ts` (수정) | 동일 두 변수 추가 |
| `apps/api/src/lib/moderation/notify-profanity.ts` (생성) | api sender (fetch + 딥링크 + 스로틀) |
| `apps/web/src/lib/moderation/notify-profanity.ts` (생성) | web sender (fetch + 딥링크 + 스로틀) |
| `apps/api/src/socket/chat-handler.ts` (수정) | Socket 전송(L279)·수정(L449) — scan + alert |
| `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` (수정) | REST 전송(L248) — scan + alert |
| `apps/web/src/app/api/v1/messages/[messageId]/route.ts` (수정) | REST 수정(L37) — scan + alert |

작업 디렉토리는 워크트리 루트(`/Users/simu/Documents/GitHub/campfire/.claude/worktrees/profanity-filter`). 모든 명령은 거기서 실행한다.

---

## Task 1: shared `scanProfanity` / `maskProfanity` (TDD)

**Files:**
- Create: `packages/shared/src/profanity-filter.test.ts`
- Create: `packages/shared/src/profanity-filter.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/shared/src/profanity-filter.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { maskProfanity, scanProfanity, PROFANITY_WORDS } from './profanity-filter';

describe('maskProfanity', () => {
  it('기본 한국어 비속어를 같은 길이 *로 마스킹한다', () => {
    expect(maskProfanity('시발 진짜')).toBe('** 진짜');
  });
  it('매칭 구간만 치환하고 주변 텍스트는 보존한다', () => {
    expect(maskProfanity('이 병신아 그만해')).toBe('이 **아 그만해');
  });
  it('글자 사이 공백 우회를 마스킹한다', () => {
    expect(maskProfanity('시 발')).toBe('***');
  });
  it('글자 사이 숫자/특수문자 우회를 마스킹한다', () => {
    expect(maskProfanity('시1발')).toBe('***');
    expect(maskProfanity('시.발')).toBe('***');
  });
  it('자음 약어를 마스킹한다', () => {
    expect(maskProfanity('ㅅㅂ 뭐야')).toBe('** 뭐야');
  });
  it('영문 욕설을 대소문자 무시하고 마스킹한다', () => {
    expect(maskProfanity('Fuck you')).toBe('**** you');
  });
  it('한 문장 내 여러 비속어를 모두 마스킹한다', () => {
    expect(maskProfanity('시발 병신')).toBe('** **');
  });
  it('비속어를 부분 포함하는 정상어는 가리지 않는다 (false positive)', () => {
    expect(maskProfanity('출발 준비 끝')).toBe('출발 준비 끝');
    expect(maskProfanity('병실로 가세요')).toBe('병실로 가세요');
  });
  it('빈 문자열과 일반 문장은 원문 그대로 반환한다', () => {
    expect(maskProfanity('')).toBe('');
    expect(maskProfanity('안녕하세요 반갑습니다')).toBe('안녕하세요 반갑습니다');
  });
  it('주입된 목록을 사용한다 (주입형 설계)', () => {
    expect(maskProfanity('금칙어 테스트', ['금칙어'])).toBe('*** 테스트');
  });
  it('빈 목록을 주입하면 원문 그대로 반환한다', () => {
    expect(maskProfanity('시발', [])).toBe('시발');
  });
});

describe('scanProfanity', () => {
  it('비속어가 있으면 masked와 matches를 함께 반환한다', () => {
    const result = scanProfanity('시발 진짜');
    expect(result.masked).toBe('** 진짜');
    expect(result.matches).toEqual(['시발']);
  });
  it('여러 비속어를 모두 matches에 담는다', () => {
    const result = scanProfanity('시발 병신');
    expect(result.matches).toEqual(['시발', '병신']);
  });
  it('정상 문장은 matches가 빈 배열이고 원문 보존', () => {
    const result = scanProfanity('안녕하세요');
    expect(result.masked).toBe('안녕하세요');
    expect(result.matches).toEqual([]);
  });
});

describe('PROFANITY_WORDS', () => {
  it('비어있지 않다', () => {
    expect(PROFANITY_WORDS.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @campfire/shared test profanity-filter`
Expected: FAIL — `Failed to resolve import "./profanity-filter"`

- [ ] **Step 3: Write minimal implementation**

Create `packages/shared/src/profanity-filter.ts`:

```ts
/**
 * 비속어 마스킹 + 감지 (서버전용, 채팅 메시지 본문).
 * 목록 주입형 순수함수 — words 생략 시 내부 정적 목록 사용.
 * 향후 어드민 DB 관리형으로 확장 시 호출부에서 words를 주입하도록만 바꾼다.
 */

// 보수적으로 큐레이션된 정적 목록. 짧은 일반어가 부분매칭되지 않도록 주의해서 추가할 것.
export const PROFANITY_WORDS: string[] = [
  '시발', '씨발', '시팔', '씨팔', '씨발놈', '시발놈',
  '병신', '븅신', '개새끼', '개새끼야', '개색끼',
  '지랄', '존나', '좆같', '엿같',
  '닥쳐', '꺼져',
  'ㅅㅂ', 'ㅄ', 'ㅂㅅ', 'ㅈㄴ',
  'fuck', 'shit', 'bitch', 'asshole',
];

// 글자 사이에 끼어드는 흔한 우회문자(공백·숫자·일부 특수문자) 0개 이상 허용.
// 문자 클래스 내부라 대부분 리터럴이며, '-'는 마지막에 두어 범위로 해석되지 않게 한다.
const SEPARATOR = '[\\s\\d._*~^-]*';

function escapeRegExp(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPattern(words: string[]): RegExp | null {
  const valid = words.filter((w) => w.length > 0);
  if (valid.length === 0) return null;
  const alternatives = valid.map((word) =>
    word
      .split('')
      .map((ch) => escapeRegExp(ch))
      .join(SEPARATOR),
  );
  return new RegExp(`(${alternatives.join('|')})`, 'gi');
}

// 기본 목록 정규식은 모듈 로드 시 1회만 컴파일(핫패스 성능).
const DEFAULT_PATTERN = buildPattern(PROFANITY_WORDS);

export interface ScanResult {
  masked: string;
  matches: string[];
}

export function scanProfanity(text: string, words?: string[]): ScanResult {
  if (!text) return { masked: text, matches: [] };
  const pattern = words ? buildPattern(words) : DEFAULT_PATTERN;
  if (!pattern) return { masked: text, matches: [] };
  const matches: string[] = [];
  // 전역 정규식이지만 String.replace는 매 호출 lastIndex를 리셋하므로 재사용해도 안전.
  const masked = text.replace(pattern, (match) => {
    matches.push(match);
    return '*'.repeat(match.length);
  });
  return { masked, matches };
}

export function maskProfanity(text: string, words?: string[]): string {
  return scanProfanity(text, words).masked;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @campfire/shared test profanity-filter`
Expected: PASS — 모든 케이스 통과

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/profanity-filter.ts packages/shared/src/profanity-filter.test.ts
git commit -m "feat(shared): 비속어 마스킹·감지 scanProfanity 추가"
```

---

## Task 2: shared `formatProfanitySlackPayload` (TDD)

**Files:**
- Modify: `packages/shared/src/profanity-filter.test.ts`
- Modify: `packages/shared/src/profanity-filter.ts`

- [ ] **Step 1: Add failing test**

`packages/shared/src/profanity-filter.test.ts` 상단 import에 `formatProfanitySlackPayload`를 추가:

```ts
import { maskProfanity, scanProfanity, formatProfanitySlackPayload, PROFANITY_WORDS } from './profanity-filter';
```

파일 끝에 추가:

```ts
describe('formatProfanitySlackPayload', () => {
  const info = {
    authorName: '홍길동',
    channelName: '일반',
    original: '시발 진짜',
    matches: ['시발'],
    link: 'https://campfire.likelion.net/c/cls1/chat/ch1?msg=m1',
  };

  it('작성자·채널·원문·걸린단어·딥링크가 본문에 포함된다', () => {
    const { text } = formatProfanitySlackPayload(info);
    expect(text).toContain('홍길동');
    expect(text).toContain('일반');
    expect(text).toContain('시발 진짜');
    expect(text).toContain('시발');
    expect(text).toContain('https://campfire.likelion.net/c/cls1/chat/ch1?msg=m1');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @campfire/shared test profanity-filter`
Expected: FAIL — `formatProfanitySlackPayload is not a function` / export 없음

- [ ] **Step 3: Implement**

`packages/shared/src/profanity-filter.ts` 끝에 추가:

```ts
export interface ProfanitySlackInfo {
  authorName: string;
  channelName: string;
  original: string;
  matches: string[];
  link: string;
}

export function formatProfanitySlackPayload(info: ProfanitySlackInfo): { text: string } {
  const text = [
    ':warning: *비속어 감지*',
    `• 작성자: ${info.authorName}`,
    `• 채널: ${info.channelName}`,
    `• 걸린 단어: ${info.matches.join(', ')}`,
    `• 원문: ${info.original}`,
    `• 바로가기: ${info.link}`,
  ].join('\n');
  return { text };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @campfire/shared test profanity-filter`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/profanity-filter.ts packages/shared/src/profanity-filter.test.ts
git commit -m "feat(shared): 비속어 Slack 본문 포매터 추가"
```

---

## Task 3: shared `index.ts` export

**Files:**
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: Add export**

`packages/shared/src/index.ts` 마지막 줄 다음에 추가:

```ts
export {
  scanProfanity,
  maskProfanity,
  formatProfanitySlackPayload,
  PROFANITY_WORDS,
  type ScanResult,
  type ProfanitySlackInfo,
} from './profanity-filter';
```

- [ ] **Step 2: Verify typecheck**

Run: `pnpm --filter @campfire/shared typecheck`
Expected: exit 0

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/index.ts
git commit -m "feat(shared): 비속어 필터 export 공개"
```

---

## Task 4: config 변수 추가 (api + web)

**Files:**
- Modify: `apps/api/src/config/env.ts`
- Modify: `apps/web/src/lib/env.ts`

먼저 두 파일을 읽어 기존 `optional()`/`required()` 헬퍼와 객체 형태를 확인한다.

- [ ] **Step 1: api config에 변수 추가**

`apps/api/src/config/env.ts`의 `config` 객체에 두 필드를 추가한다(기존 `optional` 헬퍼 사용, 형태는 주변 필드에 맞춘다):

```ts
  slackModerationWebhookUrl: optional('SLACK_MODERATION_WEBHOOK_URL'),
  appBaseUrl: optional('APP_BASE_URL') ?? 'https://campfire.likelion.net',
```

> `optional('NAME')`이 `string | undefined`를 반환하는 것을 확인할 것. 반환 형태가 다르면(예: 기본값 인자를 받는 시그니처) 주변 필드와 동일한 호출 형태로 맞춘다.

- [ ] **Step 2: web env에 변수 추가**

`apps/web/src/lib/env.ts`의 `env` 객체에 동일하게 추가한다(web의 기존 헬퍼/패턴에 맞춤). **`NEXT_PUBLIC_` prefix를 쓰지 않는다**(서버 전용, 클라 번들 노출 금지):

```ts
  slackModerationWebhookUrl: process.env.SLACK_MODERATION_WEBHOOK_URL,
  appBaseUrl: process.env.APP_BASE_URL ?? 'https://campfire.likelion.net',
```

> web `env.ts`가 자체 헬퍼(예: `serverEnv()`/`required()`)를 쓰면 그 패턴을 따른다. 위 코드는 직접 참조 예시이므로 **반드시 파일의 기존 방식에 맞춰 작성**한다(이 프로젝트는 env 직접 참조 금지 규칙).

- [ ] **Step 3: Verify typecheck**

Run: `pnpm --filter @campfire/api typecheck && pnpm --filter @campfire/web typecheck`
Expected: exit 0

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/config/env.ts apps/web/src/lib/env.ts
git commit -m "feat(config): 비속어 Slack webhook·앱 베이스 URL 설정 추가"
```

---

## Task 5: api sender `notify-profanity.ts`

**Files:**
- Create: `apps/api/src/lib/moderation/notify-profanity.ts`

- [ ] **Step 1: Create the sender**

Create `apps/api/src/lib/moderation/notify-profanity.ts`:

```ts
import { config } from '../../config/env.js';
import { formatProfanitySlackPayload } from '@campfire/shared';

export interface ProfanityAlertInput {
  userId: string;
  authorName: string;
  channelName: string;
  classId: string;
  channelId: string;
  channelType: string; // 'DM'이면 dm 경로, 그 외 chat
  messageId: string;
  original: string;
  matches: string[];
}

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 5;
const recent = new Map<string, number[]>();

// 프로세스별 best-effort 스로틀(도배 방지). 정확한 전역 제한 아님.
function isThrottled(userId: string, now: number): boolean {
  const times = (recent.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length >= MAX_PER_WINDOW) {
    recent.set(userId, times);
    return true;
  }
  times.push(now);
  recent.set(userId, times);
  return false;
}

/** 비속어 감지 알림을 Slack으로 fire-and-forget 발송. 절대 throw하지 않는다. */
export function notifyProfanity(input: ProfanityAlertInput): void {
  const webhookUrl = config.slackModerationWebhookUrl;
  if (!webhookUrl) return; // 미설정 시 no-op
  if (isThrottled(input.userId, Date.now())) return;

  const segment = input.channelType === 'DM' ? 'dm' : 'chat';
  const link = `${config.appBaseUrl}/c/${input.classId}/${segment}/${input.channelId}?msg=${input.messageId}`;
  const payload = formatProfanitySlackPayload({
    authorName: input.authorName,
    channelName: input.channelName,
    original: input.original,
    matches: input.matches,
    link,
  });

  void fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {
    // fire-and-forget: 발송 실패는 메시지 흐름에 영향 없음
  });
}
```

> import 확장자: 이 프로젝트의 `apps/api`는 내부 모듈을 `.js` 확장자로 import한다(`config/env.js`). `@campfire/shared`는 패키지라 확장자 없음. 주변 파일의 import 스타일을 확인해 맞춘다.

- [ ] **Step 2: Verify typecheck**

Run: `pnpm --filter @campfire/api typecheck`
Expected: exit 0

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/lib/moderation/notify-profanity.ts
git commit -m "feat(api): 비속어 Slack 알림 sender 추가"
```

---

## Task 6: web sender `notify-profanity.ts`

**Files:**
- Create: `apps/web/src/lib/moderation/notify-profanity.ts`

- [ ] **Step 1: Create the sender**

Task 5와 동일한 로직이되, 설정 출처가 web `env` 모듈이다. Create `apps/web/src/lib/moderation/notify-profanity.ts`:

```ts
import { env } from '@/lib/env';
import { formatProfanitySlackPayload } from '@campfire/shared';

export interface ProfanityAlertInput {
  userId: string;
  authorName: string;
  channelName: string;
  classId: string;
  channelId: string;
  channelType: string; // 'DM'이면 dm 경로, 그 외 chat
  messageId: string;
  original: string;
  matches: string[];
}

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 5;
const recent = new Map<string, number[]>();

function isThrottled(userId: string, now: number): boolean {
  const times = (recent.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length >= MAX_PER_WINDOW) {
    recent.set(userId, times);
    return true;
  }
  times.push(now);
  recent.set(userId, times);
  return false;
}

/** 비속어 감지 알림을 Slack으로 fire-and-forget 발송. 절대 throw하지 않는다. */
export function notifyProfanity(input: ProfanityAlertInput): void {
  const webhookUrl = env.slackModerationWebhookUrl;
  if (!webhookUrl) return; // 미설정 시 no-op
  if (isThrottled(input.userId, Date.now())) return;

  const segment = input.channelType === 'DM' ? 'dm' : 'chat';
  const link = `${env.appBaseUrl}/c/${input.classId}/${segment}/${input.channelId}?msg=${input.messageId}`;
  const payload = formatProfanitySlackPayload({
    authorName: input.authorName,
    channelName: input.channelName,
    original: input.original,
    matches: input.matches,
    link,
  });

  void fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {
    // fire-and-forget
  });
}
```

> `env` import 경로·접근 형태는 Task 4에서 추가한 실제 형태에 맞춘다(`env.slackModerationWebhookUrl`).

- [ ] **Step 2: Verify typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/lib/moderation/notify-profanity.ts
git commit -m "feat(web): 비속어 Slack 알림 sender 추가"
```

---

## Task 7: Socket 경로 배선 (chat-handler)

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts`

먼저 파일을 읽어 전송 핸들러(`chat:message:send`, ≈L188-)와 수정 핸들러(`chat:message:edit`, ≈L418-)에서 **채널 레코드와 작성자 정보가 어떤 변수로 로드되는지** 확인한다(예: `channel.classId`, `channel.type`, `channel.name`, 작성자 이름).

- [ ] **Step 1: import 추가**

2번째 줄 `@campfire/shared` import 목록에 `scanProfanity`를 추가(기존 항목 보존, 한 항목만 삽입). 그리고 sender import를 추가한다:

```ts
import { notifyProfanity } from '../lib/moderation/notify-profanity.js';
```

- [ ] **Step 2: 전송 경로 — scan + 저장 + alert (≈L275-285)**

`const message = await prisma.message.create({ ... })` 직전에 scan을 추가하고, `content: parsed.data.content`를 `content: masked`로 바꾼다:

```ts
    const { masked, matches } = scanProfanity(parsed.data.content);
    const message = await prisma.message.create({
      data: {
        // ...기존 필드 유지...
        content: masked,
        // ...
      },
    });
```

`prisma.message.create` 직후(메시지 id 확보 후), 감지 시 알림:

```ts
    if (matches.length > 0) {
      notifyProfanity({
        userId,
        authorName: /* 핸들러에서 로드된 작성자 표시이름 변수 */,
        channelName: channel.name,
        classId: channel.classId,
        channelId: channel.id,
        channelType: channel.type,
        messageId: message.id,
        original: parsed.data.content,
        matches,
      });
    }
```

> `authorName`·`channel.*` 필드가 핸들러에 로드되어 있지 않으면, 기존 channel 조회의 `select`/`include`에 `classId`·`type`·`name`을 추가하고, 작성자 이름은 socket 세션의 사용자 정보(예: `socket.data.user.name`) 또는 별도 조회로 확보한다. **추측 말고 파일에서 실제 사용 가능한 변수를 확인**한다.
> `content: message.content`(L371·L386 브로드캐스트)는 건드리지 않는다 — 이미 저장된 마스킹본을 읽는다.

- [ ] **Step 3: 수정 경로 — scan + 저장 + alert (≈L447-455)**

`const updated = await prisma.message.update({ data: { content: parsed.data.content } })`를 다음으로 바꾼다:

```ts
    const { masked, matches } = scanProfanity(parsed.data.content);
    const updated = await prisma.message.update({
      where: { id: message.id },
      data: { content: masked },
    });
    if (matches.length > 0) {
      notifyProfanity({
        userId,
        authorName: /* 작성자 표시이름 */,
        channelName: /* channel.name */,
        classId: /* channel.classId */,
        channelId: message.channelId,
        channelType: /* channel.type */,
        messageId: message.id,
        original: parsed.data.content,
        matches,
      });
    }
```

> 수정 핸들러가 channel 레코드를 로드하지 않으면, alert에 필요한 `classId`·`type`·`name`을 위해 `message` 조회에 `channel: { select: { classId: true, type: true, name: true } }`를 include하거나 가벼운 추가 조회를 한다. 마스킹(`content: masked`)은 channel 정보와 무관하게 항상 적용한다.

- [ ] **Step 4: Verify typecheck**

Run: `pnpm --filter @campfire/api typecheck`
Expected: exit 0

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/socket/chat-handler.ts
git commit -m "feat(api): Socket 메시지 전송·수정 비속어 마스킹+Slack 알림"
```

---

## Task 8: REST 경로 배선

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts`
- Modify: `apps/web/src/app/api/v1/messages/[messageId]/route.ts`

각 라우트를 읽어 channel 레코드와 작성자(세션 사용자) 정보가 어떻게 로드되는지 확인한다.

- [ ] **Step 1: REST 전송 라우트 import**

`apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` 4번째 줄 `@campfire/shared` import에 `scanProfanity` 추가. sender import 추가:

```ts
import { notifyProfanity } from '@/lib/moderation/notify-profanity';
```

- [ ] **Step 2: REST 전송 — scan + 저장 + alert (≈L244-267)**

`const message = await prisma.message.create({ ... })` 직전에 scan을 추가하고 `content: parsed.data.content`를 `content: masked`로 교체. 생성 직후 감지 시 알림:

```ts
    const { masked, matches } = scanProfanity(parsed.data.content);
    const message = await prisma.message.create({
      data: {
        // ...기존 필드 유지...
        content: masked,
      },
    });
    if (matches.length > 0) {
      notifyProfanity({
        userId: /* 세션 사용자 id */,
        authorName: /* 세션 사용자 표시이름 */,
        channelName: channel.name,
        classId: channel.classId,
        channelId: channel.id,
        channelType: channel.type,
        messageId: message.id,
        original: parsed.data.content,
        matches,
      });
    }
```

> 멘션 파싱(`parseContentMentions`)·`content: m.content`(응답 매핑)는 건드리지 않는다. 저장값만 마스킹.
> `channel.classId/type/name`·세션 사용자 이름이 로드되어 있지 않으면 select/include 또는 세션 객체에서 확보한다.

- [ ] **Step 3: REST 수정 라우트 import**

`apps/web/src/app/api/v1/messages/[messageId]/route.ts` 4번째 줄 import에 `scanProfanity` 추가. sender import 추가:

```ts
import { notifyProfanity } from '@/lib/moderation/notify-profanity';
```

- [ ] **Step 4: REST 수정 — scan + 저장 + alert (≈L35-39)**

`const updated = await prisma.message.update({ ... data: { content: parsed.data.content } })`를 다음으로 바꾼다:

```ts
    const { masked, matches } = scanProfanity(parsed.data.content);
    const updated = await prisma.message.update({
      where: { id: messageId },
      data: { content: masked },
    });
    if (matches.length > 0) {
      notifyProfanity({
        userId: /* 세션 사용자 id */,
        authorName: /* 세션 사용자 표시이름 */,
        channelName: /* channel.name */,
        classId: /* channel.classId */,
        channelId: /* message.channelId */,
        channelType: /* channel.type */,
        messageId,
        original: parsed.data.content,
        matches,
      });
    }
```

> 이 라우트가 channel 레코드를 로드하지 않으면 alert에 필요한 정보를 위해 `message` 조회에 `channel` select를 include한다. `where`의 키 이름(`id`)은 기존 코드와 동일하게 유지한다.

- [ ] **Step 5: Verify typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0

- [ ] **Step 6: Commit**

```bash
git add "apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts" "apps/web/src/app/api/v1/messages/[messageId]/route.ts"
git commit -m "feat(web): REST 메시지 전송·수정 비속어 마스킹+Slack 알림"
```

---

## Task 9: 전체 검증 + PR

**Files:** 없음 (검증만)

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint + typecheck + test 모두 exit 0. `profanity-filter.test.ts` 전 케이스 포함 통과.

- [ ] **Step 2: 변경 범위 점검**

Run: `git diff origin/main --stat`
Expected: 코드 변경 파일은 다음뿐:
- `packages/shared/src/profanity-filter.ts` (신규)
- `packages/shared/src/profanity-filter.test.ts` (신규)
- `packages/shared/src/index.ts`
- `apps/api/src/config/env.ts`
- `apps/web/src/lib/env.ts`
- `apps/api/src/lib/moderation/notify-profanity.ts` (신규)
- `apps/web/src/lib/moderation/notify-profanity.ts` (신규)
- `apps/api/src/socket/chat-handler.ts`
- `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts`
- `apps/web/src/app/api/v1/messages/[messageId]/route.ts`

금지 영역(Prisma migration, Socket room/event 구조, .env, deploy.sh) 미수정 확인. config 변경은 optional 변수 추가뿐.

- [ ] **Step 3: webhook 미설정 동작 확인 (수동 점검)**

`SLACK_MODERATION_WEBHOOK_URL` 미설정 상태에서 sender가 `return`(no-op)임을 코드로 확인 — 메시지 전송이 알림 설정 없이도 정상 동작해야 한다(Task 5/6 Step 1의 `if (!webhookUrl) return;`).

- [ ] **Step 4: push + PR**

```bash
git push -u origin feature/profanity-filter
gh pr create --base main --title "feat: 채팅 비속어 마스킹 + Slack 모더레이션 알림" --body "$(cat <<'EOF'
## 요약
채팅 메시지 본문의 비속어를 서버에서 저장 직전 `*`로 마스킹하고, 감지 시 관리자 Slack으로 알림.

- `@campfire/shared`: `scanProfanity(text, words?) → { masked, matches }` + `formatProfanitySlackPayload`(순수함수)
- 정적 목록 + 우회변형(공백·숫자·특수문자 삽입) 허용 정규식, 매칭 길이만큼 `*`
- Socket·REST 전송/수정 4개 지점에 적용(서버전용). 저장은 masked, 멘션 파싱은 원문 유지
- Slack 알림: 원문·걸린 단어·작성자·채널·메시지 딥링크. fire-and-forget(전송 흐름 무영향), webhook 미설정 시 no-op, 프로세스별 사용자당 60초 5건 스로틀
- 설정: `SLACK_MODERATION_WEBHOOK_URL`, `APP_BASE_URL`(optional, 기본 prod 도메인)

## 비범위 (v1)
라운지·자동메시지·메타데이터 필터링, 어드민 DB 목록 관리(주입형 설계로 확장 여지), 클라 미리보기, 감지 이력 DB 적재.

## 운영 메모
- 단어 목록은 v1 기본값 — 운영 전 오너가 수위·단어 보강 필요.
- Slack 알림 활성화하려면 서버 env에 `SLACK_MODERATION_WEBHOOK_URL` 설정.

## 테스트
`profanity-filter.test.ts`(매칭·우회·자음약어·영문·false positive·주입형·scan·포매터). `pnpm verify` 통과.

스펙: `docs/superpowers/specs/2026-06-07-profanity-filter-design.md`

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Expected: PR URL 출력.

---

## Self-Review 결과

- **Spec 커버리지**: 마스킹(T1·7·8), Slack 알림(T2·5·6·7·8), 채팅 한정(메시지 경로만), 정적 목록(T1), 주입형(`words?`), 4개 적용지점(T7·8), 설정/no-op(T4·5·6), 스로틀(T5·6), 딥링크(T5·6 + format T2), false positive·우회변형(T1 테스트) — 모두 매핑됨.
- **Placeholder 스캔**: shared·config·sender(T1-6)는 완전한 코드. T7·T8의 `/* ... */`는 **의도된 통합 지점** — 각 핸들러가 로드하는 실제 변수명에 의존하므로 "파일에서 확인" 지침과 함께 명시. (순수 신규 코드가 아니라 기존 핸들러 통합이라 변수 바인딩은 구현 시 확정.)
- **타입 일관성**: `scanProfanity → { masked, matches }`, `notifyProfanity(ProfanityAlertInput)`, `formatProfanitySlackPayload(ProfanitySlackInfo) → { text }` 시그니처가 정의(T1·2·5·6)·호출(T7·8)·export(T3)에서 일치. sender의 `ProfanityAlertInput` 필드(userId/authorName/channelName/classId/channelId/channelType/messageId/original/matches)가 T7·T8 호출과 일치.
- **import 스타일**: api는 내부 `.js` 확장자, web은 `@/` alias. 각 Task에 명시.
