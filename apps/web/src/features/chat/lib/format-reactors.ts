// 반응 칩 hover 시 "누가 반응했는지"(슬랙식) 표시 문자열. 본인은 "나"로 표기해 맨 앞에 두고,
// 인원이 많으면 max명까지만 나열하고 "외 N명"으로 절단한다.
export function formatReactors(users: string[], currentUserName?: string, max = 8): string {
  if (users.length === 0) return '';
  const labeled = users.map((u) => (currentUserName && u === currentUserName ? '나' : u));
  const ordered = labeled.includes('나')
    ? ['나', ...labeled.filter((u) => u !== '나')]
    : labeled;
  if (ordered.length <= max) return ordered.join(', ');
  return `${ordered.slice(0, max).join(', ')} 외 ${ordered.length - max}명`;
}

// 반응 칩 hover 툴팁 — 디스코드/슬랙식으로 반응한 사람 전원의 이름을 하나하나 나열.
// 본인은 "나"로 맨 앞, 나머지는 "OO님". emojiLabel은 글리프(👍) 또는 :name:(커스텀).
export function formatReactionTooltip(users: string[], emojiLabel: string, currentUserName?: string): string {
  if (users.length === 0) return '';
  const labeled = users.map((u) => (currentUserName && u === currentUserName ? '나' : u));
  const ordered = labeled.includes('나')
    ? ['나', ...labeled.filter((u) => u !== '나')]
    : labeled;
  let who: string;
  if (ordered.length === 1) {
    who = ordered[0] === '나' ? '내가' : `${ordered[0]}님이`;
  } else {
    // 전원 나열 — "나, 안성민님, 정민경님, 이준영님이"
    who = `${ordered.map((u) => (u === '나' ? '나' : `${u}님`)).join(', ')}이`;
  }
  return `${who} ${emojiLabel} 이모지로 반응했어요`;
}
