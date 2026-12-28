import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
let connection: Database.Database | undefined;

// Each migration is applied once, in the same transaction as its version record.
const migrations = [
  {
    version: 1,
    sql: `
CREATE TABLE users (
  _id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE, passwordHash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('ADMIN','FOUNDER','CO_FOUNDER','INTERN_HEAD','HR','CORE_TEAM','INTERN')),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE cohorts (
  _id TEXT PRIMARY KEY, name TEXT NOT NULL, startDate TEXT, endDate TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata', active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE memberships (
  _id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(_id), cohortId TEXT NOT NULL REFERENCES cohorts(_id),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), canManage INTEGER NOT NULL DEFAULT 0 CHECK(canManage IN (0,1)),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, UNIQUE(userId,cohortId)
);
CREATE INDEX memberships_cohort ON memberships(cohortId,active);
CREATE TABLE tasks (
  _id TEXT PRIMARY KEY, cohortId TEXT NOT NULL REFERENCES cohorts(_id), title TEXT NOT NULL, description TEXT,
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK(priority IN ('LOW','MEDIUM','HIGH')), dueAt TEXT,
  maxPoints REAL NOT NULL CHECK(maxPoints >= 0), status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PUBLISHED','ARCHIVED')),
  cohortWide INTEGER NOT NULL DEFAULT 0 CHECK(cohortWide IN (0,1)), createdBy TEXT NOT NULL REFERENCES users(_id),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE INDEX tasks_cohort_due ON tasks(cohortId,status,dueAt);
CREATE TABLE assignments (
  _id TEXT PRIMARY KEY, taskId TEXT NOT NULL REFERENCES tasks(_id), userId TEXT NOT NULL REFERENCES users(_id),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, UNIQUE(taskId,userId)
);
CREATE INDEX assignments_user ON assignments(userId);
CREATE TABLE submissions (
  _id TEXT PRIMARY KEY, taskId TEXT NOT NULL REFERENCES tasks(_id), userId TEXT NOT NULL REFERENCES users(_id),
  cohortId TEXT NOT NULL REFERENCES cohorts(_id), status TEXT NOT NULL DEFAULT 'SUBMITTED'
    CHECK(status IN ('SUBMITTED','REVISION','REJECTED','APPROVED')),
  currentVersion INTEGER NOT NULL DEFAULT 1 CHECK(currentVersion >= 1),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, UNIQUE(taskId,userId)
);
CREATE INDEX submissions_cohort_status ON submissions(cohortId,status);
CREATE INDEX submissions_user ON submissions(userId);
CREATE TABLE assets (
  _id TEXT PRIMARY KEY, ownerId TEXT NOT NULL REFERENCES users(_id), publicId TEXT NOT NULL UNIQUE,
  bytes INTEGER CHECK(bytes >= 0), format TEXT, state TEXT NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','READY')),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE submission_versions (
  _id TEXT PRIMARY KEY, submissionId TEXT NOT NULL REFERENCES submissions(_id), version INTEGER NOT NULL CHECK(version >= 1),
  text TEXT, urls TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(urls) AND json_type(urls)='array'),
  submittedAt TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, UNIQUE(submissionId,version)
);
CREATE TABLE version_assets (
  versionId TEXT NOT NULL REFERENCES submission_versions(_id) ON DELETE CASCADE,
  assetId TEXT NOT NULL REFERENCES assets(_id), position INTEGER NOT NULL,
  PRIMARY KEY(versionId,assetId), UNIQUE(versionId,position)
);
CREATE INDEX version_assets_asset ON version_assets(assetId);
CREATE TABLE reviews (
  _id TEXT PRIMARY KEY, submissionId TEXT NOT NULL REFERENCES submissions(_id), version INTEGER NOT NULL CHECK(version >= 1),
  taskId TEXT NOT NULL REFERENCES tasks(_id), userId TEXT NOT NULL REFERENCES users(_id),
  cohortId TEXT NOT NULL REFERENCES cohorts(_id), reviewerId TEXT NOT NULL REFERENCES users(_id),
  decision TEXT NOT NULL CHECK(decision IN ('APPROVED','REJECTED','REVISION')), feedback TEXT,
  points REAL NOT NULL DEFAULT 0 CHECK(points >= 0), createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
  UNIQUE(submissionId,version), FOREIGN KEY(submissionId,version) REFERENCES submission_versions(submissionId,version)
);
CREATE INDEX reviews_cohort_decision_user ON reviews(cohortId,decision,userId);
CREATE TABLE attendance (
  _id TEXT PRIMARY KEY, cohortId TEXT NOT NULL REFERENCES cohorts(_id), userId TEXT NOT NULL REFERENCES users(_id),
  date TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('PRESENT','ABSENT','LATE','EXCUSED')),
  markedBy TEXT NOT NULL REFERENCES users(_id), createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
  UNIQUE(cohortId,userId,date)
);
CREATE INDEX attendance_user ON attendance(userId);
CREATE TABLE announcements (
  _id TEXT PRIMARY KEY, cohortId TEXT NOT NULL REFERENCES cohorts(_id), title TEXT NOT NULL, body TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1)), authorId TEXT NOT NULL REFERENCES users(_id),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE INDEX announcements_cohort ON announcements(cohortId,createdAt);
CREATE TABLE sessions (
  _id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(_id), refreshHash TEXT NOT NULL UNIQUE,
  expiresAt TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1)),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(userId);
CREATE INDEX sessions_expiry ON sessions(expiresAt);
CREATE TABLE session_used_hashes (
  sessionId TEXT NOT NULL REFERENCES sessions(_id) ON DELETE CASCADE, hash TEXT NOT NULL UNIQUE,
  PRIMARY KEY(sessionId,hash)
);
CREATE TABLE audit_events (
  _id TEXT PRIMARY KEY, actorId TEXT NOT NULL REFERENCES users(_id), action TEXT NOT NULL,
  resourceId TEXT, cohortId TEXT REFERENCES cohorts(_id), metadata TEXT CHECK(metadata IS NULL OR json_valid(metadata)),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE INDEX audit_cohort_created ON audit_events(cohortId,createdAt);
`,
  },
  {
    version: 2,
    sql: `
ALTER TABLE announcements ADD COLUMN priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK(priority IN ('NORMAL','IMPORTANT','URGENT'));
ALTER TABLE announcements ADD COLUMN cohortWide INTEGER NOT NULL DEFAULT 1 CHECK(cohortWide IN (0,1));
CREATE TABLE announcement_recipients (
  _id TEXT PRIMARY KEY,
  announcementId TEXT NOT NULL REFERENCES announcements(_id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(_id),
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  UNIQUE(announcementId, userId)
);
CREATE INDEX announcement_recipients_user ON announcement_recipients(userId);
ALTER TABLE attendance ADD COLUMN excuse TEXT;
`,
  },
];

