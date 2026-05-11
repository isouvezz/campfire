# 비밀 채널 — 권한·그룹·개인 단위 접근 제어 Design

**작성일:** 2026-05-11
**상태:** Draft — 사용자 검토 대기

## 1. 목표

비공개 채널에 대한 접근 제어를 권한(role)·그룹·개인 세 축으로 일원화하고, 그룹 단위 접근을 신규 도입한다. 기존 user 단위 멤버십과 관리 역할 자동 우회는 유지하되, "관리자에게도 비공개"인 채널을 만들 수 있도록 하이브리드 토글을 추가한다.

## 2. 결정 사항 요약

| # | 항목 | 결정 |
|---|------|------|
| 1 | 그룹 멤버십 의미 | **Live** — `ChannelGroup`은 그룹 ID 참조만 저장. 그룹 멤버 변동이 즉시 채널 접근에 반영. |
| 2 | 관리 역할 자동 우회 | **하이브리드 토글** — 채널별 `allowManagerBypass` 필드, default ON. ON 시 INSTRUCTOR/ASSISTANT/MANAGER/ADMIN 자동 접근. OFF면 명시 멤버/그룹만. |
| 3 | MENTOR 자동 우회 | **제외** — MENTOR는 STUDENT와 동일하게 명시 멤버/그룹 지정 필요. |
| 4 | 채널 생성 권한 | **기존 유지** — INSTRUCTOR/ASSISTANT/MANAGER만 채널 생성. STUDENT/MENTOR 생성 불가. |
| 5 | 생성 모달 UX | **1단계 통합** — `CreateChannelModal`에 private 토글 + 자동 우회 토글 + 멤버/그룹 통합 검색 모두 포함. |
| 6 | 멤버 모달 UX | **통합 검색 + 칩** — `ChannelMembersModal`에서 사용자/그룹 통합 검색, 추가된 항목은 칩으로 표시. |
| 7 | 사이드바 표시 | **미니멀** — 기존 Lock 아이콘 그대로. 자동 우회 ON/OFF 시각 구분 없음. 상세는 settings 모달에서. |
| 8 | URL 직접 접근 차단 | **API 403 + UI toast/redirect** — API는 403 유지. UI는 fetch 실패 잡아 toast "접근 권한이 없는 채널입니다" + 루트 `/`로 redirect (AppShell이 init API로 첫 클래스의 첫 공개 채널 자동 선택). |
| 9 | 토글 OFF 채널의 통제 | **메타 권한 분리** — `allowManagerBypass=false`여도 INSTRUCTOR/ASSISTANT/MANAGER는 채널 메타데이터(목록 노출·이름·삭제·멤버 관리·토글 재변경)는 컨트롤 가능. 단 메시지 내용 조회·전송은 차단. ADMIN은 메타·콘텐츠 모두 가능. |
| 10 | 토글 ON↔OFF 양방향 전환 | **언제든 가능** — `PATCH /channels/[id]`로 권한자가 자유롭게 토글. 부작용 없음(분기는 실시간 평가). |
| 11 | 운영 가시성 | **Admin audit 페이지** — `apps/admin/`에 "비밀 채널 목록" 신설. 클래스별 토글 OFF 채널 일람 + 메타 + 강제 삭제. 첫 릴리스 포함. |

## 3. 데이터 모델

### 3.1 신규 테이블

```prisma
model ChannelGroup {
  channelId  String   @map("channel_id")
  groupId    String   @map("group_id")
  addedAt    DateTime @default(now()) @map("added_at")

  channel    Channel  @relation(fields: [channelId], references: [id], onDelete: Cascade)
  group      Group    @relation(fields: [groupId], references: [id], onDelete: Cascade)

  @@id([channelId, groupId])
  @@index([groupId])
  @@map("channel_groups")
}
```

- **Composite PK** `(channelId, groupId)` — 중복 방지 + 자연 키.
- **`@@index([groupId])`** — 그룹 → 채널 역조회 (그룹 멤버 변동 시 영향 채널 찾기).
- **`onDelete: Cascade`** — Channel 또는 Group 삭제 시 관계 자동 정리.

### 3.2 Channel 모델 확장

```prisma
model Channel {
  // 기존 필드 그대로
  allowManagerBypass Boolean @default(true) @map("allow_manager_bypass")
  // 기존 필드 그대로
  channelGroups      ChannelGroup[]
}
```

