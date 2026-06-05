# 채널 알림 3단계 (전체/멘션만/끄기) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채널 알림에 `ALL`(전체 메시지) 레벨을 추가해 멘션 없이도 그 채널 모든 메시지에 데스크톱·푸시·소리 알림(기본값 멘션만 유지, ALL은 opt-in).

**Architecture:** 기존 2단계(MENTIONS/NONE) 위에 `ALL`을 얹는다. 클라 음소거 `Set` → 레벨 `Map`으로 일반화(공개 시그니처 유지). 데스크톱 토스트는 `shouldNotifyMention(level)`로, 모바일 푸시는 `chat-handler`에서 그 채널 `level=ALL` 구독자를 멘션 수신자에 합집합(@전체 fanout 기계 재사용). init은 전체 클래스의 non-default 레벨을 내려준다.

**Tech Stack:** Next.js 14 App Routes, Prisma/Postgres(enum), Socket.io(apps/api), Vitest.

**스펙:** `docs/superpowers/specs/2026-06-05-channel-notif-level-all-design.md`

---

## File Structure

수정:
- `prisma/schema.prisma` — enum `ALL` + `@@index([channelId])` (+ 마이그레이션 SQL, Review Gate)
- `packages/shared/src/contracts/index.ts` — `notifLevel?: 'ALL' | 'MENTIONS' | 'NONE'`
- `apps/web/src/app/api/v1/channels/[channelId]/notification/route.ts` — zod 3값 + upsert 일반화
- `apps/web/src/lib/notification-settings.ts` — `Set` → `Map<id, 'ALL'|'NONE'>`, `hydrateLevels`, `isChannelAll`
- `apps/web/src/lib/notification-settings.test.ts` — 3-state 테스트
- `apps/web/src/app/api/v1/init/route.ts` — `mutedChannelIds` → `channelLevels`
- `apps/web/src/components/layout/AppShell.tsx` — `hydrateLevels` 호출 + `shouldNotifyMention`에 `level`
- `apps/web/src/lib/mention-toast.ts` + `.test.ts` — `shouldNotifyMention`에 `level` 인자
- `apps/api/src/socket/chat-handler.ts` — ALL 구독자 push fanout
- `apps/api/src/lib/push/all-fanout.ts` (신규) + `.test.ts` — 순수 합집합 헬퍼
- `apps/web/src/components/ui/NotifLevelMenuItems.tsx` — 채널 3옵션
- `apps/web/src/components/ui/ChannelNotifBellMenu.tsx` — 종 ALL 시각 상태

---

## Task 1: Prisma enum ALL + 인덱스 (Review Gate)

> ⚠️ **Review Gate**: 마이그레이션 적용은 오너 승인 후. 이 태스크는 스키마 + offline SQL까지만.

**Files:**
- Modify: `prisma/schema.prisma:22-25, 450-464`
- Create: `prisma/migrations/<ts>_channel_notif_all/migration.sql`

- [ ] **Step 1: enum + 인덱스 수정**

`prisma/schema.prisma`:
```prisma
enum ChannelNotifLevel {
  ALL
  MENTIONS
  NONE
}
```
`model ChannelNotificationSetting`의 `@@index([userId])` 아래에 추가:
```prisma
  @@index([channelId])
```

- [ ] **Step 2: prisma generate**

Run: `pnpm prisma generate`
Expected: 에러 없음.

- [ ] **Step 3: offline 마이그레이션 SQL 작성**

`prisma/migrations/<timestamp>_channel_notif_all/migration.sql` 생성(타임스탬프는 기존 마지막 마이그레이션보다 큰 값, dir 네이밍은 기존 `20260604120000_channel_notification_setting` 형식). 내용(수기 — `migrate diff`는 shadow DB 필요):
```sql
-- AlterEnum
ALTER TYPE "ChannelNotifLevel" ADD VALUE 'ALL';

-- CreateIndex
CREATE INDEX "channel_notification_settings_channel_id_idx" ON "channel_notification_settings"("channel_id");
```
> 주의: Postgres에서 `ALTER TYPE ... ADD VALUE`는 동일 트랜잭션 내 사용 불가. Prisma migrate deploy는 마이그레이션을 개별 트랜잭션으로 적용하므로 이 SQL은 안전(다른 마이그레이션과 분리). ESCALATION에 트랜잭션 주의 명시.

