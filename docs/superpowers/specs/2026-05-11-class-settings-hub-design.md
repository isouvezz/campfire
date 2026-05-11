# 클래스 설정 허브 (Class Settings Hub) 디자인

> Phase 1: 사이드바 좌측 하단 UserPanel 우측에 신규 설정 진입점을 추가하고, 클래스 단위 브랜딩·멤버·그룹·공지·데일리 팝업·색상 관리를 한 곳에서 제공한다.

**작성일:** 2026-05-11
**작성자:** Claude (재헌과의 brainstorming session 기반)
**상태:** spec 작성 완료, 사용자 리뷰 대기

---

## 1. 배경 & 목적

### 현재 상황
- `apps/web/src/components/layout/Sidebar.tsx:216`에 `🔥 Campfire`가 **하드코딩**되어 있음.
- 클래스 메타데이터(이름·설명) 편집은 `apps/admin`에서만 가능 — 매니저·강사가 자율 변경 불가.
- 그룹 관리는 별도 페이지 (`/classes/[classId]/groups`)로 분리되어 있어 접근성이 낮음.
- 공지 채널은 자동 생성 후 추가·전환 수단 부재 (`feedback_announcement_policy` 메모리: 옵션 B 유지, 추가 요구 시 옵션 C 재검토).
- `site.name` 시스템 설정은 admin에서 wired 되어 있으나 사이드바 로고에는 연결되지 않음.

### 목적
1. **매니저 자율성:** 강사·보조강사·매니저(`MANAGEMENT_ROLES`)·ADMIN이 자기 클래스 운영에 필요한 설정을 admin 페이지 우회 없이 직접 변경.
2. **클래스 정체성:** 클래스마다 고유 로고·색상으로 브랜딩 가능.
3. **일일 커뮤니케이션:** 매일 노출되는 팝업으로 공지·과제·일정 등을 효과적으로 전달.
4. **권한 일관성:** 매니지먼트 역할 간 상호 수정·강퇴는 금지하여 admin 페이지의 최종 권한 유지.

---

## 2. 결정 사항 (brainstorm 합의)

| # | 결정 항목 | 결정 |
|---|---|---|
| 1 | 로고 scope | **하이브리드** — platform default(admin 설정) + per-class override |
| 2 | 로고 포맷 | **exclusive** — 이미지 모드 OR 텍스트 모드 (둘 다 동시 표시 안 함) |
| 3 | 로고 표시 위치 | 클래스 선택 시 사이드바 헤더(`Sidebar.tsx:216`) + 브라우저 탭 title(`AppShell.tsx:140`) + 모바일 헤더 fallback(`AppShell.tsx:458`) 3군데 동기화 |
| 4 | 권한 모델 | **A. Uniform** — INSTRUCTOR/ASSISTANT/MANAGER/ADMIN 모든 탭 편집 가능. **단** 멤버 탭에서 management 역할 간 상호 수정·강퇴 불가, admin 페이지에서만 |
| 5 | 공지 채널 지정 | **A. Channel.type TEXT↔ANNOUNCEMENT 토글**. 전환 시 학생 작성 권한 변화 경고 |
| 6 | 환영 메시지 → **데일리 팝업 변경** | KST 매일 1회 reset, 현재 클래스 컨텍스트만, TipTap + image extension, 본문 5000자/이미지 5장 제한 |
| 7 | 클래스 색상 | **8 preset 팔레트** — red/orange/yellow/green/teal/blue/purple/pink. 사이드바 클래스 목록 dot + 좌측 border 강조 |
| 8 | 이미지 저장 | 기존 `/api/v1/upload` OCI Object Storage 재사용. prefix는 `class-branding/<classId>/` (로고) `class-daily/<classId>/` (데일리). MIME `jpg/png/webp`. 로고 2MB, 데일리 1장 5MB. |
| 9 | 그룹 페이지 통합 | **A. 모달 탭으로 흡수** — 기존 `/classes/[classId]/groups`는 redirect로 모달 자동 오픈 |
| 10 | Phase 1 스코프 | 일반(로고/타이틀/설명) + 멤버 + 그룹 + 공지 채널 + 데일리 팝업 + 색상. 6탭. |

