/**
 * One-line answer to "who is this for, who made it, and how are the numbers
 * worked out?" — shown on both homepage views (wizard and result) so a
 * first-time parent sees it before trusting the list. The same sentence is
 * in index.html's static fallback for crawlers / no-JS.
 */
export default function TrustLine() {
  return (
    <p className="trust-line" data-testid="trust-line">
      For norske foreldre · laget av{' '}
      <a href="/om-utvikleren">Maxim Salnikov</a>, far til to barn ·{' '}
      <a href="/guider/slik-beregner-kakeklar">slik beregnes mengdene</a>
    </p>
  );
}
