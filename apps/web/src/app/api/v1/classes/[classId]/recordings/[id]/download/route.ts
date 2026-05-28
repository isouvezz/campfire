import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canViewRecordings } from '@/lib/recording-access';
import { getRecordingDownloadUrl } from '@/lib/recording-download';
import { isPlayable } from '@/features/recordings/_lib';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ classId: string; id: string }> },
): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId, id } = await params;
  if (!(await canViewRecordings(session.user, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }

  const recording = await prisma.recording.findUnique({
    where: { id },
    select: { id: true, classId: true, status: true, fileKey: true },
  });
  // classId 불일치/부재는 모두 404 — 존재 은닉(타 클래스 id 끼워넣기 차단).
  if (!recording || recording.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Recording not found' } }, { status: 404 });
  }
  if (!isPlayable(recording.status, !!recording.fileKey) || !recording.fileKey) {
    return NextResponse.json({ error: { code: 'NOT_PLAYABLE', message: '재생 가능한 파일이 없습니다' } }, { status: 409 });
  }

  let url: string;
  try {
    url = await getRecordingDownloadUrl(recording.fileKey);
  } catch {
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: '다운로드 URL 발급에 실패했습니다' } }, { status: 502 });
  }
  return NextResponse.json({ data: { url, expiresIn: 900 } });
}
