# Channel Categories — 채널 카테고리

> 작성일: 2026-05-21 / 작성: 자율 에이전트 (재헌 검토 대기)

## 1. 목표

클래스 사이드바의 채널 목록을 **카테고리(폴더)**로 그룹화한다. 현재는 채널이 flat list로 정렬되어 있어, 채널이 늘어날수록 navigation 비용이 커진다. 강사/매니저가 채널을 주제별·기수별·역할별로 묶어 관리할 수 있게 한다.

- 디스코드 스타일 경량 폴더 — 깊이 1단계 (Class → Category → Channel)
- 카테고리당 collapse/expand 토글
- 카테고리 간 채널 드래그 이동 (MVP에 포함)
- 카테고리 없는 채널은 사이드바 최상단 "기본" 섹션 (별도 레이블 없이)

## 2. 범위

### 포함

- **데이터 모델**: 신규 `ChannelCategory` 테이블 (`classId` 단위) + `Channel.categoryId?` FK
- **CRUD API** — 카테고리 생성·이름 변경·삭제·순서 변경 (관리자 + 클래스 강사/매니저, `isManagementRole`)
- **사이드바 UI** — 카테고리별 그룹핑, header + collapse/expand, 카테고리 안 채널 드래그 정렬, **카테고리 간 채널 드래그 이동**(dnd-kit 다중 dropzone)
- **카테고리 없는 채널** — 최상단 "기본" 섹션, 별도 레이블 없이 기존 flat UX와 동일
- **VOICE 채널** — 카테고리화 미적용, 기존 "음성 채널" 섹션 유지(v2에서 확장 검토)
- **DM** — 카테고리화 영구 제외 (사용자 간 1:1 대화)
- **즐겨찾기** — 카테고리 무시, 기존 "즐겨찾기" 섹션 그대로 유지

### 제외 (후속 / 영구)

- **카테고리 중첩** (subcategory) — 영구 제외 (Discord도 단층)
- **카테고리별 권한** (zone 격리) — 별도 spec
- **VOICE 채널 카테고리화** — v2 검토
- **여러 카테고리 동시 소속** (N:M) — Channel.categoryId FK로 단일 소속만
- **카테고리 색상/아이콘** — UI polish v2
- **마법 카테고리** (자동 분류 e.g., "최근 활동") — 영구 제외
- **클래스 간 카테고리 템플릿 공유** — 영구 제외

## 3. 사용자 시나리오

### S1. 강사 — 신규 카테고리 생성 + 채널 이동

1. 클래스 라운지 좌측 사이드바 → 채널 섹션 우측 상단 "+" 클릭 → 메뉴 "카테고리 추가" 선택
2. inline input → "Week 1 - 도입" 입력 → Enter
3. 사이드바 최상단(기본) ↔ "Week 1 - 도입" 카테고리 헤더 새로 나타남, 비어 있음
4. 기본 섹션의 `#오리엔테이션` 채널을 드래그 → "Week 1 - 도입" 카테고리에 드롭
5. 채널이 즉시 새 카테고리에 이동, sidebar reload 없이 반영

### S2. 학생 — 카테고리 collapse 후 navigation

1. 사이드바에서 "Week 3 - 프로젝트" 카테고리 헤더 좌측 ▼ 화살표 클릭
2. 해당 카테고리 안 채널 5개 접힘, 카테고리 헤더만 표시 (collapsed 상태는 localStorage 기억)
3. 다른 클래스 갔다가 돌아와도 접힘 상태 유지

### S3. 강사 — 카테고리 이름 변경 + 순서 조정 + 삭제

1. 카테고리 헤더 우클릭(또는 ⋯ 메뉴) → "이름 변경" → inline edit → 새 이름 저장
2. 카테고리 헤더 자체를 드래그 → 다른 카테고리 위/아래로 이동 → 순서 변경 즉시 반영
3. 빈 카테고리 ⋯ 메뉴 → "카테고리 삭제" → 확인 prompt → 삭제. 카테고리 안 채널은 자동으로 "기본"(categoryId=null) 섹션으로 이동, 채널 자체는 보존

## 4. 아키텍처

### 4.1 데이터 모델 (Prisma)

```prisma
// prisma/schema.prisma — 신규 모델

model ChannelCategory {
  id        String    @id @default(cuid())
  classId   String    @map("class_id")
  class     Class     @relation(fields: [classId], references: [id], onDelete: Cascade)
  name      String    @db.VarChar(50)
  position  Float
  createdAt DateTime  @default(now()) @map("created_at")
  updatedAt DateTime  @updatedAt @map("updated_at")

  channels  Channel[]

  @@unique([classId, name])
  @@index([classId, position])
  @@map("channel_categories")
}
```

