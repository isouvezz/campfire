import { describe, expect, it } from 'vitest';
import {
  ALLOWED_FILE_ACCEPT,
  formatFileSize,
  extractSuccessfulAttachments,
  buildBroadcastBody,
  extractErrorMessage,
  parseUploadResponse,
  computeCanSend,
  computeUploadPercent,
  type PendingFileLike,
  type UploadResult,
} from './_lib';

const sampleResult = (name = 'a.png'): UploadResult => ({
  fileName: name,
  fileSize: 100,
  mimeType: 'image/png',
  url: `https://files/${name}`,
});

describe('ALLOWED_FILE_ACCEPT', () => {
  it('contains image, document, and archive types', () => {
    // 운영 노션 "공지 첨부 정책"과 키 항목 일치 보장.
    expect(ALLOWED_FILE_ACCEPT).toContain('image/jpeg');
    expect(ALLOWED_FILE_ACCEPT).toContain('image/png');
    expect(ALLOWED_FILE_ACCEPT).toContain('image/gif');
    expect(ALLOWED_FILE_ACCEPT).toContain('image/webp');
    expect(ALLOWED_FILE_ACCEPT).toContain('.pdf');
    expect(ALLOWED_FILE_ACCEPT).toContain('.docx');
    expect(ALLOWED_FILE_ACCEPT).toContain('.xlsx');
    expect(ALLOWED_FILE_ACCEPT).toContain('.pptx');
    expect(ALLOWED_FILE_ACCEPT).toContain('.zip');
  });

  it('does not include arbitrary executables', () => {
    expect(ALLOWED_FILE_ACCEPT).not.toContain('.exe');
    expect(ALLOWED_FILE_ACCEPT).not.toContain('.sh');
    expect(ALLOWED_FILE_ACCEPT).not.toContain('.app');
  });
});

describe('formatFileSize', () => {
  it('returns bytes for values under 1KB', () => {
    expect(formatFileSize(0)).toBe('0B');
    expect(formatFileSize(1)).toBe('1B');
    expect(formatFileSize(1023)).toBe('1023B');
  });

  it('returns rounded KB for values under 1MB', () => {
    expect(formatFileSize(1024)).toBe('1KB');
    expect(formatFileSize(1500)).toBe('1KB'); // 1.46 → 1
    expect(formatFileSize(1536)).toBe('2KB'); // 1.5 → 2 (banker's not used)
    expect(formatFileSize(1024 * 1024 - 1)).toBe('1024KB');
  });

  it('returns one-decimal MB for values >= 1MB', () => {
    expect(formatFileSize(1024 * 1024)).toBe('1.0MB');
    expect(formatFileSize(1024 * 1024 * 1.5)).toBe('1.5MB');
    expect(formatFileSize(1024 * 1024 * 50)).toBe('50.0MB');
  });
});

describe('extractSuccessfulAttachments', () => {
  it('returns empty array for empty input', () => {
    expect(extractSuccessfulAttachments([])).toEqual([]);
  });

  it('skips files still uploading', () => {
    const files: PendingFileLike[] = [
      { uploading: true, result: sampleResult('a.png') },
      { uploading: false, result: sampleResult('b.png') },
    ];
    const out = extractSuccessfulAttachments(files);
    expect(out).toHaveLength(1);
    expect(out[0]?.fileName).toBe('b.png');
  });

  it('skips files with error even if result present', () => {
    const files: PendingFileLike[] = [
      { uploading: false, error: 'too large', result: sampleResult('c.pdf') },
      { uploading: false, result: sampleResult('d.pdf') },
    ];
    const out = extractSuccessfulAttachments(files);
    expect(out).toHaveLength(1);
    expect(out[0]?.fileName).toBe('d.pdf');
  });

  it('skips files without result object', () => {
    const files: PendingFileLike[] = [
      { uploading: false }, // no result, no error — incomplete state
      { uploading: false, result: sampleResult('e.png') },
    ];
    expect(extractSuccessfulAttachments(files)).toHaveLength(1);
  });

  it('preserves order across mixed states', () => {
    const files: PendingFileLike[] = [
      { uploading: false, result: sampleResult('1.png') },
      { uploading: true, result: sampleResult('2.png') },
      { uploading: false, result: sampleResult('3.png') },
      { uploading: false, error: 'x', result: sampleResult('4.png') },
      { uploading: false, result: sampleResult('5.png') },
    ];
    expect(extractSuccessfulAttachments(files).map((r) => r.fileName)).toEqual([
      '1.png',
      '3.png',
      '5.png',
    ]);
  });
});

