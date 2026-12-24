import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, connectDatabase, database } from '../apps/api/src/db.js';
import { Cohort, Membership, Task, transaction, User } from '../apps/api/src/models.js';

describe('SQLite initialization', () => {
  it('persists migrations and data across reopen and enforces relationships', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cme-migrations-'));
    const path = join(dir, 'test.sqlite');
    try {
      connectDatabase(path);
      const cohort = Cohort.create({ name: 'Persistent cohort' });
      expect(() => Membership.create({ cohortId: cohort._id, userId: 'missing' })).toThrow();
      expect(database().pragma('foreign_keys', { simple: true })).toBe(1);
      closeDatabase();
      connectDatabase(path);
      expect(Cohort.countDocuments({ name: 'Persistent cohort' })).toBe(1);
      expect(database().prepare('SELECT count(*) AS n FROM schema_migrations').get()).toEqual({
        n: 2,
      });
      const annCols = database()
        .prepare('PRAGMA table_info(announcements)')
        .all()
        .map((c: any) => c.name);
      expect(annCols).toContain('priority');
      expect(annCols).toContain('cohortWide');
      const attCols = database()
        .prepare('PRAGMA table_info(attendance)')
        .all()
        .map((c: any) => c.name);
      expect(attCols).toContain('excuse');
      const recTable = database()
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='announcement_recipients'",
        )
        .get();
      expect(recTable).toBeTruthy();
    } finally {
      closeDatabase();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rolls back related writes and enforces unique accounts', () => {
    connectDatabase(':memory:');
    try {
      const user = {
        name: 'Test',
        username: 'test',
        email: 'test@example.test',
        passwordHash: 'test-only',
        role: 'INTERN',
      };
      expect(() =>
        transaction(() => {
          User.create(user);
          User.create({ ...user, email: 'TEST@example.test', username: 'other' });
        }),
      ).toThrow();
      expect(User.countDocuments({})).toBe(0);
    } finally {
      closeDatabase();
    }
  });

  it('normalizes task deadlines to UTC for chronological ordering', () => {
    connectDatabase(':memory:');
    try {
      const user = User.create({
        name: 'Test',
        username: 'test',
        email: 'test@example.test',
        passwordHash: 'test-only',
        role: 'FOUNDER',
      });
      const cohort = Cohort.create({ name: 'Test' });
      const task = Task.create({
        cohortId: cohort._id,
        createdBy: user._id,
        title: 'Deadline',
        maxPoints: 1,
        dueAt: '2026-12-18T18:00:00+05:30',
      });
      expect(task.dueAt).toBe('2026-12-18T12:30:00.000Z');
    } finally {
      closeDatabase();
    }
  });
});
