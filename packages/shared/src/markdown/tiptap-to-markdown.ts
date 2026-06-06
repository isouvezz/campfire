/**
 * TipTap JSON 문서 → 마크다운 직렬화.
 *
 * 채팅 입력(ChatInput, web) / 어드민 일괄공지 입력(RichTextEditor, admin)이
 * 동일한 마크다운 규칙으로 메시지를 작성하기 위한 공유 구현.
 *
 * 채팅 메시지 렌더링은 마크다운 → HTML로 한 번 더 변환되므로,
 * 두 입력 컴포넌트가 같은 직렬화 규칙을 써야 받는 사용자 화면에서 동일하게 보인다.
 *
 * 의도적으로 TipTap 의존성을 갖지 않는다. JSONContent 타입은 호환 인터페이스만 정의.
 */

export interface TiptapJsonNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: TiptapJsonNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}

export function jsonToMarkdown(node: TiptapJsonNode): string {
  const children = node.content ?? [];
  switch (node.type) {
    case 'doc':
      // 단락 사이 빈 줄(\n\n)이 markdown 표준 paragraph 분리 시그널.
      // \n 1개로 join하면 react-markdown이 단일 paragraph로 합쳐 단락 구분이 깨진다.
      return children.map(jsonToMarkdown).join('\n\n');
    case 'paragraph': {
      const inner = children.map(jsonToMarkdown).join('');
      // 빈 단락(Enter 연속) — markdown은 다중 blank line을 collapse하므로 nbsp로 시각 공간 확보.
      return inner === '' ? ' ' : inner;
    }
    case 'heading': {
      // 에디터(StarterKit)는 `# ` 입력 시 heading 노드를 만든다. level(1~6)만큼 # 접두.
      const rawLevel = Number(node.attrs?.['level']) || 1;
      const level = Math.min(Math.max(rawLevel, 1), 6);
      const inner = children.map(jsonToMarkdown).join('');
      return `${'#'.repeat(level)} ${inner}`;
    }
    case 'text': {
      let text = node.text ?? '';
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') text = `**${text}**`;
        if (mark.type === 'italic') text = `*${text}*`;
        if (mark.type === 'code') text = `\`${text}\``;
        if (mark.type === 'strike') text = `~~${text}~~`;
        if (mark.type === 'link') {
          const href = mark.attrs?.['href'] as string | undefined;
          // http/https만 링크화 — javascript:/data: 등 위험 스킴은 텍스트로 둔다(마크다운 주입 방지).
          if (href && /^https?:\/\//i.test(href)) text = `[${text}](${href})`;
        }
      }
      return text;
    }
    case 'mention': {
      // id가 있으면 채널 멘션과 동일하게 id 임베드 링크로 직렬화한다 — 공백·괄호 포함 닉네임도
      // 링크 텍스트로 보존돼 전체가 하나로 하이라이트된다(평문 `@label`은 `@[\S]+` 정규식이
      // 첫 공백에서 끊겨 닉네임 일부만 하이라이트되던 문제). label의 []는 링크 문법 깨지므로 제거.
      const id = String(node.attrs?.['id'] ?? '');
      const label = String(node.attrs?.['label'] ?? '').replace(/[[\]]/g, '');
      // @all은 실유저가 아닌 예약 키워드(가상 멘션, id='all'). id 임베드하면 본문이
      // `[@all](mention:all)`이 돼 서버의 @all 감지(parseContentMentions `@all` 정규식)가
      // 깨진다(TASK-6141 회귀). 평문 `@all`로 직렬화해 감지를 보존한다.
      if (id === 'all') return '@all';
      return id ? `[@${label}](mention:${id})` : `@${label}`;
    }
    case 'groupMention': {
      // ChatInput에서 별도 노드 타입(`groupMention`)으로 등록한 그룹 멘션.
      // id 있으면 id 임베드 링크 `[@@이름](group:id)`, 없으면 레거시 평문 `@@slug`.
      // label의 []는 링크 문법 깨지므로 제거.
      const id = String(node.attrs?.['id'] ?? '');
      const label = String(node.attrs?.['label'] ?? '').replace(/[[\]]/g, '');
      return id ? `[@@${label}](group:${id})` : `@@${label}`;
    }
    case 'channelMention': {
      // ChatInput에서 별도 노드(`channelMention`, `#` trigger)로 등록.
      // id 임베드 링크로 직렬화 — 채널명 변경/중복에도 정확히 이동. label의 []는 링크 문법 깨지므로 제거.
      const id = String(node.attrs?.['id'] ?? '');
      const label = String(node.attrs?.['label'] ?? '').replace(/[[\]]/g, '');
      return `[#${label}](channel:${id})`;
    }
    case 'codeBlock': {
      const lang = (node.attrs?.['language'] as string | undefined) ?? '';
      // fence 탈출 방지: language attr에서 백틱·개행 제거(`\n```` 주입 차단).
      const fenceLang = (lang && lang !== 'plaintext' ? lang : '').replace(/[`\r\n]/g, '');
      return '```' + fenceLang + '\n' + children.map(jsonToMarkdown).join('') + '\n```';
    }
    case 'bulletList':
    case 'orderedList': {
      // 중첩 리스트 지원: listItem이 (문단 + 중첩 리스트)를 줄바꿈으로 내놓으면,
      // 항목 첫 줄엔 마커("- " 또는 "1. "), 이후 줄(중첩 리스트 등)은 마커 폭만큼 들여써
      // 부모 항목 하위로 가둔다. 들여쓰기가 없으면 마크다운이 중첩으로 파싱하지 못해 한 줄로 합쳐진다.
      const ordered = node.type === 'orderedList';
      return children
        .map((item, i) => {
          const marker = ordered ? `${i + 1}. ` : '- ';
          const indent = ' '.repeat(marker.length);
          const [first = '', ...rest] = jsonToMarkdown(item).split('\n');
          return [marker + first, ...rest.map((line) => indent + line)].join('\n');
        })
        .join('\n');
    }
    case 'listItem':
      // 문단(항목 텍스트)과 선택적 중첩 리스트를 줄바꿈으로 분리 — 중첩 리스트가 새 줄에서
      // 시작해야 부모 리스트(bulletList/orderedList)가 들여쓰기를 붙일 수 있다.
      return children.map(jsonToMarkdown).join('\n');
    case 'blockquote': {
      const inner = children.map(jsonToMarkdown).join('\n');
      return inner.split('\n').map((l) => `> ${l}`).join('\n');
    }
    case 'hardBreak':
      // markdown 표준 줄바꿈: trailing 2 spaces + newline. \n 1개는 단순 공백으로 처리됨.
      return '  \n';
    default:
      return children.map(jsonToMarkdown).join('');
  }
}

/**
 * 멘션·채널·그룹 임베드 링크를 **사람이 읽는 평문**으로 환원한다.
 *   `[@홍길동](mention:uuid)` → `@홍길동`
 *   `[#공지](channel:uuid)`   → `#공지`
 *   `[@@1조](group:uuid)`     → `@@1조`
 *
 * jsonToMarkdown이 사용자/채널/그룹 멘션을 id 임베드 링크로 직렬화하므로
 * (`case 'mention'`/`'channelMention'`/`'groupMention'`),
 * 마크다운을 **렌더하지 않고 content를 평문 그대로 표시**하는 표면(알림 인박스·멘션/답글 토스트
 * 미리보기 등)에서는 링크 문법이 그대로 새어 보인다. 그런 표면에서 이 함수로 환원한다.
 *
 * 라벨의 `@`/`#`/`@@` 접두는 링크 텍스트에 이미 포함돼 있어 그대로 보존된다. 레거시 평문
 * 그룹 멘션(`@@slug`)·일반 http 링크는 대상 스킴(mention/channel/group)이 아니므로 변경하지 않는다.
 *
 * 주의: 정규식이 `[`/`(` 미닫힘 입력에서 O(n²)로 동작하므로 **길이가 제한된 메시지 content**
 * (현재 작성 경로 ≤2000~5000자)에만 적용한다. 무제한·연결된 텍스트에 직접 돌리지 말 것.
 * 또한 멘션 링크가 중간에 잘리면 매칭 안 돼 깨진 문법이 남으므로, 자르기는 항상 이 함수 *뒤*에 한다.
 */
export function mentionLinksToPlainText(content: string): string {
  return content.replace(/\[([^\]]+)\]\((?:mention|channel|group):[^)]*\)/g, '$1');
}
