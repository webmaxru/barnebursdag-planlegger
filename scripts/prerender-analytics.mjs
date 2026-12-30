// Cookieless pageview beacon for prerendered content pages.
//
// The calculator loads posthog-js (src/lib/posthog.ts, cookieless_mode: 'always'),
// but guides/recipes/trust pages are static HTML with no app bundle, so they were
// invisible in analytics. This tiny inline beacon sends the same kind of event
// straight to the PostHog capture endpoint through the first-party reverse proxy:
//
// - no cookies, no localStorage/sessionStorage, no persistent identifier
// - distinct_id is PostHog's cookieless sentinel; the server derives the
//   privacy-preserving daily hash (cookieless tracking must be enabled in the
//   PostHog project, exactly as for the calculator)
// - only the path is sent: query string and fragment are stripped, so shared
//   plan links and search terms never reach analytics
//
// Enabled only when VITE_POSTHOG_KEY is present at build time (the same public
// project token Vite embeds in the calculator bundle). Without it, prerendered
// pages ship no analytics at all, matching local/dev builds.
export const DEFAULT_POSTHOG_HOST = 'https://yes.salnikov.no';

export function prerenderAnalyticsSnippet(env = process.env) {
  const key = (env.VITE_POSTHOG_KEY ?? '').trim();
  if (!key) return '';
  const host = ((env.VITE_POSTHOG_HOST ?? '').trim() || DEFAULT_POSTHOG_HOST).replace(/\/+$/, '');
  if (!/^https:\/\/[^/]+$/.test(host)) {
    throw new Error(`VITE_POSTHOG_HOST must be an https origin without a path, got: ${host}`);
  }
  // JSON.stringify keeps the build-time values safely quoted inside the script.
  return `<script data-kakeklar-analytics="posthog-cookieless">
      (function () {
        try {
          var payload = JSON.stringify({
            api_key: ${JSON.stringify(key)},
            event: '$pageview',
            distinct_id: '$posthog_cookieless',
            properties: {
              $cookieless_mode: true,
              $process_person_profile: false,
              $device_id: null,
              $lib: 'kakeklar-prerender',
              $host: location.host,
              $pathname: location.pathname,
              $current_url: location.origin + location.pathname,
              $title: document.title,
              $referrer: document.referrer || '$direct'
            }
          });
          fetch(${JSON.stringify(host + '/i/v0/e/')}, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            credentials: 'omit',
            keepalive: true
          }).catch(function () {});
        } catch (e) { /* analytics must never break the page */ }
      })();
    </script>`;
}