기존 `isPrivate`, `ChannelMember`(user 단위)는 그대로 유지.

### 3.3 마이그레이션

- 신규 마이그레이션 1개: `ChannelGroup` 테이블 생성 + `Channel.allowManagerBypass` 추가.
- 기존 비공개 채널 모두 `allowManagerBypass = true`로 초기화 → 현재 동작 그대로 유지(회귀 없음).

## 4. 권한 분기 — 메타·콘텐츠 2단계 라이브러리

### 4.1 두 함수로 분리

`apps/web/src/lib/permissions/channel-access.ts` 신설. **메타 권한**과 **콘텐츠 권한**을 별도 함수로 노출.

```ts
export interface ChannelAccessContext {
  channelId: string;
  userId: string;
  classId: string;
  // 호출자가 enrollment·session.user.role을 이미 조회했으면 전달해 N+1 회피
  enrollment?: { role: ClassRole } | null;
  userRole?: string; // 'ADMIN' 등 전역 role
}

// 메타: 채널 목록 노출 / 이름·삭제·멤버 관리 / allowManagerBypass 토글 변경.
// 메시지 내용은 보지 않지만 채널을 통제(rename, delete, member, toggle)할 수 있음.
export async function canManageChannelMeta(ctx: ChannelAccessContext): Promise<boolean>;

// 콘텐츠: 메시지 조회·전송·핀·읽음 마킹 등 실제 채널 사용.
export async function canAccessChannelContent(ctx: ChannelAccessContext): Promise<boolean>;
```

### 4.2 메타 권한 분기 (`canManageChannelMeta`)

```
1. channel.isPrivate === false → true
2. userRole === 'ADMIN' → true
3. enrollment.role in ['INSTRUCTOR','ASSISTANT','MANAGER'] → true
   (allowManagerBypass 무관 — 관리 역할은 메타 항상 통제 가능)
4. ChannelMember(userId, channelId) 존재 → true
5. ChannelGroup(channelId) ∩ GroupMember(userId) 교집합 존재 → true
6. 외 모두 → false
```

### 4.3 콘텐츠 권한 분기 (`canAccessChannelContent`)

```
1. channel.isPrivate === false → true
2. userRole === 'ADMIN' → true
3. channel.allowManagerBypass &&
   enrollment.role in ['INSTRUCTOR','ASSISTANT','MANAGER'] → true
   (메타와 달리 토글 반영)
4. ChannelMember(userId, channelId) 존재 → true
5. ChannelGroup(channelId) ∩ GroupMember(userId) 교집합 존재 → true
6. 외 모두 → false
```

**차이점:** 메타는 토글 무관, 콘텐츠는 토글이 OFF면 운영진도 차단. MENTOR/STUDENT는 두 함수 모두 동일 (명시 멤버/그룹 보유 시에만 true).

### 4.4 적용 지점

**메타 권한 (`canManageChannelMeta`):**
- `GET /api/v1/classes/[classId]/channels/route.ts` — 사이드바 채널 목록에 노출 여부
- `PATCH /api/v1/channels/[channelId]/route.ts` — 채널 이름·`allowManagerBypass` 변경
- `DELETE /api/v1/channels/[channelId]/route.ts` — 채널 삭제
- `POST/DELETE /api/v1/channels/[channelId]/members/*` — 멤버 추가/제거
- `POST/DELETE /api/v1/channels/[channelId]/groups/*` — 그룹 추가/제거
- `GET /api/v1/channels/[channelId]/access` — 멤버/그룹 리스트 조회

**콘텐츠 권한 (`canAccessChannelContent`):**
- `GET /api/v1/channels/[channelId]/messages/route.ts` (GET·POST)
- `GET /api/v1/channels/[channelId]/messages/[messageId]/context/route.ts`
- `GET /api/v1/channels/[channelId]/pins/route.ts`
- `POST /api/v1/channels/[channelId]/read/route.ts`
- `GET /api/v1/classes/[classId]/unread/route.ts` (콘텐츠 못 보면 unread도 계산 안 함)
- `apps/api/src/socket/*` — 채널 room join 권한 검사 (`chat:message:received` 수신 자격)

**적용 안 함:**
- `apps/web/src/app/api/v1/dm/*` — DM 채널은 별도 로직 유지.