describe('buildBroadcastBody', () => {
  it('omits attachments key when no attachments present', () => {
    const body = buildBroadcastBody({
      message: '   hello   ',
      selectedClassIds: ['c1', 'c2'],
      attachments: [],
    });
    expect(body).toEqual({ message: 'hello', classIds: ['c1', 'c2'] });
    expect(body.attachments).toBeUndefined();
    expect(Object.keys(body)).not.toContain('attachments');
  });

  it('includes attachments key when at least one upload result present', () => {
    const body = buildBroadcastBody({
      message: 'hi',
      selectedClassIds: ['c1'],
      attachments: [sampleResult('a.png')],
    });
    expect(body.attachments).toHaveLength(1);
    expect(body.attachments?.[0]?.fileName).toBe('a.png');
  });

  it('trims surrounding whitespace from message', () => {
    const body = buildBroadcastBody({
      message: '\n  공지   \t',
      selectedClassIds: [],
      attachments: [],
    });
    expect(body.message).toBe('공지');
  });

  it('materialises Set inputs into an array', () => {
    const body = buildBroadcastBody({
      message: 'm',
      selectedClassIds: new Set(['c2', 'c1']),
      attachments: [],
    });
    expect(Array.isArray(body.classIds)).toBe(true);
    expect(body.classIds).toHaveLength(2);
  });
});

describe('extractErrorMessage', () => {
  it('returns server-provided error message when present', () => {
    expect(
      extractErrorMessage({ error: { message: '클래스가 선택되지 않았습니다' } }, '전송 실패'),
    ).toBe('클래스가 선택되지 않았습니다');
  });

  it('falls back when json is null', () => {
    expect(extractErrorMessage(null, '전송 실패')).toBe('전송 실패');
  });

  it('falls back when error key missing', () => {
    expect(extractErrorMessage({}, '전송 실패')).toBe('전송 실패');
  });

  it('falls back when error.message missing', () => {
    expect(extractErrorMessage({ error: {} }, '전송 실패')).toBe('전송 실패');
  });
});

describe('parseUploadResponse', () => {
  it('returns data field when present', () => {
    const text = JSON.stringify({ data: sampleResult('x.png') });
    expect(parseUploadResponse(text)?.fileName).toBe('x.png');
  });

  it('returns undefined when data field missing', () => {
    expect(parseUploadResponse('{}')).toBeUndefined();
  });

  it('throws on invalid JSON (caller handles)', () => {
    expect(() => parseUploadResponse('not-json')).toThrow();
  });
});

describe('computeCanSend', () => {
  const base = {
    message: 'hello',
    selectedCount: 1,
    isUploading: false,
    hasFileError: false,
  };

  it('true when message non-empty, classes selected, no upload pending, no errors', () => {
    expect(computeCanSend(base)).toBe(true);
  });

  it('false when message is whitespace only', () => {
    expect(computeCanSend({ ...base, message: '   ' })).toBe(false);
  });

  it('false when no classes selected', () => {
    expect(computeCanSend({ ...base, selectedCount: 0 })).toBe(false);
  });

  it('false during upload', () => {
    expect(computeCanSend({ ...base, isUploading: true })).toBe(false);
  });

  it('false when any file errored', () => {
    expect(computeCanSend({ ...base, hasFileError: true })).toBe(false);
  });
});

describe('computeUploadPercent', () => {
  it('returns 0 when total is 0 (lengthComputable=false guard)', () => {
    expect(computeUploadPercent(50, 0)).toBe(0);
  });

  it('returns 0 when total is negative (defensive)', () => {
    expect(computeUploadPercent(50, -1)).toBe(0);
  });

  it('rounds to nearest integer', () => {
    expect(computeUploadPercent(1, 3)).toBe(33);
    expect(computeUploadPercent(2, 3)).toBe(67);
  });

  it('returns 100 at completion', () => {
    expect(computeUploadPercent(1024, 1024)).toBe(100);
  });

  it('handles 0 / 0 case as 0', () => {
    expect(computeUploadPercent(0, 0)).toBe(0);
  });
});
