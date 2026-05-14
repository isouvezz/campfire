import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isValidCharacter } from '@/features/lounge/lib/lounge-presets';

export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const body = (await req.json()) as { loungeCharacter?: string; loungeColorHue?: number };
  const character = body.loungeCharacter;
  const hue = body.loungeColorHue;
  if (typeof character !== 'string' || !isValidCharacter(character)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid character' } }, { status: 400 });
  }
  if (typeof hue !== 'number' || hue < 0 || hue > 360) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'hue out of range' } }, { status: 400 });
  }
  await prisma.user.update({
    where: { id: session.user.id as string },
    data: { loungeCharacter: character, loungeColorHue: hue },
  });
  return NextResponse.json({ data: { ok: true } });
}
