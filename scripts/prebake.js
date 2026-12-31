#!/usr/bin/env node
/**
 * Nightly prebake script — runs via GitHub Actions at 3am ET
 *
 * 1. Pulls Comedy Cellar lineups for next 7 days → saves raw HTML as static JSON
 * 2. Pulls The Stand, Gotham, NYCC, Big Shows → saves as static JSON
 * 3. Extracts all comedian names + external photo URLs
 * 4. Downloads missing photos as local files
 * 5. Fetches missing bios from Wikipedia
 * 6. Updates comedians.json + photo-manifest.json
 * 7. GitHub Actions handles git commit + push → triggers Vercel deploy
 *
 * Result: entire site loads from static JSON files on Vercel CDN.
 * Zero serverless function invocations at runtime.
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
// Union Hall has no bio/photo enrichment, so reuse the live scraper as-is.
// applyStandupnyEnrichment merges the committed poster-OCR names/photos.
const { scrapeUnionHall, applyStandupnyEnrichment, nyccExtractLineup, nyccDecode: _nyccDecode } = require('../lib/club-scrapers');
const { writeShowCache, todayInNY } = require('./lib/keep-last-good');


const ROOT = path.resolve(__dirname, '..');
const PHOTOS_DIR = path.join(ROOT, 'public', 'photos');
const MANIFEST_PATH = path.join(ROOT, 'public', 'data', 'photo-manifest.json');
const COMEDIANS_PATH = path.join(ROOT, 'public', 'data', 'comedians.json');
const LOG_PATH = path.join(ROOT, 'scripts', 'prebake.log');

// ---- Logging ----
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  fs.appendFileSync(LOG_PATH, line + '\n');
}

// ---- HTTP helpers ----
// One retry after 20s on a 5xx or a timeout (Gotham's one 503 at 10:50 PM ET on
// 2026-11-09 blanked the venue). A 404 does not retry, so photo lookups stay fast.
// The run-wide budget keeps a host that times out on every photo from pushing the
// job past its 10 min GitHub timeout.
const RETRY_DELAY_MS = process.env.PREBAKE_RETRY_DELAY_MS != null && process.env.PREBAKE_RETRY_DELAY_MS !== ''
  ? Number(process.env.PREBAKE_RETRY_DELAY_MS) : 20000;
let retryBudget = 10;

function fetchOnce(url, options) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    const req = mod.get(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
      ...options,
    }, (resp) => {
      // Follow redirects
      if (resp.statusCode === 301 || resp.statusCode === 302) {
        resp.resume();
        return fetch(resp.headers.location, options).then(resolve).catch(reject);
      }
      if (resp.statusCode !== 200) {
        resp.resume();
        const err = new Error(`HTTP ${resp.statusCode} for ${url}`);
        err.status = resp.statusCode;
        return reject(err);
      }
      const chunks = [];
      resp.on('data', c => chunks.push(c));
      resp.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.setTimeout(15000, () => {
      const err = new Error(`Timeout: ${url}`);
      err.timeout = true;
      req.destroy();
      reject(err);
    });
    req.on('error', reject);
  });
}

async function fetch(url, options = {}) {
  try {
    return await fetchOnce(url, options);
  } catch (e) {
    const retryable = e.status >= 500 || e.timeout === true;
    if (!retryable || retryBudget <= 0) throw e;
    retryBudget--;
    log(`  ${e.message} — retrying once in ${RETRY_DELAY_MS / 1000}s`);
    await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
    return fetchOnce(url, options);
  }
}

function fetchJSON(url) {
  return fetch(url).then(buf => JSON.parse(buf.toString()));
}

function fetchPost(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    const req = https.request({
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...headers
      },
      timeout: 12000
    }, resp => {
      const chunks = [];
      resp.on('data', c => chunks.push(c));
      resp.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error(`Timeout: ${url}`)); });
    req.write(data);
    req.end();
  });
}

function fetchText(url) {
  return fetch(url).then(buf => buf.toString());
}

function postJSON(hostname, path, body) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname,
      path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        'Referer': 'https://www.comedycellar.com/new-york-line-up/',
        'Content-Length': Buffer.byteLength(body),
      },
    };
    const req = https.request(options, resp => {
      let data = '';
      resp.on('data', c => data += c);
      resp.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error('Invalid JSON from Comedy Cellar')); }
      });
    });
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('Cellar API timeout')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// POST a JSON body (e.g. a GraphQL query) and parse the JSON response.
function postGraphQL(hostname, path, body) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname, path, method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        'Content-Length': Buffer.byteLength(body),
      },
    }, resp => {
      let data = '';
      resp.on('data', c => data += c);
      resp.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error('Invalid JSON from GraphQL endpoint')); }
      });
    });
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('GraphQL timeout')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ---- Name helpers ----
const NAME_FIXES = {
  'Will Sylvince': 'Wil Sylvince',
  'Luis Gomez': 'Luis J Gomez',
  'Luis J. Gomez': 'Luis J Gomez',
  'Peter Fowler': 'Peter James Fowler',
  'Crystal Marie': 'Crystal Marie Denha',
  'H.Foley': 'H. Foley',
  'Roy Wood Jr': 'Roy Wood Jr.',
  'Eric D\'Alessandro': 'Eric D’Alessandro',
  'Maria Decotis': 'Maria DeCotis',
  'Matteo lane': 'Matteo Lane',
  'Onika Mclean': 'Onika McLean',
  'Tom Mcguire': 'Tom McGuire',
  'Anthony Devito': 'Anthony DeVito',
};

function normalizeName(name) {
  const clean = decodeHtmlEntities(name.replace(/<[^>]+>/g, '')).trim();
  return NAME_FIXES[clean] || clean;
}

function nameToSlug(name) {
  return name.toLowerCase()
    .replace(/['']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+$/, '')
    .replace(/^-+/, '');
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&#8217;/g, '\u2019').replace(/&#8216;/g, '\u2018')
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#\d+;/g, '');  // strip any remaining numeric entities
}

function nameToFilename(name) {
  return decodeHtmlEntities(name).toLowerCase()
    .replace(/['''\u2018\u2019]/g, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

// The club scrapers put whatever the venue's calendar printed into `comedians[]`,
// which for NY Comedy Club includes rows like "Closed For Private Event",
// "Comedy Mob Open Mic" and "Double Edged Co-Headlining Series ft. Alex Gorge &
// Jared Harvin". Feeding those into the photo lookup wastes requests and, worse,
// files whatever image comes back under a name that isn't a person. Only names
// that read like an actual performer get through.
const NOT_A_PERSON_RE = /\b(open mic|private event|closed|presents?|showcase|series|festival|fest|finals?|tickets?|late night|happy hour|all[- ]stars?|lineup|comedy|comedians?|surprise guest|and friends|& friends|more tba|tba|tbd|host(ed)? by|doors?|matinee|with|live in|studios?|productions?|entertainment|tour)\b/i;

// Show and producer names that are structurally indistinguishable from a person's
// name — nothing about "Nice Try" says it isn't someone called Nice Try. Without
// this they'd reappear in the comedian directory on every bake.
const NOT_A_PERSON_EXACT = new Set([
  'nice try', 'runnin late', 'running late', 'morning good', 'new jokes',
  'good eggs', 'hot soup', 'the boy friends',
]);

function isLikelyPersonName(name) {
  if (!name) return false;
  if (NOT_A_PERSON_EXACT.has(name.trim().toLowerCase())) return false;
  if (name.length < 3 || name.length > 40) return false;
  if (/\d/.test(name)) return false;
  if (/[+&!?/(){}[\]]|\bft\.?\b|\bfeat\.?\b|\bw\/\b/i.test(name)) return false;
  if (NOT_A_PERSON_RE.test(name)) return false;
  // Two-to-four words. This does drop mononym comics ("Godfrey"), but a false
  // negative just means no photo — the same as today — while a false positive
  // files a stranger's headshot under a show title.
  const words = name.trim().split(/\s+/);
  return words.length >= 2 && words.length <= 4;
}

// ---- Step 1: Scrape Comedy Cellar (next 30 days — covers per-night specials announced ~3 weeks out) ----
// Returns { comedians: Map, batchResults: object } — batchResults saved as static JSON
async function scrapeCellar() {
  log('Scraping Comedy Cellar lineups...');
  const comedians = new Map(); // name -> { photoUrl, tagline }
  const batchResults = {}; // dateStr -> raw API response (saved as static JSON)

  const dates = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    dates.push(d.toISOString().split('T')[0]);
  }

  for (const dateStr of dates) {
    try {
      const body = `action=cc_get_shows&json=${encodeURIComponent(JSON.stringify({
        date: dateStr, venue: 'newyork', type: 'lineup'
      }))}`;
      const data = await postJSON('www.comedycellar.com', '/lineup/api/', body);
      batchResults[dateStr] = data; // Save raw response
      const html = data?.show?.html || '';

      // Extract photos
      const photoMatches = [...html.matchAll(/<img src="([^"]+)"[^>]*>[\s\S]*?<span class="name">([^<]+)<\/span>/g)];
      for (const m of photoMatches) {
        const name = normalizeName(m[2]);
        const imgUrl = m[1].startsWith('http') ? m[1] : 'https://www.comedycellar.com' + m[1];
        if (!comedians.has(name)) comedians.set(name, {});
        const c = comedians.get(name);
        if (!c.photoUrl) c.photoUrl = imgUrl;
        c.source = 'cellar';
      }

      // Extract taglines
      const tagMatches = [...html.matchAll(/<span class="name">([^<]+)<\/span>\s*(.*?)<\/p>/g)];
      for (const m of tagMatches) {
        const name = normalizeName(m[1]);
        let tagline = m[2].trim().replace(/^,\s*/, '').replace(/<[^>]+>/g, '').trim();
        if (tagline && !isGenericBio(tagline)) {
          if (!comedians.has(name)) comedians.set(name, {});
          const c = comedians.get(name);
          if (!c.tagline) c.tagline = tagline;
        }
      }

      log(`  ${dateStr}: parsed OK`);
    } catch (e) {
      log(`  ${dateStr}: ERROR - ${e.message}`);
      batchResults[dateStr] = { error: e.message };
    }
  }

  log(`Comedy Cellar: found ${comedians.size} comedians`);
  return { comedians, batchResults, dates };
}

