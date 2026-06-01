import { NextResponse } from 'next/server';

// 데스크톱 설치파일 안정 링크. 버전 박힌 OCI 파일명은 릴리스마다 바뀌므로,
// 이 라우트가 자동업데이트 피드(latest*.yml)에서 현재 파일명을 읽어 302 리다이렉트한다.
// 홈페이지는 이 고정 경로(/api/download/<target>)만 링크하면 된다.
//   - /api/download/mac-arm64  → Apple Silicon dmg
//   - /api/download/mac-intel  → Intel dmg
//   - /api/download/windows    → Windows nsis exe
// 피드가 단일 진실 공급원이라 릴리스 시 수동 작업이 없다.

const OCI_BASE =
  'https://objectstorage.ap-seoul-1.oraclecloud.com/n/cnjym6jpawby/b/campfire-desktop/o';

type Target = { feed: string; pick: (files: string[]) => string | undefined };

const TARGETS: Record<string, Target> = {
  'mac-arm64': { feed: 'latest-mac.yml', pick: (f) => f.find((n) => n.endsWith('-arm64.dmg')) },
  'mac-intel': { feed: 'latest-mac.yml', pick: (f) => f.find((n) => n.endsWith('.dmg') && !n.includes('-arm64')) },
  windows: { feed: 'latest.yml', pick: (f) => f.find((n) => n.endsWith('.exe')) },
};

/** electron-updater 피드(YAML)의 files[].url 목록만 추출(경량 파서). */
function parseFeedFiles(yaml: string): string[] {
  return [...yaml.matchAll(/^\s*-\s*url:\s*(.+)$/gm)].map((m) => m[1]?.trim() ?? '').filter(Boolean);
}

export async function GET(_req: Request, { params }: { params: Promise<{ target: string }> }) {
  const { target } = await params;
  const cfg = TARGETS[target];
  if (!cfg) return new NextResponse('Unknown download target', { status: 404 });

  let yaml: string;
  try {
    const res = await fetch(`${OCI_BASE}/${cfg.feed}`, { next: { revalidate: 300 } });
    if (!res.ok) throw new Error(`feed ${res.status}`);
    yaml = await res.text();
  } catch {
    return new NextResponse('Download feed unavailable', { status: 502 });
  }

  const file = cfg.pick(parseFeedFiles(yaml));
  if (!file) return new NextResponse('No matching installer in feed', { status: 404 });

  return NextResponse.redirect(`${OCI_BASE}/${encodeURIComponent(file)}`, 302);
}
