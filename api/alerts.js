// Email alerts. They belong to an address, so only a session with that address
// may use them (sign-in: server/account-auth.js).
// GET /api/alerts                    the signed-in address and its comedians
// POST /api/alerts                   { comedians: [...] } = the whole list, or { add: [...], remove: [...] }
// DELETE /api/alerts                 stop all alerts
// GET, POST /api/alerts?stop=<token> the stop link in the mail: a page with one button, then the stop
const {
  getStore, json, jsonBody, mutationAllowed, normalizeEmail, privateIndex, rateLimited, readSession,
} = require('../server/account-auth');
const { readAlerts, readStopToken, removeAlerts, saveAlerts } = require('../server/alert-store');

const MAX_COMEDIANS = 100;
const SAVES_PER_HOUR = 300;

module.exports = async (req, res) => {
  if (req.query?.stop !== undefined) return stopFromMail(req, res);
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) return json(res, 405, { error: 'method_not_allowed' });
  if (req.method !== 'GET' && !mutationAllowed(req)) return json(res, 403, { error: 'cross_site' });

  const session = readSession(req);
  if (!session) return json(res, 401, { error: 'unauthorized' });
  let body = {};
  if (req.method === 'POST') {
    try { body = await jsonBody(req); } catch { body = null; }
    if (!body || typeof body !== 'object') return json(res, 400, { error: 'bad_request' });
  }
  const mine = normalizeEmail(session.email);
  const asked = req.method === 'POST' ? body.email : req.query?.email;
  if (!mine || (asked && normalizeEmail(asked) !== mine)) return json(res, 403, { error: 'other_address' });

  const store = getStore();
  if (!store) return json(res, 503, { error: 'store_not_configured' });
  try {
    if (req.method === 'GET') return json(res, 200, await readAlerts(store, mine));
    if (await rateLimited(store, `tn:rate:alerts:${privateIndex('alerts', mine)}`, SAVES_PER_HOUR)) {
      return json(res, 429, { error: 'throttled' });
    }
    if (req.method === 'DELETE') {
      await removeAlerts(store, mine);
      return json(res, 200, { ok: true });
    }
    const saved = await readAlerts(store, mine);
    const comedians = nextList(saved.comedians, body);
    if (!comedians) return json(res, 400, { error: 'bad_list' });
    await saveAlerts(store, saved.email, comedians);
    return json(res, 200, { email: saved.email, comedians });
  } catch (error) {
    console.error('[alerts]', error.message);
    return json(res, 500, { error: 'store_failed' });
  }
};

// The list after this request, or null when the request makes no sense.
function nextList(current, { comedians, add, remove }) {
  if (comedians === undefined && add === undefined && remove === undefined) return null;
  const lists = [comedians, add, remove].map((list) => (list === undefined ? [] : cleanNames(list)));
  if (lists.includes(null)) return null;
  const [whole, added, removed] = lists;
  const base = comedians === undefined ? current : whole;
  const next = [...new Set([...base, ...added])].filter((name) => !removed.includes(name));
  return next.length > MAX_COMEDIANS ? null : next;
}

function cleanNames(list) {
  if (!Array.isArray(list)) return null;
  return list.map((name) => (typeof name === 'string' ? name.trim().slice(0, 100) : '')).filter(Boolean);
}

// Mail scanners open every link in a mail. Opening this one only shows a page;
// the button, or the mail app's own "Unsubscribe", sends the POST that stops.
// The signed token is the permission, so no session and no same-site check.
async function stopFromMail(req, res) {
  if (!['GET', 'POST'].includes(req.method)) return json(res, 405, { error: 'method_not_allowed' });
  const email = readStopToken(req.query.stop);
  if (!email) {
    return page(res, 400, 'This link does not work', '<p>Open the newest alert mail and use its link.</p>');
  }
  if (req.method === 'GET') {
    return page(res, 200, 'Stop these emails?', `<p>Tonight NYC will send no more alerts to <strong>${escapeHtml(email)}</strong>.</p>
<form method="post"><button>Stop alerts</button></form>`);
  }
  const store = getStore();
  try {
    if (!store) throw new Error('no store');
    await removeAlerts(store, email);
  } catch (error) {
    console.error('[alerts] stop', error.message);
    return page(res, 503, 'That did not work', '<p>Please try the link again in a few minutes.</p>');
  }
  return page(res, 200, 'Alerts are off', `<p>Tonight NYC will send no more alerts to <strong>${escapeHtml(email)}</strong>.</p>
<p><a href="https://tonightnyc.com/">Open Tonight NYC</a></p>`);
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// The address of this page holds the token: no script, no referrer, no index.
function page(res, status, title, content) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Tonight NYC</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #111; color: #f2f2f2; font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  main { box-sizing: border-box; width: min(100% - 32px, 420px); padding: 28px; background: #1b1b1b; border: 1px solid #383838; border-radius: 14px; }
  h1 { margin: 0 0 8px; font-size: 22px; }
  p { margin: 0 0 18px; color: #bbb; overflow-wrap: anywhere; }
  p:last-child { margin-bottom: 0; }
  strong { color: #f2f2f2; }
  a { color: #ff6b6b; }
  form { margin: 0; }
  button { width: 100%; min-height: 48px; border: 0; border-radius: 10px; background: #d62f2f; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
</style>
</head>
<body><main><h1>${title}</h1>
${content}
</main></body>
</html>`);
}
