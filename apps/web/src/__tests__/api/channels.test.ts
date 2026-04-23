import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestUser, createTestClass, enrollUser, authHeaders, cleanupTestData } from '../test-helpers';
import { prisma } from '@/lib/prisma';

const BASE = 'http://localhost:3000';

describe('Channels API', () => {
  let instructorHeaders: Record<string, string>;
  let studentHeaders: Record<string, string>;
  let classId: string;
  let channelId: string;

  beforeAll(async () => {
    const instructor = await createTestUser({ email: 'ch-instructor@test.com', name: 'Instructor', password: 'test1234' });
    const student = await createTestUser({ email: 'ch-student@test.com', name: 'Student', password: 'test1234' });
    const cls = await createTestClass('ChannelTestClass');
    classId = cls.id;
    await enrollUser(instructor.id, cls.id, 'INSTRUCTOR');
    await enrollUser(student.id, cls.id, 'STUDENT');
    instructorHeaders = await authHeaders(instructor);
    studentHeaders = await authHeaders(student);

    // 기본 채널 생성
    const ch = await prisma.channel.create({ data: { classId: cls.id, name: '일반', type: 'TEXT', position: 1000 } });
    channelId = ch.id;
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  describe('GET /api/v1/classes/:classId/channels', () => {
    it('should return channels for enrolled user', async () => {
      const res = await fetch(`${BASE}/api/v1/classes/${classId}/channels`, { headers: studentHeaders });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.length).toBeGreaterThanOrEqual(1);
    });

    it('should reject unenrolled user', async () => {
      const outsider = await createTestUser({ email: 'ch-outsider@test.com', name: 'Outsider', password: 'test1234' });
      const headers = await authHeaders(outsider);
      const res = await fetch(`${BASE}/api/v1/classes/${classId}/channels`, { headers });
      expect(res.status).toBe(403);
    });
  });

  describe('POST /api/v1/classes/:classId/channels', () => {
    it('should allow instructor to create channel', async () => {
      const res = await fetch(`${BASE}/api/v1/classes/${classId}/channels`, {
        method: 'POST',
        headers: { ...instructorHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'test-channel', type: 'TEXT' }),
      });
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.data.name).toBe('test-channel');
    });

    it('should reject student creating channel', async () => {
      const res = await fetch(`${BASE}/api/v1/classes/${classId}/channels`, {
        method: 'POST',
        headers: { ...studentHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'hack-channel', type: 'TEXT' }),
      });
      expect(res.status).toBe(403);
    });
  });

  describe('PATCH /api/v1/channels/:channelId', () => {
    it('should allow instructor to rename channel', async () => {
      const res = await fetch(`${BASE}/api/v1/channels/${channelId}`, {
        method: 'PATCH',
        headers: { ...instructorHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '일반-수정' }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.name).toBe('일반-수정');
    });

    it('should reject student modifying channel', async () => {
      const res = await fetch(`${BASE}/api/v1/channels/${channelId}`, {
        method: 'PATCH',
        headers: { ...studentHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'hacked' }),
      });
      expect(res.status).toBe(403);
    });
  });

  describe('Private channels', () => {
    it('should create private channel and hide from non-members', async () => {
      // 강사가 비공개 채널 생성
      const createRes = await fetch(`${BASE}/api/v1/classes/${classId}/channels`, {
        method: 'POST',
        headers: { ...instructorHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'secret', type: 'TEXT', isPrivate: true }),
      });
      expect(createRes.status).toBe(201);

      // 학생이 채널 목록 조회 — 비공개 채널이 보이면 안 됨
      const listRes = await fetch(`${BASE}/api/v1/classes/${classId}/channels`, { headers: studentHeaders });
      const json = await listRes.json();
      const privateChannel = json.data.find((ch: { name: string }) => ch.name === 'secret');
      expect(privateChannel).toBeUndefined();
    });
  });
});
