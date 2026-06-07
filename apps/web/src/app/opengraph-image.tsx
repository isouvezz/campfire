import { ImageResponse } from 'next/og';

// 공개 랜딩/사이트 공유 미리보기용 OG 이미지(브랜드 워드마크 + 우주/별자리 그라데이션 — 랜딩 배경과 통일).
// 정적 자산 없이 런타임 생성. 한글 폰트 임베드 회피 위해 워드마크는 라틴(CAMPFIRE)만 사용.
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'CAMPFIRE';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'white',
          fontWeight: 800,
          letterSpacing: '-0.03em',
          backgroundColor: '#0e1a3a',
          backgroundImage: 'linear-gradient(135deg, #0a1626 0%, #0e1a3a 38%, #181138 68%, #241546 100%)',
        }}
      >
        <div style={{ fontSize: 132 }}>CAMPFIRE</div>
      </div>
    ),
    { ...size },
  );
}
