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

// 반응 칩 hover 툴팁 — 슬랙/디스코드식 "OO님이 :emoji: 이모지로 반응했어요".
// 본인은 "내가", 다수면 "OO님 외 N명이"로 자연스럽게 표기. emojiLabel은 글리프(👍) 또는 :name:(커스텀).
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
    const head = ordered[0] === '나' ? '나' : `${ordered[0]}님`;
    who = `${head} 외 ${ordered.length - 1}명이`;
  }
  return `${who} ${emojiLabel} 이모지로 반응했어요`;
}
