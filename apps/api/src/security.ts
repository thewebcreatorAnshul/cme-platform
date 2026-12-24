import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { config, production } from './config.js';
import { User, Session, Membership, Cohort, type Role } from './models.js';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const hashToken = (s: string) => createHash('sha256').update(s).digest('hex');
export const randomToken = () => randomBytes(48).toString('base64url');
export const cookieOptions = {
  httpOnly: true,
  secure: production,
  sameSite: 'lax' as const,
  path: '/',
};
export const accessToken = (userId: string, sessionId: string) =>
  jwt.sign({ sid: sessionId }, config.JWT_SECRET, {
    subject: userId,
    expiresIn: '15m',
    issuer: 'cme-api',
    audience: 'cme-web',
    algorithm: 'HS256',
  });
export function verifiedAccessSession(
  token: unknown,
): { userId: string; sessionId: string } | null {
  if (typeof token !== 'string') return null;
  try {
    const payload = jwt.verify(token, config.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: 'cme-api',
      audience: 'cme-web',
    }) as jwt.JwtPayload;
    return typeof payload.sub === 'string' && typeof payload.sid === 'string'
      ? { userId: payload.sub, sessionId: payload.sid }
      : null;
  } catch {
    return null;
  }
}
export function setCookies(res: Response, userId: string, sessionId: string, refresh: string) {
  res.cookie('cme_access', accessToken(userId, sessionId), {
    ...cookieOptions,
    maxAge: 15 * 60 * 1000,
  });
  res.cookie('cme_refresh', refresh, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
}
export type AuthRequest = Request & { auth: { id: string; role: Role; sid: string } };
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.cme_access;
    if (!token) throw new ApiError(401, 'Authentication required');
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(token, config.JWT_SECRET, {
        algorithms: ['HS256'],
        issuer: 'cme-api',
        audience: 'cme-web',
      }) as jwt.JwtPayload;
    } catch {
      throw new ApiError(401, 'Session expired');
    }
    if (!payload.sub || typeof payload.sid !== 'string') throw new ApiError(401, 'Invalid session');
    const [user, session] = await Promise.all([
      User.findOne({ _id: payload.sub, active: true }).lean<any>(),
      Session.findOne({
        _id: payload.sid,
        userId: payload.sub,
        revoked: false,
        expiresAt: { $gt: new Date() },
      }).lean<any>(),
    ]);
    if (!user || !session) throw new ApiError(401, 'Session revoked');
    (req as AuthRequest).auth = { id: String(user._id), role: user.role as Role, sid: payload.sid };
    next();
  } catch (e) {
    next(e);
  }
}
export const permission = {
  users: ['ADMIN', 'FOUNDER', 'INTERN_HEAD'],
  cohorts: ['ADMIN', 'FOUNDER'],
  tasks: ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'CORE_TEAM'],
  review: ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'HR', 'CORE_TEAM'],
  points: ['ADMIN', 'FOUNDER', 'INTERN_HEAD'],
  attendance: ['ADMIN', 'FOUNDER'],
  announcements: ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'CORE_TEAM'],
} satisfies Record<string, Role[]>;
export function requirePermission(role: Role, key: keyof typeof permission) {
  if (!(permission[key] as Role[]).includes(role)) throw new ApiError(403, 'Permission denied');
}
export async function cohortAccess(auth: AuthRequest['auth'], cohortId: string, manage = false) {
  if (
    ['INTERN', 'CORE_TEAM'].includes(auth.role) &&
    !(await Cohort.exists({ _id: cohortId, active: true }))
  )
    throw new ApiError(403, 'Cohort is inactive or unavailable');
  if (['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'HR'].includes(auth.role)) return;
  const membership = await Membership.findOne({
    userId: auth.id,
    cohortId,
    active: true,
  }).lean<any>();
  if (!membership || (manage && !membership.canManage))
    throw new ApiError(403, 'Cohort access denied');
}
export function assignableRole(actor: Role, target: Role) {
  if (actor === 'ADMIN' || actor === 'FOUNDER') return;
  if (actor === 'INTERN_HEAD' && target === 'INTERN') return;
  throw new ApiError(403, 'Cannot assign this role');
}
