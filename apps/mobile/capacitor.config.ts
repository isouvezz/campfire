import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'net.likelion.campfire',
  appName: 'Campfire',
  webDir: 'www',
  server: {
    // 원격 셸: prod 웹을 그대로 로드. 캠프파이어 도메인만 in-app, 그 외 외부 브라우저.
    url: 'https://campfire.likelion.net',
    allowNavigation: ['campfire.likelion.net'],
    cleartext: false,
  },
  plugins: {
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