// ---- Step 2: Scrape The Stand ----
// Returns { comedians: Map, shows: array } — shows saved as static JSON
async function scrapeStand() {
  log('Scraping The Stand...');
  const comedians = new Map(); // name -> { photoUrl }
  const allShows = [];
  const seen = new Set();

  const offsets = [0, 20, 40, 60, 80, 100, 120, 140, 160];
  for (const offset of offsets) {
    try {
      const url = offset === 0
        ? 'https://thestandnyc.com/shows'
        : `https://thestandnyc.com/shows/P${offset}`;
      const html = await fetchText(url);

      const blocks = html.split('<div class="row show_row ">');
      for (let i = 1; i < blocks.length; i++) {
        const block = blocks[i];

        // Extract URL and title (same logic as api/the-stand.js)
        const urlMatch = block.match(/(?:showtitle d-none d-sm-block|d-none d-sm-block showtitle)"><a href="https:\/\/thestandnyc\.com\/*([^"]*)"[^>]*>(.*?)<\/a>/);
        if (!urlMatch) continue;
        const showPath = urlMatch[1];
        const title = urlMatch[2].trim();
        if (seen.has(showPath)) continue;
        seen.add(showPath);

        const showUrl = 'https://thestandnyc.com/' + showPath;
        const dateMatch = showPath.match(/(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})/);
        let date = '', time = '';
        if (dateMatch) {
          date = dateMatch[1];
          let hour = parseInt(dateMatch[2]);
          const minute = dateMatch[3];
          const ampm = hour < 12 ? 'AM' : 'PM';
          if (hour > 12) hour -= 12;
          if (hour === 0) hour = 12;
          time = `${hour}:${minute} ${ampm}`;
        }

        const roomMatch = block.match(/list-show-room">(.*?)<\/span>/);
        const room = roomMatch ? roomMatch[1].trim() : '';

        // Extract comedian names
        const nameMatches = [...block.matchAll(/<small>(.*?)<\/small>/g)];
        const names = [...new Set(nameMatches
          .map(m => normalizeName(decodeHtmlEntities(m[1].trim())))
          .filter(n => n && n.length > 1 && !n.match(/^\$/) && !/^special\s*guests?$/i.test(n) && !/^more\s*tba$/i.test(n))
        )];

        // Extract comedian photos
        const comedianPhotos = {};
        const photoMatches = [...block.matchAll(/<img[^>]+src="(https?:\/\/thestandnyc\.com\/images\/comedians\/[^"]+)"[^>]*>/gi)];
        for (const pm of photoMatches) {
          const imgUrl = pm[1];
          const filenameMatch = imgUrl.match(/\/([^/]+)\.(jpg|jpeg|png|webp)$/i);
          if (filenameMatch) {
            const photoName = filenameMatch[1].replace(/_/g, ' ').replace(/-/g, ' ').replace(/\s*\d+$/, '');
            for (const c of names) {
              const cNorm = c.toLowerCase().replace(/[.\-']/g, ' ');
              const pNorm = photoName.toLowerCase();
              if (cNorm === pNorm || pNorm.includes(c.split(' ').pop().toLowerCase()) || c.split(' ')[0].toLowerCase() === pNorm) {
                comedianPhotos[c] = imgUrl;
                if (!comedians.has(c)) comedians.set(c, {});
                comedians.get(c).photoUrl = imgUrl;
                comedians.get(c).source = 'stand';
                break;
              }
            }
          }
        }

        // Extract price + poster
        const priceMatch = block.match(/\$(\d+\.?\d*)/);
        const price = priceMatch ? priceMatch[1] : '';
        const posterMatch = block.match(/<img[^>]+src="(https?:\/\/thestandnyc\.com\/images\/shows\/[^"]+)"/i);
        const poster = posterMatch ? posterMatch[1] : '';

        // Detect sold-out: Stand replaces "Buy Tickets" link with <span class="btn btn-outline-danger">Sold Out</span>
        const soldout = /btn-outline-danger[^>]*>Sold Out/i.test(block);

        allShows.push({ title, date, time, comedians: names, url: showUrl, venue: 'The Stand NYC', room, price, poster, comedianPhotos, soldout });

        // Register names even without photos
        for (const n of names) {
          if (!comedians.has(n)) comedians.set(n, {});
        }
      }
    } catch (e) {
      log(`  Stand offset ${offset}: ERROR - ${e.message}`);
    }
  }

  log(`The Stand: found ${comedians.size} comedians, ${allShows.length} shows`);
  return { comedians, shows: allShows };
}

// ---- Step 3: Try photo sources for a comedian ----
async function findPhoto(name) {
  const slug = nameToSlug(name);

  // Source 1: The Stand profile page
  try {
    const html = await fetchText(`https://thestandnyc.com/comedians/${slug}`);
    const match = html.match(/<img[^>]+src="(https?:\/\/thestandnyc\.com\/images\/comedians\/[^"]+)"/i);
    if (match) return { url: match[1], source: 'stand-profile' };
  } catch {}

  // Source 2: NYCC profile page
  try {
    const html = await fetchText(`https://newyorkcomedyclub.com/comedians/${slug}`);
    if (!html.includes('/comedians"') || html.includes(`/comedians/${slug}"`)) {
      const match = html.match(/<img[^>]+src="(\/img\/(?:comedians|imagetest)\/[^"]+)"/i);
      if (match) {
        const photoPath = match[1].split('?')[0];
        return { url: `https://www.newyorkcomedyclub.com${photoPath}`, source: 'nycc-profile' };
      }
    }
  } catch {}

  // Source 3: SeatGeek performer search (has real photos for many acts)
  try {
    const data = await fetchJSON(`https://api.seatgeek.com/2/performers?q=${encodeURIComponent(name)}&client_id=${SEATGEEK_CLIENT_ID}`);
    const perf = (data.performers || []).find(p =>
      p.name.toLowerCase() === name.toLowerCase() && p.image && !p.image.includes('/generic-comedy')
      && !(p.image_attribution || '').toLowerCase().startsWith('seatgeek')
    );
    if (perf?.image) return { url: perf.image, source: 'seatgeek-performer' };
  } catch {}

  // Source 4: Ticketmaster attraction search (good photos for touring acts)
  try {
    const data = await fetchJSON(`https://app.ticketmaster.com/discovery/v2/attractions.json?apikey=${TM_API_KEY}&keyword=${encodeURIComponent(name)}&size=5`);
    const attraction = (data._embedded?.attractions || []).find(a =>
      a.name.toLowerCase() === name.toLowerCase() && a.images?.length
    );
    if (attraction) {
      const imgs = (attraction.images || []).filter(i => i.url && !/ticketm\.net\/dam\/c\//.test(i.url));
      const best = imgs.filter(i => i.ratio === '16_9').sort((x, y) => (y.width || 0) - (x.width || 0))[0]
        || imgs.sort((x, y) => (y.width || 0) - (x.width || 0))[0];
      if (best?.url) return { url: best.url, source: 'ticketmaster-attraction' };
    }
  } catch {}

  // Source 5: Ticketmaster event search — find event-level promotional images (/dam/e/ or /dam/a/)
  // Useful when attraction has only generic /dam/c/ images but events have real promotional photos
  try {
    const data = await fetchJSON(`https://app.ticketmaster.com/discovery/v2/events.json?apikey=${TM_API_KEY}&keyword=${encodeURIComponent(name)}&size=5&sort=date,asc`);
    for (const evt of (data._embedded?.events || [])) {
      const imgs = (evt.images || []).filter(i => i.url && !/ticketm\.net\/dam\/c\//.test(i.url));
      const best = imgs.filter(i => i.ratio === '16_9').sort((x, y) => (y.width || 0) - (x.width || 0))[0]
        || imgs.sort((x, y) => (y.width || 0) - (x.width || 0))[0];
      if (best?.url) return { url: best.url, source: 'ticketmaster-event' };
    }
  } catch {}

  return null;
}

// ---- Step 2b: Scrape Gotham Comedy Club ----
// The old SquadUp JSON API (api-cache.squadup.com) now sits behind a Cloudflare
// managed challenge and returns 403 to servers, so we parse the server-rendered
// `.gsc-schedule-row` blocks on gothamcomedyclub.com instead. Keep this in sync
// with api/gotham.js — same output shape (title/date/time/venue/price/url/image).
async function scrapeGotham() {
  log('Scraping Gotham Comedy Club...');
  const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
  const decode = (s) => (s || '')
    .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&')
    .replace(/&#0?39;|&#8217;|&rsquo;/g, '’').replace(/&#8216;|&lsquo;/g, '‘')
    .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const parseTime = (t) => {
    const m = (t || '').match(/(\d{1,2}):(\d{2})\s*([AP]M)/i);
    if (!m) return 0;
    let h = parseInt(m[1], 10) % 12;
    if (/PM/i.test(m[3])) h += 12;
    return h * 60 + parseInt(m[2], 10);
  };
  try {
    const html = await fetchText('https://gothamcomedyclub.com/');
    const todayNY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const events = [];
    for (const block of html.split('<div class="gsc-schedule-row">').slice(1)) {
      const dayM = block.match(/gsc-schedule-date day">(\d+)</);
      const monM = block.match(/month-year">\s*<div class="gsc-schedule-date">(\w+)<\/div>\s*<div class="gsc-schedule-date">(\d+)<\/div>/);
      const titleM = block.match(/gsc-schedule-title"><a href="([^"]+)">([\s\S]*?)<\/a>/);
      if (!dayM || !monM || !titleM) continue;
      const month = MONTHS[monM[1]];
      if (!month) continue;
      const date = `${monM[2]}-${String(month).padStart(2, '0')}-${String(dayM[1]).padStart(2, '0')}`;
      if (date < todayNY) continue;
      const timeM = block.match(/gsc-schedule-time">([^<]+)</);
      const imgM = block.match(/gsc-schedule-thumb">\s*<img[^>]+src="([^"]+)"/);
      let image = imgM ? imgM[1] : '';
      if (image.startsWith('//')) image = 'https:' + image;
      events.push({
        title: decode(titleM[2]), date, time: timeM ? timeM[1].trim() : '',
        venue: 'Gotham Comedy Club', price: null, url: titleM[1], description: '', image,
      });
    }
    events.sort((a, b) => a.date.localeCompare(b.date) || parseTime(a.time) - parseTime(b.time));
    log(`Gotham: ${events.length} shows`);
    return events;
  } catch (e) {
    log(`Gotham: ERROR - ${e.message}`);
    return [];
  }
}

// ---- Step 2b2: Scrape Stand Up NY (VenuePilot) ----
// Stand Up NY sells through VenuePilot; its public GraphQL API exposes the schedule
// for account 2535. Keep in sync with api/standupny.js — same output shape.
async function scrapeStandupNY() {
  log('Scraping Stand Up NY...');
  const decode = (s) => (s || '')
    .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&')
    .replace(/&#0?39;|&#8217;|&rsquo;/g, '’').replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const fmtTime = (t) => {
    const m = (t || '').match(/^(\d{1,2}):(\d{2})/);
    if (!m) return '';
    let h = parseInt(m[1], 10); const min = m[2]; const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12; return `${h}:${min} ${ap}`;
  };
  const parseTime = (t) => {
    const m = (t || '').match(/(\d{1,2}):(\d{2})\s*([AP]M)/i);
    if (!m) return 0;
    let h = parseInt(m[1], 10) % 12; if (/PM/i.test(m[3])) h += 12;
    return h * 60 + parseInt(m[2], 10);
  };
  // Announced headliner extraction — see lib/club-scrapers.js standupnyHeadliners.
  const NAME_TOKEN = "[A-Z][A-Za-z.'’-]+";
  const PERSON_RE = new RegExp(`^${NAME_TOKEN}(?:\\s+${NAME_TOKEN}){0,3}$`);
  const GENERIC_NAME_RE = /\b(house show|open mic|showcase|show|mic|night|day|benefit|new faces|late|early|comedy|presents|tba|anniversary|festival|party|special)\b/i;
  const nameReal = (s) => !!s && PERSON_RE.test(s) && !GENERIC_NAME_RE.test(s);
  const headliners = (title, description) => {
    const out = [];
    const stripped = (title || '').replace(/^.*?\bpresents\s*:\s*/i, '').replace(/^stand\s*up\s*ny\s*:\s*/i, '').trim();
    if (stripped && stripped !== title && nameReal(stripped)) out.push(stripped);
    const dm = (description || '').match(new RegExp(`^(${NAME_TOKEN}(?:\\s+${NAME_TOKEN}){0,3})\\s+is\\s+(?:an?\\s+)?[\\w\\s,'’-]{0,60}?\\b(?:stand-?up|comedian|comic)\\b`, 'i'));
    if (dm && nameReal(dm[1])) out.push(dm[1].trim());
    return [...new Map(out.map(n => [n.toLowerCase(), n])).values()];
  };
  try {
    const todayNY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const query = `{ paginatedEvents(arguments:{accountIds:[2535], startDate:"${todayNY}", limit:200}){ collection { id name date startTime status images description } } }`;
    const data = await postGraphQL('www.venuepilot.co', '/graphql', JSON.stringify({ query }));
    const collection = data?.data?.paginatedEvents?.collection || [];
    const shows = collection
      .filter(e => e.date && e.date >= todayNY)
      .map(e => {
        const title = decode(e.name);
        const description = decode(e.description).slice(0, 500);
        return {
          title, date: e.date, time: fmtTime(e.startTime),
          venue: 'Stand Up NY', price: null,
          url: `https://standupny.com/#/events/${e.id}`, description,
          image: Array.isArray(e.images) ? (e.images[0] || '') : '',
          comedians: headliners(title, description),
          soldOut: /sold\s*out/i.test(e.status || ''),
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date) || parseTime(a.time) - parseTime(b.time));
    applyStandupnyEnrichment(shows);
    log(`Stand Up NY: ${shows.length} shows`);
    return shows;
  } catch (e) {
    log(`Stand Up NY: ERROR - ${e.message}`);
    return [];
  }
}

// ---- Step 2c: Scrape NYCC ----
// Parses newyorkcomedyclub.com/calendar/<YYYY-MM> — each day cell embeds an event list
// inside the `data-content` popover attribute (HTML-encoded HTML).
function _nyccTo24h(t) {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(t.trim());
  if (!m) return '';
  let h = parseInt(m[1], 10); const min = m[2]; const ap = m[3].toUpperCase();
  if (ap === 'PM' && h !== 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${min}`;
}
function _nyccParseCalendar(html) {
  if (!html) return [];
  const shows = [];
  const dayPattern = /<td[^>]*data-date="(\d{4}-\d{2}-\d{2})"[\s\S]*?data-content="([^"]+)"/g;
  let m;
  while ((m = dayPattern.exec(html)) !== null) {
    const date = m[1];
    const content = _nyccDecode(m[2]);
    const evPattern = /<a[^>]+href="(\/events\/[^"]+)"[^>]*>([^<]+?)\s-\s(\d{1,2}:\d{2}\s*[AP]M)<\/a>/gi;
    let em;
    while ((em = evPattern.exec(content)) !== null) {
      const titleRaw = em[2].trim();
      const comedians = nyccExtractLineup(titleRaw);
      shows.push({
        title: titleRaw, date, time: _nyccTo24h(em[3].trim()),
        comedians, url: 'https://newyorkcomedyclub.com' + em[1],
        venue: 'NY Comedy Club', room: ''
      });
    }
  }
  return shows;
}
async function scrapeNYCC() {
  log('Scraping NY Comedy Club...');
  try {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const months = [
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
      `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`,
    ];
    const pages = await Promise.all(months.map(m =>
      fetchText(`https://newyorkcomedyclub.com/calendar/${m}`).catch(() => '')
    ));
    const all = pages.flatMap(_nyccParseCalendar);
    // The month calendar includes days already past — drop them.
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const seen = new Set();
    const shows = all
      .filter(s => s.date >= todayStr)
      .filter(s => { const k = `${s.url}|${s.date}|${s.time}`; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
    log(`NYCC: ${shows.length} shows`);
    return shows;
  } catch (e) {
    log(`NYCC: ERROR - ${e.message}`);
    return [];
  }
}

// ---- Step 2d: Scrape Big Shows (SeatGeek) ----
const SEATGEEK_CLIENT_ID = process.env.SEATGEEK_CLIENT_ID;

async function scrapeBigShows() {
  log('Scraping Big Shows (SeatGeek)...');
  try {
    const data = await fetchJSON(`https://api.seatgeek.com/2/events?client_id=${SEATGEEK_CLIENT_ID}&venue.city=New+York&taxonomies.name=comedy&per_page=50&sort=datetime_local.asc`);
    // SeatGeek occasionally cross-classifies music/theater events under comedy
    // (e.g. Loudon Wainwright III tagged "theater,comedy" but performers are "concert").
    // Require at least one performer tagged as a comedian.
    const rawEvents = data.events || [];
    const filteredByPerformer = rawEvents.filter(evt => {
      const performers = evt.performers || [];
      if (performers.length === 0) return true;
      return performers.some(p => (p.taxonomies || []).some(t => t.name === 'comedy'));
    });
    const droppedNonComedy = rawEvents.length - filteredByPerformer.length;
    if (droppedNonComedy > 0) log(`Big Shows: dropped ${droppedNonComedy} non-comedy events (no performer tagged comedy)`);
    const events = filteredByPerformer.map(evt => {
      const dt = new Date(evt.datetime_local);
      return {
        title: evt.short_title || evt.title,
        date: evt.datetime_local?.split('T')[0] || '',
        time: dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
        venue: evt.venue?.name || '',
        performers: (evt.performers || []).map(p => p.name).join(', '),
        performerImages: (evt.performers || []).reduce((acc, p) => {
          const attr = (p.image_attribution || '').toLowerCase();
          if (p.image && !p.image.includes('/generic-comedy') && !attr.startsWith('seatgeek')) acc[p.name] = p.image;
          return acc;
        }, {}),
        price: evt.stats?.lowest_price || null,
        url: evt.url || '',
        id: evt.id,
        source: 'seatgeek',
        // SeatGeek free API doesn't expose listing counts, but check stats if available
        soldout: evt.stats?.listing_count === 0 || false
      };
    });
    log(`Big Shows: ${events.length} events`);
    return events;
  } catch (e) {
    log(`Big Shows: ERROR - ${e.message}`);
    return [];
  }
}

// ---- Step 2e: Scrape Ticketmaster ----
const TM_API_KEY = process.env.TM_API_KEY;

async function scrapeTicketmaster() {
  log('Scraping Ticketmaster...');
  try {
    const data = await fetchJSON(`https://app.ticketmaster.com/discovery/v2/events.json?apikey=${TM_API_KEY}&classificationName=comedy&subGenreId=KZazBEonSMnZfZ7vF17&city=New+York&stateCode=NY&size=50&sort=date,asc`);
    const events = (data._embedded?.events || [])
      .filter(evt => evt.dates?.status?.code !== 'cancelled')
      .map(evt => {
      const startDate = evt.dates?.start?.localDate || '';
      const startTime = evt.dates?.start?.localTime || '';
      const dt = startTime ? new Date(`${startDate}T${startTime}`) : null;
      const venue = evt._embedded?.venues?.[0];

      // Prefer non-/dam/c/ (artist/event-specific) images; fall back to /dam/c/ when nothing else exists.
      const pickBest = (imgs) => {
        const nonGeneric = imgs.filter(i => i.url && !/ticketm\.net\/dam\/c\//.test(i.url));
        const pool = nonGeneric.length ? nonGeneric : imgs.filter(i => i.url);
        return pool.filter(i => i.ratio === '16_9').sort((x, y) => (y.width || 0) - (x.width || 0))[0]
          || pool.sort((x, y) => (y.width || 0) - (x.width || 0))[0];
      };
      const performerImages = {};
      (evt._embedded?.attractions || []).forEach(a => {
        const best = pickBest(a.images || []);
        if (best?.url) performerImages[a.name] = best.url;
      });

      // Event-level image (promotional poster/photo).
      const bestEvtImg = pickBest(evt.images || []);
      const eventImage = bestEvtImg?.url || '';

      // Ticketmaster status: "onsale", "offsale", "rescheduled", "postponed"
      // (cancelled events are filtered out above). 'offsale' is ambiguous: it
      // covers genuinely sold-out events AND events whose public on-sale hasn't
      // started yet. Only call it sold out once the public sale window has opened.
      const statusCode = evt.dates?.status?.code || '';
      const saleStart = evt.sales?.public?.startDateTime;
      const saleStarted = !saleStart || new Date(saleStart) <= new Date();
      const soldout = statusCode === 'offsale' && saleStarted;

      return {
        title: evt.name || '',
        date: startDate,
        time: dt ? dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }) : '',
        venue: venue?.name || '',
        performers: (evt._embedded?.attractions || []).map(a => a.name).join(', '),
        performerImages,
        eventImage,
        price: evt.priceRanges?.[0]?.min || null,
        url: evt.url || '',
        id: evt.id,
        source: 'ticketmaster',
        soldout
      };
    });
    log(`Ticketmaster: ${events.length} events`);
    return events;
  } catch (e) {
    log(`Ticketmaster: ERROR - ${e.message}`);
    return [];
  }
}

// Non-comedy acts that get scraped due to broad Ticketmaster/SeatGeek classification
const BIG_SHOWS_BLOCKLIST = [
  'dj akademiks',
];

// ---- Dedupe SeatGeek + Ticketmaster events ----
function mergeEvents(seatgeekEvents, ticketmasterEvents) {
  // Build lookup from SeatGeek: normalize title+date → index in merged array
  const sgKeyToIndex = new Map();
  const merged = seatgeekEvents.map(evt => {
    // Initialize ticketLinks with the SeatGeek source
    return { ...evt, ticketLinks: [{ source: 'seatgeek', url: evt.url }] };
  });

  merged.forEach((evt, idx) => {
    const titleKey = `${evt.title.toLowerCase().replace(/[^a-z0-9]/g, '')}|${evt.date}`;
    sgKeyToIndex.set(titleKey, idx);
    if (evt.performers) {
      evt.performers.split(', ').forEach(p => {
        sgKeyToIndex.set(`${p.toLowerCase().replace(/[^a-z0-9]/g, '')}|${evt.date}`, idx);
      });
    }
  });

  // Add TM events: if duplicate, attach TM URL to existing event; if unique, add as new
  let added = 0, linked = 0;
  ticketmasterEvents.forEach(evt => {
    const titleKey = `${evt.title.toLowerCase().replace(/[^a-z0-9]/g, '')}|${evt.date}`;
    const performerKeys = evt.performers
      ? evt.performers.split(', ').map(p => `${p.toLowerCase().replace(/[^a-z0-9]/g, '')}|${evt.date}`)
      : [];

    // Find matching SeatGeek event
    let matchIdx = sgKeyToIndex.get(titleKey);
    if (matchIdx === undefined) {
      for (const k of performerKeys) {
        matchIdx = sgKeyToIndex.get(k);
        if (matchIdx !== undefined) break;
      }
    }
    // Fuzzy match: check if SG performer's name words appear at the start of TM title
    // Handles spelling variations like SG "Ruslan Bely" vs TM "RUSLAN BELIY STAND UP SHOW"
    if (matchIdx === undefined) {
      const tmWords = evt.title.toLowerCase().replace(/[^a-z\s]/g, '').trim().split(/\s+/);
      const tmDate = evt.date;
      for (const [sgKey, sgIdx] of sgKeyToIndex) {
        const [sgName, sgDate] = sgKey.split('|');
        if (sgDate !== tmDate) continue;
        const sgEvt = merged[sgIdx];
        const sgPerformerWords = (sgEvt.performers || sgEvt.title).toLowerCase().replace(/[^a-z\s]/g, '').trim().split(/\s+/).filter(w => w.length >= 3);
        if (sgPerformerWords.length < 2) continue;
        const tmStart = tmWords.slice(0, sgPerformerWords.length + 2);
        // Fuzzy word compare: shared first N chars, tolerant of 1-char spelling differences
        const allMatch = sgPerformerWords.every(w => tmStart.some(tw => {
          if (tw === w) return true;
          const min = Math.min(tw.length, w.length);
          let shared = 0; for (let i = 0; i < min; i++) { if (tw[i] === w[i]) shared++; }
          return shared >= 3 && shared >= min - 1;
        }));
        if (allMatch) {
          matchIdx = sgIdx;
          break;
        }
      }
    }

    if (matchIdx !== undefined) {
      // Duplicate — attach Ticketmaster URL if not already linked
      const alreadyHasTM = merged[matchIdx].ticketLinks.some(l => l.source === 'ticketmaster');
      if (!alreadyHasTM) {
        merged[matchIdx].ticketLinks.push({ source: 'ticketmaster', url: evt.url });
        linked++;
      }
      // Also grab TM price/soldout/eventImage if SG doesn't have it
      if (!merged[matchIdx].price && evt.price) merged[matchIdx].price = evt.price;
      if (evt.soldout && !merged[matchIdx].soldout) merged[matchIdx].soldout = evt.soldout;
      if (!merged[matchIdx].eventImage && evt.eventImage) merged[matchIdx].eventImage = evt.eventImage;
      if (!merged[matchIdx].time && evt.time) merged[matchIdx].time = evt.time;
      if (!merged[matchIdx].venue && evt.venue) merged[matchIdx].venue = evt.venue;
    } else {
      // Unique TM event — add with ticketLinks
      merged.push({ ...evt, ticketLinks: [{ source: 'ticketmaster', url: evt.url }] });
      added++;
    }
  });
  // Filter out non-comedy acts AND placeholder dates beyond 12 months (SeatGeek emits 5-yr-out dates for TBD shows).
  const cap12mo = new Date(); cap12mo.setFullYear(cap12mo.getFullYear() + 1);
  const cap12moStr = cap12mo.toISOString().split('T')[0];
  const filtered = merged.filter(evt => {
    const title = (evt.title || '').toLowerCase();
    const performers = (evt.performers || '').toLowerCase();
    if (BIG_SHOWS_BLOCKLIST.some(b => title.includes(b) || performers.includes(b))) return false;
    if (evt.date && evt.date > cap12moStr) return false;
    return true;
  });
  const blockedCount = merged.length - filtered.length;
  log(`Merge: ${seatgeekEvents.length} SeatGeek + ${ticketmasterEvents.length} Ticketmaster → ${linked} linked (multi-source), ${added} unique TM added → ${filtered.length} total${blockedCount ? ` (${blockedCount} dropped: blocklist or >12mo out)` : ''}`);
  return filtered;
}

// ---- Step 4: Download image ----
async function downloadPhoto(url, filename) {
  try {
    const buffer = await fetch(url);
    if (buffer.length < 500) return null; // too small, probably error page

    // Reject tiny images (SeatGeek generic thumbnails are 280x210 / ~5-8KB)
    if (buffer.length < 10000) {
      log(`  Rejected ${filename}: too small (${buffer.length} bytes)`);
      return null;
    }

    // Check image dimensions from headers
    if (buffer[0] === 0x89 && buffer[1] === 0x50) { // PNG
      const w = buffer.readUInt32BE(16);
      const h = buffer.readUInt32BE(20);
      // Reject Instagram icons (large square PNGs)
      if (w === h && w > 2000 && buffer.length > 500000) {
        log(`  Rejected ${filename}: suspicious icon (${w}x${h}, ${buffer.length} bytes)`);
        return null;
      }
      // Reject tiny PNGs
      if (w < 300 && h < 300) {
        log(`  Rejected ${filename}: too small (${w}x${h})`);
        return null;
      }
    } else if (buffer[0] === 0xFF && buffer[1] === 0xD8) { // JPEG
      // Parse JPEG SOF marker for dimensions
      let offset = 2;
      while (offset < buffer.length - 8) {
        if (buffer[offset] !== 0xFF) break;
        const marker = buffer[offset + 1];
        if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
          const h = buffer.readUInt16BE(offset + 5);
          const w = buffer.readUInt16BE(offset + 7);
          if (w < 300 && h < 300) {
            log(`  Rejected ${filename}: too small (${w}x${h})`);
            return null;
          }
          break;
        }
        const len = buffer.readUInt16BE(offset + 2);
        offset += 2 + len;
      }
    }

    // If already exists as any format, skip
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    if (manifest[filename]) return manifest[filename];

    // Save in original format (no conversion dependency needed)
    const ext = guessExtension(url, buffer);
    const finalPath = path.join(PHOTOS_DIR, `${filename}${ext}`);
    fs.writeFileSync(finalPath, buffer);
    return ext;
  } catch (e) {
    log(`  Download failed for ${filename}: ${e.message}`);
    return null;
  }
}

function guessExtension(url, buffer) {
  // Check URL
  const urlExt = url.match(/\.(jpg|jpeg|png|webp|gif)(\?|$)/i);
  if (urlExt) return '.' + urlExt[1].toLowerCase().replace('jpeg', 'jpg');

  // Check magic bytes
  if (buffer[0] === 0xFF && buffer[1] === 0xD8) return '.jpg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50) return '.png';
  if (buffer[0] === 0x52 && buffer[1] === 0x49) return '.webp';

  return '.jpg'; // default
}

// ---- Step 5a: Fetch Stand bio from profile page ----
async function fetchStandBio(name) {
  try {
    const slug = nameToSlug(name);
    const html = await fetchText(`https://thestandnyc.com/comedians/${slug}`);
    // Bio is bare text (5+ tabs indent) after show listings, possibly multi-paragraph
    const match = html.match(/\n\n\t{4,}([A-Z](?:[^\n]|\n(?!\s*<\/div>))+)/s);
    if (!match) return null;
    let bio = match[1].trim()
      .replace(/[\t]+/g, ' ')
      .replace(/\n\s*\n/g, ' ')
      .replace(/\n/g, ' ')
      .replace(/\s{2,}/g, ' ');
    if (bio.length < 30) return null;
    return bio;
  } catch {
    return null;
  }
}

// ---- Step 5b: Fetch Wikipedia bio ----
async function fetchWikiBio(name) {
  try {
    const encoded = encodeURIComponent(name.replace(/\s+/g, '_'));
    const data = await fetchJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`);
    if (!data.extract) return null;

    // REJECT disambiguation pages — extracts like "X may refer to:Y (comedian)..."
    // contain "comedian" so the regex would falsely pass them.
    if (data.type === 'disambiguation' || /\bmay refer to\b/i.test(data.extract)) return null;

    // Reject extracts about TV shows / films / albums (not the person).
    if (/\bis an? (american|british|canadian|australian|indian|pakistani|irish)?\s*(tv series|television series|film|movie|album|sitcom|crime drama)\b/i.test(data.extract)) return null;

    // Verify it's about a comedian/performer
    const text = data.extract.toLowerCase();
    const isComedian = /comedian|comedy|stand-up|tv show|podcast|actor|actress|writer|improv|sketch|snl|netflix|hbo|late night|tonight show/i.test(text);
    if (!isComedian) return null;

    return data.extract.slice(0, 300);
  } catch {
    return null;
  }
}

// ---- Generic bio filter ----
function isGenericBio(bio) {
  if (!bio || bio.length < 10) return true;
  const lower = bio.toLowerCase();
  // NYCC's site-wide og:description boilerplate ("Comedians peforming at upcoming shows...",
  // "Info on X including upcoming shows...") — never an actual bio.
  if (/^comedians peforming at|^comedians performing at|^info on .+ (including|at) upcoming shows/i.test(bio)) return true;
  // Pure template bios
  if (/^[\w\s.'-]+ is a (stand-up )?comedian/.test(lower) && bio.length < 80) return true;
  if (/^[\w\s.'-]+ is a regular at/.test(lower)) return true;
  // Filler patterns (no real content)
  if (/performs regularly|regular at|clubs across the city|comedy circuit|nyc comedy scene|performing on the/.test(lower) && bio.length < 200) return true;
  if (/hosts? the .+ podcast/.test(lower) && !/netflix|hbo|comedy central|snl|tonight show|late night|conan|fallon|kimmel|colbert|daily show|album|special|award|festival/i.test(lower) && bio.length < 150) return true;
  // Has real credits? Keep it
  if (/netflix|hbo|comedy central|snl|saturday night|tonight show|late night|conan|fallon|kimmel|colbert|letterman|daily show|imdb/i.test(bio)) return false;
  // Short + generic pattern
  if (/^[\w\s.'-]+ is a comedian/.test(lower) && bio.length < 120) return true;
  return false;
}

// ---- Scrape Comedy Cellar availability (sold out detection) ----
// Keep AVAILABILITY_DAYS equal to the lineup window in scrapeCellar() — any show
// we list but never check availability for renders as bookable whether it is or not.
const AVAILABILITY_DAYS = 30;
const AVAILABILITY_CONCURRENCY = 6;

// One getShows row → our row, by the rule the club's own page uses since 2026-12-28
// (reservation-v5/js/rules.js). `totalGuests` is gone; `available` is the seat count
// and comes only with some shows. No count = not sold out. A show with a `forwardUrl`
// is sold in the club's shop: it carries max 1 / available 0, which is not a count.
function toAvailability(s) {
  const forwarded = typeof s.forwardUrl === 'string' && s.forwardUrl.trim() !== '';
  const counted = !forwarded && Number.isFinite(s.available);
  return {
    time: s.time,
    description: s.description,
    soldout: !forwarded && (!!s.soldout || (counted && s.available < 1)),
    seatsLeft: counted ? Math.max(0, s.available) : null,
    cover: s.cover,
    timestamp: s.timestamp
  };
}

// What to write to availability-cache.json. An empty scrape keeps the last good days,
// minus past ones, with the old `prebaked` stamp so ~/scripts/tonightnyc-health.py
// still flags it. Same idea as scripts/lib/keep-last-good.js, for a date-keyed object.
function availabilityCache(prev, fresh, now = new Date()) {
  const hasShows = days => Object.values(days || {}).some(d => Array.isArray(d) && d.length);
  if (!hasShows(fresh)) {
    const today = todayInNY(now);
    const kept = Object.fromEntries(Object.entries(prev?.availability || {}).filter(([date]) => date >= today));
    if (hasShows(kept)) {
      return { availability: kept, prebaked: prev.prebaked, keptFrom: prev.keptFrom || prev.prebaked };
    }
  }
  return { availability: fresh, prebaked: now.toISOString() };
}

async function scrapeAvailability() {
  try {
    // getShows needs no token since the club's 2026-12-28 page change.
    // Fetch availability for the same 30-day window scrapeCellar() covers.
    // It used to stop at 7 days, which meant every show from day 8 onward silently
    // rendered as "Reserve" — the UI can't tell "not sold out" from "never checked".
    // The reservation API answers well past 30 days (verified out to ~60), so the
    // window is now the lineup window; days the API has no shows for come back [].
    const dates = [];
    const now = new Date();
    for (let i = 0; i < AVAILABILITY_DAYS; i++) {
      const d = new Date(now);
      d.setDate(now.getDate() + i);
      dates.push(d.toISOString().split('T')[0]);
    }

    const results = {};
    const failed = [];
    // Chunked rather than one big Promise.all — 30 simultaneous POSTs to the
    // reservation API is a good way to start getting rate-limited.
    for (let i = 0; i < dates.length; i += AVAILABILITY_CONCURRENCY) {
      const chunk = dates.slice(i, i + AVAILABILITY_CONCURRENCY);
      await Promise.all(chunk.map(async dateStr => {
        try {
          const resp = await fetchPost(
            'https://www.comedycellar.com/reservations/api/getShows',
            { date: dateStr }
          );
          const data = JSON.parse(resp.toString());
          const shows = data?.data?.showInfo?.shows;
          if (!Array.isArray(shows)) throw new Error(`no show list in the answer (${String(data?.message).slice(0, 80)})`);
          results[dateStr] = shows.map(toAvailability);
        } catch (e) {
          // Leave the key absent instead of writing []. An empty array reads as
          // "checked, nothing sold out"; absent reads as "not checked", which is
          // the truth and is what `coverage` below reports on.
          log(`Availability: failed for ${dateStr}: ${e.message}`);
          failed.push(dateStr);
        }
      }));
    }

    const totalSoldOut = Object.values(results).flat().filter(s => s.soldout).length;
    const totalShows = Object.values(results).flat().length;
    log(`Availability: ${totalShows} shows across ${Object.keys(results).length}/${dates.length} days, ${totalSoldOut} sold out` +
        (failed.length ? ` — ${failed.length} day(s) failed: ${failed.join(', ')}` : ''));
    return results;
  } catch (e) {
    log(`Availability scrape failed: ${e.message}`);
    return {};
  }
}

// ---- Main ----
async function main() {
  const startTime = Date.now();
  log('=== PREBAKE START ===');

  // Load existing data
  let manifest = {};
  try { manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')); } catch {}
  let comedianDB = [];
  try { comedianDB = JSON.parse(fs.readFileSync(COMEDIANS_PATH, 'utf8')); } catch {}
  const dbByName = new Map(comedianDB.map(c => [c.name, c]));

  // Scrape all sources in parallel
  const [cellarResult, standResult, gothamShows, nyccShows, standupnyShows, unionhallShows, seatgeekEvents, ticketmasterEvents, availability] = await Promise.all([
    scrapeCellar(),
    scrapeStand(),
    scrapeGotham(),
    scrapeNYCC(),
    scrapeStandupNY(),
    scrapeUnionHall().catch(e => { log(`Union Hall: ERROR - ${e.message}`); return []; }),
    scrapeBigShows(),
    scrapeTicketmaster(),
    scrapeAvailability(),
  ]);

  // Merge SeatGeek + Ticketmaster, deduplicating by title+date
  const bigShowEvents = mergeEvents(seatgeekEvents, ticketmasterEvents);

  const { comedians: cellarComedians, batchResults, dates: cellarDates } = cellarResult;
  const { comedians: standComedians, shows: standShows } = standResult;

  // Save all show data as static JSON files (served from CDN, zero function invocations)
  const CACHE_DIR = path.join(ROOT, 'public', 'data');

  // Cellar batch — same format as /api/lineup-batch response
  fs.writeFileSync(path.join(CACHE_DIR, 'cellar-cache.json'), JSON.stringify({
    results: batchResults, dates: cellarDates, count: cellarDates.length,
    prebaked: new Date().toISOString()
  }) + '\n');
  log(`Saved cellar-cache.json (${cellarDates.length} days)`);

  // Club caches + big shows. An empty scrape keeps the last good list (minus past
  // dates) and the old `prebaked` stamp — see scripts/lib/keep-last-good.js. A single
  // Gotham 503 on 2026-11-09 wrote [] over 107 good shows and blanked the venue.
  const bake = (file, list, source, listKey = 'shows') =>
    writeShowCache(CACHE_DIR, file, list, { listKey, source, log });

  // Stand shows — same format as /api/the-stand response
  bake('stand-cache.json', standShows, 'thestandnyc.com');

  // Gotham — same format as /api/gotham response
  bake('gotham-cache.json', gothamShows, 'gothamcomedyclub.com');

  // NYCC — same format as /api/nycc response
  bake('nycc-cache.json', nyccShows, 'newyorkcomedyclub.com');

  // Stand Up NY — same format as /api/standupny response.
  // Some VenuePilot posters are presigned S3 links (`?X-Amz-Credential=AKIA…&X-Amz-Expires=900`).
  // They expire 15 min after the scrape, and the bare URL is private (403), so a cached copy never
  // loads, and its AKIA key id trips gitleaks (security check FAIL 2026-10-24). Drop those images
  // from the cache only; the live /api/standupny response still carries the fresh link.
  const standupnyCacheShows = standupnyShows.map(s =>
    /[?&]X-Amz-/.test(s.image || '') ? { ...s, image: '' } : s);
  bake('standupny-cache.json', standupnyCacheShows, 'standupny.com');

  // Union Hall — same { shows, count, source } shape as /api/clubs?venue=union-hall
  bake('unionhall-cache.json', unionhallShows, 'unionhallny.com (Eventbrite)');

  // Big Shows — same format as /api/big-shows response
  bake('big-shows-cache.json', bigShowEvents, 'seatgeek.com+ticketmaster.com', 'events');

  // Availability — sold out status per show per day
  const availabilityPath = path.join(CACHE_DIR, 'availability-cache.json');
  let prevAvailability = null;
  try { prevAvailability = JSON.parse(fs.readFileSync(availabilityPath, 'utf8')); } catch {}
  const availabilityOut = availabilityCache(prevAvailability, availability);
  fs.writeFileSync(availabilityPath, JSON.stringify(availabilityOut) + '\n');
  const totalSoldOut = Object.values(availabilityOut.availability).flat().filter(s => s.soldout).length;
  log(`Saved availability-cache.json (${totalSoldOut} sold out)` +
      (availabilityOut.keptFrom ? `: scrape returned 0, KEPT last good list from ${availabilityOut.keptFrom}` : ''));

  // Capture this run's shows into the append-only past-shows archive (public/data/archive/).
  // Wrapped so an archive hiccup never fails the nightly bake.
  try { require('./archive-shows').run(); }
  catch (e) { log(`archive-shows failed: ${e.message}`); }

  // Merge all comedian names + photo URLs
  const allComedians = new Map(); // name -> { photoUrl, tagline, source }
  for (const [name, data] of cellarComedians) {
    allComedians.set(name, { ...data });
  }
  for (const [name, data] of standComedians) {
    if (!allComedians.has(name)) {
      allComedians.set(name, { ...data });
    } else if (!allComedians.get(name).photoUrl && data.photoUrl) {
      allComedians.get(name).photoUrl = data.photoUrl;
    }
  }

  // Add the club-scraper venues to the photo pipeline.
  //
  // Until now only Cellar, The Stand and big shows fed `allComedians`, so a comedian
  // who only ever plays NY Comedy Club or Stand Up NY got a photo purely by accident —
  // if their name happened to also appear on a Cellar lineup. That's why those tabs
  // looked bare next to the Cellar tab: Stand Up NY sat at 25% photo coverage and
  // NY Comedy Club at 54%, against Cellar's near-complete set.
  //
  // Gotham and Union Hall are not listed here on purpose: their scrapers return
  // title-only shows with no `comedians` array (Union Hall comes from Eventbrite,
  // Gotham from a calendar widget), so there are no names to look up. Fixing those
  // means parsing performers out of event titles, which is a separate job.
  for (const [venueLabel, shows] of [['nycc', nyccShows], ['standupny', standupnyShows]]) {
    for (const show of shows || []) {
      for (const rawName of show.comedians || []) {
        const name = normalizeName(String(rawName || '').trim());
        if (!isLikelyPersonName(name)) continue;
        // Stand Up NY's poster OCR carries its own headshots; prefer those.
        const photoUrl = show.comedianPhotos?.[rawName] || show.comedianPhotos?.[name] || '';
        if (!allComedians.has(name)) {
          allComedians.set(name, { photoUrl, tagline: '', source: venueLabel });
        } else if (!allComedians.get(name).photoUrl && photoUrl) {
          allComedians.get(name).photoUrl = photoUrl;
        }
      }
    }
  }

  // Add Big Show performers to photo pipeline
  for (const evt of bigShowEvents) {
    const performers = (evt.performers || '').split(',').map(p => p.split(' - ')[0].trim()).filter(Boolean);
    for (const name of performers) {
      if (allComedians.has(name)) continue;
      // Get best performer image, filtering out generic Ticketmaster category images (/dam/c/)
      let photoUrl = '';
      if (evt.performerImages?.[name]) {
        const url = evt.performerImages[name];
        if (!url.includes('/dam/c/')) photoUrl = url; // /dam/c/ = TM category placeholder
      }
      // Fall back to event-level image (promotional poster from Ticketmaster)
      if (!photoUrl && evt.eventImage) photoUrl = evt.eventImage;
      allComedians.set(name, { photoUrl, tagline: '', source: evt.source || 'big-show' });
    }
  }

  log(`Total unique comedians across all sources: ${allComedians.size}`);

  // Find comedians missing local photos
  let downloadCount = 0;
  let skipCount = 0;
  let failCount = 0;

  for (const [name, data] of allComedians) {
    const filename = nameToFilename(name);
    if (manifest[filename]) {
      skipCount++;
      continue; // Already have a local photo
    }

    // Try the scraped photo URL first
    if (data.photoUrl) {
      // Skip SeatGeek placeholders
      if (data.photoUrl.includes('seatgeek.com') && /placeholder|generic/i.test(data.photoUrl)) {
        // Skip placeholder
      } else {
        const ext = await downloadPhoto(data.photoUrl, filename);
        if (ext) {
          manifest[filename] = ext;
          downloadCount++;
          log(`  Downloaded: ${name} (${ext}) from ${data.source || 'scraped'}`);
          continue;
        }
      }
    }

    // Try additional sources (Stand profile, NYCC profile, Instagram)
    const found = await findPhoto(name);
    if (found) {
      const ext = await downloadPhoto(found.url, filename);
      if (ext) {
        manifest[filename] = ext;
        downloadCount++;
        log(`  Downloaded: ${name} (${ext}) from ${found.source}`);
        continue;
      }
    }

    failCount++;
  }

  log(`Photos — downloaded: ${downloadCount}, skipped (already local): ${skipCount}, not found: ${failCount}`);

  // Update bios for comedians missing them in the DB
  let bioCount = 0;
  let standBioCount = 0;
  for (const [name, data] of allComedians) {
    const existing = dbByName.get(name);

    // Add to DB if not present
    if (!existing) {
      const newEntry = { name, venues: [] };
      if (data.tagline && !isGenericBio(data.tagline)) {
        newEntry.bio = data.tagline;
      }
      comedianDB.push(newEntry);
      dbByName.set(name, newEntry);
    }

    const entry = dbByName.get(name);

    // Clean up filler bios that passed old filters
    if (entry.bio && isGenericBio(entry.bio)) {
      delete entry.bio;
    }

    // Scrape Stand bio for Stand comedians missing bio_stand
    const isStandComedian = data.source === 'stand' || (entry.venues && entry.venues.includes('the_stand'));
    if (isStandComedian && !entry.bio_stand) {
      const standBio = await fetchStandBio(name);
      if (standBio && !isGenericBio(standBio)) {
        entry.bio_stand = standBio;
        standBioCount++;
      }
    }

    // Try Wikipedia for comedians with no bio at all
    const hasBio = entry.bio || entry.bio_stand;
    if (!hasBio) {
      const wikiBio = await fetchWikiBio(name);
      if (wikiBio && !isGenericBio(wikiBio)) {
        entry.bio_wiki = wikiBio;
        bioCount++;
      }
    }

    // Save Cellar tagline if we have one and it's better
    if (data.tagline && !isGenericBio(data.tagline)) {
      if (!entry.tagline_cellar || data.tagline.length > (entry.tagline_cellar || '').length) {
        entry.tagline_cellar = data.tagline;
      }
    }
  }

  log(`Bios — Stand profiles: ${standBioCount}, Wikipedia: ${bioCount}`);

  // Enrich Big Shows performerImages with local photos or eventImage for events missing images
  let enrichedCount = 0;
  for (const evt of bigShowEvents) {
    const performers = (evt.performers || '').split(',').map(p => p.split(' - ')[0].trim()).filter(Boolean);
    let hasAnyPhoto = Object.keys(evt.performerImages || {}).length > 0;
    for (const name of performers) {
      if (evt.performerImages[name]) continue; // already has an API image
      const filename = nameToFilename(name);
      if (manifest[filename]) {
        evt.performerImages[name] = `/photos/${filename}${manifest[filename]}`;
        enrichedCount++;
        hasAnyPhoto = true;
      }
    }
    // Last resort: use eventImage (TM promotional poster) if no performer photo found
    if (!hasAnyPhoto && evt.eventImage && performers.length > 0) {
      evt.performerImages[performers[0]] = evt.eventImage;
      enrichedCount++;
    }
  }
  if (enrichedCount > 0) {
    log(`Enriched ${enrichedCount} Big Shows performers with local photos`);
    // Re-write big-shows-cache.json with enriched images
    writeShowCache(CACHE_DIR, 'big-shows-cache.json', bigShowEvents,
      { listKey: 'events', source: 'seatgeek.com+ticketmaster.com' });
  }

  // ---- Step 7: Self-healing Wikipedia gap-fill ----
  // For every comedian still missing a bio or photo (across all sources +
  // local blob), hit Wikipedia REST and fill bio_wiki / photo_wiki.
  // NEVER overwrites existing fields. Failures are logged and swallowed
  // so a Wikipedia outage cannot break the prebake.
  try {
    // Tight disambiguation: require comedy person-noun, reject TV series/film/album extracts,
    // require last-name token in extract (avoids Jake Silberman → Silbermann mismatches).
    const COMEDIAN_RE = /\b(comedian|stand-up|stand up|comic\b|comedy festival|sketch comedy|comedy central|saturday night live|snl writer|conan o'brien|tonight show)\b/i;
    const NOT_PERSON_RE = /\bis an? (american|british|canadian|australian|irish|new zealand)?\s*(television series|tv series|sitcom|drama|crime drama|film|movie|album|song|video game|book|novel|play|musical|reality (show|series)|podcast series)\b/i;
    const lastTok = (name) => {
      const parts = name.replace(/\b(jr|sr|ii|iii|iv)\b\.?/gi, '').replace(/[^a-z\s]/gi, ' ').trim().split(/\s+/);
      return parts.length ? parts[parts.length - 1].toLowerCase() : '';
    };
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));

    async function wikiSummary(name, allowVariant = true) {
      try {
        const slug = encodeURIComponent(name.replace(/\s+/g, '_'));
        const data = await fetchJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`);
        if (!data || data.type === 'disambiguation' || !data.extract) {
          if (allowVariant) { await sleep(100); return wikiSummary(`${name} (comedian)`, false); }
          return null;
        }
        const extract = data.extract;
        if (NOT_PERSON_RE.test(extract)) {
          if (allowVariant) { await sleep(100); return wikiSummary(`${name} (comedian)`, false); }
          return null;
        }
        if (!COMEDIAN_RE.test(extract.toLowerCase())) {
          if (allowVariant) { await sleep(100); return wikiSummary(`${name} (comedian)`, false); }
          return null;
        }
        const last = lastTok(name);
        if (last && last.length >= 3 && !extract.toLowerCase().includes(last)) {
          if (allowVariant) { await sleep(100); return wikiSummary(`${name} (comedian)`, false); }
          return null;
        }
        return { bio: extract.substring(0, 2000), photo: data.thumbnail?.source || '' };
      } catch {
        return null;
      }
    }

    const blobs = new Set(fs.readdirSync(path.join(ROOT, 'public', 'photos')));
    let scanned = 0, addedBios = 0, addedPhotos = 0;
    for (const c of comedianDB) {
      const hasBio = c.bio || c.bio_stand || c.bio_wiki || c.tagline_cellar;
      const hasPhotoUrl = c.photo_nycc || c.photo_stand || c.photo_cellar || c.photo_wiki;
      let hasBlob = false;
      if (!hasPhotoUrl) {
        const fn = nameToFilename(c.name);
        hasBlob = ['jpg', 'jpeg', 'png', 'webp'].some(ext => blobs.has(`${fn}.${ext}`));
      }
      const needBio = !hasBio;
      const needPhoto = !hasPhotoUrl && !hasBlob;
      if (!needBio && !needPhoto) continue;
      scanned++;
      const w = await wikiSummary(c.name);
      if (w) {
        if (needBio && w.bio && !c.bio_wiki) { c.bio_wiki = w.bio; addedBios++; }
        if (needPhoto && w.photo && !c.photo_wiki) { c.photo_wiki = w.photo; addedPhotos++; }
      }
      await sleep(100);
    }
    log(`🩹 Gap-fill: scanned ${scanned}, added ${addedBios} bios, ${addedPhotos} photos`);
  } catch (e) {
    log(`Gap-fill skipped (error): ${e.message}`);
  }

  // Sort manifest alphabetically for clean diffs
  const sortedManifest = {};
  for (const key of Object.keys(manifest).sort()) {
    sortedManifest[key] = manifest[key];
  }

  // Write updated files
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(sortedManifest, null, 2) + '\n');
  fs.writeFileSync(COMEDIANS_PATH, JSON.stringify(comedianDB, null, 2) + '\n');

  log(`Manifest: ${Object.keys(sortedManifest).length} entries`);
  log(`Comedian DB: ${comedianDB.length} entries`);

  // Git commit/push handled by GitHub Actions workflow (not this script)

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  log(`=== PREBAKE DONE in ${elapsed}s ===\n`);
}

// `require('./prebake')` (tests) loads the helpers without running the bake.
if (require.main === module) {
  main().catch(e => {
    log(`FATAL: ${e.message}`);
    process.exit(1);
  });
}

module.exports = { fetch };
