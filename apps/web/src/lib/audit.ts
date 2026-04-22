import { prisma } from './prisma';

export async function logAudit(params: {
  userId?: string;
  action: string;
  target?: string;
  details?: Record<string, unknown>;
}) {
  await prisma.auditLog.create({
    data: {
      userId: params.userId,
      action: params.action,
      target: params.target,
      details: params.details ? JSON.parse(JSON.stringify(params.details)) : undefined,
    },
  }).catch(console.error); // 감사 로그 실패가 메인 로직을 방해하지 않도록
}