- [ ] **Step 4: ESCALATION 기록 + 커밋**

`ESCALATION.md`에 항목 추가(enum ADD VALUE + 인덱스, 데이터 손실 없음). 그 후:
```bash
git add prisma/schema.prisma prisma/migrations ESCALATION.md
git commit -m "feat(db): 채널 알림 ALL 레벨 enum + channelId 인덱스 (적용은 Review Gate)"
```

---

## Task 2: shared DTO + PUT 라우트 3값

**Files:**
- Modify: `packages/shared/src/contracts/index.ts:36`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/notification/route.ts`

- [ ] **Step 1: DTO 확장**

`packages/shared/src/contracts/index.ts`의 `notifLevel?: 'MENTIONS' | 'NONE';`를:
```ts
  notifLevel?: 'ALL' | 'MENTIONS' | 'NONE';
```

- [ ] **Step 2: 라우트 테스트에 ALL 케이스 추가**

`apps/web/src/app/api/v1/channels/[channelId]/notification/route.test.ts`의 마지막 `it` 뒤(닫는 `});` 앞)에 추가:
```ts
  it('ALL → upsert 호출', async () => {
    const res = await PUT(req({ level: 'ALL' }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { level: 'ALL' } });
    expect(mockPrisma.channelNotificationSetting.upsert).toHaveBeenCalledOnce();
    expect(mockPrisma.channelNotificationSetting.deleteMany).not.toHaveBeenCalled();
  });
```

- [ ] **Step 3: 실패 확인**

Run: `pnpm --filter @campfire/web test -- notification/route.test`
Expected: FAIL (zod가 'ALL' 거부 → 400, 또는 upsert 분기 안 탐).

- [ ] **Step 4: 라우트 수정**

`route.ts`에서 zod 스키마:
```ts
const BodySchema = z.object({ level: z.enum(['ALL', 'MENTIONS', 'NONE']) });
```
upsert/삭제 분기를 일반화:
```ts
  if (level === 'MENTIONS') {
    // 기본값 — 행 없음
    await prisma.channelNotificationSetting.deleteMany({ where: { userId, channelId } });
  } else {
    await prisma.channelNotificationSetting.upsert({
      where: { userId_channelId: { userId, channelId } },
      create: { userId, channelId, level },
      update: { level },
    });
  }
```

- [ ] **Step 5: 통과 확인 + 커밋**

Run: `pnpm --filter @campfire/web test -- notification/route.test` (8 통과) + `pnpm --filter @campfire/shared typecheck`
```bash
git add packages/shared/src/contracts/index.ts "apps/web/src/app/api/v1/channels/[channelId]/notification"
git commit -m "feat: 채널 알림 ALL 레벨 — DTO + PUT 라우트"
```

---

## Task 3: 클라 상태 3-state (Set→Map)

**Files:**
- Modify: `apps/web/src/lib/notification-settings.ts`
- Modify: `apps/web/src/lib/notification-settings.test.ts`

- [ ] **Step 1: 테스트 갱신**

`apps/web/src/lib/notification-settings.test.ts`를 아래로 교체(기존 `hydrateMutedIds`/병합 테스트를 3-state로 확장):
```ts
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isChannelMuted, isChannelAll, getChannelLevel, setChannelLevel,
  hydrateMutedChannels, hydrateLevels, _resetMutedForTests,
} from './notification-settings';

