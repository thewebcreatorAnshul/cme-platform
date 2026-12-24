import { randomBytes } from 'node:crypto';
import { database, transaction } from './db.js';
export { connectDatabase, closeDatabase, databaseHealthy, transaction } from './db.js';

export const roles = [
  'ADMIN',
  'FOUNDER',
  'CO_FOUNDER',
  'INTERN_HEAD',
  'HR',
  'CORE_TEAM',
  'INTERN',
] as const;
export type Role = (typeof roles)[number];
type Row = Record<string, any>;
type Document = Row & { save(): Document; toObject(): Row };
type Definition = {
  table: string;
  fields: string[];
  booleans?: string[];
  json?: string[];
  hidden?: string[];
};
const define = (
  table: string,
  fields: string,
  booleans = '',
  json = '',
  hidden = '',
): Definition => ({
  table,
  fields: ['_id', ...fields.split(' '), 'createdAt', 'updatedAt'],
  booleans: booleans.split(' ').filter(Boolean),
  json: json.split(' ').filter(Boolean),
  hidden: hidden.split(' ').filter(Boolean),
});
const definitions = {
  user: define(
    'users',
    'name email username passwordHash role active',
    'active',
    '',
    'passwordHash',
  ),
  cohort: define('cohorts', 'name startDate endDate timezone active', 'active'),
  membership: define('memberships', 'userId cohortId active canManage', 'active canManage'),
  task: define(
    'tasks',
    'cohortId title description priority dueAt maxPoints status cohortWide createdBy',
    'cohortWide',
  ),
  assignment: define('assignments', 'taskId userId'),
  submission: define('submissions', 'taskId userId cohortId status currentVersion'),
  version: define('submission_versions', 'submissionId version text urls submittedAt', '', 'urls'),
  review: define(
    'reviews',
    'submissionId version taskId userId cohortId reviewerId decision feedback points',
  ),
  attendance: define('attendance', 'cohortId userId date status excuse markedBy'),
  announcement: define(
    'announcements',
    'cohortId title body priority cohortWide published authorId',
    'cohortWide published',
  ),
  announcementRecipient: define('announcement_recipients', 'announcementId userId'),
  session: define('sessions', 'userId refreshHash expiresAt revoked', 'revoked'),
  audit: define('audit_events', 'actorId action resourceId cohortId metadata', '', 'metadata'),
  asset: define('assets', 'ownerId publicId bytes format state'),
};
const scalar = (v: any): any =>
  v instanceof Date ? v.toISOString() : typeof v === 'boolean' ? Number(v) : v;
