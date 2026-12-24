import { useEffect, useId, useRef, type ReactNode, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, LoaderCircle, X, Inbox } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

function relatedQueryPrefixes(path: string): string[] | null {
  const clean = path.split('?')[0];
  if (/^\/tasks\/[^/]+\/submission$/.test(clean)) {
    return ['/tasks', '/me/submissions', '/submissions', '/reviews/queue', '/dashboard', '/audit-events'];
  }
  if (/^\/submissions\/[^/]+\/reviews$/.test(clean)) {
    return ['/submissions', '/me/submissions', '/reviews/queue', '/leaderboard', '/dashboard', '/audit-events'];
  }
  if (/^\/submissions\/[^/]+\/revisions$/.test(clean)) {
    return ['/submissions', '/me/submissions', '/reviews/queue', '/tasks', '/dashboard', '/audit-events'];
  }
  if (clean.startsWith('/tasks')) {
    return ['/tasks', '/dashboard', '/audit-events'];
  }
  if (clean.startsWith('/users')) {
    return ['/users', '/cohorts', '/dashboard', '/audit-events'];
  }
  if (clean.startsWith('/cohorts')) {
    return ['/cohorts', '/dashboard', '/leaderboard', '/tasks', '/attendance', '/audit-events'];
  }
  if (clean.startsWith('/attendance')) {
    return ['/attendance', '/dashboard', '/audit-events'];
  }
  if (clean.startsWith('/announcements')) {
    return ['/announcements', '/dashboard', '/audit-events'];
  }
  return null;
}

export function useData<T = any>(path: string | null) {
  return useQuery<T>({ queryKey: [path], queryFn: () => api<T>(path!), enabled: !!path });
}

export function useAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body?: unknown }) =>
      api(path, method, body),
    onSuccess: (_data, variables) => {
      window.dispatchEvent(new Event('cme-saved'));
      const prefixes = relatedQueryPrefixes(variables.path);
      return client.invalidateQueries({
        predicate: (query) => {
          const key = query.queryKey[0];
          if (key === 'me') return false;
          if (!prefixes) return true;
          return typeof key === 'string' && prefixes.some((prefix) => key.startsWith(prefix));
        },
      });
    },
  });
}

export function Feedback({ error, success }: { error?: unknown; success?: boolean }) {
  return error ? (
    <div role="alert" className="feedback error">
      <AlertCircle size={18} aria-hidden="true" />
      <span>{error instanceof Error ? error.message : 'Something went wrong'}</span>
    </div>
  ) : success ? (
    <div role="status" className="feedback success">
      <CheckCircle2 size={18} aria-hidden="true" />
      <span>Changes saved successfully.</span>
    </div>
  ) : null;
}

export function Loading() {
  return (
    <div className="loading" role="status" aria-live="polite">
      <LoaderCircle className="spin" size={20} aria-hidden="true" /> Loading workspace…
    </div>
  );
}

export function Empty({
  children,
  icon,
  action,
}: {
  children: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true">
        {icon ?? <Inbox size={24} />}
      </div>
      <p>{children}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function Badge({ value, label }: { value: string; label?: string }) {
  const safe = (value || '').trim();
  const slug = safe ? safe.toLowerCase().replace(/[^a-z0-9_]+/g, '-') : 'neutral';
  return (
    <span className={'badge badge-' + slug}>
      {label ?? (safe ? safe.replaceAll('_', ' ') : '—')}
    </span>
  );
}

export function Heading({
  title,
  sub,
  action,
  eyebrow = 'CME WORKSPACE',
}: {
  title: string;
  sub: string;
  action?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      {action}
    </div>
  );
}

export function StatCard({
  label,
  value,
  icon,
  description,
  to,
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  description?: string;
  to?: string;
}) {
  const body = (
    <>
      <div className="stat-top">
        <div className="stat-icon" aria-hidden="true">
          {icon}
        </div>
        {to && <ChevronRight size={16} className="stat-chevron" aria-hidden="true" />}
      </div>
      <span className="stat-label">{label}</span>
      <strong>{value}</strong>
      {description && <small className="stat-desc">{description}</small>}
    </>
  );

  return to ? (
    <Link to={to} className="stat stat-link">
      {body}
    </Link>
  ) : (
    <div className="stat">{body}</div>
  );
}

export function Pagination({
  page,
  total,
  limit = 30,
  onPageChange,
}: {
  page: number;
  total: number;
  limit?: number;
  onPageChange: (nextPage: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const hasPrev = page > 1;
  const hasNext = page * limit < total;

  return (
    <nav className="pagination" aria-label="Pagination">
      <button
        type="button"
        className="secondary"
        disabled={!hasPrev}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft size={15} aria-hidden="true" />
        Previous
      </button>
      <span className="pagination-info" aria-live="polite">
        Page {page} of {totalPages} · {total} total
      </span>
      <button
        type="button"
        className="secondary"
        disabled={!hasNext}
        onClick={() => onPageChange(page + 1)}
      >
        Next
        <ChevronRight size={15} aria-hidden="true" />
      </button>
    </nav>
  );
}

export function Panel({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Table({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return rows.length ? (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>No records to display yet.</Empty>
  );
}

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      prevFocusRef.current?.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      className="dialog"
    >
      <div className="dialog-surface">
        <div className="dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" aria-label="Close" className="icon-btn" onClick={close}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Field({
  label,
  name,
  type = 'text',
  value,
  required = false,
  children,
}: {
  label: string;
  name: string;
  type?: string;
  value?: string | number;
  required?: boolean;
  children?: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children ||
        (type === 'textarea' ? (
          <textarea name={name} defaultValue={value} required={required} rows={4} />
        ) : (
          <input name={name} type={type} defaultValue={value} required={required} />
        ))}
    </label>
  );
}

export function Form({
  onSubmit,
  children,
  pending = false,
  error,
  button = 'Save changes',
}: {
  onSubmit: (data: FormData) => void;
  children: ReactNode;
  pending?: boolean;
  error?: unknown;
  button?: string;
}) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    onSubmit(new FormData(e.currentTarget));
  }
  return (
    <form onSubmit={submit} className="form-stack">
      {children}
      <Feedback error={error} />
      <button className="primary" disabled={pending}>
        {pending ? 'Saving…' : button}
      </button>
    </form>
  );
}

export const dateLabel = (s?: string) =>
  s
    ? new Date(s.length === 10 ? s + 'T12:00:00' : s).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '—';
