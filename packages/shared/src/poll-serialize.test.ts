import { describe, it, expect } from 'vitest';
import { serializePoll } from './poll-serialize';

const poll = {
  id: 'p1', question: 'Q?', closedAt: null, createdById: 'u-creator',
  options: [
    { id: 'o1', text: 'A', position: 0, votes: [{ userId: 'u1', user: { id: 'u1', name: '철수' } }] },
    { id: 'o2', text: 'B', position: 1, votes: [
      { userId: 'u2', user: { id: 'u2', name: '영희' } },
      { userId: 'me', user: { id: 'me', name: '나' } },
    ] },
  ],
};

describe('serializePoll', () => {
  it('옵션별 집계·voters·총투표수, 현재 사용자 voted', () => {
    const dto = serializePoll(poll, 'me');
    expect(dto.totalVotes).toBe(3);
    expect(dto.options[0]!.voteCount).toBe(1);
    expect(dto.options[1]!.voteCount).toBe(2);
    expect(dto.options[1]!.voted).toBe(true);
    expect(dto.options[0]!.voted).toBe(false);
    expect(dto.options[1]!.voters.map((v) => v.name)).toEqual(['영희', '나']);
  });
  it('position 순서로 정렬', () => {
    const dto = serializePoll({ ...poll, options: [poll.options[1]!, poll.options[0]!] }, 'me');
    expect(dto.options.map((o) => o.id)).toEqual(['o1', 'o2']);
  });
});
