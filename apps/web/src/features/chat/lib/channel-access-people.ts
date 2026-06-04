// 비공개 채널 접근권 보유자 평면 목록 리졸버 (순수). 직접 멤버 + 그룹 멤버를 합쳐
// userId로 중복 제거하고, 클래스 enrollment와 교집합하여 Member[]를 만든다.
// 그룹 출처는 노출하지 않는다(일반 채널처럼 평면 사람 목록).

export interface EnrollmentLite {
  role: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  status: string;
  statusMessage: string | null;
  statusEmoji: string | null;
}

export interface ChannelPerson {
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  status: string;
  statusMessage: string | null;
  statusEmoji: string | null;
}

export function resolveChannelPeople(
  directUserIds: string[],
  groupMemberUserIds: string[],
  enrollments: Map<string, EnrollmentLite>,
): ChannelPerson[] {
  const ids = new Set<string>([...directUserIds, ...groupMemberUserIds]);
  const out: ChannelPerson[] = [];
  for (const userId of ids) {
    const e = enrollments.get(userId);
    if (!e) continue; // 클래스에 더 이상 없는 유령 유저 제외
    out.push({
      userId, name: e.name, email: e.email, avatarUrl: e.avatarUrl,
      role: e.role, status: e.status, statusMessage: e.statusMessage, statusEmoji: e.statusEmoji,
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return out;
}
