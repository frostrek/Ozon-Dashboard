#!/usr/bin/env node
import { prisma } from './lib/prisma.js';
import { runMorningDispatch } from './lib/orders/morningDispatch.js';

async function main() {
  const result = await runMorningDispatch({ force: false, trigger: 'cron' });
  console.log('[dispatch-cron]', JSON.stringify(result));
}

main()
  .catch((err) => {
    console.error('[dispatch-cron] Failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
