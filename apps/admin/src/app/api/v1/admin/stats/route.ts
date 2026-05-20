import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  // KST 자정 기준 — 컨테이너는 UTC라 단순 setHours(0,...)은 UTC 자정이 됨.
  // KST 00:00은 UTC 15:00 (-9h). 즉 KST today를 구하려면 +9h 후 자정으로 truncate, 다시 -9h.
  const nowKst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  nowKst.setUTCHours(0, 0, 0, 0);
  const today = new Date(nowKst.getTime() - 9 * 60 * 60 * 1000);

  const [
    userCount,
    classCount,
    channelCount,
    messageCount,
    todayMessages,
    instructorCount,
    assistantCount,
    managerCount,
    mentorCount,
    studentCount,
  ] = await Promise.all([
    prisma.user.count({ where: { globalRole: { not: 'BOT' } } }),
    prisma.class.count(),
    prisma.channel.count(),
    prisma.message.count({ where: { deletedAt: null } }),
    prisma.message.count({ where: { deletedAt: null, createdAt: { gte: today } } }),
    prisma.enrollment.count({ where: { role: 'INSTRUCTOR' } }),
    prisma.enrollment.count({ where: { role: 'ASSISTANT' } }),
    prisma.enrollment.count({ where: { role: 'MANAGER' } }),
    prisma.enrollment.count({ where: { role: 'MENTOR' } }),
    prisma.enrollment.count({ where: { role: 'STUDENT' } }),
  ]);

  // Fetch active connections from API server Prometheus metrics
  let activeConnections = 0;
  try {
    const apiHost = process.env['LIVEKIT_HOST']?.replace('http://livekit:7880', '') || '';
    const metricsUrl = apiHost ? `http://api:3001/metrics` : 'http://localhost:3001/metrics';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    const metricsRes = await fetch(metricsUrl, { signal: controller.signal }).catch(() => null);
    clearTimeout(timeout);
    if (metricsRes?.ok) {
      const text = await metricsRes.text();
      const match = text.match(/campfire_socket_connections_current\s+(\d+)/);
      if (match) activeConnections = parseInt(match[1]!, 10);
    }
  } catch { /* ignore */ }

  return NextResponse.json({
    data: {
      userCount,
      instructorCount,
      assistantCount,
      managerCount,
      mentorCount,
      studentCount,
      classCount,
      channelCount,
      messageCount,
      todayMessages,
      activeConnections,
    },
  });
});
