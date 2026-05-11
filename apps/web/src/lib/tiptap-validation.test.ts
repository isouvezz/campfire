import { describe, it, expect } from 'vitest';
import { validateTipTapContent, isContentNonEmpty, countImages, extractTextLength } from './tiptap-validation';

const empty = { type: 'doc', content: [{ type: 'paragraph' }] };
const text = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] };
const withImage = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'hi' }] },
    { type: 'image', attrs: { src: 'https://oci/a.png' } },
  ],
};

describe('isContentNonEmpty', () => {
  it('empty doc → false', () => expect(isContentNonEmpty(empty)).toBe(false));
  it('text 있으면 true', () => expect(isContentNonEmpty(text)).toBe(true));
  it('image 있으면 true', () => expect(isContentNonEmpty(withImage)).toBe(true));
});

describe('countImages', () => {
  it('이미지 0 → 0', () => expect(countImages(text)).toBe(0));
  it('이미지 1 → 1', () => expect(countImages(withImage)).toBe(1));
});

describe('extractTextLength', () => {
  it('hi → 2', () => expect(extractTextLength(text)).toBe(2));
  it('empty → 0', () => expect(extractTextLength(empty)).toBe(0));
});

describe('validateTipTapContent', () => {
  it('정상은 ok=true', () => {
    expect(validateTipTapContent(text, { maxTextLength: 5000, maxImages: 5 })).toEqual({ ok: true });
  });
  it('5001자면 ok=false', () => {
    const big = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(5001) }] }] };
    expect(validateTipTapContent(big, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'TEXT_TOO_LONG',
    });
  });
  it('정확히 5000자면 ok=true (경계)', () => {
    const exact = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(5000) }] }] };
    expect(validateTipTapContent(exact, { maxTextLength: 5000, maxImages: 5 })).toEqual({ ok: true });
  });
  it('이미지 6개면 ok=false', () => {
    const many = {
      type: 'doc',
      content: Array.from({ length: 6 }, () => ({ type: 'image', attrs: { src: 'x' } })),
    };
    expect(validateTipTapContent(many, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'TOO_MANY_IMAGES',
    });
  });
  it('정확히 이미지 5개면 ok=true (경계)', () => {
    const exact = {
      type: 'doc',
      content: Array.from({ length: 5 }, () => ({ type: 'image', attrs: { src: 'x' } })),
    };
    expect(validateTipTapContent(exact, { maxTextLength: 5000, maxImages: 5 })).toEqual({ ok: true });
  });
  it('알 수 없는 node type이면 ok=false', () => {
    const bad = { type: 'doc', content: [{ type: 'script', content: [{ type: 'text', text: 'x' }] }] };
    expect(validateTipTapContent(bad, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'INVALID_NODE_TYPE',
    });
  });
  it('허용되지 않은 mark는 ok=false', () => {
    const bad = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [{ type: 'text', text: 'hi', marks: [{ type: 'underline' }] }],
      }],
    };
    expect(validateTipTapContent(bad, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'INVALID_MARK_TYPE',
    });
  });
  it('루트가 doc이 아니면 ok=false', () => {
    expect(validateTipTapContent({ type: 'paragraph' }, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'NOT_A_DOC',
    });
  });
  it('100 depth 초과면 ok=false', () => {
    // 깊이 101 nesting 생성
    let inner: Record<string, unknown> = { type: 'paragraph', content: [{ type: 'text', text: 'x' }] };
    for (let i = 0; i < 101; i++) {
      inner = { type: 'blockquote', content: [inner] };
    }
    const doc = { type: 'doc', content: [inner] };
    expect(validateTipTapContent(doc, { maxTextLength: 5000, maxImages: 5 })).toEqual({
      ok: false, reason: 'TOO_DEEP',
    });
  });
});
