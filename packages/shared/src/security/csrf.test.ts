import { describe, it, expect } from 'vitest';
import { isSameOriginRequest, type CsrfRequestLike } from './csrf';

const HOST = 'campfire.likelion.net';

function req(method: string, headers: Record<string, string>): CsrfRequestLike {
  return {
    method,
    getHeader: (name: string) => headers[name.toLowerCase()] ?? null,
  };
}

describe('isSameOriginRequest', () => {
  it('비-상태변경 메서드(GET/HEAD)는 항상 통과', () => {
    expect(isSameOriginRequest(req('GET', {}))).toBe(true);
    expect(isSameOriginRequest(req('HEAD', { origin: 'https://evil.com', host: HOST }))).toBe(true);
  });

  it('origin·referer 둘 다 없으면 비브라우저 호출로 통과', () => {
    expect(isSameOriginRequest(req('POST', { host: HOST }))).toBe(true);
  });

  it('host 헤더 없으면 거부', () => {
    expect(isSameOriginRequest(req('POST', { origin: `https://${HOST}` }))).toBe(false);
  });

  it('origin이 host와 일치하면 통과', () => {
    expect(isSameOriginRequest(req('POST', { origin: `https://${HOST}`, host: HOST }))).toBe(true);
    expect(isSameOriginRequest(req('PATCH', { origin: `http://${HOST}`, host: HOST }))).toBe(true);
  });

  it('다른 출처 origin은 거부', () => {
    expect(isSameOriginRequest(req('POST', { origin: 'https://evil.com', host: HOST }))).toBe(false);
  });

  it('subdomain-prefix 위장(host+evil.com)은 거부', () => {
    expect(isSameOriginRequest(req('POST', { origin: `https://${HOST}evil.com`, host: HOST }))).toBe(false);
  });

  it('referer가 host 출처로 시작하면 통과', () => {
    expect(isSameOriginRequest(req('DELETE', { referer: `https://${HOST}/c/x`, host: HOST }))).toBe(true);
  });

  it('referer가 origin과 정확히 같으면(경로 없음) 통과', () => {
    expect(isSameOriginRequest(req('POST', { referer: `https://${HOST}`, host: HOST }))).toBe(true);
  });

  it('referer @-trick(host@evil.com)은 거부', () => {
    expect(isSameOriginRequest(req('POST', { referer: `https://${HOST}@evil.com/`, host: HOST }))).toBe(false);
  });
});
