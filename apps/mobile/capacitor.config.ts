import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize } from '@capacitor/keyboard';

const config: CapacitorConfig = {
  appId: 'net.likelion.campfire',
  appName: 'Campfire',
  webDir: 'www',
  server: {
    // 원격 셸: prod 웹의 앱 진입점(/c)을 로드. 루트 /는 공개 랜딩이라 앱은 /c로 바로 진입.
    // (구버전 빌드가 /를 로드해도 랜딩의 클라 가드가 /c로 보내므로 backward-compat 유지.)
    // 캠프파이어 도메인만 in-app, 그 외 외부 브라우저.
    url: 'https://campfire.likelion.net/c',
    allowNavigation: ['campfire.likelion.net'],
    cleartext: false,
  },
  plugins: {
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
    // 키보드가 뜰 때 WebView 프레임을 키보드 위 영역으로 축소 → 100dvh 레이아웃이 그에 맞게
    // 재계산되어 헤더/리스트/입력창이 키보드 위에 정렬됨. 미설정 시 WebView가 키보드 뒤까지
    // 깔린 채 WebKit이 포커스 가시화로 문서를 강제 스크롤 → 전송 시 화면이 튕기는 회귀 원인.
    Keyboard: { resize: KeyboardResize.Native },
    SplashScreen: {
      launchAutoHide: false,        // 웹이 준비 신호 줄 때까지 유지
      backgroundColor: '#1e1f22',   // 앱 배경과 일치 (www/index.html, globals.css와 동일 톤)
      showSpinner: false,
      launchFadeOutDuration: 200,
    },
  },
};

export default config;
