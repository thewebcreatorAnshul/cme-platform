import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { app } from '../apps/api/src/app.js';
import {
  closeDatabase,
  connectDatabase,
  Cohort,
  Membership,
  User,
} from '../apps/api/src/models.js';

const roles = [
  'ADMIN',
  'FOUNDER',
  'CO_FOUNDER',
  'INTERN_HEAD',
  'HR',
  'CORE_TEAM',
  'INTERN',
] as const;
type Role = (typeof roles)[number];
const allowed = {
  users: ['ADMIN', 'FOUNDER', 'INTERN_HEAD'],
  cohorts: ['ADMIN', 'FOUNDER'],
  tasks: ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'CORE_TEAM'],
  attendance: ['ADMIN', 'FOUNDER'],
  announcements: ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'CORE_TEAM'],
};
describe('Server-side role and security matrix', () => {
  const agents = new Map<Role, ReturnType<typeof request.agent>>();
  const password = randomBytes(24).toString('hex');
  let cohortId: string, internId: string;
  const post = (role: Role, path: string, body: unknown) =>
    agents.get(role)!.post(path).set('X-CME-Request', '1').send(body);
  beforeAll(async () => {
    connectDatabase(':memory:');
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const cohort = Cohort.create({ name: 'Security test cohort' });
    cohortId = cohort._id;
    for (const role of roles) {
      const user = User.create({
        name: role,
        username: role.toLowerCase(),
        email: role.toLowerCase() + '@example.test',
        passwordHash,
        role,
      });
      if (role === 'INTERN') internId = user._id;
      Membership.create({ cohortId, userId: user._id, canManage: role === 'CORE_TEAM' });
      const agent = request.agent(app);
      const login = await agent
        .post('/api/auth/login')
        .set('X-CME-Request', '1')
        .send({ identity: role.toLowerCase(), password });
      expect(login.status).toBe(200);
      agents.set(role, agent);
    }
  }, 30000);
  afterAll(() => closeDatabase());

  it.each(roles)('enforces permissions for %s on actual endpoints', async (role) => {
    const checks = [
      {
        key: 'users' as const,
        path: '/api/users',
        status: 201,
        body: {
          name: 'New intern',
          username: 'new_' + role.toLowerCase(),
          email: role.toLowerCase() + '_new@example.test',
          password,
          role: 'INTERN',
        },
      },
      { key: 'cohorts' as const, path: '/api/cohorts', status: 201, body: { name: 'New cohort' } },
      {
        key: 'tasks' as const,
        path: '/api/tasks',
        status: 201,
        body: {
          cohortId,
          title: role + ' task',
          maxPoints: 10,
          status: 'PUBLISHED',
        },
      },
      {
        key: 'announcements' as const,
        path: '/api/announcements',
        status: 201,
        body: {
          cohortId,
          title: role + ' announcement',
          body: 'Test notice',
          published: true,
        },
      },
    ];
    for (const check of checks) {
      const response = await post(role, check.path, check.body);
      expect(response.status, role + ' ' + check.key).toBe(
        allowed[check.key].includes(role) ? check.status : 403,
      );
    }
    const attendance = await agents
      .get(role)!
      .put('/api/attendance/' + cohortId + '/' + internId + '/2026-12-18')
      .set('X-CME-Request', '1')
      .send({ status: 'PRESENT' });
    expect(attendance.status, role + ' attendance').toBe(
      allowed.attendance.includes(role) ? 200 : 403,
    );
  });

  it('restricts direct API access and cross-origin mutations', async () => {
    expect((await request(app).get('/api/users')).status).toBe(401);
    expect((await request(app).get('/api/tasks')).status).toBe(401);
    expect(
      (
        await agents
          .get('ADMIN')!
          .post('/api/cohorts')
          .set('X-CME-Request', '1')
          .set('Origin', 'https://untrusted.example')
          .send({ name: 'Blocked' })
      ).status,
    ).toBe(403);
    expect((await agents.get('ADMIN')!.post('/api/cohorts').send({ name: 'Blocked' })).status).toBe(
      403,
    );
  });

  it('rejects oversized JSON with a client error', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .set('X-CME-Request', '1')
      .send({ identity: 'founder', password: 'x'.repeat(300 * 1024) });
    expect(response.status).toBe(413);
  });

  it('hides unpublished announcements from interns', async () => {
    expect(
      (
        await post('FOUNDER', '/api/announcements', {
          cohortId,
          title: 'Private draft',
          body: 'Draft',
          published: false,
        })
      ).status,
    ).toBe(201);
    const response = await agents.get('INTERN')!.get('/api/announcements').query({ cohortId });
    expect(response.status).toBe(200);
    expect(response.body.data.every((a: { published: boolean }) => a.published)).toBe(true);
    expect(response.body.data.some((a: { title: string }) => a.title === 'Private draft')).toBe(
      false,
    );
  });

  it('preserves omitted fields when patching cohorts, tasks and announcements', async () => {
    const patch = (path: string, body: unknown) =>
      agents.get('FOUNDER')!.patch(path).set('X-CME-Request', '1').send(body);
    const cohort = await post('FOUNDER', '/api/cohorts', {
      name: 'Patch cohort',
      timezone: 'UTC',
      active: false,
    });
    const changedCohort = await patch('/api/cohorts/' + cohort.body.data._id, { name: 'Renamed' });
    expect(changedCohort.status).toBe(200);
    expect(changedCohort.body.data).toMatchObject({
      name: 'Renamed',
      timezone: 'UTC',
      active: false,
    });
    const task = await post('FOUNDER', '/api/tasks', {
      cohortId,
      title: 'Original',
      description: 'Keep description',
      priority: 'HIGH',
      maxPoints: 12,
      status: 'PUBLISHED',
      cohortWide: true,
    });
    const changedTask = await patch('/api/tasks/' + task.body.data._id, { title: 'Renamed' });
    expect(changedTask.status).toBe(200);
    expect(changedTask.body.data).toMatchObject({
      title: 'Renamed',
      description: 'Keep description',
      priority: 'HIGH',
      status: 'PUBLISHED',
      cohortWide: true,
    });
    const announcement = await post('FOUNDER', '/api/announcements', {
      cohortId,
      title: 'Notice',
      body: 'Keep body',
      published: true,
    });
    const changedAnnouncement = await patch('/api/announcements/' + announcement.body.data._id, {
      title: 'Renamed',
    });
    expect(changedAnnouncement.status).toBe(200);
    expect(changedAnnouncement.body.data).toMatchObject({
      title: 'Renamed',
      body: 'Keep body',
      published: true,
    });
  });

  it.each(roles)('checks review and points permissions for %s', async (role) => {
    const task = await post('FOUNDER', '/api/tasks', {
      cohortId,
      title: 'Review permissions ' + role,
      maxPoints: 10,
      status: 'PUBLISHED',
      cohortWide: true,
    });
    expect(task.status).toBe(201);
    const submission = await post('INTERN', '/api/tasks/' + task.body.data._id + '/submission', {
      text: 'Test work',
    });
    expect(submission.status).toBe(201);
    const path = '/api/submissions/' + submission.body.data._id + '/reviews';
    const approval = await post(role, path, {
      decision: 'APPROVED',
      feedback: 'Approved',
      points: 7,
    });
    const canAward = ['ADMIN', 'FOUNDER', 'INTERN_HEAD'].includes(role);
    expect(approval.status).toBe(canAward ? 201 : 403);
    if (!canAward) {
      const rejection = await post(role, path, {
        decision: 'REJECTED',
        feedback: 'Rejected',
        points: 0,
      });
      expect(rejection.status).toBe(role === 'INTERN' ? 403 : 201);
    }
  });

  it('revokes the rotated session when an old refresh token is replayed', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .set('X-CME-Request', '1')
      .send({ identity: 'founder', password });
    expect(login.status).toBe(200);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    const refresh = cookies.find((c) => c.startsWith('cme_refresh='))!.split(';')[0];
    const rotate = await request(app)
      .post('/api/auth/refresh')
      .set('X-CME-Request', '1')
      .set('Cookie', refresh);
    expect(rotate.status).toBe(200);
    const rotated = (rotate.headers['set-cookie'] as unknown as string[]).map(
      (c) => c.split(';')[0],
    );
    const replay = await request(app)
      .post('/api/auth/refresh')
      .set('X-CME-Request', '1')
      .set('Cookie', refresh);
    expect(replay.status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Cookie', rotated)).status).toBe(401);
  });

  it('revokes a session on logout even if the refresh cookie was rotated', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .set('X-CME-Request', '1')
      .send({ identity: 'founder', password });
    const refresh = (login.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('cme_refresh='))!
      .split(';')[0];
    const rotate = await request(app)
      .post('/api/auth/refresh')
      .set('X-CME-Request', '1')
      .set('Cookie', refresh);
    const access = (rotate.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('cme_access='))!
      .split(';')[0];
    expect(
      (await request(app).post('/api/auth/logout').set('X-CME-Request', '1').set('Cookie', refresh))
        .status,
    ).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Cookie', access)).status).toBe(401);
  });

  it('revokes a session on logout with only a valid access cookie', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .set('X-CME-Request', '1')
      .send({ identity: 'founder', password });
    const access = (login.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('cme_access='))!
      .split(';')[0];
    expect(
      (await request(app).post('/api/auth/logout').set('X-CME-Request', '1').set('Cookie', access))
        .status,
    ).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Cookie', access)).status).toBe(401);
  });

  it('filters inactive users from cohort members and prevents adding inactive users', async () => {
    const inactive = User.create({
      name: 'Inactive intern',
      username: 'inactive_intern',
      email: 'inactive_intern@example.test',
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      role: 'INTERN',
      active: false,
    });
    const addInactive = await agents
      .get('FOUNDER')!
      .put('/api/cohorts/' + cohortId + '/members/' + inactive._id)
      .set('X-CME-Request', '1')
      .send({ active: true, canManage: false });
    expect(addInactive.status).toBe(404);

    const activeIntern = User.create({
      name: 'Deactivated member',
      username: 'deactivated_member',
      email: 'deactivated_member@example.test',
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      role: 'INTERN',
      active: true,
    });
    expect(
      (
        await agents
          .get('FOUNDER')!
          .put('/api/cohorts/' + cohortId + '/members/' + activeIntern._id)
          .set('X-CME-Request', '1')
          .send({ active: true, canManage: false })
      ).status,
    ).toBe(200);
    await agents
      .get('FOUNDER')!
      .patch('/api/users/' + activeIntern._id)
      .set('X-CME-Request', '1')
      .send({ active: false });
    const members = await agents.get('FOUNDER')!.get('/api/cohorts/' + cohortId + '/members');
    expect(members.status).toBe(200);
    expect(members.body.data.some((m: { id: string }) => m.id === activeIntern._id)).toBe(false);
    // Removing a deactivated member's membership must still succeed.
    expect(
      (
        await agents
          .get('FOUNDER')!
          .put('/api/cohorts/' + cohortId + '/members/' + activeIntern._id)
          .set('X-CME-Request', '1')
          .send({ active: false, canManage: false })
      ).status,
    ).toBe(200);
  });

  it('exposes canManage on cohorts and enforces inactive cohort and task assignment visibility', async () => {
    const coreRead = User.create({
      name: 'Core Reader',
      username: 'core_reader',
      email: 'core_reader@example.test',
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      role: 'CORE_TEAM',
    });
    Membership.create({ cohortId, userId: coreRead._id, canManage: false });
    const readerAgent = request.agent(app);
    await readerAgent
      .post('/api/auth/login')
      .set('X-CME-Request', '1')
      .send({ identity: 'core_reader', password });

    const readerCohorts = await readerAgent.get('/api/cohorts');
    expect(readerCohorts.status).toBe(200);
    expect(readerCohorts.body.data.find((c: { _id: string }) => c._id === cohortId).canManage).toBe(
      false,
    );
    const managerCohorts = await agents.get('CORE_TEAM')!.get('/api/cohorts');
    expect(
      managerCohorts.body.data.find((c: { _id: string }) => c._id === cohortId).canManage,
    ).toBe(true);

    const task = await post('FOUNDER', '/api/tasks', {
      cohortId,
      title: 'Assignment visibility check',
      maxPoints: 5,
      status: 'PUBLISHED',
      cohortWide: true,
    });
    expect(task.status).toBe(201);
    const hrTask = await agents.get('HR')!.get('/api/tasks/' + task.body.data._id);
    expect(hrTask.status).toBe(200);
    expect(hrTask.body.data.assignedUserIds).toBeUndefined();
    const readerTask = await readerAgent.get('/api/tasks/' + task.body.data._id);
    expect(readerTask.status).toBe(200);
    expect(readerTask.body.data.assignedUserIds).toBeUndefined();

    const inactiveCohort = Cohort.create({ name: 'Inactive cohort', active: false });
    Membership.create({ cohortId: inactiveCohort._id, userId: coreRead._id, canManage: true });
    expect(
      (await readerAgent.get('/api/tasks').query({ cohortId: inactiveCohort._id })).status,
    ).toBe(403);

    // Audit & staff submission history access checks
    expect((await agents.get('INTERN')!.get('/api/submissions')).status).toBe(403);
    expect((await agents.get('INTERN')!.get('/api/audit-events')).status).toBe(403);
    expect((await readerAgent.get('/api/audit-events')).status).toBe(403);
    expect((await readerAgent.get('/api/submissions').query({ cohortId })).status).toBe(403);
    expect((await agents.get('CORE_TEAM')!.get('/api/audit-events')).status).toBe(200);
    expect((await agents.get('HR')!.get('/api/audit-events')).status).toBe(200);
  });

  it('excludes ADMIN from regular user listing and cohort member selection', async () => {
    const usersList = await agents.get('FOUNDER')!.get('/api/users?limit=100');
    expect(usersList.status).toBe(200);
    expect(usersList.body.data.items.some((u: { role: string }) => u.role === 'ADMIN')).toBe(false);

    const adminOnlyQuery = await agents.get('FOUNDER')!.get('/api/users?role=ADMIN');
    expect(adminOnlyQuery.status).toBe(200);
    expect(adminOnlyQuery.body.data.items).toEqual([]);
    expect(adminOnlyQuery.body.data.total).toBe(0);

    const members = await agents.get('FOUNDER')!.get('/api/cohorts/' + cohortId + '/members');
    expect(members.status).toBe(200);
    expect(members.body.data.some((u: { role: string }) => u.role === 'ADMIN')).toBe(false);

    const adminUser = User.exists({ role: 'ADMIN' }) as { _id: string };
    const addAdminSingle = await agents
      .get('FOUNDER')!
      .put('/api/cohorts/' + cohortId + '/members/' + adminUser._id)
      .set('X-CME-Request', '1')
      .send({ active: true, canManage: false });
    expect(addAdminSingle.status).toBe(400);

    const addAdminBulk = await post('FOUNDER', '/api/cohorts/' + cohortId + '/members/bulk', {
      userIds: [adminUser._id],
      canManage: false,
    });
    expect(addAdminBulk.status).toBe(400);
  });

  it('enforces attendance marking strictly for Founder/Admin, requires excuse, and isolates own records', async () => {
    const excusedDate = '2026-12-20';
    // Missing excuse fails
    const noExcuse = await agents
      .get('FOUNDER')!
      .put(`/api/attendance/${cohortId}/${internId}/${excusedDate}`)
      .set('X-CME-Request', '1')
      .send({ status: 'EXCUSED', excuse: '   ' });
    expect(noExcuse.status).toBe(400);

    // Valid excused attendance for HR user (eligible non-admin member)
    const hrUser = User.exists({ role: 'HR' }) as { _id: string };
    const markHr = await agents
      .get('FOUNDER')!
      .put(`/api/attendance/${cohortId}/${hrUser._id}/${excusedDate}`)
      .set('X-CME-Request', '1')
      .send({ status: 'EXCUSED', excuse: 'Medical appointment' });
    expect(markHr.status).toBe(200);
    expect(markHr.body.data.excuse).toBe('Medical appointment');

    // Mark intern attendance on same date
    const markIntern = await agents
      .get('ADMIN')!
      .put(`/api/attendance/${cohortId}/${internId}/${excusedDate}`)
      .set('X-CME-Request', '1')
      .send({ status: 'PRESENT' });
    expect(markIntern.status).toBe(200);

    // HR queries attendance trying to view intern -> MUST only receive own record
    const hrView = await agents
      .get('HR')!
      .get(`/api/attendance?cohortId=${cohortId}&userId=${internId}`);
    expect(hrView.status).toBe(200);
    expect(hrView.body.data.every((a: { userId: string }) => a.userId === hrUser._id)).toBe(true);
    expect(hrView.body.data.some((a: { excuse: string | null }) => a.excuse === 'Medical appointment')).toBe(true);

    // Founder can filter by specific member
    const founderFiltered = await agents
      .get('FOUNDER')!
      .get(`/api/attendance?cohortId=${cohortId}&userId=${hrUser._id}`);
    expect(founderFiltered.status).toBe(200);
    expect(founderFiltered.body.data).toHaveLength(1);
    expect(founderFiltered.body.data[0].userId).toBe(hrUser._id);
  });

  it('enforces restricted task and announcement visibility for targeted members across roles', async () => {
    const hrUser = User.exists({ role: 'HR' }) as { _id: string };
    const otherIntern = User.create({
      name: 'Unassigned Intern',
      username: 'unassigned_intern',
      email: 'unassigned@example.test',
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      role: 'INTERN',
    });
    Membership.create({ cohortId, userId: otherIntern._id });
    const otherAgent = request.agent(app);
    await otherAgent
      .post('/api/auth/login')
      .set('X-CME-Request', '1')
      .send({ identity: 'unassigned_intern', password });

    // Create restricted task assigned to HR + main intern only
    const taskRes = await post('FOUNDER', '/api/tasks', {
      cohortId,
      title: 'Restricted Cross-Role Task',
      maxPoints: 15,
      status: 'PUBLISHED',
      cohortWide: false,
      assignedUserIds: [internId, hrUser._id],
    });
    expect(taskRes.status).toBe(201);
    const restrictedTaskId = taskRes.body.data._id;

    expect((await agents.get('INTERN')!.get('/api/tasks/' + restrictedTaskId)).status).toBe(200);
    expect((await agents.get('HR')!.get('/api/tasks/' + restrictedTaskId)).status).toBe(200);
    expect((await otherAgent.get('/api/tasks/' + restrictedTaskId)).status).toBe(404);
    const otherTasks = await otherAgent.get('/api/tasks?cohortId=' + cohortId);
    expect(otherTasks.body.data.items.some((t: { _id: string }) => t._id === restrictedTaskId)).toBe(false);

    // Updating assignments immediately swaps visibility
    const reassign = await agents
      .get('FOUNDER')!
      .put('/api/tasks/' + restrictedTaskId + '/assignments')
      .set('X-CME-Request', '1')
      .send({ userIds: [otherIntern._id] });
    expect(reassign.status).toBe(200);
    expect((await agents.get('INTERN')!.get('/api/tasks/' + restrictedTaskId)).status).toBe(404);
    expect((await otherAgent.get('/api/tasks/' + restrictedTaskId)).status).toBe(200);

    // Create targeted URGENT announcement for HR only
    const noticeRes = await post('FOUNDER', '/api/announcements', {
      cohortId,
      title: 'HR Urgent Notice',
      body: 'Confidential HR update.',
      priority: 'URGENT',
      cohortWide: false,
      recipientUserIds: [hrUser._id],
    });
    expect(noticeRes.status).toBe(201);
    expect(noticeRes.body.data.priority).toBe('URGENT');

    const hrNotices = await agents.get('HR')!.get('/api/announcements?cohortId=' + cohortId);
    expect(hrNotices.body.data.some((a: { title: string }) => a.title === 'HR Urgent Notice')).toBe(true);
    expect(hrNotices.body.data.find((a: { title: string }) => a.title === 'HR Urgent Notice').recipientUserIds).toBeUndefined();

    const internNotices = await agents.get('INTERN')!.get('/api/announcements?cohortId=' + cohortId);
    expect(internNotices.body.data.some((a: { title: string }) => a.title === 'HR Urgent Notice')).toBe(false);
    const internDash = await agents.get('INTERN')!.get('/api/dashboard?cohortId=' + cohortId);
    expect(internDash.body.data.announcements.some((a: { title: string }) => a.title === 'HR Urgent Notice')).toBe(false);
  });
});
