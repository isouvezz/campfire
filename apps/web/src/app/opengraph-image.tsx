import { ImageResponse } from 'next/og';

// 공개 랜딩/사이트 공유 미리보기용 OG 이미지(브랜드 워드마크 + 캠프파이어 웜 그라데이션).
// 정적 자산 없이 런타임 생성. 한글 폰트 임베드 회피 위해 워드마크는 라틴(CAMPFIRE)만 사용.
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'CAMPFIRE';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'white',
          fontWeight: 800,
          letterSpacing: '-0.03em',
          background:
            'radial-gradient(125% 85% at 50% 112%, rgba(249,115,22,0.55) 0%, rgba(154,52,18,0.3) 32%, #17120d 68%)',
        }}
      >
        <div style={{ fontSize: 132 }}>CAMPFIRE</div>
      </div>
    ),
    { ...size },
  );
}
