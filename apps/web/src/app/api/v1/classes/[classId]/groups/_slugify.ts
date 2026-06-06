/**
 * 이름에서 URL-safe slug 생성. 공백→하이픈, 비 [a-z0-9-] 제거, 연속 하이픈 축약, 40자 클램프, 양끝 하이픈 제거.
 * 양끝 하이픈 제거는 **40자 클램프 이후**에 수행한다 — slice가 경계 하이픈을 남길 수 있어 trim을 마지막에 둬야
 * trailing 하이픈이 남지 않는다.
 * 결과가 빈 문자열이면 null 반환 — 호출자가 fallback 처리.
 */
export function slugify(name: string): string | null {
  const s = name
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  return s.length > 0 ? s : null;
}
