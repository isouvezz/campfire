import type { ReactNode } from 'react';
import styles from './landing.module.css';

// 시드 기반 결정적 PRNG(mulberry32) — 서버/클라 동일 별 배치(하이드레이션 일치).
function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 불규칙하게 흩뿌려진 별 — 그리드 타일 반복 없이 랜덤 좌표. 한 번만 생성.
const STARS = (() => {
  const rand = mulberry32(20260608);
  return Array.from({ length: 54 }, (_, id) => {
    const hue = rand();
    const rgb = hue < 0.72 ? '190,205,240' : hue < 0.87 ? '255,200,140' : '200,160,255';
    return {
      id,
      left: rand() * 100,
      top: rand() * 100,
      size: rand() < 0.25 ? 2 : 1.3,
      color: `rgba(${rgb}, ${(0.4 + rand() * 0.5).toFixed(2)})`,
    };
  });
})();

/**
 * 공용 우주 배경 — 대각선 네이비→보라 그라데이션 + 불규칙 별 + 별자리(위쪽 2개는 하향).
 * 랜딩·로그인·초대수락 페이지가 공유. children은 배경 위(z-10)에 배치되도록 consumer가 처리.
 * 고정 다크(테마 무관) — 브랜드 진입 화면 일관성.
 */
export function SpaceBackground({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`${styles['bg']} ${className}`}>
      {/* 불규칙 랜덤 별(트윙클) */}
      <div className={styles['stars']} aria-hidden>
        {STARS.map((s) => (
          <span
            key={s.id}
            className={styles['star']}
            style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size, background: s.color }}
          />
        ))}
      </div>
      {/* 별자리 — 위쪽 2개는 translate로 하향(와이드 가시성), 아래 2개는 그대로 */}
      <svg className={styles['constellation']} viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <g stroke="rgba(120,150,220,0.25)" strokeWidth="1" fill="rgba(150,180,240,0.8)">
          <g transform="translate(0, 110)">
            <path fill="none" d="M60 90 L220 160 L130 290 L60 90 M220 160 L380 100 M380 100 L490 200" />
            <circle cx="60" cy="90" r="3" /><circle cx="220" cy="160" r="3" /><circle cx="130" cy="290" r="2.5" /><circle cx="380" cy="100" r="2.5" /><circle cx="490" cy="200" r="2" />
          </g>
          <g transform="translate(0, 110)">
            <path fill="none" d="M800 70 L920 160 L830 280 L800 70 M920 160 L770 190" />
            <circle cx="800" cy="70" r="3" /><circle cx="920" cy="160" r="3" /><circle cx="830" cy="280" r="2.5" /><circle cx="770" cy="190" r="2" />
          </g>
          <g>
            <path fill="none" d="M150 760 L300 700 L260 560 M300 700 L470 740" />
            <circle cx="150" cy="760" r="2.5" /><circle cx="300" cy="700" r="3" /><circle cx="260" cy="560" r="2" /><circle cx="470" cy="740" r="2.5" />
          </g>
          <g>
            <path fill="none" d="M720 820 L850 720 L930 840 M850 720 L760 620" />
            <circle cx="720" cy="820" r="2.5" /><circle cx="850" cy="720" r="3" /><circle cx="930" cy="840" r="2.5" /><circle cx="760" cy="620" r="2" />
          </g>
        </g>
      </svg>
      {children}
    </div>
  );
}
