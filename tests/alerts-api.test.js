// Alerts belong to an email address, so only a session with that address may
// read, save or delete them. The stop link in the mail is the one other way in,
// and it can only stop.
const test = require('node:test');
const assert = require('node:assert/strict');
const { call, data } = require('./helpers/fake-server');
const auth = require('../server/account-auth');
const alerts = require('../api/alerts');
const checkAlerts = require('../api/cron/check-alerts');

Object.assign(process.env, {
  KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 'test', SESSION_SECRET: 'test-session-secret',
  RESEND_API_KEY: 'test', CRON_SECRET: 'cron',
});

const MINE = 'me@example.com';
const OTHER = 'other@example.com';

const session = (email) => `tonight_session=${auth._test.makeSignedToken(process.env.SESSION_SECRET, {
  sub: 'email:test', email, exp: Math.floor(Date.now() / 1000) + 600,
})}`;

function subscribe(email, comedians) {
  data.set(`alert:${email}`, { email, comedians, updatedAt: '2026-12-01T00:00:00.000Z' });
  data.set('alert_emails', [...(data.get('alert_emails') || []), email]);
}

const attempts = (email) => [
  ['GET', { query: { email } }],
  ['POST', { body: { email, comedians: ['Changed Name'] } }],
  ['DELETE', { query: { email } }],
];

test.beforeEach(() => data.clear());

test('no session: read, save and delete are refused', async () => {
  subscribe(MINE, ['Dave Attell']);
  for (const [method, options] of attempts(MINE)) {
    const res = await call(alerts, method, options);
    assert.equal(res.status, 401, method);
    assert.doesNotMatch(res.text, /Dave Attell/);
  }
  assert.deepEqual(data.get(`alert:${MINE}`).comedians, ['Dave Attell']);
  assert.deepEqual(data.get('alert_emails'), [MINE]);
});

test('another address: read, save and delete are refused', async () => {
  subscribe(OTHER, ['Dave Attell']);
  for (const cookie of [session(MINE), session(null)]) {
    for (const [method, options] of attempts(OTHER)) {
      const res = await call(alerts, method, { ...options, cookie });
      assert.equal(res.status, 403, method);
      assert.doesNotMatch(res.text, /Dave Attell/);
    }
  }
  assert.deepEqual(data.get(`alert:${OTHER}`).comedians, ['Dave Attell']);
});

test('no other site may read or change alerts', async () => {
  const read = await call(alerts, 'GET', { cookie: session(MINE) });
  assert.equal(read.headers['access-control-allow-origin'], undefined);
  const save = await call(alerts, 'POST', {
    cookie: session(MINE), headers: { origin: 'https://evil.example' }, body: { add: ['X'] },
  });
  assert.equal(save.status, 403);
  assert.equal(data.has(`alert:${MINE}`), false);
});

test('own address: save, read and delete work', async () => {
  const cookie = session(MINE);
  assert.equal((await call(alerts, 'POST', { cookie, body: { email: ' Me@Example.com ', comedians: ['Dave Attell', ' '] } })).status, 200);
  assert.deepEqual((await call(alerts, 'GET', { cookie, query: { email: MINE } })).json.comedians, ['Dave Attell']);
  assert.deepEqual(data.get('alert_emails'), [MINE]);

  const changed = await call(alerts, 'POST', { cookie, body: { add: ['Mark Normand', 'Dave Attell'], remove: ['Nobody'] } });
  assert.deepEqual(changed.json.comedians, ['Dave Attell', 'Mark Normand']);
  const less = await call(alerts, 'POST', { cookie, body: { remove: ['Dave Attell'] } });
  assert.deepEqual(less.json.comedians, ['Mark Normand']);

  assert.equal((await call(alerts, 'DELETE', { cookie })).status, 200);
  assert.deepEqual((await call(alerts, 'GET', { cookie })).json.comedians, []);
  assert.deepEqual(data.get('alert_emails'), []);
});

