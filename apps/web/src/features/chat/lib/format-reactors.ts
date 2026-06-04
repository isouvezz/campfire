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
