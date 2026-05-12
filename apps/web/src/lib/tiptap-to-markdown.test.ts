import { describe, it, expect } from 'vitest';
import { tiptapToMarkdown } from './tiptap-to-markdown';

describe('tiptapToMarkdown', () => {
  it('빈 doc → 빈 문자열', () => {
    expect(tiptapToMarkdown({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe('');
  });
  it('plain text', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '안녕' }] }] };
    expect(tiptapToMarkdown(doc)).toBe('안녕');
  });
  it('bold', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '굵게', marks: [{ type: 'bold' }] }] }] };
    expect(tiptapToMarkdown(doc)).toBe('**굵게**');
  });
  it('italic', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'i', marks: [{ type: 'italic' }] }] }] };
    expect(tiptapToMarkdown(doc)).toBe('*i*');
  });
  it('heading level 2', () => {
    const doc = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'H2' }] }] };
    expect(tiptapToMarkdown(doc)).toBe('## H2');
  });
  it('bullet list', () => {
    const doc = {
      type: 'doc',
      content: [{
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] },
        ],
      }],
    };
    expect(tiptapToMarkdown(doc)).toBe('- A\n- B');
  });
  it('ordered list', () => {
    const doc = {
      type: 'doc',
      content: [{
        type: 'orderedList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'X' }] }] },
        ],
      }],
    };
    expect(tiptapToMarkdown(doc)).toBe('1. X');
  });
  it('blockquote', () => {
    const doc = { type: 'doc', content: [{ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: '인용' }] }] }] };
    expect(tiptapToMarkdown(doc)).toBe('> 인용');
  });
  it('multiple paragraphs join with \\n\\n', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '첫째' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '둘째' }] },
      ],
    };
    expect(tiptapToMarkdown(doc)).toBe('첫째\n\n둘째');
  });
});