export function connectDatabase(
  path: string = process.env.SQLITE_PATH || process.env.DATABASE_PATH || 'data/cme.sqlite',
) {
  if (connection?.open) throw new Error('Database is already open');
  const target = path === ':memory:' ? path : resolve(root, path);
  if (target !== ':memory:') mkdirSync(dirname(target), { recursive: true });
  const db = new Database(target);
  try {
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    if (target !== ':memory:') db.pragma('journal_mode = WAL');
    db.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, appliedAt TEXT NOT NULL)',
    );
    db.transaction(() => {
      for (const migration of migrations) {
        if (db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(migration.version))
          continue;
        db.exec(migration.sql);
        db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(
          migration.version,
          new Date().toISOString(),
        );
      }
    }).immediate();
    connection = db;
  } catch (error) {
    db.close();
    throw error;
  }
}
export function database(): Database.Database {
  if (!connection?.open) throw new Error('Database is not connected');
  return connection;
}
export function closeDatabase() {
  if (connection?.open) connection.close();
  connection = undefined;
}
export function databaseHealthy() {
  try {
    return database().prepare('SELECT 1 AS ok').get() !== undefined;
  } catch {
    return false;
  }
}
export function transaction<T>(fn: () => T): T {
  return database().transaction(fn).immediate();
}
