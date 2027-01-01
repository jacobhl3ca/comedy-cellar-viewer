// "Today" is the New York calendar day in all three places that build a date list:
// the page (src/data.js), the bake (scripts/prebake.js) and /api/lineup-batch.
//
// 2026-12-31 11:23 PM ET: all three took the day from UTC, so the Comedy Cellar tab
// showed the Jan 1 lineup under "Thursday, Dec 31" from 7 PM ET on (8 PM in summer).
//
// These tests run the real code with a fixed clock. Nothing touches public/data here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const https = require('node:https');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const LATE = '2027-01-01T04:23:00Z'; // 11:23 PM in New York, Dec 31 2026

const fixedClock = (iso) => `{
  const Real = Date;
  const now = Real.parse(${JSON.stringify(iso)});
  globalThis.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(now); }
    static now() { return now; }
  };
}`;

function withZone(zone, fn) {
  const old = process.env.TZ;
  process.env.TZ = zone;
  try { return fn(); } finally {
    if (old === undefined) delete process.env.TZ; else process.env.TZ = old;
  }
}

// src/data.js is half of a split function, so it does not parse alone. Take the two
// functions by name from the files the build joins, plus the whole date helper.
function pageRun(iso, zone, names, expr) {
  const list = require('../package.json').scripts.build.match(/cat ([^>]+) >/)[1].trim().split(/\s+/);
  const src = list.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const helper = list.map((f, i) => (f.endsWith('ny-date.js') ? src[i] : '')).join('');
  const all = src.join('\n');
  const fn = (name) => {
    const m = all.match(new RegExp(`^function ${name}\\((?:.*\\}$|[^]*?^\\})`, 'm')); // one line, or to the closing brace
    assert.ok(m, `${name} not found in the page code`);
    return m[0];
  };
  const code = `${fixedClock(iso)}\n${helper}\n${names.map(fn).join('\n')}\nJSON.stringify(${expr})`;
  return withZone(zone, () => JSON.parse(vm.runInNewContext(code)));
}

const pageDays = (iso, zone) => pageRun(iso, zone, ['getDateRange', 'formatDateParam'],
  "getDateRange().map(d => [formatDateParam(d), d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()])");

const TIMES = ['5:30 pm', '9:00 pm', '9:30 pm', '11:55 pm', '12:30 am', '19:00'];
const pastShows = (iso, zone, date) => pageRun(iso, zone, ['to24h', 'to24hSortable', 'isShowPast'],
  `${JSON.stringify(TIMES)}.filter(t => isShowPast(${JSON.stringify(date)}, t))`);

async function apiDays(iso, query) {
  const realRequest = https.request;
  const RealDate = globalThis.Date;
  https.request = () => {
    const req = new EventEmitter();
    req.setTimeout = () => {}; req.write = () => {}; req.destroy = () => {};
    req.end = () => process.nextTick(() => req.emit('error', new Error('stub: offline')));
    return req;
  };
  vm.runInThisContext(fixedClock(iso));
  try {
    let body;
    const res = { setHeader() {}, status() { return this; }, json(b) { body = b; }, end() {} };
    await require('../api/lineup-batch')({ method: 'GET', query }, res);
    return body.dates;
  } finally {
    https.request = realRequest;
    globalThis.Date = RealDate;
  }
}

// Every host is offline, except the club's lineup and seat answers.
const stub = (iso) => `${fixedClock(iso)}
const { EventEmitter } = require('events');
const wrap = (opts, a, b) => {
  const cb = typeof a === 'function' ? a : b;
  const req = new EventEmitter();
  req.setTimeout = () => req; req.destroy = () => {}; req.write = () => {}; req.end = () => {};
  const answer = opts && opts.hostname === 'www.comedycellar.com' && {
    '/lineup/api/': { show: { html: '' } },
    '/reservations/api/getShows': { message: 'Ok', data: { showInfo: { shows: [{ time: '18:00:00', description: 'x' }] } } },
  }[opts.path];
  process.nextTick(() => {
    if (!answer) return req.emit('error', new Error('stub: offline'));
    const resp = new EventEmitter();
    resp.statusCode = 200; resp.headers = {}; resp.resume = () => {};
    cb(resp);
    resp.emit('data', Buffer.from(JSON.stringify(answer)));
    resp.emit('end');
  });
  return req;
};
for (const mod of [require('http'), require('https')]) { mod.get = wrap; mod.request = wrap; }
globalThis.fetch = async () => { throw new Error('stub: offline'); };
`;

