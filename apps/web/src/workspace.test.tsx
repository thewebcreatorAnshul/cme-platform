// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, Protected } from './auth';
import { Layout } from './layout';
import { Tasks, Announcements, AttendancePage, SubmissionDetail, SubmitWork } from './pages';
import { MemberSelector, type SelectableMember } from './member-selector';
import { Guard } from './public';
import * as api from './api';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderWorkspace(
  role: api.Role,
  initialPath: string,
  canManageCohort: boolean,
  extraRoutes?: Record<string, unknown>,
) {
  vi.spyOn(api, 'getMe').mockResolvedValue({
    id: 'user-1',
    name: role + ' User',
    username: role.toLowerCase(),
    email: role.toLowerCase() + '@example.test',
    role,
    active: true,
  });

  const cohorts = [
    { _id: 'cohort-1', name: 'Cohort Alpha', active: true, canManage: canManageCohort },
  ];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/cohorts')) {
      return { ok: true, status: 200, json: async () => ({ data: cohorts }) } as Response;
    }
    if (url.includes('/api/tasks?')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { items: [], total: 0, page: 1, limit: 30 } }),
      } as Response;
    }
    if (url.includes('/api/announcements?')) {
      return { ok: true, status: 200, json: async () => ({ data: [] }) } as Response;
    }
    if (extraRoutes) {
      for (const [pattern, handler] of Object.entries(extraRoutes)) {
        if (url.includes(pattern)) {
          const result = (typeof handler === 'function' ? await handler(url, init) : handler) as {
            status: number;
            data?: unknown;
            error?: string;
          };
          return {
            ok: result.status < 400,
            status: result.status,
            json: async () =>
              result.status < 400
                ? { data: result.data }
                : { error: { message: result.error || 'Error' } },
          } as Response;
        }
      }
    }
    return { ok: true, status: 200, json: async () => ({ data: {} }) } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <AuthProvider>
          <Routes>
            <Route element={<Protected />}>
              <Route element={<Layout />}>
                <Route path="/tasks" element={<Tasks />} />
                <Route path="/tasks/:id/submit" element={<SubmitWork />} />
                <Route path="/submissions" element={<div>Submissions Page</div>} />
                <Route path="/submissions/:id" element={<SubmissionDetail />} />
                <Route path="/announcements" element={<Announcements />} />
                <Route path="/attendance" element={<AttendancePage />} />
                <Route
                  path="/audit"
                  element={
                    <Guard permission="audit">
                      <div>Audit Page</div>
                    </Guard>
                  }
                />
              </Route>
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetchMock;
}

