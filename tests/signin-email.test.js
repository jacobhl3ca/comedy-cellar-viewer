// An email joins two sign-ins into one account, so it must come from the signed
// Apple or Google token, and that token must say the email is verified. An email
// typed next to the token proves nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { call, data, idToken, jwk } = require('./helpers/fake-server');
const auth = require('../server/account-auth');

const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
Object.assign(process.env, {
  KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 'test', SESSION_SECRET: 'test-session-secret',
  APPLE_SERVICES_ID: 'web.test', APPLE_TEAM_ID: 'TEAM', APPLE_KEY_ID: 'KEY', APPLE_PRIVATE_KEY: ec,
  GOOGLE_CLIENT_ID: 'google.test', GOOGLE_CLIENT_SECRET: 'test', RESEND_API_KEY: 'test',
});

const VICTIM = 'victim@example.com';
let nextIdToken = null;
let mails = [];
globalThis.fetch = async (url, init) => {
  const ok = (body) => new Response(JSON.stringify(body), { status: 200 });
  const href = String(url);
  if (href.endsWith('/auth/keys') || href.endsWith('/oauth2/v3/certs')) return ok({ keys: [jwk] });
  if (href.endsWith('/auth/token') || href.endsWith('/token')) return ok({ id_token: nextIdToken });
  if (href === 'https://api.resend.com/emails') { mails.push(JSON.parse(init.body)); return ok({ id: 'mail' }); }
  throw new Error(`unexpected request: ${href}`);
};

const me = async (cookie) => (await call(auth.handleMe, 'GET', { cookie })).json;

async function emailAccount(email) {
  mails = [];
  await call(auth.handleEmailRequest, 'POST', { body: { email } });
  const code = mails[0].subject.slice(0, 6);
  return (await call(auth.handleEmailVerify, 'POST', { body: { email, code } })).cookie;
}

async function nativeApple(claims, extra = {}) {
  const nonce = 'native-nonce';
  return call(auth.handleNative, 'POST', { body: {
    identityToken: idToken({
      iss: 'https://appleid.apple.com', aud: 'com.jacobhl.tonightnyc',
      nonce: crypto.createHash('sha256').update(nonce).digest('hex'), ...claims,
    }),
    nonce, ...extra,
  } });
}

async function webApple(claims) {
  const login = await call(auth.handleLogin, 'GET');
  const sent = new URL(login.headers.location).searchParams;
  nextIdToken = idToken({ iss: 'https://appleid.apple.com', aud: 'web.test', nonce: sent.get('nonce'), ...claims });
  const body = new URLSearchParams({ state: sent.get('state'), code: 'code' }).toString();
  return call(auth.handleCallback, 'POST', { body });
}

async function webGoogle(claims) {
  const login = await call(auth.handleGoogleLogin, 'GET');
  const sent = new URL(login.headers.location).searchParams;
  nextIdToken = idToken({ iss: 'https://accounts.google.com', aud: 'google.test', nonce: sent.get('nonce'), ...claims });
  return call(auth.handleGoogleCallback, 'GET', { query: { state: sent.get('state'), code: 'code' } });
}

const WAYS = { nativeApple, webApple, webGoogle };

test.beforeEach(() => data.clear());

test('an email typed next to the Apple token does not open another account', async () => {
  const victim = await me(await emailAccount(VICTIM));
  const attacker = await nativeApple({ sub: 'attacker' }, { email: VICTIM });
  assert.equal(attacker.status, 200);
  const seen = await me(attacker.cookie);
  assert.notEqual(seen.uid, victim.uid);
  assert.equal(seen.email, null);
});

test('an email typed next to the Apple token does not claim an unused address', async () => {
  const attacker = await me((await nativeApple({ sub: 'attacker' }, { email: VICTIM })).cookie);
  const victim = await me(await emailAccount(VICTIM));
  assert.notEqual(victim.uid, attacker.uid);
});

test('an email the token does not call verified joins no account', async () => {
  for (const [name, signIn] of Object.entries(WAYS)) {
    for (const value of [undefined, false, 'false']) {
      data.clear();
      const victim = await me(await emailAccount(VICTIM));
      const other = await signIn({ sub: 'other', email: VICTIM, email_verified: value });
      const seen = await me(other.cookie);
      assert.equal(seen.signedIn, true, `${name} ${value}: still signed in`);
      assert.notEqual(seen.uid, victim.uid, `${name} ${value}: separate account`);
      assert.equal(seen.email, null, `${name} ${value}: no email in the session`);
    }
  }
});

test('a verified email still joins the account', async () => {
  for (const [name, signIn] of Object.entries(WAYS)) {
    for (const value of [true, 'true']) {
      data.clear();
      const first = await me(await emailAccount(VICTIM));
      const second = await me((await signIn({ sub: 'same-person', email: VICTIM, email_verified: value })).cookie);
      assert.equal(second.uid, first.uid, `${name} ${value}`);
      assert.equal(second.email, VICTIM, `${name} ${value}`);
    }
  }
});

test('a returning Apple user whose token has no email keeps the account', async () => {
  const first = await me((await nativeApple({ sub: 'person', email: VICTIM, email_verified: 'true' })).cookie);
  const again = await me((await nativeApple({ sub: 'person' })).cookie);
  assert.equal(again.uid, first.uid);
});
