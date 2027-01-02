// In-memory stand-ins for the sign-in and alert tests: a Redis, a request, a
// response and signed Apple/Google tokens. Nothing here reaches the network.
// Load this file BEFORE server/account-auth.js: it puts the fake Redis in the
// module cache.
const crypto = require('node:crypto');

const data = new Map();
const clone = (value) => (value === undefined || value === null ? null : JSON.parse(JSON.stringify(value)));

class FakeRedis {
  async get(key) { return clone(data.get(key)); }
  async set(key, value) { data.set(key, clone(value)); return 'OK'; }
  async del(...keys) { let n = 0; for (const key of keys) if (data.delete(key)) n += 1; return n; }
  async exists(key) { return data.has(key) ? 1 : 0; }
  async incr(key) { const next = Number(data.get(key) || 0) + 1; data.set(key, next); return next; }
  async expire() { return 1; }
  async sadd(key, ...values) { data.set(key, [...new Set([...(data.get(key) || []), ...values])]); return values.length; }
  async srem(key, ...values) { data.set(key, (data.get(key) || []).filter((v) => !values.includes(v))); return values.length; }
  async smembers(key) { return clone(data.get(key) || []); }
  // The three login-code scripts in server/account-auth.js, by what they do.
  async eval(script, [key], args) {
    const item = data.get(key);
    if (!item || item.id !== args[0]) return 0;
    if (script.includes('attempts')) {
      item.attempts = (item.attempts || 0) + 1;
      if (item.attempts >= Number(args[1])) data.delete(key);
      return item.attempts;
    }
    if (script.includes('codeHash') && item.codeHash !== args[1]) return 0;
    data.delete(key);
    return 1;
  }
}

const redisPath = require.resolve('@upstash/redis');
require.cache[redisPath] = { id: redisPath, filename: redisPath, loaded: true, exports: { Redis: FakeRedis } };

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };

function idToken(claims) {
  const now = Math.floor(Date.now() / 1000);
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${part({ alg: 'RS256', kid: 'test-key' })}.${part({ iat: now, exp: now + 300, ...claims })}`;
  return `${input}.${crypto.sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
}

function request(method, { query = {}, body, headers = {}, cookie } = {}) {
  const raw = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return {
    method,
    query,
    headers: { ...headers, ...(cookie ? { cookie } : {}) },
    [Symbol.asyncIterator]: async function* stream() { if (raw) yield raw; },
  };
}

function response() {
  const headers = {};
  return {
    statusCode: 200,
    body: '',
    headers,
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(value = '') { this.body = String(value); return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { headers['content-type'] = 'application/json'; this.body = JSON.stringify(value); return this; },
  };
}

async function call(handler, method, options) {
  const res = response();
  await handler(request(method, options), res);
  let json = null;
  try { json = JSON.parse(res.body); } catch { /* an HTML page */ }
  return { status: res.statusCode, json, text: res.body, headers: res.headers, cookie: String(res.headers['set-cookie'] || '').split(';')[0] };
}

module.exports = { call, data, idToken, jwk };