**기존 `Channel` 모델 수정**:
```prisma
model Channel {
  // ... 기존 필드 유지

  categoryId String?           @map("category_id")
  category   ChannelCategory?  @relation(fields: [categoryId], references: [id], onDelete: SetNull)

  // 기존 position Float 유지 — 의미만 변경:
  //   categoryId 있으면 → 같은 카테고리 안에서의 순서
  //   categoryId 없으면 → "기본" 섹션 안에서의 순서

  @@index([classId, categoryId, position])  // 사이드바 query 최적화
}
```

**Design 결정**:
- `onDelete: SetNull` — 카테고리 삭제해도 채널은 보존 (categoryId만 null로). 채널 데이터 손실 방지
- `@@unique([classId, name])` — 같은 클래스 안에서 카테고리 이름 중복 금지
- `position` 의미: 채널의 기존 `position` Float 그대로 재사용. categoryId 별로 separate한 ordering namespace (e.g., 카테고리 A 안에 position 0,1,2 / 카테고리 B 안에 별개 0,1,2)
- 카테고리 자체의 `position` Float — 클래스 내 카테고리 정렬

### 4.2 마이그레이션 영향

- 모든 기존 채널: `categoryId = null` (default) → 사이드바에서 "기본" 섹션에 표시
- 시각 차이 zero — 기존 flat UX 그대로
- 강사가 명시적으로 카테고리 만들고 채널 할당해야 그룹화 시작

### 4.3 API endpoints

| Method | Path | 권한 | 용도 |
|---|---|---|---|
| GET | `/api/v1/classes/[classId]/channel-categories` | 멤버 | 카테고리 목록 (position 정렬) |
| POST | `/api/v1/classes/[classId]/channel-categories` | 강사+ | 카테고리 생성 (`{ name }`, position은 server-side 자동) |
| PATCH | `/api/v1/channel-categories/[id]` | 강사+ | 이름 변경 / position 변경 (`{ name?, position? }`) |
| DELETE | `/api/v1/channel-categories/[id]` | 강사+ | 카테고리 삭제 (채널은 SetNull 자동) |
| PATCH | `/api/v1/channels/[channelId]` | 강사+ | **기존 endpoint 확장** — `categoryId?: string \| null` 필드 추가, position과 함께 atomic 업데이트 |

**에러 응답 shape**: 기존 컨벤션 `{ error: { code: 'XXX', message: '...' } }`

**Reorder API 별도 endpoint는 미도입** — 단일 PATCH로 `position + categoryId` 동시 업데이트하면 충분 (드래그 한 번에 한 채널만 이동).

### 4.4 Position 계산 전략

dnd-kit 드래그 종료 시점에 클라이언트가 새 position 계산:
- 채널을 인덱스 N으로 드롭 → 앞·뒤 채널의 position 평균값을 새 position으로 사용
  - 예: prev=2.5, next=3.0 → new=2.75
- 양 끝으로 드롭 → 한쪽만 있는 경우 ±1
- 시간이 지나 position이 너무 촘촘해지면 (예: 0.0001 단위) server-side 재정렬 작업 필요 — Phase 1 MVP에서는 미처리, 후속 polish

(같은 패턴이 기존 channel drag-drop에 이미 적용되어 있음 — 그대로 재사용)

### 4.5 UI 컴포넌트

**파일 구조** (proposal):
```
apps/web/src/features/chat/
├── components/
│   ├── ChatSidebar.tsx                   # 기존 — 카테고리 grouping 로직 추가
│   ├── ChannelCategorySection.tsx        # 신규 — 카테고리 1개 (header + channel list)
│   ├── ChannelCategoryHeader.tsx         # 신규 — 이름 + collapse + ⋯ 메뉴
│   ├── ChannelCategoryCreateButton.tsx   # 신규 — 카테고리 추가 trigger + inline input
│   └── ChannelDraggable.tsx              # 기존 — minor adjust (cross-category drop 지원)
├── hooks/
│   ├── useChannelCategories.ts           # 신규 — TanStack Query list
│   ├── useCreateChannelCategory.ts       # 신규 — mutation
│   ├── useUpdateChannelCategory.ts       # 신규 — mutation
│   └── useDeleteChannelCategory.ts       # 신규 — mutation
```