---

## 3. 아키텍처 개요

```
┌─ Sidebar (좌측)
│  ├─ [헤더] LogoRenderer — 클래스 선택 시 클래스 브랜딩, 미선택이면 platform default
│  ├─ [클래스 목록] 좌측 ColorDot(클래스 색상) + 이름
│  ├─ [즐겨찾기/채널/음성/DM]
│  └─ [UserPanel] 아바타+이름 [⚙ 기어 버튼 — management+ or ADMIN만 표시]
│                                  │
└─ ClassSettingsModal ◀────────────┘
   탭: [일반] [멤버] [그룹] [공지 채널] [데일리 팝업] [클래스 색상]
        │
        ├─ 일반   : 로고(이미지/텍스트 exclusive), 타이틀, 설명
        ├─ 멤버   : 목록·검색·STUDENT/MENTOR 역할변경·강퇴
        │          (management 역할은 view-only + "어드민 페이지에서 관리" 링크)
        ├─ 그룹   : 기존 /classes/[classId]/groups 콘텐츠 흡수
        ├─ 공지   : 채널 목록 + TEXT↔ANNOUNCEMENT 토글 (전환 시 경고)
        ├─ 데일리 : TipTap editor (텍스트 + 이미지 + 마크다운 형식)
        └─ 색상   : 8색 preset
```

### 진입 가드
- 위치: `Sidebar.tsx:561 UserPanel`의 아바타 영역 우측 신규 버튼.
- 표시 조건: `(isManagementRole(enrollment.role) || session.user.role === 'ADMIN') && selectedClassId !== null`.
- 클래스 컨텍스트 없는 홈·DM 화면에서는 버튼 숨김.

### 기존 URL 호환
- `/classes/[classId]/groups` → 서버 302 redirect → `/classes/[classId]?settings=groups` (모달 자동 오픈)

---

## 4. 데이터 모델

### A. `Class` 모델 확장

```prisma
model Class {
  // 기존 필드 유지 (id, name, description 등)
  brandingMode   String         @default("inherit") @map("branding_mode")
    // 'inherit' | 'text' | 'image'
  brandingText   String?        @db.VarChar(40)    @map("branding_text")
  brandingImage  String?        @db.VarChar(500)   @map("branding_image")
  colorPreset    String?        @db.VarChar(16)    @map("color_preset")
    // 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | null

  dailyPopup     DailyPopup?
  dailyPopupViews DailyPopupView[]
}
```

- `brandingMode = 'inherit'` → platform default 사용 (site.name + site.logoImage).
- `text` 모드 → `brandingText` 사용, `brandingImage`는 null.
- `image` 모드 → `brandingImage` 사용, `brandingText`는 null.
- DB constraint 대신 API validation으로 exclusive 강제.

### B. `DailyPopup` 신규 모델

```prisma
model DailyPopup {
  id          String   @id @default(uuid())
  classId     String   @unique @map("class_id")
  enabled     Boolean  @default(true)
  contentJson Json     @map("content_json")    // TipTap JSON
  updatedBy   String   @map("updated_by")
  createdAt   DateTime @default(now()) @map("created_at")
  updatedAt   DateTime @updatedAt       @map("updated_at")

  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  user  User  @relation("DailyPopupUpdatedBy", fields: [updatedBy], references: [id])

  @@map("daily_popups")
}
```

### C. `DailyPopupView` 신규 모델

```prisma
model DailyPopupView {
  userId       String
  classId      String   @map("class_id")
  lastSeenDate DateTime @db.Date @map("last_seen_date")  // KST 자정 기준 날짜만

  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@id([userId, classId])
  @@map("daily_popup_views")
}
```

조회 로직:
```ts
shouldShow =
  popup.enabled &&
  isContentNonEmpty(popup.contentJson) &&
  (view === null || view.lastSeenDate < toKSTDate(new Date()));
```

### D. `system_settings` 키 추가 (platform default)

