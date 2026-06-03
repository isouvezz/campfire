# 콜론(:) 이모지 자동완성 설계 (TASK-6128)

> 채팅 입력창에서 `:키워드` 입력 시 디스코드식 이모지 자동완성 피커를 띄운다.

## 목표

채팅 입력창에서 콜론(`:`)과 키워드를 입력하면 일치하는 이모지 후보가 실시간으로 노출되고, 방향키/마우스로 탐색해 엔터/클릭으로 본문에 삽입한다. 표준 이모지와 클래스 커스텀 이모지를 함께 검색한다(디스코드식).

## 확정된 결정 사항

- **후보 범위**: 표준(`@emoji-mart/data` 1870개) + 클래스 커스텀 이모지(`CustomEmojiContext`) 둘 다.
- **정렬**: 이름/키워드 매치 랭킹만. 최근 사용 이력 없음.
- **트리거**: `:` 직후 영숫자 2글자 이상부터 노출, 공백 입력 시 종료.

## 멘션과의 핵심 차이 (아키텍처 근거)

기존 `@`(mention)·`@@`(groupMention)·`#`(channelMention)은 TipTap **Mention 노드(칩)** 를 삽입한다.
이모지는 디스코드처럼 **본문에 평범한 텍스트를 삽입**해야 한다:

- 표준 이모지 → 유니코드 글리프 그대로 삽입 (`😄`).
- 커스텀 이모지 → `:name:` 토큰 삽입. 기존 `renderWithCustomEmoji`가 메시지 렌더 시 `:name:`를 이미지로 치환한다(map은 `name` 키, 정규식 `:([a-z0-9][a-z0-9_-]{1,30}):`).

따라서 영구 노드를 만드는 `Mention.extend` 대신 **raw `@tiptap/suggestion`(v3.22.4) 플러그인 기반 커스텀 Extension**을 쓴다.
`command`에서 `editor.chain().focus().insertContentAt(range, text).run()`으로 텍스트만 삽입하므로 잔여 노드 타입이 생기지 않는다.

## 파일 구성

### 신규: `apps/web/src/features/chat/lib/emoji-match.ts` (순수 함수)

`mention-match.ts`와 동일한 패턴. 단위테스트 대상.

- 타입:
  - `EmojiCandidate = { key: string; label: string; insert: string; native?: string; imageUrl?: string; type: 'standard' | 'custom' }`
    - `key`: React key + dedupe용 고유값 (예: `std:smile`, `custom:partyparrot`).
    - `label`: 리스트에 보일 이름 (표준=emoji id, 커스텀=name).
    - `insert`: 본문에 삽입할 문자열 (표준=`native` 글리프, 커스텀=`:name:`).
    - `native`/`imageUrl`: 미리보기용. 표준은 `native`, 커스텀은 `imageUrl`.
- `flattenStandardEmojis(data)`: `@emoji-mart/data`의 `emojis` 객체 → `{ id, name, native, keywords }[]`로 평탄화. `native`는 `skins[0].unified`가 아니라 `skins[0].native` 사용.
- `matchScore(query, id, keywords)`: `mention-match`의 랭킹 차용 — 완전일치(100) > id prefix(90) > 키워드 완전일치(80) > 키워드 prefix(70) > id/키워드 부분일치(50). 0이면 제외.
- `filterEmojis(query, standardList, customList, limit = 20)`:
  - `query.length < 2`이면 빈 배열 반환(트리거 게이팅의 2차 방어).
  - query 소문자화. 커스텀(name 매치)과 표준(id+keywords 매치) 각각 점수화 후 병합, 점수 내림차순 → 동점이면 label 길이 짧은 순 → label 사전순. 상위 `limit`개.
- 입력 검증: query는 이미 소문자 영숫자 가정이나, 안전하게 `toLowerCase()` 적용.

### 신규: `apps/web/src/features/chat/components/EmojiSuggestion.ts`

`@tiptap/suggestion`을 쓰는 TipTap `Extension`.

- `Extension.create({ name: 'emojiSuggestion', addProseMirrorPlugins() { return [ Suggestion({...}) ] } })`.
- Suggestion 옵션:
  - `editor`, `char: ':'`, `pluginKey: new PluginKey('emoji')`.
  - `allowSpaces: false`.
  - `startOfLine: false`.
  - `allow: ({ state, range })` — `:` 직전 문자가 영숫자이면 차단(URL `http://`의 `p:` 등 회피). 줄 시작 또는 직전이 공백/문장부호일 때만 허용.
  - `items: ({ query }) => query` — 실제 필터링은 팝업 래퍼가 수행(프리로드 캐시 접근 위해). 여기선 query만 통과.
  - `command: ({ editor, range, props })` — `props.insert` 텍스트를 `insertContentAt(range, props.insert + ' ')`로 삽입(뒤 공백 1개로 다음 입력 분리, 디스코드 동일). 커스텀은 `:name: ` 형태.
  - `render: () => ({ onStart, onUpdate, onKeyDown, onExit })` — ChatInput의 ref 기반 배선(기존 channelMention 패턴 복제). `onKeyDown`은 ChatInput 팝업 핸들로 위임.
