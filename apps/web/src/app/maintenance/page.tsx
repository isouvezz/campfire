import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default function MaintenancePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-modal-deep px-6 text-center">
      <div className="max-w-md">
        <div className="mb-6 text-6xl">🛠</div>
        <h1 className="text-2xl font-bold text-foreground-strong">점검 중입니다</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          시스템 점검을 위해 일시적으로 서비스가 중단되었습니다.<br />
          잠시 후 다시 접속해주세요.
        </p>
        <div className="mt-8 text-xs text-faint-foreground">
          관리자는{' '}
          <Link href="/admin" className="text-orange-600 dark:text-orange-400 hover:underline">
            /admin
          </Link>
          {' '}에서 정상 접근 가능합니다.
        </div>
      </div>
    </main>
  );
}
