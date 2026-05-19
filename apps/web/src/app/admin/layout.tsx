import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';

/**
 * /admin 인증·권한 게이트 — server-side에서 강제.
 * - 미인증 → /login
 * - 인증됐지만 globalRole !== 'ADMIN' → / (홈)
 *
 * 자식 page.tsx는 client component라 useSession은 보조 안전망일 뿐이고,
 * 이 layout이 main gate. 미인증 사용자가 admin 페이지 HTML을 받지 못하도록 보장.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect('/login');
  }
  if (session.user.role !== 'ADMIN') {
    redirect('/');
  }
  return <>{children}</>;
}
