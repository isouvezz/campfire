# 단일 `@` 멘션 트리거 통합 설계 (2026-06-06)

## 목표
유저 멘션(`@`)과 그룹 멘션(`@@`)의 **입력 트리거를 단일 `@`로 통합**. `@` 하나로 뜨는 팝업이 **@all + 멤버 + 그룹**을 섹션 분리해 보여주고, 선택 항목 타입에 맞는 노드를 삽입한다(Slack/Discord식). **프론트엔드 전용** — 서버 파싱·fanout·저장 형식·기존 메시지 렌더·마이그레이션 전부 무변경.

## 왜 프론트엔드 전용인가 (트리거 ≠ 저장형식)
- 저장 형식(불변): 유저=`[@label](mention:id)`, 그룹=`@@slug`, @all=`@all`. 서버 `packages/shared/src/mentions.ts`의 `parseContentMentions`가 `@@slug`·`@all` 정규식, `extractUserMentionIds`가 `](mention:id)`로 파싱.
- 직렬화(불변): `packages/shared/src/markdown/tiptap-to-markdown.ts` — `mention`→`[@label](mention:id)`, `groupMention`→`@@label`(label=slug), `channelMention`→`[#label](channel:id)`.
- 따라서 **에디터가 단일 `@` 목록에서 그룹을 골라도 `groupMention` 노드를 삽입하면 그대로 `@@slug`로 직렬화** → 서버·기존 메시지 무영향. 사용자만 둘째 `@`를 안 친다.

## 현재 구조 (origin/main)
`apps/web/src/features/chat/components/ChatInput.tsx`에 TipTap Mention 확장 3개:
- `mention`(`char:'@'`): `allow`가 `@@` 시작 시 비활성. 팝업=`MentionPopupWrapper`(@all 특수항목+멤버). command→`mention` 노드.
- `groupMention`(`char:'@@'`): 팝업=`GroupMentionPopupWrapper`(그룹). command→`groupMention` 노드.
- `channelMention`(`char:'#'`): 변경 없음.
각 팝업은 forwardRef handle(`selectNext/selectPrev/getSelected`) + TipTap suggestion `onKeyDown`이 키보드 제어. command는 ref로 최신화(stale range 방지).

## 변경 설계

### 1. 단일 `@` 트리거
- `mention` 확장의 `allow` 가드(`!before.endsWith('@')`) **제거** — `@@` 차단 불필요.
- `groupMention` 확장: **`@@` 트리거 비활성화하되 노드 스키마는 유지**. suggestion에 `allow: () => false` 추가(팝업 영원히 안 뜸). renderHTML·노드명(`groupMention`)·직렬화는 그대로 → 기존 메시지 렌더 + 신규 수동 삽입 + 직렬화 유지. 관련 state/ref/wrapper(`groupMentionPopup`, `groupMentionPopupRef`, `groupMentionCommandRef`, 렌더의 `GroupMentionPopupWrapper`) 제거.

### 2. `@` suggestion에서 range/editor 캡처 (그룹 수동 삽입용)
- `mention` suggestion `render`의 `onStart`/`onUpdate`에서 `props.command`(기존 `mentionCommandRef`)에 더해 **`props.range`를 `mentionRangeRef`에 매 키스트로크 최신화**. `props.editor`는 안정적이나 함께 보관(또는 컴포넌트 `editor` 사용).

### 3. 선택 라우팅 (유저/@all → 기존 command, 그룹 → 수동 삽입)
- 통합 팝업 handle `getSelected()`는 **판별 항목** 반환:
  - `{ kind: 'user'; id: string; name: string }` (일반 유저·@all 모두. @all은 `{id:'all', name:'all'}`)
  - `{ kind: 'group'; id: string; slug: string }`
- `@` suggestion `onKeyDown` Enter/Tab + 팝업 `onSelect(click)` 공통 라우팅:
  - `kind==='user'` → `mentionCommandRef.current?.({ id, label: name })` (기존 동작; @all 포함).
  - `kind==='group'` → 수동 삽입: `editor.chain().focus().insertContentAt(range, [{ type: 'groupMention', attrs: { id, label: slug } }, { type: 'text', text: ' ' }]).run()`. (`range`=`mentionRangeRef.current`.)
  - 삽입 후 `setMentionPopup(null)`.

### 4. 통합 팝업 컴포넌트 (`MentionPopupWrapper` 확장)
- props: `{ query, members, groups, onSelect }`. `onSelect`는 판별 항목 받음.
- 내부 평탄 리스트(키보드 nav 단일 인덱스): `[ ...(@all 노출 시 allItem), ...filterUsers(members,query), ...filterGroups(groups,query) ]`. 각 항목에 `kind` 부여.
- 렌더(섹션 분리): `@all` 행(있으면 최상단, 헤더 없음) → **"멤버"** 헤더 + 유저 행들 → **"그룹"** 헤더 + 그룹 행들. 빈 섹션 헤더는 미표시. 그룹 행은 기존 GroupMentionPopupWrapper 행 마크업(@@ 배지·slug·멤버수) 재사용.
- `data-idx`는 평탄 인덱스 기준, 선택 하이라이트·`useScrollSelectedIntoView` 동일. `getSelected()`는 `items[selectedIndex]`(판별 항목). 전체 비면 `null` 렌더.
- `@all` 노출 조건(`showAll`)은 기존 로직 유지.

### 5. 제거/정리
- `groupMentionPopup` state, `groupMentionPopupRef`, `groupMentionCommandRef`, `GroupMentionPopupWrapper` 렌더 + (재사용 안 하면) 컴포넌트/`GroupMentionPopupHandle` 타입 제거. 단, 그룹 행 마크업은 통합 팝업에 흡수.

## 불변 (건드리지 않음)
- `packages/shared`(mentions.ts, tiptap-to-markdown.ts), 서버 fanout(`group-mention-fanout`, `fanout-user-mention`, `fanout-all-mention`), `messages/route.ts`, `chat-handler.ts`, `channelMention`/`#`, 이모지 `:` 팝업, `useMentionData`, `mention-match.ts`.

## 리스크 & 완화
| 리스크 | 완화 |
|---|---|
| 그룹 수동 삽입 시 stale range | `mentionRangeRef`를 onStart/onUpdate마다 최신화(command ref와 동일 패턴) |
| 평탄 인덱스↔섹션 렌더 불일치 | 평탄 배열을 single source로, 렌더는 평탄 인덱스로 매핑(섹션 헤더는 비-항목) |
| `@all`/그룹/채널/이모지 회귀 | @all은 user kind로 기존 command 유지, `#`·`:`·groupMention 직렬화 무변경. 적대 감사로 검증 |
| 기존 `@@` 메시지 렌더 | groupMention 노드/renderHTML 유지 → 무영향 |

## 검증
- `pnpm --filter @campfire/web typecheck` / `lint` / `test`.
- 단위: 통합 팝업 평탄 리스트 구성(유저+그룹+@all 순서·kind) 테스트 추가 권장.
- 수동/실기기: `@`로 유저·그룹·@all 선택 → 본문 직렬화가 각각 `[@n](mention:id)`·`@@slug`·`@all`인지, 채널 `#`·이모지 `:` 정상.
