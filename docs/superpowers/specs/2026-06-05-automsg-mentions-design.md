# 자동화 메시지 멘션/채널 태그 동작 수정 설계 (TASK-6149)

> 알림봇이 발송하는 자동화 메시지에서도 멘션(@사용자/@@그룹/@전체)과 채널 태그(#)가 일반
> 메시지와 동일하게 동작하도록 한다 — 멘션 시 대상자에게 알림(Notification·푸시)이 가고,
> 채널 태그는 클릭 가능한 링크로 렌더링.

- **작성일**: 2026-06-05
- **상태**: 설계 승인됨 (구현 계획 대기)
- **Notion**: TASK-6149 (Frontend 분류이나 실제는 FE+BE)

---

## 1. 배경 / 근본 원인

자동화 메시지는 일반 메시지와 **두 군데**에서 다르게 처리돼 멘션/채널 태그가 죽는다.

### ① 프론트 — 에디터에 멘션/채널 확장이 없음
`apps/web/src/components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageEditor.tsx`:
- tiptap 확장이 **`StarterKit` + `Placeholder`만** (멘션/채널 노드 없음).
- 직렬화에 로컬 `@/lib/tiptap-to-markdown`(`tiptapToMarkdown`) 사용 — 이 함수는 멘션/채널 노드를 **직렬화하지 않음**.
- 기존 content 로드 시 단일 평문 text 노드로 감싼다(line 40-41).
- 결과: 저장 content에 **임베드(`[@이름](mention:id)`, `[#이름](channel:id)`)가 없음** → 채널 태그가 평문 렌더 + 멘션 대상 ID를 추출할 근거 없음.

### ② 백엔드 — 스케줄러가 멘션 fanout 미호출
`apps/api/src/scheduler/auto-messages.ts`(발송부 ~69-85):
```ts
const message = await prisma.message.create({ data: { channelId, userId: bot.id, content: msg.content }, ... });
io.to(`channel:${channelId}`).emit('chat:message:received', { ...content... });
```
- 일반 메시지(`chat-handler.ts`)가 하는 **`fanoutUserMentionNotifications`/`fanoutGroupMentionNotifications`/`fanoutAllMentionNotifications` 호출이 없음** → Notification·푸시 0.
- broadcast payload에 **`mentionedUserIds`/`mentionsEveryone` 없음** → 사이드바 멘션 뱃지·인앱 토스트도 안 됨.

> 렌더(링크·하이라이트)는 클라이언트 `MarkdownContent`가 `channel:`/`mention:` 스킴을 이미 처리하므로, content에 임베드만 들어가면 자동 동작 — 별도 렌더 수정 불필요.

---

## 2. 접근 (승인: Approach 1)

채팅 에디터(`ChatInput`, 1231줄)는 tiptap `Mention` 기반 3종 노드(`mention`/`mentionGroup`/`channelMention`) + suggestion 팝업, `useMentionData`, shared `jsonToMarkdown`(임베드 직렬화), `collectMentionUserIds`로 (임베드 content, mentionedUserIds)를 만든다. **이 인프라를 AutoMessageEditor에 이식**한다(ChatInput 구조 리팩터 아님 — 멘션 확장 정의만 공유 모듈로 추출).

핵심: **DB 스키마 변경 없음.** 멘션 ID는 발송 시 content 임베드에서 파싱한다(저장 시점엔 content만 저장).

---

## 3. 구성요소

### 3.1 공유 멘션 확장 모듈 (신규)
`apps/web/src/features/chat/lib/mention-extensions.tsx` (또는 적절 위치):
- ChatInput에 인라인 정의된 3종 tiptap 확장(`mention` @user, `mentionGroup` @@, `channelMention` #)과 suggestion 렌더(autocomplete 팝업)를 **`createMentionExtensions(data: MentionData): Extension[]`** 팩토리로 추출.
- `data` = `{ members, groups, channels }` (= `useMentionData` 반환형, `mention-match`의 `MentionUser/Group/Channel`).
- ChatInput은 기존 인라인 정의를 이 팩토리 호출로 교체(동작·노드 attrs 불변 — 회귀 0이 목표).

### 3.2 마크다운→tiptap 복원기 (신규)
`packages/shared/src/markdown/markdown-to-tiptap.ts` (또는 web lib):
- `jsonToMarkdown`의 역 — content 문자열의 임베드 패턴을 tiptap 노드로 복원해 **편집 시 chip 표시**.
- 변환: `[@label](mention:id)`→`mention`{id,label}, `[#label](channel:id)`→`channelMention`{id,label}, `@@slug`→`mentionGroup`{label:slug}, `@all`→텍스트 유지(@all은 노드 아님), 그 외 텍스트는 paragraph text.
- 출력: `{ type:'doc', content:[{type:'paragraph', content:[...nodes]}] }` (멀티라인은 줄당 paragraph).

### 3.3 AutoMessageEditor (수정)
- `extensions`: `StarterKit` + `Placeholder` + `...createMentionExtensions(useMentionData(classId))`.
- `classId`는 모달이 속한 클래스(ClassSettingsModal에서 전달 — 현재 props 확인 필요, 없으면 주입).
- 저장 직렬화: `tiptapToMarkdown` → shared **`jsonToMarkdown`**(임베드 지원).
- 로드(line 40-41): 평문 wrap → `markdownToTiptap(existing.content)`.
- 길이 검증(2000자) 유지 — 임베드 포함 길이 기준.

### 3.4 스케줄러 (수정) — `apps/api/src/scheduler/auto-messages.ts`
발송 직전, `chat-handler`와 동일 패턴으로:
```ts
// content에서 멘션 추출
const userMentionIds = extractUserMentionIds(msg.content);           // /\(mention:([^)]+)\)/g
const { groupSlugs, mentionsEveryone } = parseContentMentions(msg.content);
// fanout (senderId = bot.id, classId, isPrivateChannel = channel.isPrivate)
const groupMentionedIds = groupSlugs.length ? await fanoutGroupMentionNotifications({...}) : [];
const userMentionedIds  = userMentionIds.length ? await fanoutUserMentionNotifications({...}) : [];
const allMentionedIds   = mentionsEveryone ? await fanoutAllMentionNotifications({...}) : [];
// 푸시는 chat-handler의 푸시 블록과 동일하게(멘션/그룹/@전체 ∪, 차단·NONE·발신자 제외) — 공용화 또는 동일 호출
// broadcast payload에 mentionedUserIds(그룹∪유저), mentionsEveryone 포함
```
- `extractUserMentionIds`(신규 순수 헬퍼, shared `mentions.ts` 또는 api lib): `(mention:id)` 캡처.
- 푸시: chat-handler의 fanout/푸시 로직을 그대로 따른다. (가능하면 공용 함수로, 아니면 동일 구현 — 봇이 발신자라 발신자 제외는 자동.)
- broadcast payload에 `mentionedUserIds`, `mentionsEveryone`, `isBot:true` 포함(기존 isBot 유지).

> 봇 권한/수신 범위: fanout 함수가 `isPrivateChannel`·채널 가시성으로 수신자를 필터하므로, 봇 발송도 일반 메시지와 동일한 수신 범위를 자동으로 따른다. 별도 정책 없음.

---

## 4. 데이터 흐름
매니저가 에디터에서 `@`/`@@`/`#` autocomplete로 멘션·채널 삽입 → shared `jsonToMarkdown`이 임베드 마크다운으로 저장 → cron 발송 시 스케줄러가 임베드 파싱 → `fanoutUser/Group/All`이 Notification 생성 + 푸시 + 소켓 broadcast(`mentionedUserIds`/`mentionsEveryone` 포함) → 수신자 알림·뱃지·토스트, 클라가 `mention:`/`channel:` 스킴 렌더(하이라이트·채널 링크, 기존 `MarkdownContent` 그대로).

---

## 5. 회귀 위험 & 방어
| 지점 | 방어 |
|---|---|
| ChatInput 멘션 확장 추출 | 노드 타입·attrs·suggestion 동작 불변. 추출 후 ChatInput 멘션 기존 동작(전송·하이라이트·mentionedUserIds) 회귀 테스트 |
| `jsonToMarkdown`/복원기 라운드트립 | 임베드 4종 round-trip 단위 테스트(직렬화↔복원 일치) |
| 스케줄러 fanout | 유저/그룹/@전체 추출→fanout 호출, 차단·발신자 제외, broadcast 신호 단위 테스트. 기존 비-멘션 자동메시지 동작 불변 |
| 일반 메시지 경로 | 미변경(스케줄러만 chat-handler 패턴 차용) |
| DB | 스키마 변경 없음 |

---

## 6. 테스트 계획
- **공유 추출**: `createMentionExtensions` 적용 후 ChatInput 멘션 동작(노드 생성·`collectMentionUserIds`·`jsonToMarkdown`) 회귀.
- **복원기**: `markdownToTiptap` ↔ `jsonToMarkdown` 라운드트립(4종 임베드 + 멀티라인).
- **스케줄러**: `extractUserMentionIds` 단위 + 발송 시 fanout 3종 호출/스킵 조건 + broadcast payload에 멘션 신호.
- **에디터**: 저장 시 임베드 마크다운 생성, 로드 시 chip 복원(jsdom).
- **DoD**: `pnpm verify` 0, 신규 테스트 동행.

---

## 7. 파일 영향
신규: `mention-extensions.tsx`(추출), `markdown-to-tiptap.ts`(복원기) + 각 테스트, `extractUserMentionIds`(헬퍼).
수정: `ChatInput.tsx`(확장→팩토리 교체), `AutoMessageEditor.tsx`(확장·직렬화·로드), `auto-messages.ts`(fanout+broadcast), 자동메시지 저장 라우트는 content만 저장(변경 없음 예상 — 확인).
