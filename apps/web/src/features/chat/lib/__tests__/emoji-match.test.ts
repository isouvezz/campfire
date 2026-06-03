import { describe, it, expect } from 'vitest';
import { flattenStandardEmojis, filterEmojis, type StandardEmoji } from '../emoji-match';
import type { EmojiMartData } from '@emoji-mart/data';

// @emoji-mart/data 축약 픽스처
const DATA = {
  categories: [], aliases: {}, sheet: { cols: 0, rows: 0 },
  emojis: {
    smile: { id: 'smile', name: 'Grinning Face with Smiling Eyes', keywords: ['happy', 'joy'], skins: [{ unified: '1f604', native: '😄' }], version: 1 },
    smiley: { id: 'smiley', name: 'Smiling Face', keywords: ['happy'], skins: [{ unified: '1f603', native: '😃' }], version: 1 },
    smirk: { id: 'smirk', name: 'Smirking Face', keywords: ['smug'], skins: [{ unified: '1f60f', native: '😏' }], version: 1 },
    fire: { id: 'fire', name: 'Fire', keywords: ['flame', 'lit'], skins: [{ unified: '1f525', native: '🔥' }], version: 1 },
  },
} as unknown as EmojiMartData;

describe('flattenStandardEmojis', () => {
  it('id/name/native/keywords를 추출한다', () => {
    const list = flattenStandardEmojis(DATA);
    const smile = list.find((e) => e.id === 'smile');
    expect(smile).toBeDefined();
    expect(smile!.native).toBe('😄');
    expect(smile!.keywords).toContain('happy');
  });

  it('native 글리프가 없는 항목은 제외한다', () => {
    const dataNoNative = {
      categories: [], aliases: {}, sheet: { cols: 0, rows: 0 },
      emojis: {
        ghost: { id: 'ghost', name: 'No Skins', keywords: [], skins: [], version: 1 },
      },
    } as unknown as EmojiMartData;
    const list = flattenStandardEmojis(dataNoNative);
    expect(list.find((e) => e.id === 'ghost')).toBeUndefined();
    expect(list).toHaveLength(0);
  });
});

describe('filterEmojis', () => {
  const std: StandardEmoji[] = flattenStandardEmojis(DATA);

  it('1글자 쿼리는 빈 배열(트리거 게이팅)', () => {
    expect(filterEmojis('s', std, [])).toEqual([]);
  });

  it(':smi → smile/smiley/smirk 포함, fire 제외', () => {
    const r = filterEmojis('smi', std, []);
    const ids = r.map((c) => c.label);
    expect(ids).toContain('smile');
    expect(ids).toContain('smiley');
    expect(ids).toContain('smirk');
    expect(ids).not.toContain('fire');
  });

  it('표준 이모지는 native 글리프를 insert/native에 담는다', () => {
    const r = filterEmojis('smile', std, []);
    const smile = r.find((c) => c.label === 'smile')!;
    expect(smile.type).toBe('standard');
    expect(smile.insert).toBe('😄');
    expect(smile.native).toBe('😄');
  });

  it('키워드 매치(happy)도 노출된다', () => {
    const ids = filterEmojis('happy', std, []).map((c) => c.label);
    expect(ids).toContain('smile');
    expect(ids).toContain('smiley');
  });

  it('커스텀 이모지는 :name: 토큰을 insert에 담고 imageUrl을 보존한다', () => {
    const r = filterEmojis('par', std, [{ name: 'partyparrot', imageUrl: 'https://x/p.gif' }]);
    const custom = r.find((c) => c.type === 'custom')!;
    expect(custom.label).toBe('partyparrot');
    expect(custom.insert).toBe(':partyparrot:');
    expect(custom.imageUrl).toBe('https://x/p.gif');
  });

  it('대문자 쿼리도 소문자처럼 매치', () => {
    expect(filterEmojis('SMI', std, []).map((c) => c.label)).toContain('smile');
  });

  it('limit으로 결과 개수를 제한한다', () => {
    const many: StandardEmoji[] = Array.from({ length: 10 }, (_, i) => ({
      id: `fire${i}`, name: `f${i}`, native: '🔥', keywords: ['fire'],
    }));
    expect(filterEmojis('fi', many, [], 3).length).toBe(3);
  });

  it('표준 id와 커스텀 name이 같아도 둘 다 노출(key 접두사로 구분)', () => {
    const r = filterEmojis('fire', std, [{ name: 'fire', imageUrl: 'https://x/f.png' }]);
    const keys = r.map((c) => c.key);
    expect(keys).toContain('std:fire');
    expect(keys).toContain('custom:fire');
  });
});
