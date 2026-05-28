import { describe, it, expect } from 'vitest';
import {
  LECTURE_CALL_DEFAULT_MESSAGE,
  computeAbsentStudentIds,
  sanitizeCallMessage,
  buildDmChannelName,
  parseUserId,
} from './lecture-call-lib';

describe('computeAbsentStudentIds', () => {
  it('전원 미접속이면 전체 반환', () => {
    expect(computeAbsentStudentIds(['a', 'b'], new Set())).toEqual(['a', 'b']);
  });
  it('일부 접속 시 미접속만', () => {
    expect(computeAbsentStudentIds(['a', 'b', 'c'], new Set(['b']))).toEqual(['a', 'c']);
  });
  it('전원 접속이면 빈 배열', () => {
    expect(computeAbsentStudentIds(['a', 'b'], new Set(['a', 'b']))).toEqual([]);
  });
  it('학생 0명이면 빈 배열', () => {
    expect(computeAbsentStudentIds([], new Set(['x']))).toEqual([]);
  });
});

describe('sanitizeCallMessage', () => {
  it('빈 값/공백이면 기본 문구', () => {
    expect(sanitizeCallMessage('   ')).toBe(LECTURE_CALL_DEFAULT_MESSAGE);
    expect(sanitizeCallMessage(undefined)).toBe(LECTURE_CALL_DEFAULT_MESSAGE);
  });
  it('trim 적용', () => {
    expect(sanitizeCallMessage('  안녕  ')).toBe('안녕');
  });
  it('상한 초과 시 잘림', () => {
    expect(sanitizeCallMessage('a'.repeat(600)).length).toBe(500);
  });
});

describe('buildDmChannelName', () => {
  it('정렬된 dm:a:b', () => {
    expect(buildDmChannelName('b', 'a')).toBe('dm:a:b');
    expect(buildDmChannelName('a', 'b')).toBe('dm:a:b');
  });
});

describe('parseUserId', () => {
  it('publisher identity는 그대로', () => {
    expect(parseUserId('u1')).toBe('u1');
  });
  it('viewer identity는 prefix만', () => {
    expect(parseUserId('u1:viewer-abc')).toBe('u1');
  });
});
