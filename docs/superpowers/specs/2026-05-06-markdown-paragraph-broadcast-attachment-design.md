# Markdown 단락/줄바꿈 fix + 일괄 공지 첨부 — Design

- **작성일**: 2026-05-06
- **작성자**: Claude (재헌 위임 자율 작업)
- **상태**: Approved (사용자 진행 승인)
- **Tier**: 2 (UX 개선·기능 추가, schema 변경 없음, 회귀 위험 sub-medium)

## 1. 문제

### 1-1. Markdown 단락/줄바꿈 미적용
사용자 보고: 일괄 공지에서 RichTextEditor로 단락/줄바꿈 작성 후 전송하면 채팅에 단일 줄로 합쳐 표시됨.

근본 원인: `packages/shared/src/markdown/tiptap-to-markdown.ts:25` `'doc'` case가 paragraph들을 `'\n'` 1개로 join. 그러나 CommonMark 표준은 단락 분리에 빈 줄(`\n\n`)을 요구 → react-markdown이 단일 paragraph로 렌더.

`hardBreak` (Shift+Enter)도 `'\n'` 1개 직렬화 — paragraph 내 줄바꿈도 표시 안 됨.

**채팅도 같은 결함**: ChatInput이 같은 `jsonToMarkdown` 사용. 사용자가 인지 못 한 이유는 채팅 메시지가 짧아서.

### 1-2. 일괄 공지 첨부 미구현
`apps/admin/src/app/broadcast/page.tsx`에 파일 선택 UI 부재, `route.ts`도 `attachments` 미처리. 의도적 비활성화 흔적 없음 — 초기 구현 누락으로 추정.

## 2. 정책

### 2-1. Markdown
- `jsonToMarkdown` doc level join: `'\n'` → `'\n\n'` — paragraph 단락 분리.
- `hardBreak` 직렬화: `'\n'` → `'  \n'` (trailing 2 spaces + newline, markdown 표준) — paragraph 내 줄바꿈.
- `remark-breaks` plugin **미도입**: 기존 메시지 광범위 영향 회피.

### 2-2. 일괄 공지 첨부
- 채팅 ChatInput과 동일한 UX(파일 선택 → preview → 첨부 포함 송신).
- 동일 첨부 URL을 N개 채널의 message에 참조 (S3 객체 1개, prisma.attachment row N개).
- 첨부 정책: 50MB cap, 이미지/PDF/문서 (`/api/v1/upload`와 동일).

## 3. 회귀 위험 분석 (Markdown)

| 케이스 | 기존 동작 | fix 후 | 영향 |
|---|---|---|---|
| **기존 DB 메시지 (`\n` 1개로 paragraph join)** | 단일 paragraph 렌더 | 같음 (DB content 변경 없음) | 영향 없음 |
| **기존 DB 메시지 (`\n\n` 이미 포함)** | 단락 분리 렌더 | 같음 | 영향 없음 |
| **새 메시지 (Enter 2번, paragraph 2개)** | 단일 paragraph 렌더 (현 결함) | 단락 분리 렌더 (의도) | **개선** |
| **새 메시지 (Shift+Enter, hardBreak)** | 줄바꿈 무시 (현 결함) | `<br>`로 렌더 (의도) | **개선** |
| **list / blockquote** | 정상 동작 | 같음 | 영향 없음 |

**결론: 기존 데이터 회귀 zero. 새 메시지부터 의도대로 표시.**

## 4. 변경 사항

### 4-1. PR #90 — `packages/shared/src/markdown/tiptap-to-markdown.ts`
```ts
case 'doc':
  return children.map(jsonToMarkdown).join('\n\n');  // '\n' → '\n\n'
case 'hardBreak':
  return '  \n';  // '\n' → '  \n'
```
나머지 case (list, blockquote 등)는 그대로 — paragraph 단위 분리는 doc level이 cover.

추가: 단위 테스트 `packages/shared/src/__tests__/tiptap-to-markdown.test.ts`
- paragraph 2개 → `\n\n`로 분리 확인
- hardBreak → `  \n` 확인
- 기존 케이스 (single paragraph, list, blockquote) 회귀 없음

