/**
 * 메시지 본문에서 멘션을 파싱 — 소켓(chat-handler)과 REST(messages route)가 동일 규칙을 쓰도록 공용화.
 *
 * - `@@slug` (그룹 레거시): 소문자 영숫자/하이픈, 1~40자. 중복 제거 + 소문자 정규화.
 * - `[@@이름](group:id)` (그룹 id 임베드): id를 `groupIds`로 추출. `extractUserMentionIds` 패턴 거울.
 * - `@all` (전체): 앞뒤 공백/문자열 경계로 구분(`me@all.com` 같은 오탐 방지).
 *
 * 사용자(@user) 멘션은 본문에 @이름만 직렬화되므로 여기서 파싱하지 않는다(권위 신호는 mentionedUserIds).
 */
export function parseContentMentions(content: string): {
  groupSlugs: string[];
  groupIds: string[];
  mentionsEveryone: boolean;
} {
  // 레거시 @@slug 매칭 — id 임베드(`[@@이름](group:id)`) 안의 `@@`는 앞에 `[`가 있으므로 제외.
  // lookbehind `(?<!\[)` 사용.
  const slugMatches = content.match(/(?<!\[)@@([a-z0-9][a-z0-9-]{0,38}[a-z0-9]|[a-z0-9])/g);
  const groupSlugs = slugMatches
    ? Array.from(new Set(slugMatches.map((m) => m.slice(2).toLowerCase())))
    : [];
  // @all 앞은 비단어문자(\W) 또는 문자열 시작, 뒤는 비단어문자 — `@all!`/`@all,`/끝도 인식.
  // 앞 경계를 \s 대신 \W로 둬 id 임베드 직렬화 `[@all](mention:all)`(앞이 `[`)도 인식한다(TASK-6141 방어).
  // `me@all.com`은 @ 앞이 단어문자(e)라 여전히 제외.
  const mentionsEveryone = /(^|\W)@all(?!\w)/.test(content);
  // id 임베드 그룹 멘션 `[@@이름](group:id)` — 앞의 `]`(임베드 링크 닫힘)를 요구해 평문 리터럴은 무시.
  const groupIds: string[] = [];
  const seenGroupIds = new Set<string>();
  const groupIdRe = /\]\(group:([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = groupIdRe.exec(content)) !== null) {
    const id = m[1];
    if (id && !seenGroupIds.has(id)) { seenGroupIds.add(id); groupIds.push(id); }
  }
  return { groupSlugs, groupIds, mentionsEveryone };
}

/**
 * content의 `[@이름](mention:id)` 임베드에서 유저 멘션 id를 추출(중복 제거·순서 보존).
 * 앞의 `]`(임베드 링크 닫힘)를 요구해, 평문으로 입력된 `(mention:id)` 리터럴은 무시한다
 * — jsonToMarkdown은 항상 `](mention:id)` 형태로 직렬화하므로 실제 임베드는 모두 매칭.
 */
export function extractUserMentionIds(content: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  const re = /\]\(mention:([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const id = m[1];
    if (id && !seen.has(id)) { seen.add(id); ids.push(id); }
  }
  return ids;
}
