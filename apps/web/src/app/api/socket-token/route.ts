import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import { auth } from '@/lib/auth';

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const secret = process.env['AUTH_SECRET'];
  if (!secret) {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'Server misconfigured' } }, { status: 500 });
  }

  const token = jwt.sign(
    {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      role: session.user.role,
    },
    secret,
    { expiresIn: '24h' },
  );

  return NextResponse.json({ token });
}