### 4-2. PR #91 — `broadcast/page.tsx` + `broadcast/route.ts` 첨부 추가
**Page:**
- 파일 선택 input + preview (채팅 ChatInput 패턴 재사용)
- 업로드: 기존 `/api/v1/upload` endpoint (web, OCI 또는 local)
- 송신 body에 `attachments: [{fileName, fileSize, mimeType, url}]` 포함

**Route:**
- body에 attachments 받음
- prisma.message.create with attachments — N개 채널 트랜잭션 안에서 각각 attachment row 생성
- 동일 URL이지만 N row 별개 (각 메시지에 종속)

**검증 정책:**
- attachments는 optional (없어도 송신 가능, 현재 동작 유지)
- 50MB cap, mimeType validation은 채팅 messages POST와 동일 패턴

## 5. Edge case

### 5-1. Markdown
- **paragraph 1개 메시지**: doc.children에 paragraph 1개만 있으면 `\n\n` join 결과 paragraph 자체. 영향 없음.
- **빈 paragraph (사용자가 Enter 후 Shift+Enter 안 누르고 송신)**: TipTap이 빈 paragraph 노드 생성. `jsonToMarkdown` 결과 `\n\n\n\n` 가능 — markdown은 다중 빈 줄을 단락 1개 분리로 처리하므로 문제 없음.
- **codeBlock 안의 줄바꿈**: 그 안의 child는 text, jsonToMarkdown이 join 안 함. 영향 없음.

### 5-2. 첨부
- **첨부만 있고 메시지 빈 경우**: 현재 broadcast route는 `message` required. 첨부 단독 송신 허용은 별도 정책 결정 — 본 PR에서는 메시지 + 첨부 조합만 지원 (간단화).
- **첨부 업로드 실패**: 사용자에게 toast + 송신 차단.
- **N개 채널에 동일 첨부 row 중복**: 의도된 동작 (메시지 1:1 attachment 모델 유지). 향후 중복 url 검출 dedup은 별도.

## 6. 검증

### PR #90 (Markdown)
1. **단위 테스트** (`tiptap-to-markdown.test.ts`):
   - `paragraph 2개 → '\n\n' 포함` ✓
   - `hardBreak → '  \n'` ✓
   - `single paragraph → 그대로` ✓
   - `list → '- a\n- b'` ✓
2. **dev 런타임**:
   - 채팅에서 Enter 2번 + 텍스트 → 송신 → 단락 분리 표시 확인
   - 채팅에서 Shift+Enter + 텍스트 → 송신 → 줄바꿈 표시 확인
   - 기존 메시지 (DB single \n) 표시 변화 없음 확인 (채널 history fetch 후 비교)
3. **회귀 검증**: 기존 채팅 메시지 (`/messages?limit=50`) 렌더링이 변하지 않는지 (single paragraph, list 등)

### PR #91 (첨부)
1. **dev 런타임**:
   - admin /broadcast → 파일 선택 → preview → 송신 → 채널에 attachment 표시 확인
   - 첨부 없이 텍스트만 송신 → 정상 (회귀 없음)
2. **typecheck/lint/build/test PASS**

## 7. 비목표

- `remark-breaks` plugin 도입 (기존 메시지 광범위 영향 회피)
- 첨부만 있고 메시지 빈 경우 송신 허용 (별도 정책)
- 첨부 dedup (동일 URL N row 허용)
- broadcast 첨부에 progress bar / cancel UI (간단 구현부터)

## 8. PR 분할

| PR | 범위 | 회귀 위험 |
|---|---|---|
| **#90** | `jsonToMarkdown` 단락/줄바꿈 fix + 단위 테스트 | 매우 낮음 (기존 메시지 영향 zero) |
| **#91** | broadcast 첨부 UI + route 처리 | 낮음 (새 기능, 기존 동작 보존) |

#90 머지 후 #91 진행 권장 — markdown fix가 broadcast 첨부 메시지 표시에도 영향 (메시지 본문 markdown).
