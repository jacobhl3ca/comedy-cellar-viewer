// The New York calendar day, for every list of dates in this repo.
//
// Joined into the page bundle first (see "build" in package.json), and required by
// scripts/prebake.js and api/lineup-batch.js. One file for all three: to 2027-01-01 each
// took "today" from toISOString(), which is the UTC day, so from 7 PM ET (8 PM in summer)
// the site showed tomorrow's lineup as tonight's.
//
// Keys are 'YYYY-MM-DD' strings. Day steps go through Date.UTC, so clock changes
// cannot skip or repeat a day.

// Today's key in New York, from any machine or browser time zone.
function nyDateKey(now = new Date()) {
  const part = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).forEach(p => { part[p.type] = p.value; });
  return `${part.year}-${part.month}-${part.day}`;
}

function addDaysToKey(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// Keys for the days from `start` to `end` - 1 after today (0 = today).
function nyDateKeys(start, end, now = new Date()) {
  const today = nyDateKey(now);
  const keys = [];
  for (let i = start; i < end; i++) keys.push(addDaysToKey(today, i));
  return keys;
}

// Today's key one year on: the cap that drops placeholder dates from ticket sites.
function nyDateKeyNextYear(now = new Date()) {
  const key = nyDateKey(now);
  return (Number(key.slice(0, 4)) + 1) + key.slice(4);
}

// A key as a Date for the page: noon in the viewer's own zone, so its local year, month
// and date are that New York day.
function dayFromKey(key) {
  return new Date(key + 'T12:00:00');
}

if (typeof module!== 'undefined' && module.exports) {
  module.exports = { nyDateKey, nyDateKeys, nyDateKeyNextYear, addDaysToKey, dayFromKey };
}