describe('notification-settings 3-state', () => {
  beforeEach(() => {
    _resetMutedForTests();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  it('hydrateLevels: ALL/NONE 권위 초기화, MENTIONS=없음', () => {
    hydrateLevels([{ channelId: 'a', level: 'ALL' }, { channelId: 'b', level: 'NONE' }]);
    expect(getChannelLevel('a')).toBe('ALL');
    expect(isChannelAll('a')).toBe(true);
    expect(getChannelLevel('b')).toBe('NONE');
    expect(isChannelMuted('b')).toBe(true);
    expect(getChannelLevel('c')).toBe('MENTIONS'); // 없음=기본
  });

  it('hydrateLevels 재호출은 권위적(이전 항목 제거)', () => {
    hydrateLevels([{ channelId: 'a', level: 'ALL' }]);
    hydrateLevels([{ channelId: 'b', level: 'NONE' }]);
    expect(getChannelLevel('a')).toBe('MENTIONS');
    expect(getChannelLevel('b')).toBe('NONE');
  });

  it('setChannelLevel: ALL/NONE set, MENTIONS는 제거 + PUT', () => {
    setChannelLevel('x', 'ALL');
    expect(getChannelLevel('x')).toBe('ALL');
    expect(fetch).toHaveBeenCalledWith('/api/v1/channels/x/notification',
      expect.objectContaining({ method: 'PUT' }));
    setChannelLevel('x', 'MENTIONS');
    expect(getChannelLevel('x')).toBe('MENTIONS');
  });

  it('hydrateMutedChannels 병합: ALL/NONE 반영, MENTIONS 제거, undefined 보존', () => {
    hydrateLevels([{ channelId: 'keep', level: 'ALL' }]); // 다른 클래스
    hydrateMutedChannels([
      { id: 'a', notifLevel: 'ALL' },
      { id: 'b', notifLevel: 'NONE' },
      { id: 'c', notifLevel: 'MENTIONS' },
      { id: 'd' },
    ]);
    expect(getChannelLevel('a')).toBe('ALL');
    expect(getChannelLevel('b')).toBe('NONE');
    expect(getChannelLevel('c')).toBe('MENTIONS');
    expect(getChannelLevel('d')).toBe('MENTIONS');
    expect(getChannelLevel('keep')).toBe('ALL'); // 병합이라 보존
  });

  it('마이그레이션: 기존 localStorage 음소거 → NONE PUT 후 키 제거', () => {
    localStorage.setItem('campfire:muted-channels', JSON.stringify(['old1']));
    hydrateLevels([]);
    expect(fetch).toHaveBeenCalledWith('/api/v1/channels/old1/notification',
      expect.objectContaining({ method: 'PUT' }));
    expect(isChannelMuted('old1')).toBe(true);
    expect(localStorage.getItem('campfire:muted-channels')).toBeNull();
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test -- notification-settings.test`
Expected: FAIL (`isChannelAll`/`hydrateLevels` 없음).

- [ ] **Step 3: 구현 교체**

먼저 파일 상단 `export type NotifLevel = 'MENTIONS' | 'NONE';`를:
```ts
export type NotifLevel = 'ALL' | 'MENTIONS' | 'NONE';
```
그리고 `apps/web/src/lib/notification-settings.ts`에서 `mutedChannels` 관련 부분을 아래로 교체(sound 부분·`putLevel`·`emitChanged`는 유지):
```ts
// 채널 알림 레벨(비-기본만 저장). 키 없음 = MENTIONS.
const channelLevels = new Map<string, 'ALL' | 'NONE'>();
let migrated = false;

function runLegacyMigration(): void {
  if (migrated) return;
  migrated = true;
  const raw = safeLocalStorage.getItem(LEGACY_MUTED_KEY);
  if (!raw) return;
  try {
    const ids = JSON.parse(raw) as string[];
    for (const id of ids) {
      if (channelLevels.get(id) !== 'NONE') { channelLevels.set(id, 'NONE'); putLevel(id, 'NONE'); }
    }
  } catch { /* 손상 무시 */ }
  safeLocalStorage.removeItem(LEGACY_MUTED_KEY);
}

/** 로드 시 전체(모든 클래스) 비-기본 레벨로 권위적 초기화. */
export function hydrateLevels(entries: Array<{ channelId: string; level: NotifLevel }>): void {
  channelLevels.clear();
  for (const e of entries) {
    if (e.level === 'ALL' || e.level === 'NONE') channelLevels.set(e.channelId, e.level);
  }
  runLegacyMigration();
  emitChanged();
}

/** 클래스별 채널 목록으로 레벨 병합(다른 클래스 항목 보존). */
export function hydrateMutedChannels(channels: Array<{ id: string; notifLevel?: NotifLevel }>): void {
  for (const ch of channels) {
    if (ch.notifLevel === 'ALL' || ch.notifLevel === 'NONE') channelLevels.set(ch.id, ch.notifLevel);
    else if (ch.notifLevel === 'MENTIONS') channelLevels.delete(ch.id);
  }
  emitChanged();
}

export function getChannelLevel(channelId: string): NotifLevel {
  return channelLevels.get(channelId) ?? 'MENTIONS';
}
export function isChannelMuted(channelId: string): boolean {
  return channelLevels.get(channelId) === 'NONE';
}
export function isChannelAll(channelId: string): boolean {
  return channelLevels.get(channelId) === 'ALL';
}

/** 레벨 설정 — 낙관적 + PUT + 이벤트. 변화 없으면 no-op. */
export function setChannelLevel(channelId: string, level: NotifLevel): void {
  if (getChannelLevel(channelId) === level) return;
  if (level === 'MENTIONS') channelLevels.delete(channelId);
  else channelLevels.set(channelId, level);
  putLevel(channelId, level);
  emitChanged();
}

/** 음소거 토글 — setChannelLevel 위임(NONE↔MENTIONS). */
export function toggleMuteChannel(channelId: string): boolean {
  const next: NotifLevel = isChannelMuted(channelId) ? 'MENTIONS' : 'NONE';
  setChannelLevel(channelId, next);
  return next === 'NONE';
}

export function _resetMutedForTests(): void {
  channelLevels.clear();
  migrated = false;
}
```
`putLevel`의 타입은 이미 `NotifLevel`. `hydrateMutedIds` export는 제거(아래 Task 4에서 호출부를 `hydrateLevels`로 교체).

- [ ] **Step 4: 통과 확인 + 커밋**

Run: `pnpm --filter @campfire/web test -- notification-settings.test` (5 통과)
```bash
git add apps/web/src/lib/notification-settings.ts apps/web/src/lib/notification-settings.test.ts
git commit -m "feat(web): 채널 알림 상태를 3-state(Map)로 일반화 + hydrateLevels"
```

---

## Task 4: init channelLevels + AppShell hydrate/gating

**Files:**
- Modify: `apps/web/src/app/api/v1/init/route.ts:101-107`
- Modify: `apps/web/src/components/layout/AppShell.tsx` (import, init .then, shouldNotifyMention 호출)

- [ ] **Step 1: init 응답 변경**

`init/route.ts`의 mutedRows 블록(101-107)을 교체:
```ts
  // 전체(모든 클래스) 비-기본 알림 레벨 — 클라 cross-class 게이팅용.
  const levelRows = await prisma.channelNotificationSetting.findMany({
    where: { userId: session.user.id, level: { in: ['ALL', 'NONE'] } },
    select: { channelId: true, level: true },
  });
  const channelLevels = levelRows.map((r) => ({ channelId: r.channelId, level: r.level }));

  const res = NextResponse.json({ data: { classes, channels, blockedUserIds, channelLevels } });
```

- [ ] **Step 2: AppShell import 교체**

`hydrateMutedIds` → `hydrateLevels`, `isChannelMuted` 대신 `getChannelLevel` 사용:
```ts
import { isChannelMuted, getChannelLevel, hydrateMutedChannels, hydrateLevels } from '@/lib/notification-settings';
```
(`isChannelMuted`가 다른 곳에서 안 쓰이면 제거. 사이드바/소비처는 별도 파일이라 AppShell에선 `getChannelLevel`만 필요할 수 있음 — typecheck로 확인 후 미사용 제거.)

- [ ] **Step 3: init .then 교체**

init `.then`의 destructure + hydrate 호출:
```ts
      .then((json: { data: { classes: EnrollmentDto[]; channels: ChannelDto[]; blockedUserIds?: string[]; channelLevels?: Array<{ channelId: string; level: 'ALL' | 'MENTIONS' | 'NONE' }> } }) => {
        const { classes: cls, channels: chs, blockedUserIds, channelLevels } = json.data;
        setClasses(cls);
        useBlockStore.getState().setBlockedUserIds(blockedUserIds ?? []);
        hydrateLevels(channelLevels ?? []);
```

- [ ] **Step 4: shouldNotifyMention 호출에 level 전달**

`handleNotification`의 `shouldNotifyMention({...})` 호출에서 `isMuted: isChannelMuted(payload.channelId)` 줄을:
```ts
        level: getChannelLevel(payload.channelId),
```
로 교체.

- [ ] **Step 5: typecheck + 커밋**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 통과(`hydrateMutedIds` 미사용 잔존 없도록 정리).
```bash
git add apps/web/src/app/api/v1/init/route.ts apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(web): init이 전체 채널 레벨 제공 + AppShell 레벨 게이팅"
```

---

## Task 5: shouldNotifyMention level 인자

**Files:**
- Modify: `apps/web/src/lib/mention-toast.ts:24-62`
- Modify: `apps/web/src/lib/mention-toast.test.ts`

- [ ] **Step 1: 테스트 추가**

`mention-toast.test.ts`의 `describe('shouldNotifyMention', ...)` 안에 추가:
```ts
  it('ALL 레벨: 멘션 아니어도 true', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['someone-else'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false, level: 'ALL',
    })).toBe(true);
  });
  it('ALL이어도 보고 있는 그 채널 + 포커스면 억제', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['x'] },
      currentUserId: 'me', activeChannelId: 'c1', isDnd: false, isActivelyViewing: true, level: 'ALL',
    })).toBe(false);
  });
  it('NONE 레벨: 멘션이어도 false', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false, level: 'NONE',
    })).toBe(false);
  });
