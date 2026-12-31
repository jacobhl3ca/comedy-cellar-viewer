// Comedy Cellar "sold out" marks (public/data/availability-cache.json).
//
// 2026-12-28: the club rebuilt its reservation page. getShows stopped sending
// `totalGuests` (every seat count became null, every show "not sold out"), then the
// page lost the token the scraper read, and the file was written as {}.
//
// These tests run the real scripts/prebake.js in a temp copy of the repo. The only
// host that answers is the stubbed getShows, so nothing touches public/data here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OLD_STAMP = '2026-12-27T14:07:45.504Z';

const todayNY = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// Every request fails, except POST getShows, which answers with getshows.json.
const STUB = `
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const answer = path.join(__dirname, 'getshows.json');
const request = (opts) => {
  const req = new EventEmitter();
  req.setTimeout = () => req; req.destroy = () => {}; req.write = () => {}; req.end = () => {};
  const isGetShows = opts && opts.hostname === 'www.comedycellar.com' && opts.path === '/reservations/api/getShows';
  process.nextTick(() => {
    if (!isGetShows || !fs.existsSync(answer)) return req.emit('error', new Error('stub: offline'));
    const resp = new EventEmitter();
    resp.statusCode = 200; resp.headers = {}; resp.resume = () => {};
    const cb = req.onResponse;
    cb(resp);
    resp.emit('data', fs.readFileSync(answer));
    resp.emit('end');
  });
  return req;
};
const wrap = (opts, a, b) => {
  const req = request(opts);
  req.onResponse = typeof a === 'function' ? a : b;
  return req;
};
for (const mod of [require('http'), require('https')]) { mod.get = wrap; mod.request = wrap; }
globalThis.fetch = async () => { throw new Error('stub: offline'); };
`;

function bake(t, { getShows, cache } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'availability-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(ROOT, 'scripts'), path.join(dir, 'scripts'), { recursive: true, filter: (s) => !s.endsWith('.log') });
  fs.cpSync(path.join(ROOT, 'lib'), path.join(dir, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'data'));
  const dataDir = path.join(dir, 'public', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'public', 'photos'));
  fs.writeFileSync(path.join(dataDir, 'comedians.json'), '[]\n');
  fs.writeFileSync(path.join(dataDir, 'photo-manifest.json'), '{}\n');
  if (cache) fs.writeFileSync(path.join(dataDir, 'availability-cache.json'), JSON.stringify(cache) + '\n');
  if (getShows) fs.writeFileSync(path.join(dir, 'getshows.json'), JSON.stringify(getShows));
  fs.writeFileSync(path.join(dir, 'stub.js'), STUB);
  execFileSync(process.execPath, ['--require', path.join(dir, 'stub.js'), path.join(dir, 'scripts', 'prebake.js')], {
    cwd: dir,
    env: { ...process.env, SEATGEEK_CLIENT_ID: '', TM_API_KEY: '', PREBAKE_RETRY_DELAY_MS: '10' },
    stdio: 'ignore',
    timeout: 60000,
  });
  return JSON.parse(fs.readFileSync(path.join(dataDir, 'availability-cache.json'), 'utf8'));
}

// The field set getShows sent on 2026-12-31 (no totalGuests; `available` only on some shows).
const show = (time, extra) => ({
  id: 1, time, description: `${time} show`, forwardUrl: null, soldout: false, max: 110,
  cover: 25, venueMin: 1, venueMax: 8, timestamp: 1798929000, ...extra,
});
const answer = (shows) => ({ message: 'Ok', data: { showInfo: { shows } } });

test('sold out marks come from getShows alone, by the rule of the club', (t) => {
  const out = bake(t, {
    getShows: answer([
      show('18:00:00', { available: 0 }),
      show('19:00:00', { available: 7 }),
      show('20:00:00', {}),
      show('21:00:00', { soldout: true, available: 12 }),
      show('22:00:00', { available: 0, max: 1, forwardUrl: 'https://shop.comedycellar.com/product/x/' }),
    ]),
  });
  const days = Object.keys(out.availability);
  assert.equal(days.length, 30, `expected 30 days, got ${days.length}`);
  const got = out.availability[days[0]].map(s => [s.time, s.soldout, s.seatsLeft]);
  assert.deepEqual(got, [
    ['18:00:00', true, 0],
    ['19:00:00', false, 7],
    ['20:00:00', false, null],   // no count = not sold out, seats not known
    ['21:00:00', true, 12],      // the flag wins over the count
    ['22:00:00', false, null],   // sold in the club's shop: its 0 is not a count
  ]);
  assert.equal(out.keptFrom, undefined);
  assert.notEqual(out.prebaked, OLD_STAMP);
});

const oldCache = (today) => ({
  availability: {
    [addDays(today, -1)]: [{ time: '20:00:00', soldout: true, seatsLeft: 0 }],
    [today]: [{ time: '20:00:00', soldout: true, seatsLeft: 0 }],
    [addDays(today, 3)]: [{ time: '19:30:00', soldout: true, seatsLeft: 0 }],
  },
  prebaked: OLD_STAMP,
});

for (const [name, getShows] of [
  ['the club does not answer', null],
  ['the club answers with no show list', { message: 'Invalid request' }],
  ['the club answers with empty days', answer([])],
]) {
  test(`${name}: the last good list stays, minus past days, with its old stamp`, (t) => {
    const today = todayNY();
    const out = bake(t, { getShows, cache: oldCache(today) });
    assert.deepEqual(Object.keys(out.availability).sort(), [today, addDays(today, 3)]);
    assert.equal(out.availability[today][0].soldout, true);
    assert.equal(out.prebaked, OLD_STAMP, 'the old stamp must stay so the health job still flags it');
    assert.equal(out.keptFrom, OLD_STAMP);
  });
}
