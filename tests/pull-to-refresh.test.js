const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/init.js'), 'utf8');

// The pull-to-refresh block of src/init.js, alone: from its wrapper lookup to
// the end of its function.
const from = source.indexOf("let pageWrap = document.getElementById('page-wrap');");
const to = source.indexOf("document.addEventListener('touchcancel', resetPull");
const block = source.slice(from, source.indexOf('\n})();', to));

function pull(moves) {
  assert.ok(from > 0 && to > from, 'the pull-to-refresh block moved');
  const node = () => ({ style: {}, classList: { add() {}, remove() {}, contains: () => false } });
  const wrap = node();
  const handlers = {};
  let frames = [];
  let refreshed = 0;
  const context = {
    console, Date, Math, setTimeout: () => 0,
    indicator: node(),
    window: { scrollY: 0 },
    document: {
      getElementById: () => wrap,
      querySelector: () => null,
      addEventListener: (type, fn) => { handlers[type] = fn; },
    },
    requestAnimationFrame: (fn) => frames.push(fn),
    Native: { impact() {} },
    refreshShowsInPlace: async () => { refreshed += 1; },
  };
  vm.runInNewContext(block, context);
  const at = (x, y) => ({ target: { closest: () => null }, touches: [{ clientX: x, clientY: y }] });
  handlers.touchstart(at(200, 300));
  for (const [dx, dy] of moves) {
    handlers.touchmove(at(200 + dx, 300 + dy));
    const run = frames;
    frames = [];
    run.forEach((fn) => fn());
  }
  const during = wrap.style.transform || '';
  handlers.touchend({});
  return { during, refreshed };
}

test('a pull whose first pixel is sideways still refreshes', () => {
  const { during, refreshed } = pull([[1, 0], [2, 6], [3, 40], [4, 100], [5, 170]]);
  assert.match(during, /translateY\(/);
  assert.equal(refreshed, 1);
});

test('a straight pull refreshes', () => {
  assert.equal(pull([[0, 20], [0, 90], [0, 170]]).refreshed, 1);
});

test('a sideways swipe never pulls, also when it bends down later', () => {
  const { during, refreshed } = pull([[3, 1], [20, 6], [60, 30], [70, 170]]);
  assert.equal(during, '');
  assert.equal(refreshed, 0);
});
