// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, Protected } from './auth';
import { Dialog } from './components';
import { Login } from './public';
import * as api from './api';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function mount(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route element={<Protected />}>
              <Route path="/private" element={<div>Private workspace</div>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('Login and route protection', () => {
  it('renders the login form', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValue(null);
    mount('/login');
    expect(await screen.findByText('Welcome back')).toBeTruthy();
    expect(screen.getByText('Sign in')).toBeTruthy();
  });
  it('validates empty login fields', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValue(null);
    mount('/login');
    fireEvent.click(await screen.findByText('Sign in'));
    expect(await screen.findByText('Enter your username or email')).toBeTruthy();
    expect(await screen.findByText('Enter your password')).toBeTruthy();
  });
  it('redirects unauthenticated users from protected pages', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValue(null);
    mount('/private');
    await waitFor(() => expect(screen.getByText('Welcome back')).toBeTruthy());
    expect(screen.queryByText('Private workspace')).toBeNull();
  });
  it('submits a valid Zod 4 login form and returns to the protected route', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValue(null);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          id: 'test',
          name: 'Test',
          username: 'test',
          email: 'test@example.test',
          role: 'INTERN',
          active: true,
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    mount('/private');
    await screen.findByText('Welcome back');
    fireEvent.change(screen.getByLabelText('Username or email'), { target: { value: 'test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'test-password' } });
    fireEvent.click(screen.getByText('Sign in'));
    expect(await screen.findByText('Private workspace')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('mounts Dialog cleanly under React StrictMode without showModal errors', () => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      if (this.open) throw new Error('Already open');
      this.setAttribute('open', '');
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
    render(
      <React.StrictMode>
        <Dialog title="Strict modal" close={() => {}}>
          <p>Modal body</p>
        </Dialog>
      </React.StrictMode>,
    );
    expect(screen.getByText('Strict modal')).toBeTruthy();
  });

  it('redirects to login when an authenticated API call returns 401 after refresh failure', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      name: 'User',
      username: 'user',
      email: 'user@example.test',
      role: 'INTERN',
      active: true,
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: { message: 'Session revoked' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function Trigger() {
      return <button onClick={() => api.api('/tasks').catch(() => {})}>Fetch tasks</button>;
    }
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/private']}>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route element={<Protected />}>
                <Route path="/private" element={<Trigger />} />
              </Route>
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByText('Fetch tasks'));
    await waitFor(() => expect(screen.getByText('Welcome back')).toBeTruthy());
  });
});
