# UX 적대 감사 후속 작업 계획 (2026-06-07)

실사용자 런치 D-1 4축 UX 적대 감사 결과 처리 계획. **제외**: #1 카테고리 "null"(운영 결정), #3 녹화 표시(가입·약관 동의로 갈음).

원칙: 런치 영향 큰 강의 신뢰성부터. PR 단위 응집·리뷰 가능하게. 각 PR 후 spec/품질 리뷰. 강의(video)·소켓 일부는 Review Gate 인접 — 동작변경 주의.

---

## PR-A1 — 강의 신뢰성 (LAUNCH 우선) 🔴
**Files**: `apps/web/src/features/video/components/VideoPanel.tsx`, `VideoRoom.tsx`, `LecturePrejoin.tsx`, `apps/web/src/features/video/hooks/useLiveKit.ts`

1. **강의 열기 무음 실패**(VideoPanel.tsx:173-179): `fetch(.../lecture/open)`이 `res.ok` 미확인+`catch{}`로 삼킴. → `res.ok` 확인, 실패 시 **입장 중단 + 에러 토스트**("강의 열기에 실패했습니다. 다시 시도해주세요."). 성공 시에만 onConnect.
2. **#6 단독 강사 '퇴장' = 전체 종료 경고**(VideoRoom.tsx:1268-1284): 현재 참여 모더레이터 수 ≤1이면 confirm 문구를 "유일한 강사입니다. 나가면 강의가 자동 종료됩니다. 계속할까요?"로.
3. **#6 종료/끊김 다이얼로그 다른 참가자 노출**(VideoRoom.tsx FullRoomBody onDisconnected ~500-509 + closedByHost 오버레이 606): 현재 `ROOM_DELETED`만 "강의가 종료되었습니다" 2.5s 오버레이. **다른 disconnect 사유(네트워크·서버)는 무음으로 빈 prejoin 복귀** → 사유를 prejoin으로 전달해 "연결이 끊겼습니다. 다시 참여하려면 아래 버튼을 누르세요." 노출. `useLiveKit`에 lastDisconnectReason 상태 추가, LecturePrejoin에 prop으로 안내.
4. **강의 prejoin 버튼 잘림**(LecturePrejoin.tsx:155 root): `flex h-full ... justify-center` 스크롤 컨테이너 없음 → 짧은화면/가로모드서 '강의 참여' 버튼 잘림. → `overflow-y-auto` 추가(+ `min-h-0`).
5. **prejoin getUserMedia 로딩 상태**(LecturePrejoin.tsx:139-152): 권한 대기 중 "카메라 없음"/빈 드롭다운 깜빡. → `acquiring` 상태로 "카메라·마이크 확인 중…" 표시.

**검증**: typecheck/lint, 강의 입장·열기·끊김 시나리오 코드추적. 런타임은 배포 후 실기기.

## PR-A2 — 강의 명확성/모바일 🟠
**Files**: `VideoRoom.tsx`, `MobileCallBar.tsx`
6. **화면공유 모바일 숨김**(VideoRoom.tsx:1205 `hidden sm:flex`): 모바일 컨트롤바에 화면공유 노출(또는 MoreActionsMenu에 명확 표기).
7. **카메라 OFF 시각 구분**(VideoRoom.tsx:1180 `bg-control/50`): mic-off처럼 구분되는 색(`bg-zinc-700` 등)으로.
8. **mic-off 토스트 재입장 시 재표시**(VideoRoom.tsx:1011): sessionStorage(세션당 1회) → join당 1회(onDisconnect서 클리어).
9. **MobileCallBar 카메라 토글 useCameraStore 동기화**(MobileCallBar.tsx:78-81): `setCameraEnabled`만 호출·`useCameraStore.setUserEnabled` 누락 → 출석캡쳐 오동기. VideoRoom handleToggleCam과 동일하게 store 동기화 추가. (출석 정확성 — 취약영역, 신중)
10. **PiP/콜바 터치 타깃 44px**(CameraPiP.tsx:280-300, VideoRoom PiP 1764-1786, MobileCallBar h-9): `p-2`/size-16/`h-10 w-10`.
11. **라벨/카피**: "조감 모드(7×7)" 툴팁("최대 49명"), "준비 중"→"강의 전"(시계 아이콘), AI토글 "끄면 녹화만 저장"→"끄면 AI요약·STT 없이 영상만 저장", 참가자 패널 역할 배지(강사/조교).

