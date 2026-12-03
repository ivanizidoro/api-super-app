import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { hashPassword } from '../src/v1/authService.js';
import '../src/v1/types.js';

function readHidden(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error('Run this command from an interactive terminal so the password can be entered without echo.');
  }

  return new Promise((resolve, reject) => {
    let value = '';
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const onData = (chunk: Buffer) => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          reject(new Error('Bootstrap cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1);
        } else {
          value += character;
        }
      }
    };
    process.stdin.on('data', onData);
  });
}

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL must be configured before bootstrapping.');

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let email = '';
  let name = '';
  try {
    email = (await terminal.question('Super Admin e-mail: ')).trim().toLowerCase();
    name = (await terminal.question('Nome: ')).trim();
  } finally {
    terminal.close();
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid e-mail address.');
  if (name.length < 2 || name.length > 160) throw new Error('Name must contain between 2 and 160 characters.');

  const password = await readHidden('Senha inicial (mínimo 8 caracteres): ');
  const passwordHash = await hashPassword(password);
  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString })
  });

  try {
    const user = await client.$transaction(async (transaction) => {
      await transaction.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_advisory_xact_lock(7152026110101) IS NOT NULL AS locked
      `;
      const existing = await transaction.user.count({ where: { role: 'SUPER_ADMIN' } });
      if (existing > 0) throw new Error('A Super Admin already exists; bootstrap is only allowed once.');
      const created = await transaction.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: 'SUPER_ADMIN',
          tenantId: null
        },
        select: { id: true, email: true, name: true }
      });
      await transaction.auditLog.create({
        data: {
          actorId: created.id,
          action: 'SUPER_ADMIN_BOOTSTRAPPED',
          resource: 'USER',
          resourceId: created.id
        }
      });
      return created;
    });
    console.log(`Super Admin created: ${user.email}`);
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Could not bootstrap Super Admin.', error);
  process.exitCode = 1;
});
