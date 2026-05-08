import { describe, expect, it } from 'vitest';
import {
  ACTION_TYPES,
  ACTION_ICONS,
  ACTION_LABELS,
  getActionColor,
  getActionIcon,
  getActionLabel,
  buildAuditQueryString,
} from './_lib';

describe('getActionColor', () => {
  it('returns green for create/add/bulk variants', () => {
    expect(getActionColor('user.create').text).toBe('text-green-400');
    expect(getActionColor('MEMBER_ADD').text).toBe('text-green-400');
    expect(getActionColor('user.bulk_create').text).toBe('text-green-400');
  });

  it('returns red for delete/remove variants', () => {
    expect(getActionColor('user.delete').text).toBe('text-red-400');
    expect(getActionColor('MEMBER_REMOVE').text).toBe('text-red-400');
  });

  it('returns blue for update/change/reset variants', () => {
    expect(getActionColor('class.update').text).toBe('text-blue-400');
    expect(getActionColor('MEMBER_ROLE_CHANGE').text).toBe('text-blue-400');
    expect(getActionColor('user.reset_password').text).toBe('text-blue-400');
  });

  it('returns zinc for login/logout', () => {
    expect(getActionColor('LOGIN').text).toBe('text-zinc-400');
    expect(getActionColor('LOGOUT').text).toBe('text-zinc-400');
    expect(getActionColor('ADMIN_LOGIN').text).toBe('text-zinc-400');
  });

  it('returns orange for broadcast/send', () => {
    expect(getActionColor('broadcast.send').text).toBe('text-orange-400');
  });

  it('falls back to zinc for unknown actions', () => {
    expect(getActionColor('unknown.action').text).toBe('text-zinc-400');
    expect(getActionColor('').text).toBe('text-zinc-400');
  });

  it('precedence: create wins over login when both keywords present', () => {
    // hypothetical "create_admin_signin" — create keyword takes precedence
    expect(getActionColor('create_admin_signin').text).toBe('text-green-400');
  });
});

describe('getActionLabel / getActionIcon', () => {
  it('returns Korean label for known actions', () => {
    expect(getActionLabel('LOGIN')).toBe('로그인');
    expect(getActionLabel('user.create')).toBe('유저 생성');
    expect(getActionLabel('VIDEO_JOIN')).toBe('화상 입장');
  });

  it('falls back to raw action when label missing', () => {
    expect(getActionLabel('unknown.action')).toBe('unknown.action');
  });

  it('returns icon for known actions', () => {
    expect(getActionIcon('LOGIN')).toBe('🔑');
    expect(getActionIcon('broadcast.send')).toBe('📢');
  });

  it('falls back to default icon when action unknown', () => {
    expect(getActionIcon('unknown.action')).toBe('🔹');
  });
});

describe('ACTION_TYPES / dictionary parity', () => {
  it('every non-"all" ACTION_TYPES entry has a matching label', () => {
    for (const t of ACTION_TYPES) {
      if (t === 'all') continue;
      expect(ACTION_LABELS[t]).toBeTruthy();
    }
  });

  it('every non-"all" ACTION_TYPES entry has a matching icon', () => {
    for (const t of ACTION_TYPES) {
      if (t === 'all') continue;
      expect(ACTION_ICONS[t]).toBeTruthy();
    }
  });
});

describe('buildAuditQueryString', () => {
  it('returns empty string when filter is "all" and others empty', () => {
    expect(buildAuditQueryString({
      actionFilter: 'all', userSearch: '', dateFrom: '', dateTo: '',
    })).toBe('');
  });

  it('omits action when "all" but includes user/date when set', () => {
    const qs = buildAuditQueryString({
      actionFilter: 'all', userSearch: 'jaehun', dateFrom: '2026-01-01', dateTo: '',
    });
    const params = new URLSearchParams(qs);
    expect(params.get('action')).toBeNull();
    expect(params.get('user')).toBe('jaehun');
    expect(params.get('from')).toBe('2026-01-01');
    expect(params.get('to')).toBeNull();
  });

  it('includes action when not "all"', () => {
    const qs = buildAuditQueryString({
      actionFilter: 'user.delete', userSearch: '', dateFrom: '', dateTo: '',
    });
    expect(new URLSearchParams(qs).get('action')).toBe('user.delete');
  });

  it('encodes all four filters when populated', () => {
    const qs = buildAuditQueryString({
      actionFilter: 'broadcast.send',
      userSearch: '재헌 admin',
      dateFrom: '2026-05-01',
      dateTo: '2026-05-09',
    });
    const params = new URLSearchParams(qs);
    expect(params.get('action')).toBe('broadcast.send');
    expect(params.get('user')).toBe('재헌 admin');
    expect(params.get('from')).toBe('2026-05-01');
    expect(params.get('to')).toBe('2026-05-09');
  });

  it('treats empty string user/date as absent', () => {
    const qs = buildAuditQueryString({
      actionFilter: 'LOGIN', userSearch: '', dateFrom: '', dateTo: '',
    });
    const params = new URLSearchParams(qs);
    expect(params.get('user')).toBeNull();
    expect(params.get('from')).toBeNull();
    expect(params.get('to')).toBeNull();
    expect(params.get('action')).toBe('LOGIN');
  });
});
