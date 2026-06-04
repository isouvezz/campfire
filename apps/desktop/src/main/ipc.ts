export const IPC = {
  setBadge: 'campfire:set-badge',
  deepLink: 'campfire:deep-link',
  notificationActivated: 'campfire:notification-activated',
  focusAndNavigate: 'campfire:focus-and-navigate',
  setCallActive: 'campfire:set-call-active',
  // 화면공유 소스 피커 모달 ↔ 메인
  pickerSources: 'campfire:picker-sources',
  pickerChoose: 'campfire:picker-choose',
} as const;
