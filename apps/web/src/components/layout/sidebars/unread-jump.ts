export interface UnreadItemRect {
  /** 컨테이너 가시영역 상단(0) 기준 px (getBoundingClientRect().top - containerRect.top) */
  top: number;
  /** 동일 기준 하단 px */
  bottom: number;
}

export interface UnreadJumpResult {
  aboveIndex: number | null;
  belowIndex: number | null;
}

/**
 * 가시영역(0 ~ height) 밖으로 완전히 벗어난 안읽음 항목.
 * - 위: bottom <= 0. 그중 bottom 최대 = 가장 가까운.
 * - 아래: top >= height. 그중 top 최소 = 가장 가까운.
 * 부분만 보이는 항목은 벗어남 아님.
 */
export function computeUnreadJump(items: UnreadItemRect[], viewport: { height: number }): UnreadJumpResult {
  let aboveIndex: number | null = null;
  let aboveBottom = -Infinity;
  let belowIndex: number | null = null;
  let belowTop = Infinity;
  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    if (it.bottom <= 0) {
      if (it.bottom > aboveBottom) { aboveBottom = it.bottom; aboveIndex = i; }
    } else if (it.top >= viewport.height) {
      if (it.top < belowTop) { belowTop = it.top; belowIndex = i; }
    }
  }
  return { aboveIndex, belowIndex };
}
