import { NextResponse } from 'next/server';
import { getPlatformLogo } from '@/lib/system-settings';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async () => {
  const logo = await getPlatformLogo();
  return NextResponse.json({ data: logo });
});