```
기존 `isMuted` 테스트 2개(음소거 채널이면 멘션이어도 false / isMuted 미지정)는 `isMuted: true` → `level: 'NONE'`, `isMuted` 없음 → `level` 없음(기본 MENTIONS)으로 수정.

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test -- mention-toast.test`
Expected: FAIL (level 미지원).

- [ ] **Step 3: 구현**

`mention-toast.ts`의 `ShouldNotifyParams`에서 `isMuted?: boolean;`를 `level?: 'ALL' | 'MENTIONS' | 'NONE';`로 교체하고, 함수:
```ts
export function shouldNotifyMention({
  payload,
  currentUserId,
  activeChannelId,
  isDnd,
  isActivelyViewing = false,
  level = 'MENTIONS',
}: ShouldNotifyParams): boolean {
  if (isDnd) return false;
  if (level === 'NONE') return false;
  if (isActivelyViewing && payload.channelId === activeChannelId) return false;
  if (level === 'ALL') return true;
  return isMentionForUser(payload, currentUserId);
}
```

- [ ] **Step 4: 통과 확인 + 커밋**

Run: `pnpm --filter @campfire/web test -- mention-toast.test` + `pnpm --filter @campfire/web typecheck`
```bash
git add apps/web/src/lib/mention-toast.ts apps/web/src/lib/mention-toast.test.ts
git commit -m "feat(web): shouldNotifyMention에 ALL/NONE 레벨 분기"
```

