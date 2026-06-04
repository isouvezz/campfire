# 멘션 전체 닉네임 하이라이트 설계 (TASK-6141)

> 공백·괄호가 포함된 닉네임 멘션이 첫 공백 앞까지만 하이라이트되던 문제를, 채널 멘션과 동일한 id 임베드 링크 직렬화로 해결한다.

## 문제

닉네임 "오서아3 (이준영테스트중)"를 멘션하면 하이라이트가 **"@오서아3"까지만** 적용되고 " (이준영테스트중)"은 평문으로 끊김.

## 근본 원인

- **직렬화**(`packages/shared/src/markdown/tiptap-to-markdown.ts:55-58`): 사용자 멘션을 경계 표시 없는 평문 `@${label}`로 직렬화 → `@오서아3 (이준영테스트중)`.
- **하이라이트**(`apps/web/src/features/chat/components/MarkdownContent.tsx:163`): 정규식 `@[\S]+`(= `@` + 비공백)이 **첫 공백에서 멈춤** → `@오서아3`만 매칭.
- **채널 멘션은 무관**: `[#label](channel:id)`로 id 임베드 링크 직렬화 → 이름 전체가 링크 텍스트라 안 끊김(MarkdownContent `a` 핸들러가 렌더). 그룹 멘션은 `@@slug`(공백 없는 슬러그)라 무관.

## 영향 범위 확인 (중요)

- **알림 fanout(`collectMentionUserIds`, `_lib.ts:187`)은 마크다운 텍스트가 아니라 TipTap 노드트리(`node.type==='mention'` → `node.attrs.id`)에서 userId를 추출** → **직렬화 변경과 무관, 영향 없음**(이미 id 기반).
- 검색: 새 직렬화도 닉네임이 링크 텍스트로 본문에 남아 텍스트 매칭에 영향 없음.

## 해결 (채널 멘션 패턴 미러)

사용자 멘션도 **id 임베드 링크로 직렬화**하고 `a` 핸들러에서 전체 라벨을 하이라이트.

### 1. 직렬화 — `tiptap-to-markdown.ts` `case 'mention'`
```ts
case 'mention': {
  const id = String(node.attrs?.['id'] ?? '');
  const label = String(node.attrs?.['label'] ?? '').replace(/[[\]]/g, '');
  // id가 있으면 채널 멘션과 동일하게 id 임베드 링크로 직렬화(공백·괄호 닉네임도 전체 하이라이트).
  // id 없으면(레거시/안전망) 기존 평문 @label.
  return id ? `[@${label}](mention:${id})` : `@${label}`;
}
```

### 2. 렌더 — `MarkdownContent.tsx`
- `SANITIZE_SCHEMA.protocols.href`에 `'mention'` 추가(현 `'channel'` 옆).
- `urlTransform`: `mention:`도 통과 — `url.startsWith('channel:') || url.startsWith('mention:') ? url : defaultUrlTransform(url)`.
- `a` 핸들러에 `mention:` 분기 추가(채널 분기 옆):
```tsx
if (href && href.startsWith('mention:')) {
  const text = String(Array.isArray(children) ? children.join('') : children ?? '');
  const name = text.replace(/^@/, '');
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onUserMentionClick?.(name, e); }}
      className="cursor-pointer rounded bg-blue-500/20 px-0.5 text-blue-400 transition-colors hover:bg-blue-500/30 hover:text-blue-300"
    >
      {children}
    </button>
  );
}
```
(클래스는 기존 사용자 멘션 하이라이트와 동일 — `bg-blue-500/20 text-blue-400`. 클릭은 기존 시그니처대로 **전체 이름**으로 `onUserMentionClick` 호출 → 잘리지 않은 정확한 이름으로 프로필 팝업.)

### 3. 레거시 유지
- 기존 평문 `@name` 정규식 경로(`highlightMentions`)는 **그대로 유지** — 이미 저장된 옛 메시지·직접 타이핑한 `@`의 폴백. id 임베드 링크는 `a` 핸들러가, 평문 `@`는 정규식이 처리(공존).

## 동작 결과
- 신규 멘션: `[@오서아3 (이준영테스트중)](mention:uid)` → **닉네임 전체 하이라이트** + 클릭 시 전체 이름으로 프로필.
- 레거시 `@name` 메시지: 기존대로(공백 닉네임은 여전히 잘림) — 소급 정정은 경계 정보 부재로 불가, going-forward 정상화.

## 엣지 케이스
- label에 `]`/`[` 포함 → 제거(링크 문법 보호, 채널 멘션과 동일). 괄호 `()`는 링크 텍스트라 안전.
- id 없는 멘션 노드(이론상) → 평문 `@label` 폴백.
- 멘션 라벨에 마크다운 특수문자(`*` `_`) → 링크 텍스트 내 강조 해석 가능성(채널 멘션과 동일한 기존 한계, 별도 처리 안 함).

## 테스트
- **단위(`tiptap-to-markdown` 직렬화)**: 공백·괄호 닉네임 멘션 노드 → `[@오서아3 (이준영테스트중)](mention:uid)`; `]` 포함 라벨 → 제거; id 없으면 `@label`.
- **렌더(MarkdownContent)**: `[@공백 이름](mention:id)` 입력 → 링크 텍스트 전체가 단일 멘션 버튼으로 하이라이트(`bg-blue-500/20`), 클릭 시 `onUserMentionClick('공백 이름', ...)`. 채널/그룹/레거시 `@name` 회귀 없음.

## 비범위 (YAGNI)
- 레거시 메시지 소급 재직렬화/백필.
- 클릭을 userId 기반 프로필 조회로 전환(현 이름 기반 유지 — 별도 작업).
- 그룹/채널 멘션 변경(이미 정상).
- 알림 fanout 변경(노드트리 id 기반이라 무관).
