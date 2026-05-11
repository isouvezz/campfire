const PRESET_HEX: Record<string, string> = {
  red: '#ef4444',
  orange: '#f97316',
  yellow: '#eab308',
  green: '#22c55e',
  teal: '#14b8a6',
  blue: '#3b82f6',
  purple: '#a855f7',
  pink: '#ec4899',
};

export function ColorDot({ color, size = 8 }: { color: string | null; size?: number }) {
  if (!color || !PRESET_HEX[color]) return null;
  return (
    <span
      className="inline-block rounded-full"
      style={{ backgroundColor: PRESET_HEX[color], width: size, height: size }}
      aria-hidden
    />
  );
}

export function getColorHex(preset: string | null): string | null {
  if (!preset) return null;
  return PRESET_HEX[preset] ?? null;
}
