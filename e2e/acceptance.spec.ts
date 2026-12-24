import { test, expect, type Page } from '@playwright/test';

const founderPassword = process.env.E2E_PASSWORD || 'CmeAcceptanceTest!2026';
const internPassword = 'InternAcceptance!2026';
const updatedInternPassword = 'InternUpdatedPass!2026';

async function signIn(page: Page, identity: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(identity);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe('CME Platform E2E Acceptance & Responsive Audit', () => {
  test('rejects invalid credentials and supports login/logout', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Username or email').fill('e2efounder');
    await page.getByLabel('Password', { exact: true }).fill('WrongPassword!123');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText(/invalid login details/i);

    await signIn(page, 'e2efounder', founderPassword);
    await expect(page.getByRole('heading', { name: /Welcome, E2E/ })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('redirects unauthenticated users and runs full founder-to-intern workflow', async ({
    page,
  }) => {
    // 1. Protected route redirect
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Welcome back')).toBeVisible();

    // 2. Founder sign in & cohort/user/task creation & task editing
    await signIn(page, 'e2efounder', founderPassword);
    await expect(page.getByRole('heading', { name: /Welcome, E2E/ })).toBeVisible();

    await page.getByRole('link', { name: 'Cohorts', exact: true }).click();
    await page.getByRole('button', { name: 'Create cohort' }).click();
    await page.getByLabel('Cohort name').fill('Winter E2E');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('cell', { name: 'Winter E2E', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Users', exact: true }).click();
    await page.getByRole('button', { name: 'Create user' }).click();
    await page.getByLabel('Full name').fill('Alice Intern');
    await page.getByLabel('Email').fill('alice.e2e@example.test');
    await page.getByLabel('Username').fill('alice_e2e');
    await page.getByLabel('Temporary password (12+ characters)').fill(internPassword);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('cell', { name: 'Alice Intern', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Cohorts', exact: true }).click();
    await page.getByRole('button', { name: 'Members' }).first().click();
    await page.getByRole('button', { name: 'Add member' }).click();
    await page
      .getByRole('dialog', { name: 'Add cohort member' })
      .locator('select[name="userId"]')
      .selectOption({ label: 'Alice Intern · alice_e2e' });
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('cell', { name: 'Alice Intern', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Add member' }).click();
    await page
      .getByRole('dialog', { name: 'Add cohort member' })
      .locator('select[name="userId"]')
      .selectOption({ label: 'E2E Founder · e2efounder' });
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('cell', { name: 'E2E Founder', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Tasks', exact: true }).click();
    await page.getByRole('button', { name: 'Create task' }).click();
    const taskDialog = page.getByRole('dialog');
    await taskDialog.getByLabel('Title').fill('Build Landing Page');
    await taskDialog.getByLabel('Maximum points').fill('25');
    await taskDialog.locator('select[name="status"]').selectOption('PUBLISHED');
    await taskDialog.getByLabel('Publish to the entire cohort').check();
    await taskDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('link', { name: 'Build Landing Page' })).toBeVisible();

    // Edit task description
    await page.getByRole('button', { name: 'Edit Build Landing Page' }).click();
    const editDialog = page.getByRole('dialog');
    await editDialog.getByLabel('Description').fill('Build a responsive institutional page.');
    await editDialog.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('link', { name: 'Build Landing Page' }).click();
    await expect(page.getByText('Build a responsive institutional page.')).toBeVisible();

    // Announcements: create Normal (entire cohort) and Urgent (selected members) — no publish status field
    await page.getByRole('link', { name: 'Announcements', exact: true }).click();
    await page.getByRole('button', { name: 'New announcement' }).first().click();
    const pubNotice = page.getByRole('dialog');
    await pubNotice.getByLabel('Title').fill('Welcome Notice');
    await pubNotice.getByLabel('Description').fill('Kickoff starts Monday.');
    await pubNotice.locator('select[name="priority"]').selectOption('NORMAL');
    await pubNotice.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Welcome Notice')).toBeVisible();

    await page.getByRole('button', { name: 'New announcement' }).click();
    const urgentNotice = page.getByRole('dialog');
    await urgentNotice.getByLabel('Title').fill('Urgent Leader Note');
    await urgentNotice.getByLabel('Description').fill('Founder only update.');
    await urgentNotice.locator('select[name="priority"]').selectOption('URGENT');
    await urgentNotice.getByLabel('Selected members').check();
    await urgentNotice.getByLabel('Select all Founder').check();
    await urgentNotice.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Urgent Leader Note')).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    // 3. Intern sign in, role-based nav check, unauthorized route check, announcements check
    await signIn(page, 'alice_e2e', internPassword);
    await expect(page.getByRole('link', { name: 'My submissions' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Review queue' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Users' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Cohorts' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0);

    await page.goto('/users');
    await expect(page.getByText('Access denied')).toBeVisible();

    await page.getByRole('link', { name: 'Announcements' }).click();
    await expect(page.getByText('Welcome Notice')).toBeVisible();
    await expect(page.getByText('Urgent Leader Note')).toHaveCount(0);

    // Intern submits work with multiple URLs
    await page.getByRole('link', { name: 'Tasks', exact: true }).click();
    await page.getByRole('link', { name: 'Build Landing Page' }).click();
    await page.getByRole('link', { name: 'Submit work' }).click();
    await page.getByLabel('Work summary').fill('Initial implementation complete.');
    await page.getByLabel('Project URL 1').fill('https://example.test/pr/1');
    await page.getByRole('button', { name: 'Add URL' }).click();
    await page.getByLabel('Project URL 2').fill('https://example.test/demo');
    await page.getByRole('button', { name: 'Submit work' }).click();
    await expect(page).toHaveURL(/\/submissions$/);
    await expect(page.getByText('SUBMITTED')).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    // 4. Founder requests revision first (tests revision workflow & non-blocking review)
    await signIn(page, 'e2efounder', founderPassword);
    await page.getByRole('link', { name: 'Review queue', exact: true }).click();
    await page.getByRole('link', { name: 'Review', exact: true }).first().click();

    const pointsInput = page.getByLabel(/Points \(maximum 25\)/);
    await page.getByLabel('Decision').selectOption('REVISION');
    await expect(pointsInput).toBeDisabled();
    await page.getByLabel('Feedback').fill('Please add accessibility notes.');
    await page.getByRole('button', { name: 'Save review' }).click();
    await expect(page.getByText('Please add accessibility notes.')).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    // 5. Intern submits revision
    await signIn(page, 'alice_e2e', internPassword);
    await page.getByRole('link', { name: 'My submissions' }).click();
    await page.getByRole('link', { name: 'Details' }).first().click();
    await page.getByRole('button', { name: 'Submit revision' }).click();
    const revDialog = page.getByRole('dialog');
    await revDialog.getByLabel('Work summary').fill('Updated with accessibility notes.');
    await revDialog.getByRole('button', { name: 'Submit revision' }).click();
    await expect(page.getByText('Updated with accessibility notes.')).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    // 6. Founder approves with confirmation dialog, checks history, leaderboard, attendance & audit
    await signIn(page, 'e2efounder', founderPassword);
    await page.getByRole('link', { name: 'Review queue', exact: true }).click();
    await page.getByRole('link', { name: 'Review', exact: true }).first().click();

    const approvePoints = page.getByLabel(/Points \(maximum 25\)/);
    await page.getByLabel('Decision').selectOption('APPROVED');
    await expect(approvePoints).toBeEnabled();
    await approvePoints.fill('22');
    await page.getByLabel('Feedback').fill('Great clean work!');
    await page.getByRole('button', { name: 'Save review' }).click();

    const confirmDialog = page.getByRole('dialog', { name: 'Confirm approval' });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Confirm approval' }).click();
    await expect(page.getByText('Great clean work!')).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Primary navigation' })
      .getByRole('link', { name: 'Review queue', exact: true })
      .click();
    await page.getByLabel('Filter submission status').selectOption('APPROVED');
    await expect(page.getByText('Build Landing Page')).toBeVisible();

    await page.getByRole('link', { name: 'Leaderboard', exact: true }).click();
    await expect(page.getByText('#1').first()).toBeVisible();
    await expect(page.getByRole('cell', { name: '22', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Attendance', exact: true }).click();
    await page.getByRole('button', { name: 'Mark attendance' }).click();
    const attDialog = page.getByRole('dialog');
    await attDialog.getByLabel('Member').selectOption({ label: 'Alice Intern (Intern)' });
    await attDialog.getByRole('radio', { name: 'Present' }).check();
    await attDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('cell', { name: 'PRESENT', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Audit log', exact: true }).click();
    await expect(
      page.getByRole('cell', { name: 'Submission Reviewed', exact: true }).first(),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    // 7. Intern verifies updated submission status and changes password
    await signIn(page, 'alice_e2e', internPassword);
    await page.getByRole('link', { name: 'My submissions' }).click();
    await expect(page.getByText('APPROVED').first()).toBeVisible();

    await page.getByRole('link', { name: /Alice Intern/i }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await page.getByLabel('Current password').fill(internPassword);
    await page.getByLabel('New password (12+ characters)').fill(updatedInternPassword);
    await page.getByLabel('Confirm new password').fill(updatedInternPassword);
    await page.getByRole('button', { name: 'Change password and sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText(/password was updated/i)).toBeVisible();

    await signIn(page, 'alice_e2e', updatedInternPassword);
    await expect(page.getByRole('heading', { name: /Welcome, Alice/ })).toBeVisible();
  });

  for (const vp of [
    { name: 'mobile-360', width: 360, height: 800 },
    { name: 'mobile-390', width: 390, height: 844 },
    { name: 'tablet-768', width: 768, height: 1024 },
    { name: 'laptop-1024', width: 1024, height: 768 },
    { name: 'desktop-1366', width: 1366, height: 768 },
    { name: 'desktop-1920', width: 1920, height: 1080 },
  ]) {
    test(`renders cleanly without horizontal overflow on ${vp.name} (${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await signIn(page, 'e2efounder', founderPassword);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);

      if (vp.width <= 768) {
        await page.getByRole('button', { name: 'Open navigation' }).click();
        await expect(page.locator('aside.sidebar-open')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('aside.sidebar-open')).toHaveCount(0);
      }
    });
  }
});
