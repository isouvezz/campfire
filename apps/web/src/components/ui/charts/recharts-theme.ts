export const CHART_COLORS = {
  primary: '#f97316',
  secondary: '#fb923c',
  axis: '#a1a1aa',
  grid: '#3f3f46',
  tooltipBg: '#27272a',
  tooltipBorder: '#52525b',
  text: '#fafafa',
  CHAT_CHANNEL: '#3b82f6',
  VOICE_CHANNEL: '#a855f7',
  LOUNGE: '#10b981',
  VIDEO_LECTURE: '#f59e0b',
  DM: '#ef4444',
} as const;

export const HEATMAP_SCALE = [
  '#1e1f22', '#3b1f1f', '#5b2f17', '#7e4115', '#a55313', '#cf6610', '#f97316',
] as const;

export const COMMON_AXIS_PROPS = {
  stroke: CHART_COLORS.axis,
  tick: { fill: CHART_COLORS.axis, fontSize: 11 },
  axisLine: { stroke: CHART_COLORS.grid },
} as const;
