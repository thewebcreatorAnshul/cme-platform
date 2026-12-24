import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { config, production } from './config.js';
import { ApiError, authenticate } from './security.js';
import { router as auth } from './auth-routes.js';
import { router as accounts } from './account-routes.js';
import { router as work } from './work-routes.js';
import { router as operations } from './operations-routes.js';
import { router as assets } from './asset-routes.js';
export const app = express();
app.disable('x-powered-by');
if (production) app.set('trust proxy', 1);
app.use(helmet());
app.use((req, res, next) => {
  res.locals.requestId = randomUUID();
  res.setHeader('X-Request-Id', res.locals.requestId);
  const start = Date.now();
  res.on('finish', () => {
    if (config.NODE_ENV !== 'test')
      console.info(
        JSON.stringify({
          requestId: res.locals.requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          ms: Date.now() - start,
        }),
      );
  });
  next();
});
app.use(
  cors({
    origin: (origin, cb) => cb(null, !origin || origin === config.WEB_ORIGIN),
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-CME-Request'],
  }),
);
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());
// A non-simple header plus exact Origin verification protects cookie mutations.
app.use((req, res, next) => {
  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    (req.get('X-CME-Request') !== '1' ||
      (req.get('Origin') && req.get('Origin') !== config.WEB_ORIGIN))
  )
    return next(new ApiError(403, 'Invalid request origin'));
  next();
});
app.use(auth);
app.use('/api', authenticate);
app.use(accounts, work, operations, assets);
app.use((_req, _res, next) => next(new ApiError(404, 'Endpoint not found')));
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const status =
    err instanceof ApiError
      ? err.status
      : err?.type === 'entity.too.large'
        ? 413
        : err?.code === 'SQLITE_CONSTRAINT_UNIQUE' || err?.code === 'SQLITE_CONSTRAINT_PRIMARYKEY'
          ? 409
          : typeof err?.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')
            ? 400
            : err?.name === 'ValidationError' ||
                err?.name === 'CastError' ||
                err?.type === 'entity.parse.failed'
              ? 400
              : 500;
  const message =
    err instanceof ApiError
      ? err.message
      : status === 409
        ? 'Record already exists'
        : status === 413
          ? 'Request body too large'
          : status === 400
            ? 'Invalid request'
            : 'Internal server error';
  if (status === 500)
    console.error(JSON.stringify({ requestId: res.locals.requestId, error: err?.name || 'Error' }));
  res.status(status).json({ error: { message, requestId: res.locals.requestId } });
});