기존 테이블에 키만 추가 (스키마 변경 없음):
- `site.logoMode` ('text' | 'image', default 'text')
- `site.logoImage` (URL, default null)

`apps/admin/src/lib/system-settings.ts`에 `getPlatformLogo()` 헬퍼 추가.

### E. ANNOUNCEMENT 토글
신규 모델 불필요. 기존 `Channel.type` enum 그대로 사용.

### F. 마이그레이션
`prisma/migrations/<timestamp>_add_class_settings_hub/migration.sql`:
- Class에 4컬럼 추가 (`branding_mode`, `branding_text`, `branding_image`, `color_preset`)
- `daily_popups`, `daily_popup_views` 테이블 생성
- Backfill 불필요 — DEFAULT 값이 자동 적용 (`branding_mode='inherit'`, 나머지 NULL)
- `daily_popups.content_json`은 jsonb 타입 (Postgres jsonb로 indexing·query 효율)

---

## 5. API Endpoints

### 5.1 클래스 설정

#### `PATCH /api/v1/classes/[classId]/settings`
```
Auth: enrollment.role ∈ MANAGEMENT_ROLES OR session.user.role === 'ADMIN'
Body: { name?, description?, brandingMode?, brandingText?, brandingImage?, colorPreset? }
Validation:
  - brandingMode === 'text'   → brandingImage = null, brandingText 1~40자
  - brandingMode === 'image'  → brandingText = null, brandingImage = OCI URL
  - brandingMode === 'inherit'→ 둘 다 null
  - colorPreset ∈ 8 preset enum OR null
  - name 1~50자, description 0~500자
Response: { data: { class: ClassDto } }
Socket emit: 'class:settingsUpdated' (해당 클래스 멤버에게)
```

#### `POST /api/v1/classes/[classId]/branding/upload`
```
multipart/form-data, field name: 'file'
- 기존 /api/v1/upload 로직 재사용
- 객체 키: class-branding/<classId>/<uuid>.<ext>   (ext는 MIME에서 매핑: jpeg→jpg, png→png, webp→webp)
- MIME 화이트리스트: image/jpeg, image/png, image/webp (서버 측 재검증 필수)
- max 2MB (서버 측 Content-Length + buffer.byteLength 양쪽 검증)
- Response: { data: { url: string } }
- 클라이언트가 받은 URL을 PATCH /settings의 brandingImage로 저장
```

### 5.2 채널 type 토글

#### `PATCH /api/v1/channels/[channelId]/type`
```
Auth: management+ on channel's class OR ADMIN
Body: { type: 'TEXT' | 'ANNOUNCEMENT' }
Constraint: channel.type === 'DM' | 'VOICE' → 400
Response: { data: { channel: ChannelDto } }
Socket emit: 'channel:typeChanged' → 사이드바 즉시 갱신
```

### 5.3 멤버 관리

#### `GET /api/v1/classes/[classId]/members`
```
Auth: enrollment exists OR ADMIN
Query: ?search=&role=&page=&size=
Response: { data: [{ userId, name, email, role, joinedAt, avatarUrl? }], pagination }
```

#### `PATCH /api/v1/classes/[classId]/members/[userId]/role`
```
Auth: management+ OR ADMIN
Body: { role: 'STUDENT' | 'MENTOR' }
Validation:
  - target.role ∈ MANAGEMENT_ROLES → 403 "어드민 페이지에서 관리하세요"
  - body.role ∈ MANAGEMENT_ROLES → 403 (승격은 admin에서만)
  - target === self → 400
Response: { data: { enrollment: EnrollmentDto } }
```

#### `DELETE /api/v1/classes/[classId]/members/[userId]`
```
Auth: management+ OR ADMIN
Validation:
  - target.role ∈ MANAGEMENT_ROLES → 403
  - target === self → 400
Side effects:
  - enrollment DELETE
  - socket emit 'enrollment:revoked' to target user
Response: 204
```

### 5.4 데일리 팝업

