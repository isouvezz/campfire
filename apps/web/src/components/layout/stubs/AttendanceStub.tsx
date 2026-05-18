export function AttendanceStub() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#1e1f22]">
      <div className="max-w-md rounded-xl border border-[#3a3c43] bg-[#2c2e35] px-8 py-10 text-center">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">출석 허브</p>
        <h2 className="mb-3 text-lg font-medium text-white">준비 중</h2>
        <p className="text-sm leading-relaxed text-zinc-400">
          QR 인증·출석 히스토리·조퇴/공결/정정 신청·수강증명서 발급은 추후 단계에서 도입됩니다.
        </p>
      </div>
    </div>
  );
}
