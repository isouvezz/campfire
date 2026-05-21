import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const BOTS = [
  { id: 'loadtest-1', name: 'loadtest-1 (기존)', publicIp: '130.162.141.243' },
  { id: 'loadtest-2', name: 'loadtest-2',        publicIp: '217.142.146.128' },
  { id: 'loadtest-3', name: 'loadtest-3',        publicIp: '132.145.85.248'  },
  { id: 'loadtest-4', name: 'loadtest-4',        publicIp: '193.122.99.124'  },
];

async function main() {
  for (const b of BOTS) {
    await prisma.loadtestBot.upsert({
      where: { id: b.id },
      update: { name: b.name, publicIp: b.publicIp },
      create: { id: b.id, name: b.name, publicIp: b.publicIp, capacityMax: 350, enabled: true },
    });
    console.log(`[seed-loadtest-bots] ✓ ${b.id} ${b.publicIp}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