#### `GET /api/v1/classes/[classId]/daily-popup`
```
Auth: enrollment exists OR ADMIN
Response: {
  data: {
    popup: DailyPopupDto | null,
    shouldShow: boolean   // 위 shouldShow 로직 결과
  }
}
```

#### `PUT /api/v1/classes/[classId]/daily-popup`
```
Auth: management+ OR ADMIN
Body: { enabled: boolean, contentJson: object }
Validation:
  - contentJson 추출 텍스트 5000자 이하
  - 이미지 노드 5개 이하
  - contentJson schema (TipTap doc): { type: 'doc', content: [...] }
Upsert (classId unique)
Response: { data: { popup: DailyPopupDto } }
Socket emit: 'dailyPopup:updated' → 다른 매니저들 editor 동기화
```

#### `POST /api/v1/classes/[classId]/daily-popup/seen`
```
Auth: enrollment exists
Side effects:
  - upsert DailyPopupView(userId, classId, lastSeenDate = today_KST)
Response: 204
```

#### `POST /api/v1/classes/[classId]/daily-popup/image`
```
multipart/form-data, field name: 'file'
- 객체 키: class-daily/<classId>/<uuid>.<ext>
- MIME 화이트리스트: image/jpeg, image/png, image/webp
- max 5MB per image (서버 측 재검증)
- Response: { data: { url: string } }
- TipTap editor가 받아서 insertContent (image node의 src 속성)
```

### 5.5 그룹

- `/api/v1/classes/[classId]/groups/*` 기존 endpoint 변경 없음. 모달 그룹 탭이 동일 endpoint 호출.

### 5.6 Admin platform default

- `apps/admin`의 기존 `/api/v1/admin/settings` PATCH에 키 확장: `site.logoMode`, `site.logoImage`.
- admin 설정 페이지(`apps/admin/src/app/settings/page.tsx`)에 입력 UI 추가.

---

## 6. 컴포넌트 구조

### 6.1 신규 컴포넌트

```
apps/web/src/components/
├─ ui/
│  ├─ ClassSettingsModal.tsx              ← 메인 모달, 탭 라우팅
│  ├─ ClassSettingsModal/
│  │  ├─ tabs/GeneralTab.tsx              ← 로고/타이틀/설명
│  │  ├─ tabs/MembersTab.tsx              ← 멤버 목록 + role/kick
│  │  ├─ tabs/GroupsTab.tsx               ← 기존 페이지 콘텐츠 흡수
│  │  ├─ tabs/AnnouncementChannelsTab.tsx ← 채널 type 토글
│  │  ├─ tabs/DailyPopupTab.tsx           ← TipTap editor
│  │  ├─ tabs/ColorTab.tsx                ← 8색 preset picker
│  │  └─ _lib.ts                          ← 권한 헬퍼·validation
│  ├─ ColorDot.tsx                        ← 클래스명 옆 색 점 (재사용)
│  ├─ DailyPopupViewer.tsx                ← 학생 노출용 readonly 모달
│  └─ LogoRenderer.tsx                    ← branding mode에 따라 image/text 렌더 (재사용)
└─ hooks/
   ├─ useClassSettings.ts                 ← fetch + mutate
   ├─ useDailyPopup.ts                    ← 노출 조건 판정 + seen 마킹
   └─ useClassBranding.ts                 ← 현재 클래스 브랜딩 (Sidebar·AppShell가 구독)
```

### 6.2 기존 컴포넌트 수정

| 파일 | 라인 | 변경 |
|---|---|---|
| `Sidebar.tsx` | 216 | 하드코딩 `🔥 Campfire` → `<LogoRenderer>` 컴포넌트 |
| `Sidebar.tsx` | 230 | 클래스 목록 item에 `<ColorDot color={cls.colorPreset}>` 추가 |
| `Sidebar.tsx` | 561 (UserPanel) | 기어 버튼 추가, ClassSettingsModal mount 포인트 |
| `AppShell.tsx` | 140 | `document.title`을 클래스 브랜딩 텍스트 기반으로 변경 |
| `AppShell.tsx` | 458 | 헤더 fallback도 클래스 브랜딩으로 |
| `AppShell.tsx` | (신규) | `<DailyPopupViewer classId={selectedClassId} />` mount |

