# 권한 모델 재구성 설계 (표시순서 ↔ 권한 분리, 2-tier)

> 작성: 2026-05-27 / 상태: 설계 확정(구현 대기)

## 배경 / 목표

현재 클래스 역할 권한은 강사(INSTRUCTOR) ≥ 보조강사(ASSISTANT) ≥ 매니저(MANAGER) > 멘토(MENTOR) > 수강생(STUDENT) 형태로, `isManagementRole`(= INSTRUCTOR·ASSISTANT·MANAGER)이 단일 권한 게이트다. 운영 정책 변경으로:

1. **매니저(MANAGER)가 클래스 내 최상위 권한**이 되어야 한다.
2. **강사·보조강사는 멘토·수강생 수준으로 권한을 낮추되**, **'강의(화상)' 라이브 모더레이션 도구**는 유지한다.
3. **채팅 멤버목록의 표시 순서는 현행 유지**(강사 > 보조강사 > 매니저 > 멘토 > 수강생) — 권한과 무관하게.

즉 핵심은 **"표시 순서(rank)"와 "권한(capability)"의 분리**, 그리고 권한을 **2-tier**(클래스 관리 = MANAGER / 강의 라이브 모더레이션 = INSTRUCTOR·ASSISTANT·MANAGER)로 재정의하는 것.

## 현행 구조 (검토 결과)

- `packages/shared/src/role-presentation.ts`
  - `ROLE_ORDER` (INSTRUCTOR=0, ASSISTANT=1, MANAGER=2, MENTOR=3, STUDENT=4) — **표시 순서 전용**. 사용처: `MemberPanel`(채팅 멤버목록), `NearbyVideoPanel`(라운지), admin. 권한과 무관.
  - `MANAGEMENT_ROLES = ['INSTRUCTOR','ASSISTANT','MANAGER']`, `isManagementRole()` — **권한 게이트**. 앱 전반 **약 115개 호출처**.
- `isManagementRole` 호출처 분포: 채널 접근(비공개 bypass)·메시지 핀·멤버 강퇴/역할변경·클래스 설정·공지채널 작성·라운지 권한도구·화상 모더레이션(음소거·내보내기·손들기·출석·조감모드)·출입기록 등.
- 화상 모더레이터 UI는 단일 플래그 `showRecording = isManagementRole(classRole) && recordingEnabled`(VideoPanel.tsx:100)로 일괄 게이팅. 이 플래그가 손들기패널·조감모드·참가자 음소거/내보내기·전체음소거·출석까지 한꺼번에 켠다.
- ADMIN(`session.user.role === 'ADMIN'`)은 클래스 역할과 별개로 거의 모든 라우트에서 `isAdmin || isManagementRole(...)` 형태의 슈퍼유저.

## 설계

### 1. 역할 헬퍼 (role-presentation.ts)

- **`ROLE_ORDER` 변경 없음** — 표시 순서 유지.
- **`MANAGEMENT_ROLES = ['MANAGER']`**, `isManagementRole()` → MANAGER만 true. (기본 권한 게이트 = 클래스 관리 = 매니저 전용.)
- **신규 `LECTURE_MODERATOR_ROLES = ['INSTRUCTOR','ASSISTANT','MANAGER']` + `isLectureModerator(role)`** — 강의 라이브 모더레이션 전용 게이트(= 기존 `isManagementRole` 정의와 동일 집합).
- ADMIN은 user-level이라 이 헬퍼와 무관 — 기존 `isAdmin || …` 패턴 유지로 슈퍼유저 불변.

### 2. 권한 분류 원칙 (115개 호출처)

**기본값: `isManagementRole` 그대로 둔다 → 자동으로 MANAGER 전용이 된다.** 아래 "강의 라이브 모더레이션" 표면만 `isLectureModerator`로 교체한다. 출입기록은 명시적으로 MANAGER 유지.

| 영역 | 게이트 | 결과 |
|---|---|---|
| 채널 생성/수정/삭제, 공지채널 작성, 비공개채널 매니저 bypass, 메시지 핀, 멤버 강퇴/역할변경, 클래스 설정, **출입기록(lecture-attendance)**, 보이스채널 접근(비공개), 라운지 설정/맵업로드/감사/채팅삭제 | `isManagementRole` (변경 없음) | **MANAGER 전용** |
| **라이브 룸 모더레이션** (강의·보이스채널·라운지 공통): 조감모드, 참가자 마이크/영상 끄기, 손 내리기, 전체 음소거, 참가자 내보내기/전체 내보내기, 손들기 패널, breakout(조별 소회의실) 운영, **보이스채널 모더레이션**(VoiceRoom 모더레이터 도구), **라운지 권한도구**(메가폰·조감·zoom out·영역 청취·텔레포트 — `canUseLoungePowerTools`) | **`isLectureModerator`** (신규) | INSTRUCTOR·ASSISTANT·MANAGER |

