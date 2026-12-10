const { Strategy } = require('passport-strategy');
const { logger } = require('@librechat/data-schemas');
const { ErrorTypes } = require('librechat-data-provider');
const {
  isEnabled,
  standardCache,
  resolveP3User,
  P3_PROVIDER,
  isEmailDomainAllowed,
  createJwksKeyResolver,
  resolvePreAuthAppConfig,
  resolveAppConfigForUser,
  createAssertionVerifier,
} = require('@librechat/api');
const { createSocialUser, handleExistingUser } = require('./process');
const { getAppConfig } = require('~/server/services/Config');
const { findUser, updateUser } = require('~/models');

const DEFAULT_AUDIENCE = 'xio';
const DEFAULT_EMAIL_DOMAIN = 'p3.optculture.local';

/**
 * Embedded single sign-on from the OptCulture P3 app.
 *
 * P3's backend issues a short-lived, single-use assertion for its signed-in user (an RS256 JWT
 * with `aud` = Xio), and P3's frontend posts it into the Xio iframe as the form field
 * `assertion`. The assertion is verified against P3's JWKS; the logic lives in
 * `@librechat/api` (auth/p3), this file only wires it to passport and the models.
 */
class P3Strategy extends Strategy {
  constructor(verify) {
    super();
    this.name = P3_PROVIDER;
    this._verify = verify;
  }

  authenticate(req) {
    const assertion = typeof req.body?.assertion === 'string' ? req.body.assertion.trim() : '';
    if (!assertion) {
      return this.fail({ message: 'missing_assertion' }, 400);
    }
    this._verify(assertion, (err, user, info) => {
      if (err) {
        return this.error(err);
      }
      if (!user) {
        return this.fail(info, 401);
      }
      return this.success(user, info);
    });
  }
}

const authFailed = (message) => Object.assign(new Error(message), { code: ErrorTypes.AUTH_FAILED });

function createP3Verify() {
  const issuer = process.env.P3_SSO_ISSUER;
  const jwksUri = process.env.P3_SSO_JWKS_URI;
  if (!issuer || !jwksUri) {
    throw new Error('P3 SSO needs P3_SSO_ISSUER and P3_SSO_JWKS_URI');
  }

  const verifyAssertion = createAssertionVerifier({
    config: { issuer, audience: process.env.P3_SSO_AUDIENCE || DEFAULT_AUDIENCE },
    resolveKey: createJwksKeyResolver(jwksUri),
    replayStore: standardCache('p3_sso_jti'),
  });

  const emailDomain = process.env.P3_SSO_EMAIL_DOMAIN || DEFAULT_EMAIL_DOMAIN;
  const linkByEmail = isEnabled(process.env.P3_SSO_LINK_EXISTING_USERS);

  const resolveDeps = {
    findUser,
    emailDomain,
    linkByEmail,
    /** Conditional on the account having no P3 id yet; `updateUser` invalidates the cached user. */
    linkUser: (user, p3Id) => updateUser(user._id, { p3Id }, { p3Id: { $exists: false } }),
    createUser: ({ email, emailVerified, p3Id, name, username }) =>
      createSocialUser({
        email,
        avatarUrl: null,
        provider: P3_PROVIDER,
        providerKey: 'p3Id',
        providerId: p3Id,
        username,
        name,
        emailVerified,
        lookup: { findUser, provider: P3_PROVIDER, providerId: p3Id, email },
      }),
  };

  return async (assertion, done) => {
    try {
      const verified = await verifyAssertion(assertion);
      if (!verified.ok) {
        logger.warn(`[p3Login] Rejected assertion: ${verified.error.code}`);
        return done(null, false, { message: verified.error.code });
      }

      const { identity } = verified;
      const baseConfig = await resolvePreAuthAppConfig(getAppConfig);
      const email = identity.email;
      if (email && !isEmailDomainAllowed(email, baseConfig?.registration?.allowedDomains)) {
        logger.warn(`[p3Login] Email domain not allowed for P3 user ${identity.id}`);
        return done(authFailed('Email domain not allowed'));
      }

      const resolved = await resolveP3User(identity, resolveDeps);
      if (!resolved.ok) {
        logger.warn(`[p3Login] ${resolved.error.code} for P3 user ${identity.id}`);
        return done(null, false, { message: resolved.error.code });
      }

      const { user, created, linked } = resolved;
      if (created) {
        logger.info(`[p3Login] Created user ${user._id} for P3 user ${identity.id}`);
      } else {
        if (linked) {
          logger.info(`[p3Login] Linked P3 user ${identity.id} to existing user ${user._id}`);
        }
        const appConfig = await resolveAppConfigForUser(getAppConfig, user);
        await handleExistingUser(user, null, appConfig, user.email);
      }
      return done(null, user);
    } catch (error) {
      logger.error('[p3Login] Sign-in failed:', error);
      return done(error);
    }
  };
}

const p3Login = () => new P3Strategy(createP3Verify());

module.exports = { p3Login };