describe('Workspace role gates and submission workflows', () => {
  it('hides management controls and routes for CORE_TEAM without canManage', async () => {
    renderWorkspace('CORE_TEAM', '/tasks', false);
    expect(await screen.findByText('My tasks')).toBeTruthy();
    expect(screen.queryByText('Create task')).toBeNull();
    expect(screen.queryByText('Review queue')).toBeNull();
    expect(screen.queryByText('Audit log')).toBeNull();
    expect(screen.queryByText('My submissions')).toBeNull();
  });

  it('shows management controls for CORE_TEAM with canManage', async () => {
    renderWorkspace('CORE_TEAM', '/tasks', true);
    expect(await screen.findByText('Task management')).toBeTruthy();
    expect(screen.getByText('Create task')).toBeTruthy();
    expect(screen.getByText('Review queue')).toBeTruthy();
    expect(screen.getByText('Audit log')).toBeTruthy();
  });

  it('blocks non-managing CORE_TEAM from /audit guard', async () => {
    renderWorkspace('CORE_TEAM', '/audit', false);
    expect(await screen.findByText('Access denied')).toBeTruthy();
  });

  it('disables points unless APPROVED and isolates review errors', async () => {
    renderWorkspace('FOUNDER', '/submissions/sub-1', true, {
      '/api/submissions/sub-1/reviews': () => ({
        status: 400,
        error: 'Review validation failed',
      }),
      '/api/submissions/sub-1': {
        status: 200,
        data: {
          _id: 'sub-1',
          userId: 'intern-99',
          cohortId: 'cohort-1',
          status: 'SUBMITTED',
          task: { title: 'Test task', maxPoints: 20 },
          user: { name: 'Intern Name' },
          versions: [{ _id: 'v1', version: 1, text: 'Work', urls: [], assets: [] }],
          reviews: [],
        },
      },
    });

    const decisionSelect = (await screen.findByLabelText('Decision')) as HTMLSelectElement;
    const pointsInput = screen.getByLabelText('Points (maximum 20)') as HTMLInputElement;
    expect(pointsInput.disabled).toBe(true);

    fireEvent.change(decisionSelect, { target: { value: 'APPROVED' } });
    expect(pointsInput.disabled).toBe(false);
    fireEvent.change(pointsInput, { target: { value: '15' } });

    fireEvent.change(decisionSelect, { target: { value: 'REVISION' } });
    expect(pointsInput.disabled).toBe(true);
    expect(pointsInput.value).toBe('0');

    fireEvent.change(screen.getByLabelText('Feedback'), { target: { value: 'Needs detail' } });
    fireEvent.click(screen.getByText('Save review'));
    expect(await screen.findByText('Review validation failed')).toBeTruthy();
  });

  it('allows interns to submit multiple project URLs', async () => {
    const fetchMock = renderWorkspace('INTERN', '/tasks/task-1/submit', false, {
      '/api/tasks/task-1/submission': (_url: string, init?: RequestInit) => ({
        status: 201,
        data: JSON.parse(String(init?.body ?? '{}')),
      }),
      '/api/tasks/task-1': {
        status: 200,
        data: { _id: 'task-1', title: 'Multi URL task', status: 'PUBLISHED' },
      },
    });

    fireEvent.change(await screen.findByLabelText('Work summary'), { target: { value: 'Done' } });
    fireEvent.change(screen.getByLabelText('Project URL 1'), {
      target: { value: 'https://example.test/1' },
    });
    fireEvent.click(screen.getByText('Add URL'));
    fireEvent.change(screen.getByLabelText('Project URL 2'), {
      target: { value: 'https://example.test/2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit work' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/tasks/task-1/submission',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            text: 'Done',
            urls: ['https://example.test/1', 'https://example.test/2'],
            assets: [],
          }),
        }),
      ),
    );
  });

  it('supports MemberSelector role Select All, individual deselection, multi-role selection, and excludes Admin', () => {
    const sampleMembers: SelectableMember[] = [
      { id: 'u-admin', name: 'Hidden Admin', username: 'admin', email: 'a@test.com', role: 'ADMIN' },
      { id: 'u-int-1', name: 'Alice Intern', username: 'alice', email: 'alice@test.com', role: 'INTERN' },
      { id: 'u-int-2', name: 'Bob Intern', username: 'bob', email: 'bob@test.com', role: 'INTERN' },
      { id: 'u-hr-1', name: 'Carol HR', username: 'carol', email: 'carol@test.com', role: 'HR' },
    ];
    let current: string[] = [];
    const onChange = vi.fn((next: string[]) => {
      current = next;
    });

    const { rerender } = render(
      <MemberSelector members={sampleMembers} selectedIds={current} onChange={onChange} />,
    );
    // Admin is excluded
    expect(screen.queryByText('Hidden Admin')).toBeNull();
    expect(screen.getByText('Alice Intern')).toBeTruthy();
    expect(screen.getByText('Carol HR')).toBeTruthy();

    // Select All within Intern role
    fireEvent.click(screen.getByLabelText('Select all Intern'));
    expect(current).toEqual(['u-int-1', 'u-int-2']);

    rerender(<MemberSelector members={sampleMembers} selectedIds={current} onChange={onChange} />);
    // Also select all within HR (multi-role selection)
    fireEvent.click(screen.getByLabelText('Select all Hr'));
    expect(current).toEqual(['u-int-1', 'u-int-2', 'u-hr-1']);

    rerender(<MemberSelector members={sampleMembers} selectedIds={current} onChange={onChange} />);
    // Individual deselection after Select All
    fireEvent.click(screen.getByLabelText(/Alice Intern/));
    expect(current).toEqual(['u-int-2', 'u-hr-1']);
  });

  it('fixes Founder greeting when name looks like an internal username', () => {
    expect(
      api.greetingName({
        id: '1',
        name: 'CME_interns',
        username: 'pranjal_agarwal',
        email: 'f@test.com',
        role: 'FOUNDER',
        active: true,
      }),
    ).toBe('Founder');
    expect(
      api.greetingName({
        id: '1',
        name: 'Pranjal Agarwal',
        username: 'pranjal_agarwal',
        email: 'f@test.com',
        role: 'FOUNDER',
        active: true,
      }),
    ).toBe('Pranjal');
  });

  it('hides attendance marking controls from non-Founder/Admin roles', async () => {
    renderWorkspace('HR', '/attendance', true, {
      '/api/attendance?': { status: 200, data: [] },
    });
    expect(await screen.findByText(/View your own attendance history/i)).toBeTruthy();
    expect(screen.queryByText('Mark attendance')).toBeNull();
    expect(screen.queryByLabelText('Filter member')).toBeNull();
  });
});
