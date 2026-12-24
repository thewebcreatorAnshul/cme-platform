import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { ApiError, type AuthRequest } from './security.js';
import { AuditEvent } from './models.js';
export const wrap =
  (fn: (req: AuthRequest, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AuthRequest, res)).catch(next);
  };
export const parse = <S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> => {
  const p = schema.safeParse(value);
  if (!p.success)
    throw new ApiError(
      400,
      p.error.issues.map((i) => `${i.path.join('.') || 'request'}: ${i.message}`).join(', '),
    );
  return p.data;
};
// Zod 4 can apply defaults inside optional fields. PATCH must only change supplied keys.
export const parsePatch = <S extends z.ZodObject>(schema: S, value: unknown): z.output<S> => {
  const parsed = parse(schema, value);
  return Object.fromEntries(
    Object.entries(parsed as Record<string, unknown>).filter(([key]) =>
      Object.hasOwn(value as object, key),
    ),
  ) as z.output<S>;
};
export const id = (value: string) => {
  if (!/^[a-f\d]{24}$/i.test(value)) throw new ApiError(400, 'Invalid resource ID');
  return value;
};
export const send = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ data });
export const audit = (
  actorId: string,
  action: string,
  resourceId: string,
  cohortId?: string,
  metadata?: Record<string, unknown>,
) => {
  AuditEvent.create({ actorId, action, resourceId, cohortId, metadata });
};
export const safeUser = (u: any) => ({
  id: String(u._id),
  name: u.name,
  username: u.username,
  email: u.email,
  role: u.role,
  active: u.active,
});
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
