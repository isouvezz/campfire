const ITEMS = [
  { id: 'today', label: '오늘' },
  { id: 'history', label: '출석 히스토리' },
  { id: 'early-leave', label: '조퇴 신청' },
  { id: 'absence', label: '공결 신청' },
  { id: 'correction', label: '출석 정정 신청' },
  { id: 'certificate', label: '수강증명서 발급' },
  { id: 'progress', label: '수료 조건 진척도' },
];

export function AttendanceSidebar() {
  return (
    <nav aria-label="출석 메뉴" className="p-2">
      <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        출석 허브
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
