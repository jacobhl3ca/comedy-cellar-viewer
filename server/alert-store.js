// Alert records: one `alert:<email>` per subscriber, and the `alert_emails` set
// the daily check walks. Shared by api/alerts.js and api/cron/check-alerts.js.
const { makeSignedToken, normalizeEmail, readSignedToken } = require('./account-auth');

const INDEX = 'alert_emails';
const recordKey = (email) => `alert:${email}`;

// Addresses saved before 2027 kept their capitals, and the record, the set and
// the sent-show keys all use that spelling. Keep it: a second, lower-case record
// would mail the person twice.
async function storedSpelling(store, email) {
  const emails = await store.smembers(INDEX);
  return emails.find((saved) => normalizeEmail(saved) === email) || email;
}

async function readAlerts(store, email) {
  const saved = await storedSpelling(store, email);
  const record = await store.get(recordKey(saved));
  return { email: saved, comedians: record?.comedians || [] };
}

async function saveAlerts(store, email, comedians) {
  const record = { email, comedians, updatedAt: new Date().toISOString() };
  await store.set(recordKey(email), record);
  await store.sadd(INDEX, email);
}

async function removeAlerts(store, email) {
  const saved = await storedSpelling(store, email);
  await store.srem(INDEX, saved);
  await store.del(recordKey(saved));
}

// The link in the mail. It can stop one address and nothing else, and it has no
// end date: an old mail must still be able to stop the next one.
const STOP = 'alerts_stop';

function stopLink(email) {
  const address = normalizeEmail(email);
  if (!process.env.SESSION_SECRET || !address) return null;
  return `https://tonightnyc.com/api/alerts?stop=${makeSignedToken(process.env.SESSION_SECRET, { purpose: STOP, email: address })}`;
}

function readStopToken(token) {
  const payload = readSignedToken(process.env.SESSION_SECRET, String(token || ''));
  return payload?.purpose === STOP ? normalizeEmail(payload.email) : null;
}

module.exports = { readAlerts, readStopToken, removeAlerts, saveAlerts, stopLink };
