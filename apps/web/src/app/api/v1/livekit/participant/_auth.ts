import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function requireInstructor(classId: string) {
  const session = await auth();
  if (!session?.user) {
    return { error: NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 }) };
  }
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  const isAdmin = session.user.role === 'ADMIN';
  const isInstructor = enrollment?.role === 'INSTRUCTOR' || enrollment?.role === 'TA';
  if (!isAdmin && !isInstructor) {
    return { error: NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Instructor only' } }, { status: 403 }) };
  }
  return { session };
}
