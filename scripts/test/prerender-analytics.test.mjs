import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { prerenderAnalyticsSnippet } from '../prerender-analytics.mjs';

test('no PostHog key means no analytics on prerendered pages', () => {
  assert.equal(prerenderAnalyticsSnippet({}), '');
  assert.equal(prerenderAnalyticsSnippet({ VITE_POSTHOG_KEY: '  ' }), '');
});

test('snippet is a cookieless pageview beacon through the reverse proxy', () => {
  const html = prerenderAnalyticsSnippet({ VITE_POSTHOG_KEY: 'phc_test' });
  assert.match(html, /data-kakeklar-analytics="posthog-cookieless"/);
  assert.match(html, /https:\/\/yes\.salnikov\.no\/i\/v0\/e\//);
  assert.match(html, /send\('\$pageview'/);
  assert.match(html, /send\('\$pageleave'/);
  assert.match(html, /distinct_id: '\$posthog_cookieless'/);
  assert.match(html, /\$cookieless_mode: true/);
  assert.match(html, /\$process_person_profile: false/);
  assert.match(html, /\$session_id: sessionId/);
  // Campaign parameters are allow-listed; nothing is stored on the device.
  assert.match(html, /'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'/);
  assert.doesNotMatch(html, /location\.href|document\.cookie|localStorage|sessionStorage/);
});

// Run the inline beacon with a fake page and capture what it would POST.
function runBeacon(search, referrer = '') {
  const html = prerenderAnalyticsSnippet({ VITE_POSTHOG_KEY: 'phc_test' });
  const script = html.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
  const requests = [];
  const listeners = {};
  let uuidCounter = 0;
  const sandbox = {
    URL,
    URLSearchParams,
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuidCounter).padStart(12, '0')}` },
    location: {
      host: 'kakeklar.no',
      origin: 'https://kakeklar.no',
      pathname: '/guider/hvor-mye-mat-til-barnebursdag',
      search
    },
    document: { title: 'Guide', referrer },
    navigator: { userAgent: 'Mozilla/5.0 (test) Chrome/131.0' },
    fetch: (url, options) => {
      requests.push({ url, payload: JSON.parse(options.body) });
      return Promise.resolve();
    },
    addEventListener: (name, handler) => {
      listeners[name] = handler;
    }
  };
  vm.runInNewContext(script, sandbox);
  return { requests, listeners };
}

test('beacon preserves sanitised utm_* and strips every other parameter', () => {
  const { requests } = runBeacon(
    '?utm_source=battle-test&utm_medium=email&utm_campaign=januar%202027' +
      '&gjester=12&alder=7&utm_term=someone%40example.com&ref=secret',
    'https://www.google.com/search?q=barnebursdag'
  );
  assert.equal(requests.length, 1);
  const { payload } = requests[0];
  assert.equal(payload.event, '$pageview');
  assert.equal(payload.distinct_id, '$posthog_cookieless');
  // Required cookieless hash input; ingestion drops the event without it
  // (cookieless_missing_user_agent) and strips it before storage.
  assert.equal(payload.properties.$raw_user_agent, 'Mozilla/5.0 (test) Chrome/131.0');
  assert.equal(payload.properties.$host, 'kakeklar.no');
  assert.equal(payload.properties.utm_source, 'battle-test');
  assert.equal(payload.properties.utm_medium, 'email');
  assert.equal(payload.properties.utm_campaign, 'januar 2027');
  // An address-shaped utm value is dropped, as are non-utm parameters.
  assert.equal(payload.properties.utm_term, undefined);
  assert.equal(payload.properties.gjester, undefined);
  assert.equal(
    payload.properties.$current_url,
    'https://kakeklar.no/guider/hvor-mye-mat-til-barnebursdag' +
      '?utm_source=battle-test&utm_medium=email&utm_campaign=januar%202027'
  );
  assert.ok(!JSON.stringify(payload).includes('gjester'));
  assert.ok(!JSON.stringify(payload).includes('example.com'));
  // Referrer reduced to origin + path (search terms never sent).
  assert.equal(payload.properties.$referrer, 'https://www.google.com/search');
  assert.match(payload.properties.$session_id, /^[0-9a-f-]{36}$/);
  assert.match(payload.properties.$pageview_id, /^[0-9a-f-]{36}$/);
  assert.equal(payload.properties.surface, 'prerendered');
});

test('pageleave pairs with the pageview session, once', () => {
  const { requests, listeners } = runBeacon('?utm_source=battle-test');
  listeners.pagehide();
  listeners.pagehide();
  assert.equal(requests.length, 2);
  const [pageview, pageleave] = requests.map((r) => r.payload);
  assert.equal(pageleave.event, '$pageleave');
  assert.equal(pageleave.properties.$session_id, pageview.properties.$session_id);
  assert.equal(pageleave.properties.$prev_pageview_id, pageview.properties.$pageview_id);
  assert.equal(
    pageleave.properties.$prev_pageview_pathname,
    '/guider/hvor-mye-mat-til-barnebursdag'
  );
  assert.equal(pageleave.properties.utm_source, 'battle-test');
  assert.equal(typeof pageleave.properties.duration_seconds, 'number');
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
