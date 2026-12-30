import { expect, test } from '@playwright/test';

const enabled = (value: string | undefined) => value === '1';

test('production build matches injected analytics and MENY flags', async ({ page }) => {
  test.skip(process.env.EXPECT_PRODUCTION_CONFIG !== '1', 'Runs only against the production artifact');

  const analyticsEnabled = enabled(process.env.EXPECT_ANALYTICS_ENABLED);
  const menyEnabled = enabled(process.env.EXPECT_MENY_ENABLED);
  const posthogHost = process.env.EXPECT_POSTHOG_HOST?.trim();
  const analyticsChunks: string[] = [];
  const posthogRequests: string[] = [];
  const posthogBodies: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/assets/applicationinsights-web-')) analyticsChunks.push(request.url());
  });
  await page.route(/(?:dc\.services\.visualstudio\.com|applicationinsights\.azure\.com)/, (route) =>
    route.abort()
  );
  // Count PostHog traffic (proxy or direct) without sending CI events to the production project.
  const posthogPattern = posthogHost
    ? new RegExp(`(?:posthog\\.com|${posthogHost.replace(/^https:\/\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`)
    : /posthog\.com/;
  await page.route(posthogPattern, (route) => {
    posthogRequests.push(route.request().url());
    const body = route.request().postData();
    if (body) posthogBodies.push(body);
    return route.abort();
  });

  await page.goto('/?gjester=12');

  if (menyEnabled) await expect(page.getByTestId('meny-cart-button')).toBeVisible();
  else await expect(page.getByTestId('meny-cart-button')).toHaveCount(0);

  if (posthogHost) {
    await expect.poll(() => posthogRequests.some((url) => url.startsWith(posthogHost))).toBe(true);
  }
  expect(await page.evaluate(() => document.cookie)).not.toMatch(/ph_/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('ph_')))).toEqual([]);
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('ph_')))).toEqual([]);

  if (analyticsEnabled) {
    await expect.poll(() => analyticsChunks.length).toBeGreaterThan(0);
  } else {
    await page.waitForTimeout(500);
    expect(analyticsChunks).toHaveLength(0);
  }

  // Prerendered guides carry the cookieless PostHog pageview beacon (no app
  // bundle there), and it must not store anything either.
  if (posthogHost) {
    const before = posthogRequests.length;
    await page.goto('/guider/hvor-mye-mat-til-barnebursdag?utm_source=e2e-test&gjester=12');
    await expect
      .poll(() => posthogRequests.slice(before).some((url) => url.startsWith(posthogHost) && url.includes('/i/v0/e/')))
      .toBe(true);
    // The beacon preserves allow-listed utm_* (campaign attribution) with an
    // in-memory session id, and strips every other query parameter.
    const guidePageview = posthogBodies
      .map((body) => {
        try {
          return JSON.parse(body);
        } catch {
          return null;
        }
      })
      .find((payload) => payload?.event === '$pageview' && payload?.properties?.surface === 'prerendered');
    expect(guidePageview?.properties?.utm_source).toBe('e2e-test');
    expect(guidePageview?.properties?.$session_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(guidePageview)).not.toContain('gjester');
    expect(await page.evaluate(() => document.cookie)).not.toMatch(/ph_/);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('ph_')))).toEqual([]);
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('ph_')))).toEqual([]);
  }
});