**ChatSidebar 변경**:
- 채널 섹션 렌더 로직을 "기본(categoryId=null) + 각 카테고리별" 그룹으로 재구성
- 기존 dnd-kit `SortableContext`는 카테고리별로 1개씩 + 카테고리 헤더용 1개 (총 N+2개)
- 카테고리 간 cross-drop을 위해 dnd-kit의 `closestCorners` collision detection + 다중 dropzone

**Collapse 상태**:
- localStorage key: `chat-sidebar-collapsed-categories:{classId}` → `Set<categoryId>`
- 클래스별로 독립적

### 4.6 Drag-drop 동작 명세

1. **카테고리 내 채널 정렬** — 기존 동작 동일, position 평균값으로 업데이트
2. **카테고리 간 채널 이동** — drop 시 `{ categoryId: newCategoryId, position: <calculated> }` 동시 업데이트
3. **카테고리 헤더 자체 드래그** — 카테고리 position 변경
4. **드래그 중 시각 피드백**:
   - 드롭 가능 영역 highlight (각 카테고리 헤더 + 마지막 채널 아래 빈 공간)
   - 같은 카테고리 안 vs 다른 카테고리: 시각 차별 (e.g., 다른 카테고리 drop은 옅은 outline)

## 5. 권한 정책

- **카테고리 CRUD**: 관리자 (role=ADMIN) + 클래스 enrollment.role이 `isManagementRole` (강사/매니저)
- **채널의 categoryId 변경**: 채널 자체 수정 권한 (기존 동일 — 강사+)
- **카테고리 collapse/expand**: 모든 멤버 (개인 UI 상태)

## 6. 비기능 요건

- **사이드바 첫 로드**: 카테고리 + 채널 단일 query로 fetch (< 200ms). N+1 방지 — `Channel.category` include
- **카테고리 수 제한**: 클래스당 20개 권장(soft limit, server validation 없음 — Phase 2 hardening)
- **카테고리 이름 길이**: 1~50자 (Prisma `@db.VarChar(50)`)
- **드래그 응답**: 드롭 즉시 optimistic update, 서버 응답 < 300ms 목표

## 7. 마이그레이션 전략

**Phase A — DB migration only** (사용자 영향 zero):
- `channel_categories` 테이블 신규
- `channels.category_id` nullable column 추가 (default null)
- Prisma generate, prisma migrate dev

**Phase B — API + 클라이언트 fetch 통합** (UI 변화 없음):
- 카테고리 CRUD API 구현
- ChatSidebar가 `useChannelCategories` 추가 호출 (현재 빈 배열 반환 → 모든 채널이 "기본" 섹션에 표시 → 기존 UX와 동일)

**Phase C — UI grouping + drag** (사용자 영향 첫 발생):
- 강사가 카테고리 만들기 시작 가능
- 모든 학생 사이드바에서 카테고리별 그룹 표시
- collapse/expand + 드래그 정렬 동작

각 phase는 별도 PR. Phase A는 review gate (Prisma migration).

## 8. 작업 단계 (구현 phase)

전체 추정: **4~6일** (1인 풀타임)

| # | 내용 | 추정 |
|---|---|---|
| 1 | Prisma 모델 + migration (review gate) | 0.5일 |
| 2 | API endpoints 4종 + 단위 테스트 | 1일 |
| 3 | `useChannelCategories` + mutation hooks | 0.5일 |
| 4 | `ChannelCategorySection` + `ChannelCategoryHeader` 컴포넌트 + 카테고리 그룹핑 로직 | 1일 |
| 5 | `ChannelCategoryCreateButton` + inline edit + delete prompt UI | 0.5일 |
| 6 | Drag-drop (카테고리 내 + 카테고리 간) — dnd-kit 다중 dropzone | 1일 |
| 7 | localStorage collapse 상태 + 통합 테스트 | 0.5일 |

## 9. 의존성·전제

- 기존 dnd-kit (`@dnd-kit/core` + `@dnd-kit/sortable`) — 추가 라이브러리 없음
- 기존 ChatSidebar 의 `position` Float 정렬 패턴 재사용
- 기존 `isManagementRole` 권한 헬퍼 (`@campfire/shared`)
- Prisma `Channel.position` 정렬 인프라 그대로

## 10. UI/UX 결정사항

