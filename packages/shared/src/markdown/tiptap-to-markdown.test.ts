import { describe, it, expect } from 'vitest';
import { jsonToMarkdown, type TiptapJsonNode } from './tiptap-to-markdown';

function doc(...content: TiptapJsonNode[]): TiptapJsonNode {
  return { type: 'doc', content };
}
function para(...content: TiptapJsonNode[]): TiptapJsonNode {
  return { type: 'paragraph', content };
}
function linkText(text: string, href: string): TiptapJsonNode {
  return { type: 'text', text, marks: [{ type: 'link', attrs: { href } }] };
}

describe('jsonToMarkdown link 안전성', () => {
  it('http/https 링크는 마크다운 링크로 직렬화한다', () => {
    expect(jsonToMarkdown(doc(para(linkText('click', 'https://x.com'))))).toBe('[click](https://x.com)');
    expect(jsonToMarkdown(doc(para(linkText('h', 'http://x.com'))))).toBe('[h](http://x.com)');
  });

  it('javascript:/data: 등 위험 스킴은 링크화하지 않고 텍스트만 남긴다 (마크다운 주입 방지)', () => {
    expect(jsonToMarkdown(doc(para(linkText('click', 'javascript:alert(1)'))))).toBe('click');
    expect(jsonToMarkdown(doc(para(linkText('x', 'data:text/html,abc'))))).toBe('x');
  });
});

describe('jsonToMarkdown codeBlock fence 탈출 방지', () => {
  it('language attr의 백틱·개행을 제거한다', () => {
    const node = doc({
      type: 'codeBlock',
      attrs: { language: 'js\n```\ninjected' },
      content: [{ type: 'text', text: 'code' }],
    });
    // language의 \n과 ```가 제거되어 fence가 깨지지 않음.
    expect(jsonToMarkdown(node)).toBe('```jsinjected\ncode\n```');
  });

  it('정상 language는 그대로 사용한다', () => {
    const node = doc({ type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: 'x' }] });
    expect(jsonToMarkdown(node)).toBe('```ts\nx\n```');
  });
});