---

## Task 6: 푸시 ALL fanout (서버)

**Files:**
- Create: `apps/api/src/lib/push/all-fanout.ts`
- Test: `apps/api/src/lib/push/all-fanout.test.ts`
- Modify: `apps/api/src/socket/chat-handler.ts:367-369`

- [ ] **Step 1: 순수 헬퍼 실패 테스트**

`apps/api/src/lib/push/all-fanout.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { mergeAllSubscribers } from './all-fanout.js';

describe('mergeAllSubscribers', () => {
  it('멘션 수신자에 ALL 구독자를 합집합(중복 제거)', () => {
    expect(mergeAllSubscribers(['a', 'b'], ['b', 'c']).sort()).toEqual(['a', 'b', 'c']);
  });
  it('ALL 구독자 없으면 멘션 수신자 그대로', () => {
    expect(mergeAllSubscribers(['a'], []).sort()).toEqual(['a']);
  });
  it('멘션 없고 ALL만 있으면 ALL 구독자', () => {
    expect(mergeAllSubscribers([], ['x', 'y']).sort()).toEqual(['x', 'y']);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/api test -- all-fanout`
Expected: FAIL.

- [ ] **Step 3: 헬퍼 구현**

`apps/api/src/lib/push/all-fanout.ts`:
```ts
/** 멘션 기반 푸시 수신자에 채널 ALL-구독자를 합집합(중복 제거). */
export function mergeAllSubscribers(mentionRecipientIds: string[], allSubscriberIds: string[]): string[] {
  return Array.from(new Set([...mentionRecipientIds, ...allSubscriberIds]));
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/api test -- all-fanout` (3 통과)

