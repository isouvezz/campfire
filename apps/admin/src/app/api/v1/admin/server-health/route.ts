import { NextResponse } from 'next/server';
import * as net from 'node:net';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { RoomServiceClient } from 'livekit-server-sdk';

interface NodeConfig {
  id: string;
  label: string;
  url: string;
}

interface NodeResult {
  id: string;
  label: string;
  url: string;
  status: 'ok' | 'error';
  latencyMs: number;
  roomCount: number;
  participantCount: number;
  error?: string;
}

// Redis TCP PING — sends PING command and expects +PONG
function redisPing(host: string, port: number, timeoutMs = 3000): Promise<{ ok: boolean; latencyMs: number }> {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = net.createConnection({ host, port }, () => {
      socket.write('PING\r\n');
    });
    socket.setTimeout(timeoutMs);
    socket.on('data', (data: Buffer) => {
      const response = data.toString().trim();
      socket.destroy();
      resolve({ ok: response.includes('+PONG'), latencyMs: Date.now() - start });
    });
    socket.on('timeout', () => { socket.destroy(); resolve({ ok: false, latencyMs: Date.now() - start }); });
    socket.on('error', () => { socket.destroy(); resolve({ ok: false, latencyMs: Date.now() - start }); });
  });
}

// Check a single LiveKit node
async function checkLiveKitNode(node: NodeConfig, apiKey: string, apiSecret: string): Promise<NodeResult> {
  const start = Date.now();
  try {
    const svc = new RoomServiceClient(node.url, apiKey, apiSecret);
    const rooms = await svc.listRooms();
    const participantCount = rooms.reduce((sum, r) => sum + (r.numParticipants ?? 0), 0);
    return {
      ...node,
      status: 'ok',
      latencyMs: Date.now() - start,
      roomCount: rooms.length,
      participantCount,
    };
  } catch (err) {
    return {
      ...node,
      status: 'error',
      latencyMs: Date.now() - start,
      roomCount: 0,
      participantCount: 0,
      error: err instanceof Error ? err.message : 'Unknown error',
    };
  }
}

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const checks: Record<string, { status: 'ok' | 'error' | 'degraded'; latencyMs?: number; error?: string; details?: unknown }> = {};

  // --- PostgreSQL ---
  const pgStart = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks['postgres'] = { status: 'ok', latencyMs: Date.now() - pgStart };
  } catch (err) {
    checks['postgres'] = { status: 'error', latencyMs: Date.now() - pgStart, error: err instanceof Error ? err.message : 'Unknown' };
  }

  // --- Redis (real TCP PING) ---
  try {
    const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);
    const host = url.hostname;
    const port = parseInt(url.port || '6379', 10);
    const result = await redisPing(host, port);
    checks['redis'] = result.ok
      ? { status: 'ok', latencyMs: result.latencyMs }
      : { status: 'error', latencyMs: result.latencyMs, error: 'PING failed' };
  } catch (err) {
    checks['redis'] = { status: 'error', error: err instanceof Error ? err.message : 'Unknown' };
  }

  // --- LiveKit Multi-Node ---
  const apiKey = process.env['LIVEKIT_API_KEY'] ?? '';
  const apiSecret = process.env['LIVEKIT_API_SECRET'] ?? '';

  // Load node config from system settings, fallback to env
  let nodes: NodeConfig[] = [];
  try {
    const setting = await prisma.systemSetting.findUnique({ where: { key: 'livekit.nodes' } });
    if (setting?.value && Array.isArray(setting.value)) {
      nodes = (setting.value as unknown as NodeConfig[]).filter(n => n.url);
    }
  } catch { /* ignore */ }

  if (nodes.length === 0) {
    const defaultUrl = process.env['LIVEKIT_HOST'] ?? process.env['LIVEKIT_URL'];
    if (defaultUrl) {
      nodes = [{ id: 'default', label: 'LiveKit', url: defaultUrl }];
    }
  }

  let livekitNodes: NodeResult[] = [];
  if (nodes.length > 0 && apiKey && apiSecret) {
    const results = await Promise.allSettled(nodes.map(n => checkLiveKitNode(n, apiKey, apiSecret)));
    livekitNodes = results.map((r, i) =>
      r.status === 'fulfilled' ? r.value : { ...nodes[i]!, status: 'error' as const, latencyMs: 0, roomCount: 0, participantCount: 0, error: 'Check failed' }
    );
  } else if (nodes.length === 0) {
    livekitNodes = [{ id: 'none', label: 'LiveKit', url: '', status: 'error', latencyMs: 0, roomCount: 0, participantCount: 0, error: 'LIVEKIT_HOST not configured' }];
  }

  // Aggregate cluster stats
  const upNodes = livekitNodes.filter(n => n.status === 'ok');
  const totalRooms = livekitNodes.reduce((s, n) => s + n.roomCount, 0);
  const totalParticipants = livekitNodes.reduce((s, n) => s + n.participantCount, 0);

  // Read max capacity from settings or default 300/node.
  // settings 페이지가 모든 값을 string JSON으로 저장하므로 number/string 둘 다 수용.
  let maxPerNode = 300;
  try {
    const capSetting = await prisma.systemSetting.findUnique({ where: { key: 'livekit.maxParticipants' } });
    const raw = capSetting?.value;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      maxPerNode = raw;
    } else if (typeof raw === 'string') {
      const parsed = parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed > 0) maxPerNode = parsed;
    }
  } catch { /* ignore */ }

  const maxCapacity = nodes.length * maxPerNode;
  const utilizationPct = maxCapacity > 0 ? Math.round((totalParticipants / maxCapacity) * 1000) / 10 : 0;

  // Aggregate LiveKit status
  const avgLatency = upNodes.length > 0
    ? Math.round(upNodes.reduce((s, n) => s + n.latencyMs, 0) / upNodes.length)
    : 0;

  let livekitStatus: 'ok' | 'degraded' | 'error' = 'ok';
  if (upNodes.length === 0) livekitStatus = 'error';
  else if (upNodes.length < nodes.length) livekitStatus = 'degraded';

  checks['livekit'] = {
    status: livekitStatus,
    latencyMs: avgLatency,
    details: { roomCount: totalRooms, participantCount: totalParticipants },
  };

  const allHealthy = checks['postgres']?.status === 'ok' && checks['redis']?.status === 'ok' && livekitStatus === 'ok';

  return NextResponse.json({
    data: {
      healthy: allHealthy,
      checks,
      livekitNodes,
      clusterStats: {
        totalNodes: nodes.length,
        upNodes: upNodes.length,
        totalRooms,
        totalParticipants,
        maxCapacity,
        utilizationPct,
      },
      timestamp: new Date().toISOString(),
    },
  }, { status: 200 });
});
