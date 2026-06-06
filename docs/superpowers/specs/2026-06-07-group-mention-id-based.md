# 그룹 멘션 id 기반 전환 + 그룹 이름/슬러그 단일화 설계 (2026-06-07)

## 목표
그룹 멘션을 유저·채널 멘션과 동일한 **id 임베드 칩**(`[@@이름](group:id)`)으로 전환한다. 이로써 그룹 설정에서 **슬러그 입력을 없애고 "이름" 한 필드**만 받으며, 이름은 한글·공백 자유(중복 허용 — id로 구분). **Prisma 마이그레이션 없음**, **하위호환 추가형**(기존 `@@slug` 메시지·그룹 영향 0).

## 배경 / 근본 동기
현재 그룹 멘션만 본문에 `@@slug` **텍스트**로 저장돼 서버가 ASCII 정규식으로 파싱 → 슬러그가 ASCII여야 함 → 이름/슬러그 2필드 강제. 유저(`[@이름](mention:id)`)·채널(`[#이름](channel:id)`)은 이미 id 임베드라 표시명이 자유. 그룹도 같은 패턴으로 맞추는 것이 근본 해결(오너 "근본 해결 선호").

## 핵심 결정
1. **마이그레이션 회피**: `Group.slug`(NOT NULL, `@@unique([classId, slug])`) 컬럼 **유지**하되 내부용으로 강등. 신규 그룹은 서버가 slug 자동생성(유니크 보장). 사용자에게 slug 입력/표시 제거. 스키마 무변경.
2. **하위호환(추가형)**: 신규 멘션 = `[@@이름](group:id)`. 서버 파싱은 **`group:id`(신규) ∪ `@@slug`(레거시)** 둘 다. 기존 메시지의 `@@slug`는 계속 파싱·렌더. 콘텐츠 마이그레이션 없음.
3. **이름 자유**: 한글·영문·숫자·공백 허용(maxLength 40). id로 매칭하므로 동일 이름 그룹 허용.

## 변경 상세 (touch points)

### 1. `packages/shared/src/mentions.ts`
- `parseContentMentions` 반환에 `groupIds: string[]` 추가 — `/\]\(group:([^)]+)\)/g`로 추출(`extractUserMentionIds`와 동일 패턴, 앞 `]` 요구로 평문 오탐 방지). `groupSlugs`·`mentionsEveryone`는 유지.

### 2. `packages/shared/src/markdown/tiptap-to-markdown.ts`
- `case 'groupMention'`: 기존 `@@label` → **`id ? `[@@${label}](group:${id})` : `@@${label}``** (id 없으면 레거시 평문 — 안전망). label의 `[]`는 링크문법 깨지므로 제거(`mention`/`channel`과 동일).

### 3. `apps/web/src/features/chat/lib/markdown-to-tiptap.ts`
- 역직렬화에 `[@@text](group:id)` → `groupMention` 노드 `{id, label:text}` 파싱 추가(렌더용). 기존 `@@slug` → `groupMention {label:slug}`(id 없음) 레거시 파싱 유지.

### 4. 서버 fanout (`apps/api/src/socket/chat-handler.ts` + `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts`)
- `const { groupSlugs, groupIds, mentionsEveryone } = parseContentMentions(content)`.
- 그룹 유효성: `prisma.group.findMany({ where: { classId, OR: [{ id: { in: groupIds } }, { slug: { in: groupSlugs } }] }, select: { id: true } })` → `validGroupIds = unique(rows.map(id))`. (classId 필터로 타 클래스 그룹 차단 유지.) 나머지(`fanoutGroupMentionNotifications`, broadcast `type:'group'` 태깅)는 그대로 — 이미 ids 기반.

