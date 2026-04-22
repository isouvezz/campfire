'use server';

import { signIn } from '@/lib/auth';
import { isRedirectError } from 'next/dist/client/components/redirect-error';

export async function loginAction(_prev: { error?: string }, formData: FormData): Promise<{ error?: string }> {
  try {
    await signIn('credentials', {
      email: formData.get('email') as string,
      password: formData.get('password') as string,
      redirectTo: '/',
    });
    return {};
  } catch (error) {
    // Next.js redirect()는 에러를 throw하므로 re-throw 필수
    if (isRedirectError(error)) {
      throw error;
    }
    return { error: '이메일 또는 비밀번호가 올바르지 않습니다.' };
  }
}
