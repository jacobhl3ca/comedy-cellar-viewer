const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/render.js'), 'utf8');
const toggle = /^async function toggleAlertBtn[\s\S]*?^}/m.exec(source)[0];

function press({ redrawn }) {
  const classes = new Set();
  const btn = {
    isConnected: !redrawn,
    classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
  };
  let saved = false;
  let draws = 0;
  const context = {
    btn,
    isAlerted: () => saved,
    saveAlertChange: async () => { saved = true; return true; },
    renderShows: () => { draws += 1; },
  };
  vm.runInNewContext(toggle, context);
  return vm.runInNewContext('toggleAlertBtn("Dave Attell", btn)', context).then(() => ({ classes, draws }));
}

test('the bell shows a saved alert when new lineups drew the list again during the email step', async () => {
  assert.equal((await press({ redrawn: true })).draws, 1);
});

test('a bell that is still on the page turns on in place', async () => {
  const { classes, draws } = await press({ redrawn: false });
  assert.equal(classes.has('is-alert'), true);
  assert.equal(draws, 0);
});