### 6.3 TipTap 확장

- `apps/web/package.json`에 `@tiptap/extension-image` 추가.
- DailyPopupTab의 editor instance에 `Image.configure({ inline: false, allowBase64: false })` 등록.
- 이미지 업로드 핸들러 — 드래그·붙여넣기·툴바 버튼 모두 `POST /daily-popup/image` 호출.
- starter-kit의 마크다운 입력 룰(`# `, `*`, `1.`, `>` 등)이 그대로 동작 — "텍스트 + 이미지 + md 양식" 요구 충족.

### 6.4 데이터 흐름

```
1. 사용자 로그인 → AppShell이 enrollments fetch
2. 클래스 선택 → useClassBranding(classId) → GET /classes/[classId]
3. 사이드바 로고·title·헤더 동시에 클래스 브랜딩으로 전환
4. 동시에 useDailyPopup(classId) → GET /daily-popup
   shouldShow=true → DailyPopupViewer mount
5. 매니저가 기어 클릭 → ClassSettingsModal 열림 → 변경 후 PATCH
6. socket emit 'class:settingsUpdated' → 모든 멤버 사이드바 즉시 갱신
```

---

## 7. Error Handling & Edge Cases

### 7.1 권한 가드 (다층 방어)

| 시도 | 1차 (UI) | 2차 (API) | 3차 (DB) |
|---|---|---|---|
| 매니저가 다른 매니저 강퇴 | 버튼 disabled + 툴팁 | PATCH role/DELETE에서 `target.role ∈ MANAGEMENT_ROLES` 차단 403 | — |
| 학생이 기어 버튼 접근 | 버튼 자체 숨김 | 모든 setting endpoint 401/403 | — |
| 다른 클래스 channelId로 type 토글 | 해당 모달에 노출 안 됨 | `channel.classId === paramClassId` 검증 | FK constraint |
| 자기 자신 강퇴 | 버튼 disabled | `target === self` 차단 400 | — |
| ADMIN이 클래스 미가입 접근 | (가능) | enrollment 우회 + `session.user.role === 'ADMIN'` bypass | — |

### 7.2 동시성

- 두 매니저가 동시에 클래스명 수정 시: last-write-wins. 영향 미미.
- 데일리 팝업 동시 편집: TipTap editor에 `updatedAt` 비교 → "본문이 다른 사용자에 의해 변경되었습니다" 모달 표시. 사용자가 새로 불러오기 or 덮어쓰기 선택.

### 7.3 데일리 팝업 노출 조건

```ts
shouldShow =
  popup.enabled &&
  isContentNonEmpty(popup.contentJson) &&
  (view === null || view.lastSeenDate < toKSTDate(new Date())) &&
  selectedClassId === currentlyDisplayedClass &&
  !isOnHomeOrDmRoute;
```

- `isContentNonEmpty`: TipTap empty doc 판정 (`{type:'doc',content:[{type:'paragraph'}]}` → empty).
- `toKSTDate`: `Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul'})` 기반. 서버·클라이언트 동일 함수.

### 7.4 브랜딩 fallback chain

```
[클래스 컨텍스트 안 & class.brandingMode='text']  → class.brandingText
[클래스 컨텍스트 안 & class.brandingMode='image'] → class.brandingImage
[클래스 컨텍스트 안 & class.brandingMode='inherit'] → platform default
[클래스 컨텍스트 없음 (홈/DM)]                     → platform default
[platform default 미설정]                          → '🔥 Campfire' 하드코딩
```

- 이미지 로딩 실패(404·CORS) → 자동 text fallback.
- alt 텍스트: `class.brandingText || class.name || 'Campfire'`.

### 7.5 TipTap 이미지 업로드 실패

- 업로드 중 실패 → placeholder + 빨간 X + 재시도 버튼.
- 5장 초과: 클라이언트 차단 + 토스트.
- 5MB 초과: 클라이언트 사전 검증 + 토스트.
- 서버 검증 실패: 400 + 이전 상태 유지.

