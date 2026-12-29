// The page asks for a day by its date string and labels it with the local weekday.
// Both must name the same day, also after 7 PM in New York, when UTC is on tomorrow.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const DATA_JS = path.join(__dirname, '..', 'src', 'data.js');

function firstDays(nowIso) {
  return JSON.parse(execFileSync(process.execPath, ['-e', `
    const src = require('fs').readFileSync(${JSON.stringify(DATA_JS)}, 'utf8');
    const from = src.indexOf('function getDateRange()');
    const to = src.indexOf('// Schedule-section header.');
    if (from < 0 || to < from) throw new Error('the date helpers moved');
    const RealDate = Date;
    globalThis.Date = class extends RealDate {
      constructor(...a) { if (a.length) super(...a); else super(${JSON.stringify(nowIso)}); }
    };
    const h = new Function(src.slice(from, to) + '; return { getDateRange, formatDateParam, getDayName };')();
    console.log(JSON.stringify(h.getDateRange().slice(0, 2).map((d) => [h.getDayName(d), h.formatDateParam(d)])));
  `], { encoding: 'utf8', env: { ...process.env, TZ: 'America/New_York' } }));
}

test('at 9 PM in New York the first day is still tonight', () => {
  assert.deepEqual(firstDays('2026-12-29T21:00:00-05:00'), [['Tue', '2026-12-29'], ['Wed', '2026-12-30']]);
});

test('at noon in New York the first day is today', () => {
  assert.deepEqual(firstDays('2026-07-04T12:00:00-04:00'), [['Sat', '2026-07-04'], ['Sun', '2026-07-05']]);
});
