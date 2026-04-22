export { auth as middleware } from '@/lib/auth';

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - api/auth (NextAuth routes)
     * - login page
     * - static files
     * - favicon
     */
    '/((?!api/auth|login|_next/static|_next/image|favicon.ico).*)',
  ],
};
