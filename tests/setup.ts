import { randomBytes } from 'node:crypto';
process.env.NODE_ENV = 'test';
process.env.SQLITE_PATH = ':memory:';
process.env.JWT_SECRET = randomBytes(48).toString('hex');
process.env.WEB_ORIGIN = 'http://127.0.0.1:5173';
delete process.env.CLOUDINARY_CLOUD_NAME;
delete process.env.CLOUDINARY_API_KEY;
delete process.env.CLOUDINARY_API_SECRET;
