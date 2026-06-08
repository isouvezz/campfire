import Link from 'next/link';
import { auth } from '@/lib/auth';
import { SpaceBackground } from '../../_landing/SpaceBackground';
import { AuthHeader } from '../../_landing/AuthHeader';
import { AccountDeleteFlow } from './AccountDeleteFlow';

export const dynamic = 'force-dynamic';

export default async function AccountDeletePage() {
  const session = await auth();
  return (
    <SpaceBackground className="flex min-h-[100dvh] flex-col text-white">
      <AuthHeader />
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center gap-5 px-4 text-center">
        <h1 className="text-xl font-bold">회원 탈퇴</h1>
        {session?.user ? (
          <AccountDeleteFlow />
        ) : (
          <div className="w-full max-w-sm space-y-4">
            <p className="text-sm text-zinc-300">
              캠프파이어 계정과 개인정보를 삭제합니다. 메시지 등 콘텐츠는 &apos;탈퇴한 사용자&apos;로 익명화되어 보존됩니다. 탈퇴를 진행하려면 로그인하세요.
            </p>
            <Link href="/login?callbackUrl=/account/delete" className="inline-block w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-500">
              로그인 후 탈퇴 진행
            </Link>
          </div>
        )}
      </main>
    </SpaceBackground>
  );
}
