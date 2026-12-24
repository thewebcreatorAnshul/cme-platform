import express from 'express';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = 4199;
const tempDir = mkdtempSync(join(tmpdir(), 'cme-e2e-'));
const dbPath = join(tempDir, 'e2e.sqlite');

process.env.NODE_ENV = 'test';
process.env.SQLITE_PATH = dbPath;
process.env.JWT_SECRET = randomBytes(48).toString('hex');
process.env.WEB_ORIGIN = `http://127.0.0.1:${port}`;
process.env.E2E_PASSWORD = process.env.E2E_PASSWORD || 'CmeAcceptanceTest!2026';

const { app } = await import('../apps/api/src/app.js');
const { connectDatabase, closeDatabase, User } = await import('../apps/api/src/models.js');

connectDatabase(dbPath);
const passwordHash = await argon2.hash(process.env.E2E_PASSWORD, { type: argon2.argon2id });
User.create({
  name: 'E2E Founder',
  username: 'e2efounder',
  email: 'e2efounder@example.test',
  passwordHash,
  role: 'FOUNDER',
  active: true,
});

const here = dirname(fileURLToPath(import.meta.url));
const webDist = resolve(here, '../apps/web/dist');
if (!existsSync(join(webDist, 'index.html'))) {
  throw new Error('Build apps/web first with npm run build -w @cme/web');
}

const hostApp = express();
hostApp.use((req, res, next) => (req.path.startsWith('/api') ? app(req, res, next) : next()));
hostApp.use(express.static(webDist));
hostApp.get('*', (_req, res) => {
  res.sendFile(join(webDist, 'index.html'));
});

const server = hostApp.listen(port, '127.0.0.1', () => {
  console.info(`E2E server listening on http://127.0.0.1:${port}`);
});

const shutdown = () => {
  server.close(() => {
    closeDatabase();
    rmSync(tempDir, { recursive: true, force: true });
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
