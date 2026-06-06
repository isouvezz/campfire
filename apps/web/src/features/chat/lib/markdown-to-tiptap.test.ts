import { describe, it, expect } from 'vitest';
import { markdownToTiptap, type TiptapNode } from './markdown-to-tiptap';

describe('markdownToTiptap', () => {
  it('유저/채널 임베드 + 그룹/@전체 마커 → 노드', () => {
    const doc = markdownToTiptap('안녕 [@홍길동](mention:u-1) [#공지](channel:c-1) @@team @all 끝');
    const p = doc.content[0] as TiptapNode;
    const types = (p.content ?? []).map((n: TiptapNode) => n.type);
    expect(types).toContain('mention');
    expect(types).toContain('channelMention');
    expect(types).toContain('groupMention');
    const mention = (p.content ?? []).find((n: TiptapNode) => n.type === 'mention');
    expect(mention?.attrs).toEqual({ id: 'u-1', label: '홍길동' });
  });

  it('그룹 id 임베드 [@@이름](group:id) → groupMention {id, label}', () => {
    const doc = markdownToTiptap('[@@1조](group:g-abc)');
    const p = doc.content[0] as TiptapNode;
    const node = (p.content ?? []).find((n: TiptapNode) => n.type === 'groupMention');
    expect(node?.attrs).toEqual({ id: 'g-abc', label: '1조' });
  });

  it('레거시 @@slug → groupMention {label} (id 없음)', () => {
    const doc = markdownToTiptap('@@team-a 안녕');
    const p = doc.content[0] as TiptapNode;
    const node = (p.content ?? []).find((n: TiptapNode) => n.type === 'groupMention');
    expect(node?.attrs).toEqual({ label: 'team-a' });
    expect(node?.attrs?.['id']).toBeUndefined();
  });

  it('그룹 id 임베드 라운드트립 [@@이름](group:id)', async () => {
    const { jsonToMarkdown } = await import('@campfire/shared');
    const md = '[@@1조](group:g-abc)';
    expect(jsonToMarkdown(markdownToTiptap(md)).trim()).toBe(md);
  });

  it('레거시 @@slug 라운드트립 보존', async () => {
    const { jsonToMarkdown } = await import('@campfire/shared');
    const md = '@@team-leads 안녕';
    expect(jsonToMarkdown(markdownToTiptap(md)).trim()).toBe(md);
  });
  it('빈/평문은 단일 paragraph text', () => {
    const doc = markdownToTiptap('그냥 텍스트');
    expect((doc.content[0] as TiptapNode).content?.[0]).toEqual({ type: 'text', text: '그냥 텍스트' });
  });
  it('jsonToMarkdown ↔ markdownToTiptap 라운드트립(임베드 보존)', async () => {
    const { jsonToMarkdown } = await import('@campfire/shared');
    const md = '[@김](mention:u-2) 와 [#일반](channel:c-3)';
    expect(jsonToMarkdown(markdownToTiptap(md)).trim()).toBe(md);
  });
  it('여러 단락(\\n\\n) 라운드트립 — 빈 단락 주입/누적 없음', async () => {
    const { jsonToMarkdown } = await import('@campfire/shared');
    const md = '첫 단락 [@김](mention:u-2)\n\n둘째 단락 [#일반](channel:c-3)';
    // 1회 라운드트립이 원본과 동일해야(빈 줄 주입 없음)
    expect(jsonToMarkdown(markdownToTiptap(md)).trim()).toBe(md);
  });
  it('반복 편집(저장→로드→저장)에 단락이 늘어나지 않는다(멱등)', async () => {
    const { jsonToMarkdown } = await import('@campfire/shared');
    const md = '한 줄\n\n두 줄\n\n세 줄';
    const once = jsonToMarkdown(markdownToTiptap(md)).trim();
    const twice = jsonToMarkdown(markdownToTiptap(once)).trim();
    expect(once).toBe(md);
    expect(twice).toBe(once);
  });
  it('여러 단락 → 단락당 paragraph 노드', () => {
    const doc = markdownToTiptap('a\n\nb');
    expect(doc.content.length).toBe(2);
    expect((doc.content[0] as TiptapNode).content?.[0]).toEqual({ type: 'text', text: 'a' });
    expect((doc.content[1] as TiptapNode).content?.[0]).toEqual({ type: 'text', text: 'b' });
  });
});
