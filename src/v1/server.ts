import 'dotenv/config';
import { buildApp } from './app.js';
import { createDatabase } from './database.js';

async function start() {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters for the v1 API.');
  }

  const app = buildApp({
    database: createDatabase(),
    jwtSecret,
    startPushWorker: true
  });
  const port = Number(process.env.PORT_V1 || 3001);
  await app.listen({ port, host: process.env.HOST_V1 || '127.0.0.1' });
}

start().catch((error: unknown) => {
  console.error('Could not start the v1 API.', error);
  process.exitCode = 1;
});
