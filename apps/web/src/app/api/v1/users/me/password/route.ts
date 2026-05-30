import { NextResponse } from 'next/server';
import { compare, hash } from 'bcryptjs';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { issueSessionCookie } from '@/lib/session-cookie';

const MIN_PASSWORD_LENGTH = 8;

export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { currentPassword?: string; newPassword?: string };
  if (!body.currentPassword || !body.newPassword) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: '현재 비밀번호와 새 비밀번호를 모두 입력해 주세요' } },
      { status: 400 },
    );
  }

  if (body.newPassword.length < MIN_PASSWORD_LENGTH) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: `새 비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다` } },
      { status: 400 },
    );
  }

  if (body.currentPassword === body.newPassword) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: '새 비밀번호는 현재 비밀번호와 달라야 합니다' } },
      { status: 400 },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, passwordHash: true },
  });

  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User not found' } }, { status: 404 });
  }

  if (!user.passwordHash) {
    // 외부(SSO) 전용 계정 — 자체 비밀번호가 없어 비밀번호 변경 불가.
    return NextResponse.json(
      { error: { code: 'NO_PASSWORD', message: 'SSO 계정은 비밀번호를 변경할 수 없습니다' } },
      { status: 400 },
    );
  }

  const ok = await compare(body.currentPassword, user.passwordHash);
  if (!ok) {
    return NextResponse.json(
      { error: { code: 'INVALID_PASSWORD', message: '현재 비밀번호가 일치하지 않습니다' } },
      { status: 400 },
    );
  }

  const newHash = await hash(body.newPassword, 12);
  // sessionVersion +1 → 발급 시점 버전이 다른 기존 세션(다른 기기 등)을 모두 무효화(M1).
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: newHash, sessionVersion: { increment: 1 } },
    select: { name: true, globalRole: true, sessionVersion: true },
  });

  // 변경을 수행한 현재 세션은 새 버전 쿠키로 재발급해 유지(다른 세션만 폐기).
  await issueSessionCookie({
    id: user.id,
    name: updated.name,
    email: user.email,
    role: updated.globalRole,
    sessionVersion: updated.sessionVersion,
  });

  await logAudit({
    userId: user.id,
    action: 'user.change_password',
    target: user.id,
    details: { email: user.email, self: true },
  });

  return NextResponse.json({ data: { ok: true } });
});
