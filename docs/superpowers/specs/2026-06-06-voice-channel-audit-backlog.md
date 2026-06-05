# 화상 채널 재구성 — 적대 감사 백로그 (MED/LOW)

- 작성일: 2026-06-06
- 관련: `feat/voice-channel-ux-redesign`, 설계 `2026-06-05-voice-channel-ux-redesign-design.md`, 계획 `2026-06-05-voice-channel-ux-redesign.md`
- 맥락: 구현 완료 후 5각도 적대 감사 수행. **CRITICAL 1 + HIGH 6**은 수정 완료(commit `23d2621d`, `8b5448a1`)했고, 그 수정이 유발한 회귀 2건(R1/R2)도 수정(commit `e5f95333`). 아래는 오너 결정에 따라 **이연한 MED/LOW**.

## 수정 완료 (참고)
- **C1** FloatingVoiceBar iOS 홈인디케이터 클리핑 → safe-area bottom.
- **H1** 프리조인 카메라 이중점유 → 음성채널 보는 중 `isInRoom` 처리.
- **H2** FloatingVoiceBar 크로스클래스 복귀 깨짐 → 채널 소속 classId 사용.
- **H3** 접속 중 다른 채널에서 컨트롤바 중복 → 활성 음성채널 ChatPanel만 슬롯 렌더.
- **H4** 모바일 시트 그리드 safe-area 클리핑.
- **H5** 시트 `role=dialog`·`aria-modal`·Escape·포커스·body 스크롤락(→ M7 동시 해결).
- **H6** Android 백버튼으로 시트 닫기(`pushBackHandler`).
- **M5**(터치타깃) FloatingVoiceBar 퇴장·시트 닫기 44px 확보 → 해결.
- **R1/R2**(회귀) ChatPanel inset 재측정 / 프리조인 dead captureStream 정리.

## 이연: MEDIUM
- **M1 — 모바일 시트 닫힘 시 원격 비디오 대역폭 낭비.** 시트가 닫혀 `#vc-grid-slot`이 없으면 그리드는 미렌더이나 원격 카메라 트랙은 계속 구독·다운로드. 근본: `LiveKitRoom`에 `adaptiveStream` 미설정(`VoiceRoom.tsx`), `VoiceTile`이 `onlySubscribed:false`. 대응: `adaptiveStream` 활성화 또는 시트 닫힘 시 비디오 구독 해제.
- **M2 — stale `joinError`가 다른 채널 프리조인에 노출.** `useVoiceChannel.joinError`는 전역이고 `join()` 시작에서만 초기화. 다른 화상채널로 네비게이션 시 미초기화. 대응: `selectedChannel` 변경 시 `joinError` 클리어.
- **M3 — 전역 `isConnecting`이 사이드바 모든 화상채널 클릭을 `disabled`.** 이제 클릭=네비게이션뿐인데 `disabled={voiceIsConnecting}` 잔존(`ChatSidebar.tsx`). 느린 join 중 음성 네비 잠김. 대응: `disabled` 제거(네비게이션은 항상 허용).
- **M4 — 활성 채널 보던 중 퇴장 시 프리조인 프리뷰가 카메라 재점유.** 퇴장하면 같은 화면이 프리조인으로 바뀌며 `LecturePrejoin`이 즉시 카메라 프리뷰를 켬(불빛 재점등). 대응: 퇴장 직후엔 자동 프리뷰 보류(명시적 재입장 동작 시 켜기) 또는 퇴장 후 다른 화면으로 이동.
- **M6 — 모바일 시트 트리거(`bottom-20 z-40`)가 컨트롤바(`z-30`)와 수직 겹침.** 활성 음성채널을 모바일에서 볼 때 트리거가 컨트롤바 우측 버튼을 가릴 수 있음. 대응: 트리거 위치/표시 조건 조정(활성 채널 보는 중엔 숨김 등).
- **M8 — Toast(`bottom-4 right-4 z-100`)가 FloatingVoiceBar(`z-40`)를 최대 6초 가림.** 통화 중 토스트 발생 시 퇴장 버튼 일시 가림. 대응: FloatingVoiceBar를 toast와 다른 모서리로, 또는 toast 컨테이너에 음성바 회피 오프셋.

## 이연: LOW
- **L1 — 시트 `open`이 브레이크포인트 교차 시 미초기화** → 데스크톱 갔다 모바일 복귀 시 시트 자동 재오픈. 대응: `isDesktop` 변화 시 `setOpen(false)`.
- **L2 — 데스크톱 리로드 시 그리드 한 프레임 빈 화면**(`useIsDesktop` false→true). `vc-grid-slot-changed`로 self-heal하나 순간 플래시. 대응: SSR-safe 초기값 또는 스켈레톤.
- **L3 — FloatingVoiceBar 장식 점 `aria-hidden` 누락**, 복귀 버튼 접근명에 이모지(🔊) 낭독. 대응: 점에 `aria-hidden`, 버튼에 명시 `aria-label`.
- **L4 — 화상채널 클릭 시 `renderChatPanel(null)` 1프레임 빈 채팅 플래시.** 텍스트 채널의 플리커 가드가 VOICE 경로 미적용. 대응: VOICE 경로에도 동일 가드.
- **L5 — 토큰 갱신이 라이브 세션에 미적용**(무해). `Room.connect`가 이미 연결 시 early-return이라 갱신 토큰은 다음 재연결에만 의미. 동작 영향 없음.

## 구조적 주의 (감시 항목)
- 슬롯 유일성(`#vc-grid-slot`)이 **React 19 auto-batching**(두 `useIsDesktop` 훅의 동시 setState 병합)에 의존. React 다운그레이드 시 데스크톱/모바일 게이트가 다른 커밋에서 갈라져 중복 슬롯 가능 — 잠재 취약. 현 버전에선 안전.

## 미수행 검증
- **런타임/실기기 QA 전무**(워크트리에 앱 실행 환경 없음). 위 수정은 모두 정적 분석·타입/린트/단위테스트 기준. 머지·배포 전 실제 화면·iOS/Android 실기기·캡쳐 활성 클래스에서의 카메라 동작 확인 필요.
