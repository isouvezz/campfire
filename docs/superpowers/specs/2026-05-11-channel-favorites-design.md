# Channel Favorites — Design

**Date**: 2026-05-11
**Author**: 재헌 + Claude (brainstorming)
**Status**: Draft (awaiting user spec review)

## §0 Goal

캠프파이어 채팅 사용자가 자주 들르는 채널을 별표로 즐겨찾기하여, 사이드바 가장 위 별 섹션에서 빠르게 접근할 수 있게 한다. 즐겨찾기는 클래스별 scope로 동작 (클래스 A의 즐겨찾기는 A 사이드바에서만 노출).

## §1 한 줄 요약

채팅 채널 헤더에 별표 토글 → 즐겨찾기 ON 시 사이드바 일반 채널 섹션에서 제거되고 별 섹션 (가장 상단)에 추가됨. 드래그로 즐겨찾기 안 순서 변경. 클래스별 scope, 무제한 개수, unread badge 기존 인프라 자동 활용.

## §2 Brainstorming Decisions

| # | 결정 | 선택 |
|---|------|------|
| Q1 | 대상 channel type | TEXT 채널 (공지 포함). VOICE/DM 제외 |
| Q2 | 정렬 방식 | 드래그 정렬 (position Float, 기존 채널 정렬과 동일 dnd-kit 패턴) |
| Q3 | Scope | **클래스별** (클래스 A 즐겨찾기는 A 사이드바에서만, 클래스 컨텍스트 따라 분리) |
| Q4-1 | 개수 제한 | 무제한 |
| Q4-2 | 별 아이콘 visual | ☆/★ (zinc-500 / orange-400, 다른 header 아이콘과 통일) |
| 추가 | 일반 섹션과 중복 노출 여부 | **즐겨찾기 시 일반 섹션에서 hide** (Notion/Apple Mail 패턴, Discord/Slack 중복 패턴 X) |
| 추가 | 즐겨찾기 섹션 default 상태 | expanded |

## §3 Data Model

### 3.1 Schema

신규 테이블 `UserChannelFavorite`:

```prisma
model UserChannelFavorite {
  id        String   @id @default(uuid())
  userId    String   @map("user_id")
  channelId String   @map("channel_id")
  position  Float    @default(0)
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@unique([userId, channelId])
  @@index([userId, position])
  @@map("user_channel_favorites")
}
```

User 모델 + Channel 모델에 역참조 `favorites UserChannelFavorite[]` 1줄씩 추가.

### 3.2 Migration

`pnpm prisma migrate dev --name add_user_channel_favorite` (운영은 deploy.sh 자동 적용).

마이그레이션은 단순 ADD TABLE이라 기존 데이터 영향 0, rollback 안전.

## §4 API Contract

| Method · Path | 역할 | Body / Response |
|--------------|------|----------------|
| `POST /api/v1/channels/:channelId/favorite` | toggle | Body 없음. Response: `{favorited: boolean, position: number}` |
| `PATCH /api/v1/users/me/favorites/reorder` | drag 결과 적용 | Body: `{classId: string, channelIds: string[]}` (해당 클래스의 즐겨찾기 채널 ID들을 새 순서대로). Response: `{ok: true}` |
| (기존 확장) `GET /api/v1/classes/:classId/channels` | 채널 목록 | 기존 ChannelDto에 `isFavorited: boolean` + `favoritePosition?: number` 필드 추가 |

### 4.1 권한

- 모든 endpoint: 호출자가 channel.classId에 enrolled 되어있어야 함 (이미 있는 enrollment 검증 helper 재활용)
- 다른 사용자의 즐겨찾기 조작 X

### 4.2 Toggle 동작

- 없음 → INSERT. position 계산:
  ```sql
  SELECT COALESCE(MAX(ucf.position), -1) + 1
  FROM user_channel_favorites ucf
  JOIN channels c ON c.id = ucf.channel_id
  WHERE ucf.user_id = $userId AND c.class_id = $classId
  ```
  (classId는 toggle 대상 channel의 class에서 도출. UserChannelFavorite에 classId 컬럼 두지 않고 channel JOIN으로 조회 — schema 비정규화 회피)
- 있음 → DELETE
- 응답 `{favorited, position}`로 클라이언트 optimistic update 검증 가능

### 4.3 Reorder 동작

