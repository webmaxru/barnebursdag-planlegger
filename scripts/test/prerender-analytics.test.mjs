import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { prerenderAnalyticsSnippet } from '../prerender-analytics.mjs';

test('no PostHog key means no analytics on prerendered pages', () => {
  assert.equal(prerenderAnalyticsSnippet({}), '');
  assert.equal(prerenderAnalyticsSnippet({ VITE_POSTHOG_KEY: '  ' }), '');
});

test('snippet is a cookieless pageview beacon through the reverse proxy', () => {
  const html = prerenderAnalyticsSnippet({ VITE_POSTHOG_KEY: 'phc_test' });
  assert.match(html, /data-kakeklar-analytics="posthog-cookieless"/);
  assert.match(html, /https:\/\/yes\.salnikov\.no\/i\/v0\/e\//);
  assert.match(html, /event: '\$pageview'/);
  assert.match(html, /distinct_id: '\$posthog_cookieless'/);
  assert.match(html, /\$cookieless_mode: true/);
  assert.match(html, /\$process_person_profile: false/);
  // Path only: query string / fragment must never be sent.
  assert.match(html, /\$current_url: location\.origin \+ location\.pathname/);
  assert.doesNotMatch(html, /location\.search|location\.href|document\.cookie|localStorage|sessionStorage/);
});

test('host override is honoured and validated', () => {
  const html = prerenderAnalyticsSnippet({
    VITE_POSTHOG_KEY: 'phc_test',
    VITE_POSTHOG_HOST: 'https://eu.i.posthog.com/'
  });
  assert.match(html, /https:\/\/eu\.i\.posthog\.com\/i\/v0\/e\//);
  assert.throws(
    () => prerenderAnalyticsSnippet({ VITE_POSTHOG_KEY: 'phc_test', VITE_POSTHOG_HOST: 'http://example.com' }),
    /https origin/
  );
});

test('prerender keeps the AdSense meta but hides units unless opted in', () => {
  const src = fs.readFileSync('scripts/prerender.mjs', 'utf8');
  assert.match(src, /google-adsense-account/);
  assert.match(src, /VITE_ADSENSE_UNITS[^\n]*=== '1'/);
  assert.match(src, /if \(!adsenseUnits \|\| !AD_SECTIONS\.has\(page\.section\)\) return html;/);
  const adsTxt = fs.readFileSync('public/ads.txt', 'utf8');
  assert.match(adsTxt, /^google\.com, pub-6118980043742623, DIRECT, f08c47fec0942fa0$/m);
});
