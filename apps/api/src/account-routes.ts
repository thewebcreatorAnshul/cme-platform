import { Router } from 'express';
import { z } from 'zod';
import {
  ApiError,
  requirePermission,
  cohortAccess,
  assignableRole,
  cookieOptions,
} from './security.js';
import { wrap, parse, parsePatch, id, send, audit, safeUser, pageQuery } from './http.js';
import argon2 from 'argon2';
import { User, Cohort, Membership, Session, roles, transaction, type Role } from './models.js';

export const router = Router();
router.get(
  '/api/auth/me',
  wrap(async (req, res) => {
    const u = await User.findById(req.auth.id);
    send(res, safeUser(u));
  }),
);
const passwordSchema = z
  .string()
  .min(12)
  .max(256)
  .refine((v) => v.trim().length >= 12, 'Password must contain at least 12 non-space characters');
const userInput = z.object({
  name: z.string().trim().min(1).max(120),
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((s) => s.toLowerCase()),
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_.-]{3,40}$/)
    .transform((s) => s.toLowerCase()),
  password: passwordSchema,
  role: z.enum(roles),
});
router.post(
  '/api/auth/change-password',
  wrap(async (req, res) => {
    const body = parse(
      z.object({
        currentPassword: z.string().min(1).max(256),
        newPassword: passwordSchema,
      }),
      req.body,
    );
    const user = await User.findById(req.auth.id).select('+passwordHash');
    if (!user || !(await argon2.verify(user.passwordHash, body.currentPassword)))
      throw new ApiError(400, 'Current password is incorrect');
    user.passwordHash = await argon2.hash(body.newPassword, { type: argon2.argon2id });
    transaction(() => {
      user.save();
      Session.updateMany({ userId: user._id }, { $set: { revoked: true } });
      audit(req.auth.id, 'PASSWORD_CHANGED', req.auth.id);
    });
    res.clearCookie('cme_access', cookieOptions);
    res.clearCookie('cme_refresh', cookieOptions);
    send(res, { ok: true });
  }),
);
router.post(
  '/api/users/:id/reset-password',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'users');
    const userId = id(req.params.id);
    if (userId === req.auth.id) throw new ApiError(400, 'Use the profile password form');
    const user = await User.findById(userId);
    if (!user) throw new ApiError(404, 'User not found');
    assignableRole(req.auth.role, user.role as Role);
    const { password } = parse(z.object({ password: passwordSchema }), req.body);
    user.passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    transaction(() => {
      user.save();
      Session.updateMany({ userId }, { $set: { revoked: true } });
      audit(req.auth.id, 'PASSWORD_RESET', userId);
    });
    send(res, { ok: true });
  }),
);
router.get(
  '/api/users',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'users');
    const { page, limit } = parse(pageQuery, req.query);
    const q = parse(
      z.object({
        search: z.string().max(80).optional(),
        role: z.enum(roles).optional(),
        active: z.enum(['true', 'false']).optional(),
      }),
      req.query,
    );
    const filter: any = {};
    if (q.active) filter.active = q.active === 'true';
    if (q.search) {
      const s = q.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = ['name', 'username', 'email'].map((k) => ({
        [k]: { $regex: s, $options: 'i' },
      }));
    }
    if (req.auth.role === 'INTERN_HEAD') {
      filter.role = 'INTERN';
    } else if (q.role === 'ADMIN') {
      // Admin accounts are excluded from the regular Users listing.
      return send(res, { items: [], total: 0, page, limit });
    } else if (q.role) {
      filter.role = q.role;
    } else {
      filter.role = { $ne: 'ADMIN' };
    }
    const [items, total] = await Promise.all([
      User.find(filter)
        .sort({ name: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);
    send(res, { items: items.map(safeUser), total, page, limit });
  }),
);
router.post(
  '/api/users',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'users');
    const b = parse(userInput, req.body);
    assignableRole(req.auth.role, b.role);
    const { password, ...fields } = b;
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const u = transaction(() => {
      const created = User.create({ ...fields, passwordHash });
      audit(req.auth.id, 'USER_CREATED', String(created._id), undefined, { role: b.role });
      return created;
    });
    send(res, safeUser(u), 201);
  }),
);
router.get(
  '/api/users/:id',
  wrap(async (req, res) => {
    if (req.params.id !== req.auth.id) requirePermission(req.auth.role, 'users');
    const u = await User.findById(id(req.params.id));
    if (
      !u ||
      (req.auth.role === 'INTERN_HEAD' && req.params.id !== req.auth.id && u.role !== 'INTERN')
    )
      throw new ApiError(404, 'User not found');
    send(res, safeUser(u));
  }),
);
router.patch(
  '/api/users/:id',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'users');
    const b = parse(
      z
        .object({
          name: z.string().trim().min(1).max(120).optional(),
          email: userInput.shape.email.optional(),
          username: userInput.shape.username.optional(),
          role: z.enum(roles).optional(),
          active: z.boolean().optional(),
        })
        .strict(),
      req.body,
    );
    const u = await User.findById(id(req.params.id));
    if (!u) throw new ApiError(404, 'User not found');
    if (req.auth.role === 'INTERN_HEAD') assignableRole(req.auth.role, u.role as Role);
    if (b.role) assignableRole(req.auth.role, b.role);
    if (req.params.id === req.auth.id && (b.active === false || b.role))
      throw new ApiError(400, 'Cannot change your own access');
    const identityChanged =
      (b.email !== undefined && b.email !== u.email) ||
      (b.username !== undefined && b.username !== u.username);
    Object.assign(u, b);
    transaction(() => {
      u.save();
      if (b.active === false || b.role || identityChanged)
        Session.updateMany({ userId: u._id }, { $set: { revoked: true } });
      audit(req.auth.id, 'USER_UPDATED', String(u._id), undefined, { fields: Object.keys(b) });
    });
    send(res, safeUser(u));
  }),
);
const optionalDate = z
  .union([
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
    z.literal(''),
    z.null(),
  ])
  .optional()
  .transform((v) => (v === '' ? null : v));