- [ ] **Step 5: chat-handler 배선**

`apps/api/src/socket/chat-handler.ts` 상단 import에 추가:
```ts
import { mergeAllSubscribers } from '../lib/push/all-fanout.js';
```
`pushRecipientIds` 정의(367-369)를 교체:
```ts
      // 이 채널을 '전체(ALL)'로 설정한 구독자 — 멘션 없어도 푸시(발신자 제외). @전체 fanout과 동일 패턴.
      const allSubRows = await prisma.channelNotificationSetting.findMany({
        where: { channelId: parsed.data.channelId, level: 'ALL', userId: { not: socket.user.id } },
        select: { userId: true },
      });
      const mentionRecipientIds = Array.from(
        new Set([...groupMentionedIds, ...userMentionedIds, ...allMentionedIds, ...dmRecipientIds]),
      );
      const pushRecipientIds = mergeAllSubscribers(mentionRecipientIds, allSubRows.map((r) => r.userId));
```
이후 차단 필터·NONE 필터·sendPushToUsers는 그대로(ALL 구독자는 NONE이 아니라 통과, 차단/발신자 이미 제외).

- [ ] **Step 6: typecheck + 커밋**

Run: `pnpm --filter @campfire/api typecheck`
```bash
git add apps/api/src/lib/push/all-fanout.ts apps/api/src/lib/push/all-fanout.test.ts apps/api/src/socket/chat-handler.ts
git commit -m "feat(api): 채널 ALL 구독자에게 매 메시지 푸시 fanout"
```

---

## Task 7: UI 3옵션 + 종 ALL 상태

**Files:**
- Modify: `apps/web/src/components/ui/NotifLevelMenuItems.tsx`
- Modify: `apps/web/src/components/ui/ChannelNotifBellMenu.tsx`
- Modify: `apps/web/src/components/ui/ChannelKebabMenu.test.tsx` (3옵션 검증)

- [ ] **Step 1: NotifLevelMenuItems에 ALL 옵션(채널만)**

