import { mentionLinksToPlainText } from './markdown/tiptap-to-markdown';

const MAX = 120;
/** 답장 인용 참조용 한 줄 미리보기: 멘션 임베드 평문화 + 공백 정규화 + 길이 제한. */
export function buildReplyPreview(content: string): string {
  const plain = mentionLinksToPlainText(content).replace(/\s+/g, ' ').trim();
  return plain.length > MAX ? plain.slice(0, MAX) + '…' : plain;
}
