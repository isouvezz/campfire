import { RoomServiceClient } from 'livekit-server-sdk';
import { isLectureModerator } from '@campfire/shared';
import { prisma } from '../lib/prisma.js';
import { rateLimit } from './rate-limit.js';
import { computeAbsentStudentIds, sanitizeCallMessage, buildDmChannelName, parseUserId } from './lecture-call-lib.js';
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
    // viewer identity(userId:viewer-{nonce})를 원본 userId로 정규화 — viewer 시청자가 false-absent로 잡히지 않도록.
    return new Set(participants.map((p) => parseUserId(p.identity)));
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
      if (absentIds.length === 0) { ack?.({ ok: true, sentCount: 0, failCount: 0 }); return; }

      // 정제된 문구 뒤에 강의 입장 링크 append — MarkdownContent가 클릭 가능한 링크로 렌더(새 탭).
      const content = `${sanitizeCallMessage(payload?.message)}\n\n[강의 입장하기](/c/${classId}/video)`;
      const caller = await prisma.user.findUnique({ where: { id: socket.user.id }, select: { avatarUrl: true } });

      let sentCount = 0;
      let failCount = 0;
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
          // dm:created를 먼저 보내 클라이언트의 DM 목록 갱신·재join을 유도. socketsJoin은 어댑터 전파 타이밍이
          // 아래 emit과 순서 보장되지 않으므로, 실시간 메시지를 놓쳐도 dm:created로 DM이 보이는 게 안전망.
          io.to(`user:${studentId}`).emit('dm:created', { channelId });
          io.in(`user:${studentId}`).socketsJoin(`channel:${channelId}`);
          // socket.to(): 호출자 본인 소켓 제외 — 기존 DM에 자동 join돼 있어 io.to면 phantom unread·자기알림 발생.
          socket.to(`channel:${channelId}`).emit('chat:message:received', broadcastPayload);
          sentCount += 1;
        } catch (err) {
          console.error('[lecture:call-absent] 개별 발송 실패', studentId, err);
          failCount += 1;
        }
      }
      ack?.({ ok: true, sentCount, failCount });
    } catch (err) {
      console.error('[lecture:call-absent] 실패', err);
      ack?.({ ok: false, error: '호출 처리 중 오류' });
    }
  });
}
