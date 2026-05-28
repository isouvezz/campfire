# 강의 학습자 호출(미참여 수강생 DM) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 강의 룸 모더레이터가 버튼 한 번으로 미참여 STUDENT에게 호출자 명의 DM("수업 시작합니다 오세요!")을 일괄 발송한다.

**Architecture:** `apps/api` 소켓 서버에 신규 이벤트 `lecture:call-absent`를 추가(오너 승인됨, Review Gate). 서버가 [권한 검증 → LiveKit 룸 참가자 조회 → 미참여 STUDENT 계산 → 각자 DM 보장 + 메시지 생성 + 실시간 emit]을 일괄 처리해 클라 레이트리밋(10초/30개)을 우회한다. 웹은 강의 룸 모더레이터 UI에 버튼 + 다이얼로그.

**Tech Stack:** Socket.io(apps/api), Prisma, LiveKit RoomServiceClient, React/Tailwind(apps/web), vitest.

**Spec:** `docs/superpowers/specs/2026-05-28-lecture-call-absent-design.md`

---

## 파일 구조

- **Create** `apps/api/src/socket/lecture-call-lib.ts` — 순수 함수(`computeAbsentStudentIds`, `sanitizeCallMessage`, `buildDmChannelName`, 기본 문구 상수).
- **Create** `apps/api/src/socket/lecture-call-lib.test.ts` — 위 단위테스트.
- **Create** `apps/api/src/socket/lecture-call-handler.ts` — `registerLectureCallHandler(io, socket)` 소켓 핸들러.
- **Modify** `apps/api/src/server.ts` — 핸들러 등록(다른 register* 옆).
- **Modify** `apps/web/src/features/video/components/VideoRoom.tsx` — "학습자 호출" 버튼 + 호출 다이얼로그 + 소켓 emit.

`socket.user`는 `{ id, name, email, role }`이고 `role`은 **글로벌 role**이다. 클래스 권한은 enrollment에서 조회한다.

---

## Task 1: 순수 함수 (TDD)

**Files:**
- Create: `apps/api/src/socket/lecture-call-lib.ts`
- Test: `apps/api/src/socket/lecture-call-lib.test.ts`

- [ ] **Step 1: 실패 테스트 작성** (`lecture-call-lib.test.ts`)

```ts
import { describe, it, expect } from 'vitest';
import {
  LECTURE_CALL_DEFAULT_MESSAGE,
  computeAbsentStudentIds,
  sanitizeCallMessage,
  buildDmChannelName,
} from './lecture-call-lib';

describe('computeAbsentStudentIds', () => {
  it('전원 미접속이면 전체 반환', () => {
    expect(computeAbsentStudentIds(['a', 'b'], new Set())).toEqual(['a', 'b']);
  });
  it('일부 접속 시 미접속만', () => {
    expect(computeAbsentStudentIds(['a', 'b', 'c'], new Set(['b']))).toEqual(['a', 'c']);
  });
  it('전원 접속이면 빈 배열', () => {
    expect(computeAbsentStudentIds(['a', 'b'], new Set(['a', 'b']))).toEqual([]);
  });
  it('학생 0명이면 빈 배열', () => {
    expect(computeAbsentStudentIds([], new Set(['x']))).toEqual([]);
  });
});

describe('sanitizeCallMessage', () => {
  it('빈 값/공백이면 기본 문구', () => {
    expect(sanitizeCallMessage('   ')).toBe(LECTURE_CALL_DEFAULT_MESSAGE);
    expect(sanitizeCallMessage(undefined)).toBe(LECTURE_CALL_DEFAULT_MESSAGE);
  });
  it('trim 적용', () => {
    expect(sanitizeCallMessage('  안녕  ')).toBe('안녕');
  });
  it('상한 초과 시 잘림', () => {
    expect(sanitizeCallMessage('a'.repeat(600)).length).toBe(500);
  });
});

describe('buildDmChannelName', () => {
  it('정렬된 dm:a:b', () => {
    expect(buildDmChannelName('b', 'a')).toBe('dm:a:b');
    expect(buildDmChannelName('a', 'b')).toBe('dm:a:b');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/api test lecture-call-lib`
Expected: FAIL (모듈 없음).

- [ ] **Step 3: 구현** (`lecture-call-lib.ts`)