test('bad lists are refused', async () => {
  const cookie = session(MINE);
  const many = Array.from({ length: 101 }, (_, i) => `Name ${i}`);
  for (const body of ['{', {}, { comedians: 'x' }, { add: 'x' }, { comedians: many }, { add: many }]) {
    assert.equal((await call(alerts, 'POST', { cookie, body })).status, 400);
  }
  assert.equal(data.has(`alert:${MINE}`), false);
});

test('a subscriber saved with capital letters keeps one record', async () => {
  subscribe('Me@Example.com', ['Dave Attell']);
  const cookie = session(MINE);
  assert.deepEqual((await call(alerts, 'GET', { cookie })).json.comedians, ['Dave Attell']);
  await call(alerts, 'POST', { cookie, body: { add: ['Mark Normand'] } });
  assert.deepEqual(data.get('alert_emails'), ['Me@Example.com']);
  assert.deepEqual(data.get('alert:Me@Example.com').comedians, ['Dave Attell', 'Mark Normand']);
  assert.equal(data.has(`alert:${MINE}`), false);
});

async function runCron() {
  const mails = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) === 'https://api.resend.com/emails') {
      mails.push(JSON.parse(init.body));
      return new Response('{}', { status: 200 });
    }
    const shows = String(url).includes('stand-cache')
      ? { shows: [{ date: '2999-01-01', time: '8 PM', title: 'Show', comedians: ['Dave Attell'] }] } : {};
    return new Response(JSON.stringify(shows), { status: 200 });
  };
  try {
    await call(checkAlerts, 'GET', { headers: { authorization: 'Bearer cron' } });
  } finally { globalThis.fetch = realFetch; }
  return mails;
}

test('current subscribers still get mail, and its stop link works once pressed', async () => {
  subscribe('Me@Example.com', ['Dave Attell']);
  subscribe(OTHER, ['Dave Attell']);
  const mails = await runCron();
  assert.deepEqual(mails.map((mail) => mail.to), ['Me@Example.com', OTHER]);

  const link = mails[0].html.match(/https:\/\/tonightnyc\.com\/api\/alerts\?stop=[^"]+/)[0];
  assert.equal(mails[0].headers['List-Unsubscribe'], `<${link}>`);
  assert.equal(mails[0].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  const stop = new URL(link).searchParams.get('stop');

  // A mail scanner opens the link: a page with one button, and nothing changes.
  const page = await call(alerts, 'GET', { query: { stop } });
  assert.equal(page.status, 200);
  assert.equal(page.text.match(/<button/g).length, 1);
  assert.match(page.text, /method="post"/);
  assert.equal(data.get('alert_emails').length, 2);

  // The button posts from a page with no referrer, so the browser sends Origin: null.
  const pressed = await call(alerts, 'POST', { query: { stop }, headers: { origin: 'null' } });
  assert.equal(pressed.status, 200);
  assert.deepEqual(data.get('alert_emails'), [OTHER]);
  assert.equal(data.has('alert:Me@Example.com'), false);
  assert.equal(data.has(`alert:${OTHER}`), true);
});

test('a changed or borrowed token stops nothing', async () => {
  subscribe(MINE, ['Dave Attell']);
  const secret = process.env.SESSION_SECRET;
  const good = auth._test.makeSignedToken(secret, { purpose: 'alerts_stop', email: MINE });
  const wrongPurpose = auth._test.makeSignedToken(secret, { sub: 'email:test', email: MINE });
  for (const stop of [`${good}x`, wrongPurpose, 'nonsense', '']) {
    for (const method of ['GET', 'POST']) {
      assert.equal((await call(alerts, method, { query: { stop } })).status, 400, `${method} ${stop}`);
    }
  }
  assert.deepEqual(data.get('alert_emails'), [MINE]);
});

test('a stop link is not a session', async () => {
  subscribe(MINE, ['Dave Attell']);
  const stop = auth._test.makeSignedToken(process.env.SESSION_SECRET, { purpose: 'alerts_stop', email: MINE });
  const res = await call(auth.handlePrefs, 'GET', { cookie: `tonight_session=${stop}` });
  assert.equal(res.status, 401);
});