성능: 메타와 콘텐츠 분기 모두 분기 4·5 단계가 동일한 쿼리(ChannelMember + ChannelGroup×GroupMember). API 한 번 요청 내에서 두 함수가 같이 호출되는 일은 없으므로 중복 쿼리 없음.

## 5. API 변경

### 5.1 `POST /api/v1/classes/[classId]/channels` (확장)

**Request body 추가 필드:**
```ts
{
  name: string;
  type: 'TEXT' | 'ANNOUNCEMENT' | 'VOICE';
  isPrivate: boolean;
  // private이면 활성, public이면 무시
  allowManagerBypass?: boolean;  // default true
  initialMemberIds?: string[];   // user ID 배열, max 100
  initialGroupIds?: string[];    // group ID 배열, max 20
}
```

**처리:**
- 권한: INSTRUCTOR/ASSISTANT/MANAGER 또는 ADMIN만 허용 (기존 동일).
- 단일 트랜잭션으로 `Channel` 생성 + `ChannelMember` 일괄 생성 + `ChannelGroup` 일괄 생성.
- `initialMemberIds`의 각 user가 해당 클래스 enrollment 보유 여부 검증. 미보유 ID는 silently skip + 응답에 `skippedMemberIds`로 포함.
- `initialGroupIds`의 각 group이 해당 클래스 소속 여부 검증. 미해당 시 400.

### 5.2 신규 `POST/DELETE /api/v1/channels/[channelId]/groups`

```
POST   /api/v1/channels/[channelId]/groups
  body: { groupIds: string[] }
DELETE /api/v1/channels/[channelId]/groups/[groupId]
```

- 권한: INSTRUCTOR/ASSISTANT/MANAGER/ADMIN만.
- 응답: 추가/제거 후 채널의 현재 그룹 목록 반환.

### 5.3 신규 `GET /api/v1/channels/[channelId]/access` (UI 조회용)

```
GET /api/v1/channels/[channelId]/access
응답: {
  members: { id, name, avatarUrl, role }[];
  groups: { id, slug, name, memberCount }[];
  allowManagerBypass: boolean;
}
```

`ChannelMembersModal` 초기 로드용 단일 endpoint. 기존 `/channels/[id]/members` 응답에 `groups`·`allowManagerBypass` 추가하는 방향도 고려했으나, 별도 endpoint가 backwards compatibility 안전.

### 5.4 PATCH `/api/v1/channels/[channelId]` (확장)

기존 channel 수정 endpoint에 `allowManagerBypass` 토글 변경 지원. 권한자만.

### 5.5 기존 `/api/v1/classes/[classId]/groups?q=` 활용

`@@슬러그` 멘션용 endpoint가 이미 존재. `CreateChannelModal`·`ChannelMembersModal`의 그룹 검색 결과 fetch에 재사용.

## 6. UI 변경

### 6.1 `CreateChannelModal` (확장)

레이아웃(위→아래):
1. 채널 이름 input
2. 타입 선택 (텍스트 / 공지 / 음성)
3. `[ ] 비공개 채널` 체크박스 → 체크 시 다음 영역 노출
4. `[✓] 관리자 자동 접근 허용` 체크박스 + 보조 설명 "강사·조교·매니저가 멤버 추가 없이 이 채널을 볼 수 있습니다"
5. **통합 검색 + 칩 영역**
   - 검색 input: 입력하면 사용자(`/api/v1/users/search?classId=`)와 그룹(`/api/v1/classes/[classId]/groups?q=`) 결과를 동시 fetch (Promise.all)
   - 결과 리스트: 그룹은 `@@슬러그` 아이콘 + 멤버수, 사용자는 아바타+이름+이메일prefix
   - 클릭 시 칩으로 이동. 칩 X 버튼으로 제거.

### 6.2 `ChannelMembersModal` (재설계)

기존 user-only 리스트를 다음으로 교체:

```
┌─ 채널 접근 권한 ──────────────────┐
│                                    │
│ [✓] 관리자 자동 접근 허용          │  ← 권한자만 토글, 비권한자 read-only
│                                    │
│ ┌──────────────────────────────┐ │
│ │ @사용자 / @@그룹 검색...      │ │
│ └──────────────────────────────┘ │
│                                    │
│ 추가된 멤버·그룹:                  │
│ [@@team-leads ×] [@@mentors ×]    │
│ [@강사1 ×] [@강사2 ×]              │
│                                    │
└────────────────────────────────────┘
```