### 5. `apps/web/src/features/chat/components/ChatInput.tsx`
- 통합 `@` 팝업의 그룹 선택 → `groupMention` 노드 삽입 시 **`label: item.name`(표시명)**로 변경(기존 slug→이름). `id`는 그대로. (`mentionSuggestionChar:'@@'` 유지.) `MentionPickItem`의 group 변형을 `{kind:'group'; id; name}`로(슬러그 대신 이름). `build-mention-items.ts`도 `g.name` 사용. 팝업 그룹 행 표시도 이름 위주(부가로 멤버수). `MentionGroup`는 id·name 유지(slug 표시 제거 가능).

### 6. 렌더 (`apps/web/src/features/chat/components/MarkdownContent.tsx`)
- **`group:` URL 스킴 허용 필수**(과거 [[reference_mention_infra_and_markdown_urltransform]] 함정): rehype-sanitize 스키마 protocol 허용 + react-markdown v10 `urlTransform`이 `group:`를 통과시켜야 href 유지. `mention:`/`channel:`과 동일 처리에 `group:` 추가.
- `group:id` 링크를 그룹 멘션 칩(주황, 기존 `@@` 스타일)으로 렌더. 기존 평문 `@@slug` 하이라이트 경로도 유지.

### 7. `apps/web/src/components/ui/ClassSettingsModal/tabs/GroupsTab.tsx`
- 생성/수정 폼에서 **슬러그 입력 제거**. "이름" 한 필드(maxLength 40, 한글·공백 허용). `SLUG_RE` 검증 제거. 목록/멤버관리에서 `@@{slug}` 표시 제거(또는 `@@{name}`로). 저장 payload는 `{ name, description }`만.

### 8. 그룹 API (`apps/web/src/app/api/v1/classes/[classId]/groups/route.ts` POST, `[groupId]/route.ts` PATCH)
- 입력 스키마에서 `slug` 제거(또는 옵셔널 무시). **slug 서버 자동생성**: `slugify(name)` 시도 → 비거나 충돌 시 `g-<랜덤6hex>` 폴백, classId 내 유니크 보장(충돌 시 재생성/접미사). PATCH는 name만 갱신(slug 불변 — 레거시 매칭 안정성). 검증: name 1~40자, trim 후 비어있지 않음.

## 불변 / 범위 밖
- Prisma 스키마·마이그레이션(슬러그 컬럼 유지). `fanoutGroupMentionNotifications` 내부 로직. 유저/@all/채널/이모지 멘션. `suggestions/route.ts`(그룹 추천)는 name 기준이면 무변경(slug 노출만 정리).
- 기존 메시지 콘텐츠 재작성 없음.

## 리스크 & 완화
| 리스크 | 완화 |
|---|---|
| `group:` 스킴 sanitize/urlTransform 누락 → href 증발 | mention/channel과 동일 위치 2곳 모두 허용. 렌더 테스트로 확인 |
| fanout가 레거시 slug 누락 | `OR:[{id in groupIds},{slug in groupSlugs}]` 합집합 + classId 필터 |
| slug 자동생성 유니크 충돌 | slugify+랜덤 폴백, classId 스코프 재시도 |
| 기존 `@@slug` 메시지 렌더 깨짐 | groupMention 노드 + 평문 `@@slug` 레거시 파싱/렌더 유지 |
| 이름 중복 혼동 | id로 정확 매칭(허용). 팝업에 멤버수 등 보조 정보 |
| PATCH로 이름 변경 시 과거 메시지 칩 | 칩 텍스트는 작성 시점 label 박제(유저 멘션과 동일 동작) — 허용 |

## 검증
- `pnpm --filter @campfire/web typecheck`/`lint`/`test`, `pnpm --filter @campfire/api ...`.
- 단위: parseContentMentions groupIds 추출, tiptap↔markdown 라운드트립(`[@@n](group:id)`), slug 자동생성 유니크.
- 라운드트립/렌더: `@@이름` 칩 → `[@@이름](group:id)` 저장 → 렌더 칩 복원, 레거시 `@@slug` 동시 동작.
- 적대 감사: fanout 정확성(누가 알림받나·레거시 합집합), `group:` 스킴 href 보존, 자동 slug 충돌.
