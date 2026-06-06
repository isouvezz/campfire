import { describe, it, expect } from 'vitest';
import { jsonToMarkdown, mentionLinksToPlainText, type TiptapJsonNode } from './tiptap-to-markdown';

function doc(...content: TiptapJsonNode[]): TiptapJsonNode {
  return { type: 'doc', content };
}
function para(...content: TiptapJsonNode[]): TiptapJsonNode {
  return { type: 'paragraph', content };
}
function linkText(text: string, href: string): TiptapJsonNode {
  return { type: 'text', text, marks: [{ type: 'link', attrs: { href } }] };
}

describe('jsonToMarkdown link 안전성', () => {
  it('http/https 링크는 마크다운 링크로 직렬화한다', () => {
    expect(jsonToMarkdown(doc(para(linkText('click', 'https://x.com'))))).toBe('[click](https://x.com)');
    expect(jsonToMarkdown(doc(para(linkText('h', 'http://x.com'))))).toBe('[h](http://x.com)');
  });

  it('javascript:/data: 등 위험 스킴은 링크화하지 않고 텍스트만 남긴다 (마크다운 주입 방지)', () => {
    expect(jsonToMarkdown(doc(para(linkText('click', 'javascript:alert(1)'))))).toBe('click');
    expect(jsonToMarkdown(doc(para(linkText('x', 'data:text/html,abc'))))).toBe('x');
  });
});

describe('jsonToMarkdown codeBlock fence 탈출 방지', () => {
  it('language attr의 백틱·개행을 제거한다', () => {
    const node = doc({
      type: 'codeBlock',
      attrs: { language: 'js\n```\ninjected' },
      content: [{ type: 'text', text: 'code' }],
    });
    // language의 \n과 ```가 제거되어 fence가 깨지지 않음.
    expect(jsonToMarkdown(node)).toBe('```jsinjected\ncode\n```');
  });

  it('정상 language는 그대로 사용한다', () => {
    const node = doc({ type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: 'x' }] });
    expect(jsonToMarkdown(node)).toBe('```ts\nx\n```');
  });
});

describe('jsonToMarkdown heading', () => {
  function heading(level: number, text: string): TiptapJsonNode {
    return { type: 'heading', attrs: { level }, content: [{ type: 'text', text }] };
  }
  it('level별 # 접두로 직렬화한다', () => {
    expect(jsonToMarkdown(doc(heading(1, '제목1')))).toBe('# 제목1');
    expect(jsonToMarkdown(doc(heading(2, '제목2')))).toBe('## 제목2');
    expect(jsonToMarkdown(doc(heading(6, '여섯')))).toBe('###### 여섯');
  });
  it('level 누락/범위초과는 1~6로 보정', () => {
    expect(jsonToMarkdown(doc({ type: 'heading', content: [{ type: 'text', text: 'x' }] }))).toBe('# x');
    expect(jsonToMarkdown(doc({ type: 'heading', attrs: { level: 9 }, content: [{ type: 'text', text: 'y' }] }))).toBe('###### y');
  });
  it('제목 내 굵게 마크는 보존', () => {
    expect(jsonToMarkdown(doc({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '강조', marks: [{ type: 'bold' }] }] }))).toBe('## **강조**');
  });
});

describe('jsonToMarkdown channelMention', () => {
  it('channelMention → [#name](channel:id) 직렬화 (id 임베드)', () => {
    const node = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'channelMention', attrs: { id: 'ch-123', label: '공지사항' } },
    ] }] };
    expect(jsonToMarkdown(node as never)).toBe('[#공지사항](channel:ch-123)');
  });

  it('channelMention label의 대괄호는 제거(링크 깨짐 방지)', () => {
    const node = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'channelMention', attrs: { id: 'ch-1', label: 'a]b[c' } },
    ] }] };
    expect(jsonToMarkdown(node as never)).toBe('[#abc](channel:ch-1)');
  });
});

describe('jsonToMarkdown 리스트(중첩 포함)', () => {
  function text(t: string): TiptapJsonNode {
    return { type: 'text', text: t };
  }
  function li(...content: TiptapJsonNode[]): TiptapJsonNode {
    return { type: 'listItem', content };
  }
  function ul(...items: TiptapJsonNode[]): TiptapJsonNode {
    return { type: 'bulletList', content: items };
  }
  function ol(...items: TiptapJsonNode[]): TiptapJsonNode {
    return { type: 'orderedList', content: items };
  }

  it('평면 불릿 리스트 — 항목마다 "- " 마커 + 줄바꿈', () => {
    const node = doc(ul(li(para(text('A'))), li(para(text('B')))));
    expect(jsonToMarkdown(node)).toBe('- A\n- B');
  });

  it('중첩 불릿 — 깊이마다 2칸 들여쓰기(엔터 시 인풋창과 동일 구조)', () => {
    // A
    //   B
    //     C
    const node = doc(ul(li(para(text('A')), ul(li(para(text('B')), ul(li(para(text('C')))))))));
    expect(jsonToMarkdown(node)).toBe('- A\n  - B\n    - C');
  });

  it('순서 리스트 — "N. " 마커 + 중첩은 마커 폭(3칸) 들여쓰기', () => {
    const node = doc(ol(li(para(text('A')), ol(li(para(text('B')))))));
    expect(jsonToMarkdown(node)).toBe('1. A\n   1. B');
  });

  it('불릿 안에 순서 리스트 중첩 혼합', () => {
    const node = doc(ul(li(para(text('A')), ol(li(para(text('B'))), li(para(text('C')))))));
    expect(jsonToMarkdown(node)).toBe('- A\n  1. B\n  2. C');
  });
});