- Body의 channelIds 배열 순서대로 position을 0, 1, 2, ... 로 재할당
- classId scope 검증 — 다른 클래스 채널 ID가 섞여오면 400
- 즐겨찾기되지 않은 channelId 들어오면 400

## §5 UI

### 5.1 ChatPanel header (별표 아이콘)

`apps/web/src/features/chat/components/ChatPanel.tsx`의 우측 아이콘 묶음에 Star 추가.

**위치**: Inbox 아이콘 다음, Bell 아이콘 직전 (toggle/state 아이콘 그룹 안).

**조건**: `channelType === 'TEXT'`일 때만 렌더 (DM/VOICE에는 별표 없음).

```tsx
{channelType === 'TEXT' && (
  <button
    onClick={handleToggleFavorite}
    className={`rounded-lg p-1.5 transition-colors ${
      isFavorited ? 'text-orange-400' : 'text-zinc-500 hover:text-zinc-300'
    }`}
    title={isFavorited ? '즐겨찾기 해제' : '즐겨찾기'}
    aria-pressed={isFavorited}
  >
    <Star size={16} fill={isFavorited ? 'currentColor' : 'none'} />
  </button>
)}
```

### 5.2 Sidebar 섹션 순서 + 즐겨찾기 추가

기존 클래스 컨텍스트 사이드바 순서 유지. **즐겨찾기 섹션을 채널 섹션 위에 추가**:

```
┌─ Sidebar (클래스 A) ──────────┐
│  ⭐ 즐겨찾기 ▾   ← 신규 (있을 때만 노출)
│  # 일반    [3]
│  # 공지
│  # Q&A     [1]
│
│  채널 ▾  ← 기존, 즐겨찾기는 제외
│  # 자유
│  # 잡담
│
│  음성 채널 ▾  ← 기존 그대로
│  강의실
│  스터디룸
│
│  DM ▾  ← 기존 그대로 (맨 아래)
│  사용자1
│  사용자2
└─────────────────────────────────┘
```

### 5.3 즐겨찾기 섹션 동작

- 즐겨찾기가 0개면 섹션 자체 hidden (헤더도 X)
- ≥1개면 헤더 노출, default `expanded`
- collapse 가능 (현재 채널/음성/DM 섹션과 동일 ChevronDown/ChevronRight 패턴)
- 드래그 정렬: 즐겨찾기 섹션 안에서만 (cross-section drag X)
- 채널 row 컴포넌트는 일반 섹션과 동일 → unread badge / 멘션 highlight 자동 일관

### 5.4 채널 분리 로직 (sidebar 코드)

기존:
```typescript
const textChannels = channels.filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE');
```

변경:
```typescript
const textChannels = channels.filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE');
const favorited = textChannels
  .filter((ch) => ch.isFavorited)
  .sort((a, b) => (a.favoritePosition ?? 0) - (b.favoritePosition ?? 0));
const regular = textChannels.filter((ch) => !ch.isFavorited);
```

두 리스트는 별 SortableContext (dnd-kit) 인스턴스. 일반 섹션의 기존 드래그 로직과 분리.

### 5.5 Optimistic update

별표 클릭 흐름:
1. `setLocalIsFavorited(!isFavorited)` 즉시 (Star 색 변화)
2. TanStack Query mutation (POST favorite) 호출
3. 사이드바 channels query invalidate → 사이드바 즉시 reorder/move
4. 실패 시 mutation onError에서 rollback + toast

드래그 흐름:
1. `onDragEnd` → 새 channelIds 배열 계산
2. 로컬 상태 즉시 reorder
3. PATCH reorder mutation
4. 실패 시 rollback

## §6 Unread Count Sync (확인)

기존 인프라 그대로 활용:
- `unreadCounts: Map<channelId, number>` props가 사이드바에 이미 전달됨
- 같은 ChannelRow 컴포넌트가 즐겨찾기 섹션과 일반 섹션에서 동일하게 사용 → unread badge 자동 reactive
- Socket.io `chat:message:received` → useUnreadCounts hook → Map 갱신 → 양쪽 섹션 모두 reactive
- 즐겨찾기 토글이 unread Map에 영향 0 (별 책임 분리)

추가 작업: 0. 단, 단위 테스트로 명시적 검증:
- 즐겨찾기 토글 후 unread Map intact
- 즐겨찾기 채널에 메시지 도착 → 별 섹션 row의 badge 갱신

## §7 권한 / Edge Cases

