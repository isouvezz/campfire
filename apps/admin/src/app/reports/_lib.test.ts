import { describe, expect, it } from 'vitest';
import {
  reportReasonLabel,
  reportStatusLabel,
  reportTargetTypeLabel,
  reportContentDisplay,
  REPORT_STATUS_TABS,
} from './_lib';

describe('report label helpers', () => {
  it('reason labels (한글)', () => {
    expect(reportReasonLabel('SPAM')).toBe('스팸/광고');
    expect(reportReasonLabel('HARASSMENT')).toBe('괴롭힘');
    expect(reportReasonLabel('INAPPROPRIATE')).toBe('부적절한 콘텐츠');
    expect(reportReasonLabel('OTHER')).toBe('기타');
  });
  it('unknown reason → 원본 반환', () => {
    expect(reportReasonLabel('WEIRD')).toBe('WEIRD');
  });
  it('status labels', () => {
    expect(reportStatusLabel('PENDING')).toBe('대기');
    expect(reportStatusLabel('RESOLVED')).toBe('완료');
    expect(reportStatusLabel('DISMISSED')).toBe('기각');
  });
  it('target type labels', () => {
    expect(reportTargetTypeLabel('USER')).toBe('사용자');
    expect(reportTargetTypeLabel('MESSAGE')).toBe('메시지');
  });
});

describe('reportContentDisplay', () => {
  it('USER 신고는 메시지 없음 → —', () => {
    expect(reportContentDisplay('USER', null)).toBe('—');
    expect(reportContentDisplay('USER', '무시됨')).toBe('—');
  });
  it('MESSAGE 신고 내용 표시', () => {
    expect(reportContentDisplay('MESSAGE', '욕설입니다')).toBe('욕설입니다');
  });
  it('MESSAGE 내용 null(삭제/없음) → 안내 문구', () => {
    expect(reportContentDisplay('MESSAGE', null)).toBe('(삭제됨 또는 없음)');
  });
});

describe('REPORT_STATUS_TABS', () => {
  it('대기→완료→기각 순서', () => {
    expect(REPORT_STATUS_TABS).toEqual(['PENDING', 'RESOLVED', 'DISMISSED']);
  });
});
