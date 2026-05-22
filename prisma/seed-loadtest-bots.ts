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
    await prisma.loadtestBot.upsert({
      where: { id: b.id },
      update: { name: b.name, publicIp: b.publicIp, privateIp: b.privateIp, capacityMax: 700 },
      create: { id: b.id, name: b.name, publicIp: b.publicIp, privateIp: b.privateIp, capacityMax: 700, enabled: true },
    });
    console.log(`[seed-loadtest-bots] ✓ ${b.id} pub=${b.publicIp} priv=${b.privateIp}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
