export type TiptapNode = { type: string; text?: string; attrs?: Record<string, unknown>; content?: TiptapNode[] };
type Node = TiptapNode;

// 줄 안에서 임베드 패턴을 노드로 분해.
// 그룹 멘션: `[@@이름](group:id)` (새 id 임베드) 또는 `@@slug` (레거시 평문).
// id 임베드가 더 긴 패턴이므로 먼저 위치시킨다.
const TOKEN = /\[@([^\]]+)\]\(mention:([^)]+)\)|\[#([^\]]+)\]\(channel:([^)]+)\)|\[@@([^\]]+)\]\(group:([^)]+)\)|@@([a-z0-9][a-z0-9-]*[a-z0-9]|[a-z0-9])/g;

function inline(line: string): Node[] {
  const nodes: Node[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(line)) !== null) {
    if (m.index > last) nodes.push({ type: 'text', text: line.slice(last, m.index) });
    if (m[2]) nodes.push({ type: 'mention', attrs: { id: m[2], label: m[1] } });
    else if (m[4]) nodes.push({ type: 'channelMention', attrs: { id: m[4], label: m[3] } });
    else if (m[6]) nodes.push({ type: 'groupMention', attrs: { id: m[6], label: m[5] } });
    else if (m[7]) nodes.push({ type: 'groupMention', attrs: { label: m[7] } });
    last = m.index + m[0].length;
  }
  if (last < line.length) nodes.push({ type: 'text', text: line.slice(last) });
  return nodes;
}

/**
 * 임베드 마크다운 → tiptap doc(편집 시 chip 복원). @all은 노드 아님(텍스트 유지).
 *
 * 단락 경계는 `\n\n`로 분리한다 — `jsonToMarkdown`이 단락을 `\n\n`로 join하므로
 * 그 역(inverse)을 맞춰야 저장→로드→저장에서 빈 단락(`' '`)이 주입·누적되지 않는다.
 * (`\n` 단일 분리는 `\n\n`를 빈 줄로 오인해 매 편집마다 빈 단락이 늘어나는 버그가 있었다.)
 */
export function markdownToTiptap(content: string): { type: 'doc'; content: Node[] } {
  const blocks = content.split('\n\n');
  const paragraphs: Node[] = blocks.map((block) => {
    const c = inline(block);
    return c.length ? { type: 'paragraph', content: c } : { type: 'paragraph' };
  });
  return { type: 'doc', content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }] };
}
