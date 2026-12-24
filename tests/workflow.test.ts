import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { app } from '../apps/api/src/app.js';
import {
  User,
  Cohort,
  Membership,
  connectDatabase,
  closeDatabase,
  Attendance,
} from '../apps/api/src/models.js';

describe('CME core workflow', () => {
  let directory: string;
  let cohortId: string, internId: string, taskId: string, submissionId: string;
  const password = randomBytes(24).toString('hex');
  const admin = request.agent(app),
    intern = request.agent(app);
  const post = (agent: typeof admin, path: string, body: unknown) =>
    agent.post(path).set('X-CME-Request', '1').send(body);
  const put = (agent: typeof admin, path: string, body: unknown) =>
    agent.put(path).set('X-CME-Request', '1').send(body);
  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'cme-test-'));
    connectDatabase(join(directory, 'test.sqlite'));
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await User.create({
      name: 'Founder',
      username: 'founder',
      email: 'founder@example.test',
      passwordHash,
      role: 'FOUNDER',
    });
    const u = await User.create({
      name: 'Intern',
      username: 'intern',
      email: 'intern@example.test',
      passwordHash,
      role: 'INTERN',
    });
    internId = String(u._id);
    const c = await Cohort.create({ name: 'Winter' });
    cohortId = String(c._id);
    await Membership.create({ cohortId, userId: internId });
  });
  afterAll(async () => {
    closeDatabase();
    if (directory) rmSync(directory, { recursive: true, force: true });
  });
  it('reports health and connected database', async () => {
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.body.database).toBe(true);
  });
  it('rejects invalid credentials', async () => {
    expect(
      (await post(admin, '/api/auth/login', { identity: 'founder', password: 'incorrect' })).status,
    ).toBe(401);
  });
  it('logs in valid users', async () => {
    expect((await post(admin, '/api/auth/login', { identity: 'founder', password })).status).toBe(
      200,
    );
    expect((await post(intern, '/api/auth/login', { identity: 'intern', password })).status).toBe(
      200,
    );
    expect((await admin.get('/api/auth/me')).body.data.role).toBe('FOUNDER');
  });
  it('rejects unauthenticated access and missing CSRF header', async () => {
    expect((await request(app).get('/api/users')).status).toBe(401);
    expect((await admin.post('/api/tasks').send({})).status).toBe(403);
  });
  it('prevents interns creating tasks', async () => {
    expect((await post(intern, '/api/tasks', {})).status).toBe(403);
  });
  it('allows a manager to publish and assign a task', async () => {
    const r = await post(admin, '/api/tasks', {
      cohortId,
      title: 'Research',
      description: 'Write a report',
      maxPoints: 20,
      status: 'PUBLISHED',
    });
    expect(r.status).toBe(201);
    taskId = r.body.data._id;
    expect(
      (await put(admin, `/api/tasks/${taskId}/assignments`, { userIds: [internId] })).status,
    ).toBe(200);
  });
  it('allows assigned intern to submit', async () => {
    const r = await post(intern, `/api/tasks/${taskId}/submission`, { text: 'Completed report' });
    expect(r.status).toBe(201);
    submissionId = r.body.data._id;
  });
  it('prevents intern review and excess points', async () => {
    expect(
      (
        await post(intern, `/api/submissions/${submissionId}/reviews`, {
          decision: 'APPROVED',
          feedback: 'Good',
          points: 10,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await post(admin, `/api/submissions/${submissionId}/reviews`, {
          decision: 'APPROVED',
          feedback: 'Good',
          points: 21,
        })
      ).status,
    ).toBe(400);
  });
  it('records an authorized review and rejects duplicate review', async () => {
    const body = { decision: 'APPROVED', feedback: 'Good', points: 17 };
    expect((await post(admin, `/api/submissions/${submissionId}/reviews`, body)).status).toBe(201);
    expect((await post(admin, `/api/submissions/${submissionId}/reviews`, body)).status).toBe(409);
  });
  it('updates attendance without creating duplicates', async () => {
    const path = `/api/attendance/${cohortId}/${internId}/2026-12-18`;
    expect((await put(admin, path, { status: 'PRESENT' })).status).toBe(200);
    expect((await put(admin, path, { status: 'LATE' })).status).toBe(200);
    expect(
      await Attendance.countDocuments({ cohortId, userId: internId, date: '2026-12-18' }),
    ).toBe(1);
  });
  it('ranks using approved review points', async () => {
    const r = await intern.get(`/api/leaderboard?cohortId=${cohortId}`);
    expect(r.status).toBe(200);
    expect(r.body.data[0]).toMatchObject({ userId: internId, points: 17, completed: 1 });
  });
  it('rejects access to unassigned tasks and unconfigured uploads', async () => {
    const task = await post(admin, '/api/tasks', {
      cohortId,
      title: 'Private task',
      maxPoints: 5,
      status: 'PUBLISHED',
    });
    expect(task.status).toBe(201);
    expect((await intern.get(`/api/tasks/${task.body.data._id}`)).status).toBe(404);
    expect((await post(intern, '/api/assets/sign', { bytes: 100, format: 'pdf' })).status).toBe(
      503,
    );
  });
  it('supports revision history without awarding duplicate points', async () => {
    const task = await post(admin, '/api/tasks', {
      cohortId,
      title: 'Revision exercise',
      maxPoints: 10,
      status: 'PUBLISHED',
      cohortWide: true,
    });
    const submission = await post(intern, `/api/tasks/${task.body.data._id}/submission`, {
      text: 'First version',
    });
    expect(submission.status).toBe(201);
    const path = `/api/submissions/${submission.body.data._id}`;
    expect(
      (await post(admin, path + '/reviews', { decision: 'REVISION', feedback: 'Revise' })).status,
    ).toBe(201);
    expect((await post(intern, path + '/revisions', { text: 'Second version' })).status).toBe(201);
    expect(
      (
        await post(admin, path + '/reviews', {
          decision: 'APPROVED',
          feedback: 'Approved',
          points: 8,
        })
      ).status,
    ).toBe(201);
    const detail = await intern.get(path);
    expect(detail.body.data.versions).toHaveLength(2);
    expect(detail.body.data.reviews).toHaveLength(2);
    const ranking = await intern.get(`/api/leaderboard?cohortId=${cohortId}`);
    expect(ranking.body.data[0]).toMatchObject({ points: 25, completed: 2 });
  });
  it('rotates refresh tokens and revokes logout', async () => {
    expect((await post(intern, '/api/auth/refresh', {})).status).toBe(200);
    expect((await post(intern, '/api/auth/logout', {})).status).toBe(200);
    expect((await intern.get('/api/auth/me')).status).toBe(401);
  });
  it('creates and deactivates accounts, revoking their sessions', async () => {
    const created = await post(admin, '/api/users', {
      name: 'Second intern',
      email: 'second@example.test',
      username: 'second',
      password,
      role: 'INTERN',
    });
    expect(created.status).toBe(201);
    const account = request.agent(app);
    expect((await post(account, '/api/auth/login', { identity: 'second', password })).status).toBe(
      200,
    );
    const update = await admin
      .patch(`/api/users/${created.body.data.id}`)
      .set('X-CME-Request', '1')
      .send({ active: false });
    expect(update.status).toBe(200);
    expect((await account.get('/api/auth/me')).status).toBe(401);
  });
  it('prevents intern heads granting privileged roles', async () => {
    const created = await post(admin, '/api/users', {
      name: 'Head',
      email: 'head@example.test',
      username: 'head',
      password,
      role: 'INTERN_HEAD',
    });
    expect(created.status).toBe(201);
    const head = request.agent(app);
    expect((await post(head, '/api/auth/login', { identity: 'head', password })).status).toBe(200);
    expect(
      (
        await post(head, '/api/users', {
          name: 'Escalation',
          email: 'escalation@example.test',
          username: 'escalation',
          password,
          role: 'ADMIN',
        })
      ).status,
    ).toBe(403);
  });

  it('lists reviewed submissions for staff, includes no-deadline dashboard tasks, and serves scoped audit logs', async () => {
    const noDeadline = await post(admin, '/api/tasks', {
      cohortId,
      title: 'Ongoing reading',
      maxPoints: 5,
      status: 'PUBLISHED',
      cohortWide: true,
      dueAt: null,
    });
    expect(noDeadline.status).toBe(201);

    const dash = await admin.get('/api/dashboard?cohortId=' + cohortId);
    expect(dash.status).toBe(200);
    expect(dash.body.data.tasks.some((t: { title: string }) => t.title === 'Ongoing reading')).toBe(
      true,
    );

    const approvedList = await admin.get('/api/submissions?status=APPROVED&cohortId=' + cohortId);
    expect(approvedList.status).toBe(200);
    expect(approvedList.body.data.total).toBeGreaterThanOrEqual(2);
    expect(approvedList.body.data.items[0].latestReview.decision).toBe('APPROVED');

    const globalAudit = await admin.get('/api/audit-events');
    expect(globalAudit.status).toBe(200);
    expect(
      globalAudit.body.data.items.some((e: { action: string }) => e.action === 'AUTH_LOGIN'),
    ).toBe(true);
    expect(
      globalAudit.body.data.items.some(
        (e: { action: string; metadata?: { decision?: string } }) =>
          e.action === 'SUBMISSION_REVIEWED' && e.metadata?.decision === 'APPROVED',
      ),
    ).toBe(true);

    const headAgent = request.agent(app);
    await post(headAgent, '/api/auth/login', { identity: 'head', password });
    const headAudit = await headAgent.get('/api/audit-events');
    expect(headAudit.status).toBe(200);
    expect(headAudit.body.data.items.every((e: { cohortId: string | null }) => !!e.cohortId)).toBe(
      true,
    );
  });

  it('validates whitespace passwords, cohort date ordering, multi-URL submissions, and leaderboard ties', async () => {
    expect(
      (
        await post(admin, '/api/users', {
          name: 'Blank pass',
          email: 'blank@example.test',
          username: 'blankpass',
          password: ' '.repeat(14),
          role: 'INTERN',
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await post(admin, '/api/cohorts', {
          name: 'Bad dates',
          startDate: '2026-12-20',
          endDate: '2026-12-10',
        })
      ).status,
    ).toBe(400);

    const validCohort = await post(admin, '/api/cohorts', {
      name: 'Dated cohort',
      startDate: '2026-12-10',
      endDate: '2026-12-20',
    });
    expect(validCohort.status).toBe(201);
    const cleared = await admin
      .patch('/api/cohorts/' + validCohort.body.data._id)
      .set('X-CME-Request', '1')
      .send({ startDate: '', endDate: '' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.startDate).toBeNull();
    expect(cleared.body.data.endDate).toBeNull();

    // Multi-URL submission + leaderboard tie ranking (re-login intern after prior logout test)
    expect((await post(intern, '/api/auth/login', { identity: 'intern', password })).status).toBe(
      200,
    );
    const task = await post(admin, '/api/tasks', {
      cohortId,
      title: 'Multi URL task',
      maxPoints: 20,
      status: 'PUBLISHED',
      cohortWide: true,
    });
    const sub = await post(intern, `/api/tasks/${task.body.data._id}/submission`, {
      text: 'Two links',
      urls: ['https://example.test/one', 'https://example.test/two'],
    });
    expect(sub.status).toBe(201);
    const detail = await intern.get(`/api/submissions/${sub.body.data._id}`);
    expect(detail.body.data.versions[0].urls).toHaveLength(2);

    const tieUser = await post(admin, '/api/users', {
      name: 'Tied Intern',
      email: 'tied@example.test',
      username: 'tiedintern',
      password,
      role: 'INTERN',
    });
    expect(tieUser.status).toBe(201);
    const tieId = tieUser.body.data.id;
    await put(admin, `/api/cohorts/${cohortId}/members/${tieId}`, {
      active: true,
      canManage: false,
    });
    const tieAgent = request.agent(app);
    await post(tieAgent, '/api/auth/login', { identity: 'tiedintern', password });
    const tieSub = await post(tieAgent, `/api/tasks/${task.body.data._id}/submission`, {
      text: 'Match score',
    });
    expect(
      (
        await post(admin, `/api/submissions/${tieSub.body.data._id}/reviews`, {
          decision: 'APPROVED',
          feedback: 'Equal points',
          points: 25,
        })
      ).status,
    ).toBe(400);
    // Award 20 + 5 from another task so both interns tie at 25
    await post(admin, `/api/submissions/${tieSub.body.data._id}/reviews`, {
      decision: 'APPROVED',
      feedback: 'Twenty',
      points: 20,
    });
    const bonusTask = await post(admin, '/api/tasks', {
      cohortId,
      title: 'Tie bonus',
      maxPoints: 5,
      status: 'PUBLISHED',
      cohortWide: true,
    });
    const tieSub2 = await post(tieAgent, `/api/tasks/${bonusTask.body.data._id}/submission`, {
      text: 'Five more',
    });
    await post(admin, `/api/submissions/${tieSub2.body.data._id}/reviews`, {
      decision: 'APPROVED',
      feedback: 'Five',
      points: 5,
    });
    const board = await intern.get(`/api/leaderboard?cohortId=${cohortId}`);
    expect(board.status).toBe(200);
    expect(
      board.body.data
        .filter((r: { points: number }) => r.points === 25)
        .map((r: { rank: number }) => r.rank),
    ).toEqual([1, 1]);
  });
});
