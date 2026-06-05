/**
 * 소켓 연결 상태에 따라 상단에 무엇을 보여줄지 결정하는 순수 함수.
 *
 * - 'none'         : 연결됨 또는 표시할 것 없음
 * - 'loading'      : 앱 재개(슬립→복귀) 직후 재연결 중 — 차분한 "연결 중…" 로딩
 * - 'disconnected' : 지속(2.5s↑) 미연결 — 진짜 장애로 간주, 빨간 끊김 배너
 *
 * 슬립→재개 시 재연결은 정상 과정인데 빨간 "끊어졌습니다"가 오래 떠 불안감을 줬다.
 * 재개 직후 grace 동안엔 로딩으로 대체하고, grace를 넘겨도 미연결이면 그때 장애 배너로 폴백한다.
 */
export type ConnectionBannerState = 'none' | 'loading' | 'disconnected';

export function connectionBannerState(opts: {
  /** 소켓이 현재 연결되어 있는지 */
  isConnected: boolean;
  /** 앱 재개 직후 grace 윈도 안인지(네이티브 resume 신호로 set) */
  justResumed: boolean;
  /** 미연결이 2.5s 이상 지속됐는지(useSustainedDisconnect) */
  sustainedDisconnect: boolean;
}): ConnectionBannerState {
  if (opts.isConnected) return 'none';
  if (opts.justResumed) return 'loading';
  if (opts.sustainedDisconnect) return 'disconnected';
  return 'none';
}
