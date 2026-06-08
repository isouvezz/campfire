import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { LAST_CLASS_COOKIE, pickEntryClassId } from '@/lib/last-class';
import { entryRedirectPath } from './_lib';

/**
 * 앱 진입점 — 마지막 방문 클래스(쿠키)가 현재 수강 목록에 있으면 그 클래스, 없으면 첫 클래스의 첫 채널로.
 * (인증 가드는 (app)/layout.tsx가 처리하므로 여기 도달 시 세션 존재가 보장되나 방어적으로 확인.)
 * 과거엔 루트 `/`가 이 역할을 했으나, `/`는 공개 랜딩이 되어 진입 로직이 이 `/c`로 이전됨.
 * 마지막 방문 클래스 쿠키는 미들웨어가 `/c/{classId}/*` 진입 시 세팅한다.
 */
export default async function AppEntry() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  // 수강 목록(첫 클래스 폴백 위해 class.createdAt asc로 정렬 유지).
  const enrollments = await prisma.enrollment.findMany({
    where: { userId: session.user.id },
    orderBy: { class: { createdAt: 'asc' } },
    select: { classId: true },
  });

  if (enrollments.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-code-bg text-muted-foreground">
        등록된 클래스가 없습니다. 관리자에게 문의하세요.
      </div>
    );
  }

  const cookieClassId = (await cookies()).get(LAST_CLASS_COOKIE)?.value;
  // 쿠키 클래스가 수강 목록에 있으면 복귀, 아니면(탈퇴·삭제·최초접속) 첫 클래스. length>0이라 non-null.
  const targetClassId = pickEntryClassId(cookieClassId, enrollments.map((e) => e.classId))!;

  // 음성(VOICE)·DM이 아닌 텍스트성 채널 중 position 최소 채널로 이동 (음성 채널 착지 방지).
  const firstChannel = await prisma.channel.findFirst({
    where: { classId: targetClassId, type: { in: ['TEXT', 'ANNOUNCEMENT'] } },
    orderBy: { position: 'asc' },
    select: { id: true },
  });

  redirect(entryRedirectPath(targetClassId, firstChannel?.id));
}