```ts
/** 호출 DM 기본 문구. */
export const LECTURE_CALL_DEFAULT_MESSAGE = '수업이 곧 시작됩니다. 강의실로 들어와 주세요! 🔔';

/** 호출 메시지 최대 길이. */
const MAX_CALL_MESSAGE_LENGTH = 500;

/** 학생 id 중 현재 룸에 없는(미접속) id만 순서 보존하여 반환. */
export function computeAbsentStudentIds(studentIds: string[], presentIds: Set<string>): string[] {
  return studentIds.filter((id) => !presentIds.has(id));
}

/** 입력 메시지 정제: trim, 빈 값이면 기본 문구, 길이 상한 적용. */
export function sanitizeCallMessage(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (trimmed.length === 0) return LECTURE_CALL_DEFAULT_MESSAGE;
  return trimmed.slice(0, MAX_CALL_MESSAGE_LENGTH);
}

/** DM 채널 canonical 이름(dm:{min}:{max}). apps/web .../dm/_lib.ts buildDmChannelName과 동일 규칙. */
export function buildDmChannelName(userIdA: string, userIdB: string): string {
  const [first, second] = [userIdA, userIdB].sort();
  return `dm:${first}:${second}`;
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/api test lecture-call-lib`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/socket/lecture-call-lib.ts apps/api/src/socket/lecture-call-lib.test.ts
git commit -m "feat(video): 학습자 호출 순수 함수(대상 계산·메시지 정제·DM 이름)"
```

---

## Task 2: 소켓 핸들러 + 등록 (Review Gate — 오너 승인됨)

**Files:**
- Create: `apps/api/src/socket/lecture-call-handler.ts`
- Modify: `apps/api/src/server.ts`

DB·LiveKit·소켓 의존이라 단위테스트 대신 typecheck + 런타임 검증(Task 4). 먼저 `chat-handler.ts`(특히 broadcastPayload 356–366, message.create 307–317), `voice-participant-sync.ts`(RoomServiceClient), `dm/route.ts`(DM find-or-create)를 정독한다.

- [ ] **Step 1: 핸들러 작성** (`lecture-call-handler.ts`)

```ts
import { RoomServiceClient } from 'livekit-server-sdk';
import { isLectureModerator } from '@campfire/shared';
import { prisma } from '../lib/prisma.js';
import { rateLimit } from './rate-limit.js';
import { computeAbsentStudentIds, sanitizeCallMessage, buildDmChannelName } from './lecture-call-lib.js';
import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';

interface CallAbsentPayload { classId?: string; message?: string }

/** 현재 강의 룸(class-{classId}) 접속자 identity(=userId) Set. 룸 없으면 빈 Set. */
async function getPresentUserIds(classId: string): Promise<Set<string>> {
  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];
  const url = process.env['LIVEKIT_URL'] || process.env['LIVEKIT_HOST'];
  if (!apiKey || !apiSecret || !url) return new Set();
  const svc = new RoomServiceClient(url.replace(/^ws/, 'http'), apiKey, apiSecret);
  try {
    const participants = await svc.listParticipants(`class-${classId}`);
    return new Set(participants.map((p) => p.identity));
  } catch {
    return new Set(); // 룸 미생성 등 → 전원 미접속 취급
  }
}

/** 호출자↔학생 DM 채널 보장(없으면 생성). channelId 반환. */
async function ensureDmChannel(callerId: string, studentId: string, classId: string): Promise<string> {
  const dmName = buildDmChannelName(callerId, studentId);
  let channel = await prisma.channel.findFirst({ where: { type: 'DM', name: dmName }, select: { id: true } });
  if (channel) return channel.id;
  try {
    channel = await prisma.channel.create({
      data: {
        name: dmName, type: 'DM', classId, isPrivate: true, allowManagerBypass: false,
        members: { create: [{ userId: callerId }, { userId: studentId }] },
      },
      select: { id: true },
    });
    return channel.id;
  } catch {
    const existing = await prisma.channel.findFirst({ where: { type: 'DM', name: dmName }, select: { id: true } });
    if (!existing) throw new Error('DM 채널 생성 실패');
    return existing.id;
  }
}

