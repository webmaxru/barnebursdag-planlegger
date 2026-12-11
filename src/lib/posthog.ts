import posthog from 'posthog-js';

// First-party reverse proxy in front of PostHog EU cloud; VITE_POSTHOG_HOST overrides it.
export const DEFAULT_POSTHOG_HOST = 'https://yes.salnikov.no';
const POSTHOG_UI_HOST = 'https://eu.posthog.com';

const projectToken = import.meta.env.VITE_POSTHOG_KEY?.trim();
const host = import.meta.env.VITE_POSTHOG_HOST?.trim() || DEFAULT_POSTHOG_HOST;
export const isPostHogEnabled = Boolean(projectToken);

type LogAttributes = Record<string, string | number | boolean>;

export const posthogLogger = {
  info(message: string, attributes: LogAttributes): void {
    if (isPostHogEnabled) posthog.logger.info(message, attributes);
  },
  error(message: string, attributes: LogAttributes): void {
    if (isPostHogEnabled) posthog.logger.error(message, attributes);
  }
};

if (!projectToken) {
  if (import.meta.env.DEV) {
    console.warn('PostHog is disabled: set VITE_POSTHOG_KEY to send events.');
  }
} else {
  posthog.init(projectToken, {
    api_host: host,
    ui_host: POSTHOG_UI_HOST,
    defaults: '2026-08-30',
    // Cookieless like Application Insights: no cookies, storage or persistent identifiers.
    // Identity is a privacy-preserving server-side hash; the project must allow cookieless events.
    cookieless_mode: 'always',
    persistence: 'memory',
    disable_session_recording: true,
    logs: {
      serviceName: 'kakeklar-web',
      environment: import.meta.env.MODE
    },
    capture_exceptions: {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false
    }
  });
}

export default posthog;
