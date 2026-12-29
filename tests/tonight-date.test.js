// "Tonight" is the date on a New York clock. After 7 PM EST (8 PM EDT) the UTC date
// is already tomorrow, so a UTC date drops the shows people are on their way to.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const NINE_PM_ET = '2026-12-31T21:00:00-05:00'; // 2027-01-01 02:00 UTC

// Preload: the clock stands at NINE_PM_ET; NY Comedy Club's calendar answers with one
// late show on the 31st, and Comedy Cellar with an empty lineup. The rest is offline.
const STUB = `
const { EventEmitter } = require('events');
const RealDate = Date;
const NOW = RealDate.parse(${JSON.stringify(NINE_PM_ET)});
globalThis.Date = class extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
};
const cell = '<td data-date="2026-12-31" data-content="&lt;a href=&#34;/events/ball-drop&#34;&gt;Ball Drop ft: Kim Kilo - 10:25 PM&lt;/a&gt;"></td>';
function answer(target) {
  if (target.includes('newyorkcomedyclub.com/calendar/2026-12')) return cell;
  if (target.includes('www.comedycellar.com/lineup/api/')) return '{"show":{"html":""}}';
  return null;
}
function request(url, opts, cb) {
  if (typeof opts === 'function') cb = opts;
  const target = typeof url === 'string' ? url : (url.href || (url.hostname + url.path));
  const req = new EventEmitter();
  req.setTimeout = () => req; req.destroy = () => {}; req.write = () => {}; req.end = () => {};
  const body = answer(target);
  process.nextTick(() => {
    if (body === null) return req.emit('error', new Error('stub: offline'));
    const res = new EventEmitter();
    res.statusCode = 200; res.headers = {}; res.resume = () => {}; res.setEncoding = () => {};
    cb(res);
    res.emit('data', Buffer.from(body));
    res.emit('end');
  });
  return req;
}
for (const mod of [require('http'), require('https')]) { mod.get = request; mod.request = request; }
globalThis.fetch = async () => { throw new Error('stub: offline'); };
`;

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tonight-date-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const d of ['scripts', 'lib', 'api']) {
    fs.cpSync(path.join(ROOT, d), path.join(dir, d), { recursive: true, filter: (src) => !src.endsWith('.log') });
  }
  fs.mkdirSync(path.join(dir, 'public', 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'public', 'photos'));
  fs.writeFileSync(path.join(dir, 'public', 'data', 'comedians.json'), '[]\n');
  fs.writeFileSync(path.join(dir, 'public', 'data', 'photo-manifest.json'), '{}\n');
  fs.writeFileSync(path.join(dir, 'stub.js'), STUB);
  return dir;
}
// GitHub runners and Vercel functions run on UTC.
const node = (dir, ...args) => execFileSync(process.execPath, ['--require', path.join(dir, 'stub.js'), ...args], {
  cwd: dir, encoding: 'utf8', timeout: 60000,
  env: { ...process.env, TZ: 'UTC', SEATGEEK_CLIENT_ID: '', TM_API_KEY: '' },
});

test('the evening bake keeps tonight at Comedy Cellar and NY Comedy Club', (t) => {
  const dir = sandbox(t);
  node(dir, path.join(dir, 'scripts', 'prebake.js'));
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, 'public', 'data', f), 'utf8'));
  const { dates } = read('cellar-cache.json');
  assert.equal(dates[0], '2026-12-31');
  assert.equal(dates.length, 30);
  assert.equal(new Set(dates).size, 30);
  assert.equal(dates[29], '2027-01-29');
  assert.deepEqual(read('nycc-cache.json').shows.map((s) => s.date), ['2026-12-31']);
});

test('the live endpoints keep tonight in the evening', (t) => {
  const dir = sandbox(t);
  const out = JSON.parse(node(dir, '-e', `
    const res = () => { const r = { setHeader() {}, status() { return r; }, json(b) { r.body = b; return r; }, end() { return r; } }; return r; };
    (async () => {
      const first = res(), more = res();
      await require('./api/lineup-batch')({ method: 'GET', query: { days: '3' } }, first);
      await require('./api/lineup-batch')({ method: 'GET', query: { days: '32', skip: '30' } }, more);
      const nycc = await require('./lib/club-scrapers').scrapeNYCC();
      console.log(JSON.stringify({ first: first.body.dates, more: more.body.dates, nycc: nycc.map((s) => s.date) }));
    })();`));
  assert.deepEqual(out.first, ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(out.more, ['2027-01-30', '2027-01-31']);
  assert.deepEqual(out.nycc, ['2026-12-31']);
});
