import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useId, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate, Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-react';
import { useAuth } from './auth';
import { Brand, useCohort } from './layout';
import { Feedback, Loading } from './components';
import { can } from './api';

const schema = z.object({
  identity: z.string().trim().min(1, 'Enter your username or email'),
  password: z.string().min(1, 'Enter your password'),
});
type LoginData = z.infer<typeof schema>;

type LoginLocationState = {
  from?: string;
  notice?: string;
} | null;

export function Login() {
  const { user, loading, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const state = loc.state as LoginLocationState;
  const [error, setError] = useState<unknown>(null);
  const [showPassword, setShowPassword] = useState(false);
  const identityId = useId();
  const passwordId = useId();
  const identityErrorId = useId();
  const passwordErrorId = useId();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginData>({ resolver: zodResolver(schema) });

  if (loading) return <Loading />;
  if (user) return <Navigate to={state?.from || '/dashboard'} replace />;

  async function submit(data: LoginData) {
    try {
      setError(null);
      await login(data.identity, data.password);
      nav(state?.from || '/dashboard', { replace: true });
    } catch (e) {
      setError(e);
    }
  }

  return (
    <div className="login-page">
      <section className="login-story" aria-label="Concept Made Easy platform introduction">
        <Brand />
        <div className="story-copy">
          <div className="eyebrow light">CONCEPT MADE EASY</div>
          <h1>Internship operations, structured in one place.</h1>
          <p>
            Coordinate cohorts, assignments, reviews, attendance, and performance inside a single
            workspace designed for CME teams and interns.
          </p>
          <div className="story-line" aria-hidden="true" />
        </div>
        <small>Concept Made Easy · Internship Management Platform</small>
      </section>

      <section className="login-form">
        <div className="login-inner">
          <div className="login-icon" aria-hidden="true">
            <ShieldCheck size={22} />
          </div>
          <div className="eyebrow">SECURE WORKSPACE</div>
          <h2>Welcome back</h2>
          <p>Sign in with your CME account to continue.</p>

          {state?.notice && (
            <div role="status" className="feedback success login-notice">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>{state.notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(submit)} className="form-stack" noValidate>
            <div className="field">
              <label htmlFor={identityId}>Username or email</label>
              <input
                id={identityId}
                {...register('identity')}
                autoComplete="username"
                aria-invalid={!!errors.identity}
                aria-describedby={errors.identity ? identityErrorId : undefined}
              />
              {errors.identity && (
                <em id={identityErrorId} role="alert">
                  {errors.identity.message}
                </em>
              )}
            </div>

            <div className="field">
              <label htmlFor={passwordId}>Password</label>
              <div className="password-wrap">
                <input
                  id={passwordId}
                  type={showPassword ? 'text' : 'password'}
                  {...register('password')}
                  autoComplete="current-password"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? passwordErrorId : undefined}
                />
                <button
                  type="button"
                  className="password-toggle icon-btn"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? (
                    <EyeOff size={17} aria-hidden="true" />
                  ) : (
                    <Eye size={17} aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password && (
                <em id={passwordErrorId} role="alert">
                  {errors.password.message}
                </em>
              )}
            </div>

            <Feedback error={error} />

            <button className="primary" type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <LoaderCircle className="spin" size={17} aria-hidden="true" /> Signing in…
                </>
              ) : (
                <>
                  Sign in <ArrowRight size={17} aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <p className="login-footnote">
            Accounts are provisioned by CME administrators. Contact your cohort coordinator if you
            need access.
          </p>
        </div>
      </section>
    </div>
  );
}

export function Guard({
  permission,
  children,
}: {
  permission: Parameters<typeof can>[1];
  children: ReactNode;
}) {
  const { user } = useAuth();
  const { canManageAny, loading } = useCohort();
  const needsCohortManage = permission === 'review' || permission === 'audit';
  if (user && needsCohortManage && loading && user.role === 'CORE_TEAM') {
    return <Loading />;
  }
  return user && can(user.role, permission, needsCohortManage ? canManageAny : true) ? (
    <>{children}</>
  ) : (
    <div className="panel">
      <div className="panel-body form-stack">
        <h1>Access denied</h1>
        <p className="muted">Your account does not have permission to open this page.</p>
        <Link to="/dashboard" className="secondary" style={{ justifySelf: 'start' }}>
          Return to dashboard
        </Link>
      </div>
    </div>
  );
}
