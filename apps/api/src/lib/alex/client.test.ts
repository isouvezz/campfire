import { describe, it, expect, beforeEach, vi } from 'vitest';

// config 모킹 — 테스트마다 alex.apiUrl/apiKey를 바꿔 게이트/헤더 분기를 검증.
const { configMock } = vi.hoisted(() => ({
  configMock: { alex: { apiUrl: '', apiKey: '', botUserId: '', timeoutMs: 5000 } },
}));
vi.mock('../../config/env.js', () => ({ config: configMock }));

import { callAlex } from './client.js';

const fetchMock = vi.fn();

function okJson(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  configMock.alex.apiUrl = 'http://alex.test/chat';
  configMock.alex.apiKey = '';
});

describe('callAlex', () => {
  const base = { query: 'q', userId: '1702', courseId: 'kdt-frontend-16th' };

  it('apiUrl 미설정이면 호출 없이 null', async () => {
    configMock.alex.apiUrl = '';
    const result = await callAlex({ ...base });
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('data가 문자열이면 그 텍스트를 answer로 반환', async () => {
    fetchMock.mockResolvedValue(okJson({ success: true, message: 'SENT', data: '안녕하세요!' }));
    const result = await callAlex({ ...base, query: '안녕', username: '재헌' });
    expect(result).toEqual({ answer: '안녕하세요!' });
  });

  it('data.answer 객체 형태도 방어적으로 허용', async () => {
    fetchMock.mockResolvedValue(okJson({ data: { answer: 'object form' } }));
    expect(await callAlex({ ...base })).toEqual({ answer: 'object form' });
  });

  it('user_id·course_id를 보내고 room_id는 생략', async () => {
    fetchMock.mockResolvedValue(okJson({ data: 'ok' }));
    await callAlex({ ...base, username: 'u' });
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(body).toEqual({ query: 'q', user_id: '1702', course_id: 'kdt-frontend-16th', username: 'u' });
    expect(body).not.toHaveProperty('room_id');
  });

  it('apiKey 설정 시 X-API-Key 헤더 포함, 미설정 시 생략', async () => {
    fetchMock.mockResolvedValue(okJson({ data: 'ok' }));
    await callAlex({ ...base });
    let headers = (fetchMock.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
    expect(headers['X-API-Key']).toBeUndefined();

    fetchMock.mockClear();
    configMock.alex.apiKey = 'secret-key';
    fetchMock.mockResolvedValue(okJson({ data: 'ok' }));
    await callAlex({ ...base });
    headers = (fetchMock.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
    expect(headers['X-API-Key']).toBe('secret-key');
  });

  it('응답이 ok가 아니면 null', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, text: async () => 'err' } as unknown as Response);
    expect(await callAlex({ ...base })).toBeNull();
  });

  it('fetch가 throw(타임아웃 등)하면 null', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'));
    expect(await callAlex({ ...base })).toBeNull();
  });

  it('답변이 빈 문자열이면 null', async () => {
    fetchMock.mockResolvedValue(okJson({ data: '   ' }));
    expect(await callAlex({ ...base })).toBeNull();
  });
});