### 7.6 채널 type 전환 경고

```
[TEXT → ANNOUNCEMENT]
  "이 채널을 공지 채널로 전환하면 학생들은 더 이상 메시지를 작성할 수 없습니다.
   기존 메시지는 모두 보존됩니다. 진행하시겠습니까?" [취소] [전환]

[ANNOUNCEMENT → TEXT]
  "이 채널을 일반 채널로 전환하면 모든 멤버가 메시지를 작성할 수 있게 됩니다.
   진행하시겠습니까?" [취소] [전환]
```

- 자동 생성된 첫 공지 채널: 삭제 차단 정책 유지(`feedback_announcement_policy`). TEXT 전환은 의도된 액션이므로 허용.

### 7.7 멤버 강퇴 confirmation

```
"{이름}님을 클래스에서 제외하시겠습니까?
 이 사용자가 보낸 메시지는 유지되지만, 클래스 접근이 즉시 차단됩니다." [취소] [강퇴]
```
- 강퇴 시 target user의 active socket에 `enrollment:revoked` emit → 클래스 목록에서 제거 + 토스트.

### 7.8 그룹 페이지 redirect

- `/classes/[classId]/groups` → 302 → `/classes/[classId]?settings=groups`
- ClassSettingsModal이 URL param 감지 후 자동 mount + 그룹 탭 active.

### 7.9 ADMIN 권한 경계

- ADMIN은 클래스 미가입에도 모든 설정 편집 가능.
- 단 멤버 탭에서는 ADMIN도 management 역할 변경은 admin 페이지로 안내.

### 7.10 KST 자정 경계 케이스

- 사용자가 KST 자정 직전 팝업 열고 자정 넘긴 후 "확인" 클릭: `lastSeenDate` upsert는 서버의 today_KST 기준. 사용자가 한 번 더 보게 될 수 있으나 허용.

---

## 8. Testing Strategy

### 8.1 단위 테스트 (vitest)

| 대상 | 케이스 |
|---|---|
| `canEditClassSettings(role, isAdmin)` | management+ true / student false / mentor false / admin always true |
| `canManageMember(actorRole, targetRole, isAdmin)` | 진리표 모든 조합 (management→management false 등) |
| `isContentNonEmpty(tiptapJson)` | empty doc, 빈 paragraph만, 텍스트 1자, 이미지만, 혼합 |
| `extractTextLength(tiptapJson)` | 5000자 카운트 정확성 |
| `countImages(tiptapJson)` | 이미지 5장 카운트 |
| `toKSTDate(date)` | 자정 전후, 윤년, 시간대 변환 |
| `resolveBranding(class, platform)` | 5가지 fallback chain |

### 8.2 API 통합 테스트

각 신규/수정 endpoint:
- 정상 case (management role) → 200/204
- 권한 부족 (학생) → 403
- 미인증 → 401
- 다른 클래스 channelId → 403
- management 강퇴 시도 → 403 + 메시지
- self 강퇴 시도 → 400
- 충돌하는 brandingMode + brandingText/Image → 400
- 데일리 팝업 5001자 → 400
- 데일리 팝업 이미지 6장 → 400
- 잘못된 colorPreset → 400

### 8.3 컴포넌트 테스트 (@testing-library)

- `ClassSettingsModal`: 탭 전환, 비관리자는 mount 안 됨
- `LogoRenderer`: 5가지 fallback chain
- `DailyPopupViewer`: shouldShow 조건별 mount, "확인" 클릭 시 seen 호출
- `MembersTab`: management 사용자 row 버튼 disabled
- `ColorTab`: 8개 preset 선택, 현재 선택 표시

### 8.4 Playwright E2E

핵심 시나리오 5개:
1. 매니저가 클래스 로고를 이미지로 설정 → 사이드바·title 즉시 반영.
2. 매니저가 데일리 팝업 작성(TipTap + 이미지 1장) → 학생 계정 진입 → 팝업 노출 → "확인" → 같은 날 재진입 시 미노출.
3. 매니저가 TEXT 채널을 ANNOUNCEMENT로 전환 → 학생이 해당 채널에서 메시지 작성 시도 → 권한 거부.
4. 매니저가 STUDENT를 MENTOR로 변경 → 사이드바 권한 확인.
5. 매니저가 다른 매니저 강퇴 시도 → 버튼 disabled + 어드민 페이지 안내 링크.