export function registerLectureCallHandler(io: Server, socket: AuthenticatedSocket): void {
  socket.on('lecture:call-absent', async (payload: CallAbsentPayload, ack?: (r: unknown) => void) => {
    const classId = payload?.classId;
    if (!classId || typeof classId !== 'string') { ack?.({ ok: false, error: 'classId 필요' }); return; }

    // 권한: 클래스 enrollment role 기준 강의 모더레이터 또는 글로벌 ADMIN
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: socket.user.id, classId } },
      select: { role: true },
    });
    const isAdmin = socket.user.role === 'ADMIN';
    if (!isAdmin && !isLectureModerator(enrollment?.role)) { ack?.({ ok: false, error: '권한 없음' }); return; }

    // 클래스당 30초 쿨다운(token bucket: 30초에 1개)
    if (!rateLimit(`lecture-call:${classId}`, 1, 30_000)) {
      ack?.({ ok: false, error: '잠시 후 다시 시도해 주세요' }); return;
    }

    try {
      const presentIds = await getPresentUserIds(classId);
      const students = await prisma.enrollment.findMany({
        where: { classId, role: 'STUDENT' }, select: { userId: true },
      });
      const absentIds = computeAbsentStudentIds(students.map((s) => s.userId), presentIds);
      if (absentIds.length === 0) { ack?.({ ok: true, sentCount: 0 }); return; }

      const content = sanitizeCallMessage(payload?.message);
      const caller = await prisma.user.findUnique({ where: { id: socket.user.id }, select: { avatarUrl: true } });

      let sentCount = 0;
      for (const studentId of absentIds) {
        try {
          const channelId = await ensureDmChannel(socket.user.id, studentId, classId);
          const message = await prisma.message.create({
            data: { channelId, userId: socket.user.id, content },
            select: { id: true, createdAt: true },
          });
          const broadcastPayload = {
            id: message.id, channelId, userId: socket.user.id, userName: socket.user.name,
            userAvatarUrl: caller?.avatarUrl ?? null, userRole: enrollment?.role ?? null,
            content, createdAt: message.createdAt.toISOString(),
            attachments: [] as { id: string; fileName: string; fileSize: number; mimeType: string; url: string }[],
          };
          // 수신자 실시간: DM 목록 갱신 + 채널 룸 join + 메시지 전달 (기존 dm:created/chat:message:received 흐름)
          io.to(`user:${studentId}`).emit('dm:created', { channelId });
          io.in(`user:${studentId}`).socketsJoin(`channel:${channelId}`);
          io.to(`channel:${channelId}`).emit('chat:message:received', broadcastPayload);
          sentCount += 1;
        } catch (err) {
          console.error('[lecture:call-absent] 개별 발송 실패', studentId, err);
        }
      }
      ack?.({ ok: true, sentCount });
    } catch (err) {
      console.error('[lecture:call-absent] 실패', err);
      ack?.({ ok: false, error: '호출 처리 중 오류' });
    }
  });
}
```

- [ ] **Step 2: server.ts에 등록**

`apps/api/src/server.ts`의 register* 호출부(현 166–170행 근처)에 추가:
```ts
import { registerLectureCallHandler } from './socket/lecture-call-handler.js';
// ... io.on('connection') 안, 다른 register* 옆:
registerLectureCallHandler(io, authedSocket);
```
(import는 파일 상단 다른 socket 핸들러 import 옆에.)

- [ ] **Step 3: typecheck**

Run: `pnpm --filter @campfire/api typecheck`
Expected: exit 0. (`AuthenticatedSocket`·`prisma`·`rateLimit`·`isLectureModerator` import 경로가 기존 핸들러와 일치하는지 확인 — chat-handler.ts의 import 스타일 따름.)

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/socket/lecture-call-handler.ts apps/api/src/server.ts
git commit -m "feat(video): 학습자 호출 소켓 핸들러 lecture:call-absent (오너 승인 Review Gate)"
```

---

## Task 3: 웹 UI — 호출 버튼 + 다이얼로그

**Files:**
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx`

먼저 VideoRoom에서 (a) 소켓 접근 방법(prop `socket` 또는 `useSocket()`), (b) 참가자/미참여 멤버 목록을 어떻게 갖고 있는지(ParticipantsPanel가 present/absent 계산), (c) `classId`·`isModerator`(=`!!showRecording`)·`toast` 사용처를 확인한다.

- [ ] **Step 1: 호출 다이얼로그 상태 + 발송 함수 추가**

VideoRoom 컴포넌트 내부(muteAll 등 모더레이터 함수들 근처)에 추가. `socket`은 VideoRoom이 이미 보유한 소켓 참조 사용(없으면 `import { useSocket } from '@/features/chat/hooks/useSocket'` 후 `const { socket } = useSocket();`). `absentStudentCount`는 VideoRoom이 이미 계산하는 미참여 멤버 목록에서 STUDENT 역할 수로 산출(ParticipantsPanel에 전달되는 absent 데이터 재사용):

```tsx
const [callDialogOpen, setCallDialogOpen] = useState(false);
const [callMessage, setCallMessage] = useState('수업이 곧 시작됩니다. 강의실로 들어와 주세요! 🔔');
const [callSending, setCallSending] = useState(false);

