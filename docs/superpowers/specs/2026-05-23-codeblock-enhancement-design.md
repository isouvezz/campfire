# 코드블록 고도화 Spec

> 작성일 2026-05-23. 채팅 코드블록을 작성·렌더 양쪽에서 슬랙/노션 수준으로 끌어올린다.
> 현재 렌더는 하이라이트(rehype-highlight+github-dark)·복사 버튼이 있으나, **작성(컴포저)이
> 약하고 언어가 직렬화에서 유실**된다. DB 마이그레이션 없음.

## 현행 분석
- **렌더(MarkdownContent)**: `rehype-highlight` + `github-dark.css` 테마 → 코드블록 문법 하이라이트 + 호버 복사 버튼. (양호)
- **작성(ChatInput)**: StarterKit 기본 `codeBlock`만 사용(`ChatInput.tsx:95`) — **타이핑 중 하이라이트 없음, 언어 선택 없음**. `@tiptap/extension-code-block-lowlight`·`lowlight`·`highlight.js`가 설치돼 있으나 **미사용(dead dep)**.
- **직렬화(jsonToMarkdown)**: codeBlock case가 ` ``` `만 출력, **`attrs.language` 미반영** → 언어를 지정해도 전송 시 유실되어 받는 쪽이 언어별 하이라이트 불가(auto-detect에 의존).
- **삽입**: ` ``` ` 입력룰로만 가능, UI 진입점 없음.

## 목표
- 컴포저에서 **타이핑 중 문법 하이라이트**(lowlight).
- 코드블록에 **언어 선택 드롭다운** + **언어가 마크다운(` ```lang `)으로 round-trip** → 작성·렌더 언어별 하이라이트 일치.
- 코드블록 **삽입 진입점** 제공.

## 확정 결정
- 언어 목록: lowlight `common`(약 35개 주요 언어) + `plaintext` 기본값.
- 삽입: 기존 ` ``` ` 입력룰 유지 + **버블 메뉴에 코드블록 토글 버튼 추가**(선택 라인 → 코드블록). 별도 상시 버튼 없음(슬림 유지).
- 언어 드롭다운: 코드블록 **NodeView**(ReactNodeViewRenderer)로 우상단 작은 `<select>`.

## 설계

### D1. 컴포저 CodeBlockLowlight 연결 (`ChatInput.tsx`)
- `StarterKit.configure({ codeBlock: false })`로 기본 코드블록 비활성.
- `import { createLowlight, common } from 'lowlight'; const lowlight = createLowlight(common);` (모듈 스코프 1회 생성).
- `CodeBlockLowlight.configure({ lowlight, defaultLanguage: 'plaintext', HTMLAttributes: { class: '<기존 코드블록 스타일>' } })`를 extensions에 추가.
- → 컴포저에서 코드블록 입력 시 lowlight 하이라이트 적용.

### D2. 언어 드롭다운 NodeView (신규 컴포넌트)
- `apps/web/src/features/chat/components/CodeBlockView.tsx`: `NodeViewWrapper` + 우상단 `<select>`(언어 목록) + `NodeViewContent as="code"`(또는 pre>code 구조). select 변경 시 `updateAttributes({ language })`.
- `CodeBlockLowlight.extend({ addNodeView() { return ReactNodeViewRenderer(CodeBlockView); } })`로 연결.
- 언어 목록: 자주 쓰는 우선 노출(javascript, typescript, python, json, bash, html, css, sql, java, plaintext …) — common 기반 셀렉트.

### D3. 직렬화기 언어 반영 (`packages/shared/src/markdown/tiptap-to-markdown.ts`)
- codeBlock case를 `attrs.language`가 있으면 ` ```${language} ` 로 출력:
```ts
case 'codeBlock': {
  const lang = (node.attrs?.['language'] as string | undefined) ?? '';
  const lang2 = lang && lang !== 'plaintext' ? lang : '';
  return '```' + lang2 + '\n' + children.map(jsonToMarkdown).join('') + '\n```';
}
```
- 단위 테스트 추가(언어 있음/없음 round-trip).

### D4. 삽입 진입점 (`ChatInput.tsx` 버블 메뉴)
- 버블 메뉴에 코드블록 토글 버튼 추가: `editor.chain().focus().toggleCodeBlock().run()`, `editor.isActive('codeBlock')` 활성 표시. (선택 라인을 코드블록으로 전환)
- 기존 ` ``` ` 입력룰은 그대로 유지.

### 렌더 측 (변경 거의 없음)
- `rehype-highlight`는 ` ```lang `의 언어 클래스를 사용해 하이라이트하므로, D3로 언어가 실리면 받는 쪽도 언어별 정확 하이라이트. 코드 변경 불필요(테마·복사 버튼 유지). 언어 라벨 표시를 원하면 `code({className})`에서 언어 추출해 배지 표기(선택, 소규모).

## 테스트
- **직렬화기**(vitest): codeBlock에 language 있으면 ` ```ts `, 없거나 plaintext면 ` ``` ` — round-trip 단위 테스트.
- **컴포저/NodeView**: lowlight 하이라이트·언어 드롭다운·버블 코드블록 토글은 런타임(chrome-devtools) 검증.

## 비범위 (YAGNI)
- 코드블록 줄 번호, diff 모드, 실행/프리뷰.
- 슬래시 커맨드(`/code`) — Tier 3 별도.
- 렌더 측 언어 라벨 배지는 선택(원하면 포함).

## 영향 / 주의
- DB 마이그레이션 없음. `@tiptap/extension-code-block-lowlight`는 이미 설치(미사용 → 사용 전환).
- StarterKit `codeBlock` 비활성 + CodeBlockLowlight 추가 시 노드 타입은 동일 `codeBlock`(language attr 추가) — 직렬화기/렌더 호환 유지.
- NodeView 도입으로 컴포저 코드블록 렌더가 React 컴포넌트화 — 기존 입력룰/단축키 동작 회귀 없는지 런타임 확인.
