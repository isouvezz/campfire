import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

export async function GET(req: NextRequest): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const jobId = new URL(req.url).searchParams.get('jobId');
  if (!jobId || !SAFE.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'jobId required' } }, { status: 400 });
  }
  const captured = await prisma.capture.findUnique({
    where: { userId_jobId: { userId: session.user.id, jobId } },
    select: { id: true },
  });
  return NextResponse.json({ data: { captured: !!captured } });
}
