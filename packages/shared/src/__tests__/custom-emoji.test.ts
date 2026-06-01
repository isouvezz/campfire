import { describe, it, expect } from 'vitest';
import { isValidCustomEmojiName, CUSTOM_EMOJI_MAX_BYTES, CUSTOM_EMOJI_PER_CLASS_MAX, CUSTOM_EMOJI_ALLOWED_MIME } from '../custom-emoji';

describe('isValidCustomEmojiName', () => {
  it('유효: 소문자 영숫자 _ - 2~31자', () => {
    expect(isValidCustomEmojiName('party_parrot')).toBe(true);
    expect(isValidCustomEmojiName('lgtm-2')).toBe(true);
    expect(isValidCustomEmojiName('ab')).toBe(true);
  });
  it('무효: 대문자·콜론·공백·시작기호·1자·31자초과', () => {
    expect(isValidCustomEmojiName('Party')).toBe(false);
    expect(isValidCustomEmojiName(':x:')).toBe(false);
    expect(isValidCustomEmojiName('a b')).toBe(false);
    expect(isValidCustomEmojiName('_x')).toBe(false);
    expect(isValidCustomEmojiName('a')).toBe(false);
    expect(isValidCustomEmojiName('a'.repeat(32))).toBe(false);
  });
  it('상수', () => {
    expect(CUSTOM_EMOJI_MAX_BYTES).toBe(256 * 1024);
    expect(CUSTOM_EMOJI_PER_CLASS_MAX).toBe(200);
    expect(CUSTOM_EMOJI_ALLOWED_MIME).toContain('image/gif');
  });
});
