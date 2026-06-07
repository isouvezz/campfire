import { describe, expect, it } from 'vitest';
import {
  ALLOWED_FILE_ACCEPT,
  computeNextSelectAllState,
  formatAttachmentCountLabel,
  formatBroadcastConfirmMessage,
  formatFileSize,
  formatTargetClassLabel,
  extractSuccessfulAttachments,
  buildBroadcastBody,
  extractErrorMessage,
  hasErrorFiles,
  hasUploadingFiles,
  mapClassesResponse,
  MAX_MESSAGE_LENGTH,
  parseUploadErrorBody,
  parseUploadResponse,
  computeCanSend,
  computeUploadPercent,
  selectAllButtonLabel,
  toggleClassSelection,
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
  // 공유 file-types(@campfire/shared) buildAcceptAttribute()에서 파생 — 확장자(.ext) 콤마 목록.
  // 토큰 단위로 검증(substring 오탐 방지 — 예: '.json'이 '.js'를 포함).
  const exts = ALLOWED_FILE_ACCEPT.split(',');
  it('contains image, document, and archive extensions', () => {
    expect(exts).toContain('.png');
    expect(exts).toContain('.jpg');
    expect(exts).toContain('.pdf');
    expect(exts).toContain('.docx');
    expect(exts).toContain('.zip');
  });

  it('includes the expanded types web supports (hwp/svg)', () => {
    expect(exts).toContain('.hwp');
    expect(exts).toContain('.svg');
  });

  it('does not include arbitrary executables/scripts', () => {
    expect(exts).not.toContain('.exe');
    expect(exts).not.toContain('.bat');
    expect(exts).not.toContain('.js');
    expect(exts).not.toContain('.sh');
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

describe('MAX_MESSAGE_LENGTH', () => {
  it('caps at 2000 characters (운영 노션 공지 채널 정책)', () => {
    // 변경 시 backend validation도 함께 갱신해야 함 — 의도적 invariant.
    expect(MAX_MESSAGE_LENGTH).toBe(2000);
  });
});

describe('parseUploadErrorBody', () => {
  it('returns server error.message when JSON shape matches', () => {
    const text = JSON.stringify({ error: { message: '50MB 초과' } });
    expect(parseUploadErrorBody(text, '업로드 실패')).toBe('50MB 초과');
  });

  it('returns fallback when error.message missing', () => {
    expect(parseUploadErrorBody('{"error":{}}', '기본 메시지')).toBe('기본 메시지');
  });

  it('returns fallback when JSON is invalid (not throws)', () => {
    // XHR 응답이 HTML 같은 비-JSON일 때도 호출 측이 try/catch 없이 사용 가능해야 함.
    expect(parseUploadErrorBody('<html>500</html>', '업로드 실패')).toBe('업로드 실패');
  });

  it('returns fallback for empty body', () => {
    expect(parseUploadErrorBody('', '업로드 실패')).toBe('업로드 실패');
  });

  it('returns fallback when JSON parses to null', () => {
    expect(parseUploadErrorBody('null', '업로드 실패')).toBe('업로드 실패');
  });
});

describe('toggleClassSelection', () => {
  it('adds id when not present', () => {
    const out = toggleClassSelection(new Set(['a']), 'b');
    expect(Array.from(out).sort()).toEqual(['a', 'b']);
  });

  it('removes id when already present', () => {
    const out = toggleClassSelection(new Set(['a', 'b']), 'a');
    expect(Array.from(out)).toEqual(['b']);
  });

  it('does not mutate the input Set', () => {
    const input = new Set(['a']);
    toggleClassSelection(input, 'b');
    expect(Array.from(input)).toEqual(['a']);
  });

  it('toggling twice returns equivalent membership', () => {
    const start = new Set(['a']);
    const once = toggleClassSelection(start, 'b');
    const twice = toggleClassSelection(once, 'b');
    expect(Array.from(twice).sort()).toEqual(['a']);
  });
});

describe('computeNextSelectAllState', () => {
  it('returns empty Set when current size equals total (전체 해제)', () => {
    const out = computeNextSelectAllState(3, ['a', 'b', 'c']);
    expect(out.size).toBe(0);
  });

  it('returns Set of all ids when current size < total (전체 선택)', () => {
    const out = computeNextSelectAllState(1, ['a', 'b', 'c']);
    expect(Array.from(out).sort()).toEqual(['a', 'b', 'c']);
  });

  it('returns Set of all ids when current is empty', () => {
    const out = computeNextSelectAllState(0, ['a', 'b']);
    expect(Array.from(out).sort()).toEqual(['a', 'b']);
  });

  it('returns empty Set when total is 0 (idempotent boundary)', () => {
    // currentSize=0, allIds=[] → size === length → 전체 해제 분기 (빈 Set 그대로)
    expect(computeNextSelectAllState(0, []).size).toBe(0);
  });

  it('does not include duplicates from input ids list', () => {
    // Set 생성자가 중복 제거 — 호출 측 보장에 의존하지 않는 안전망.
    const out = computeNextSelectAllState(0, ['a', 'a', 'b']);
    expect(Array.from(out).sort()).toEqual(['a', 'b']);
  });
});

describe('hasUploadingFiles', () => {
  it('returns true when at least one file is uploading', () => {
    const files: PendingFileLike[] = [
      { uploading: false, result: sampleResult() },
      { uploading: true },
    ];
    expect(hasUploadingFiles(files)).toBe(true);
  });

  it('returns false when no files are uploading', () => {
    const files: PendingFileLike[] = [
      { uploading: false, result: sampleResult() },
      { uploading: false, error: 'x' },
    ];
    expect(hasUploadingFiles(files)).toBe(false);
  });

  it('returns false for empty list', () => {
    expect(hasUploadingFiles([])).toBe(false);
  });
});

describe('hasErrorFiles', () => {
  it('returns true when at least one file has error', () => {
    const files: PendingFileLike[] = [
      { uploading: false, result: sampleResult() },
      { uploading: false, error: '50MB 초과' },
    ];
    expect(hasErrorFiles(files)).toBe(true);
  });

  it('returns false when no errors present', () => {
    const files: PendingFileLike[] = [
      { uploading: false, result: sampleResult() },
      { uploading: true },
    ];
    expect(hasErrorFiles(files)).toBe(false);
  });

  it('returns false for empty list', () => {
    expect(hasErrorFiles([])).toBe(false);
  });

  it('treats undefined error as falsy (not boolean true)', () => {
    // PendingFileLike.error는 optional string — undefined도 false.
    const files: PendingFileLike[] = [{ uploading: false, error: undefined }];
    expect(hasErrorFiles(files)).toBe(false);
  });
});

describe('mapClassesResponse', () => {
  it('returns empty array when json is null', () => {
    expect(mapClassesResponse(null)).toEqual([]);
  });

  it('returns empty array when json is undefined', () => {
    expect(mapClassesResponse(undefined)).toEqual([]);
  });

  it('returns empty array when data field missing', () => {
    expect(mapClassesResponse({})).toEqual([]);
  });

  it('returns empty array when data is null', () => {
    expect(mapClassesResponse({ data: null })).toEqual([]);
  });

  it('returns empty array for empty data list', () => {
    expect(mapClassesResponse({ data: [] })).toEqual([]);
  });

  it('maps id and name only — strips other fields', () => {
    // 응답에 다른 필드가 추가되어도 폼이 영향받지 않음 — 최소 surface 보장.
    const json = {
      data: [
        { id: 'c1', name: '클래스 1', extra: 'ignored', archived: true },
        { id: 'c2', name: '클래스 2', members: 30 },
      ],
    } as unknown as { data: { id: string; name: string }[] };
    expect(mapClassesResponse(json)).toEqual([
      { id: 'c1', name: '클래스 1' },
      { id: 'c2', name: '클래스 2' },
    ]);
  });

  it('preserves input order', () => {
    const json = {
      data: [
        { id: 'z', name: 'Z' },
        { id: 'a', name: 'A' },
        { id: 'm', name: 'M' },
      ],
    };
    expect(mapClassesResponse(json).map((c) => c.id)).toEqual(['z', 'a', 'm']);
  });
});

describe('formatBroadcastConfirmMessage', () => {
  it('formats single class count', () => {
    expect(formatBroadcastConfirmMessage(1)).toBe('1개 클래스의 공지 채널에 메시지를 전송합니다.');
  });

  it('formats many class count', () => {
    expect(formatBroadcastConfirmMessage(42)).toBe('42개 클래스의 공지 채널에 메시지를 전송합니다.');
  });

  it('formats zero (caller responsibility — send button is gated separately)', () => {
    // computeCanSend가 0 차단을 책임지므로 이 helper는 단순 포맷.
    expect(formatBroadcastConfirmMessage(0)).toBe('0개 클래스의 공지 채널에 메시지를 전송합니다.');
  });
});

describe('selectAllButtonLabel', () => {
  it('returns "전체 해제" when all selected (size === total)', () => {
    expect(selectAllButtonLabel(3, 3)).toBe('전체 해제');
  });

  it('returns "전체 선택" when partial selection', () => {
    expect(selectAllButtonLabel(1, 3)).toBe('전체 선택');
  });

  it('returns "전체 선택" when none selected', () => {
    expect(selectAllButtonLabel(0, 3)).toBe('전체 선택');
  });

  it('returns "전체 해제" at empty boundary (0===0 — vacuously all selected)', () => {
    // 빈 클래스 목록에서도 라벨은 동작 분기와 일치 (computeNextSelectAllState 짝).
    expect(selectAllButtonLabel(0, 0)).toBe('전체 해제');
  });
});

describe('formatTargetClassLabel', () => {
  it('formats selected/total counts', () => {
    expect(formatTargetClassLabel(2, 5)).toBe('대상 클래스 (2/5)');
  });

  it('formats zero selection', () => {
    expect(formatTargetClassLabel(0, 5)).toBe('대상 클래스 (0/5)');
  });

  it('formats empty class list as 0/0', () => {
    expect(formatTargetClassLabel(0, 0)).toBe('대상 클래스 (0/0)');
  });

  it('formats fully selected state', () => {
    expect(formatTargetClassLabel(5, 5)).toBe('대상 클래스 (5/5)');
  });
});

describe('formatAttachmentCountLabel', () => {
  it('formats zero attachments', () => {
    expect(formatAttachmentCountLabel(0)).toBe('첨부 파일 (0)');
  });

  it('formats single attachment', () => {
    expect(formatAttachmentCountLabel(1)).toBe('첨부 파일 (1)');
  });

  it('formats many attachments', () => {
    expect(formatAttachmentCountLabel(12)).toBe('첨부 파일 (12)');
  });
});