- 카테고리 헤더: 작은 회색 텍스트(uppercase 옵션) + 좌측 ▼/▶ 화살표 + 우측 hover 시 ⋯ 메뉴(강사+만)
- "기본" 섹션: 헤더 없음 — flat list 그대로 사이드바 최상단에 표시
- 빈 카테고리: 헤더만 표시 (빈 메시지 없음), 강사+ ⋯ 메뉴로 삭제 가능
- 카테고리 생성 trigger 위치: 채널 섹션 우측 "+" 메뉴 안에 "카테고리 추가" 옵션 추가
- 카테고리간 cross-drop 중 시각 피드백: drop target 카테고리 헤더에 옅은 highlight ring
- 카테고리 이름 inline edit: 단일 클릭으로 진입(강사+만), blur 또는 Enter로 저장, Escape로 취소

## 11. 리스크 + 대응

| 리스크 | 영향 | 대응 |
|---|---|---|
| Position float 정밀도 — 카테고리 간 잦은 이동 시 position이 너무 촘촘해짐 | 정렬 오류(rare) | Phase 1 MVP는 미처리. server-side rebalance 별도 task — 1000회 reorder당 1회 정도 발생 추정 |
| 드래그 중 다른 사용자가 동시에 카테고리 삭제 | drop 실패 | Optimistic update 실패 시 rollback + toast. server는 categoryId의 row 존재 확인 후 update — 없으면 400 |
| 클래스당 카테고리 100개+ 생성 → 사이드바 무한 스크롤 | UX 저하 | Soft limit 20개 권장. server-side 강제는 Phase 2 hardening |
| 카테고리 이름 중복 시도 | UX 혼란 | `@@unique([classId, name])` 제약. 409 CONFLICT + 친화적 메시지 |
| Drag-drop 중 카테고리 collapse — drop 후 보이지 않게 됨 | UX 혼란 | drop 시 target 카테고리가 collapsed면 자동 expand |
| 비 enrollment 사용자가 PATCH 시도 | 보안 | 모든 endpoint에서 enrollment + isManagementRole 검증 (기존 channel CRUD와 동일) |
| 기존 채널의 position 값이 카테고리 추가 후 의미 모호 — 같은 categoryId 안에서만 비교 | 정렬 깨짐 가능 | 마이그레이션 시 별도 처리 없음 — categoryId=null 모두 동일 namespace 안에서 비교, 자연스럽게 작동 |
| 카테고리 삭제 후 채널들의 position 충돌 가능 (카테고리 A 안 0,1,2 → null로 옮겨가는데 기존 null 채널과 충돌) | 사이드바 일시 잘못된 순서 | 삭제 시 server-side에서 채널 position 재할당 (max(기존 null 채널 position) + 1, +2, ...). DELETE endpoint 안에서 처리 |
| 강사가 모바일에서 cross-drag 시도 | dnd-kit 모바일 touch 동작 차이 | 기존 channel drag가 이미 모바일 지원 — 동일 패턴 재사용 |

## 12. 검증 기준

- 강사가 카테고리 3개 생성 → 사이드바에 3 섹션 + "기본" 섹션 표시
- 채널 드래그 → 다른 카테고리 드롭 → 즉시 반영, 서버 응답 후 정합성 유지
- 카테고리 삭제 → 안에 있던 채널이 "기본" 섹션 최하단에 추가 (position 재할당), 채널 자체 보존
- collapse 상태 localStorage 저장 → 새 세션 / 다른 디바이스에서는 expanded 시작 (localStorage 단위)
- 비 강사가 카테고리 ⋯ 메뉴 호출 → 403 (또는 UI에서 메뉴 자체 숨김)
- 카테고리 100개 환경 sidebar 첫 페인트 < 200ms (개발용 fixture)

## 13. 후속 spec 후보

- VOICE 채널 카테고리화 (v2)
- 카테고리별 unread badge 집계 (현재 카테고리 헤더에 unread 표시 안 함)
- 카테고리별 mention/role 권한 (zone-like 격리)
- 카테고리 색상/아이콘 customization
- 카테고리 템플릿 (강사가 카테고리 + 채널 세트를 한 번에 import)

## 14. 참고

- 기존 channel 정렬: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx`
- 기존 PATCH /channels: `apps/web/src/app/api/v1/channels/[channelId]/route.ts`
- 기존 즐겨찾기 spec: `docs/superpowers/specs/2026-05-11-channel-favorites-design.md`
- dnd-kit 다중 SortableContext + cross-drag: [dnd-kit docs](https://docs.dndkit.com)
