import Link from 'next/link';
import { auth } from '@/lib/auth';
import { SpaceBackground } from '../../_landing/SpaceBackground';
import { AuthHeader } from '../../_landing/AuthHeader';
import { CARD_OUTER_WRAPPER_CLASSNAME, LOGIN_CARD_CLASSNAME } from '../../login/_lib';
import { AccountDeleteFlow } from './AccountDeleteFlow';

export const dynamic = 'force-dynamic';

export default async function AccountDeletePage() {
  const session = await auth();
  return (
    <SpaceBackground className="flex min-h-[100dvh] flex-col text-white">
      <AuthHeader />
      {/* 로그인/조인과 동일한 글래스 카드 레이아웃 */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-4">
        <div className={CARD_OUTER_WRAPPER_CLASSNAME}>
          <div className={LOGIN_CARD_CLASSNAME}>
            <h1 className="mb-4 text-lg font-bold text-white">회원 탈퇴</h1>
            {session?.user ? (
              <AccountDeleteFlow />
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-zinc-300">
                  캠프파이어 계정과 개인정보를 삭제합니다. 메시지 등 콘텐츠는 &apos;탈퇴한 사용자&apos;로 익명화되어 보존됩니다. 탈퇴를 진행하려면 로그인하세요.
                </p>
                <Link
                  href="/login?callbackUrl=/account/delete"
                  className="inline-block w-full rounded-lg bg-orange-600 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-orange-500"
                >
                  로그인 후 탈퇴 진행
                </Link>
              </div>
            )}
          </div>
        </div>
      </main>
    </SpaceBackground>
  );
}
