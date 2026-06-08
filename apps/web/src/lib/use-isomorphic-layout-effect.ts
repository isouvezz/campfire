import { useEffect, useLayoutEffect } from 'react';

// 클라이언트에선 useLayoutEffect(커밋 직후 동기 실행), 서버(SSR)에선 useEffect로 대체해
// "useLayoutEffect does nothing on the server" 경고를 피한다.
// 자식 컴포넌트의 passive effect보다 먼저 상태를 확정해야 하는 경우에 쓴다.
export const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
