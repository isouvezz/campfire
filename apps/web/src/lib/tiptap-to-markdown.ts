type Mark = { type?: string };
type Node = {
  type?: string;
  attrs?: { level?: number };
  content?: Node[];
  text?: string;
  marks?: Mark[];
};

export function tiptapToMarkdown(doc: unknown): string {
  if (!isNode(doc) || doc.type !== 'doc' || !Array.isArray(doc.content)) return '';
  return doc.content.map(renderBlock).filter(Boolean).join('\n\n');
}

function isNode(x: unknown): x is Node {
  return x !== null && typeof x === 'object';
}

function renderBlock(node: Node): string {
  switch (node.type) {
    case 'paragraph':
      return renderInline(node.content ?? []);
    case 'heading': {
      const lv = Math.min(Math.max(node.attrs?.level ?? 1, 1), 3);
      return '#'.repeat(lv) + ' ' + renderInline(node.content ?? []);
    }
    case 'bulletList':
      return (node.content ?? []).map((li) => '- ' + renderInline(itemContent(li))).join('\n');
    case 'orderedList':
      return (node.content ?? []).map((li, i) => `${i + 1}. ` + renderInline(itemContent(li))).join('\n');
    case 'blockquote':
      return '> ' + (node.content ?? []).map(renderBlock).join('\n> ');
    case 'codeBlock':
      return '```\n' + renderInline(node.content ?? []) + '\n```';
    default:
      return '';
  }
}

function itemContent(li: Node): Node[] {
  const first = li.content?.[0];
  if (first?.type === 'paragraph') return first.content ?? [];
  return [];
}

function renderInline(nodes: Node[]): string {
  return nodes.map((n) => {
    if (n.type === 'text' && n.text) {
      let s = n.text;
      if (n.marks?.some((m) => m.type === 'bold')) s = `**${s}**`;
      if (n.marks?.some((m) => m.type === 'italic')) s = `*${s}*`;
      if (n.marks?.some((m) => m.type === 'strike')) s = `~~${s}~~`;
      if (n.marks?.some((m) => m.type === 'code')) s = `\`${s}\``;
      return s;
    }
    if (n.type === 'hardBreak') return '\n';
    return '';
  }).join('');
}
