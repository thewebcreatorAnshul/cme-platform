import { Router } from 'express';
import { z } from 'zod';
import { ApiError, type AuthRequest, requirePermission, cohortAccess } from './security.js';
import { wrap, parse, parsePatch, id, send, audit, pageQuery } from './http.js';
import {
  User,
  Cohort,
  Membership,
  Task,
  Assignment,
  Submission,
  Attendance,
  Announcement,
  AnnouncementRecipient,
  AuditEvent,
  transaction,
} from './models.js';
import { cohortScores, userPoints } from './reports.js';

export const router = Router();
const userIdArray = z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(500);
const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(s + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, 'Invalid date');
const isAttendanceManager = (role: string) => ['ADMIN', 'FOUNDER'].includes(role);
async function validateCohortMembers(cohortId: string, userIds: string[]) {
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
    throw new ApiError(400, 'Select active non-admin members in this cohort');
  return unique;
}
router.get(
  '/api/attendance',
  wrap(async (req, res) => {
    const q = parse(
      z.object({
        cohortId: z.string(),
        date: dateString.optional(),
        fromDate: dateString.optional(),
        toDate: dateString.optional(),
        userId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
      }),
      req.query,
    );
    const cohortId = id(q.cohortId);
    await cohortAccess(req.auth, cohortId);
    const filter: any = { cohortId };
    if (q.date) {
      filter.date = q.date;
    } else if (q.fromDate || q.toDate) {
      filter.date = {
        ...(q.fromDate ? { $gte: q.fromDate } : {}),
        ...(q.toDate ? { $lte: q.toDate } : {}),
      };
    }
    if (isAttendanceManager(req.auth.role)) {
      if (q.userId) filter.userId = q.userId;
    } else {
      // Every role except Founder and Admin may view only their own attendance.
      filter.userId = req.auth.id;
    }
    const items = await Attendance.find(filter).sort({ date: -1 }).limit(1000).lean();
    const userIds = [
      ...new Set(items.flatMap((a) => [String(a.userId), String(a.markedBy)])),
    ];
    const users = userIds.length ? await User.find({ _id: { $in: userIds } }).lean() : [];
    send(
      res,
      items.map((a) => {
        const member = users.find((u) => String(u._id) === String(a.userId));
        const marker = users.find((u) => String(u._id) === String(a.markedBy));
        return {
          ...a,
          user: member?.name,
          userRole: member?.role ?? null,
          markedByName: marker?.name ?? null,
        };
      }),
    );
  }),
);
router.put(
  '/api/attendance/:cohortId/:userId/:date',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'attendance');
    const cohortId = id(req.params.cohortId),
      userId = id(req.params.userId),
      date = parse(dateString, req.params.date);
    await cohortAccess(req.auth, cohortId, true);
    const { status, excuse } = parse(
      z.object({
        status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']),
        excuse: z.string().trim().max(1000).nullable().optional(),
      }),
      req.body,
    );
    const cleanExcuse = status === 'EXCUSED' ? (excuse?.trim() || '') : null;
    if (status === 'EXCUSED' && !cleanExcuse)
      throw new ApiError(400, 'Excuse reason is required when marking Excused');
    if (
      !(await Membership.exists({ cohortId, userId, active: true })) ||
      !(await User.exists({ _id: userId, role: { $ne: 'ADMIN' }, active: true }))
    )
      throw new ApiError(400, 'Active non-admin cohort membership required');
    const a = transaction(() => {
      const updated = Attendance.findOneAndUpdate(
        { cohortId, userId, date },
        { $set: { status, excuse: cleanExcuse, markedBy: req.auth.id } },
        { upsert: true, new: true, runValidators: true },
      );
      if (!updated) throw new ApiError(500, 'Attendance update failed');
      audit(req.auth.id, 'ATTENDANCE_MARKED', String(updated._id), cohortId, {
        date,
        status,
        ...(status === 'EXCUSED' && cleanExcuse ? { excuse: cleanExcuse } : {}),
      });
      return updated;
    });
    send(res, a);
  }),
);
router.get(
  '/api/leaderboard',
  wrap(async (req, res) => {
    const { cohortId } = parse(z.object({ cohortId: z.string() }), req.query);
    await cohortAccess(req.auth, id(cohortId));
    const members = await Membership.find({ cohortId, active: true }).lean();
    const users = await User.find({
      _id: { $in: members.map((m) => m.userId) },
      role: 'INTERN',
      active: true,
    }).lean();
    const scores = cohortScores(cohortId);
    const rows = users
      .map((u) => {
        const s = scores.find((x) => String(x._id) === String(u._id));
        return {
          userId: String(u._id),
          name: u.name,
          points: s?.points ?? 0,
          completed: s?.completed ?? 0,
        };
      })
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    let lastRank = 0;
    send(
      res,
      rows.map((r, i) => {
        const rank = i > 0 && r.points === rows[i - 1].points ? lastRank : i + 1;
        lastRank = rank;
        return { ...r, rank };
      }),
    );
  }),
);
const announcementInput = z.object({
  cohortId: z.string(),
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(20000),
  priority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']).default('NORMAL'),
  cohortWide: z.boolean().default(true),
  published: z.boolean().default(true),
  recipientUserIds: userIdArray.optional(),
});
async function canManageAnnouncements(req: AuthRequest, cohortId: string) {
  try {
    requirePermission(req.auth.role, 'announcements');
    await cohortAccess(req.auth, cohortId, true);
    return true;
  } catch {
    return false;
  }
}
router.get(
  '/api/announcements',
  wrap(async (req, res) => {
    const q = parse(z.object({ cohortId: z.string() }), req.query);
    const cohortId = id(q.cohortId);
    await cohortAccess(req.auth, cohortId);
    const isManager = await canManageAnnouncements(req, cohortId);
    const filter: any = { cohortId };
    if (!isManager) {
      const targeted = await AnnouncementRecipient.find({ userId: req.auth.id }).lean();
      filter.published = true;
      filter.$or = [
        { cohortWide: true },
        { _id: { $in: targeted.map((r) => r.announcementId) } },
      ];
    }
    const items = await Announcement.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    const authorIds = [...new Set(items.map((a) => String(a.authorId)))];
    const [authors, recipients] = await Promise.all([
      authorIds.length ? User.find({ _id: { $in: authorIds } }).lean() : [],
      isManager && items.length
        ? AnnouncementRecipient.find({ announcementId: { $in: items.map((a) => a._id) } }).lean()
        : [],
    ]);
    send(
      res,
      items.map((a) => {
        const author = authors.find((u) => String(u._id) === String(a.authorId));
        const base = { ...a, authorName: author?.name ?? null };
        if (!isManager) return base;
        const recs = recipients
          .filter((r) => String(r.announcementId) === String(a._id))
          .map((r) => String(r.userId));
        return { ...base, recipientUserIds: recs, recipientCount: recs.length };
      }),
    );
  }),
);
router.post(
  '/api/announcements',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'announcements');
    const b = parse(announcementInput, req.body);
    const { recipientUserIds, ...announcementData } = b;
    await cohortAccess(req.auth, id(b.cohortId), true);
    if (!(await Cohort.exists({ _id: b.cohortId }))) throw new ApiError(404, 'Cohort not found');
    const uniqueRecipients =
      recipientUserIds !== undefined
        ? await validateCohortMembers(b.cohortId, recipientUserIds)
        : undefined;
    const a = transaction(() => {
      const created = Announcement.create({ ...announcementData, authorId: req.auth.id });
      if (!announcementData.cohortWide && uniqueRecipients?.length) {
        AnnouncementRecipient.insertMany(
          uniqueRecipients.map((userId) => ({ announcementId: created._id, userId })),
        );
      }
      audit(req.auth.id, 'ANNOUNCEMENT_CREATED', String(created._id), b.cohortId, {
        priority: announcementData.priority,
        cohortWide: announcementData.cohortWide,
      });
      return created;
    });
    const out = a.toObject();
    const author = await User.findById(req.auth.id).lean();
    send(
      res,
      {
        ...out,
        authorName: author?.name ?? null,
        recipientUserIds: announcementData.cohortWide ? [] : (uniqueRecipients ?? []),
        recipientCount: announcementData.cohortWide ? 0 : (uniqueRecipients?.length ?? 0),
      },
      201,
    );
  }),
);
router.patch(
  '/api/announcements/:id',
  wrap(async (req, res) => {
    requirePermission(req.auth.role, 'announcements');
    const a = await Announcement.findById(id(req.params.id));
    if (!a) throw new ApiError(404, 'Announcement not found');
    await cohortAccess(req.auth, String(a.cohortId), true);
    const patch = parsePatch(announcementInput.omit({ cohortId: true }).partial().strict(), req.body);
    const { recipientUserIds, ...fields } = patch;
    const uniqueRecipients =
      recipientUserIds !== undefined
        ? await validateCohortMembers(String(a.cohortId), recipientUserIds)
        : undefined;
    Object.assign(a, fields);
    transaction(() => {
      a.save();
      if (fields.cohortWide === true) {
        AnnouncementRecipient.deleteMany({ announcementId: a._id });
      } else if (uniqueRecipients !== undefined) {
        AnnouncementRecipient.deleteMany({ announcementId: a._id });
        if (uniqueRecipients.length) {
          AnnouncementRecipient.insertMany(
            uniqueRecipients.map((userId) => ({ announcementId: a._id, userId })),
          );
        }
      }
      audit(req.auth.id, 'ANNOUNCEMENT_UPDATED', String(a._id), String(a.cohortId));
    });
    const [author, recs] = await Promise.all([
      User.findById(a.authorId).lean(),
      AnnouncementRecipient.find({ announcementId: a._id }).lean(),
    ]);
    const recIds = recs.map((r) => String(r.userId));
    send(res, {
      ...a.toObject(),
      authorName: author?.name ?? null,
      recipientUserIds: recIds,
      recipientCount: recIds.length,
    });
  }),
);
router.get(
  '/api/dashboard',
  wrap(async (req, res) => {
    const q = parse(z.object({ cohortId: z.string().optional() }), req.query);
    const ms = await Membership.find({ userId: req.auth.id, active: true }).lean();
    const isGlobalCohort = ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'HR'].includes(
      req.auth.role,
    );
    const activeCohortsList = await Cohort.find({ active: true }).lean();
    let cohortIds = ms
      .map((m) => String(m.cohortId))
      .filter((cid) => activeCohortsList.some((c) => String(c._id) === cid));
    if (isGlobalCohort) {
      cohortIds = activeCohortsList.map((c) => String(c._id));
    }
    if (q.cohortId) {
      await cohortAccess(req.auth, id(q.cohortId));
      cohortIds = [q.cohortId];
    }
    const isTaskManager =
      ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD'].includes(req.auth.role) ||
      (req.auth.role === 'CORE_TEAM' &&
        cohortIds.length > 0 &&
        cohortIds.every((cid) => ms.some((m) => String(m.cohortId) === cid && m.canManage)));
    const isNoticeManager = isTaskManager;

    const taskFilter: any = { cohortId: { $in: cohortIds }, status: 'PUBLISHED' };
    if (!isTaskManager) {
      const as = await Assignment.find({ userId: req.auth.id }).lean();
      taskFilter.$or = [{ cohortWide: true }, { _id: { $in: as.map((a) => a.taskId) } }];
    }
    const noticeFilter: any = { cohortId: { $in: cohortIds }, published: true };
    if (!isNoticeManager) {
      const targeted = await AnnouncementRecipient.find({ userId: req.auth.id }).lean();
      noticeFilter.$or = [
        { cohortWide: true },
        { _id: { $in: targeted.map((r) => r.announcementId) } },
      ];
    }
    const [tasks, taskCount, subs, attendance, announcements, points] = await Promise.all([
      Task.find({
        $and: [taskFilter, { $or: [{ dueAt: null }, { dueAt: { $gte: new Date() } }] }],
      })
        .sort({ dueAt: 1, createdAt: -1 })
        .limit(10)
        .lean(),
      Task.countDocuments(taskFilter),
      Submission.find({ userId: req.auth.id, cohortId: { $in: cohortIds } }).lean(),
      Attendance.find({ userId: req.auth.id, cohortId: { $in: cohortIds } }).lean(),
      Announcement.find(noticeFilter).sort({ createdAt: -1 }).limit(5).lean(),
      userPoints(req.auth.id, cohortIds),
    ]);
    const authorIds = [...new Set(announcements.map((a) => String(a.authorId)))];
    const authors = authorIds.length ? await User.find({ _id: { $in: authorIds } }).lean() : [];
    const enrichedAnnouncements = announcements.map((a) => ({
      ...a,
      authorName: authors.find((u) => String(u._id) === String(a.authorId))?.name ?? null,
    }));

    let management: unknown = null;
    let activity: unknown[] = [];
    if (req.auth.role !== 'INTERN') {
      const global = isAttendanceManager(req.auth.role);
      const memberIds = global
        ? []
        : await Membership.distinct('userId', { cohortId: { $in: cohortIds }, active: true });
      const userFilter = global
        ? { active: true, role: { $ne: 'ADMIN' } }
        : { active: true, role: { $ne: 'ADMIN' }, _id: { $in: memberIds } };
      const [users, interns, pending, markedAll, events] = await Promise.all([
        User.countDocuments(userFilter),
        User.countDocuments({ ...userFilter, role: 'INTERN' }),
        Submission.countDocuments({ cohortId: { $in: cohortIds }, status: 'SUBMITTED' }),
        global
          ? Attendance.countDocuments({ cohortId: { $in: cohortIds } })
          : Promise.resolve(attendance.length),
        AuditEvent.find({ cohortId: { $in: cohortIds } })
          .sort({ createdAt: -1 })
          .limit(8)
          .lean(),
      ]);
      const actorIds = [...new Set(events.map((e) => String(e.actorId)))];
      const eventCohortIds = [...new Set(events.map((e) => e.cohortId).filter(Boolean).map(String))];
      const [actors, eventCohorts] = await Promise.all([
        actorIds.length ? User.find({ _id: { $in: actorIds } }).lean() : [],
        eventCohortIds.length ? Cohort.find({ _id: { $in: eventCohortIds } }).lean() : [],
      ]);
      management = {
        users,
        interns,
        pending,
        marked: markedAll,
        activeCohorts: activeCohortsList.length,
        isAttendanceManager: global,
      };
      activity = events.map((e) => {
        const actor = actors.find((u) => String(u._id) === String(e.actorId));
        const cohort = e.cohortId
          ? eventCohorts.find((c) => String(c._id) === String(e.cohortId))
          : null;
        return {
          _id: e._id,
          action: e.action,
          resourceId: e.resourceId,
          actor: actor?.name ?? null,
          actorRole: actor?.role ?? null,
          cohort: cohort?.name ?? null,
          createdAt: e.createdAt,
        };
      });
    }
    send(res, {
      tasks,
      taskCount,
      submissions: subs,
      attendance,
      announcements: enrichedAnnouncements,
      points,
      management,
      activity,
    });
  }),
);
router.get(
  '/api/audit-events',
  wrap(async (req, res) => {
    if (req.auth.role === 'INTERN') throw new ApiError(403, 'Permission denied');
    const { page, limit } = parse(pageQuery, req.query);
    const q = parse(
      z.object({
        cohortId: z.string().optional(),
        action: z.string().trim().min(1).max(80).optional(),
      }),
      req.query,
    );
    const filter: any = {};
    if (q.action) filter.action = q.action;
    if (q.cohortId) {
      await cohortAccess(req.auth, id(q.cohortId), true);
      filter.cohortId = q.cohortId;
    } else if (req.auth.role === 'CORE_TEAM') {
      const ms = await Membership.find({
        userId: req.auth.id,
        active: true,
        canManage: true,
      }).lean();
      const activeCohorts = await Cohort.find({
        _id: { $in: ms.map((m) => m.cohortId) },
        active: true,
      }).lean();
      if (!activeCohorts.length) throw new ApiError(403, 'Permission denied');
      filter.cohortId = { $in: activeCohorts.map((c) => c._id) };
    } else if (!['ADMIN', 'FOUNDER'].includes(req.auth.role)) {
      const allCohorts = await Cohort.find({}).lean();
      filter.cohortId = { $in: allCohorts.map((c) => c._id) };
    }
    const [items, total] = await Promise.all([
      AuditEvent.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditEvent.countDocuments(filter),
    ]);
    const [actors, cohorts] = await Promise.all([
      User.find({ _id: { $in: items.map((e) => e.actorId) } }).lean(),
      Cohort.find({
        _id: { $in: items.map((e) => e.cohortId).filter(Boolean) },
      }).lean(),
    ]);
    send(res, {
      items: items.map((e) => ({
        ...e,
        actor: actors.find((u) => String(u._id) === String(e.actorId))?.name ?? 'Unknown',
        actorRole: actors.find((u) => String(u._id) === String(e.actorId))?.role ?? null,
        cohort: e.cohortId
          ? (cohorts.find((c) => String(c._id) === String(e.cohortId))?.name ?? null)
          : null,
      })),
      total,
      page,
      limit,
    });
  }),
);