## PR-B — 채팅 모바일 패리티·인터랙션 🟠
**Files**: `ThreadPanel.tsx`, `MessageList.tsx`, `PinPanel.tsx`, `ReactionBar.tsx`, `MarkdownContent.tsx`, `FileAttachment.tsx`
12. **#4 스레드 답글 액션 모바일 불가**(ThreadPanel.tsx:107-119, hover 전용·터치핸들러 0): MessageList 롱프레스 바텀시트 패턴 이식 + 액션셋(copy/pin/report)도 메인목록과 통일.
13. **핀 해제 모바일**(PinPanel.tsx:138-143 hover 전용): 터치서 상시 노출.
14. **첫 리액션 낙관 피드백**(ReactionBar.tsx:91 reactions=0이면 unmount → 첫 리액션 무피드백): 메시지 레벨 낙관 칩.
15. **@word 평문 오탐**(MarkdownContent.tsx:205 `@[\S]+` → 이메일 `foo@x.com`이 가짜 멘션): 알려진 멤버 매칭 시에만, 또는 `.` 포함 토큰 제외.
16. **cross-origin 첨부 다운로드 SPA 이탈**(FileAttachment.tsx:126-133): `target="_blank" rel="noopener"` 추가(또는 upload route가 비-inline 전체에 Content-Disposition: attachment).
17. **롱프레스 시트 max-height**(MessageList.tsx:478): `max-h-[85dvh] overflow-y-auto`.

## PR-C — `window.confirm()` → ConfirmDialog 일괄 (8곳) 🟡
**Files**: ChatPanel.tsx:463, WebhookBotsCard.tsx:126/142, AutoMessageList.tsx:39, GroupsTab.tsx:157, MembersTab.tsx:96, ReportsTab.tsx:85, CreateChannelModal.tsx:128, ParticipantsPanel.tsx:314
18. 8개 네이티브 confirm을 기존 `ConfirmDialog`로 통일(멀티라인은 description prop).
19. **데스크톱 메시지 삭제 확인**(MessageList.tsx:460, 모바일만 ConfirmDialog 있음) — 같은 패턴으로 데스크톱도 확인창.

## PR-D — 상태·접근성·비주얼 🟡
**Files**: `useMessages.ts`, `page.tsx`, `AppShell.tsx`, `UserProfilePopup.tsx`, `SidebarShell.tsx`, `ProfileFooter.tsx`, 로딩/빈상태 컴포넌트들
20. **메시지 fetch 실패 = 빈 채널처럼 보임**(useMessages.ts:113): fetchError 상태 + MessageList에 "불러오지 못했습니다 — 다시 시도" 재시도.
21. **포커스 트랩/aria**: UserProfilePopup(role=dialog/aria/Esc/useFocusTrap), 모바일 SidebarShell(useFocusTrap), ProfileFooter 프로필 버튼 aria-label.
22. **음성그리드 라이트 검은섬**(AppShell.tsx:1315 `bg-[#1e1f22]`): 의미토큰/의도 주석.
23. **no-class 빈 상태**(page.tsx): 아이콘+안내+문의 링크 카드. 채널목록 로드실패 인-시투 재시도.
24. **로딩 일관성**(MembersTab:136·RecordingsView 텍스트→스켈레톤/스피너), 에러 대비(`text-red-400`→`text-red-600`), 에러 토스트 지속(3s→6-8s), 빈상태 안내(DM·비매니저), 카피("열람 할"→"열람할").

## 별도 — 설계 필요 (이번 범위 밖, 후속 스펙)
- **'답글'을 구조적 참조로**(ChatPanel.tsx:843, 현재 평문 인용·클릭이동/알림 없음): replyToId 저장 + 클릭가능 인용 헤더 + 선택적 멘션 알림. 스키마/기능 변경이라 별도 브레인스토밍.

## 실행 순서·타이밍
1. **PR-A1**(런치 신뢰성) — 우선, 가능하면 런치 전.
2. PR-B, PR-A2, PR-C, PR-D — 런치 후 며칠에 걸쳐. Subagent-Driven 각 PR 구현+리뷰.
3. 별도 '답글' 설계는 차주.
- 모든 PR 무동작변경 외엔 적대 감사. 강의/소켓은 Review Gate 인접 — 신중.
