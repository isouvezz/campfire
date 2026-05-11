import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestUser, createTestClass, enrollUser, authHeaders, cleanupTestData } from '../test-helpers';
import { prisma } from '@/lib/prisma';

const BASE = 'http://localhost:3000';

describe('Private channels API', () => {
  let instructorHeaders: Record<string, string>;
  let classId: string;
  let instructorId: string;
  let studentId: string;
  let groupId: string;
  let channelId: string;

  beforeAll(async () => {
    const instructor = await createTestUser({ email: 'pc-instructor@test.com', name: 'PCInstructor', password: 'test1234' });
    const student = await createTestUser({ email: 'pc-student@test.com', name: 'PCStudent', password: 'test1234' });
    const cls = await createTestClass('PrivateChannelTestClass');
    classId = cls.id;
    instructorId = instructor.id;
    studentId = student.id;
    await enrollUser(instructor.id, cls.id, 'INSTRUCTOR');
    await enrollUser(student.id, cls.id, 'STUDENT');
    instructorHeaders = await authHeaders(instructor);

    // 테스트용 그룹 생성
    const group = await prisma.group.create({
      data: { classId, name: 'Mentors', slug: 'pc-mentors', createdById: instructor.id },
    });
    groupId = group.id;
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  it('POST /channels — initialMemberIds + initialGroupIds + allowManagerBypass=false', async () => {
    const res = await fetch(`${BASE}/api/v1/classes/${classId}/channels`, {
      method: 'POST',
      headers: { ...instructorHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'secret-test', type: 'TEXT', isPrivate: true,
        allowManagerBypass: false,
        initialMemberIds: [studentId],
        initialGroupIds: [groupId],
      }),
    });
    // POST /channels returns 201
    expect(res.status).toBe(201);
    const json = await res.json() as { data: { id: string; skippedMemberIds: string[]; allowManagerBypass: boolean } };
    channelId = json.data.id;
    expect(json.data.skippedMemberIds).toEqual([]);
    expect(json.data.allowManagerBypass).toBe(false);

    const ch = await prisma.channel.findUnique({ where: { id: channelId } });
    expect(ch?.allowManagerBypass).toBe(false);

    const groups = await prisma.channelGroup.findMany({ where: { channelId } });
    expect(groups.length).toBe(1);
    expect(groups[0]!.groupId).toBe(groupId);

    const members = await prisma.channelMember.findMany({ where: { channelId } });
    // 생성자(instructor) + initialMember(student) 자동 추가
    expect(members.some((m) => m.userId === studentId)).toBe(true);
  });

  it('GET /channels/[id]/messages — INSTRUCTOR 비멤버 + bypass=false → 403', async () => {
    // 새로운 INSTRUCTOR 만들어서 (생성자 아니라 비멤버)
    const otherInst = await createTestUser({ email: 'pc-other-inst@test.com', name: 'OtherInst', password: 'test1234' });
    await enrollUser(otherInst.id, classId, 'INSTRUCTOR');
    const otherHeaders = await authHeaders(otherInst);

    const res = await fetch(`${BASE}/api/v1/channels/${channelId}/messages`, { headers: otherHeaders });
    expect(res.status).toBe(403);
  });

  it('GET /channels/[id]/access — 멤버·그룹·bypass 반환', async () => {
    const res = await fetch(`${BASE}/api/v1/channels/${channelId}/access`, { headers: instructorHeaders });
    expect(res.status).toBe(200);
    const json = await res.json() as {
      data: {
        allowManagerBypass: boolean;
        isPrivate: boolean;
        members: unknown[];
        groups: Array<{ slug: string }>;
      };
    };
    expect(json.data.allowManagerBypass).toBe(false);
    expect(json.data.isPrivate).toBe(true);
    expect(Array.isArray(json.data.members)).toBe(true);
    expect(Array.isArray(json.data.groups)).toBe(true);
    expect(json.data.groups.length).toBe(1);
    expect(json.data.groups[0]!.slug).toBe('pc-mentors');
  });

  it('POST /channels/[id]/groups — 추가 후 조회 시 반영', async () => {
    const group2 = await prisma.group.create({
      data: { classId, name: 'Group2', slug: 'pc-g2', createdById: instructorId },
    });
    const res = await fetch(`${BASE}/api/v1/channels/${channelId}/groups`, {
      method: 'POST',
      headers: { ...instructorHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupIds: [group2.id] }),
    });
    expect(res.status).toBe(200);

    const accessRes = await fetch(`${BASE}/api/v1/channels/${channelId}/access`, { headers: instructorHeaders });
    const accessJson = await accessRes.json() as { data: { groups: unknown[] } };
    expect(accessJson.data.groups.length).toBe(2);
  });

  it('DELETE /channels/[id]/groups/[groupId] — 제거 후 조회', async () => {
    const res = await fetch(`${BASE}/api/v1/channels/${channelId}/groups/${groupId}`, {
      method: 'DELETE',
      headers: instructorHeaders,
    });
    expect(res.status).toBe(200);

    const remaining = await prisma.channelGroup.findMany({ where: { channelId } });
    expect(remaining.length).toBe(1);
    expect(remaining[0]!.groupId).not.toBe(groupId);
  });

  it('PATCH /channels/[id] — allowManagerBypass true로 변경', async () => {
    const res = await fetch(`${BASE}/api/v1/channels/${channelId}`, {
      method: 'PATCH',
      headers: { ...instructorHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowManagerBypass: true }),
    });
    expect(res.status).toBe(200);

    const ch = await prisma.channel.findUnique({ where: { id: channelId } });
    expect(ch?.allowManagerBypass).toBe(true);
  });
});
