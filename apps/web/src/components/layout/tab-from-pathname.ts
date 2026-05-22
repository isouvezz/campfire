// AppShell의 활성 탭 ID는 pathname에서 직접 파생.
// 상단 탭 바는 제거됐지만 chat/video 두 메인 영역은 여전히 활성 여부 판단에 ID 사용.
// lounge는 라우트에서 chat으로 308 redirect되므로 '활성 탭' 후보가 아님.

export const TAB_IDS = ['chat', 'video'] as const;
export type TabId = typeof TAB_IDS[number];

const TAB_ID_SET = new Set<string>(TAB_IDS);

export function tabFromPathname(pathname: string): TabId {
  // /c/[classId]/[tab]...
  const cMatch = pathname.match(/^\/c\/[^/]+\/([^/]+)/);
  if (cMatch) {
    const seg = cMatch[1]!;
    if (seg === 'dm') return 'chat';
    if (TAB_ID_SET.has(seg)) return seg as TabId;
  }
  return 'chat';
}