describe('jsonToMarkdown mention (id 임베드)', () => {
  it('id 있으면 [@label](mention:id) — 공백·괄호 닉네임 전체 보존', () => {
    const node = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'mention', attrs: { id: 'u-1', label: '오서아3 (이준영테스트중)' } },
    ] }] };
    expect(jsonToMarkdown(node as never)).toBe('[@오서아3 (이준영테스트중)](mention:u-1)');
  });

  it('mention label의 대괄호는 제거(링크 깨짐 방지)', () => {
    const node = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'mention', attrs: { id: 'u-2', label: 'a]b[c' } },
    ] }] };
    expect(jsonToMarkdown(node as never)).toBe('[@abc](mention:u-2)');
  });

  it('id 없으면 평문 @label 폴백', () => {
    const node = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'mention', attrs: { label: '홍길동' } },
    ] }] };
    expect(jsonToMarkdown(node as never)).toBe('@홍길동');
  });

  it('@all 예약 키워드(id=all)는 id 임베드하지 않고 평문 @all로 직렬화 (서버 @all 감지 보존)', () => {
    const node = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'mention', attrs: { id: 'all', label: 'all' } },
    ] }] };
    expect(jsonToMarkdown(node as never)).toBe('@all');
  });
});

describe('jsonToMarkdown groupMention (id 임베드)', () => {
  it('id 있으면 [@@이름](group:id) 직렬화', () => {
    const node = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'groupMention', attrs: { id: 'g-1', label: '1조' } },
    ] }] };
    expect(jsonToMarkdown(node as never)).toBe('[@@1조](group:g-1)');
  });

  it('id 없으면 레거시 평문 @@slug 직렬화', () => {
    const node = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'groupMention', attrs: { label: 'team-a' } },
    ] }] };
    expect(jsonToMarkdown(node as never)).toBe('@@team-a');
  });

  it('groupMention label의 대괄호는 제거 (링크 깨짐 방지)', () => {
    const node = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'groupMention', attrs: { id: 'g-2', label: 'a]b[c' } },
    ] }] };
    expect(jsonToMarkdown(node as never)).toBe('[@@abc](group:g-2)');
  });
});

describe('mentionLinksToPlainText (미리보기 평문 환원)', () => {
  it('[@label](mention:id) → @label (라벨의 @ 보존)', () => {
    expect(mentionLinksToPlainText('안녕 [@홍길동](mention:u-1) 님')).toBe('안녕 @홍길동 님');
  });

  it('[#label](channel:id) → #label', () => {
    expect(mentionLinksToPlainText('[#공지](channel:ch-1) 확인')).toBe('#공지 확인');
  });

  it('공백·괄호 포함 닉네임 멘션도 전체 라벨 보존 (스크린샷 재현 케이스)', () => {
    expect(
      mentionLinksToPlainText('[@관리자](mention:70b96870-764f-4921-bade-84dd2c1887f8) 알림 테스트에요'),
    ).toBe('@관리자 알림 테스트에요');
  });

  it('[@@label](group:id) → @@label (라벨의 @@ 보존)', () => {
    expect(mentionLinksToPlainText('[@@1조](group:g-1) 모여요')).toBe('@@1조 모여요');
  });

  it('한 메시지에 멘션·채널·그룹 멘션 혼합', () => {
    expect(mentionLinksToPlainText('[@A](mention:1) 그리고 [#B](channel:2) 또 [@@C](group:3)')).toBe('@A 그리고 #B 또 @@C');
  });

  it('일반 http 링크는 변환하지 않는다', () => {
    expect(mentionLinksToPlainText('[click](https://x.com)')).toBe('[click](https://x.com)');
  });

  it('멘션이 없으면 원문 그대로 (그룹 @@slug·평문 불변)', () => {
    expect(mentionLinksToPlainText('@@team-leads 평문 @홍길동')).toBe('@@team-leads 평문 @홍길동');
  });
});