function bakeDays(t, iso) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dates-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(ROOT, 'scripts'), path.join(dir, 'scripts'), { recursive: true, filter: (s) => !s.endsWith('.log') });
  fs.cpSync(path.join(ROOT, 'lib'), path.join(dir, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'data'));
  const dataDir = path.join(dir, 'public', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'public', 'photos'));
  fs.writeFileSync(path.join(dataDir, 'comedians.json'), '[]\n');
  fs.writeFileSync(path.join(dataDir, 'photo-manifest.json'), '{}\n');
  fs.writeFileSync(path.join(dir, 'stub.js'), stub(iso));
  execFileSync(process.execPath, ['--require', path.join(dir, 'stub.js'), path.join(dir, 'scripts', 'prebake.js')], {
    cwd: dir,
    env: { ...process.env, TZ: 'UTC', SEATGEEK_CLIENT_ID: '', TM_API_KEY: '', PREBAKE_RETRY_DELAY_MS: '10' },
    stdio: 'ignore',
    timeout: 60000,
  });
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'));
  return {
    lineup: Object.keys(read('cellar-cache.json').results).sort(),
    seats: Object.keys(read('availability-cache.json').availability).sort(),
  };
}

const NAME = '11:23 PM New York on Dec 31 2026 gives the key 2026-12-31';

test(`${NAME}: page`, () => {
  const days = pageDays(LATE, 'America/New_York');
  assert.equal(days[0][0], '2026-12-31');
  assert.equal(days.length, 30);
  assert.equal(days[29][0], '2027-01-29');
});

test(`${NAME}: bake`, (t) => {
  const { lineup, seats } = bakeDays(t, LATE);
  assert.equal(lineup[0], '2026-12-31');
  assert.equal(lineup.length, 30);
  assert.deepEqual(seats, lineup);
});

test(`${NAME}: lineup API`, async () => {
  const days = await apiDays(LATE, { days: '3' });
  assert.deepEqual(days, ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(await apiDays(LATE, { days: '32', skip: '30' }), ['2027-01-30', '2027-01-31']);
});

test('a viewer in any time zone gets the New York day, and the heading agrees with the key', () => {
  for (const zone of ['America/Los_Angeles', 'UTC', 'Asia/Tokyo', 'Pacific/Auckland', 'Pacific/Honolulu']) {
    const days = pageDays(LATE, zone);
    assert.equal(days[0][0], '2026-12-31', zone);
    for (const [key, shown] of days) {
      const [y, m, d] = key.split('-').map(Number);
      assert.equal(shown, `${y}-${m}-${d}`, zone);
    }
  }
});

test('a show is past 2 hours after its New York start, and the 12:30 AM show belongs to the evening before', () => {
  for (const zone of ['America/New_York', 'Asia/Tokyo', 'America/Los_Angeles']) { // 11:23 PM in New York
    assert.deepEqual(pastShows(LATE, zone, '2026-12-31'), ['5:30 pm', '9:00 pm', '19:00'], zone);
    assert.deepEqual(pastShows(LATE, zone, '2027-01-01'), [], zone);
    assert.deepEqual(pastShows(LATE, zone, '2026-12-30'), TIMES, zone);
  }
});

test('the day list has no gap or repeat over both clock changes', () => {
  for (const iso of ['2027-03-01T04:30:00Z', '2027-10-20T03:30:00Z']) { // 11:30 PM in New York the day before
    const keys = pageDays(iso, 'America/New_York').map(d => d[0]);
    assert.equal(keys[0], iso.startsWith('2027-03') ? '2027-02-28' : '2027-10-19');
    assert.equal(new Set(keys).size, 30);
    keys.slice(1).forEach((k, i) => assert.equal(Date.parse(k) - Date.parse(keys[i]), 86400000));
  }
});
