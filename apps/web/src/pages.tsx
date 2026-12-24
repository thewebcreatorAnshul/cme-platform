import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Plus,
  Pencil,
  ListChecks,
  Trophy,
  CalendarDays,
  Megaphone,
  Layers3,
  Clock,
  ClipboardCheck,
  Upload,
  Download,
  Archive,
  Eye,
  EyeOff,
  Trash2,
  Users as UsersIcon,
} from 'lucide-react';
import { api, can, greetingName, roleLabel, uploadFile, type Entity, type Role } from './api';
import { useAuth } from './auth';
import { useCohort, NoCohort } from './layout';
import { MemberSelector, type SelectableMember } from './member-selector';
import {
  Badge,
  Dialog,
  Empty,
  Feedback,
  Field,
  Form,
  Heading,
  Loading,
  Pagination,
  Panel,
  StatCard,
  Table,
  dateLabel,
  useAction,
  useData,
} from './components';

const roles: Role[] = [
  'FOUNDER',
  'ADMIN',
  'CO_FOUNDER',
  'INTERN_HEAD',
  'HR',
  'CORE_TEAM',
  'INTERN',
];
const regularListRoles: Role[] = [
  'FOUNDER',
  'CO_FOUNDER',
  'INTERN_HEAD',
  'HR',
  'CORE_TEAM',
  'INTERN',
];
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const localToday = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const GLOBAL_COHORT_ROLES: Role[] = ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'HR'];
function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
function PasswordField({
  label,
  name,
  required = false,
  autoComplete,
  minLength,
  hint,
}: {
  label: string;
  name: string;
  required?: boolean;
  autoComplete?: string;
  minLength?: number;
  hint?: string;
}) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-wrap">
        <input
          id={id}
          name={name}
          type={show ? 'text' : 'password'}
          required={required}
          autoComplete={autoComplete}
          minLength={minLength}
        />
        <button
          type="button"
          className="password-toggle icon-btn"
          aria-label={show ? 'Hide password' : 'Show password'}
          aria-pressed={show}
          onClick={() => setShow((prev) => !prev)}
        >
          {show ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>
      </div>
      {hint && <small className="field-hint">{hint}</small>}
    </div>
  );
}
const AUDIT_META_LABELS: Record<string, string> = {
  decision: 'Decision',
  points: 'Points',
  version: 'Version',
  role: 'Role',
  fields: 'Updated fields',
  active: 'Active',
  canManage: 'Manager access',
  date: 'Date',
  status: 'Status',
  excuse: 'Excuse reason',
  priority: 'Priority',
  cohortWide: 'Entire cohort',
  count: 'Members',
  method: 'Method',
  bytes: 'File size',
  format: 'Format',
};
function formatAuditValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (key === 'bytes' && typeof value === 'number') {
    if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(2)} MB`;
    if (value >= 1024) return `${Math.round(value / 1024)} KB`;
    return `${value} B`;
  }
  if (Array.isArray(value)) {
    return value.length ? value.map((v) => String(v)).join(', ') : 'None';
  }
  if (typeof value === 'object') {
    try {
      return Object.entries(value as Record<string, unknown>)
        .map(([k, v]) => `${roleLabel(k)}: ${String(v)}`)
        .join(', ');
    } catch {
      return '—';
    }
  }
  if ((key === 'role' || key === 'decision' || key === 'status') && typeof value === 'string') {
    return roleLabel(value);
  }
  return String(value);
}
function AuditMetadata({ raw }: { raw: unknown }) {
  if (raw === null || raw === undefined || raw === '') return <span className="muted">—</span>;
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return <span className="audit-meta-plain">{raw}</span>;
    }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return <span className="audit-meta-plain">{formatAuditValue('', parsed)}</span>;
  }
  const entries = Object.entries(parsed as Record<string, unknown>).filter(
    ([, v]) => v !== undefined,
  );
  if (!entries.length) return <span className="muted">—</span>;
  return (
    <dl className="audit-meta">
      {entries.map(([key, value]) => (
        <div className="audit-meta-row" key={key}>
          <dt>{AUDIT_META_LABELS[key] ?? roleLabel(key.replace(/([a-z])([A-Z])/g, '$1_$2'))}</dt>
          <dd>{formatAuditValue(key, value)}</dd>
        </div>
      ))}
    </dl>
  );
}
const btn = (label: string, fn: () => void) => (
  <button className="secondary" onClick={fn}>
    <Plus size={16} />
    {label}
  </button>
);
const link = (to: string, label: string) => (
  <Link className="text-link" to={to}>
    {label} <ArrowRight size={15} />
  </Link>
);
function SelectField({
  label,
  name,
  options,
  value,
  required = true,
}: {
  label: string;
  name: string;
  options: Array<[string, string]>;
  value?: string;
  required?: boolean;
}) {
  return (
    <Field label={label} name={name}>
      <select name={name} defaultValue={value ?? ''} required={required}>
        {!value && <option value="">Select…</option>}
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </Field>
  );
}
function Editor({
  title,
  close,
  path,
  method = 'POST',
  build,
  children,
}: {
  title: string;
  close: () => void;
  path: string | ((f: FormData) => string);
  method?: string;
  build: (f: FormData) => unknown;
  children: ReactNode;
}) {
  const action = useAction();
  const [error, setError] = useState<unknown>(null);
  async function save(f: FormData) {
    try {
      setError(null);
      await action.mutateAsync({
        path: typeof path === 'function' ? path(f) : path,
        method,
        body: build(f),
      });
      close();
    } catch (e) {
      setError(e);
    }
  }
  return (
    <Dialog title={title} close={close}>
      <Form onSubmit={save} pending={action.isPending} error={error}>
        {children}
      </Form>
    </Dialog>
  );
}
function QueryState({
  loading,
  error,
  children,
}: {
  loading: boolean;
  error: unknown;
  children: ReactNode;
}) {
  return loading ? <Loading /> : error ? <Feedback error={error} /> : <>{children}</>;
}
function NeedCohort({ children }: { children: ReactNode }) {
  const c = useCohort();
  return c.loading ? <Loading /> : !c.cohortId ? <NoCohort /> : <>{children}</>;
}
function TaskList({ items }: { items: Entity[] }) {
  return items.length ? (
    <div className="item-list">
      {items.map((t) => (
        <Link className="list-item" key={t._id} to={'/tasks/' + t._id}>
          <div className="list-icon" aria-hidden="true">
            <ListChecks size={18} />
          </div>
          <div className="list-main">
            <b>{t.title}</b>
            <small>
              {roleLabel(t.priority)} priority · {t.dueAt ? 'Due ' + dateLabel(t.dueAt) : 'No deadline'}
            </small>
          </div>
          <Badge value={t.status} />
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      ))}
    </div>
  ) : (
    <Empty icon={<ListChecks size={24} />}>No upcoming tasks right now.</Empty>
  );
}
function roleDashboardSubtitle(role?: Role, canManageAny?: boolean) {
  switch (role) {
    case 'FOUNDER':
      return 'Full platform control across cohorts, accounts, assignments, reviews, and attendance.';
    case 'ADMIN':
      return 'System operations overview across cohorts, accounts, reviews, and attendance.';
    case 'CO_FOUNDER':
      return 'Coordinate cohort progress, tasks, pending reviews, and announcements.';
    case 'HR':
      return 'Oversee people operations, submission reviews, announcements, and your attendance.';
    case 'INTERN_HEAD':
      return 'Guide interns, manage cohort assignments, review submissions, and track progress.';
    case 'CORE_TEAM':
      return canManageAny
        ? 'Manage assigned cohorts, tasks, reviews, announcements, and your attendance.'
        : 'Track your assigned tasks, announcements, and attendance history.';
    default:
      return 'Track your assignments, submissions, attendance, and progress.';
  }
}
export function Dashboard() {
  const { user } = useAuth();
  const { cohortId, cohorts, canManageAny, loading: cohortLoading } = useCohort();
  const isIntern = user?.role === 'INTERN';
  const isAttendanceMgr = !!user && can(user.role, 'attendance');
  const activeCohort = cohorts.find((c) => c._id === cohortId);
  const canReview = !!user && can(user.role, 'review', canManageAny);
  const canUsers = !!user && can(user.role, 'users');
  const canCohorts = !!user && can(user.role, 'cohorts');
  const canTasks = !!user && can(user.role, 'tasks', canManageAny);
  const q = useData<any>('/dashboard' + (cohortId ? '?cohortId=' + encodeURIComponent(cohortId) : ''));
  const d = q.data;
  const pending = d?.submissions?.filter((s: Entity) => s.status === 'SUBMITTED').length ?? 0;
  const attendanceCounts = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].map((status) => ({
    status,
    count: d?.attendance?.filter((a: Entity) => a.status === status).length ?? 0,
  }));
  const upcomingTasks = (d?.tasks ?? []).slice(0, 6);
  const announcements = d?.announcements ?? [];
  const activity = d?.activity ?? [];
  const showCohortOnboarding = !cohortLoading && !cohortId;

  return (
    <>
      <Heading
        eyebrow={user ? roleLabel(user.role) : 'CME WORKSPACE'}
        title={`Welcome, ${greetingName(user)}`}
        sub={roleDashboardSubtitle(user?.role, canManageAny)}
        action={
          activeCohort ? (
            <div className="dashboard-context-pill" aria-label="Selected cohort">
              <Layers3 size={14} aria-hidden="true" />
              <span>{activeCohort.name}</span>
            </div>
          ) : undefined
        }
      />

      {showCohortOnboarding && (
        <Panel title="Get started with a cohort">
          <Empty
            icon={<Layers3 size={24} />}
            action={
              canCohorts ? (
                <Link className="primary" to="/cohorts">
                  Manage cohorts
                </Link>
              ) : undefined
            }
          >
            {canCohorts
              ? 'No active cohort is configured yet. Create or activate a cohort to organize tasks, attendance, and reviews.'
              : 'You are not assigned to an active cohort yet. Contact a CME administrator to be added.'}
          </Empty>
        </Panel>
      )}

      <QueryState loading={q.isLoading} error={q.error}>
        <div className="stats-grid">
          <StatCard
            label="Published tasks"
            value={d?.taskCount ?? 0}
            description={isIntern || !canTasks ? 'Assigned to you or cohort-wide' : 'Active in selected scope'}
            icon={<ListChecks size={19} />}
            to="/tasks"
          />
          {isIntern ? (
            <>
              <StatCard
                label="Pending submissions"
                value={pending}
                description="Awaiting reviewer feedback"
                icon={<ClipboardCheck size={19} />}
                to="/submissions"
              />
              <StatCard
                label="Approved points"
                value={d?.points ?? 0}
                description="Earned from approved reviews"
                icon={<Trophy size={19} />}
                to="/leaderboard"
              />
              <StatCard
                label="Attendance records"
                value={d?.attendance?.length ?? 0}
                description="Recorded sessions"
                icon={<CalendarDays size={19} />}
                to="/attendance"
              />
            </>
          ) : (
            <>
              <StatCard
                label="Pending reviews"
                value={d?.management?.pending ?? 0}
                description="Submissions awaiting decision"
                icon={<ClipboardCheck size={19} />}
                to={canReview ? '/reviews' : undefined}
              />
              <StatCard
                label="Active interns"
                value={d?.management?.interns ?? 0}
                description={canUsers ? 'Manage workspace accounts' : 'Across permitted cohorts'}
                icon={<UsersIcon size={19} />}
                to={canUsers ? '/users' : undefined}
              />
              <StatCard
                label={isAttendanceMgr ? 'Attendance records' : 'My attendance'}
                value={isAttendanceMgr ? (d?.management?.marked ?? 0) : (d?.attendance?.length ?? 0)}
                description={isAttendanceMgr ? 'Total logged entries' : 'Your recorded sessions'}
                icon={<CalendarDays size={19} />}
                to="/attendance"
              />
            </>
          )}
        </div>

        {d?.management && (
          <Panel
            title={
              user?.role === 'FOUNDER'
                ? 'Platform overview'
                : user?.role === 'ADMIN'
                  ? 'Operations overview'
                  : 'Cohort overview'
            }
            action={
              <div className="actions">
                {canCohorts && link('/cohorts', 'Manage cohorts')}
                {canUsers && link('/users', 'Manage users')}
              </div>
            }
          >
            <div className="mini-stats">
              {typeof d.management.activeCohorts === 'number' && (
                <span>
                  <b>{d.management.activeCohorts}</b> active cohorts
                </span>
              )}
              <span>
                <b>{d.management.users}</b> active accounts
              </span>
              <span>
                <b>{d.management.interns}</b> active interns
              </span>
              <span>
                <b>{d.management.pending}</b> pending reviews
              </span>
              {isAttendanceMgr && (
                <span>
                  <b>{d.management.marked}</b> attendance records
                </span>
              )}
            </div>
          </Panel>
        )}

        {(isIntern || !isAttendanceMgr) && (
          <Panel
            title="My attendance summary"
            action={link('/attendance', 'View history')}
          >
            <div className="attendance-summary-grid">
              {attendanceCounts.map(({ status, count }) => (
                <div className="attendance-stat" key={status}>
                  <Badge value={status} />
                  <strong>{count}</strong>
                </div>
              ))}
            </div>
          </Panel>
        )}

        <div className="dashboard-grid">
          <Panel title="Upcoming tasks" action={link('/tasks', 'View tasks')}>
            <TaskList items={upcomingTasks} />
          </Panel>

          <Panel title="Recent announcements" action={link('/announcements', 'View all')}>
            {announcements.length ? (
              <div className="item-list">
                {announcements.map((a: Entity) => (
                  <article className="notice-item" key={a._id}>
                    <div className="notice-head">
                      <Badge value={a.priority || 'NORMAL'} label={roleLabel(a.priority || 'NORMAL')} />
                      <small>
                        {dateLabel(a.createdAt)}
                        {a.authorName ? ` · ${a.authorName}` : ''}
                      </small>
                    </div>
                    <b>{a.title}</b>
                    <p>{a.body}</p>
                  </article>
                ))}
              </div>
            ) : (
              <Empty icon={<Megaphone size={24} />}>No announcements yet.</Empty>
            )}
          </Panel>
        </div>

        {d?.management && (
          <Panel
            title="Recent activity"
            action={user && can(user.role, 'audit', canManageAny) ? link('/audit', 'View audit log') : undefined}
          >
            {activity.length ? (
              <Table
                headers={[
                  'Action',
                  ...(activity.some((a: Entity) => a.actor) ? ['Actor'] : []),
                  ...(activity.some((a: Entity) => a.cohort) ? ['Cohort'] : []),
                  'Date',
                ]}
                rows={activity.map((a: Entity) => [
                  roleLabel(a.action),
                  ...(activity.some((item: Entity) => item.actor)
                    ? [a.actor ? a.actor + (a.actorRole ? ` (${roleLabel(a.actorRole)})` : '') : '—']
                    : []),
                  ...(activity.some((item: Entity) => item.cohort) ? [a.cohort ?? '—'] : []),
                  dateLabel(a.createdAt),
                ])}
              />
            ) : (
              <Empty icon={<Clock size={24} />}>No recent activity recorded yet.</Empty>
            )}
          </Panel>
        )}
      </QueryState>
    </>
  );
}
export function Tasks() {
  const { user } = useAuth();
  const { cohortId, cohorts, canManage } = useCohort();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({
    cohortId,
    page: String(page),
    limit: '30',
    ...(status ? { status } : {}),
  });
  const q = useData<any>(cohortId ? '/tasks?' + params : null);
  const [edit, setEdit] = useState<Entity | true | null>(null);
  const [archive, setArchive] = useState<Entity | null>(null);
  const manage = !!user && can(user.role, 'tasks', canManage);
  return (
    <>
      <Heading
        title={manage ? 'Task management' : 'My tasks'}
        sub="Track assignments, deadlines and published work."
        action={manage && cohortId ? btn('Create task', () => setEdit(true)) : undefined}
      />
      <NeedCohort>
        {manage && (
          <div className="filters">
            <select
              aria-label="Filter task status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>
        )}
        <QueryState loading={q.isLoading} error={q.error}>
          <Panel title="Tasks">
            <Table
              headers={
                manage
                  ? ['Task', 'Priority', 'Audience', 'Deadline', 'Points', 'Status', '']
                  : ['Task', 'Priority', 'Deadline', 'Points', 'Status', '']
              }
              rows={(q.data?.items ?? []).map((t: Entity) => [
                <Link className="table-link" to={'/tasks/' + t._id}>
                  {t.title}
                </Link>,
                <Badge value={t.priority} />,
                ...(manage
                  ? [
                      t.cohortWide
                        ? 'Entire cohort'
                        : `${t.assignedCount ?? 0} selected`,
                    ]
                  : []),
                dateLabel(t.dueAt),
                t.maxPoints,
                <Badge value={t.status} />,
                manage ? (
                  <div className="actions">
                    <button
                      className="icon-btn"
                      aria-label={`Edit ${t.title}`}
                      onClick={() => setEdit(t)}
                    >
                      <Pencil size={16} />
                    </button>
                    {t.status !== 'ARCHIVED' && (
                      <button
                        className="icon-btn"
                        aria-label={`Archive ${t.title}`}
                        onClick={() => setArchive(t)}
                      >
                        <Archive size={16} />
                      </button>
                    )}
                  </div>
                ) : (
                  link('/tasks/' + t._id, 'Open')
                ),
              ])}
            />
            <Pagination page={page} total={q.data?.total ?? 0} limit={30} onPageChange={setPage} />
          </Panel>
        </QueryState>
      </NeedCohort>
      {edit && (
        <TaskEditor
          task={edit === true ? undefined : edit}
          cohortId={cohortId}
          cohortName={cohorts.find((c) => c._id === cohortId)?.name ?? ''}
          close={() => setEdit(null)}
        />
      )}
      {archive && (
        <Editor
          title="Archive task"
          path={'/tasks/' + archive._id}
          method="DELETE"
          build={() => ({})}
          close={() => setArchive(null)}
        >
          <p>Archive “{archive.title}”? Existing submissions will be preserved.</p>
        </Editor>
      )}
    </>
  );
}
function TaskEditor({
  task,
  cohortId,
  cohortName,
  close,
}: {
  task?: Entity;
  cohortId: string;
  cohortName: string;
  close: () => void;
}) {
  const action = useAction();
  const [cohortWide, setCohortWide] = useState<boolean>(!!task?.cohortWide);
  const [selectedIds, setSelectedIds] = useState<string[]>(
    Array.isArray(task?.assignedUserIds) ? task.assignedUserIds.map(String) : [],
  );
  const [initializedAssignees, setInitializedAssignees] = useState<boolean>(
    !task || Array.isArray(task.assignedUserIds),
  );
  const [error, setError] = useState<unknown>(null);

  const members = useData<SelectableMember[]>('/cohorts/' + cohortId + '/members');
  const taskDetail = useData<Entity>(
    task && !Array.isArray(task.assignedUserIds) ? '/tasks/' + task._id : null,
  );

  useEffect(() => {
    if (!initializedAssignees && Array.isArray(taskDetail.data?.assignedUserIds)) {
      setSelectedIds(taskDetail.data.assignedUserIds.map(String));
      setInitializedAssignees(true);
    }
  }, [initializedAssignees, taskDetail.data]);

  async function save(f: FormData) {
    try {
      setError(null);
      await action.mutateAsync({
        path: task ? '/tasks/' + task._id : '/tasks',
        method: task ? 'PATCH' : 'POST',
        body: {
          ...(task ? {} : { cohortId }),
          title: str(f, 'title'),
          description: str(f, 'description'),
          priority: str(f, 'priority'),
          maxPoints: Number(str(f, 'maxPoints')),
          dueAt: str(f, 'dueAt') ? new Date(str(f, 'dueAt')).toISOString() : null,
          status: str(f, 'status'),
          cohortWide,
          ...(cohortWide ? { assignedUserIds: [] } : { assignedUserIds: selectedIds }),
        },
      });
      close();
    } catch (e) {
      setError(e);
    }
  }

  return (
    <Dialog title={task ? 'Edit task' : 'Create task'} close={close}>
      <Form onSubmit={save} pending={action.isPending} error={error}>
        <p className="muted">Cohort · {cohortName}</p>
        <Field label="Title" name="title" required value={task?.title} />
        <Field label="Description" name="description" type="textarea" value={task?.description} />
        <div className="form-grid">
          <SelectField
            label="Priority"
            name="priority"
            value={task?.priority ?? 'MEDIUM'}
            options={['LOW', 'MEDIUM', 'HIGH'].map((x) => [x, x])}
          />
          <Field label="Maximum points" name="maxPoints">
            <input
              name="maxPoints"
              type="number"
              min={0}
              max={10000}
              step={1}
              defaultValue={task?.maxPoints ?? 10}
              required
            />
          </Field>
        </div>
        <Field
          label="Deadline"
          name="dueAt"
          type="datetime-local"
          value={
            task?.dueAt
              ? new Date(new Date(task.dueAt).getTime() - new Date().getTimezoneOffset() * 60000)
                  .toISOString()
                  .slice(0, 16)
              : ''
          }
        />
        <SelectField
          label="Status"
          name="status"
          value={task?.status ?? 'DRAFT'}
          options={['DRAFT', 'PUBLISHED', 'ARCHIVED'].map((x) => [x, x])}
        />
        <label className="check">
          <input
            type="checkbox"
            name="cohortWide"
            checked={cohortWide}
            onChange={(e) => setCohortWide(e.target.checked)}
          />{' '}
          Publish to the entire cohort
        </label>
        {!cohortWide && (
          <QueryState
            loading={members.isLoading || (!!task && !initializedAssignees && taskDetail.isLoading)}
            error={members.error ?? taskDetail.error}
          >
            <MemberSelector
              label="Assign specific members"
              members={members.data ?? []}
              selectedIds={selectedIds}
              onChange={setSelectedIds}
              excludeAdmin
              emptyMessage="No active members in this cohort yet."
            />
          </QueryState>
        )}
      </Form>
    </Dialog>
  );
}
export function TaskDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { cohorts } = useCohort();
  const q = useData<Entity>('/tasks/' + id);
  const [assign, setAssign] = useState(false);
  const [edit, setEdit] = useState(false);
  const t = q.data;
  const taskCohortManage = !!cohorts.find((c) => c._id === t?.cohortId)?.canManage;
  const manage = !!user && can(user.role, 'tasks', taskCohortManage);
  const assignedCount = Array.isArray(t?.assignedUserIds) ? t.assignedUserIds.length : 0;
  return (
    <>
      <Heading title={t?.title ?? 'Task details'} sub="Task information and assignment settings." />
      <QueryState loading={q.isLoading} error={q.error}>
        {t && (
          <>
            <Panel title="Task details">
              <div className="panel-body">
                <div className="actions">
                  <Badge value={t.status} />
                  <Badge value={t.priority} />
                </div>
                <p className="description">{t.description || 'No description provided.'}</p>
                <div className="detail-line">
                  <Clock size={17} /> {dateLabel(t.dueAt)} · {t.maxPoints} maximum points
                </div>
                <p className="muted">
                  {t.cohortWide
                    ? 'Published to the entire cohort'
                    : manage
                      ? `Assigned to ${assignedCount} selected member${assignedCount === 1 ? '' : 's'}`
                      : 'Assigned to you'}
                </p>
                <div className="actions">
                  {user?.role === 'INTERN' &&
                    (t.mySubmission ? (
                      link('/submissions/' + t.mySubmission._id, 'View submission')
                    ) : (
                      <Link className="primary" to={'/tasks/' + id + '/submit'}>
                        <Upload size={16} /> Submit work
                      </Link>
                    ))}
                  {manage && (
                    <>
                      <button className="secondary" onClick={() => setEdit(true)}>
                        <Pencil size={16} /> Edit task
                      </button>
                      {t.status !== 'ARCHIVED' && btn('Assign members', () => setAssign(true))}
                    </>
                  )}
                </div>
              </div>
            </Panel>
            {edit && (
              <TaskEditor
                task={t}
                cohortId={t.cohortId}
                cohortName={cohorts.find((c) => c._id === t.cohortId)?.name ?? 'Cohort'}
                close={() => setEdit(false)}
              />
            )}
            {assign && <AssignmentEditor task={t} close={() => setAssign(false)} />}
          </>
        )}
      </QueryState>
    </>
  );
}
function AssignmentEditor({ task, close }: { task: Entity; close: () => void }) {
  const members = useData<SelectableMember[]>('/cohorts/' + task.cohortId + '/members');
  const [selectedIds, setSelectedIds] = useState<string[]>(
    Array.isArray(task.assignedUserIds) ? task.assignedUserIds.map(String) : [],
  );
  const action = useAction();
  const [error, setError] = useState<unknown>(null);

  async function save() {
    try {
      setError(null);
      await action.mutateAsync({
        path: '/tasks/' + task._id + '/assignments',
        method: 'PUT',
        body: { userIds: selectedIds },
      });
      close();
    } catch (e) {
      setError(e);
    }
  }

  return (
    <Dialog title="Assign members" close={close}>
      <Form onSubmit={save} pending={action.isPending} error={error} button="Save assignments">
        <QueryState loading={members.isLoading} error={members.error}>
          <p className="muted">
            Select active cohort members individually or by role. Non-selected members cannot view
            restricted tasks.
          </p>
          <MemberSelector
            label="Task assignees"
            members={members.data ?? []}
            selectedIds={selectedIds}
            onChange={setSelectedIds}
            excludeAdmin
            emptyMessage="No active members in this cohort."
          />
        </QueryState>
      </Form>
    </Dialog>
  );
}
function fileKey(file: File) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}
function WorkForm({
  onSubmit,
  pending,
  error,
  button,
  initialText = '',
  initialUrls = [''],
}: {
  onSubmit: (payload: { text: string; urls: string[]; assets: string[] }) => Promise<void>;
  pending: boolean;
  error: unknown;
  button: string;
  initialText?: string;
  initialUrls?: string[];
}) {
  const [text, setText] = useState(initialText);
  const [urls, setUrls] = useState<string[]>(initialUrls.length ? initialUrls : ['']);
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [localError, setLocalError] = useState<unknown>(null);
  const submittingRef = useRef(false);
  // Reuse already-uploaded asset IDs if a later file fails, avoiding duplicate uploads on retry.
  const uploadedAssetsRef = useRef<Map<string, string>>(new Map());
  const busy = uploading || pending;

  async function handle(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || busy) return;
    setLocalError(null);

    try {
      if (files.length > 5) throw new Error('Select up to 5 attachments.');
      for (const file of files) {
        const format = file.name.split('.').pop()?.toLowerCase();
        if (
          !format ||
          !['pdf', 'png', 'jpg', 'jpeg'].includes(format) ||
          file.size > 10 * 1024 * 1024
        ) {
          throw new Error('Each attachment must be a PDF, PNG or JPEG up to 10 MB.');
        }
      }
      const cleanUrls = urls.map((u) => u.trim()).filter(Boolean);
      if (cleanUrls.length > 10) throw new Error('Add up to 10 URLs.');
      if (!text.trim() && !cleanUrls.length && !files.length) {
        throw new Error('Provide text, a link or an attachment.');
      }

      submittingRef.current = true;
      const assets: string[] = [];
      let uploadedNow = 0;

      if (files.length > 0) {
        setUploading(true);
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          if (!file.size) continue;
          const key = fileKey(file);
          const cached = uploadedAssetsRef.current.get(key);
          if (cached) {
            assets.push(cached);
            continue;
          }
          setUploadStatus(`Uploading attachment ${i + 1} of ${files.length}…`);
          try {
            const assetId = await uploadFile(file);
            uploadedAssetsRef.current.set(key, assetId);
            uploadedNow++;
            assets.push(assetId);
          } catch (uploadErr) {
            const baseMsg =
              uploadErr instanceof Error ? uploadErr.message : 'Attachment upload failed.';
            const suffix =
              assets.length > 0 || uploadedNow > 0
                ? ' Previously uploaded attachments are preserved—remove the failed file or retry to finish submitting.'
                : '';
            throw new Error(baseMsg + suffix);
          }
        }
        setUploadStatus('Finalizing submission…');
      }

      setUploading(false);
      await onSubmit({ text: text.trim(), urls: cleanUrls, assets });
    } catch (err) {
      setLocalError(err);
    } finally {
      setUploading(false);
      setUploadStatus('');
      submittingRef.current = false;
    }
  }

  return (
    <form onSubmit={handle} className="form-stack">
      <label className="field">
        <span>Work summary</span>
        <textarea
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          rows={4}
        />
      </label>
      <div className="form-stack">
        <div className="actions">
          <span className="field" style={{ flex: 1 }}>
            <span>Project URLs (up to 10)</span>
          </span>
          {urls.length < 10 && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setUrls((prev) => [...prev, ''])}
            >
              <Plus size={14} /> Add URL
            </button>
          )}
        </div>
        {urls.map((u, idx) => (
          <div className="actions" key={idx}>
            <input
              type="url"
              aria-label={`Project URL ${idx + 1}`}
              placeholder="https://..."
              value={u}
              disabled={busy}
              onChange={(e) =>
                setUrls((prev) => prev.map((item, i) => (i === idx ? e.target.value : item)))
              }
            />
            {urls.length > 1 && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setUrls((prev) => prev.filter((_, i) => i !== idx))}
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>
      <label className="field">
        <span>Attachments (up to 5 · PDF, PNG or JPEG, up to 10 MB each)</span>
        <input
          type="file"
          multiple
          disabled={busy}
          accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          onChange={(e) => {
            const next = Array.from(e.target.files ?? []);
            setFiles(next);
            setLocalError(null);
          }}
        />
      </label>
      {files.length > 0 && (
        <ul className="selected-files" aria-label="Selected attachments">
          {files.map((f, idx) => {
            const uploaded = uploadedAssetsRef.current.has(fileKey(f));
            return (
              <li key={fileKey(f) + '-' + idx}>
                <span>
                  {f.name} <small>({Math.max(1, Math.round(f.size / 1024))} KB)</small>
                  {uploaded && <Badge value="READY" label="Uploaded" />}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={busy}
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {uploading && uploadStatus && (
        <div className="feedback info" role="status" aria-live="polite">
          <Clock size={16} aria-hidden="true" />
          <span>{uploadStatus}</span>
        </div>
      )}
      <p className="muted">
        Attachments require Cloudinary configuration. Text and links work independently.
      </p>
      <Feedback error={localError ?? error} />
      <button className="primary" type="submit" disabled={busy}>
        {uploading ? uploadStatus || 'Uploading…' : pending ? 'Submitting…' : button}
      </button>
    </form>
  );
}
export function SubmitWork() {
  const { id } = useParams();
  const { user } = useAuth();
  const q = useData<Entity>('/tasks/' + id);
  const nav = useNavigate();
  const action = useAction();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(payload: { text: string; urls: string[]; assets: string[] }) {
    try {
      setError(null);
      setBusy(true);
      await action.mutateAsync({
        path: '/tasks/' + id + '/submission',
        method: 'POST',
        body: payload,
      });
      nav('/submissions');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  const task = q.data;
  return (
    <>
      <Heading title="Submit work" sub={task?.title ?? 'Task submission'} />
      <QueryState loading={q.isLoading} error={q.error}>
        <Panel title="Submission">
          <div className="panel-body">
            {user?.role !== 'INTERN' ? (
              <div className="form-stack">
                <p>Only intern accounts can submit work for tasks.</p>
                {link('/tasks/' + id, 'Return to task')}
              </div>
            ) : task?.mySubmission ? (
              <div className="form-stack">
                <p>You have already submitted work for this task.</p>
                {link('/submissions/' + task.mySubmission._id, 'View submission')}
              </div>
            ) : task && task.status !== 'PUBLISHED' ? (
              <div className="form-stack">
                <p>This task is not published for submissions.</p>
                {link('/tasks/' + id, 'Return to task')}
              </div>
            ) : (
              <WorkForm onSubmit={submit} pending={busy} error={error} button="Submit work" />
            )}
          </div>
        </Panel>
      </QueryState>
    </>
  );
}
export function Submissions() {
  const q = useData<Entity[]>('/me/submissions');
  return (
    <>
      <Heading title="My submissions" sub="View your work, submission history, review decisions and feedback." />
      <QueryState loading={q.isLoading} error={q.error}>
        <Panel title="Submission history">
          <Table
            headers={['Task', 'Version', 'Status', 'Points', 'Updated', 'Feedback', '']}
            rows={(q.data ?? []).map((s) => {
              const latest = s.reviews?.[0];
              const approvedPoints = latest?.decision === 'APPROVED' ? latest.points : '—';
              return [
                s.task?.title ?? 'Task',
                `v${s.currentVersion ?? 1}`,
                <Badge value={s.status} />,
                approvedPoints,
                dateLabel(s.updatedAt),
                s.status === 'SUBMITTED'
                  ? s.currentVersion > 1
                    ? 'Awaiting review (revised)'
                    : 'Awaiting review'
                  : latest?.feedback
                    ? latest.reviewerName
                      ? `${latest.feedback} — ${latest.reviewerName}`
                      : latest.feedback
                    : 'Awaiting review',
                link('/submissions/' + s._id, 'Details'),
              ];
            })}
          />
        </Panel>
      </QueryState>
    </>
  );
}
export function Reviews() {
  const { cohortId, cohorts } = useCohort();
  const [status, setStatus] = useState<'SUBMITTED' | 'APPROVED' | 'REVISION' | 'REJECTED' | ''>(
    'SUBMITTED',
  );
  const [scopeCohort, setScopeCohort] = useState(false);
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({
    page: String(page),
    limit: '30',
    ...(status ? { status } : {}),
    ...(scopeCohort && cohortId ? { cohortId } : {}),
  });
  const q = useData<any>('/submissions?' + params);
  const cohortName = cohorts.find((c) => c._id === cohortId)?.name;
  return (
    <>
      <Heading
        title="Review queue & submission history"
        sub="Review pending submissions and inspect submission history within your permitted cohorts."
      />
      <div className="filters">
        <select
          aria-label="Filter submission status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as any);
            setPage(1);
          }}
        >
          <option value="SUBMITTED">Awaiting review</option>
          <option value="APPROVED">Approved</option>
          <option value="REVISION">Revision requested</option>
          <option value="REJECTED">Rejected</option>
          <option value="">All statuses</option>
        </select>
        {cohortId && (
          <select
            aria-label="Filter cohort scope"
            value={scopeCohort ? 'cohort' : 'all'}
            onChange={(e) => {
              setScopeCohort(e.target.value === 'cohort');
              setPage(1);
            }}
          >
            <option value="all">All permitted cohorts</option>
            <option value="cohort">Selected cohort · {cohortName}</option>
          </select>
        )}
      </div>
      <QueryState loading={q.isLoading} error={q.error}>
        <Panel title={status === 'SUBMITTED' ? 'Awaiting review' : 'Submission history'}>
          <Table
            headers={['Intern', 'Task', 'Version', 'Updated', 'Status', 'Reviewer', 'Points', '']}
            rows={(q.data?.items ?? []).map((s: Entity) => [
              s.user ?? 'Intern',
              s.task?.title ?? 'Task',
              `v${s.currentVersion ?? 1}`,
              dateLabel(s.updatedAt),
              <Badge value={s.status} />,
              s.latestReview?.reviewerName ?? '—',
              s.latestReview?.decision === 'APPROVED' ? s.latestReview.points : '—',
              link('/submissions/' + s._id, s.status === 'SUBMITTED' ? 'Review' : 'Details'),
            ])}
          />
          <Pagination page={page} total={q.data?.total ?? 0} limit={30} onPageChange={setPage} />
        </Panel>
      </QueryState>
    </>
  );
}
export function SubmissionDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { cohorts } = useCohort();
  const q = useData<Entity>('/submissions/' + id);
  const action = useAction();
  const [pageError, setPageError] = useState<unknown>(null);
  const [reviewError, setReviewError] = useState<unknown>(null);
  const [revisionError, setRevisionError] = useState<unknown>(null);
  const [success, setSuccess] = useState(false);
  const [revision, setRevision] = useState(false);
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState('');
  const [points, setPoints] = useState('0');
  const [confirmReview, setConfirmReview] = useState<{
    decision: string;
    feedback: string;
    points: number;
  } | null>(null);
  const s = q.data;
  const submissionCohortManage = !!cohorts.find((c) => c._id === s?.cohortId)?.canManage;
  const manage =
    !!user && can(user.role, 'review', submissionCohortManage) && s?.userId !== user.id;
  const canAwardPoints = !!user && can(user.role, 'points');
  const latestVersion = s?.versions?.[s.versions.length - 1];
  async function commitReview(payload: { decision: string; feedback: string; points: number }) {
    try {
      setReviewError(null);
      setSuccess(false);
      await action.mutateAsync({
        path: '/submissions/' + id + '/reviews',
        method: 'POST',
        body: payload,
      });
      setConfirmReview(null);
      setDecision('');
      setPoints('0');
      setSuccess(true);
    } catch (e) {
      setConfirmReview(null);
      setReviewError(e);
    }
  }
  async function review(f: FormData) {
    const payload = {
      decision,
      feedback: str(f, 'feedback'),
      points: decision === 'APPROVED' && canAwardPoints ? Number(points || 0) : 0,
    };
    if (decision === 'APPROVED' || decision === 'REJECTED') {
      setConfirmReview(payload);
      return;
    }
    await commitReview(payload);
  }
  async function revise(payload: { text: string; urls: string[]; assets: string[] }) {
    try {
      setBusy(true);
      setRevisionError(null);
      setSuccess(false);
      await action.mutateAsync({
        path: '/submissions/' + id + '/revisions',
        method: 'POST',
        body: payload,
      });
      setRevision(false);
      setSuccess(true);
    } catch (e) {
      setRevisionError(e);
    } finally {
      setBusy(false);
    }
  }
  async function download(assetId: string) {
    const windowRef = window.open('about:blank', '_blank');
    if (!windowRef) {
      setPageError(new Error('Allow popups to open this attachment.'));
      return;
    }
    windowRef.opener = null;
    try {
      setPageError(null);
      const r = await api<{ url: string }>('/assets/' + assetId + '/download');
      windowRef.location.replace(r.url);
    } catch (e) {
      windowRef.close();
      setPageError(e);
    }
  }
  return (
    <>
      <Heading title="Submission details" sub={s?.task?.title ?? 'Work and review history'} />
      <QueryState loading={q.isLoading} error={q.error}>
        <Feedback error={pageError} success={success} />
        {s && (
          <>
            <Panel title="Work history">
              <div className="panel-body">
                <Badge value={s.status} />
                <p className="muted">
                  {s.user?.name} · {s.task?.title}
                </p>
                {s.versions?.map((v: Entity) => (
                  <div className="history" key={v._id}>
                    <b>
                      Version {v.version} · {dateLabel(v.submittedAt)}
                    </b>
                    {v.text && <p className="description">{v.text}</p>}
                    {v.urls?.map((u: string) => (
                      <p key={u}>
                        <a href={u} target="_blank" rel="noreferrer">
                          {u}
                        </a>
                      </p>
                    ))}
                    {v.assets?.map((a: string) => (
                      <button className="secondary" key={a} onClick={() => download(a)}>
                        <Download size={15} /> Download attachment
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title="Review history">
              {s.reviews?.length ? (
                <div className="panel-body">
                  {s.reviews.map((r: Entity) => {
                    const reviewerName = r.reviewer?.name || r.reviewerName;
                    return (
                      <div className="history" key={r._id}>
                        <div className="actions">
                          <Badge value={r.decision} />
                          <small>
                            {dateLabel(r.createdAt)} · Version {r.version}
                            {r.decision === 'APPROVED'
                              ? ` · ${r.points} point${r.points === 1 ? '' : 's'}`
                              : ''}
                            {reviewerName
                              ? ` · Reviewed by ${reviewerName}${r.reviewerRole ? ` (${roleLabel(r.reviewerRole)})` : ''}`
                              : ''}
                          </small>
                        </div>
                        <p className="description">{r.feedback}</p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <Empty>No reviews yet.</Empty>
              )}
            </Panel>
            {manage && s.status === 'SUBMITTED' && (
              <Panel title="Review submission">
                <div className="panel-body">
                  <Form
                    onSubmit={review}
                    pending={action.isPending}
                    error={reviewError}
                    button="Save review"
                  >
                    <Field label="Decision" name="decision">
                      <select
                        name="decision"
                        required
                        value={decision}
                        onChange={(e) => {
                          const next = e.target.value;
                          setDecision(next);
                          if (next !== 'APPROVED') setPoints('0');
                        }}
                      >
                        <option value="">Select…</option>
                        {(canAwardPoints
                          ? ['APPROVED', 'REJECTED', 'REVISION']
                          : ['REJECTED', 'REVISION']
                        ).map((x) => (
                          <option key={x} value={x}>
                            {x}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Feedback" name="feedback" type="textarea" required />
                    {canAwardPoints && (
                      <>
                        <Field label={`Points (maximum ${s.task?.maxPoints})`} name="points">
                          <input
                            name="points"
                            type="number"
                            min={0}
                            max={s.task?.maxPoints ?? 10000}
                            step={1}
                            value={decision === 'APPROVED' ? points : '0'}
                            disabled={decision !== 'APPROVED'}
                            onChange={(e) => setPoints(e.target.value)}
                          />
                        </Field>
                        <p className="muted">Points apply only when the decision is APPROVED.</p>
                      </>
                    )}
                  </Form>
                </div>
              </Panel>
            )}
            {confirmReview && (
              <Dialog
                title={
                  confirmReview.decision === 'APPROVED' ? 'Confirm approval' : 'Confirm rejection'
                }
                close={() => setConfirmReview(null)}
              >
                <div className="form-stack">
                  <p>
                    This review decision cannot be undone from the workspace. Please confirm before
                    saving:
                  </p>
                  <dl className="audit-meta confirm-meta">
                    <div className="audit-meta-row">
                      <dt>Decision</dt>
                      <dd>
                        <Badge value={confirmReview.decision} />
                      </dd>
                    </div>
                    {confirmReview.decision === 'APPROVED' && (
                      <div className="audit-meta-row">
                        <dt>Points</dt>
                        <dd>{confirmReview.points}</dd>
                      </div>
                    )}
                    <div className="audit-meta-row">
                      <dt>Feedback</dt>
                      <dd>{confirmReview.feedback}</dd>
                    </div>
                  </dl>
                  <div className="actions">
                    <button
                      type="button"
                      className="primary"
                      disabled={action.isPending}
                      onClick={() => commitReview(confirmReview)}
                    >
                      {action.isPending
                        ? 'Saving…'
                        : confirmReview.decision === 'APPROVED'
                          ? 'Confirm approval'
                          : 'Confirm rejection'}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={action.isPending}
                      onClick={() => setConfirmReview(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </Dialog>
            )}
            {s.status === 'REVISION' && s.userId === user?.id && (
              <button
                className="primary"
                onClick={() => {
                  setRevisionError(null);
                  setRevision(true);
                }}
              >
                Submit revision
              </button>
            )}
            {revision && (
              <Dialog title="Submit revision" close={() => setRevision(false)}>
                {latestVersion?.assets?.length > 0 && (
                  <p className="muted" style={{ marginBottom: 12 }}>
                    Previous version attachments remain available in work history. Attach any
                    updated files below.
                  </p>
                )}
                <WorkForm
                  onSubmit={revise}
                  pending={busy}
                  error={revisionError}
                  button="Submit revision"
                  initialText={latestVersion?.text ?? ''}
                  initialUrls={latestVersion?.urls?.length ? latestVersion.urls : ['']}
                />
              </Dialog>
            )}
          </>
        )}
      </QueryState>
    </>
  );
}
export function UsersPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [role, setRole] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<Entity | true | null>(null);
  const [reset, setReset] = useState<Entity | null>(null);
  const allowed = user?.role === 'INTERN_HEAD' ? ['INTERN'] : roles;
  const filterRoles = user?.role === 'INTERN_HEAD' ? ['INTERN'] : regularListRoles;
  const params = new URLSearchParams({
    page: String(page),
    limit: '30',
    ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
    ...(role ? { role } : {}),
    ...(active ? { active } : {}),
  });
  const q = useData<any>('/users?' + params);
  const hasFilters = !!(search || role || active);
  return (
    <>
      <Heading
        title="User management"
        sub="Manage accounts and access to the CME workspace."
        action={btn('Create user', () => setEdit(true))}
      />
      <div className="filters">
        <input
          type="search"
          placeholder="Search name, email or username"
          aria-label="Search users"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        {filterRoles.length > 1 ? (
          <select
            aria-label="Filter role"
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All roles</option>
            {filterRoles.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
        ) : (
          <span className="filter-pill" aria-label="Role scope">
            Role: Interns only
          </span>
        )}
        <select
          aria-label="Filter status"
          value={active}
          onChange={(e) => {
            setActive(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
        {hasFilters && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setSearch('');
              setRole('');
              setActive('');
              setPage(1);
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <QueryState loading={q.isLoading} error={q.error}>
        <Panel title="Accounts">
          <Table
            headers={['Name', 'Email', 'Role', 'Status', '']}
            rows={(q.data?.items ?? []).map((u: Entity) => [
              u.name,
              u.email,
              roleLabel(u.role),
              <Badge value={u.active ? 'ACTIVE' : 'INACTIVE'} />,
              <div className="actions">
                <button
                  className="icon-btn"
                  aria-label={`Edit ${u.name}`}
                  onClick={() => setEdit(u)}
                >
                  <Pencil size={16} />
                </button>
                {u.id !== user?.id && (
                  <button className="secondary" onClick={() => setReset(u)}>
                    Reset password
                  </button>
                )}
              </div>,
            ])}
          />
          <Pagination page={page} total={q.data?.total ?? 0} limit={30} onPageChange={setPage} />
        </Panel>
      </QueryState>
      {edit && (
        <Editor
          title={edit === true ? 'Create user' : 'Edit user'}
          path={edit === true ? '/users' : '/users/' + edit.id}
          method={edit === true ? 'POST' : 'PATCH'}
          close={() => setEdit(null)}
          build={(f) =>
            edit === true
              ? {
                  name: str(f, 'name'),
                  email: str(f, 'email'),
                  username: str(f, 'username'),
                  password: String(f.get('password') ?? ''),
                  role: str(f, 'role'),
                }
              : {
                  name: str(f, 'name'),
                  email: str(f, 'email'),
                  username: str(f, 'username'),
                  ...(edit.id === user?.id
                    ? {}
                    : { role: str(f, 'role'), active: f.get('active') === 'on' }),
                }
          }
        >
          <Field label="Full name" name="name" value={edit === true ? '' : edit.name} required />
          <Field
            label="Email"
            name="email"
            type="email"
            value={edit === true ? '' : edit.email}
            required
          />
          <Field label="Username" name="username">
            <input
              name="username"
              defaultValue={edit === true ? '' : edit.username}
              minLength={3}
              maxLength={40}
              pattern="[a-zA-Z0-9_.\-]{3,40}"
              title="3–40 characters using letters, numbers, dots, underscores, or hyphens."
              required
            />
          </Field>
          {edit === true && (
            <PasswordField
              label="Temporary password (12+ characters)"
              name="password"
              autoComplete="new-password"
              minLength={12}
              hint="Use at least 12 non-space characters."
              required
            />
          )}
          {(edit === true || edit.id !== user?.id) && (
            <SelectField
              label="Role"
              name="role"
              value={edit === true ? 'INTERN' : edit.role}
              options={allowed.map((r) => [r, roleLabel(r)])}
            />
          )}
          {edit !== true && edit.id !== user?.id && (
            <label className="check">
              <input name="active" type="checkbox" defaultChecked={edit.active} /> Active account
            </label>
          )}
        </Editor>
      )}
      {reset && (
        <Editor
          title="Reset password"
          path={'/users/' + reset.id + '/reset-password'}
          close={() => setReset(null)}
          build={(f) => ({ password: String(f.get('password') ?? '') })}
        >
          <p>Set a temporary password for {reset.name}. Existing sessions will be revoked.</p>
          <PasswordField
            label="New password (12+ characters)"
            name="password"
            autoComplete="new-password"
            minLength={12}
            hint="Use at least 12 non-space characters."
            required
          />
        </Editor>
      )}
    </>
  );
}
export function CohortsPage() {
  const { user } = useAuth();
  const { cohorts, cohortId, loading, error } = useCohort();
  const [edit, setEdit] = useState<Entity | true | null>(null);
  const [member, setMember] = useState(false);
  const [inspect, setInspect] = useState('');
  const members = useData<any[]>(inspect ? '/cohorts/' + inspect + '/members' : null);
  const memberIds = new Set((members.data ?? []).map((m) => m.id));
  const action = useAction();
  const [memberError, setMemberError] = useState<unknown>(null);
  const isCohortAdmin = !!user && can(user.role, 'cohorts');
  const inspectCohort = cohorts.find((c) => c._id === inspect);
  async function toggleManager(m: Entity) {
    try {
      setMemberError(null);
      await action.mutateAsync({
        path: '/cohorts/' + inspect + '/members/' + m.id,
        method: 'PUT',
        body: { active: true, canManage: !m.canManage },
      });
    } catch (e) {
      setMemberError(e);
    }
  }
  return (
    <>
      <Heading
        title="Cohorts"
        sub="Organize internship groups and membership."
        action={isCohortAdmin ? btn('Create cohort', () => setEdit(true)) : undefined}
      />
      <QueryState loading={loading} error={error}>
        <Panel title="Cohort directory">
          <Table
            headers={['Cohort', 'Members', 'Timezone', 'Status', '']}
            rows={cohorts.map((c) => [
              c.name,
              typeof c.memberCount === 'number' ? c.memberCount : '—',
              c.timezone,
              <Badge value={c.active ? 'ACTIVE' : 'INACTIVE'} />,
              <div className="actions">
                <button className="secondary" onClick={() => setInspect(c._id)}>
                  Members
                </button>
                {isCohortAdmin && (
                  <button
                    className="icon-btn"
                    aria-label={`Edit ${c.name}`}
                    onClick={() => setEdit(c)}
                  >
                    <Pencil size={16} />
                  </button>
                )}
              </div>,
            ])}
          />
        </Panel>
      </QueryState>
      {inspect && (
        <Panel
          title={'Members · ' + (inspectCohort?.name ?? 'Cohort')}
          action={btn('Add member', () => setMember(true))}
        >
          <Feedback error={memberError} />
          <QueryState loading={members.isLoading} error={members.error}>
            <Table
              headers={['Name', 'Role', 'Access', '']}
              rows={(members.data ?? []).map((m) => {
                const isGlobal = GLOBAL_COHORT_ROLES.includes(m.role as Role);
                const isCoreManager = m.role === 'CORE_TEAM' && !!m.canManage;
                const canToggleManager = isCohortAdmin && m.role === 'CORE_TEAM';
                const canRemoveMember =
                  isCohortAdmin || (user?.role === 'INTERN_HEAD' && m.role === 'INTERN');
                return [
                  m.name,
                  roleLabel(m.role),
                  isCoreManager ? (
                    <Badge value="MANAGER" label="MANAGER" />
                  ) : isGlobal ? (
                    <Badge value="FOUNDER" label="Global access" />
                  ) : (
                    <span className="muted">Member</span>
                  ),
                  <div className="actions">
                    {canToggleManager && (
                      <button
                        className="secondary"
                        disabled={action.isPending}
                        onClick={() => toggleManager(m)}
                      >
                        {m.canManage ? 'Revoke manager' : 'Make manager'}
                      </button>
                    )}
                    {canRemoveMember && <MemberToggle cohortId={inspect} userId={m.id} />}
                  </div>,
                ];
              })}
            />
          </QueryState>
        </Panel>
      )}
      {edit && (
        <Editor
          title={edit === true ? 'Create cohort' : 'Edit cohort'}
          path={edit === true ? '/cohorts' : '/cohorts/' + edit._id}
          method={edit === true ? 'POST' : 'PATCH'}
          close={() => setEdit(null)}
          build={(f) => ({
            name: str(f, 'name'),
            timezone: str(f, 'timezone') || 'Asia/Kolkata',
            startDate: str(f, 'startDate') || null,
            endDate: str(f, 'endDate') || null,
            active: f.get('active') === 'on',
          })}
        >
          <Field label="Cohort name" name="name" value={edit === true ? '' : edit.name} required />
          <Field
            label="Timezone"
            name="timezone"
            value={edit === true ? 'Asia/Kolkata' : edit.timezone}
            required
          />
          <div className="form-grid">
            <Field
              label="Start date"
              name="startDate"
              type="date"
              value={edit === true ? '' : (edit.startDate ?? '')}
            />
            <Field
              label="End date"
              name="endDate"
              type="date"
              value={edit === true ? '' : (edit.endDate ?? '')}
            />
          </div>
          <label className="check">
            <input name="active" type="checkbox" defaultChecked={edit === true || edit.active} />{' '}
            Active cohort
          </label>
        </Editor>
      )}
      {member && inspect && (
        <AddCohortMemberDialog
          cohortId={inspect}
          cohortName={inspectCohort?.name ?? 'Cohort'}
          existingMemberIds={memberIds}
          isCohortAdmin={isCohortAdmin}
          isInternHead={user?.role === 'INTERN_HEAD'}
          close={() => setMember(false)}
        />
      )}
      {!inspect && cohortId && (
        <p className="muted">Choose Members to manage the selected cohort’s membership.</p>
      )}
    </>
  );
}
function AddCohortMemberDialog({
  cohortId,
  cohortName,
  existingMemberIds,
  isCohortAdmin,
  isInternHead,
  close,
}: {
  cohortId: string;
  cohortName: string;
  existingMemberIds: Set<string>;
  isCohortAdmin: boolean;
  isInternHead: boolean;
  close: () => void;
}) {
  const userQuery = new URLSearchParams({
    limit: '100',
    active: 'true',
    ...(isInternHead ? { role: 'INTERN' } : {}),
  });
  const users = useData<any>('/users?' + userQuery);
  const [dropdownUserId, setDropdownUserId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const action = useAction();

  const eligibleUsers: SelectableMember[] = (users.data?.items ?? []).filter(
    (u: Entity) => u.active && u.role !== 'ADMIN' && !existingMemberIds.has(u.id),
  );

  async function save() {
    try {
      setError(null);
      const ids = selectedIds.length > 0 ? selectedIds : dropdownUserId ? [dropdownUserId] : [];
      if (!ids.length) {
        throw new Error('Select at least one member from the dropdown or list.');
      }
      if (ids.length === 1) {
        await action.mutateAsync({
          path: '/cohorts/' + cohortId + '/members/' + ids[0],
          method: 'PUT',
          body: { active: true, canManage: isCohortAdmin ? canManage : false },
        });
      } else {
        await action.mutateAsync({
          path: '/cohorts/' + cohortId + '/members/bulk',
          method: 'POST',
          body: { userIds: ids, canManage: isCohortAdmin ? canManage : false },
        });
      }
      close();
    } catch (e) {
      setError(e);
    }
  }

  return (
    <Dialog title="Add cohort member" close={close}>
      <Form onSubmit={save} pending={action.isPending} error={error}>
        <p className="muted">Adding to cohort · {cohortName}</p>
        <QueryState loading={users.isLoading} error={users.error}>
          <Field label="Member" name="userId">
            <select
              name="userId"
              value={dropdownUserId}
              onChange={(e) => {
                const next = e.target.value;
                setDropdownUserId(next);
                if (next && !selectedIds.includes(next)) {
                  setSelectedIds([next]);
                } else if (!next) {
                  setSelectedIds([]);
                }
              }}
            >
              <option value="">Select from dropdown…</option>
              {eligibleUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} · {u.username}
                </option>
              ))}
            </select>
          </Field>

          <MemberSelector
            label="Or search & select by role"
            members={eligibleUsers}
            selectedIds={selectedIds}
            onChange={(next) => {
              setSelectedIds(next);
              setDropdownUserId(next.length === 1 ? next[0] : '');
            }}
            excludeAdmin
            searchPlaceholder="Search name, email or username"
            emptyMessage="All eligible active users are already in this cohort."
          />
        </QueryState>
        {isCohortAdmin && (
          <label className="check">
            <input
              type="checkbox"
              name="canManage"
              checked={canManage}
              onChange={(e) => setCanManage(e.target.checked)}
            />{' '}
            Grant cohort management to selected core team member(s)
          </label>
        )}
      </Form>
    </Dialog>
  );
}
function MemberToggle({ cohortId, userId }: { cohortId: string; userId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="secondary" onClick={() => setOpen(true)}>
        Remove
      </button>
      {open && (
        <Editor
          title="Remove member"
          path={'/cohorts/' + cohortId + '/members/' + userId}
          method="PUT"
          close={() => setOpen(false)}
          build={() => ({ active: false, canManage: false })}
        >
          <p>Deactivate this membership? Existing work will be retained.</p>
        </Editor>
      )}
    </>
  );
}
export function AttendancePage() {
  const { user } = useAuth();
  const { cohortId } = useCohort();
  const [dateFilter, setDateFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const manage = !!user && can(user.role, 'attendance');
  const today = localToday();
  const params = new URLSearchParams({
    ...(cohortId ? { cohortId } : {}),
    ...(dateFilter ? { date: dateFilter } : {}),
    ...(!dateFilter && fromDate ? { fromDate } : {}),
    ...(!dateFilter && toDate ? { toDate } : {}),
    ...(manage && memberFilter ? { userId: memberFilter } : {}),
  });
  const q = useData<any[]>(cohortId ? '/attendance?' + params : null);
  const members = useData<any[]>(cohortId && manage ? '/cohorts/' + cohortId + '/members' : null);
  const [edit, setEdit] = useState<Entity | true | null>(null);
  const records = q.data ?? [];
  const counts = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].map((status) => ({
    status,
    count: records.filter((a) => a.status === status).length,
  }));
  const eligibleMembers = (members.data ?? []).filter((m) => m.role !== 'ADMIN');
  const hasFilters = !!(dateFilter || fromDate || toDate || memberFilter);
  return (
    <>
      <Heading
        title="Attendance"
        sub={
          manage
            ? 'Mark, filter, and review attendance for all eligible cohort members.'
            : 'View your own attendance history for this cohort.'
        }
        action={manage && cohortId ? btn('Mark attendance', () => setEdit(true)) : undefined}
      />
      <NeedCohort>
        <div className="filters">
          <input
            type="date"
            aria-label="Filter attendance date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              if (e.target.value) {
                setFromDate('');
                setToDate('');
              }
            }}
          />
          <button
            type="button"
            className={dateFilter === today ? 'primary' : 'secondary'}
            onClick={() => {
              setDateFilter(today);
              setFromDate('');
              setToDate('');
            }}
          >
            Today
          </button>
          <input
            type="date"
            aria-label="Filter attendance from date"
            title="From date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              if (e.target.value) setDateFilter('');
            }}
          />
          <input
            type="date"
            aria-label="Filter attendance to date"
            title="To date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              if (e.target.value) setDateFilter('');
            }}
          />
          {manage && (
            <select
              aria-label="Filter member"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
            >
              <option value="">All members</option>
              {eligibleMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({roleLabel(m.role)})
                </option>
              ))}
            </select>
          )}
          {hasFilters && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setDateFilter('');
                setFromDate('');
                setToDate('');
                setMemberFilter('');
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        <QueryState loading={q.isLoading} error={q.error}>
          <Panel
            title={
              dateFilter
                ? `Summary · ${dateLabel(dateFilter)}`
                : fromDate || toDate
                  ? `Summary · ${fromDate ? dateLabel(fromDate) : 'Start'} to ${toDate ? dateLabel(toDate) : 'Latest'}`
                  : 'Summary · All loaded records'
            }
          >
            <div className="attendance-summary-grid">
              {counts.map(({ status, count }) => (
                <div className="attendance-stat" key={status}>
                  <Badge value={status} />
                  <strong>{count}</strong>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Attendance records">
            <Table
              headers={
                manage
                  ? ['Member', 'Role', 'Date', 'Status', 'Excuse', 'Marked by', '']
                  : ['Member', 'Date', 'Status', 'Excuse']
              }
              rows={records.map((a) => [
                a.user ?? '—',
                ...(manage ? [a.userRole ? roleLabel(a.userRole) : '—'] : []),
                dateLabel(a.date),
                <Badge value={a.status} />,
                a.status === 'EXCUSED' && a.excuse ? a.excuse : '—',
                ...(manage
                  ? [
                      a.markedByName ?? '—',
                      <button
                        className="icon-btn"
                        aria-label={`Edit attendance for ${a.user} on ${dateLabel(a.date)}`}
                        onClick={() => setEdit(a)}
                      >
                        <Pencil size={16} />
                      </button>,
                    ]
                  : []),
              ])}
            />
            {records.length >= 1000 && (
              <p className="muted panel-note">
                Showing the latest 1,000 records. Select a date above to filter specific sessions.
              </p>
            )}
          </Panel>
        </QueryState>
      </NeedCohort>
      {edit && manage && (
        <AttendanceEditor
          record={edit === true ? undefined : edit}
          cohortId={cohortId}
          defaultDate={dateFilter || today}
          members={eligibleMembers}
          membersLoading={members.isLoading}
          membersError={members.error}
          close={() => setEdit(null)}
        />
      )}
    </>
  );
}
function AttendanceEditor({
  record,
  cohortId,
  defaultDate,
  members,
  membersLoading,
  membersError,
  close,
}: {
  record?: Entity;
  cohortId: string;
  defaultDate: string;
  members: Entity[];
  membersLoading: boolean;
  membersError: unknown;
  close: () => void;
}) {
  const action = useAction();
  const [userId, setUserId] = useState(record?.userId ?? '');
  const [date, setDate] = useState(record?.date ?? defaultDate);
  const [status, setStatus] = useState<'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED'>(
    record?.status ?? 'PRESENT',
  );
  const [excuse, setExcuse] = useState(record?.excuse ?? '');
  const [error, setError] = useState<unknown>(null);

  async function save() {
    try {
      setError(null);
      const targetUserId = record ? record.userId : userId;
      const targetDate = record ? record.date : date;
      if (!targetUserId) throw new Error('Select a member.');
      if (!targetDate) throw new Error('Select a date.');
      if (status === 'EXCUSED' && !excuse.trim()) {
        throw new Error('Excuse reason is required when marking Excused.');
      }
      await action.mutateAsync({
        path: '/attendance/' + cohortId + '/' + targetUserId + '/' + targetDate,
        method: 'PUT',
        body: {
          status,
          excuse: status === 'EXCUSED' ? excuse.trim() : null,
        },
      });
      close();
    } catch (e) {
      setError(e);
    }
  }

  return (
    <Dialog title={record ? 'Edit attendance' : 'Mark attendance'} close={close}>
      <Form onSubmit={save} pending={action.isPending} error={error}>
        {record ? (
          <p>
            <strong>{record.user}</strong> · {dateLabel(record.date)}
          </p>
        ) : (
          <>
            <QueryState loading={membersLoading} error={membersError}>
              <Field label="Member" name="userId">
                <select
                  name="userId"
                  required
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                >
                  <option value="">Select member…</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({roleLabel(m.role)})
                    </option>
                  ))}
                </select>
              </Field>
            </QueryState>
            <Field label="Date" name="date">
              <input
                name="date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
          </>
        )}
        <fieldset className="attendance-status-group">
          <legend className="ms-legend">Attendance status</legend>
          <div className="attendance-radio-grid" role="radiogroup" aria-label="Attendance status">
            {(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as const).map((option) => (
              <label
                key={option}
                className={`attendance-radio-option status-${option.toLowerCase()} ${status === option ? 'is-selected' : ''}`}
              >
                <input
                  type="radio"
                  name="status"
                  value={option}
                  checked={status === option}
                  onChange={() => setStatus(option)}
                />
                <span>{roleLabel(option)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {status === 'EXCUSED' && (
          <Field label="Excuse reason (required)" name="excuse">
            <textarea
              name="excuse"
              rows={3}
              required
              maxLength={1000}
              placeholder="Enter reason for excused absence"
              value={excuse}
              onChange={(e) => setExcuse(e.target.value)}
            />
          </Field>
        )}
      </Form>
    </Dialog>
  );
}
export function Leaderboard() {
  const { user } = useAuth();
  const { cohortId } = useCohort();
  const q = useData<any[]>(
    cohortId ? '/leaderboard?cohortId=' + encodeURIComponent(cohortId) : null,
  );
  const rows = q.data ?? [];
  const topThree = rows.filter((r) => r.rank <= 3).slice(0, 3);
  return (
    <>
      <Heading title="Leaderboard" sub="Cohort rankings based on approved reviews." />
      <NeedCohort>
        <QueryState loading={q.isLoading} error={q.error}>
          {topThree.length > 0 && (
            <div className="podium-grid" aria-label="Top performers">
              {topThree.map((r) => {
                const isSelf = r.userId === user?.id;
                return (
                  <article
                    className={`podium-card podium-rank-${r.rank}${isSelf ? ' podium-self' : ''}`}
                    key={r.userId}
                  >
                    <div className="podium-head">
                      <span className="rank">#{r.rank}</span>
                      {isSelf && <Badge value="MANAGER" label="You" />}
                    </div>
                    <strong className="podium-name">{r.name}</strong>
                    <div className="podium-stats">
                      <span>
                        <b>{r.points}</b> pts
                      </span>
                      <span>
                        <b>{r.completed}</b> completed
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <Panel title="Performance rankings">
            {rows.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Intern</th>
                      <th>Completed tasks</th>
                      <th>Approved points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const isSelf = r.userId === user?.id;
                      return (
                        <tr key={r.userId} className={isSelf ? 'row-highlight' : undefined}>
                          <td>
                            <span className="rank">#{r.rank}</span>
                          </td>
                          <td>
                            <span className="leaderboard-name">
                              {r.name}
                              {isSelf && <Badge value="MANAGER" label="You" />}
                            </span>
                          </td>
                          <td>{r.completed}</td>
                          <td>
                            <b>{r.points}</b>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty icon={<Trophy size={24} />}>No rankings available for this cohort yet.</Empty>
            )}
          </Panel>
        </QueryState>
      </NeedCohort>
    </>
  );
}
export function Announcements() {
  const { user } = useAuth();
  const { cohortId, canManage } = useCohort();
  const manage = !!user && can(user.role, 'announcements', canManage);
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | 'NORMAL' | 'IMPORTANT' | 'URGENT'>(
    'ALL',
  );
  const q = useData<Entity[]>(
    cohortId ? '/announcements?cohortId=' + encodeURIComponent(cohortId) : null,
  );
  const [edit, setEdit] = useState<Entity | true | null>(null);
  const items = q.data ?? [];
  const filtered =
    priorityFilter === 'ALL'
      ? items
      : items.filter((a) => (a.priority || 'NORMAL') === priorityFilter);
  return (
    <>
      <Heading
        title="Announcements"
        sub="Updates and targeted notices for your cohort."
        action={manage && cohortId ? btn('New announcement', () => setEdit(true)) : undefined}
      />
      <NeedCohort>
        <div className="filters">
          <select
            aria-label="Filter announcement priority"
            value={priorityFilter}
            onChange={(e) =>
              setPriorityFilter(e.target.value as 'ALL' | 'NORMAL' | 'IMPORTANT' | 'URGENT')
            }
          >
            <option value="ALL">All priorities</option>
            <option value="NORMAL">Normal</option>
            <option value="IMPORTANT">Important</option>
            <option value="URGENT">Urgent</option>
          </select>
        </div>
        <QueryState loading={q.isLoading} error={q.error}>
          <Panel title="Cohort feed">
            {filtered.length ? (
              <div className="item-list">
                {filtered.map((a) => {
                  const authorName = a.author?.name || a.authorName;
                  const priority = a.priority || 'NORMAL';
                  const isCohortWide = a.cohortWide !== false;
                  return (
                    <article className="notice-item" key={a._id}>
                      <div className="notice-head">
                        <div className="actions">
                          <Megaphone size={16} aria-hidden="true" />
                          <Badge value={priority} label={roleLabel(priority)} />
                          <span className="muted notice-audience">
                            {isCohortWide
                              ? 'Entire cohort'
                              : manage
                                ? `${a.recipientCount ?? a.recipientUserIds?.length ?? 0} selected`
                                : 'Targeted to you'}
                          </span>
                        </div>
                        <small>
                          {dateLabel(a.createdAt)}
                          {authorName ? ` · ${authorName}` : ''}
                        </small>
                      </div>
                      <b>{a.title}</b>
                      <p className="description">{a.body}</p>
                      {manage && (
                        <button className="secondary" onClick={() => setEdit(a)}>
                          <Pencil size={15} /> Edit
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <Empty
                icon={<Megaphone size={24} />}
                action={
                  manage && priorityFilter === 'ALL'
                    ? btn('New announcement', () => setEdit(true))
                    : undefined
                }
              >
                {priorityFilter === 'ALL'
                  ? 'No announcements yet.'
                  : `No ${roleLabel(priorityFilter).toLowerCase()} announcements found.`}
              </Empty>
            )}
          </Panel>
        </QueryState>
      </NeedCohort>
      {edit && (
        <AnnouncementEditor
          announcement={edit === true ? undefined : edit}
          cohortId={cohortId}
          close={() => setEdit(null)}
        />
      )}
    </>
  );
}
function AnnouncementEditor({
  announcement,
  cohortId,
  close,
}: {
  announcement?: Entity;
  cohortId: string;
  close: () => void;
}) {
  const action = useAction();
  const members = useData<SelectableMember[]>('/cohorts/' + cohortId + '/members');
  const [cohortWide, setCohortWide] = useState<boolean>(
    announcement ? announcement.cohortWide !== false : true,
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(
    Array.isArray(announcement?.recipientUserIds)
      ? announcement.recipientUserIds.map(String)
      : [],
  );
  const [error, setError] = useState<unknown>(null);

  async function save(f: FormData) {
    try {
      setError(null);
      const title = str(f, 'title');
      const body = str(f, 'body');
      if (!title) throw new Error('Title is required.');
      if (!body) throw new Error('Description is required.');
      if (!cohortWide && selectedIds.length === 0) {
        throw new Error('Select at least one recipient or target the entire cohort.');
      }
      await action.mutateAsync({
        path: announcement ? '/announcements/' + announcement._id : '/announcements',
        method: announcement ? 'PATCH' : 'POST',
        body: {
          ...(announcement ? {} : { cohortId }),
          title,
          body,
          priority: str(f, 'priority') || 'NORMAL',
          cohortWide,
          ...(cohortWide ? { recipientUserIds: [] } : { recipientUserIds: selectedIds }),
        },
      });
      close();
    } catch (e) {
      setError(e);
    }
  }

  return (
    <Dialog title={announcement ? 'Edit announcement' : 'New announcement'} close={close}>
      <Form onSubmit={save} pending={action.isPending} error={error}>
        <Field label="Title" name="title" value={announcement?.title} required />
        <Field
          label="Description"
          name="body"
          type="textarea"
          value={announcement?.body}
          required
        />
        <SelectField
          label="Priority"
          name="priority"
          value={announcement?.priority ?? 'NORMAL'}
          options={[
            ['NORMAL', 'Normal'],
            ['IMPORTANT', 'Important'],
            ['URGENT', 'Urgent'],
          ]}
        />
        <QueryState loading={members.isLoading} error={members.error}>
          <MemberSelector
            label="Recipients"
            allowCohortWide
            cohortWide={cohortWide}
            onCohortWideChange={setCohortWide}
            cohortWideLabel="Entire cohort"
            selectedLabel="Selected members"
            members={members.data ?? []}
            selectedIds={selectedIds}
            onChange={setSelectedIds}
            excludeAdmin
            emptyMessage="No active members in this cohort."
          />
        </QueryState>
      </Form>
    </Dialog>
  );
}
export function AuditLog() {
  const { user } = useAuth();
  const { cohortId, cohorts } = useCohort();
  const [actionFilter, setActionFilter] = useState('');
  const [scopeCohort, setScopeCohort] = useState(false);
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({
    page: String(page),
    limit: '30',
    ...(actionFilter ? { action: actionFilter } : {}),
    ...(scopeCohort && cohortId ? { cohortId } : {}),
  });
  const q = useData<any>('/audit-events?' + params);
  const cohortName = cohorts.find((c) => c._id === cohortId)?.name;
  const actions = [
    'AUTH_LOGIN',
    'AUTH_LOGIN_FAILED',
    'AUTH_LOGOUT',
    'AUTH_REFRESH_REPLAY',
    'PASSWORD_CHANGED',
    'PASSWORD_RESET',
    'USER_CREATED',
    'USER_UPDATED',
    'COHORT_CREATED',
    'COHORT_UPDATED',
    'MEMBERSHIP_UPDATED',
    'TASK_CREATED',
    'TASK_UPDATED',
    'TASK_ARCHIVED',
    'ASSIGNMENTS_UPDATED',
    'SUBMISSION_CREATED',
    'SUBMISSION_REVISED',
    'SUBMISSION_REVIEWED',
    'ATTENDANCE_MARKED',
    'ANNOUNCEMENT_CREATED',
    'ANNOUNCEMENT_UPDATED',
    'ASSET_UPLOAD_SIGNED',
    'ASSET_UPLOAD_COMPLETED',
    'ASSET_UPLOAD_REJECTED',
  ];
  return (
    <>
      <Heading
        title="Audit log"
        sub={
          user && ['ADMIN', 'FOUNDER'].includes(user.role)
            ? 'System-wide and cohort activity events.'
            : 'Cohort activity events within your permitted cohorts.'
        }
      />
      <div className="filters">
        <select
          aria-label="Filter action"
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All actions</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {roleLabel(a)}
            </option>
          ))}
        </select>
        {cohortId && (
          <select
            aria-label="Filter audit cohort"
            value={scopeCohort ? 'cohort' : 'all'}
            onChange={(e) => {
              setScopeCohort(e.target.value === 'cohort');
              setPage(1);
            }}
          >
            <option value="all">All permitted events</option>
            <option value="cohort">Selected cohort · {cohortName}</option>
          </select>
        )}
        {(actionFilter || scopeCohort) && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setActionFilter('');
              setScopeCohort(false);
              setPage(1);
            }}
          >
            Reset filters
          </button>
        )}
      </div>
      <QueryState loading={q.isLoading} error={q.error}>
        <Panel title="Events">
          <Table
            headers={['Action', 'Actor', 'Cohort', 'Details', 'Date']}
            rows={(q.data?.items ?? []).map((e: Entity) => [
              roleLabel(e.action),
              e.actor + (e.actorRole ? ` (${roleLabel(e.actorRole)})` : ''),
              e.cohort ?? 'Global',
              <AuditMetadata raw={e.metadata} />,
              dateLabel(e.createdAt),
            ])}
          />
          <Pagination page={page} total={q.data?.total ?? 0} limit={30} onPageChange={setPage} />
        </Panel>
      </QueryState>
    </>
  );
}
export function Profile() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function changePassword(f: FormData) {
    try {
      setError(null);
      if (f.get('newPassword') !== f.get('confirm')) throw new Error('New passwords do not match.');
      setBusy(true);
      await api('/auth/change-password', 'POST', {
        currentPassword: String(f.get('currentPassword')),
        newPassword: String(f.get('newPassword')),
      });
      const notice = 'Your password was updated. Please sign in again to continue.';
      await logout(notice);
      nav('/login', {
        replace: true,
        state: { notice },
      });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading title="My profile" sub="Your CME account information." />
      <Panel title="Account details">
        <div className="panel-body profile">
          <div className="avatar" aria-hidden="true">
            {user?.name[0]?.toUpperCase() ?? '?'}
          </div>
          <h2>{user?.name}</h2>
          <p>{user?.email}</p>
          <p>Username · {user?.username}</p>
          <Badge value={user?.role ?? ''} />
        </div>
      </Panel>
      <Panel title="Change password">
        <div className="panel-body">
          <Form
            onSubmit={changePassword}
            pending={busy}
            error={error}
            button="Change password and sign out"
          >
            <PasswordField
              label="Current password"
              name="currentPassword"
              autoComplete="current-password"
              required
            />
            <PasswordField
              label="New password (12+ characters)"
              name="newPassword"
              autoComplete="new-password"
              minLength={12}
              hint="Use at least 12 non-space characters."
              required
            />
            <PasswordField
              label="Confirm new password"
              name="confirm"
              autoComplete="new-password"
              minLength={12}
              required
            />
          </Form>
        </div>
      </Panel>
    </>
  );
}
export function NotFound() {
  return (
    <div className="not-found">
      <h1>Page not found</h1>
      <p>The requested page does not exist.</p>
      <Link className="primary" to="/dashboard">
        Return to workspace
      </Link>
    </div>
  );
}
