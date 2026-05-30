import 'next-auth';

declare module 'next-auth' {
  interface User {
    role?: string;
    sessionVersion?: number;
  }

  interface Session {
    user: {
      id: string;
      role: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
  }
}
