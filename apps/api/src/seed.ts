import argon2 from 'argon2';
import { config } from './config.js';
import { User, connectDatabase, closeDatabase, transaction } from './models.js';
const email = process.env.SEED_EMAIL?.trim().toLowerCase(),
  username = process.env.SEED_USERNAME?.trim().toLowerCase(),
  password = process.env.SEED_PASSWORD;
if (
  !email ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
  !username ||
  !/^[a-z0-9_.-]{3,40}$/.test(username) ||
  !password ||
  password.length < 12
) {
  console.error('Set SEED_EMAIL, SEED_USERNAME and SEED_PASSWORD (12+ characters).');
  process.exit(1);
}
try {
  connectDatabase(config.SQLITE_PATH);
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  transaction(() => {
    if (User.exists({ role: { $in: ['ADMIN', 'FOUNDER'] } }))
      throw new Error('An administrator or founder already exists.');
    User.create({
      name: process.env.SEED_NAME || 'CME Founder',
      email,
      username,
      passwordHash,
      role: 'FOUNDER',
      active: true,
    });
  });
  console.info('Initial founder created. Remove seed credentials from your environment.');
} catch (e) {
  console.error(
    e instanceof Error && e.message === 'An administrator or founder already exists.'
      ? e.message
      : 'Seed failed. Check database configuration and uniqueness.',
  );
  process.exitCode = 1;
} finally {
  closeDatabase();
}
