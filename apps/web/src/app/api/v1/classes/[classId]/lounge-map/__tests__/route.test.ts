import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findUnique: vi.fn() },
    class: { update: vi.fn() },
  },
}));
vi.mock('@/lib/env', () => ({
  env: {
    oci: { namespace: '', accessKey: '', secretKey: '', region: 'ap-osaka-1', bucket: 'campfire' },
  },
}));

// Intercept dynamic import of fs/promises to avoid actual disk writes
vi.mock('fs/promises', () => ({
  writeFile: vi.fn().mockResolvedValue(undefined),
  mkdir: vi.fn().mockResolvedValue(undefined),
}));

import { POST } from '../upload/route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

function makeFormData(type: string, size: number): FormData {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(size).fill(1)], { type });
  form.append('file', blob, 'map.png');
  return form;
}

async function makeRequest(form: FormData): Promise<Request> {
  return new Request('http://localhost/api/v1/classes/c1/lounge-map/upload', {
    method: 'POST',
    body: form,
  });
}

describe('POST /api/v1/classes/[classId]/lounge-map/upload', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = await makeRequest(makeFormData('image/png', 100));
    const res = await POST(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(401);
  });

  it('student 역할 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    const req = await makeRequest(makeFormData('image/png', 100));
    const res = await POST(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(403);
  });

  it('미수강 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const req = await makeRequest(makeFormData('image/png', 100));
    const res = await POST(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(403);
  });

  it('유효하지 않은 MIME 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } } as never);
    const req = await makeRequest(makeFormData('image/gif', 100));
    const res = await POST(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect((json as { error: { message: string } }).error.message).toContain('jpg/png/webp');
  });

  it('5MB 초과 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } } as never);
    const req = await makeRequest(makeFormData('image/png', 6 * 1024 * 1024));
    const res = await POST(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect((json as { error: { message: string } }).error.message).toContain('5MB');
  });

  it('정상 업로드 200 — prisma.class.update 호출', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.class.update).mockResolvedValue({ id: 'c1', loungeMapCustom: '/uploads/class-lounge-map/c1/uuid.png' } as never);
    const req = await makeRequest(makeFormData('image/png', 100));
    const res = await POST(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect((json as { data: { url: string } }).data.url).toMatch(/class-lounge-map\/c1\//);
    expect(prisma.class.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'c1' }, data: expect.objectContaining({ loungeMapCustom: expect.any(String) }) }),
    );
  });

  it('instructor 역할 403 (매니저 전용)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    const req = await makeRequest(makeFormData('image/png', 100));
    const res = await POST(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(403);
  });

  it('manager 역할 200', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'MANAGER' } as never);
    vi.mocked(prisma.class.update).mockResolvedValue({ id: 'c1', loungeMapCustom: '/uploads/class-lounge-map/c1/uuid.png' } as never);
    const req = await makeRequest(makeFormData('image/png', 100));
    const res = await POST(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(200);
  });

  it('classId 경로 순회 공격 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } } as never);
    const req = await makeRequest(makeFormData('image/png', 100));
    const res = await POST(req, { params: Promise.resolve({ classId: '../etc' }) });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect((json as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
  });
});
