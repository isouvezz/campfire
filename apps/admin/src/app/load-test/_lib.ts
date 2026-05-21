export type Kind = 'CLASSROOM' | 'VOICE';

export function roomNameOf(kind: Kind, targetId: string): string {
  return kind === 'CLASSROOM' ? `class-${targetId}` : `voice-${targetId}`;
}

export function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function remainingForBot(bot: { capacityMax: number; runningJobs: Array<{ publisherCount: number }> }): number {
  const used = bot.runningJobs.reduce((a, j) => a + j.publisherCount, 0);
  return bot.capacityMax - used;
}

export function isCapacityExceeded(publisherCount: number, remaining: number): boolean {
  if (publisherCount <= 0) return false;
  return publisherCount > remaining;
}
