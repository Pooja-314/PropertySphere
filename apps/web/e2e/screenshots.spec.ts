import { test, type Page } from '@playwright/test';
// Captures real application screenshots for the submission documents. Run with SCREENSHOTS=1.
test.skip(!process.env.SCREENSHOTS, 'screenshots only on demand');
const out = (n: string) => `../../docs/submission/screenshots/${n}.png`;
const login = async (page: Page, who: string) => {
  await page.goto('/login/'); await page.getByLabel('Email').fill(`${who}@propertysphere.demo`); await page.getByLabel('Password').fill('Demo@1234');
  await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForURL('**/dashboard**'); await page.waitForLoadState('networkidle');
};
const shot = async (page: Page, path: string, name: string) => { await page.goto(path); await page.waitForLoadState('networkidle'); await page.waitForTimeout(600); await page.screenshot({ path: out(name), fullPage: false }); };

test.use({ viewport: { width: 1440, height: 900 } });
test('capture', async ({ page }) => {
  test.setTimeout(180_000);
  await shot(page, '/', '01-landing');
  await shot(page, '/search/?city=Chandigarh', '02-search');
  await page.locator('a[href*="/listing/?id="]').first().click(); await page.waitForTimeout(800); await page.screenshot({ path: out('03-listing-details') });
  await shot(page, '/login/', '04-login');
  await login(page, 'owner'); await page.screenshot({ path: out('05-owner-dashboard') });
  await shot(page, '/properties/', '06-properties');
  await page.locator('a[href*="/properties/detail/?id="]').first().click(); await page.waitForTimeout(800); await page.screenshot({ path: out('07-property-units') });
  await shot(page, '/listings/', '08-listings');
  await shot(page, '/applications/', '09-applications');
  await shot(page, '/leases/', '10-leases');
  await shot(page, '/rent/', '11-rent');
  await shot(page, '/deposits/', '12-deposits');
  await shot(page, '/payments/', '13-payments-reconciliation');
  await shot(page, '/analytics/', '14-analytics');
  await login(page, 'broker'); await page.screenshot({ path: out('15-broker-crm') });
  await shot(page, '/inquiries/', '16-inquiries');
  await shot(page, '/visits/', '17-visits');
  await login(page, 'tenant'); await page.screenshot({ path: out('18-active-tenant-dashboard') });
  await page.goto('/leases/'); await page.locator('a[href*="/leases/detail/?id="]').first().click(); await page.waitForTimeout(800); await page.screenshot({ path: out('19-lease-detail') });
  await shot(page, '/maintenance/', '20-tenant-maintenance');
  await login(page, 'prospect'); await page.screenshot({ path: out('21-prospective-tenant-dashboard') });
  await login(page, 'facility'); await page.screenshot({ path: out('22-facility-dashboard') });
  await shot(page, '/maintenance/', '23-work-orders');
  await login(page, 'admin'); await page.screenshot({ path: out('24-admin-dashboard') });
  await shot(page, '/admin/', '25-admin-users');
  await shot(page, '/notifications/', '26-notifications');
});
