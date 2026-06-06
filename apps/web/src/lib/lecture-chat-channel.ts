import { prisma } from '@/lib/prisma';

const LECTURE_CHANNEL_NAME = '강의 채팅';

/**
 * 클래스의 강의 전용(LECTURE) 채널을 get-or-create. lectureOpen에 의존하지 않는다.
 * 동시 호출 레이스는 유니크 위반(P2002) catch 후 재조회로 흡수(클래스당 1개 보장).
 *
 * 유니크 인덱스(Review Gate) 적용 전 완화: 중복 생성돼도 모두 가장 오래된 채널에 붙도록 createdAt asc.
 * P2002 catch는 인덱스 적용 후 유효.
 */
export async function getOrCreateLectureChannel(classId: string): Promise<string> {
  // 유니크 인덱스(Review Gate) 적용 전 완화: 중복 생성돼도 모두 가장 오래된 채널에 붙도록 createdAt asc. P2002 catch는 인덱스 적용 후 유효.
  const existing = await prisma.channel.findFirst({ where: { classId, type: 'LECTURE' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
  if (existing) return existing.id;
  try {
    const created = await prisma.channel.create({
      data: { classId, type: 'LECTURE', name: LECTURE_CHANNEL_NAME, isPrivate: false, position: 0 },
      select: { id: true },
    });
    return created.id;
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') {
      // 유니크 인덱스(Review Gate) 적용 전 완화: 중복 생성돼도 모두 가장 오래된 채널에 붙도록 createdAt asc. P2002 catch는 인덱스 적용 후 유효.
      const again = await prisma.channel.findFirst({ where: { classId, type: 'LECTURE' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
      if (again) return again.id;
    }
    throw e;
  }
}
