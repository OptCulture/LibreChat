const crypto = require('crypto');
const cookies = require('cookie');
const express = require('express');
const passport = require('passport');
const rateLimit = require('express-rate-limit');
const { logger } = require('@librechat/data-schemas');
const { ErrorTypes } = require('librechat-data-provider');
const {
  createSetBalanceConfig,
  limiterCache,
  removePorts,
  clearSessionHintCookie,
} = require('@librechat/api');
const { checkDomainAllowed, logHeaders, markOAuthNavigation } = require('~/server/middleware');
const { createOAuthHandler } = require('~/server/controllers/auth/oauth');
const { findBalanceByUser, upsertBalanceFields, findSession, deleteSession } = require('~/models');
const { getAppConfig } = require('~/server/services/Config');

const STATUS_CODE_PATTERN = /^[a-z_]{1,40}$/;

/**
 * Embedded SSO from the OptCulture P3 app, mounted at /oauth/p3.
 *
 * - `POST /sso`: P3 submits a hidden form (field `assertion`) targeting the Xio iframe. The
 *   assertion is verified by the `p3` passport strategy; on success the standard OAuth handler sets
 *   LibreChat's session cookies.
 * - `GET /status`: where every sign-in attempt ends. It tells the embedding P3 page the outcome via
 *   `postMessage` (only to the configured P3 origins) and, on success, continues to the app.
 * - `POST /logout`: P3 calls it (navigator.sendBeacon) when its user signs out, ending the Xio
 *   session in this browser.
 */
function createP3SsoRouter() {
  const router = express.Router();

  const clientDomain = process.env.DOMAIN_CLIENT;
  const serverDomain = process.env.DOMAIN_SERVER || clientDomain;
  const allowedOrigins = (process.env.P3_SSO_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
  if (allowedOrigins.length === 0) {
    throw new Error('P3 SSO needs P3_SSO_ALLOWED_ORIGINS');
  }

  const appUrl = new URL(process.env.P3_SSO_REDIRECT_PATH || '/c/new', clientDomain);
  if (appUrl.origin !== new URL(clientDomain).origin) {
    throw new Error('P3_SSO_REDIRECT_PATH must stay on DOMAIN_CLIENT');
  }

  const statusUrl = (result, code) => {
    const url = new URL('/oauth/p3/status', serverDomain);
    url.searchParams.set('result', result);
    if (code) {
      url.searchParams.set('code', code);
    }
    return url.toString();
  };

  /** Blocks login CSRF and cross-site logout: only the configured P3 origins may call in. */
  const requireP3Origin = (req, res, next) => {
    const origin = req.get('origin');
    if (origin && allowedOrigins.includes(origin)) {
      return next();
    }
    logger.warn(`[p3Login] Rejected ${req.method} ${req.path} from origin: ${origin ?? '(none)'}`);
    return res.status(403).send('Forbidden');
  };

  /**
   * P3 signs in on page loads, so the strict password-login limiter does not fit. Assertions are
   * single-use and verified by signature; this limiter only bounds work per client.
   */
  const p3SsoLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: Number(process.env.P3_SSO_MAX_PER_MINUTE) || 30,
    keyGenerator: removePorts,
    store: limiterCache('p3_sso_limiter'),
    handler: (_req, res) => res.redirect(statusUrl('error', 'rate_limited')),
  });

  /** Sends every failure to the status page with a stable code instead of the login page. */
  const authenticateP3 = (req, res, next) =>
    passport.authenticate('p3', { session: false }, (err, user, info) => {
      if (err) {
        logger.error('[p3Login] Authentication error:', err);
        return res.redirect(
          statusUrl('error', err.code === ErrorTypes.AUTH_FAILED ? 'auth_failed' : 'server_error'),
        );
      }
      if (!user) {
        const code = STATUS_CODE_PATTERN.test(info?.message ?? '') ? info.message : 'auth_failed';
        return res.redirect(statusUrl('error', code));
      }
      req.user = user;
      return next();
    })(req, res, next);

  const setBalanceConfig = createSetBalanceConfig({
    getAppConfig,
    findBalanceByUser,
    upsertBalanceFields,
  });

  router.post(
    '/sso',
    logHeaders,
    markOAuthNavigation,
    requireP3Origin,
    p3SsoLimiter,
    authenticateP3,
    setBalanceConfig,
    checkDomainAllowed,
    createOAuthHandler(statusUrl('ok')),
  );

  /** JSON for an inline script: `<` is escaped so no value can close the script element. */
  const inlineJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

  router.get('/status', (req, res) => {
    const ok = req.query.result === 'ok';
    const code =
      typeof req.query.code === 'string' && STATUS_CODE_PATTERN.test(req.query.code)
        ? req.query.code
        : undefined;
    const message = ok
      ? { type: 'xio:sso', status: 'ok' }
      : { type: 'xio:sso', status: 'error', code: code ?? 'auth_failed' };
    const nonce = crypto.randomBytes(16).toString('base64');

    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': [
        "default-src 'none'",
        `script-src 'nonce-${nonce}'`,
        "style-src 'unsafe-inline'",
        `frame-ancestors 'self' ${allowedOrigins.join(' ')}`,
      ].join('; '),
    });
    res.type('html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Xio</title></head>
<body style="font-family:system-ui,sans-serif;color:#555;display:grid;place-items:center;height:100vh;margin:0">
<p>${ok ? 'Signing in…' : 'Xio sign-in failed.'}</p>
<script nonce="${nonce}">
(function () {
  var message = ${inlineJson(message)};
  var origins = ${inlineJson(allowedOrigins)};
  if (window.parent !== window) {
    origins.forEach(function (origin) { window.parent.postMessage(message, origin); });
  }
  if (message.status === 'ok') { window.location.replace(${inlineJson(appUrl.toString())}); }
})();
</script>
</body></html>`);
  });

  router.post('/logout', requireP3Origin, async (req, res) => {
    const { refreshToken } = req.headers.cookie ? cookies.parse(req.headers.cookie) : {};
    try {
      if (refreshToken) {
        const session = await findSession({ refreshToken });
        if (session) {
          await deleteSession({ sessionId: session._id });
          logger.info(`[p3Login] Ended Xio session for user ${session.user} on P3 sign-out`);
        }
      }
    } catch (error) {
      logger.error('[p3Login] Failed to end session on P3 sign-out:', error);
    }
    res.clearCookie('refreshToken');
    res.clearCookie('token_provider');
    clearSessionHintCookie(res);
    return res.sendStatus(204);
  });

  return router;
}

module.exports = createP3SsoRouter;
