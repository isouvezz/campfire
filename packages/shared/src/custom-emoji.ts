/** 커스텀 이모지 이름: 소문자 영숫자로 시작, 2~31자, _ - 허용. 콜론 없이 저장. */
export const CUSTOM_EMOJI_NAME_RE = /^[a-z0-9][a-z0-9_-]{1,30}$/;
export function isValidCustomEmojiName(name: string): boolean {
  return CUSTOM_EMOJI_NAME_RE.test(name);
}
export const CUSTOM_EMOJI_MAX_BYTES = 256 * 1024;
export const CUSTOM_EMOJI_PER_CLASS_MAX = 200;
export const CUSTOM_EMOJI_ALLOWED_MIME = ['image/png', 'image/webp', 'image/jpeg', 'image/gif'] as const;
export const CUSTOM_EMOJI_MIME_EXT: Record<string, string> = {
  'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/gif': 'gif',
};
