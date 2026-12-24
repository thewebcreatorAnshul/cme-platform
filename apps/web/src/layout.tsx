import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ListChecks,
  ClipboardCheck,
  CalendarDays,
  Trophy,
  Megaphone,
  Users,
  Layers3,
  LogOut,
  Menu,
  X,
  GraduationCap,
  ChevronDown,
  ChevronRight,
  FileClock,
} from 'lucide-react';
import { can, roleLabel, type Entity, type Role } from './api';
import { useData, Feedback } from './components';
import { useAuth } from './auth';

const CohortContext = createContext<{
  cohorts: Entity[];
  cohortId: string;
  canManage: boolean;
  canManageAny: boolean;
  setCohortId: (s: string) => void;
  loading: boolean;
  error: unknown;
}>({
  cohorts: [],
  cohortId: '',
  canManage: false,
  canManageAny: false,
  setCohortId: () => {},
  loading: false,
  error: null,
});
export const useCohort = () => useContext(CohortContext);

type NavItem = {
  path: string;
  label: string;
  Icon: typeof Users;
};

type NavGroup = {
  id: string;
  heading: string;
  items: NavItem[];
};

type Crumb = {
  label: string;
  to?: string;
};

type PageMeta = {
  title: string;
  crumbs: Crumb[];
};

function getPageMeta(pathname: string, role: Role): PageMeta {
  if (pathname === '/dashboard') {
    return { title: 'Dashboard', crumbs: [{ label: 'Workspace' }] };
  }
  if (pathname === '/tasks') {
    return { title: 'Tasks', crumbs: [{ label: 'Workspace' }] };
  }
  if (/^\/tasks\/[^/]+\/submit$/.test(pathname)) {
    const taskId = pathname.split('/')[2];
    return {
      title: 'Submit work',
      crumbs: [
        { label: 'Tasks', to: '/tasks' },
        { label: 'Task details', to: `/tasks/${taskId}` },
      ],
    };
  }
  if (/^\/tasks\/[^/]+$/.test(pathname)) {
    return {
      title: 'Task details',
      crumbs: [{ label: 'Workspace' }, { label: 'Tasks', to: '/tasks' }],
    };
  }
  if (pathname === '/submissions') {
    return { title: 'My submissions', crumbs: [{ label: 'Workspace' }] };
  }
  if (/^\/submissions\/[^/]+$/.test(pathname)) {
    const parent =
      role === 'INTERN'
        ? { label: 'My submissions', to: '/submissions' }
        : { label: 'Review queue', to: '/reviews' };
    return {
      title: 'Submission details',
      crumbs: [parent],
    };
  }
  if (pathname === '/leaderboard') {
    return { title: 'Leaderboard', crumbs: [{ label: 'Workspace' }] };
  }
  if (pathname === '/announcements') {
    return { title: 'Announcements', crumbs: [{ label: 'Workspace' }] };
  }
  if (pathname === '/reviews') {
    return { title: 'Review queue', crumbs: [{ label: 'Management' }] };
  }
  if (pathname === '/attendance') {
    return { title: 'Attendance', crumbs: [{ label: 'Management' }] };
  }
  if (pathname === '/cohorts') {
    return { title: 'Cohorts', crumbs: [{ label: 'Management' }] };
  }
  if (pathname === '/users') {
    return { title: 'Users', crumbs: [{ label: 'Administration' }] };
  }
  if (pathname === '/audit') {
    return { title: 'Audit log', crumbs: [{ label: 'Administration' }] };
  }
  if (pathname === '/profile') {
    return { title: 'Profile', crumbs: [{ label: 'Account' }] };
  }
  return { title: 'CME Workspace', crumbs: [] };
}