- 권한자(INSTRUCTOR/ASSISTANT/MANAGER/ADMIN)만 추가·제거·토글 가능. STUDENT/MENTOR는 read-only (자기가 어떻게 접근하고 있는지 확인 용도).
- 검색 결과는 6.1과 동일 통합 패턴.
- 자동 우회 토글 옆에 보조 안내문:
  > "이 채널의 메시지는 다른 관리자도 볼 수 없습니다. 다만 채널 자체는 다른 관리자가 삭제·통제하거나 자동 접근을 다시 켤 수 있습니다."
- 토글 OFF 상태에서도 운영자(INSTRUCTOR/ASSISTANT/MANAGER)는 settings 모달 진입 가능 → 토글 다시 ON 또는 채널 삭제 가능.

### 6.3 Sidebar 표시

기존 그대로 — `🔒 channel-name` (Lock 아이콘). 자동 우회 OFF여도 시각 구분 없음. 상세 정보는 channel settings 모달에서 확인.

### 6.3.1 콘텐츠 차단 plate (토글 OFF + 비멤버 운영진)

`allowManagerBypass=false` 채널을 INSTRUCTOR/ASSISTANT/MANAGER가 진입했을 때 (멤버/그룹 모두 비해당), `ChatPanel` 메시지 영역을 다음 plate로 대체:

```
┌──────────────────────────────────────────┐
│  🔒                                       │
│  이 채널은 관리자 자동 접근이 꺼져 있어   │
│  메시지를 볼 수 없습니다.                 │
│                                          │
│  채널 통제는 가능합니다:                  │
│  [채널 설정에서 자동 접근 켜기]            │
│  [채널 삭제]                              │
│                                          │
│  관리자 자동 접근을 켜면 강사·조교·매니저  │
│  전원이 이 채널 내용을 볼 수 있게 됩니다. │
└──────────────────────────────────────────┘
```

- 입력창(`ChatInput`)도 같이 disable.
- ChatPanel 헤더의 setting gear는 활성 → ChannelSettingsModal 열기 가능.
- 멤버/그룹 본인은 정상 메시지 화면 노출 (이 plate 안 보임).

### 6.4 Admin audit 페이지 (`apps/admin/`)

신규 페이지 `apps/admin/src/app/private-channels/page.tsx`.

레이아웃:
- 상단: 클래스 selector + 필터 (전체 / 토글 OFF만)
- 본문 표:

| 채널명 | 클래스 | 우회 | 사용자 | 그룹 | 생성자 | 생성일 | 액션 |
|--------|--------|------|--------|------|--------|--------|------|
| #operations-private | 기수5 | OFF | 3 | 1 | inst@... | 2026-04-12 | [멤버 조회] [강제 삭제] |
| #cohort5-mentors | 기수5 | ON | 0 | 1 | mgr@... | 2026-04-20 | [멤버 조회] [강제 삭제] |

- **권한**: ADMIN role만 접근. INSTRUCTOR/ASSISTANT/MANAGER 등은 admin 페이지 자체 접근 불가 (기존 admin 권한 모델 활용).
- **[멤버 조회]**: 모달로 멤버·그룹 리스트 read-only 표시.
- **[강제 삭제]**: 확인 dialog 후 채널 삭제. AuditLog에 기록.
- 메시지 내용은 admin도 본 페이지에서 직접 보지 않음 — 채팅 페이지에서 정상 접근 (admin의 콘텐츠 권한은 분기 2단계로 항상 true). 즉 이 페이지는 메타 통제 + 강제 삭제 도구.
- 신규 API: `GET /api/v1/admin/private-channels?classId=&onlyBypassOff=true` — ADMIN 전용. 채널 메타 + 멤버/그룹 카운트 + 생성자.

### 6.5 URL 직접 접근 처리

`apps/web/src/components/layout/AppShell.tsx`에서:

1. URL의 `channelId`로 channels API 응답을 검색 → 없으면 권한 없음 또는 채널 미존재 케이스.
2. messages API 호출 결과 403/404를 잡으면 다음 처리:
   ```ts
   toast.error('접근 권한이 없는 채널입니다');
   router.replace(`/`);  // 클래스 진입 페이지로 — AppShell이 init API로 첫 클래스의 첫 채널 자동 선택
   ```
3. 루트 `/` 경로 진입 시 기존 AppShell 흐름이 init API로 첫 클래스 + 첫 공개 채널을 자동 선택하므로 추가 로직 불필요.

