// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { InviteLinksSection } from './InviteLinksSection';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  // 기본: 초기 GET은 빈 목록
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
  vi.stubGlobal('fetch', fetchMock);
  Object.assign(navigator, { clipboard: { writeText: vi.fn() } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('InviteLinksSection', () => {
  it('헤더를 렌더하고 assignableRoles에 해당하는 option만 표시한다', async () => {
    render(<InviteLinksSection classId="c1" assignableRoles={['STUDENT', 'MENTOR']} />);

    expect(screen.getByText('초대 링크')).toBeTruthy();

    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(2);
    const labels = options.map((o) => o.textContent);
    expect(labels).toContain('수강생');
    expect(labels).toContain('멘토');
    expect(labels).not.toContain('보조강사');
  });

  it('링크 만들기 클릭 시 POST를 ISO expiresAt·선택 role로 호출한다', async () => {
    render(<InviteLinksSection classId="c1" assignableRoles={['STUDENT', 'MENTOR']} />);

    // 초기 GET 1회 호출 대기
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // role을 MENTOR로 변경
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'MENTOR' } });

    // POST 응답 stub (호출 후 reload GET까지)
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });

    fireEvent.click(screen.getByText('링크 만들기'));

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          url === '/api/v1/classes/c1/invitations' && init?.method === 'POST',
      );
      expect(postCall).toBeTruthy();
    });

    const postCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        url === '/api/v1/classes/c1/invitations' && init?.method === 'POST',
    )!;
    const body = JSON.parse((postCall[1] as RequestInit).body as string);
    expect(body.role).toBe('MENTOR');
    expect(typeof body.expiresAt).toBe('string');
    expect(body.expiresAt).toContain('T');
    // ISO 문자열인지(파싱 가능하고 round-trip)
    expect(new Date(body.expiresAt).toISOString()).toBe(body.expiresAt);
  });
});
