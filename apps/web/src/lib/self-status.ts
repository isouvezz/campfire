// 본인 현재 presence 상태의 모듈 스코프 캐시. AppShell이 set, 알림 가드가 read (prop drilling 회피).
let selfStatus = 'online';
export function setSelfStatus(s: string): void { selfStatus = s; }
export function isSelfDnd(): boolean { return selfStatus === 'dnd'; }
