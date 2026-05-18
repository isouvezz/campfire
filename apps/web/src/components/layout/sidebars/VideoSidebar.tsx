const ITEMS = [
  { id: 'today-class', label: '🔴 오늘 수업' },
  { id: 'materials', label: '자료실' },
  { id: 'recordings', label: '녹화 다시 보기' },
  { id: 'qna', label: '강의 QnA' },
];

export function VideoSidebar() {
  return (
    <nav aria-label="강의 메뉴" className="p-2">
      <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        강의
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