- 주의: 이 Extension은 `command`가 받을 `props`로 `{ insert: string }`를 기대. 팝업이 후보 선택 시 `command({ insert })` 호출.

### 신규: `apps/web/src/features/chat/components/EmojiPopup.tsx`

후보 리스트 UI. `MentionPopup`/`ChannelMentionPopup`과 동일 톤.

- props: `items: EmojiCandidate[]`, `selectedIndex`, `onSelect(item)`, `onHover(index)`.
- 각 행: 왼쪽 미리보기(표준=`native` 글리프 `text-lg`, 커스텀=`<img class="h-5 w-5">`) + 이름 라벨 + (커스텀이면 작은 "커스텀" 배지).
- 방향키 선택 항목 자동 스크롤: `useScrollSelectedIntoView`(#124) 재사용, 컨테이너 `ref`, 각 행 `data-idx`.
- 빈 결과면 "결과 없음" 행 1개(또는 팝업 미표시 — 미표시로 통일).
- 마우스 hover → `onHover(i)`로 selectedIndex 갱신, 클릭 → `onSelect`.

### 수정: `apps/web/src/features/chat/components/ChatInput.tsx`

- `@emoji-mart/data`는 **첫 `:` 트리거 시 dynamic import** 후 `flattenStandardEmojis`로 평탄화하여 모듈 변수에 캐시(초기 번들 영향 0). import 실패 시 표준 목록 빈 배열(커스텀만 동작).
- `useCustomEmojiCtx()`의 `items`(`CustomEmojiItem[] = {id,name,imageUrl,mimeType}`)를 커스텀 후보로 변환(`{ key:'custom:'+name, label:name, insert:':'+name+':', imageUrl, type:'custom' }`).
- `EmojiSuggestion` Extension 등록. `emojiCommandRef`/`emojiPopupRef` 추가(기존 3개 멘션 ref 패턴 복제).
- `render.onStart/onUpdate`에서 query로 `filterEmojis` 호출 → 팝업 상태 갱신, `command` ref 저장.
- `editorProps.handleKeyDown` 가드에 emoji 팝업 활성 시 위/아래/Enter/Esc를 팝업 핸들로 위임(기존 멘션 가드 옆에 추가).
- 팝업 컴포넌트 마운트(기존 멘션 팝업 마운트 위치 옆).

## 데이터 흐름

```
사용자가 ":sm" 입력
  → Suggestion 플러그인 트리거(allow 통과, char ':')
  → render.onUpdate({ query:'sm', command })
  → ChatInput: standard 캐시 없으면 dynamic import → flatten → 캐시
  → filterEmojis('sm', standardList, customList)
  → EmojiPopup items 갱신 + emojiCommandRef = command
사용자가 ArrowDown/마우스 → selectedIndex 변경
사용자가 Enter/클릭
  → emojiCommandRef({ insert: item.insert })  // 글리프 or :name:
  → insertContentAt(range, insert + ' '); 팝업 닫힘
```

## 엣지 케이스 / 에러 처리

- **URL 오발동**(`http://`): `allow`가 `:` 직전 영숫자면 차단 → `p:`(http**:**) 트리거 안 됨.
- **시간 오발동**(`3:30`): 직전이 숫자라 `allow` 차단 + 2글자 게이팅. 이중 방어.
- **빈/1글자 query**: `filterEmojis`가 빈 배열 → 팝업 미표시.
- **data import 실패**: 표준 목록 빈 배열로 폴백, 커스텀 이모지만 검색됨. 콘솔 경고만, UI 정상.
- **커스텀 이모지 0개인 클래스**: 표준만 노출. 정상.
- **중복 라벨**(표준 id == 커스텀 name): `key` 접두사(`std:`/`custom:`)로 분리, 둘 다 노출.

## 테스트

### 단위 — `apps/web/src/features/chat/lib/__tests__/emoji-match.test.ts`

- `:smi` 류 query로 `filterEmojis('smi', ...)` → smile/smiley/smirk류가 결과에 포함되고 완전일치/Prefix가 상위.
- 1글자 query → 빈 배열.
- 커스텀 이모지가 name prefix 매치로 노출되고 `insert`가 `:name:` 형식.
- 대문자 query(`SM`)도 소문자처럼 매치.
- `limit` 초과 시 잘림.
- `flattenStandardEmojis`가 `native` 글리프를 올바로 추출.

### 통합(운영 Playwright)

- 채널 입장 → 입력창에 `:smi` 입력 → 후보 팝업 노출 확인.
- ArrowDown ×N → 선택 항목 이동 + 스크롤.
- Enter → 글리프가 본문에 삽입되고 팝업 닫힘.
- 커스텀 이모지 있는 클래스에서 `:커스텀명` → `:name:` 삽입 → 전송 후 이미지 렌더 확인.
- `http://example` 입력 시 팝업 미노출(오발동 없음) 확인.

## 비범위 (YAGNI)

- 최근 사용 이모지 / 자주 쓰는 이모지 정렬.
- 스킨톤 변형 선택.
- 이모티콘(`:)`, `:D`) → 이모지 자동 치환.
- 커스텀 이모지 카테고리 그룹핑.
