import { NextResponse } from 'next/server';
import {
  activeClassesWhere,
  kstStartOfToday,
  messageCountWhere,
  realUsersWhere,
} from '@campfire/shared';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const today = kstStartOfToday();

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
    prisma.user.count({ where: realUsersWhere() }),
    prisma.class.count({ where: activeClassesWhere() }),
    prisma.channel.count(),
    prisma.message.count({ where: messageCountWhere() }),
    prisma.message.count({ where: messageCountWhere({ createdAt: { gte: today } }) }),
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
