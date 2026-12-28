import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';

export const envPath = fileURLToPath(new URL('../../../.env', import.meta.url));
if (process.env.NODE_ENV !== 'test') {
  // Process environment values take precedence over the root file.
  loadEnv({ path: envPath, override: false });
}
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  SQLITE_PATH: z.preprocess(
    (value) => (value === undefined || value === '' ? process.env.DATABASE_PATH : value),
    z.string().trim().min(1).default('data/cme.sqlite'),
  ),
  JWT_SECRET: z
    .string()
    .min(32, 'Set a random secret of at least 32 characters')
    .refine(
      (value) => value.trim().length >= 32,
      'Secret must contain at least 32 non-padding characters',
    ),
  WEB_ORIGIN: z
    .string()
    .trim()
    .url()
    .default('http://127.0.0.1:5173')
    .transform((value) => value.replace(/\/+$/, '')),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
});
const parsed = schema.safeParse(process.env);
if (!parsed.success)
  throw new Error(
    `Invalid environment configuration. Check ${envPath} or the process environment: ` +
      parsed.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join('; '),
  );
export const config = parsed.data;
export const production = config.NODE_ENV === 'production';
if (production && !config.WEB_ORIGIN.startsWith('https://'))
  throw new Error('WEB_ORIGIN must use HTTPS in production');