const cohortShape = {
  name: z.string().trim().min(1).max(120),
  startDate: optionalDate,
  endDate: optionalDate,
  timezone: z.string().trim().min(1).max(80).default('Asia/Kolkata'),
  active: z.boolean().default(true),
};
const cohortInput = z
  .object(cohortShape)
  .refine(
    (c) => !c.startDate || !c.endDate || c.endDate >= c.startDate,
    'End date must be on or after start date',
  );
router.get(
  '/api/cohorts',
  wrap(async (req, res) => {
    const globalAccess = ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'HR'].includes(
      req.auth.role,
    );
    const ms = await Membership.find({ userId: req.auth.id, active: true }).lean();
    const filter: any = globalAccess
      ? {}
      : { _id: { $in: ms.map((m) => m.cohortId) }, active: true };
    const cohorts = await Cohort.find(filter).sort({ createdAt: -1 }).lean();
    const canManageGlobal = ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD'].includes(
      req.auth.role,
    );
    const activeMemberships = cohorts.length
      ? await Membership.find({ cohortId: { $in: cohorts.map((c) => c._id) }, active: true }).lean()
      : [];
    const eligibleUserIds = new Set(
      (
        await User.find({
          _id: { $in: activeMemberships.map((m) => m.userId) },
          active: true,
          role: { $ne: 'ADMIN' },
        }).lean()
      ).map((u) => String(u._id)),
    );
    send(
      res,
      cohorts.map((c) => ({
        ...c,
        memberCount: activeMemberships.filter(
          (m) => String(m.cohortId) === String(c._id) && eligibleUserIds.has(String(m.userId)),
        ).length,
        canManage:
          canManageGlobal ||
          (req.auth.role === 'CORE_TEAM' &&
            !!ms.find((m) => String(m.cohortId) === String(c._id))?.canManage),
      })),
    );
  }),
);
router.post(
  '/api/cohorts',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'cohorts');
    const body = parse(cohortInput, req.body);
    const c = transaction(() => {
      const created = Cohort.create(body);
      audit(req.auth.id, 'COHORT_CREATED', String(created._id));
      return created;
    });
    send(res, c, 201);
  }),
);
router.patch(
  '/api/cohorts/:id',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'cohorts');
    const cohortId = id(req.params.id);
    const patch = parsePatch(z.object(cohortShape).partial(), req.body);
    const existing = await Cohort.findById(cohortId);
    if (!existing) throw new ApiError(404, 'Cohort not found');
    const nextStart = patch.startDate !== undefined ? patch.startDate : existing.startDate;
    const nextEnd = patch.endDate !== undefined ? patch.endDate : existing.endDate;
    if (nextStart && nextEnd && nextEnd < nextStart)
      throw new ApiError(400, 'End date must be on or after start date');
    const c = transaction(() => {
      const updated = Cohort.findByIdAndUpdate(cohortId, patch, {
        new: true,
        runValidators: true,
      });
      if (!updated) throw new ApiError(404, 'Cohort not found');
      audit(req.auth.id, 'COHORT_UPDATED', String(updated._id));
      return updated;
    });
    send(res, c);
  }),
);
router.put(
  '/api/cohorts/:id/members/:userId',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'users');
    const cohortId = id(req.params.id),
      userId = id(req.params.userId);
    const b = parse(
      z.object({ active: z.boolean().default(true), canManage: z.boolean().default(false) }),
      req.body,
    );
    if (req.auth.role === 'INTERN_HEAD') {
      await cohortAccess(req.auth, cohortId, true);
      const u = await User.findById(userId);
      if (!u || u.role !== 'INTERN' || b.canManage)
        throw new ApiError(403, 'Cannot manage this membership');
    }
    const targetUser = await User.findById(userId);
    if (
      !(await Cohort.exists({ _id: cohortId })) ||
      !targetUser ||
      (b.active && !targetUser.active)
    )
      throw new ApiError(
        404,
        b.active ? 'Active user or cohort not found' : 'Cohort or user not found',
      );
    if (b.active && targetUser.role === 'ADMIN')
      throw new ApiError(400, 'Admin accounts cannot be added to cohorts');
    const m = transaction(() => {
      const updated = Membership.findOneAndUpdate(
        { cohortId, userId },
        { $set: b },
        { upsert: true, new: true, runValidators: true },
      );
      audit(req.auth.id, 'MEMBERSHIP_UPDATED', userId, cohortId, {
        active: b.active,
        canManage: b.canManage,
      });
      return updated;
    });
    send(res, m);
  }),
);
router.post(
  '/api/cohorts/:id/members/bulk',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'users');
    const cohortId = id(req.params.id);
    const b = parse(
      z.object({
        userIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).min(1).max(500),
        canManage: z.boolean().default(false),
      }),
      req.body,
    );
    const unique = [...new Set(b.userIds)];
    if (!(await Cohort.exists({ _id: cohortId }))) throw new ApiError(404, 'Cohort not found');
    if (req.auth.role === 'INTERN_HEAD') {
      await cohortAccess(req.auth, cohortId, true);
      if (b.canManage) throw new ApiError(403, 'Cannot grant cohort management');
    }
    const users = await User.find({ _id: { $in: unique }, active: true }).lean();
    if (users.length !== unique.length)
      throw new ApiError(400, 'All selected users must be active');
    if (users.some((u) => u.role === 'ADMIN'))
      throw new ApiError(400, 'Admin accounts cannot be added to cohorts');
    if (req.auth.role === 'INTERN_HEAD' && users.some((u) => u.role !== 'INTERN'))
      throw new ApiError(403, 'Cannot manage this membership');
    const updated = transaction(() => {
      const rows = unique.map((uid) => {
        const target = users.find((u) => String(u._id) === uid)!;
        const allowManage = b.canManage && target.role === 'CORE_TEAM';
        return Membership.findOneAndUpdate(
          { cohortId, userId: uid },
          { $set: { active: true, canManage: allowManage } },
          { upsert: true, new: true, runValidators: true },
        );
      });
      audit(req.auth.id, 'MEMBERSHIP_UPDATED', cohortId, cohortId, {
        active: true,
        count: unique.length,
      });
      return rows;
    });
    send(res, { count: updated.length, userIds: unique }, 201);
  }),
);
router.get(
  '/api/cohorts/:id/members',
  wrap(async (req, res) => {
    const cohortId = id(req.params.id);
    await cohortAccess(req.auth, cohortId, req.auth.role !== 'INTERN');
    if (req.auth.role === 'INTERN') throw new ApiError(403, 'Permission denied');
    const ms = await Membership.find({ cohortId, active: true }).lean();
    const users = await User.find({
      _id: { $in: ms.map((m) => m.userId) },
      active: true,
      role: { $ne: 'ADMIN' },
    }).lean();
    send(
      res,
      users.map((u) => ({
        ...safeUser(u),
        canManage: !!ms.find((m) => String(m.userId) === String(u._id))?.canManage,
      })),
    );
  }),
);
