import { prisma } from './prisma';

export async function logAudit(params: {
  userId?: string;
  action: string;
  target?: string;
  details?: Record<string, unknown>;
}) {
  await prisma.auditLog.create({
    data: {
      userId: params.userId ?? null,
      action: params.action,
      target: params.target ?? null,
      details: (params.details ?? {}) as Record<string, string | number | boolean>,
    },
  }).catch(() => {}); // 감사 로그 실패가 메인 로직을 방해하지 않도록
}
