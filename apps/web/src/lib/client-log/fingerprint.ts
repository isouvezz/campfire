// 에러 그룹핑·dedup용 안정 지문. 외부 의존성 없는 djb2 해시.
export function hashString(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function normalizeMessage(message: string): string {
  return message.replace(/\d+/g, '#').slice(0, 200);
}

export function topStackFrame(stack?: string): string {
  if (!stack) return '';
  const lines = stack.split('\n').map((l) => l.trim()).filter(Boolean);
  const frame = lines.find((l) => l.startsWith('at ')) ?? '';
  return frame.replace(/:\d+:\d+\)?$/, '').slice(0, 200); // line:col 제거
}

export function buildFingerprint(source: string, message: string, stack?: string): string {
  return hashString(`${source}|${normalizeMessage(message)}|${topStackFrame(stack)}`);
}
