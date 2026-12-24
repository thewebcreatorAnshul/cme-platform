import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, Protected } from './auth';
import { Layout } from './layout';
import { Login, Guard } from './public';
import {
  Dashboard,
  Tasks,
  TaskDetail,
  SubmitWork,
  Submissions,
  SubmissionDetail,
  Reviews,
  UsersPage,
  CohortsPage,
  AttendancePage,
  Leaderboard,
  Announcements,
  AuditLog,
  Profile,
  NotFound,
} from './pages';
import './style.css';

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: 15000 },
    mutations: { retry: false },
  },
});
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route element={<Protected />}>
              <Route element={<Layout />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/tasks" element={<Tasks />} />
                <Route path="/tasks/:id" element={<TaskDetail />} />
                <Route path="/tasks/:id/submit" element={<SubmitWork />} />
                <Route path="/submissions" element={<Submissions />} />
                <Route path="/submissions/:id" element={<SubmissionDetail />} />
                <Route
                  path="/reviews"
                  element={
                    <Guard permission="review">
                      <Reviews />
                    </Guard>
                  }
                />
                <Route
                  path="/users"
                  element={
                    <Guard permission="users">
                      <UsersPage />
                    </Guard>
                  }
                />
                <Route
                  path="/cohorts"
                  element={
                    <Guard permission="users">
                      <CohortsPage />
                    </Guard>
                  }
                />
                <Route
                  path="/audit"
                  element={
                    <Guard permission="audit">
                      <AuditLog />
                    </Guard>
                  }
                />
                <Route path="/attendance" element={<AttendancePage />} />
                <Route path="/leaderboard" element={<Leaderboard />} />
                <Route path="/announcements" element={<Announcements />} />
                <Route path="/profile" element={<Profile />} />
              </Route>
            </Route>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
