export type GuideBrowser = 'chromium' | 'safari' | 'firefox' | 'other';

export interface PermissionUnblockGuide {
  browser: GuideBrowser;
  steps: string[];
}

/**
 * userAgent → 카메라·마이크 차단 해제 단계(한국어). 데스크톱 중심, 기타는 generic.
 * 판정 순서 주의: Chrome/Edge UA에도 'Safari' 토큰이 있어 Chromium·Firefox를 먼저 판정.
 */
export function getPermissionUnblockGuide(userAgent: string): PermissionUnblockGuide {
  const ua = userAgent;
  if (/Edg\//.test(ua) || /Chrome\//.test(ua) || /Chromium\//.test(ua)) {
    return {
      browser: 'chromium',
      steps: [
        '주소창 왼쪽의 자물쇠(또는 설정·튜너) 아이콘을 클릭하세요.',
        "카메라·마이크를 '허용'으로 변경하세요.",
        '페이지를 새로고침하세요.',
      ],
    };
  }
  if (/Firefox\//.test(ua)) {
    return {
      browser: 'firefox',
      steps: [
        '주소창 왼쪽의 권한(카메라) 아이콘을 클릭하세요.',
        "차단된 카메라·마이크의 'X'(차단 해제)를 클릭하세요.",
        '페이지를 새로고침하세요.',
      ],
    };
  }
  if (/Safari\//.test(ua)) {
    return {
      browser: 'safari',
      steps: [
        'Safari 메뉴 → 설정 → 웹사이트로 이동하세요.',
        "카메라·마이크에서 이 사이트를 '허용'으로 변경하세요.",
        '페이지를 새로고침하세요.',
      ],
    };
  }
  return {
    browser: 'other',
    steps: [
      '브라우저 주소창의 권한/설정에서 이 사이트의 카메라·마이크 차단을 해제하세요.',
      '페이지를 새로고침하세요.',
    ],
  };
}
