import { Router } from 'express';
import { z } from 'zod';
import { ApiError, type AuthRequest, requirePermission, cohortAccess } from './security.js';
import { wrap, parse, parsePatch, id, send, audit, safeUser, pageQuery } from './http.js';
import {
  User,
  Cohort,
  Membership,
  Task,
  Assignment,
  Submission,
  SubmissionVersion,
  Review,
  Asset,
  transaction,
} from './models.js';

export const router = Router();
const userIdArray = z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(500);
const taskInput = z.object({
  cohortId: z.string(),
  title: z.string().trim().min(1).max(160),
  description: z.string().max(20000).default(''),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
  maxPoints: z.number().int().min(0).max(10000),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
  cohortWide: z.boolean().default(false),
  assignedUserIds: userIdArray.optional(),
});
async function canManageTaskInCohort(auth: AuthRequest['auth'], cohortId: string) {
  try {
    requirePermission(auth.role, 'tasks');
    await cohortAccess(auth, cohortId, true);
    return true;
  } catch {
    return false;
  }
}
async function validateTaskAssignees(cohortId: string, userIds: string[]) {
  const unique = [...new Set(userIds)];
  if (!unique.length) return unique;
  const count = await Membership.countDocuments({
    cohortId,
    userId: { $in: unique },
    active: true,
  });
  const eligible = await User.countDocuments({
    _id: { $in: unique },
    role: { $ne: 'ADMIN' },
    active: true,
  });
  if (count !== unique.length || eligible !== unique.length)
    throw new ApiError(400, 'Assign active non-admin members in this cohort');
  return unique;
}
async function taskVisible(req: AuthRequest, taskId: string) {
  const t = await Task.findById(id(taskId));
  if (!t) throw new ApiError(404, 'Task not found');
  await cohortAccess(req.auth, String(t.cohortId));
  const canManage = await canManageTaskInCohort(req.auth, String(t.cohortId));
  if (!canManage) {
    if (
      t.status !== 'PUBLISHED' ||
      (!t.cohortWide && !(await Assignment.exists({ taskId: t._id, userId: req.auth.id })))
    ) {
      throw new ApiError(404, 'Task not found');
    }
  }
  return t;
}
router.get(
  '/api/tasks',
  wrap(async (req, res) => {
    const { page, limit } = parse(pageQuery, req.query);
    const q = parse(
      z.object({
        cohortId: z.string().optional(),
        status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
      }),
      req.query,
    );
    const filter: any = {};
    const assigned = await Assignment.find({ userId: req.auth.id }).lean();
    const assignedIds = assigned.map((a) => a.taskId);
    const visibilityClause = { $or: [{ cohortWide: true }, { _id: { $in: assignedIds } }] };

    let managedCohortIds = new Set<string>();
    const isGlobalTaskManager = ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD'].includes(
      req.auth.role,
    );
    if (q.cohortId) {
      const cid = id(q.cohortId);
      await cohortAccess(req.auth, cid);
      filter.cohortId = cid;
      const canManage = await canManageTaskInCohort(req.auth, cid);
      if (canManage) {
        managedCohortIds.add(cid);
        if (q.status) filter.status = q.status;
      } else {
        filter.status = 'PUBLISHED';
        filter.$or = visibilityClause.$or;
      }
    } else if (isGlobalTaskManager) {
      if (q.status) filter.status = q.status;
      const allCohorts = await Cohort.find({}).lean();
      managedCohortIds = new Set(allCohorts.map((c) => String(c._id)));
    } else {
      const ms = await Membership.find({ userId: req.auth.id, active: true }).lean();
      const memberCohortIds = ms.map((m) => String(m.cohortId));
      const activeCohorts = await Cohort.find({
        _id: { $in: memberCohortIds },
        active: true,
      }).lean();
      const activeIds = activeCohorts.map((c) => String(c._id));
      if (req.auth.role === 'CORE_TEAM') {
        const managedIds = ms
          .filter((m) => m.canManage && activeIds.includes(String(m.cohortId)))
          .map((m) => String(m.cohortId));
        managedCohortIds = new Set(managedIds);
        const unmanagedIds = activeIds.filter((cid) => !managedCohortIds.has(cid));
        const branches: any[] = [];
        if (managedIds.length) {
          branches.push({
            cohortId: { $in: managedIds },
            ...(q.status ? { status: q.status } : {}),
          });
        }
        if (unmanagedIds.length) {
          branches.push({
            cohortId: { $in: unmanagedIds },
            status: 'PUBLISHED',
            ...visibilityClause,
          });
        }
        filter.$or = branches.length ? branches : [{ _id: '' }];
      } else {
        filter.cohortId = { $in: req.auth.role === 'HR' ? (await Cohort.find({ active: true }).lean()).map((c) => c._id) : activeIds };
        filter.status = 'PUBLISHED';
        filter.$or = visibilityClause.$or;
      }
    }
    const [items, total] = await Promise.all([
      Task.find(filter)
        .sort({ dueAt: 1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Task.countDocuments(filter),
    ]);
    const taskIds = items.map((t) => t._id);
    const allAssignments =
      taskIds.length && managedCohortIds.size
        ? await Assignment.find({ taskId: { $in: taskIds } }).lean()
        : [];
    send(res, {
      items: items.map((t) => {
        if (!managedCohortIds.has(String(t.cohortId))) return t;
        const rows = allAssignments.filter((a) => String(a.taskId) === String(t._id));
        return { ...t, assignedCount: rows.length };
      }),
      total,
      page,
      limit,
    });
  }),
);
router.post(
  '/api/tasks',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'tasks');
    const b = parse(taskInput, req.body);
    const { assignedUserIds, ...taskData } = b;
    await cohortAccess(req.auth, id(b.cohortId), true);
    if (!(await Cohort.exists({ _id: b.cohortId, active: true })))
      throw new ApiError(404, 'Active cohort not found');
    const uniqueAssignees =
      assignedUserIds !== undefined
        ? await validateTaskAssignees(b.cohortId, assignedUserIds)
        : undefined;
    const t = transaction(() => {
      const created = Task.create({ ...taskData, createdBy: req.auth.id });
      if (uniqueAssignees?.length) {
        Assignment.insertMany(uniqueAssignees.map((userId) => ({ taskId: created._id, userId })));
      }
      audit(req.auth.id, 'TASK_CREATED', String(created._id), b.cohortId);
      return created;
    });
    send(
      res,
      {
        ...t.toObject(),
        ...(uniqueAssignees !== undefined ? { assignedUserIds: uniqueAssignees } : {}),
      },
      201,
    );
  }),
);
router.get(
  '/api/tasks/:id',
  wrap(async (req, res) => {
    const t = await taskVisible(req, req.params.id);
    const data = t.toObject();
    if (req.auth.role === 'INTERN') {
      data.mySubmission = await Submission.findOne({ taskId: t._id, userId: req.auth.id }).lean();
    } else {
      const canManageTask = await canManageTaskInCohort(req.auth, String(t.cohortId));
      if (canManageTask) {
        const a = await Assignment.find({ taskId: t._id }).lean();
        data.assignedUserIds = a.map((x) => String(x.userId));
      }
    }
    send(res, data);
  }),
);
router.patch(
  '/api/tasks/:id',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'tasks');
    const t = await taskVisible(req, req.params.id);
    await cohortAccess(req.auth, String(t.cohortId), true);
    const b = parsePatch(taskInput.omit({ cohortId: true }).partial().strict(), req.body);
    const { assignedUserIds, ...taskPatch } = b;
    if (
      taskPatch.maxPoints !== undefined &&
      taskPatch.maxPoints !== t.maxPoints &&
      (await Submission.exists({ taskId: t._id }))
    )
      throw new ApiError(409, 'Point limit cannot change after submissions');
    const uniqueAssignees =
      assignedUserIds !== undefined
        ? await validateTaskAssignees(String(t.cohortId), assignedUserIds)
        : undefined;
    Object.assign(t, taskPatch);
    transaction(() => {
      t.save();
      if (uniqueAssignees !== undefined) {
        Assignment.deleteMany({ taskId: t._id });
        if (uniqueAssignees.length) {
          Assignment.insertMany(uniqueAssignees.map((userId) => ({ taskId: t._id, userId })));
        }
        audit(req.auth.id, 'ASSIGNMENTS_UPDATED', String(t._id), String(t.cohortId), {
          count: uniqueAssignees.length,
        });
      }
      audit(req.auth.id, 'TASK_UPDATED', String(t._id), String(t.cohortId));
    });
    const out = t.toObject();
    if (uniqueAssignees !== undefined) out.assignedUserIds = uniqueAssignees;
    send(res, out);
  }),
);
router.delete(
  '/api/tasks/:id',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'tasks');
    const t = await taskVisible(req, req.params.id);
    await cohortAccess(req.auth, String(t.cohortId), true);
    t.status = 'ARCHIVED';
    transaction(() => {
      t.save();
      audit(req.auth.id, 'TASK_ARCHIVED', String(t._id), String(t.cohortId));
    });
    send(res, t);
  }),
);
router.put(
  '/api/tasks/:id/assignments',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'tasks');
    const t = await taskVisible(req, req.params.id);
    await cohortAccess(req.auth, String(t.cohortId), true);
    const { userIds } = parse(z.object({ userIds: userIdArray }), req.body);
    const unique = await validateTaskAssignees(String(t.cohortId), userIds);
    transaction(() => {
      Assignment.deleteMany({ taskId: t._id });
      if (unique.length) Assignment.insertMany(unique.map((userId) => ({ taskId: t._id, userId })));
      audit(req.auth.id, 'ASSIGNMENTS_UPDATED', String(t._id), String(t.cohortId), {
        count: unique.length,
      });
    });
    send(res, { userIds: unique });
  }),
);
const workInput = z
  .object({
    text: z.string().trim().max(30000).default(''),
    urls: z
      .array(
        z
          .string()
          .url()
          .refine((s) => /^https?:\/\//i.test(s), 'Use HTTP or HTTPS'),
      )
      .max(10)
      .default([]),
    assets: z
      .array(z.string().regex(/^[a-f\d]{24}$/i))
      .max(5)
      .default([]),
  })
  .refine(
    (b) => !!(b.text || b.urls.length || b.assets.length),
    'Provide text, a link or an attachment',
  );
async function validateAssets(userId: string, assets: string[]) {
  if (
    new Set(assets).size !== assets.length ||
    (await Asset.countDocuments({ _id: { $in: assets }, ownerId: userId, state: 'READY' })) !==
      assets.length
  )
    throw new ApiError(400, 'Invalid or unready attachment');
}
router.post(
  '/api/tasks/:id/submission',
  wrap(async (req, res) => {
    if (req.auth.role !== 'INTERN') throw new ApiError(403, 'Only interns may submit');
    const t = await taskVisible(req, req.params.id);
    if (t.status !== 'PUBLISHED') throw new ApiError(409, 'Task is not published');
    const b = parse(workInput, req.body);
    await validateAssets(req.auth.id, b.assets);
    const result = transaction(() => {
      const [s] = Submission.create([
        {
          taskId: t._id,
          userId: req.auth.id,
          cohortId: t.cohortId,
          status: 'SUBMITTED',
          currentVersion: 1,
        },
      ]);
      SubmissionVersion.create([{ submissionId: s._id, version: 1, ...b }]);
      audit(req.auth.id, 'SUBMISSION_CREATED', String(s._id), String(t.cohortId));
      return s;
    });
    send(res, result, 201);
  }),
);
router.get(
  '/api/me/submissions',
  wrap(async (req, res) => {
    const items = await Submission.find({ userId: req.auth.id })
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean();
    const ids = items.map((s) => s._id);
    const [tasks, reviews] = await Promise.all([
      Task.find({ _id: { $in: items.map((s) => s.taskId) } }).lean(),
      Review.find({ submissionId: { $in: ids } })
        .sort({ createdAt: -1 })
        .lean(),
    ]);
    const reviewerIds = [...new Set(reviews.map((r) => String(r.reviewerId)))];
    const reviewers = reviewerIds.length
      ? await User.find({ _id: { $in: reviewerIds } }).lean()
      : [];
    send(
      res,
      items.map((s) => ({
        ...s,
        task: tasks.find((t) => String(t._id) === String(s.taskId)),
        reviews: reviews
          .filter((r) => String(r.submissionId) === String(s._id))
          .map((r) => ({
            ...r,
            reviewerName:
              reviewers.find((u) => String(u._id) === String(r.reviewerId))?.name ?? null,
          })),
      })),
    );
  }),
);
async function submissionAccess(req: AuthRequest, sid: string) {
  const s = await Submission.findById(id(sid));
  if (!s) throw new ApiError(404, 'Submission not found');
  if (String(s.userId) !== req.auth.id) {
    requirePermission(req.auth.role, 'review');
    await cohortAccess(req.auth, String(s.cohortId), true);
  }
  return s;
}
router.get(
  '/api/submissions/:id',
  wrap(async (req, res) => {
    const s = await submissionAccess(req, req.params.id);
    const [versions, reviews, task, user] = await Promise.all([
      SubmissionVersion.find({ submissionId: s._id }).sort({ version: 1 }).lean(),
      Review.find({ submissionId: s._id }).sort({ createdAt: 1 }).lean(),
      Task.findById(s.taskId).lean(),
      User.findById(s.userId).lean(),
    ]);
    const reviewerIds = [...new Set(reviews.map((r) => String(r.reviewerId)))];
    const reviewers = reviewerIds.length
      ? await User.find({ _id: { $in: reviewerIds } }).lean()
      : [];
    send(res, {
      ...s.toObject(),
      versions,
      reviews: reviews.map((r) => {
        const rev = reviewers.find((u) => String(u._id) === String(r.reviewerId));
        return {
          ...r,
          reviewerName: rev?.name ?? null,
          reviewerRole: rev?.role ?? null,
        };
      }),
      task,
      user: user ? safeUser(user) : null,
    });
  }),
);
router.post(
  '/api/submissions/:id/revisions',
  wrap(async (req, res) => {
    const s = await submissionAccess(req, req.params.id);
    if (String(s.userId) !== req.auth.id || req.auth.role !== 'INTERN')
      throw new ApiError(403, 'Permission denied');
    if (s.status !== 'REVISION') throw new ApiError(409, 'Revision not requested');
    await taskVisible(req, String(s.taskId));
    const b = parse(workInput, req.body);
    await validateAssets(req.auth.id, b.assets);
    transaction(() => {
      const updated = Submission.findOneAndUpdate(
        { _id: s._id, status: 'REVISION', currentVersion: s.currentVersion },
        { $set: { status: 'SUBMITTED' }, $inc: { currentVersion: 1 } },
        { new: true },
      );
      if (!updated) throw new ApiError(409, 'Submission changed');
      SubmissionVersion.create([{ submissionId: s._id, version: updated.currentVersion, ...b }]);
      audit(req.auth.id, 'SUBMISSION_REVISED', String(s._id), String(s.cohortId));
    });
    send(res, { ok: true }, 201);
  }),
);
router.get(
  '/api/submissions',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'review');
    const { page, limit } = parse(pageQuery, req.query);
    const q = parse(
      z.object({
        cohortId: z.string().optional(),
        status: z.enum(['SUBMITTED', 'REVISION', 'REJECTED', 'APPROVED']).optional(),
      }),
      req.query,
    );
    const filter: any = {};
    if (q.status) filter.status = q.status;
    if (q.cohortId) {
      await cohortAccess(req.auth, id(q.cohortId), true);
      filter.cohortId = q.cohortId;
    } else if (!['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'HR'].includes(req.auth.role)) {
      const ms = await Membership.find({
        userId: req.auth.id,
        active: true,
        canManage: true,
      }).lean();
      const activeCohorts = await Cohort.find({
        _id: { $in: ms.map((m) => m.cohortId) },
        active: true,
      }).lean();
      filter.cohortId = { $in: activeCohorts.map((c) => c._id) };
    }
    const [items, total] = await Promise.all([
      Submission.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Submission.countDocuments(filter),
    ]);
    const [tasks, users, reviews] = await Promise.all([
      Task.find({ _id: { $in: items.map((s) => s.taskId) } }).lean(),
      User.find({ _id: { $in: items.map((s) => s.userId) } }).lean(),
      Review.find({ submissionId: { $in: items.map((s) => s._id) } })
        .sort({ createdAt: -1 })
        .lean(),
    ]);
    const reviewerIds = [...new Set(reviews.map((r) => String(r.reviewerId)))];
    const reviewers = reviewerIds.length
      ? await User.find({ _id: { $in: reviewerIds } }).lean()
      : [];
    send(res, {
      items: items.map((s) => {
        const latest = reviews.find((r) => String(r.submissionId) === String(s._id));
        const reviewCount = reviews.filter((r) => String(r.submissionId) === String(s._id)).length;
        return {
          ...s,
          task: tasks.find((t) => String(t._id) === String(s.taskId)),
          user: users.find((u) => String(u._id) === String(s.userId))?.name,
          reviewCount,
          latestReview: latest
            ? {
                ...latest,
                reviewerName:
                  reviewers.find((u) => String(u._id) === String(latest.reviewerId))?.name ?? null,
              }
            : null,
        };
      }),
      total,
      page,
      limit,
    });
  }),
);
router.get(
  '/api/reviews/queue',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'review');
    const { page, limit } = parse(pageQuery, req.query);
    const q = parse(z.object({ cohortId: z.string().optional() }), req.query);
    const filter: any = { status: 'SUBMITTED' };
    if (q.cohortId) {
      await cohortAccess(req.auth, id(q.cohortId), true);
      filter.cohortId = q.cohortId;
    } else if (!['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'HR'].includes(req.auth.role)) {
      const ms = await Membership.find({
        userId: req.auth.id,
        active: true,
        canManage: true,
      }).lean();
      const activeCohorts = await Cohort.find({
        _id: { $in: ms.map((m) => m.cohortId) },
        active: true,
      }).lean();
      filter.cohortId = { $in: activeCohorts.map((c) => c._id) };
    }
    const [items, total] = await Promise.all([
      Submission.find(filter)
        .sort({ createdAt: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Submission.countDocuments(filter),
    ]);
    const [tasks, users] = await Promise.all([
      Task.find({ _id: { $in: items.map((s) => s.taskId) } }).lean(),
      User.find({ _id: { $in: items.map((s) => s.userId) } }).lean(),
    ]);
    send(res, {
      items: items.map((s) => ({
        ...s,
        task: tasks.find((t) => String(t._id) === String(s.taskId)),
        user: users.find((u) => String(u._id) === String(s.userId))?.name,
      })),
      total,
      page,
      limit,
    });
  }),
);
router.post(
  '/api/submissions/:id/reviews',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'review');
    const s = await submissionAccess(req, req.params.id);
    if (String(s.userId) === req.auth.id) throw new ApiError(403, 'Cannot review your own work');
    const b = parse(
      z.object({
        decision: z.enum(['APPROVED', 'REJECTED', 'REVISION']),
        feedback: z.string().trim().min(1).max(10000),
        points: z.number().int().min(0).default(0),
      }),
      req.body,
    );
    if (b.decision === 'APPROVED') requirePermission(req.auth.role, 'points');
    else if (b.points !== 0) throw new ApiError(400, 'Points require approval');
    const t = await Task.findById(s.taskId);
    if (!t) throw new ApiError(404, 'Task not found');
    if (b.points > t.maxPoints) throw new ApiError(400, 'Points exceed task maximum');
    const review = transaction(() => {
      const updated = Submission.findOneAndUpdate(
        { _id: s._id, status: 'SUBMITTED', currentVersion: s.currentVersion },
        { $set: { status: b.decision } },
        { new: true },
      );
      if (!updated) throw new ApiError(409, 'Submission already reviewed');
      const [created] = Review.create([
        {
          submissionId: s._id,
          version: s.currentVersion,
          taskId: s.taskId,
          userId: s.userId,
          cohortId: s.cohortId,
          reviewerId: req.auth.id,
          ...b,
        },
      ]);
      audit(req.auth.id, 'SUBMISSION_REVIEWED', String(s._id), String(s.cohortId), {
        decision: b.decision,
        points: b.points,
        version: s.currentVersion,
      });
      return created;
    });
    send(res, review, 201);
  }),
);
