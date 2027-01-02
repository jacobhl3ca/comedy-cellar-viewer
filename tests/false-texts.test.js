// Sentences that were false on the live site until 2027-01-02. Each one must stay gone,
// and the text that replaced it must stay on its page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('Comedy Cellar footer: $25 cover and a 2-item minimum', () => {
  const ui = read('src/ui.js');
  assert.ok(!ui.includes('Cover: $0'), 'src/ui.js says "Cover: $0"');
  assert.ok(ui.includes('Cover: $25 + 2-item minimum.'), 'src/ui.js has no "$25 + 2-item minimum"');
});

test('/privacy says what an email alert stores', () => {
  assert.ok(
    read('public/privacy.html').includes('If you turn on email alerts, we store your email and the comedians you picked.'),
    'public/privacy.html does not say what email alerts store',
  );
});

test('/support does not say that choices are never sent to a server', () => {
  const html = read('public/support.html');
  assert.ok(!html.includes('never sent to a server'), 'public/support.html says "never sent to a server"');
  assert.ok(html.includes('stored on your device, and sent to us only if you sign in or turn on email alerts.'));
});
