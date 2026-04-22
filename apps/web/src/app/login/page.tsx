'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadingAccount, setLoadingAccount] = useState<string | null>(null);

  async function login(e: string, p: string) {
    setError('');
    setIsLoading(true);

    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: e, password: p }),
    });

    if (!res.ok) {
      setError('이메일 또는 비밀번호가 올바르지 않습니다.');
      setIsLoading(false);
      return;
    }

    router.push('/');
    router.refresh();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    login(email, password);
  }

  const testAccounts = [
    { label: '관리자', email: 'admin@likelion.org', color: 'bg-red-700 hover:bg-red-600' },
    { label: '강사', email: 'instructor@likelion.org', color: 'bg-blue-700 hover:bg-blue-600' },
    { label: '수강생', email: 'student@likelion.org', color: 'bg-green-700 hover:bg-green-600' },
  ];

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950">
      <div className="w-full max-w-sm space-y-6 rounded-lg border border-zinc-800 bg-zinc-900 p-8">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-white">Campfire</h1>
          <p className="mt-1 text-sm text-zinc-400">멋쟁이사자처럼 교육 플랫폼</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-zinc-300">
              이메일
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
              placeholder="you@likelion.org"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-zinc-300">
              비밀번호
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
              placeholder="••••••••"
            />
          </div>

          {error && <p className="text-sm text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2 focus:ring-offset-zinc-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoading ? '로그인 중...' : '로그인'}
          </button>
        </form>

        {process.env.NODE_ENV === 'development' && <div className="border-t border-zinc-800 pt-4">
          <p className="mb-2 text-center text-xs text-zinc-500">테스트 계정 (개발 전용)</p>
          <div className="flex gap-2">
            {testAccounts.map((acc) => (
              <button
                key={acc.email}
                onClick={() => { setLoadingAccount(acc.email); login(acc.email, 'password123'); }}
                disabled={isLoading}
                className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium text-white disabled:opacity-50 ${acc.color}`}
              >
                {loadingAccount === acc.email ? '...' : acc.label}
              </button>
            ))}
          </div>
        </div>}
      </div>
    </div>
  );
}
