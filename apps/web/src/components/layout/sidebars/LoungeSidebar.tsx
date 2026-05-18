const ITEMS = [
  { id: 'main-square', label: '🏠 메인 광장' },
  { id: 'work', label: '🛠 작업 공간' },
  { id: 'lounge-room', label: '☕ 휴게실' },
  { id: 'my-location', label: '본인 위치' },
];

export function LoungeSidebar() {
  return (
    <nav aria-label="라운지 메뉴" className="p-2">
      <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        라운지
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
