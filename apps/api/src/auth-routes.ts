import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from './security.js';
import { wrap, parse, send, safeUser, audit } from './http.js';
import argon2 from 'argon2';
import rateLimit from 'express-rate-limit';
import { User, Session, databaseHealthy } from './models.js';
import {
  setCookies,
  cookieOptions,
  hashToken,
  randomToken,
  verifiedAccessSession,
} from './security.js';

export const router = Router();
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
const refreshLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
const dummyPasswordHash = argon2.hash(randomToken(), { type: argon2.argon2id });
router.get('/api/health', (_req, res) =>
  res.json({
    status: databaseHealthy() ? 'ok' : 'degraded',
    database: databaseHealthy(),
  }),
);
router.post(
  '/api/auth/login',
  loginLimit,
  wrap(async (req, res) => {
    const body = parse(
      z.object({
        identity: z.string().trim().min(1).max(254),
        password: z.string().min(1).max(256),
      }),
      req.body,
    );
    const identity = body.identity.toLowerCase();
    const user = await User.findOne({
      $or: [{ email: identity }, { username: identity }],
      active: true,
    }).select('+passwordHash');
    const verified = await argon2.verify(
      user?.passwordHash ?? (await dummyPasswordHash),
      body.password,
    );
    if (!user || !verified) {
      if (user) audit(String(user._id), 'AUTH_LOGIN_FAILED', String(user._id));
      throw new ApiError(401, 'Invalid login details');
    }
    const refresh = randomToken();
    const s = await Session.create({
      userId: user._id,
      refreshHash: hashToken(refresh),
      expiresAt: new Date(Date.now() + 7 * 86400000),
    });
    audit(String(user._id), 'AUTH_LOGIN', String(s._id));
    setCookies(res, String(user._id), String(s._id), refresh);
    send(res, safeUser(user));
  }),
);
router.post(
  '/api/auth/refresh',
  refreshLimit,
  wrap(async (req, res) => {
    const raw = req.cookies?.cme_refresh;
    if (typeof raw !== 'string') throw new ApiError(401, 'Refresh session missing');
    const oldHash = hashToken(raw),
      token = randomToken();
    const s = await Session.findOneAndUpdate(
      { refreshHash: oldHash, revoked: false, expiresAt: { $gt: new Date() } },
      { $set: { refreshHash: hashToken(token) }, $push: { usedHashes: oldHash } },
      { new: true },
    );
    if (!s) {
      const replayed = await Session.updateOne(
        { usedHashes: oldHash },
        { $set: { revoked: true } },
      );
      if (replayed) audit(String(replayed.userId), 'AUTH_REFRESH_REPLAY', String(replayed._id));
      throw new ApiError(401, 'Refresh session invalid');
    }
    const u = await User.findOne({ _id: s.userId, active: true });
    if (!u) {
      await Session.updateOne({ _id: s._id }, { $set: { revoked: true } });
      throw new ApiError(401, 'Account inactive');
    }
    setCookies(res, String(u._id), String(s._id), token);
    send(res, safeUser(u));
  }),
);
router.post(
  '/api/auth/logout',
  wrap(async (req, res) => {
    const token = req.cookies?.cme_refresh;
    const access = verifiedAccessSession(req.cookies?.cme_access);
    const matches: Record<string, unknown>[] = [];
    if (typeof token === 'string') {
      const hash = hashToken(token);
      matches.push({ refreshHash: hash }, { usedHashes: hash });
    }
    if (access) matches.push({ _id: access.sessionId, userId: access.userId });
    if (matches.length) {
      const existing = access
        ? { userId: access.userId, _id: access.sessionId }
        : await Session.findOne({ $or: matches }).lean<any>();
      Session.updateMany({ $or: matches }, { $set: { revoked: true } });
      if (existing) audit(String(existing.userId), 'AUTH_LOGOUT', String(existing._id));
    }
    res.clearCookie('cme_access', cookieOptions);
    res.clearCookie('cme_refresh', cookieOptions);
    send(res, { ok: true });
  }),
);
