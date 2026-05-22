import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const BOTS = [
  { id: 'loadtest-1', name: 'loadtest-1 (기존)', publicIp: '130.162.141.243', privateIp: '10.0.1.171' },
  { id: 'loadtest-2', name: 'loadtest-2',        publicIp: '217.142.146.128', privateIp: '10.0.1.214' },
  { id: 'loadtest-3', name: 'loadtest-3',        publicIp: '132.145.85.248',  privateIp: '10.0.1.212' },
  { id: 'loadtest-4', name: 'loadtest-4',        publicIp: '193.122.99.124',  privateIp: '10.0.1.254' },
];

async function main() {
  for (const b of BOTS) {
    // capacityMax = publisher 입력 한도 (= 사용자에게 보이는 "잔여 N/350"의 N).
    // 실제 봇 자원 한도는 ~700 sim 참여자(= pub + sub, 99 sim per 50명)지만 그건 agent 내부 자원 보호 측 (CAPACITY_MAX env 700).
    // admin은 publisher 기준 350 단위로만 표시·검증해서 사용자 친화 유지.
    await prisma.loadtestBot.upsert({
      where: { id: b.id },
      update: { name: b.name, publicIp: b.publicIp, privateIp: b.privateIp, capacityMax: 350 },
      create: { id: b.id, name: b.name, publicIp: b.publicIp, privateIp: b.privateIp, capacityMax: 350, enabled: true },
    });
    console.log(`[seed-loadtest-bots] ✓ ${b.id} pub=${b.publicIp} priv=${b.privateIp}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
