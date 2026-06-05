import { describe, it, expect } from 'vitest';
import {
  EXT_TO_MIME,
  DEFAULT_ALLOWED_EXTENSIONS,
  DEFAULT_ALLOWED_MIME_TYPES,
  FORCE_DOWNLOAD_EXTENSIONS,
  extractExtension,
  extensionsToMimes,
  buildAcceptAttribute,
} from '../file-types';

describe('extractExtension', () => {
  it('파일명에서 소문자 확장자 추출', () => {
    expect(extractExtension('report.PDF')).toBe('pdf');
    expect(extractExtension('사진.JPG')).toBe('jpg');
    expect(extractExtension('archive.tar.gz')).toBe('gz');
    expect(extractExtension('한글문서.hwp')).toBe('hwp');
  });
  it('확장자 없으면 빈 문자열', () => {
    expect(extractExtension('README')).toBe('');
    expect(extractExtension('.gitignore')).toBe('gitignore'); // 선행 점만 있는 경우는 토큰으로 취급
  });
});

describe('기본 허용 목록', () => {
  it('요청된 안전 확장자 포함(svg·hwp·hwpx·md·mp4·7z 등)', () => {
    for (const ext of ['svg', 'hwp', 'hwpx', 'odt', 'rtf', 'md', 'xml', 'yaml', 'mp4', 'mp3', '7z', 'tar', 'rar', 'avif', 'heic']) {
      expect(DEFAULT_ALLOWED_EXTENSIONS).toContain(ext);
      expect(EXT_TO_MIME[ext]).toBeTruthy();
    }
  });
  it('위험 확장자 미포함(html/js/exe 등)', () => {
    for (const ext of ['html', 'htm', 'js', 'mjs', 'exe', 'bat', 'sh', 'php']) {
      expect(DEFAULT_ALLOWED_EXTENSIONS).not.toContain(ext);
      expect(EXT_TO_MIME[ext]).toBeUndefined();
    }
  });
  it('svg는 image/svg+xml로 매핑', () => {
    expect(EXT_TO_MIME['svg']).toBe('image/svg+xml');
  });
  it('svg는 강제 다운로드 대상(FORCE_DOWNLOAD_EXTENSIONS), 일반 이미지는 아님', () => {
    expect(FORCE_DOWNLOAD_EXTENSIONS.has('svg')).toBe(true);
    expect(FORCE_DOWNLOAD_EXTENSIONS.has('png')).toBe(false);
    expect(FORCE_DOWNLOAD_EXTENSIONS.has('pdf')).toBe(false);
  });
});

describe('extensionsToMimes', () => {
  it('확장자 → MIME 집합(미매핑 무시)', () => {
    const set = extensionsToMimes(['jpg', 'png', 'xyz123']);
    expect(set.has('image/jpeg')).toBe(true);
    expect(set.has('image/png')).toBe(true);
    expect(set.size).toBe(2);
  });
});

describe('DEFAULT_ALLOWED_MIME_TYPES', () => {
  it('기본 확장자의 MIME 전부 + 대체 zip MIME 포함', () => {
    expect(DEFAULT_ALLOWED_MIME_TYPES.has('image/svg+xml')).toBe(true);
    expect(DEFAULT_ALLOWED_MIME_TYPES.has('application/x-hwp')).toBe(true);
    expect(DEFAULT_ALLOWED_MIME_TYPES.has('application/x-zip-compressed')).toBe(true);
  });
});

describe('buildAcceptAttribute', () => {
  it('확장자를 .ext로 결합', () => {
    expect(buildAcceptAttribute(['jpg', 'png', 'pdf'])).toBe('.jpg,.png,.pdf');
  });
  it('인자 없으면 기본 목록 사용', () => {
    const accept = buildAcceptAttribute();
    expect(accept).toContain('.svg');
    expect(accept).toContain('.hwp');
    expect(accept.startsWith('.')).toBe(true);
  });
});
