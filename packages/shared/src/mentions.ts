/**
 * 메시지 본문에서 멘션을 파싱 — 소켓(chat-handler)과 REST(messages route)가 동일 규칙을 쓰도록 공용화.
 *
 * - `@@slug` (그룹): 소문자 영숫자/하이픈, 1~40자. 중복 제거 + 소문자 정규화.
 * - `@all` (전체): 앞뒤 공백/문자열 경계로 구분(`me@all.com` 같은 오탐 방지).
 *
 * 사용자(@user) 멘션은 본문에 @이름만 직렬화되므로 여기서 파싱하지 않는다(권위 신호는 mentionedUserIds).
 */
export function parseContentMentions(content: string): {
  groupSlugs: string[];
  mentionsEveryone: boolean;
} {
  const slugMatches = content.match(/@@([a-z0-9][a-z0-9-]{0,38}[a-z0-9]|[a-z0-9])/g);
  const groupSlugs = slugMatches
    ? Array.from(new Set(slugMatches.map((m) => m.slice(2).toLowerCase())))
    : [];
  // @all 뒤에 단어문자가 아니면(공백·구두점·끝) 매칭 — `@all!`, `@all,` 등도 인식. `me@all.com`은
  // 앞 경계(^|\s)로 여전히 제외(@ 앞이 단어문자라 매칭 안 됨).
  const mentionsEveryone = /(^|\s)@all(?!\w)/.test(content);
  return { groupSlugs, mentionsEveryone };
}
