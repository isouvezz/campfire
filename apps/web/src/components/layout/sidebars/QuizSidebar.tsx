const ITEMS = [
  { id: 'today', label: '오늘 퀴즈' },
  { id: 'history', label: '히스토리' },
  { id: 'growth', label: '내 성장' },
];

export function QuizSidebar() {
  return (
    <nav aria-label="퀴즈 메뉴" className="p-2">
      <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        퀴즈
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
