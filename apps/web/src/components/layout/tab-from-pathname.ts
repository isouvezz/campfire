import { TAB_IDS, type TabId } from './TabBar';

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