## 7. Socket 이벤트 — 그룹 멤버 변동 시 반영

### 7.1 신규 이벤트

서버 → 클라이언트:
- `channel:access:changed` — 사용자가 새로 접근 가능해진 채널 ID 또는 접근 잃은 채널 ID.

**발화 시점:**
- 그룹에 멤버 추가/제거 (`POST/DELETE /api/v1/classes/[classId]/groups/[groupId]/members`) — 영향받는 채널은 `ChannelGroup` 역인덱스로 조회 후 해당 user에게 발화.
- 채널의 `ChannelGroup` 추가/제거 (`POST/DELETE /api/v1/channels/[channelId]/groups`) — 영향받는 user는 group의 멤버 전체.
- 채널의 `ChannelMember` 추가/제거 — 해당 user에게 발화.
- 채널의 `allowManagerBypass` 토글 변경 — INSTRUCTOR/ASSISTANT/MANAGER 전체에게 발화 (해당 클래스 enrollment 기준).

### 7.2 클라이언트 처리

`AppShell`이 이 이벤트 수신 시:
- 사이드바 채널 목록 re-fetch (`window.dispatchEvent('channel-list-refresh')`).
- 잃은 채널이 현재 active channel이면 toast + 클래스 첫 공개 채널로 redirect.

### 7.3 Out of scope (YAGNI)

- 그룹 → 채널 멤버 매핑 캐싱 (현재 부하 수준에선 불필요).
- 채널 단위 unread count도 그룹 변동 시 즉시 재계산 — 다음 fetch에서 자연스럽게 반영되도록 위임.

## 8. 마이그레이션·롤백

### 8.1 적용 순서

1. Prisma 마이그레이션 적용 — `ChannelGroup` 테이블 + `Channel.allow_manager_bypass` 컬럼. 기본값 `true`로 기존 모든 채널 초기화.
2. `canAccessChannel` 라이브러리 + 기존 호출 일괄 교체.
3. API 확장 (POST channels 입력 확장 + 신규 endpoints).
4. UI 확장 (CreateChannelModal · ChannelMembersModal · AppShell URL 처리).
5. Socket 이벤트 추가.

### 8.2 롤백 안전성

- 1·2는 backwards-compatible — 새 컬럼은 기본값 보존, 라이브러리는 기존 분기를 함수로 추출만.
- 3·4·5는 신규 기능. 문제 시 PR 단위로 revert 가능.

## 9. 테스트

### 9.1 단위 — 메타·콘텐츠 분기

메타와 콘텐츠 두 함수의 분기 차이가 토글의 영향뿐이므로 두 매트릭스를 같이 검증.

**`canAccessChannelContent` 매트릭스 (대표 케이스):**

| isPrivate | userRole | allowManagerBypass | isMember | isGroupMember | 기대 |
|-----------|----------|--------------------|----------|---------------|------|
| false     | STUDENT  | -                  | -        | -             | true |
| true      | ADMIN    | -                  | -        | -             | true |
| true      | INSTRUCTOR | true             | -        | -             | true |
| true      | INSTRUCTOR | false            | -        | -             | **false** |
| true      | INSTRUCTOR | false            | yes      | -             | true |
| true      | MENTOR   | true               | -        | -             | false |
| true      | MENTOR   | true               | yes      | -             | true |
| true      | MENTOR   | true               | -        | yes           | true |
| true      | STUDENT  | true               | -        | yes           | true |
| true      | STUDENT  | true               | -        | -             | false |

**`canManageChannelMeta` 매트릭스 (콘텐츠와 분기 3만 다름):**

| isPrivate | userRole | allowManagerBypass | isMember | isGroupMember | 기대 |
|-----------|----------|--------------------|----------|---------------|------|
| true      | INSTRUCTOR | false            | -        | -             | **true** |
| true      | ASSISTANT | false            | -        | -             | **true** |
| true      | MANAGER  | false              | -        | -             | **true** |
| true      | MENTOR   | false              | -        | -             | false |
| true      | STUDENT  | false              | -        | -             | false |

(콘텐츠에서 false였던 운영진+bypass=false 케이스가 메타에서는 true.)

Prisma는 vitest mock으로 처리. 실 DB 통합 테스트는 9.2에서.

### 9.2 API 통합 (vitest + test DB)