### 8.5 회귀 방지

- 기존 그룹 페이지 redirect 동작 (단위 + Playwright).
- ANNOUNCEMENT 자동 생성·삭제 차단 정책 유지.
- 기존 channels list reorder, favorites 기능 영향 없음.

---

## 9. 보안

- **이미지 업로드:** 서버 측 MIME 재검증 (클라이언트만 신뢰 X). buffer signature 검증 추가 검토 (`file-type` 패키지 가능성).
- **TipTap contentJson 저장 시 schema validation:**
  - 서버가 contentJson을 ProseMirror schema로 parse → 알 수 없는 node type은 reject 400.
  - 허용 node: doc, paragraph, heading(level 1~3), bulletList, orderedList, listItem, blockquote, codeBlock, image, text, mention.
  - 허용 mark: bold, italic, strike, code, link.
  - 임의 HTML 삽입 경로 차단.
- **렌더 시 `generateHTML(contentJson, extensions)`** — ProseMirror가 schema 기반으로 HTML 생성하므로 `dangerouslySetInnerHTML`을 안전하게 사용 가능.
- **`brandingImage` URL은 OCI bucket 도메인 화이트리스트로만 허용** (XSS·SSRF 방지).
- **강퇴 socket 알림:** target user의 모든 active session에 emit (다중 디바이스 동기화).
- **`link` mark의 href:** http/https만 허용, javascript: 등 차단 (TipTap link 설정).

---

## 10. 마이그레이션 절차

1. Prisma schema 변경 → migration 작성 (`add_class_settings_hub`).
2. Backfill: 기존 클래스에 `brandingMode='inherit'`, `colorPreset=NULL` 적용 (default value로 자동).
3. system_settings에 `site.logoMode='text'`, `site.logoImage=NULL` seed.
4. 운영 배포 시 `prisma migrate deploy`로 적용.

---

## 11. Future Work (Backlog — 이 spec 범위 외)

| # | 항목 | 이유 |
|---|---|---|
| 5 | 새 멤버 기본 알림 레벨 (all/mentions/none) | NotificationSetting 모델 확장 필요, 별도 spec |
| 6 | 클래스 아카이브 read-only 전환 | DB·socket·UI 광범위 영향 |
| 7 | 클래스 audit log 필터링 뷰 | AuditLog 인덱싱·필터 UI 별도 작업 |
| 8 | 수강생 초대 링크 | Invite 모델 신규, 가입 흐름 영향 |
| 9 | 금칙어·슬로우모드 기본값 | 모더레이션 인프라 신규 |

Phase 1 결과 안정화 후 위 항목 중 우선순위 정해서 차례로 진행.

---

## 12. 작업 순서 가이드 (writing-plans skill에 전달)

- Task 분해 시 다음 순서 추천:
  1. Prisma schema + migration
  2. Platform default 로고 (admin 설정 페이지)
  3. `LogoRenderer` 컴포넌트 + Sidebar/AppShell 통합
  4. `ClassSettingsModal` shell + 권한 가드 + UserPanel 기어 버튼
  5. GeneralTab (로고/타이틀/설명)
  6. ColorTab + Sidebar ColorDot
  7. MembersTab (단순 listing → role 변경 → 강퇴)
  8. AnnouncementChannelsTab (type 토글)
  9. GroupsTab (기존 페이지 흡수)
  10. DailyPopupTab (TipTap + image extension + editor)
  11. DailyPopupViewer + AppShell mount
  12. 그룹 페이지 redirect + URL param 감지
  13. Socket emit 통합 (`class:settingsUpdated`)
  14. Playwright E2E

각 단계마다 단위 테스트 + commit. `pnpm verify` exit 0 게이트 유지.
