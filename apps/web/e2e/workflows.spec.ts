import { expect, test, type Page } from '@playwright/test';

const login = async (page: Page, who: string) => {
  await page.goto('/login/');
  await page.getByLabel('Email').fill(`${who}@propertysphere.demo`);
  await page.getByLabel('Password').fill('Demo@1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/dashboard**');
};

test('public discovery: search with filters and open a listing', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /first inquiry to final deposit/ })).toBeVisible();
  await page.getByLabel('City').fill('Chandigarh');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('region', { name: 'Map of properties' })).toBeVisible();
  await page.getByLabel('Max ₹').fill('30000');
  await page.getByRole('button', { name: 'Apply' }).click();
  const first = page.locator('a[href*="/listing/?id="]').first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByText('Sign in as a tenant')).toBeVisible();
});

test('owner sees portfolio dashboard and analytics', async ({ page }) => {
  await login(page, 'owner');
  await expect(page.getByText('Occupancy').first()).toBeVisible();
  await page.getByRole('link', { name: 'Analytics' }).click();
  await expect(page.getByRole('heading', { name: 'Portfolio analytics' })).toBeVisible();
  await expect(page.getByText('Area analytics')).toBeVisible();
});

test('active tenant sees lease, rent schedule and can open maintenance form', async ({ page }) => {
  await login(page, 'tenant');
  await page.getByRole('link', { name: 'My lease' }).click();
  await page.locator('a[href*="/leases/detail/?id="]').first().click();
  await expect(page.getByRole('heading', { name: 'Rent schedule' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pay' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Maintenance' }).click();
  await expect(page.getByText('Kitchen sink leaking')).toBeVisible();
});

test('facility manager navigation is restricted and API denies lease access', async ({ page }) => {
  await login(page, 'facility');
  const nav = page.getByRole('navigation', { name: 'App' });
  await expect(nav.getByRole('link')).toHaveCount(2);
  await page.goto('/leases/');
  await expect(page.getByRole('alert').first()).toContainText('do not have access');
});

test('prospective tenant can send an inquiry from a listing', async ({ page }) => {
  await login(page, 'prospect');
  await page.goto('/search/');
  await page.locator('a[href*="/listing/?id="]').first().click();
  await page.getByLabel('Message').fill('Is the society pet friendly?');
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Inquiry sent' })).toBeVisible();
});
