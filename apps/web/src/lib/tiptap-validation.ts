const ALLOWED_NODE_TYPES = new Set([
  'doc', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem',
  'blockquote', 'codeBlock', 'image', 'text', 'hardBreak', 'mention',
]);

const ALLOWED_MARK_TYPES = new Set(['bold', 'italic', 'strike', 'code', 'link']);

const MAX_DEPTH = 100;

type Node = { type?: string; content?: Node[]; text?: string; marks?: Array<{ type?: string }> };

function asNode(x: unknown): Node {
  return (x && typeof x === 'object') ? (x as Node) : {};
}

export function isContentNonEmpty(doc: unknown): boolean {
  const root = asNode(doc);
  if (!root?.content) return false;
  return root.content.some((c) => hasMeaningfulContent(c, 1));
}

function hasMeaningfulContent(node: Node, depth: number = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  if (node.type === 'text' && node.text && node.text.trim().length > 0) return true;
  if (node.type === 'image') return true;
  if (node.content) return node.content.some((c) => hasMeaningfulContent(c, depth + 1));
  return false;
}

export function countImages(doc: unknown): number {
  const root = asNode(doc);
  let n = 0;
  const visit = (node: Node, depth: number = 0): void => {
    if (depth > MAX_DEPTH) return;
    if (node.type === 'image') n++;
    if (node.content) node.content.forEach((c) => visit(c, depth + 1));
  };
  visit(root, 0);
  return n;
}

export function extractTextLength(doc: unknown): number {
  const root = asNode(doc);
  let len = 0;
  const visit = (node: Node, depth: number = 0): void => {
    if (depth > MAX_DEPTH) return;
    if (node.type === 'text' && node.text) len += node.text.length;
    if (node.content) node.content.forEach((c) => visit(c, depth + 1));
  };
  visit(root, 0);
  return len;
}

export type ValidationResult =
  | { ok: true }
  | { ok: false; reason: 'NOT_A_DOC' | 'INVALID_NODE_TYPE' | 'INVALID_MARK_TYPE' | 'TEXT_TOO_LONG' | 'TOO_MANY_IMAGES' | 'TOO_DEEP' };

export function validateTipTapContent(
  doc: unknown,
  opts: { maxTextLength: number; maxImages: number },
): ValidationResult {
  const root = asNode(doc);
  if (root?.type !== 'doc') return { ok: false, reason: 'NOT_A_DOC' };

  let invalidNode: string | null = null;
  let invalidMark: string | null = null;
  let depthExceeded = false;
  const visit = (node: Node, depth: number): void => {
    if (depth > MAX_DEPTH) { depthExceeded = true; return; }
    if (node.type && !ALLOWED_NODE_TYPES.has(node.type)) invalidNode = node.type;
    if (node.marks) for (const m of node.marks) if (m.type && !ALLOWED_MARK_TYPES.has(m.type)) invalidMark = m.type;
    if (node.content) node.content.forEach((c) => visit(c, depth + 1));
  };
  visit(root, 0);
  if (depthExceeded) return { ok: false, reason: 'TOO_DEEP' };
  if (invalidNode) return { ok: false, reason: 'INVALID_NODE_TYPE' };
  if (invalidMark) return { ok: false, reason: 'INVALID_MARK_TYPE' };

  if (extractTextLength(root) > opts.maxTextLength) return { ok: false, reason: 'TEXT_TOO_LONG' };
  if (countImages(root) > opts.maxImages) return { ok: false, reason: 'TOO_MANY_IMAGES' };

  return { ok: true };
}
