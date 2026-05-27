import { describe, it, expect } from 'vitest';
import { computeStalledRooms, GRACE_MS, type ProbeRoom } from './attendance-pipeline-probe.js';

const NOW = 1_000_000_000_000;
const GRACE = GRACE_MS;
const old = NOW - GRACE - 1000;      // grace 초과 (오래 접속)
const fresh = NOW - 60 * 1000;       // grace 미만 (방금 입장)

function room(name: string, parts: ProbeRoom['participants']): ProbeRoom {
  return { roomName: name, classId: name.slice('class-'.length), participants: parts };
}

describe('computeStalledRooms', () => {
  it('참가자 없으면 stalled 아님', () => {
    const rooms = [room('class-a', [])];
    expect(computeStalledRooms(rooms, new Set(), NOW, GRACE)).toEqual([]);
  });

  it('grace 넘긴 참가자 있고 open dwell 없으면 stalled', () => {
    const rooms = [room('class-a', [{ identity: 'u1', joinedAtMs: old }])];
    expect(computeStalledRooms(rooms, new Set(), NOW, GRACE)).toEqual([
      { roomName: 'class-a', classId: 'a' },
    ]);
  });

  it('open dwell 있으면 stalled 아님', () => {
    const rooms = [room('class-a', [{ identity: 'u1', joinedAtMs: old }])];
    expect(computeStalledRooms(rooms, new Set(['class-a']), NOW, GRACE)).toEqual([]);
  });

  it('grace 미만 참가자만 있으면 stalled 아님 (webhook 지연 유예)', () => {
    const rooms = [room('class-a', [{ identity: 'u1', joinedAtMs: fresh }])];
    expect(computeStalledRooms(rooms, new Set(), NOW, GRACE)).toEqual([]);
  });

  it('EG_ egress 레코더만 있는 룸은 stalled 아님', () => {
    const rooms = [room('class-a', [{ identity: 'EG_abc', joinedAtMs: old }])];
    expect(computeStalledRooms(rooms, new Set(), NOW, GRACE)).toEqual([]);
  });

  it('다중 룸 — open dwell 없는 룸만 stalled', () => {
    const rooms = [
      room('class-a', [{ identity: 'u1', joinedAtMs: old }]),
      room('class-b', [{ identity: 'u2', joinedAtMs: old }]),
    ];
    expect(computeStalledRooms(rooms, new Set(['class-b']), NOW, GRACE)).toEqual([
      { roomName: 'class-a', classId: 'a' },
    ]);
  });
});
