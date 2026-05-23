import { describe, it, expect } from 'vitest';
import { jsonToMarkdown } from '../markdown/tiptap-to-markdown';

describe('jsonToMarkdown', () => {
  it('single paragraph → 텍스트만', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'hello' }] },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('hello');
  });

  it('codeBlock language → ```lang fence', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'codeBlock', attrs: { language: 'typescript' }, content: [{ type: 'text', text: 'const a = 1;' }] },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('```typescript\nconst a = 1;\n```');
  });

  it('codeBlock plaintext/언어없음 → 언어 없는 ``` fence', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'codeBlock', attrs: { language: 'plaintext' }, content: [{ type: 'text', text: 'plain' }] },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('```\nplain\n```');
  });

  it('여러 줄 코드블록 → 단일 fence + 줄바꿈 보존', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'codeBlock', attrs: { language: 'javascript' }, content: [{ type: 'text', text: 'const a = 1;\nconst b = 2;\nreturn a + b;' }] },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('```javascript\nconst a = 1;\nconst b = 2;\nreturn a + b;\n```');
  });

  it('link mark → [text](href) 마크다운', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'text', text: 'campfire', marks: [{ type: 'link', attrs: { href: 'https://campfire.likelion.net' } }] },
        ] },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('[campfire](https://campfire.likelion.net)');
  });

  it('paragraph 2개 → \\n\\n로 단락 분리', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'first' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'second' }] },
      ],
    };
    // markdown 표준: 단락 분리는 빈 줄 (\n\n)
    expect(jsonToMarkdown(json)).toBe('first\n\nsecond');
  });

  it('hardBreak → "  \\n" (markdown 줄바꿈 표준)', () => {
    const json = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'line1' },
            { type: 'hardBreak' },
            { type: 'text', text: 'line2' },
          ],
        },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('line1  \nline2');
  });

  it('bullet list', () => {
    const json = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] },
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }] },
          ],
        },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('- a\n- b');
  });

  it('blockquote', () => {
    const json = {
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'quote' }] }],
        },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('> quote');
  });

  it('bold + italic', () => {
    const json = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' and ' },
            { type: 'text', text: 'italic', marks: [{ type: 'italic' }] },
          ],
        },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('**bold** and *italic*');
  });

  it('paragraph + bullet list 혼합 — 단락 분리', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'intro' }] },
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] },
          ],
        },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('intro\n\n- a');
  });

  it('mention', () => {
    const json = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'mention', attrs: { label: 'alice' } },
            { type: 'text', text: ' hi' },
          ],
        },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('@alice hi');
  });

  it('빈 단락(Enter 연속)은 nbsp(U+00A0)로 유지 — markdown blank line collapse 회피', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'line1' }] },
        { type: 'paragraph' },
        { type: 'paragraph', content: [{ type: 'text', text: 'line3' }] },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('line1\n\n \n\nline3');
  });
});
