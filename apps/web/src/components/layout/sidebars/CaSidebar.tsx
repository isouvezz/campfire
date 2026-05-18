const ITEMS = [
  { id: 'schedule', label: '📋 CA 일정 게시판' },
  { id: 'one-on-one', label: '💌 1on1 신청' },
  { id: 'history', label: '참여 히스토리' },
];

export function CaSidebar() {
  return (
    <nav aria-label="CA 메뉴" className="p-2">
      <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        CA
      </p>
      <ul className="mt-1 space-y-px">
        {ITEMS.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              title="준비 중"
              className="flex w-full cursor-not-allowed items-center rounded px-2 py-1.5 text-sm text-zinc-500 hover:bg-white/[0.03]"
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