**교체 대상 (강의 라이브 모더레이션 → `isLectureModerator`):**
- API: `app/api/v1/livekit/mute-all`, `livekit/remove-all`, `livekit/participant/*`(mute·lower-hand·remove) 의 `isInstructor = isManagementRole(...)` 게이트.
- UI: `VideoPanel.tsx`의 모더레이터 플래그(`showRecording = isInstructor && recordingEnabled` → `isLectureModerator(role) && recordingEnabled`)와 breakout self-select 분기(`!isInstructor`, 62행).
- `VideoRoom`/`ParticipantsPanel`/`MoreActionsMenu`: `canModerate`/`isModerator`로 전파되는 라이브 도구는 `showRecording`(=lecture moderator)을 따라감 — 추가 코드 변경 없음(상위 플래그만 바뀌면 전파).
- breakout 소켓 핸들러(`registerBreakoutHandlers`)에 role 게이트가 있으면 `isLectureModerator`로.
- **보이스채널**: `VoicePanel`/`VoiceRoom`의 모더레이터 플래그(`showRecording`, video와 동일 패턴)를 `isLectureModerator`로.
- **라운지**: `packages/shared/src/permissions/lounge-powers.ts`의 `canUseLoungePowerTools` 내부 `isManagementRole` → `isLectureModerator`. (라운지 설정/맵업로드/감사/채팅삭제 라우트는 `isManagementRole` 유지 = MANAGER.)

**출석/출입기록 분리:** 현재 `VideoRoom`의 출석 버튼은 `showRecording`에 묶여 있다(`onOpenAttendance={showRecording && classId ? …}`). 이를 분리해 **별도 prop `canViewAttendance`(= `isManagementRole`, MANAGER 전용)** 로 게이팅한다. `VideoPanel`이 `canViewAttendance`를 따로 계산해 전달. `lecture-attendance` API 라우트는 `isManagementRole`(MANAGER) 유지.

### 3. 표시 ↔ 권한 분리 (채팅 멤버목록)

`MemberPanel`은 `ROLE_ORDER`로 정렬(불변) → 강사가 목록 최상단. 단 멤버 관리 액션(강퇴·역할변경)은 `canManage`(= `isManagementRole` || ADMIN = MANAGER/ADMIN)로 게이팅 → 강사는 목록 상단에 보이되 관리 버튼 없음. 역할 뱃지·라벨(`ROLE_LABELS`) 불변.

### 4. 확정된 가정

- **ADMIN**: 전 영역 슈퍼유저 유지(변경 없음).
- **보이스 채널·라운지 모더레이션도 `isLectureModerator`(강사 유지)** — 라이브 룸 제어는 영상·보이스·라운지 공통으로 강사/보조강사/매니저. 단 **접근·설정·개인정보**(비공개 보이스채널 접근, 라운지 맵/설정/감사/채팅삭제)는 `isManagementRole`(MANAGER) 유지. (`voice/[channelId]/participants`의 isManagementRole은 비공개채널 접근 체크라 MANAGER 유지.)
- **breakout(조별 소회의실)**: 강의 진행의 일부로 보아 `isLectureModerator`. (강사가 조 편성·운영)

## 구현 시 주의 (리스크)

- **115개 호출처 전수 재분류가 핵심.** 기본은 무변경(자동 MANAGER화)이지만, 강의 모더레이션 표면을 빠짐없이 `isLectureModerator`로 바꿔야 강사가 강의 진행을 못 하는 회귀를 막는다. 구현 플랜에서 `isManagementRole` 전 호출처를 grep → 각각 {MANAGER 유지 / lecture-moderator 교체 / attendance 분리} 버킷으로 분류한 표를 만든다.
- **`MANAGEMENT_ROLES` 직접 사용처도 함께 재정의 영향을 받는다** (`isManagementRole` 외 직접 `role: { in: MANAGEMENT_ROLES }` 쿼리): `classes/[classId]/leave`(마지막 관리자 이탈 가드), `lib/permissions/accessible-channels`(관리자 채널 접근성), `socket/group-mention-fanout`·`fanout-all-mention`(@전체/@채널 멘션 fanout 대상), admin constants. 모두 클래스 관리/접근 성격이라 MANAGER 전용화가 설계와 일치 — 별도 분기 불필요하나, 플랜에서 각 사용처를 확인해 의도(특히 멘션 fanout 대상이 MANAGER만으로 줄어드는 점)를 검증한다.
- **서버·클라 양쪽 게이트 일치**: UI에서 버튼을 숨겨도 API 라우트 게이트가 함께 바뀌어야 한다(권한 우회 방지). 강의 모더레이션은 UI(VideoPanel/VideoRoom)와 API(livekit/*) 둘 다 교체.
- **테스트**: `role-presentation`에 `isManagementRole`(MANAGER만 true)·`isLectureModerator`(3종 true, 멘토/수강생 false) 단위 테스트. `channel-access`·`canManageMember` 등 기존 권한 테스트가 MANAGER-only 가정으로 갱신되어야 함(기대값 변경). MemberPanel 정렬 테스트(ROLE_ORDER 불변) 회귀 확인.

## 성공 기준

- MANAGER가 클래스 관리(채널·설정·멤버·핀·공지·출입기록) 전부 가능, INSTRUCTOR/ASSISTANT는 불가.
- INSTRUCTOR/ASSISTANT가 라이브 룸(강의·보이스채널·라운지) 모더레이션 사용 가능: 조감모드·참가자 음소거/영상끄기·손내리기·전체음소거·내보내기·손들기패널·breakout·보이스 모더레이션·라운지 권한도구(메가폰 등). 단 출입기록·클래스 관리·라운지 설정은 불가.
- MENTOR/STUDENT는 라이브 룸 모더레이션·클래스 관리 모두 불가(현행 유지).
- 채팅 멤버목록 표시 순서 강사>보조>매니저>멘토>수강생 불변.
- ADMIN 전 영역 가능 불변.
- `pnpm verify` 통과 + 기존 권한 테스트 갱신 통과.