- 채널 생성 + 멤버/그룹 일괄 초기화 → 응답에 `skippedMemberIds` 확인.
- 그룹에 멤버 추가 → 그 사용자가 GET channels에서 해당 채널 노출 확인.
- 그룹에서 멤버 제거 → 그 사용자가 채널 목록에서 사라지는지.
- `allowManagerBypass=false` 채널 + INSTRUCTOR 비멤버:
  - GET `/channels/[id]/messages` → 403 (콘텐츠 차단)
  - GET `/classes/[classId]/channels` → 해당 채널 포함 (메타 노출)
  - PATCH `/channels/[id]` (allowManagerBypass=true로) → 200 (메타 통제 OK)
  - DELETE `/channels/[id]` → 200 (메타 통제 OK)
- `allowManagerBypass=false` 채널 + STUDENT 비멤버:
  - GET `/classes/[classId]/channels` → 해당 채널 미포함 (메타도 차단)
  - GET `/channels/[id]/messages` → 403

### 9.3 E2E (Playwright)

- STUDENT 로그인 → 자기 그룹의 비밀 채널만 사이드바에 보이는지.
- MANAGER가 자동 우회 OFF 채널 만들고, 다른 MANAGER로 로그인 →
  - 사이드바에 채널 **보임** (메타 노출).
  - 채널 클릭 시 ChatPanel에 콘텐츠 차단 plate.
  - settings 모달 진입 가능 → 토글 ON 변경 → 메시지 보임으로 전환.
- 채널 생성 모달에서 통합 검색으로 사용자·그룹 혼합 칩 추가 → 생성 후 ChannelMembersModal에서 동일하게 보이는지.
- ADMIN이 admin audit 페이지에서 토글 OFF 채널 [강제 삭제] → 채널 사이드바에서 사라짐 + AuditLog 기록.

## 10. PR 분리

| PR | 범위 | Backwards-compat |
|----|------|------------------|
| **1. DB + Permissions** | Prisma 마이그레이션 (`ChannelGroup` + `allowManagerBypass`) + `canManageChannelMeta` / `canAccessChannelContent` 추출 + 기존 호출 일괄 교체 (메타와 콘텐츠로 적절히 분배) + 단위 테스트 | ✅ 동작 동일, 회귀 없음 |
| **2. API 확장** | POST channels 입력 확장 + 신규 `/channels/[id]/groups` + `/channels/[id]/access` + PATCH `allowManagerBypass` + API 통합 테스트 | ✅ 기존 호출 그대로 작동 |
| **3. UI — 생성·멤버 모달** | CreateChannelModal 통합 + ChannelMembersModal 재설계 (통합 검색 + 칩 + 토글 + 안내문) | ✅ 기능 추가만 |
| **4. UI — 콘텐츠 차단 plate + URL 처리** | ChatPanel 콘텐츠 차단 plate + AppShell URL 직접 접근 시 toast + redirect | ✅ 기능 추가만 |
| **5. Socket 그룹 이벤트** | `channel:access:changed` 발화/처리 + 그룹 멤버 변동 시 사이드바 즉시 반영 | ✅ 기능 추가만 |
| **6. Admin audit 페이지** | `apps/admin/src/app/private-channels/page.tsx` + 신규 `GET /api/v1/admin/private-channels` + AuditLog 강제 삭제 기록 | ✅ admin 전용 신규 |

각 PR 단독으로 동작·테스트·머지·운영 검증 가능. 의존성: 1 → 2 → 3 → 4. 5·6은 4 이후 어디든.

## 11. Out of Scope

- **DM 채널** — 본 spec은 클래스 채널만 다룸. DM 권한 로직은 별도 유지.
- **음성 채널의 isPrivate** — `Channel.type === 'VOICE'`에 대한 비공개 처리는 본 spec 적용 안 함. 현재 LiveKit 권한 모델과 별도 분기가 있어 통합은 별도 spec 필요.
- **public ↔ private 전환** — 일단 `isPrivate` 변경 불가 가정. 채널 settings에서 토글 노출 안 함. 필요해지면 별도 spec (멤버 정리 정책 포함).
- **그룹 단위 unread count 즉시 갱신** — 그룹 멤버 변동 시 unread count는 다음 fetch에서 자연 반영. 즉시 invalidate는 YAGNI.
- **사이드바 자동 우회 OFF 시각 구분** — 사용자 결정대로 (a) 미니멀 채택. 향후 운영 피드백에서 필요해지면 별도 작업.
