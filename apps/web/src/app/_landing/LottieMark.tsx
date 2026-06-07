'use client';

import { useEffect, useState } from 'react';
import Lottie from 'lottie-react';
import animationData from './campfire-lottie.json';

/**
 * 히어로 상단 브랜드 로티(불꽃 이모지 대체). 500×690 비율 유지, 높이 기준 표시.
 *
 * lottie-web은 document에 접근하므로 SSR/초기 렌더에선 동일 크기의 플레이스홀더만 두고,
 * 마운트(클라) 후에만 <Lottie>를 렌더한다. (next/dynamic ssr:false는 Suspense 경계가
 * 없으면 BailoutToCSR이 페이지 전체 SSR을 무력화해, 히어로 본문이 서버 HTML에서 누락됨.)
 * prefers-reduced-motion 사용자는 애니메이션 없이 첫 프레임만 정지 표시.
 */
export default function LottieMark() {
  const [mounted, setMounted] = useState(false);
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    setReduce(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
    setMounted(true);
  }, []);

  if (!mounted) return <div className="h-[148px]" aria-hidden />;

  return (
    <Lottie
      animationData={animationData}
      loop={!reduce}
      autoplay={!reduce}
      style={{ height: 148, width: 'auto' }}
      aria-hidden
    />
  );
}
