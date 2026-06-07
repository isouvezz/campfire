# 채널 비활성화(아카이빙) 구현 계획 (2026-06-07)

> superpowers:subagent-driven-development로 구현. 가역적 아카이빙(삭제 아님). `Class.isArchived` 패턴 미러.

**Goal**: 매니저급이 채널을 비활성화/활성화할 수 있고, 비활성 채널은 사이드바·접근에서 숨겨지되 데이터는 보존(가역). 제어는 설정 모달 + 채널 설정 모달.

**설계 합의(대화)**: 비활성=`Channel.isArchived`. 비활성 채널은 일반 사이드바/접근에서 숨김. 재활성화는 ClassSettingsModal의 새 "채널" 관리 탭(전 채널·비활성 포함 목록). 빠른 비활성은 ChannelSettingsModal 토글. 진행 중 통화/강의 있으면 비활성 차단/안내.

⚠️ **Review Gate**: Prisma 마이그레이션(`Channel.isArchived` 추가)은 Review Gate — **적용(배포)은 오너 승인 필요**. additive·무중단(default false)이라 안전. 워크트리엔 DB 없어 `prisma migrate diff`로 오프라인 생성.

---

### Task 1: 스키마 + 오프라인 마이그레이션
**Files**: `prisma/schema.prisma`, `prisma/migrations/<ts>_channel_is_archived/migration.sql`
- `model Channel`에 `isArchived Boolean @default(false) @map("is_archived")` 추가(`Class.isArchived` 동일 패턴). 인덱스: 기존 `@@index([classId, categoryId, position])` 활용 — 추가 인덱스 불필요(목록 쿼리가 classId 스코프).
- 오프라인 마이그레이션 생성: `pnpm prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma` 방식이 아니라, 메모리 [[reference_offline_prisma_migration]]대로 `migrate diff`로 `ALTER TABLE "channels" ADD COLUMN "is_archived" BOOLEAN NOT NULL DEFAULT false;` SQL 마이그레이션 파일 수기 생성. `prisma generate`로 client 갱신.
- 검증: `pnpm db:generate` 후 typecheck.

### Task 2: API — 비활성/활성 토글 + 매니저 목록 + 필터
**Files**: `apps/web/src/app/api/v1/channels/[channelId]/route.ts`(PATCH), `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts`(GET), `apps/web/src/app/api/v1/init/route.ts`, `apps/web/src/lib/permissions/accessible-channels.ts`
- **PATCH**: `UpdateChannelSchema`에 `isArchived: z.boolean().optional()` 추가. 기존 매니저 게이트(`canManageChannelMeta`/`isManagementOrAdmin`) 하에서만. updateData에 반영. **비활성화 시 진행 중 통화/강의 가드**: 해당 채널이 VOICE/활성 LiveKit이면 차단(409 "진행 중인 통화가 있어 비활성화할 수 없습니다") — 활성 여부는 LiveKit room 존재로 판단(기존 헬퍼 있으면 재사용, 없으면 voiceParticipant/소켓 룸 카운트). 단순화: 우선 VOICE 채널이고 현재 참가자가 있으면 차단.
- **GET channels**: `?includeArchived=true` 쿼리 추가 — **매니저/ADMIN만** true 허용(아니면 무시). 기본은 `isArchived: false` 필터. 응답에 `isArchived` 필드 포함.
- **사이드바 숨김**: `init/route.ts` 채널 where에 `isArchived: false` 추가(일반 사이드바). `accessible-channels.ts`(가시 채널 계산)에 `isArchived: false` 추가 — 비활성 채널 접근 차단(매니저 일반 네비게이션 포함; 관리는 탭에서).
- 검증: typecheck + 라우트 테스트(매니저만 토글/includeArchived, 일반은 비활성 안 보임).

### Task 3: 소켓 — 비활성/활성 라이브 반영
**Files**: `apps/api/src/socket/chat-handler.ts`(또는 채널 이벤트 핸들러)
- 비활성화 시: 기존 `channel:deleted`(사이드바 제거) 재사용해 클라가 사이드바에서 제거 + 룸 leave. 활성화 시: `channel:created`로 복귀(가시 사용자에게). PATCH 라우트가 socket-emitter(getEmitter, 크로스프로세스)로 발행. [[reference_cross_process_socket_emit]]
- 검증: 기존 채널 생성/삭제 이벤트 핸들러 패턴 재사용 확인.

### Task 4: ChannelSettingsModal — 비활성화 토글
**Files**: `apps/web/src/components/ui/ChannelSettingsModal.tsx`
- 매니저에게 "채널 비활성화"(활성 시) 버튼/토글 추가 → PATCH `isArchived:true`. ConfirmDialog로 확인("비활성화하면 사이드바에서 숨겨집니다. 설정 > 채널에서 다시 활성화할 수 있습니다."). 비활성 채널이 이 모달에 열릴 일은 드무나(사이드바에서 사라짐) 방어적으로 활성화 토글도 노출.
- 진행 중 통화 차단 응답(409) 시 토스트.
- 검증: typecheck + 매니저만 노출.

### Task 5: ClassSettingsModal — "채널" 관리 탭 (재활성화 본체)
**Files**: `apps/web/src/components/ui/ClassSettingsModal/_lib.ts`(TAB_IDS/TAB_LABELS), `apps/web/src/components/ui/ClassSettingsModal.tsx`(탭 렌더), 신규 `apps/web/src/components/ui/ClassSettingsModal/tabs/ChannelsTab.tsx`
- `_lib.ts`: TAB_IDS에 `'channels'` 추가, TAB_LABELS에 `channels: '채널'`. `canEditClassSettings`/매니저 게이트로 노출(reports처럼 `visibleTabIds` 필터에 추가 — 매니저만).
- `ClassSettingsModal.tsx`: ChannelsTab import + `{tab === 'channels' && <ChannelsTab classId={classId} />}`.
- `ChannelsTab.tsx`: `GET .../channels?includeArchived=true`로 전 채널 로드, 카테고리/타입 그룹 표시, 각 채널에 **활성/비활성 토글**(스위치) → PATCH. 비활성 채널은 흐리게 + "비활성" 뱃지. 토글 시 낙관 갱신 + 실패 토스트. 빈/로딩 상태(스켈레톤). MembersTab/GroupsTab 스타일 일관.
- 검증: typecheck + lint.

### Task 6: 사이드바 클라 정합(선택 보강)
- init/channels가 이미 비활성 제외하므로 사이드바는 자동 반영. 활성 채널 ChannelDto에 `isArchived` 불필요(목록서 빠지므로). 매니저가 탭에서 재활성화 후 사이드바 갱신은 `channel:created` 소켓 또는 refetch 이벤트(`campfire:channels:refetch`) 트리거.

## 자가 점검
- 비활성 채널이 **모든 일반 경로**(init·channels·accessible-channels·소켓 join·검색)에서 안 보이는지 — 누락 시 비활성 채널 잔존(적대 감사 대상).
- 매니저 탭/PATCH/includeArchived는 매니저·ADMIN만(권한 누설 금지).
- 가역성: 비활성→활성 왕복 시 메시지·멤버·설정 보존.
- 진행 중 통화 차단 가드.
- 마이그레이션 적용은 배포 시 오너 승인(Review Gate).