| 상황 | 동작 |
|------|------|
| 채널 삭제 | UserChannelFavorite cascade delete (FK onDelete: Cascade) |
| 사용자가 클래스에서 unenrolled | DB row 유지. 사이드바에서는 채널 자체가 안 보이므로 즐겨찾기 섹션도 자동 빈 상태 |
| 재가입 | 즐겨찾기 자동 복원 (row 살아있음) |
| Private 채널 즐겨찾기 후 멤버 제거 | 채널 query에서 자체 제외 → 사이드바 안 보임. 재추가되면 다시 노출 |
| 동일 클래스에 즐겨찾기 100개 | 무제한이라 OK. 섹션 자체 스크롤 |
| 즐겨찾기 토글하는 동안 같은 채널 다른 탭에서 토글 | 마지막 mutation이 win. 양쪽 invalidate로 결국 sync |
| Drag 도중 다른 사용자가 채널 추가 | refetch에서 새 channel 등장. 사용자가 진행 중이던 드래그는 release 시점에 적용 |

## §8 Realtime Sync

MVP: 자동 폴링 + manual refetch (window focus 시).

추후: Socket.io `user:favorite:changed` 이벤트 push → 다중 디바이스/탭 즉시 sync. 현재 사용자 1~2 디바이스 동시 사용 비중 낮아 Phase 2 검토.

## §9 Out of Scope

- DM 즐겨찾기 (Phase 2)
- VOICE 채널 즐겨찾기 (lifecycle 짧아 의미 없음)
- 즐겨찾기 sharing / 추천 (다른 사용자에게 즐겨찾기 공유)
- Realtime push sync (window focus refetch로 충분)
- 즐겨찾기 라벨 / 폴더 / 그룹화 (over-engineering)

## §10 Success Criteria

- [ ] ChatPanel TEXT 채널 헤더에 ☆/★ 토글 버튼 노출, 다른 헤더 아이콘과 시각 일관
- [ ] 별 클릭 → 즉시 색 변화 (optimistic) → 사이드바 즉시 반영
- [ ] 즐겨찾기 채널이 사이드바 즐겨찾기 섹션 (가장 상단) 으로 이동
- [ ] 같은 채널이 일반 섹션에서 사라짐 (중복 X)
- [ ] 즐겨찾기 섹션 안에서 드래그로 순서 변경 가능
- [ ] 새 메시지 도착 시 즐겨찾기 섹션의 채널에도 unread badge 표시
- [ ] 즐겨찾기 해제 → 일반 섹션으로 즉시 복귀
- [ ] 클래스 A 즐겨찾기는 A 사이드바에만 노출 (B에서는 보이지 않음)
- [ ] 즐겨찾기 0개일 때 섹션 자체 hidden
- [ ] 다른 디바이스/탭에서 클릭 후 window focus → refetch → sync

## §11 Risks / Open Questions

| 위험 | 완화 |
|------|------|
| 동시 토글 race condition | DB unique 제약 (`@@unique([userId, channelId])`)로 보장. 클라이언트 optimistic update + 실패 시 rollback |
| 잘못된 position 값 (예: 같은 position 두 개) | reorder mutation이 매번 0,1,2,... 로 재할당. 토글 시 max+1 → 충돌 가능성 낮음 |
| Drag 도중 invalidation으로 리스트 갱신 | dnd-kit의 active drag state는 React state, refetch가 list을 갱신해도 active drag 자체는 유지 |
| 사이드바가 이미 복잡한 컴포넌트 (Sidebar.tsx ~600+ lines 추정) | 즐겨찾기 섹션을 별 컴포넌트로 분리 (`FavoritesSection.tsx`) — Sidebar.tsx는 props만 추가 |
| ChannelDto 확장이 다른 consumer에 영향 | 새 필드는 optional (`isFavorited?`, `favoritePosition?`) — 기존 consumer는 영향 0 |

## §12 Implementation Phases

writing-plans에서 다음 단계로 분해 예정:

| Phase | 내용 | 예상 |
|-------|------|------|
| A | Prisma schema + migration | 30분 |
| B | API endpoints (toggle + reorder) + ChannelDto 확장 + 단위 테스트 | 2~3h |
| C | ChatPanel star 버튼 + favorite mutation hook + optimistic UI | 2h |
| D | Sidebar 즐겨찾기 섹션 분리 컴포넌트 + drag + collapse + empty state | 3h |
| E | E2E 검증 + 운영 배포 | 1h |

총 ~1.5일 예상.
