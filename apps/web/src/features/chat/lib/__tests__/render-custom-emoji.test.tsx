// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { isValidElement } from 'react';
import { renderWithCustomEmoji } from '../render-custom-emoji';

const map = new Map([['parrot', { url: 'https://x/p.gif', mimeType: 'image/gif' }]]);

describe('renderWithCustomEmoji', () => {
  it('매칭되는 :name:은 img 노드, 나머지는 문자열', () => {
    const out = renderWithCustomEmoji('hi :parrot: there', map);
    expect(out[0]).toBe('hi ');
    const img = out.find((n) => isValidElement(n) && n.type === 'img');
    expect(img).toBeTruthy();
    expect(out[2]).toBe(' there');
  });
  it('미매칭 :foo:는 문자열 그대로', () => {
    const out = renderWithCustomEmoji('a :foo: b', map);
    expect(out.join('')).toContain(':foo:');
  });
  it('맵 비면 원문 1개', () => {
    expect(renderWithCustomEmoji('plain', new Map())).toEqual(['plain']);
  });
});