const quote = (name: string) => '"' + name + '"';
function field(d: Definition, key: string) {
  if (!d.fields.includes(key)) throw new Error('Unknown database field: ' + key);
  return quote(key);
}
function encode(d: Definition, key: string, value: any) {
  if (value === undefined || value === null) return null;
  if (['dueAt', 'expiresAt', 'submittedAt'].includes(key)) return new Date(value).toISOString();
  return d.json?.includes(key) ? JSON.stringify(value) : scalar(value);
}
function where(d: Definition, filter: Row = {}): { sql: string; args: any[] } {
  const parts: string[] = [],
    args: any[] = [];
  for (const [key, value] of Object.entries(filter)) {
    if (key === '$or') {
      const branches = (value as Row[]).map((v) => where(d, v));
      parts.push(branches.length ? '(' + branches.map((b) => b.sql).join(' OR ') + ')' : '0');
      for (const b of branches) args.push(...b.args);
    } else if (key === '$and') {
      const branches = (value as Row[]).map((v) => where(d, v));
      parts.push(branches.length ? '(' + branches.map((b) => b.sql).join(' AND ') + ')' : '1');
      for (const b of branches) args.push(...b.args);
    } else if (
      (d === definitions.session && key === 'usedHashes') ||
      (d === definitions.version && key === 'assets')
    ) {
      const session = key === 'usedHashes';
      parts.push(
        session
          ? 'EXISTS (SELECT 1 FROM session_used_hashes h WHERE h.sessionId = sessions._id AND h.hash = ?)'
          : 'EXISTS (SELECT 1 FROM version_assets a WHERE a.versionId = submission_versions._id AND a.assetId = ?)',
      );
      args.push(scalar(value));
    } else {
      const column = field(d, key);
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        if ('$in' in value) {
          const list = value.$in as any[];
          parts.push(list.length ? column + ' IN (' + list.map(() => '?').join(',') + ')' : '0');
          args.push(...list.map(scalar));
        } else if ('$nin' in value) {
          const list = value.$nin as any[];
          if (list.length) {
            parts.push(column + ' NOT IN (' + list.map(() => '?').join(',') + ')');
            args.push(...list.map(scalar));
          }
        } else if ('$ne' in value) {
          if (value.$ne === null || value.$ne === undefined) parts.push(column + ' IS NOT NULL');
          else {
            parts.push('(' + column + ' IS NULL OR ' + column + ' != ?)');
            args.push(scalar(value.$ne));
          }
        } else if ('$gt' in value || '$gte' in value || '$lt' in value || '$lte' in value) {
          if ('$gt' in value) {
            parts.push(column + ' > ?');
            args.push(scalar(value.$gt));
          }
          if ('$gte' in value) {
            parts.push(column + ' >= ?');
            args.push(scalar(value.$gte));
          }
          if ('$lt' in value) {
            parts.push(column + ' < ?');
            args.push(scalar(value.$lt));
          }
          if ('$lte' in value) {
            parts.push(column + ' <= ?');
            args.push(scalar(value.$lte));
          }
        } else if ('$regex' in value) {
          // Search strings are escaped by the request validator.
          parts.push('lower(' + column + ") LIKE lower(?) ESCAPE '\\'");
          const literal = String(value.$regex)
            .replace(/\\(.)/g, '$1')
            .replace(/[\\%_]/g, '\\$&');
          args.push('%' + literal + '%');
        } else throw new Error('Unsupported database filter');
      } else if (value === null || value === undefined) parts.push(column + ' IS NULL');
      else {
        parts.push(column + ' = ?');
        args.push(scalar(value));
      }
    }
  }
  return { sql: parts.length ? parts.join(' AND ') : '1', args };
}
function hydrate(d: Definition, row: Row, lean: boolean): Document {
  const result: Row = { ...row };
  for (const key of d.booleans ?? []) if (key in result) result[key] = !!result[key];
  for (const key of d.json ?? [])
    if (typeof result[key] === 'string') result[key] = JSON.parse(result[key]);
  if (d === definitions.version)
    result.assets = database()
      .prepare('SELECT assetId FROM version_assets WHERE versionId = ? ORDER BY position')
      .all(result._id)
      .map((r: any) => r.assetId);
  if (d === definitions.session)
    result.usedHashes = database()
      .prepare('SELECT hash FROM session_used_hashes WHERE sessionId = ? ORDER BY rowid')
      .all(result._id)
      .map((r: any) => r.hash);
  if (!lean) {
    Object.defineProperties(result, {
      toObject: { value: () => ({ ...result }) },
      save: {
        value: () => {
          update(d, result._id, result);
          return result;
        },
      },
    });
  }
  return result as Document;
}
function update(d: Definition, id: string, values: Row) {
  const keys = d.fields.filter(
    (k) => k !== '_id' && k !== 'createdAt' && k !== 'updatedAt' && k in values,
  );
  for (const key of ['dueAt', 'expiresAt', 'submittedAt']) {
    if (keys.includes(key) && values[key] != null)
      values[key] = new Date(values[key]).toISOString();
  }
  const now = new Date().toISOString();
  database()
    .prepare(
      'UPDATE ' +
        d.table +
        ' SET ' +
        [...keys.map((k) => field(d, k) + ' = ?'), 'updatedAt = ?'].join(',') +
        ' WHERE _id = ?',
    )
    .run(...keys.map((k) => encode(d, k, values[k])), now, id);
  values.updatedAt = now;
}
function insert(d: Definition, values: Row): Document {
  const now = new Date().toISOString();
  const data = {
    ...values,
    _id: values._id ?? randomBytes(12).toString('hex'),
    createdAt: now,
    updatedAt: now,
    ...(d === definitions.version ? { submittedAt: values.submittedAt ?? now } : {}),
  };
  const keys = d.fields.filter((k) => k in data && (data as Row)[k] !== undefined);
  database()
    .prepare(
      'INSERT INTO ' +
        d.table +
        ' (' +
        keys.map((k) => field(d, k)).join(',') +
        ') VALUES (' +
        keys.map(() => '?').join(',') +
        ')',
    )
    .run(...keys.map((k) => encode(d, k, (data as Row)[k])));
  if (d === definitions.version) {
    const stmt = database().prepare(
      'INSERT INTO version_assets(versionId,assetId,position) VALUES (?,?,?)',
    );
    (values.assets ?? []).forEach((asset: string, index: number) =>
      stmt.run(data._id, asset, index),
    );
  }
  return hydrate(
    d,
    database()
      .prepare('SELECT * FROM ' + d.table + ' WHERE _id = ?')
      .get(data._id) as Row,
    false,
  );
}
class RecordQuery<T> implements PromiseLike<T> {
  private order: Row = {};
  private offset = 0;
  private maximum = -1;
  private plain = false;
  private projection = '';
  constructor(
    private d: Definition,
    private filter: Row,
    private single: boolean,
  ) {}
  sort(order: Row) {
    this.order = order;
    return this;
  }
  skip(n: number) {
    this.offset = Math.max(0, Math.floor(n));
    return this;
  }
  limit(n: number) {
    this.maximum = Math.max(0, Math.floor(n));
    return this;
  }
  select(fields: string) {
    this.projection = fields;
    return this;
  }
  lean<U = T>(): RecordQuery<U> {
    this.plain = true;
    return this as unknown as RecordQuery<U>;
  }
  private execute(): T {
    const w = where(this.d, this.filter);
    const order = Object.entries(this.order)
      .map(([k, v]) => field(this.d, k) + (v === -1 ? ' DESC' : ' ASC'))
      .join(',');
    const rows = database()
      .prepare(
        'SELECT * FROM ' +
          this.d.table +
          ' WHERE ' +
          w.sql +
          (order ? ' ORDER BY ' + order : '') +
          ' LIMIT ? OFFSET ?',
      )
      .all(...w.args, this.single ? 1 : this.maximum, this.offset) as Row[];
    const requested = this.projection.split(/\s+/).filter(Boolean);
    const positive = requested.filter((k) => !k.startsWith('+'));
    const result = rows.map((row) => {
      if (positive.length) {
        for (const k of Object.keys(row)) if (k !== '_id' && !positive.includes(k)) delete row[k];
      }
      for (const k of this.d.hidden ?? []) if (!requested.includes('+' + k)) delete row[k];
      return hydrate(this.d, row, this.plain);
    });
    return (this.single ? (result[0] ?? null) : result) as T;
  }
  then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled, onrejected);
  }
}
class Repository {
  constructor(private d: Definition) {}
  find(filter: Row = {}) {
    return new RecordQuery<Document[]>(this.d, filter, false);
  }
  findOne(filter: Row) {
    return new RecordQuery<Document | null>(this.d, filter, true);
  }
  findById(id: string) {
    return this.findOne({ _id: id });
  }
  exists(filter: Row) {
    const w = where(this.d, filter);
    return database()
      .prepare('SELECT _id FROM ' + this.d.table + ' WHERE ' + w.sql + ' LIMIT 1')
      .get(...w.args);
  }
  countDocuments(filter: Row) {
    const w = where(this.d, filter);
    return (
      database()
        .prepare('SELECT count(*) AS n FROM ' + this.d.table + ' WHERE ' + w.sql)
        .get(...w.args) as Row
    ).n as number;
  }
  create(values: Row[], options?: unknown): Document[];
  create(values: Row): Document;
  create(values: Row | Row[], _options?: unknown): Document | Document[] {
    return transaction(() =>
      Array.isArray(values) ? values.map((v) => insert(this.d, v)) : insert(this.d, values),
    );
  }
  insertMany(values: Row[], _options?: unknown) {
    return this.create(values);
  }
  deleteMany(filter: Row, _options?: unknown) {
    const w = where(this.d, filter);
    return database()
      .prepare('DELETE FROM ' + this.d.table + ' WHERE ' + w.sql)
      .run(...w.args);
  }
  findOneAndUpdate(filter: Row, changes: Row, options: Row = {}) {
    return transaction(() => {
      const w = where(this.d, filter);
      const raw = database()
        .prepare('SELECT * FROM ' + this.d.table + ' WHERE ' + w.sql + ' LIMIT 1')
        .get(...w.args) as Row | undefined;
      if (!raw) {
        if (!options.upsert) return null;
        return insert(this.d, { ...filter, ...(changes.$set ?? changes) });
      }
      const row = hydrate(this.d, raw, false);
      const values =
        changes.$set ?? (Object.keys(changes).some((k) => k.startsWith('$')) ? {} : changes);
      Object.assign(row, values);
      for (const [key, amount] of Object.entries(changes.$inc ?? {})) row[key] += Number(amount);
      update(this.d, row._id, row);
      for (const [key, value] of Object.entries(changes.$push ?? {})) {
        if (this.d !== definitions.session || key !== 'usedHashes')
          throw new Error('Unsupported append');
        database()
          .prepare('INSERT INTO session_used_hashes(sessionId,hash) VALUES (?,?)')
          .run(row._id, value);
        row.usedHashes.push(value);
      }
      return row;
    });
  }
  findByIdAndUpdate(id: string, changes: Row, options: Row = {}) {
    return this.findOneAndUpdate({ _id: id }, changes, options);
  }
  updateOne(filter: Row, changes: Row) {
    return this.findOneAndUpdate(filter, changes);
  }
  updateMany(filter: Row, changes: Row) {
    return transaction(() => {
      const w = where(this.d, filter);
      const keys = Object.keys(changes.$set ?? {});
      if (!keys.length) throw new Error('Expected update fields');
      return database()
        .prepare(
          'UPDATE ' +
            this.d.table +
            ' SET ' +
            keys
              .map((k) => field(this.d, k) + ' = ?')
              .concat('updatedAt = ?')
              .join(',') +
            ' WHERE ' +
            w.sql,
        )
        .run(
          ...keys.map((k) => encode(this.d, k, changes.$set[k])),
          new Date().toISOString(),
          ...w.args,
        );
    });
  }
  distinct(key: string, filter: Row) {
    const w = where(this.d, filter);
    return (
      database()
        .prepare(
          'SELECT DISTINCT ' +
            field(this.d, key) +
            ' AS value FROM ' +
            this.d.table +
            ' WHERE ' +
            w.sql,
        )
        .all(...w.args) as Row[]
    ).map((r) => r.value);
  }
}
export const User = new Repository(definitions.user);
export const Cohort = new Repository(definitions.cohort);
export const Membership = new Repository(definitions.membership);
export const Task = new Repository(definitions.task);
export const Assignment = new Repository(definitions.assignment);
export const Submission = new Repository(definitions.submission);
export const SubmissionVersion = new Repository(definitions.version);
export const Review = new Repository(definitions.review);
export const Attendance = new Repository(definitions.attendance);
export const Announcement = new Repository(definitions.announcement);
export const AnnouncementRecipient = new Repository(definitions.announcementRecipient);
export const Session = new Repository(definitions.session);
export const AuditEvent = new Repository(definitions.audit);
export const Asset = new Repository(definitions.asset);
