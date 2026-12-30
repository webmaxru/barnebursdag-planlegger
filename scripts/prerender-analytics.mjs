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
//   PostHog project, exactly as for the calculator). Because the calculator
//   sends the same sentinel through the same proxy, the derived hash is the
//   same for the same browser on the same day, so a guide -> calculator
//   funnel joins on distinct_id (plus $referrer) without storing anything.
//   The hash inputs are day + IP + $host + $raw_user_agent: posthog-js sends
//   $raw_user_agent as a property, and ingestion silently drops cookieless
//   events without it (cookieless_missing_user_agent), so the beacon must
//   send it too. PostHog strips it (and the IP) before storing the event.
// - the query string is stripped except an allow-list of campaign parameters
//   (utm_source/medium/campaign/term/content), each sanitised and truncated,
//   so shared plan links and search terms never reach analytics but campaign
//   attribution survives. The referrer is likewise reduced to origin + path.
// - $session_id / $pageview_id are random ids held only in memory for this
//   page view, pairing the $pageview with a $pageleave on pagehide. They are
//   never stored, so they cannot (and must not) join across page loads;
//   cross-page joining is the cookieless hash above.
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
          var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
          var params = new URLSearchParams(location.search);
          var utm = {};
          var query = [];
          UTM_KEYS.forEach(function (name) {
            var value = (params.get(name) || '').trim().slice(0, 100);
            // Allow-list values too: plain campaign tokens only, so an
            // address, markup or free text in a utm_* parameter is dropped.
            if (/^[A-Za-z0-9][A-Za-z0-9._+\\- ]*$/.test(value)) {
              utm[name] = value;
              query.push(name + '=' + encodeURIComponent(value));
            }
          });
          var currentUrl =
            location.origin + location.pathname + (query.length ? '?' + query.join('&') : '');
          var referrer = '$direct';
          try {
            if (document.referrer) {
              var parsedReferrer = new URL(document.referrer);
              referrer = parsedReferrer.origin + parsedReferrer.pathname;
            }
          } catch (e) { /* keep $direct */ }
          function uuid() {
            try {
              return crypto.randomUUID();
            } catch (e) {
              return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
                var r = (Math.random() * 16) | 0;
                return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
              });
            }
          }
          var sessionId = uuid();
          var pageviewId = uuid();
          var startedAt = Date.now();
          var left = false;
          function send(event, extra) {
            var properties = Object.assign(
              {
                $cookieless_mode: true,
                $process_person_profile: false,
                $device_id: null,
                $lib: 'kakeklar-prerender',
                $host: location.host,
                $pathname: location.pathname,
                $current_url: currentUrl,
                $title: document.title,
                $referrer: referrer,
                $raw_user_agent: navigator.userAgent || '',
                surface: 'prerendered'
              },
              utm,
              extra
            );
            fetch(${JSON.stringify(host + '/i/v0/e/')}, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                api_key: ${JSON.stringify(key)},
                event: event,
                distinct_id: '$posthog_cookieless',
                properties: properties
              }),
              credentials: 'omit',
              keepalive: true
            }).catch(function () {});
          }
          function pageview() {
            send('$pageview', { $session_id: sessionId, $pageview_id: pageviewId });
          }
          pageview();
          addEventListener('pagehide', function () {
            if (left) return;
            left = true;
            send('$pageleave', {
              $session_id: sessionId,
              $prev_pageview_id: pageviewId,
              $prev_pageview_pathname: location.pathname,
              duration_seconds: Math.round((Date.now() - startedAt) / 1000)
            });
          });
          // Restored from the back/forward cache: a fresh in-memory
          // session/pageview pair, so the return visit is counted too.
          addEventListener('pageshow', function (event) {
            if (!event.persisted) return;
            sessionId = uuid();
            pageviewId = uuid();
            startedAt = Date.now();
            left = false;
            pageview();
          });
        } catch (e) { /* analytics must never break the page */ }
      })();
    </script>`;
}