export function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark" aria-hidden="true">
        <GraduationCap size={22} />
      </div>
      <div className="brand-text">
        <span className="brand-wordmark">CME</span>
        <strong>Concept Made Easy</strong>
        <small>Internship Management</small>
      </div>
    </div>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const [selected, setSelected] = useState('');
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  const data = useData<Entity[]>('/cohorts');
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  const meta = getPageMeta(loc.pathname, user?.role ?? 'INTERN');

  useEffect(() => {
    document.title = `${meta.title} — CME Workspace`;
  }, [meta.title]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = () => {
      setSaved(true);
      clearTimeout(timer);
      timer = setTimeout(() => setSaved(false), 3500);
    };
    window.addEventListener('cme-saved', show);
    return () => {
      window.removeEventListener('cme-saved', show);
      clearTimeout(timer);
    };
  }, []);

  // Close mobile drawer when route changes.
  useEffect(() => {
    setMenu(false);
  }, [loc.pathname]);

  // Body scroll lock, Escape key handling, resize safeguard, and focus management for mobile drawer.
  useEffect(() => {
    if (!menu) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        menuBtnRef.current?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenu(false);
      }
    };

    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 769px)') : null;
    const onResize = () => {
      if (media?.matches) setMenu(false);
    };

    window.addEventListener('keydown', onKeyDown);
    media?.addEventListener('change', onResize);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      media?.removeEventListener('change', onResize);
    };
  }, [menu]);

  const cohorts = data.data ?? [];
  const activeCohorts = cohorts.filter((c) => c.active);
  const cohortId = cohorts.some((c) => c._id === selected)
    ? selected
    : (activeCohorts[0]?._id ?? '');
  const canManage = !!cohorts.find((c) => c._id === cohortId)?.canManage;
  const canManageAny = cohorts.some((c) => !!c.canManage);
  if (!user) return null;

  const groups: NavGroup[] = [
    {
      id: 'nav-group-workspace',
      heading: 'WORKSPACE',
      items: [
        { path: '/dashboard', label: 'Dashboard', Icon: LayoutDashboard },
        { path: '/tasks', label: 'Tasks', Icon: ListChecks },
        ...(user.role === 'INTERN'
          ? [{ path: '/submissions', label: 'My submissions', Icon: ClipboardCheck }]
          : []),
        { path: '/leaderboard', label: 'Leaderboard', Icon: Trophy },
        { path: '/announcements', label: 'Announcements', Icon: Megaphone },
      ],
    },
    {
      id: 'nav-group-management',
      heading: 'MANAGEMENT',
      items: [
        ...(can(user.role, 'review', canManageAny)
          ? [{ path: '/reviews', label: 'Review queue', Icon: ClipboardCheck }]
          : []),
        { path: '/attendance', label: 'Attendance', Icon: CalendarDays },
        ...(can(user.role, 'cohorts') || can(user.role, 'users')
          ? [{ path: '/cohorts', label: 'Cohorts', Icon: Layers3 }]
          : []),
      ],
    },
    {
      id: 'nav-group-administration',
      heading: 'ADMINISTRATION',
      items: [
        ...(can(user.role, 'users') ? [{ path: '/users', label: 'Users', Icon: Users }] : []),
        ...(can(user.role, 'audit', canManageAny)
          ? [{ path: '/audit', label: 'Audit log', Icon: FileClock }]
          : []),
      ],
    },
  ].filter((g) => g.items.length > 0);

  async function signout() {
    try {
      await logout();
      nav('/login');
    } catch (e) {
      setError(e);
    }
  }

  return (
    <CohortContext.Provider
      value={{
        cohorts,
        cohortId,
        canManage,
        canManageAny,
        setCohortId: setSelected,
        loading: data.isLoading,
        error: data.error,
      }}
    >
      <div className="app-shell min-h-screen flex">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>

        <button
          type="button"
          className={'scrim ' + (menu ? 'scrim-open' : '')}
          aria-label="Close navigation"
          tabIndex={menu ? 0 : -1}
          aria-hidden={!menu}
          onClick={() => setMenu(false)}
        />

        <aside
          id="workspace-sidebar"
          className={'sidebar ' + (menu ? 'sidebar-open' : '')}
          aria-label="Workspace navigation"
        >
          <div className="sidebar-brand-row">
            <Link to="/dashboard" className="brand-link" onClick={() => setMenu(false)}>
              <Brand />
            </Link>
            <button
              ref={closeBtnRef}
              type="button"
              className="mobile-close icon-btn"
              onClick={() => setMenu(false)}
              aria-label="Close navigation"
            >
              <X size={20} />
            </button>
          </div>

          <nav className="sidebar-nav" aria-label="Primary navigation">
            {groups.map((group) => (
              <div className="nav-group" role="group" aria-labelledby={group.id} key={group.id}>
                <div className="nav-caption" id={group.id}>
                  {group.heading}
                </div>
                <div className="nav-list">
                  {group.items.map(({ path, label, Icon }) => (
                    <NavLink
                      key={path}
                      to={path}
                      end={path === '/dashboard'}
                      onClick={() => setMenu(false)}
                    >
                      <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                      <span>{label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          <div className="sidebar-foot">
            <NavLink
              to="/profile"
              className="sidebar-profile"
              onClick={() => setMenu(false)}
              title="Open profile"
            >
              <div className="avatar" aria-hidden="true">
                {user.name[0]?.toUpperCase() ?? '?'}
              </div>
              <div className="sidebar-profile-meta">
                <b>{user.name}</b>
                <small>{roleLabel(user.role)}</small>
              </div>
            </NavLink>
            <button
              type="button"
              className="icon-btn sidebar-signout"
              onClick={signout}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </aside>

        <div className="workspace">
          <header className="topbar">
            <div className="top-left">
              <button
                ref={menuBtnRef}
                type="button"
                className="menu-btn icon-btn"
                onClick={() => setMenu(true)}
                aria-label="Open navigation"
                aria-expanded={menu}
                aria-controls="workspace-sidebar"
              >
                <Menu size={21} aria-hidden="true" />
              </button>

              <div className="top-context">
                {meta.crumbs.length > 0 && (
                  <nav className="breadcrumbs" aria-label="Breadcrumb">
                    {meta.crumbs.map((crumb, idx) => (
                      <span className="crumb" key={`${crumb.label}-${idx}`}>
                        {crumb.to ? (
                          <Link to={crumb.to}>{crumb.label}</Link>
                        ) : (
                          <span>{crumb.label}</span>
                        )}
                        <ChevronRight size={12} aria-hidden="true" />
                      </span>
                    ))}
                  </nav>
                )}
                <span className="top-title">{meta.title}</span>
              </div>
            </div>

            <div className="top-right">
              <label className="cohort-select">
                <Layers3 size={15} aria-hidden="true" />
                <select
                  aria-label="Active cohort"
                  value={cohortId}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  <option value="" disabled>
                    {activeCohorts.length ? 'Select cohort' : 'No active cohort'}
                  </option>
                  {activeCohorts.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} aria-hidden="true" />
              </label>
            </div>
          </header>

          <main id="main-content" className="content" tabIndex={-1}>
            <Feedback error={error} />
            {!!data.error && <Feedback error={data.error} />}
            <Outlet />
          </main>

          {saved && (
            <div className="toast" role="status">
              <Feedback success />
            </div>
          )}
        </div>
      </div>
    </CohortContext.Provider>
  );
}

export function NoCohort({ children }: { children?: ReactNode }) {
  return (
    <div className="empty">
      <Layers3 size={24} />
      <p>{children ?? 'Select or create an active cohort to continue.'}</p>
    </div>
  );
}