function sendLectureCall() {
  if (!classId || !socket || callSending) return;
  setCallSending(true);
  socket.emit('lecture:call-absent', { classId, message: callMessage }, (res: { ok?: boolean; sentCount?: number; error?: string } | undefined) => {
    setCallSending(false);
    setCallDialogOpen(false);
    if (res?.ok) {
      toast(res.sentCount && res.sentCount > 0 ? `${res.sentCount}명에게 호출을 보냈습니다` : '호출할 대상이 없습니다', res.sentCount ? 'success' : 'error');
    } else {
      toast(res?.error ?? '호출 실패', 'error');
    }
  });
}
```

- [ ] **Step 2: MoreActionsMenu 모더레이터 블록에 버튼 추가**

`{isModerator && (<>...전체 음소거...모두 퇴장...</>)}` 블록(현 773–791행) 안, 음소거/퇴장 옆에 "학습자 호출" 항목 추가:
```tsx
                <MenuItem
                  icon={<Bell size={14} className="text-blue-400" />}
                  label="학습자 호출"
                  onClick={handle(() => setCallDialogOpen(true))}
                />
```
(`Bell`은 lucide-react import에 추가.)

- [ ] **Step 3: 호출 다이얼로그 렌더**

VideoRoom return의 모달/다이얼로그 영역(기존 `confirmState` 다이얼로그 근처)에 추가:
```tsx
{callDialogOpen && (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => !callSending && setCallDialogOpen(false)}>
    <div className="w-full max-w-md rounded-xl border border-[#232428] bg-[#313338] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
      <h3 className="text-sm font-semibold text-white">학습자 호출</h3>
      <p className="mt-1 text-xs text-zinc-400">강의에 아직 들어오지 않은 수강생에게 DM으로 호출 메시지를 보냅니다.</p>
      <textarea
        value={callMessage}
        onChange={(e) => setCallMessage(e.target.value)}
        rows={3}
        maxLength={500}
        className="mt-3 w-full resize-none rounded-lg border border-[#232428] bg-[#1e1f22] p-2.5 text-sm text-zinc-200 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500"
      />
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={() => setCallDialogOpen(false)} disabled={callSending} className="rounded-lg px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-700 disabled:opacity-50">취소</button>
        <button type="button" onClick={sendLectureCall} disabled={callSending} className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50">{callSending ? '발송 중…' : '발송'}</button>
      </div>
    </div>
  </div>
)}
```

- [ ] **Step 4: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/video/components/VideoRoom.tsx`
Expected: exit 0, lint 출력 없음. (socket 참조·toast·classId·isModerator가 실제 스코프에 있는지 확인하고, 없으면 해당 prop/hook을 연결.)

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/video/components/VideoRoom.tsx
git commit -m "feat(video): 강의 룸 학습자 호출 버튼·다이얼로그"
```

---

## Task 4: 전체 검증

**Files:** 없음.

- [ ] **Step 1: 전체 verify**

Run: `pnpm --filter @campfire/api test lecture-call-lib && pnpm --filter @campfire/api typecheck && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 테스트 통과, typecheck 0, lint 0 errors.

- [ ] **Step 2: 런타임 검증 (배포 후, chrome-devtools)**

1. 모더레이터(매니저/강사) 계정으로 강의 룸 입장 → MoreActionsMenu "학습자 호출" 노출.
2. 미참여 수강생 계정(예: 장리아) 로그아웃/미입장 상태에서, 모더레이터가 호출 발송 → "N명에게 호출을 보냈습니다" 토스트.
3. 미참여 수강생 계정 화면에서 호출자 명의 DM 수신(사이드바 DM 등장 + unread + 메시지 본문 확인).
4. 이미 강의에 들어온 사람·STUDENT 아닌 역할은 미수신.
5. 즉시 재호출 시 30초 쿨다운 에러 토스트.
6. 비모더레이터(수강생) 계정: 버튼 미노출.

---

## 자체 점검 결과

- **Spec 커버리지**: 대상=미참여 STUDENT(Task1 computeAbsentStudentIds + Task2 listParticipants/STUDENT 쿼리), 발신자=호출자(Task2 message.userId=caller), 문구 기본+수정(Task1 sanitize + Task3 textarea), 권한=강의모더레이터+ADMIN(Task2 게이트 + Task3 isModerator 노출), 쿨다운 30초(Task2 rateLimit), 실시간 전달(Task2 dm:created/chat:message:received). 전부 매핑.
- **타입 일관성**: `lecture:call-absent` payload `{classId, message}` (Task2 핸들러 ↔ Task3 emit 일치), ack `{ok, sentCount, error}` 일치. `buildDmChannelName`/`computeAbsentStudentIds`/`sanitizeCallMessage`(Task1) ↔ Task2 사용 일치.
- **Review Gate**: Task2가 신규 소켓 이벤트(오너 승인됨) — 별도 핸들러 파일로 격리, 기존 room/event 의미 불변.
- **불확실 지점(구현 시 확인)**: VideoRoom의 소켓 접근 방식(prop vs useSocket)·미참여 STUDENT count 출처 — Task3 Step1/4에서 확인 후 연결.
- **Placeholder**: 없음.