`NotifLevelMenuItems.tsx`의 `options` 함수 교체(채널은 ALL/MENTIONS/NONE 3개, DM은 2개):
```ts
import { Bell, BellOff, BellRing, Check } from 'lucide-react';

function options(variant: 'channel' | 'dm'): Array<{ value: NotifLevel; label: string; desc: string; icon: typeof Bell }> {
  if (variant === 'dm') {
    return [
      { value: 'MENTIONS', label: '알림 받기', desc: '모든 메시지 알림', icon: Bell },
      { value: 'NONE', label: '알림 끄기', desc: '데스크톱·푸시·소리 끔', icon: BellOff },
    ];
  }
  return [
    { value: 'ALL', label: '전체 메시지', desc: '모든 새 메시지 알림', icon: BellRing },
    { value: 'MENTIONS', label: '멘션만', desc: '나를 멘션할 때만 알림', icon: Bell },
    { value: 'NONE', label: '알림 끄기', desc: '데스크톱·푸시·소리 끔', icon: BellOff },
  ];
}
```
(나머지 렌더 로직 — `OPTIONS.map` → `options(variant).map` — 동일.)

- [ ] **Step 2: 종 아이콘 ALL 상태**

`ChannelNotifBellMenu.tsx`에서 `const muted = level === 'NONE';` 아래에 `const all = level === 'ALL';` 추가하고 버튼 아이콘/색을 3-state로:
```tsx
import { Bell, BellOff, BellRing } from 'lucide-react';
// ...
          className={`rounded-lg p-2.5 md:p-1.5 transition-colors ${muted ? 'text-red-400' : all ? 'text-indigo-400' : 'text-zinc-500 hover:text-zinc-300'} disabled:opacity-40`}
// ...
          {muted ? <BellOff size={16} /> : all ? <BellRing size={16} /> : <Bell size={16} />}
```

- [ ] **Step 3: 케밥 테스트 갱신**

`ChannelKebabMenu.test.tsx`의 알림 레벨 테스트에 "전체 메시지" 노출 확인 추가(기존 `it('알림 레벨 선택지 노출...')` 내부):
```ts
    expect(screen.getByText('전체 메시지')).toBeInTheDocument();
```

- [ ] **Step 4: typecheck + 테스트 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test -- ChannelKebabMenu`
```bash
git add apps/web/src/components/ui/NotifLevelMenuItems.tsx apps/web/src/components/ui/ChannelNotifBellMenu.tsx apps/web/src/components/ui/ChannelKebabMenu.test.tsx
git commit -m "feat(web): 알림 메뉴 전체 메시지 옵션 + 종 ALL 상태(채널만, DM 2옵션)"
```

---

## Task 8: 전체 검증

- [ ] **Step 1: verify**

Run: `pnpm typecheck && pnpm lint`
Expected: typecheck 0, lint 0 error.

- [ ] **Step 2: 변경 도메인 테스트**

Run:
```
pnpm --filter @campfire/api test -- all-fanout mute-filter
pnpm --filter @campfire/web exec vitest run src/lib/notification-settings.test.ts src/lib/mention-toast.test.ts src/components/ui/ChannelKebabMenu.test.tsx "src/app/api/v1/channels/[channelId]/notification/route.test.ts"
```
Expected: 전부 통과.

- [ ] **Step 3: 회귀 점검(코드 리뷰)**

- MENTIONS(기본)·NONE 동작 불변(ALL만 신규) 확인.
- DM 메뉴 2옵션(ALL 미노출) 확인.
- 푸시: ALL 구독자 union이 차단/발신자/NONE 제외 후 발송, 멘션 경로 불변.

---

## 실행 후 배포 메모
- 마이그레이션(enum ADD VALUE + 인덱스) = **Review Gate**. deploy.sh가 `migrate deploy`로 적용하나, `ADD VALUE`는 별도 트랜잭션이라 안전. 오너 승인 후 코드와 함께 배포.
- prod 실증: 멀티클래스 계정으로 채널 ALL 설정 → 비멘션 메시지에 데스크톱 토스트 + init 재로드 시 ALL 유지.
