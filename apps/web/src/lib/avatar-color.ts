// 정책: 같은 userId = 어디서나 같은 색. userId 없음 = bg-zinc-600.
// 자세한 내용: docs/superpowers/specs/2026-04-30-avatar-color-consistency-design.md
const FALLBACK_COLOR = 'bg-zinc-600';
const AVATAR_COLORS = [
  'bg-red-600',
  'bg-orange-600',
  'bg-amber-600',
  'bg-emerald-600',
  'bg-teal-600',
  'bg-cyan-600',
  'bg-blue-600',
  'bg-violet-600',
  'bg-purple-600',
  'bg-pink-600',
  'bg-rose-600',
  'bg-indigo-600',
] as const;

export function getAvatarColor(userId: string | null | undefined): string {
  if (!userId) return FALLBACK_COLOR;
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = ((hash << 5) - hash + userId.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % AVATAR_COLORS.length;
  return AVATAR_COLORS[index]!;
}

export function getAvatarInitial(name: string): string {
  return name.charAt(0).toUpperCase();
}
