# 채널 멘션(`#` + 채널명) 설계 — TASK-6079

> 디스코드식 `#채널명` 멘션. 입력창에서 `#` → 채널 자동완성 → 선택 시 채널 칩 삽입 → 전송 메시지에 클릭 가능한 링크로 렌더 → 클릭 시 해당 채널로 이동.

## 목표
채팅 입력창에서 `#`을 입력하면 채널 자동완성 드롭다운이 뜨고, 선택한 채널이 멘션 칩으로 삽입되며, 전송된 메시지에서 클릭 가능한 링크로 렌더돼 해당 채널로 이동한다.

## 범위 (확정된 결정)
- **노출 채널**: 현재 클래스의 **접근 가능한 TEXT/ANNOUNCEMENT 채널만**. 비공개(미접근)·DM·VOICE 제외 → 권한 leak 없음.
- **`#`/마크다운 제목 공존**: `#채널` = 채널 멘션, `# 제목`(해시+공백) = 마크다운 제목(기존 기능 유지).
- **링크 식별**: **id 임베드** — 채널명 변경/중복에도 정확히 동작.
- **알림 없음**: 채널 멘션은 링크일 뿐, 채널 멤버에게 알림(핑) 보내지 않음(디스코드·슬랙 동일).

## 아키텍처 — 기존 @/@@ 멘션 인프라 재사용
@(`mention`)·@@(`groupMention`) 멘션과 동일 패턴. 멀티 suggestion 노드는 이미 검증됨.

### 컴포넌트 / 유닛
1. **`mention-match.ts`** (순수, 기존): `MentionChannel` 타입 + `filterChannels(channels, query)` 추가. 기존 `matchScore`(부분일치·초성·prefix 랭킹) 재사용.
2. **`useMentionData(classId)`** (기존): 반환에 `channels: MentionChannel[]` 추가. 채널 프리로드(접근 가능 TEXT/ANNOUNCEMENT만). 채널 목록 소스는 앱이 이미 로드하는 클래스 채널 목록(`/api/v1/classes/{classId}/channels`)을 사용, 클라에서 type 필터.
3. **ChatInput**: TipTap 노드 `channelMention`(트리거 `#`, 별도 `PluginKey`) 등록 — `#채널명` 칩으로 렌더. `ChannelMentionPopupWrapper`(클라 즉시필터 팝업, @/@@ 래퍼 복제) + 키보드 nav(selectNext/Prev/getSelected).
4. **`tiptap-to-markdown.ts`** (shared): `channelMention` 노드 직렬화 case 추가 → `[#${label}](channel:${id})`.
5. **`MarkdownContent`**: 기존 `a` 컴포넌트에서 `href`가 `channel:` 접두면 채널 칩 링크로 렌더 + `onChannelMentionClick(channelId)` 호출(`preventDefault`). 신규 prop `onChannelMentionClick`.
6. **AppShell**: `onChannelMentionClick(channelId)` → `router.push('/c/{selectedClassId}/chat/{channelId}')`. (ChatPanel→MarkdownContent로 prop 전달, @/@@ 멘션 클릭 핸들러와 동일 경로.)

## 데이터 흐름
1. 채널 진입 시 `useMentionData`가 채널 목록 프리로드(모듈 캐시, TTL 2분).
2. 사용자가 `#` 입력 → `channelMention` suggestion → `ChannelMentionPopupWrapper`가 프리로드 목록을 `filterChannels(query)`로 즉시 필터(서버 왕복 0).
3. 선택 → `command({ id, label: 채널명 })` → 에디터에 `channelMention` 노드 삽입(`#채널명` 칩).
4. 전송 → `jsonToMarkdown` → 메시지 content에 `[#채널명](channel:채널id)` 저장.
5. 렌더 → ReactMarkdown이 링크로 파싱 → `a` 컴포넌트가 `channel:` 감지 → 채널 칩 링크.
6. 클릭 → `onChannelMentionClick(id)` → AppShell이 해당 채널로 라우팅.

## `#` / 제목 공존 처리
- `channelMention` suggestion `char: '#'`. `#` 입력 즉시 드롭다운.
- 채널 선택 없이 공백 입력(`# `)하면 suggestion이 닫히고 StarterKit 제목 입력룰 발동 → 제목.
- 구현 검증 포인트: TipTap suggestion이 공백에서 정상 종료하는지, 제목 입력룰과 충돌 없는지 확인(@@와 @가 공존하듯 다중 suggestion은 검증됨).

## 엣지 / 에러
- **채널명 변경**: id로 이동하므로 정상. 표시명은 렌더 시 id→현재 채널명 조회(조회 실패 시 저장된 label 표시).
- **채널 삭제/접근 불가**: 링크 해소 실패 → 평문 `#채널명`으로 폴백(클릭 무반응 또는 토스트 "채널을 찾을 수 없습니다").
- **권한**: 팝업엔 접근 가능 채널만 노출. 클릭 이동 시에도 접근 가능 채널만.
- **평문 맥락**(검색·알림 미리보기): `[#채널명](channel:id)`가 마크다운 링크 텍스트로 자연 degrade(추후 평문 stripper 가능).

## 테스트
- **`mention-match`**: `filterChannels` — 부분일치·초성·prefix 랭킹·빈쿼리 전체.
- **`tiptap-to-markdown`**: `channelMention` 노드 → `[#name](channel:id)` 직렬화.
- **`MarkdownContent`**: `[#name](channel:id)` → 클릭 가능한 채널 칩 렌더 + `onChannelMentionClick(id)` 호출. 일반 링크는 영향 없음.

## 비목표 (YAGNI)
- 채널 멘션 알림/뱃지.
- 다른 클래스 채널 멘션.
- 음성/DM 채널 멘션.
- 평문 변환(검색 인덱스용) 최적화 — 추후 필요 시.
