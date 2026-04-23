# User Profile & Status Feature Specification

## Overview

Discord 좌측 하단 사용자 패널과 동일한 UX를 구현한다.
사이드바 하단의 사용자 영역을 클릭하면 프로필 수정, 상태 변경, 로그아웃 등의 기능에 접근할 수 있다.

## 기능 요구사항

### 1. 사용자 상태 (User Status)

| 상태 | 아이콘 색상 | 설명 |
|------|-----------|------|
| ONLINE | 초록 | 기본 상태 (접속 시 자동) |
| IDLE | 노랑 | 자리비움 (수동 설정 또는 5분 비활성 시 자동) |
| DND | 빨강 | 방해금지 (알림 음소거) |
| INVISIBLE | 회색 | 오프라인으로 표시되지만 실제론 접속 중 |

### 2. 커스텀 상태 메시지

- 자유 텍스트 입력 (최대 50자)
- 이모지 선택 가능 (상태 앞에 표시)
- 만료 시간 설정 (30분/1시간/4시간/오늘만/수동 해제)
- 사이드바, DM 목록, 프로필 팝업에서 표시

### 3. UserPanel 팝업 (사이드바 하단)

클릭 시 위로 팝업이 열리며 다음 항목 표시:

```
┌─────────────────────────┐
│ 🟢 김강사               │ ← 아바타 + 이름 + 상태
│ "수업 준비 중"          │ ← 커스텀 상태 메시지
├─────────────────────────┤
│ 🟢 온라인               │
│ 🟡 자리비움             │
│ 🔴 방해금지             │
│ ⚫ 오프라인으로 표시     │
├─────────────────────────┤
│ 😀 상태 설정하기...     │ ← 커스텀 상태 입력
├─────────────────────────┤
│ ⚙️ 프로필 설정          │ ← 기존 ProfileSettingsModal
│ 🚪 로그아웃             │
└─────────────────────────┘
```

### 4. 상태 표시 위치

| 위치 | 표시 내용 |
|------|----------|
| 사이드바 UserPanel | 아바타 옆 상태 점 + 상태 텍스트 |
| 사이드바 DM 목록 | 상대방 아바타 옆 상태 점 색상 |
| 사이드바 음성 채널 참여자 | 상태 점 색상 |
| UserProfilePopup | 상태 + 커스텀 메시지 |
| 메시지 목록 아바타 | (Phase 2 — 성능 고려 후) |

## 기술 설계

### DB Schema 변경

```prisma
model User {
  // 기존 필드...
  status          UserStatus  @default(ONLINE)
  statusMessage   String?     @map("status_message") @db.VarChar(50)
  statusEmoji     String?     @map("status_emoji") @db.VarChar(10)
  statusExpiresAt DateTime?   @map("status_expires_at")
}

enum UserStatus {
  ONLINE
  IDLE
  DND
  INVISIBLE
}
```

### API 변경

**PATCH /api/v1/users/me** — 기존 엔드포인트 확장:
```json
{
  "name": "새이름",
  "status": "DND",
  "statusMessage": "수업 중",
  "statusEmoji": "📚",
  "statusExpiresAt": "2026-04-23T15:00:00Z"
}
```

### Socket 이벤트

**Client → Server:**
- `user:status:update` — 상태 변경 시 emit

**Server → Client:**
- `user:status:changed` — 같은 클래스 사용자에게 브로드캐스트

### Presence 연동

기존 `usePresence` 훅의 `isOnline(userId)` → `getUserStatus(userId)` 확장.
반환값: `{ status: UserStatus, statusMessage?: string, statusEmoji?: string }`

### 자동 상태 전환

- 접속 시: ONLINE (INVISIBLE 설정이 아닌 경우)
- 5분 비활성: ONLINE → IDLE (마우스/키보드 이벤트 감지)
- 활성 복귀: IDLE → ONLINE
- 연결 해제: → OFFLINE (서버에서 설정)
- 상태 만료: statusExpiresAt 도달 시 → 상태 메시지 초기화

### 컴포넌트 구조

```
UserPanel (사이드바 하단)
  └─ UserStatusPopup (클릭 시 팝업)
       ├─ StatusSelector (온라인/자리비움/방해금지/오프라인)
       ├─ CustomStatusForm (이모지 + 메시지 + 만료)
       ├─ ProfileSettingsButton → ProfileSettingsModal
       └─ LogoutButton

StatusIndicator (재사용 컴포넌트)
  - 아바타 옆 상태 점 (색상: 초록/노랑/빨강/회색)
  - Sidebar, DM list, VoiceChannel 등에서 사용
```

## 구현 순서

1. Prisma 스키마에 status 필드 추가 + 마이그레이션
2. PATCH /api/v1/users/me 확장
3. Presence 소켓 핸들러에 상태 브로드캐스트 추가
4. StatusIndicator 공용 컴포넌트
5. UserStatusPopup 컴포넌트
6. UserPanel 리팩토링 (클릭 → 팝업)
7. usePresence 훅 확장 (상태 정보 포함)
8. 자동 IDLE 전환 (activity detector)
9. 사이드바 DM/음성 채널에 상태 점 반영
10. 커스텀 상태 만료 처리
