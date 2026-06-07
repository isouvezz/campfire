// 카테고리 색·히트맵 스케일은 양 테마 공통(채널 종류 의미색). 축/그리드/텍스트/툴팁만 테마 분기.
// 다크 값은 기존 화면 박제 — 회귀 방지. getChartTheme(isDark)로 분기, 호출부는 컴포넌트 상단에서 한 번 구조분해.

const CATEGORY_COLORS = {
  primary: '#f97316',
  secondary: '#fb923c',
  CHAT_CHANNEL: '#3b82f6',
  VOICE_CHANNEL: '#a855f7',
  LOUNGE: '#10b981',
  VIDEO_LECTURE: '#f59e0b',
  DM: '#ef4444',
} as const;

interface ChromeColors {
  axis: string;
  grid: string;
  tooltipBg: string;
  tooltipBorder: string;
  text: string;
}

const DARK_CHROME: ChromeColors = {
  axis: '#a1a1aa',
  grid: '#3f3f46',
  tooltipBg: '#27272a',
  tooltipBorder: '#52525b',
  text: '#fafafa',
};

const LIGHT_CHROME: ChromeColors = {
  axis: '#827e77',
  grid: '#e4e2dd',
  tooltipBg: '#ffffff',
  tooltipBorder: '#d3d0ca',
  text: '#27261a',
};

const DARK_HEATMAP = [
  '#1e1f22', '#3b1f1f', '#5b2f17', '#7e4115', '#a55313', '#cf6610', '#f97316',
] as const;

// 라이트 웜 스케일 — 옅은 베이지(0)에서 campfire 오렌지(6)로.
const LIGHT_HEATMAP = [
  '#f1ede6', '#fbe4cf', '#fcd0a8', '#fab577', '#f79548', '#f97316', '#ea580c',
] as const;

export type ChartColors = typeof CATEGORY_COLORS & ChromeColors;

// 기존 명시적 import 호환(테스트 포함) — 다크 값을 기본 export로 유지.
export const CHART_COLORS: ChartColors = { ...CATEGORY_COLORS, ...DARK_CHROME };

export const HEATMAP_SCALE = DARK_HEATMAP;

export const COMMON_AXIS_PROPS = {
  stroke: CHART_COLORS.axis,
  tick: { fill: CHART_COLORS.axis, fontSize: 11 },
  axisLine: { stroke: CHART_COLORS.grid },
} as const;

/** 테마 분기 차트 토큰. 호출부에서 `const { CHART_COLORS, HEATMAP_SCALE, COMMON_AXIS_PROPS } = getChartTheme(isDark)`. */
export function getChartTheme(isDark: boolean) {
  const chrome = isDark ? DARK_CHROME : LIGHT_CHROME;
  const colors = { ...CATEGORY_COLORS, ...chrome };
  return {
    CHART_COLORS: colors,
    HEATMAP_SCALE: isDark ? DARK_HEATMAP : LIGHT_HEATMAP,
    COMMON_AXIS_PROPS: {
      stroke: chrome.axis,
      tick: { fill: chrome.axis, fontSize: 11 },
      axisLine: { stroke: chrome.grid },
    },
  };
}
