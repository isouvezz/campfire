# 멘션 인앱 토스트 (우측 상단)

**날짜**: 2026-05-28
**상태**: 승인됨 (오너)
**브랜치**: `feat/mention-inapp-toast`

## 배경 / 목표

슬랙처럼 본인이 멘션되거나 DM을 받았을 때 **앱 안 우측 상단에 알림 토스트**를 띄운다.

다른 세션 디버깅 결과, 브라우저(OS) 알림은 `document.hasFocus()` 게이트 때문에 **탭이 포커스 상태면 설계상 억제**된다(정상 동작). 즉 "앱을 보고 있을 때"는 OS 알림이 원래 안 뜬다. 인앱 토스트는 바로 이 갭을 메우며, **클라이언트 전용**이라 보류 중인 소켓 Review Gate 영역을 건드리지 않는다.

## 결정 사항 (오너 합의)

1. 트리거: **멘션(@나·내그룹·@all) + DM**, 단 **현재 보고 있는 채널 제외**, **DnD 시 제외**.
2. 포커스 동작: **탭이 보일 때 인앱 토스트 / 숨김일 때 기존 OS 알림**.
3. 멘션 판정: **권위 신호 `isMentionForUser`로 통일**(인앱·OS 양쪽). 기존 `content.includes('@이름')` 문자열 매칭 제거.

## 트리거 (AppShell 소켓 핸들러 개편)

`chat:message:received` 수신 시:

```
if (!shouldNotifyMention({ payload, currentUserId, activeChannelId, isDnd: isSelfDnd() })) return;
if (document.visibilityState === 'visible') pushMentionToast(...);   // 인앱
else showBrowserNotification(...);                                   // OS (기존)
```

`shouldNotifyMention` = `isMentionForUser(payload, currentUserId)` && `payload.channelId !== activeChannelId` && `!isDnd`.

- payload는 PR1–3로 이미 `mentionedUserIds`/`mentionsEveryone`/`isDirectMessage`/`userAvatarUrl`를 포함.
- DM 여부는 `payload.isDirectMessage`로 판정(채널 룩업 폴백 가능).

## 인앱 토스트 컴포넌트 (신규 `MentionToastStack`)

- 위치: **우측 상단**(`fixed top-4 right-4`), 기존 하단 유틸 `Toast`와 별도 스택.
- 내용: 아바타 + 보낸이 이름 + 제목(`멘션했습니다` / `DM`) + 메시지 미리보기(1–2줄) + 채널 라벨(`#일반` 또는 `DM`).
- 동작: 클릭 → 해당 채널/메시지 이동(기존 url 로직 재사용). X 닫기. **6초 자동 소멸**. 최대 4개 스택(초과 시 오래된 것 제거).
- 접근성: `role="status"` + `aria-live="polite"`, 닫기 버튼 `aria-label`.

## 데이터/구현

- AppShell이 토스트 상태(배열) 보유 → 핸들러에서 push(+자동 소멸 타이머), `<MentionToastStack toasts onSelect onDismiss />` 렌더.
- `MentionToastData`: `{ id, sender, avatarUrl, senderId, preview, channelLabel, isDm, url }`.
- 채널명/url은 AppShell `channelsRef` 룩업(기존 핸들러와 동일).
- **클라이언트 전용** — 소켓/서버/스키마 무변경. Review Gate 미해당.

## 테스트

- 순수 헬퍼 `shouldNotifyMention` 단위테스트: 멘션 true/false, 현재 채널 제외, DnD 제외, DM/@all/그룹 케이스.
- `MentionToastStack` 렌더: 보낸이·미리보기 표시, 클릭 시 onSelect(url) 호출, 닫기 시 onDismiss 호출, 빈 배열 시 미렌더.

## 비범위 (Review Gate / 별도 보류 건)

- "이번 세션에 안 연 클래스"의 멘션 실시간 수신(소켓 룸 구독 확장) — 소켓 Review Gate, 보류 유지. 인앱 토스트가 악화시키지 않음.
- OS 알림 자체의 권한/룸 심화 디버깅 — 보류.
- 토스트 사운드/뱃지 카운트 연동 — 미포함.
