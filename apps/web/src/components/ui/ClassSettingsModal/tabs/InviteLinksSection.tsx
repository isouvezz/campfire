'use client';
import { useCallback, useEffect, useState } from 'react';
import { ROLE_LABELS, RoleSchema, type ClassRole } from '@campfire/shared';

interface Invite {
  id: string;
  role: string;
  url: string;
  expiresAt: string;
  createdAt: string;
  usedCount: number;
}

export function InviteLinksSection({
  classId,
  assignableRoles,
}: {
  classId: string;
  assignableRoles: ClassRole[];
}) {
  const [list, setList] = useState<Invite[]>([]);
  const [role, setRole] = useState<ClassRole>(assignableRoles[0] ?? 'STUDENT');
  const [expiry, setExpiry] = useState(
    () => new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
  );
  const [copied, setCopied] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const reload = useCallback(() => {
    fetch(`/api/v1/classes/${classId}/invitations`)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Invite[] }) => setList(j.data ?? []))
      .catch(() => null);
  }, [classId]);

  useEffect(reload, [reload]);

  async function create() {
    setErr('');
    const expiresAt = new Date(`${expiry}T23:59:59`).toISOString();
    const res = await fetch(`/api/v1/classes/${classId}/invitations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, expiresAt }),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok) {
      setErr((j as { error?: { message?: string } } | null)?.error?.message ?? '생성 실패');
      return;
    }
    reload();
  }

  async function revoke(id: string) {
    await fetch(`/api/v1/classes/${classId}/invitations/${id}`, { method: 'DELETE' });
    reload();
  }

  function copy(url: string, id: string) {
    void navigator.clipboard?.writeText(url);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  }

  const roleLabel = (v: string) => ROLE_LABELS[v as ClassRole] ?? v;

  return (
    <div className="mb-6 rounded-lg border border-control/50 p-4">
      <h3 className="mb-3 text-sm font-semibold text-foreground-bright">초대 링크</h3>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">
          역할
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as ClassRole)}
            className="mt-1 block rounded bg-surface-panel px-2 py-1.5 text-sm text-foreground-strong"
          >
            {RoleSchema.options
              .filter((r) => assignableRoles.includes(r))
              .map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          만료일
          <input
            type="date"
            value={expiry}
            min={new Date(Date.now() + 86400_000).toISOString().slice(0, 10)}
            onChange={(e) => setExpiry(e.target.value)}
            className="mt-1 block rounded bg-surface-panel px-2 py-1.5 text-sm text-foreground-strong"
          />
        </label>
        <button
          onClick={() => void create()}
          className="rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-500"
        >
          링크 만들기
        </button>
      </div>
      {err && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{err}</p>}
      <ul className="mt-3 space-y-2">
        {list.map((inv) => (
          <li
            key={inv.id}
            className="flex items-center gap-2 rounded bg-surface-panel px-3 py-2 text-xs"
          >
            <span className="rounded bg-control px-1.5 py-0.5 text-foreground-bright">
              {roleLabel(inv.role)}
            </span>
            <span className="flex-1 truncate text-muted-foreground">{inv.url}</span>
            <span className="text-faint-foreground">~{inv.expiresAt.slice(0, 10)}</span>
            <button
              onClick={() => copy(inv.url, inv.id)}
              className="rounded bg-control px-2 py-1 text-foreground-bright hover:bg-control-strong"
            >
              {copied === inv.id ? '복사됨' : '복사'}
            </button>
            <button
              onClick={() => void revoke(inv.id)}
              className="rounded px-2 py-1 text-subtle-foreground hover:text-red-600 dark:hover:text-red-400"
            >
              폐기
            </button>
          </li>
        ))}
        {list.length === 0 && (
          <li className="text-xs text-faint-foreground">활성 초대 링크가 없습니다.</li>
        )}
      </ul>
    </div>
  );
}
