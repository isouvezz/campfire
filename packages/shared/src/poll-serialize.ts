import type { PollDto } from './contracts';

interface PollInput {
  id: string;
  question: string;
  closedAt: Date | string | null;
  createdById: string;
  options: {
    id: string;
    text: string;
    position: number;
    votes: { userId: string; user: { id: string; name: string } }[];
  }[];
}

export function serializePoll(poll: PollInput, currentUserId: string | null): PollDto {
  const options = [...poll.options]
    .sort((a, b) => a.position - b.position)
    .map((o) => ({
      id: o.id,
      text: o.text,
      voteCount: o.votes.length,
      voters: o.votes.map((v) => ({ id: v.user.id, name: v.user.name })),
      voted: currentUserId != null && o.votes.some((v) => v.userId === currentUserId),
    }));
  return {
    id: poll.id,
    question: poll.question,
    closedAt: poll.closedAt == null ? null : new Date(poll.closedAt).toISOString(),
    createdById: poll.createdById,
    totalVotes: options.reduce((s, o) => s + o.voteCount, 0),
    options,
  };
}
