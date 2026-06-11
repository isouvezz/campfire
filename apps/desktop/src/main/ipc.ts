export const IPC = {
  setBadge: 'campfire:set-badge',
  deepLink: 'campfire:deep-link',
  notificationActivated: 'campfire:notification-activated',
  focusAndNavigate: 'campfire:focus-and-navigate',
  setCallActive: 'campfire:set-call-active',
  // 화면공유 소스 피커 모달 ↔ 메인
  pickerSources: 'campfire:picker-sources',
  pickerChoose: 'campfire:picker-choose',
  // 자동업데이트: 다운로드 완료 알림(메인→웹) / 즉시 재시작 설치 요청(웹→메인)
  updateDownloaded: 'campfire:update-downloaded',
  restartToUpdate: 'campfire:restart-to-update',
} as const;
