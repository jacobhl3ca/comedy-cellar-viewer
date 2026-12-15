// ---- Jazz mode ----
// When mode-select is set to 'jazz' the comedy data path is skipped; this module
// owns rendering for the jazz feed. Reuses the existing #venue-source-tabs,
// #day-tabs, and #shows-container DOM plus the .big-show-card CSS that Tonight
// NYC already ships.

const JAZZ_MODE_KEY = 'tonightnyc-mode';

let JAZZ_DATA = { shows: [], today: '', generated_at: '' };
let JAZZ_PHOTOS = {};
let jazzActiveVenue = 'all';
let jazzActiveDate = 'all';

const JAZZ_VENUE_TABS = [
  { key: 'all',                    label: 'All Venues' },
  { key: 'Blue Note NYC',          label: 'Blue Note' },
  { key: 'Village Vanguard',       label: 'Vanguard' },
  { key: 'Smoke Jazz',             label: 'Smoke' },
  { key: 'Birdland',               label: 'Birdland' },
  { key: 'Jazz at Lincoln Center', label: 'JALC' },
  { key: 'Smalls',                 label: 'Smalls/Mezzrow' },
  { key: 'Other',                  label: 'Other' },
];

const JAZZ_SMALLS_LIKE = new Set(['Smalls', 'Mezzrow', 'Jazzcultural']);
const JAZZ_BARE_CITY_RX = /^[A-Z][a-zA-Z]+(?:[\s.-]+[A-Z][a-zA-Z]+)*,\s*[A-Z]{2}$/;
const JAZZ_MIC_ICON = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;

function jazzEscape(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function jazzVenueMatches(show) {
  if (jazzActiveVenue === 'all') return true;
  if (jazzActiveVenue === 'Smalls') return JAZZ_SMALLS_LIKE.has(show.venue_label);
  return show.venue_label === jazzActiveVenue;
}

function jazzFilteredShows() {
  return JAZZ_DATA.shows.filter(s => {
    if (!jazzVenueMatches(s)) return false;
    if (jazzActiveDate !== 'all' && s.date !== jazzActiveDate) return false;
    return true;
  });
}

function jazzDayTabLabel(iso) {
  const d = new Date(iso + 'T00:00:00');
  const today = new Date(JAZZ_DATA.today + 'T00:00:00');
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  if (iso === JAZZ_DATA.today) return 'Today';
  if (d.getTime() === tomorrow.getTime()) return 'Tmrw';
  return d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + (d.getMonth() + 1) + '/' + d.getDate();
}

function jazzRenderVenueTabs() {
  const container = document.getElementById('venue-source-tabs');
  if (!container) return;
  container.innerHTML = JAZZ_VENUE_TABS.map(t =>
    `<button class="venue-source-tab ${t.key === jazzActiveVenue ? 'active' : ''}" data-venue="${jazzEscape(t.key)}">${jazzEscape(t.label)}</button>`
  ).join('');
  container.querySelectorAll('.venue-source-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      jazzActiveVenue = btn.dataset.venue;
      jazzRenderVenueTabs();
      jazzRenderDayTabs();
      jazzRenderShows();
    });
  });
}

function jazzRenderDayTabs() {
  const tabs = document.getElementById('day-tabs');
  if (!tabs) return;
  const dates = [...new Set(JAZZ_DATA.shows
    .filter(s => jazzActiveVenue === 'all' || jazzVenueMatches(s))
    .map(s => s.date))]
    .sort();
  const buttons = [`<button class="day-tab ${jazzActiveDate === 'all' ? 'active' : ''}" data-date="all">All</button>`]
    .concat(dates.slice(0, 21).map(d =>
      `<button class="day-tab ${jazzActiveDate === d ? 'active' : ''}" data-date="${d}">${jazzEscape(jazzDayTabLabel(d))}</button>`
    ));
  tabs.innerHTML = buttons.join('');
  tabs.querySelectorAll('.day-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      jazzActiveDate = jazzActiveDate === btn.dataset.date ? 'all' : btn.dataset.date;
      jazzRenderDayTabs();
      jazzRenderShows();
    });
  });
}

function jazzGroupShows(shows) {
  const groups = new Map();
  for (const s of shows) {
    const artists = Array.isArray(s.artists) ? s.artists : [];
    const title = (s.title || artists[0] || '').trim();
    const key = `${s.venue_label}|${title.toLowerCase()}|${[...artists].sort().join(',').toLowerCase()}`;
    if (!groups.has(key)) {
      groups.set(key, {
        title, artists,
        venue_label: s.venue_label,
        city: s.city,
        ticket_url: s.ticket_url,
        dates: [],
      });
    }
    groups.get(key).dates.push(s.date);
  }
  for (const g of groups.values()) {
    g.dates = [...new Set(g.dates)].sort();
    g.firstDate = g.dates[0];
  }
  return [...groups.values()].sort((a, b) =>
    a.firstDate.localeCompare(b.firstDate) ||
    a.venue_label.localeCompare(b.venue_label)
  );
}

function jazzPickPhoto(g) {
  for (const a of g.artists) {
    if (JAZZ_PHOTOS[a]) return JAZZ_PHOTOS[a];
  }
  return '';
}

function jazzDateBoxHTML(iso, ticketUrl) {
  const d = new Date(iso + 'T12:00:00');
  const today = new Date(JAZZ_DATA.today + 'T00:00:00');
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const isToday = iso === JAZZ_DATA.today;
  const isTomorrow = d.getTime() === tomorrow.getTime();
  const dayLabel = isToday ? 'Tonight' : isTomorrow ? 'Tmrw' : d.toLocaleDateString('en-US', { weekday: 'short' });
  const dateLabel = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const inner = `<span class="bdb-day">${jazzEscape(dayLabel)} ${jazzEscape(dateLabel)}</span>`;
  const todayClass = isToday ? ' is-today' : '';
  return ticketUrl
    ? `<div class="bdb-wrap"><a href="${jazzEscape(ticketUrl)}" target="_blank" rel="noopener" class="big-date-box${todayClass}">${inner}</a></div>`
    : `<div class="bdb-wrap"><span class="big-date-box${todayClass}">${inner}</span></div>`;
}

function jazzBigShowCardHTML(g) {
  const photoUrl = jazzPickPhoto(g);
  const photoHtml = photoUrl
    ? `<img src="${jazzEscape(photoUrl)}" alt="" class="big-show-photo" loading="lazy" onerror="this.style.display='none'">`
    : `<span class="big-show-photo big-show-photo-placeholder">${JAZZ_MIC_ICON}</span>`;

  const venue = g.venue_label || 'Other';
  const isBareCity = g.city && JAZZ_BARE_CITY_RX.test(g.city);
  const isKnownVenue = venue !== 'Other';
  const showCity = g.city && g.city !== venue && !(isBareCity && isKnownVenue);
  const venueLine = showCity
    ? `<div class="big-show-venue">${jazzEscape(venue)} · ${jazzEscape(g.city)}</div>`
    : `<div class="big-show-venue">${jazzEscape(venue)}</div>`;

  const dateBoxes = g.dates.map(d => jazzDateBoxHTML(d, g.ticket_url)).join('');

  const titleClean = (g.title || '').replace(/<[^>]+>/g, '');
  const showSubtitle = g.artists.length > 1 && titleClean.toLowerCase() !== g.artists.join(' · ').toLowerCase();
  const subtitle = showSubtitle
    ? `<div class="big-show-subtitle">${jazzEscape(g.artists.join(' · '))}</div>`
    : '';

  return `
    <div class="big-show-card">
      <div class="big-show-info">
        ${photoHtml}
        <div class="big-show-details">
          <div class="big-show-title" title="${jazzEscape(titleClean)}">${jazzEscape(titleClean)}</div>
          ${subtitle}
          ${venueLine}
          <div class="big-date-boxes">${dateBoxes}</div>
        </div>
      </div>
    </div>
  `;
}

function jazzRenderShows() {
  const container = document.getElementById('shows-container');
  if (!container) return;
  const shows = jazzFilteredShows();
  if (!shows.length) {
    container.innerHTML = '<div class="loading">No jazz shows match the current filter.</div>';
    return;
  }
  const groups = jazzGroupShows(shows);
  const cards = groups.map(jazzBigShowCardHTML).join('');
  container.innerHTML = `<div class="big-shows-section">${cards}</div>`;
}

function jazzResetHome() {
  jazzActiveVenue = 'all';
  jazzActiveDate = 'all';
  jazzRenderVenueTabs();
  jazzRenderDayTabs();
  jazzRenderShows();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function initJazzMode() {
  document.body.classList.add('mode-jazz');
  document.body.classList.add('picture-mode');

  // Theme — same wiring as comedy mode.
  if (typeof initTheme === 'function') {
    try { initTheme(); } catch {}
  }

  const cacheBust = 'v=' + Date.now();
  try {
    const [showsR, photosR] = await Promise.all([
      fetch('data/jazz_shows.json?' + cacheBust),
      fetch('data/jazz_photo_manifest.json?' + cacheBust).catch(() => null),
    ]);
    JAZZ_DATA = await showsR.json();
    if (photosR && photosR.ok) {
      try { JAZZ_PHOTOS = await photosR.json(); } catch { JAZZ_PHOTOS = {}; }
    }
  } catch (e) {
    document.getElementById('shows-container').innerHTML =
      '<div class="loading">Failed to load jazz data. Run <code>npm run build</code> first.</div>';
    document.getElementById('loading')?.style && (document.getElementById('loading').style.display = 'none');
    document.getElementById('schedule-filter-area')?.classList.add('ready');
    return;
  }

  document.getElementById('loading')?.style && (document.getElementById('loading').style.display = 'none');
  jazzRenderVenueTabs();
  jazzRenderDayTabs();
  jazzRenderShows();
  document.getElementById('schedule-filter-area')?.classList.add('ready');
}

function setupModeSelect() {
  const sel = document.getElementById('mode-select');
  if (!sel) return;
  const current = localStorage.getItem(JAZZ_MODE_KEY) === 'jazz' ? 'jazz' : 'comedy';
  sel.value = current;
  sel.addEventListener('change', () => {
    localStorage.setItem(JAZZ_MODE_KEY, sel.value);
    location.reload();
  });
}

function getMode() {
  // Jazz mode disabled in UI for now — dropdown removed pending rework. Restore by returning the localStorage check.
  return 'comedy';
}

// Expose to global scope — prevents terser from DCE'ing through the typeof guards in init.
window.initJazzMode = initJazzMode;
window.setupModeSelect = setupModeSelect;
window.getMode = getMode;
window.jazzResetHome = jazzResetHome;
// ---- Native bridge (Capacitor on iOS, no-op on web) ----
const Native = (function() {
  function cap() { return window.Capacitor; }
  function isNative() { return !!(cap() && cap().isNativePlatform && cap().isNativePlatform()); }
  function plugin(name) { return cap()?.Plugins?.[name]; }

  async function impact(style) {
    if (!isNative()) return;
    const Haptics = plugin('Haptics');
    if (!Haptics) return;
    try { await Haptics.impact({ style: style || 'Medium' }); } catch {}
  }

  async function selection() {
    if (!isNative()) return;
    const Haptics = plugin('Haptics');
    if (!Haptics) return;
    try { await Haptics.selectionStart(); await Haptics.selectionChanged(); await Haptics.selectionEnd(); } catch {}
  }

  async function share(title, url) {
    if (isNative()) {
      const Share = plugin('Share');
      if (Share) {
        try { await Share.share({ title, url, dialogTitle: title }); return 'native'; } catch { return 'cancelled'; }
      }
    }
    if (navigator.share) {
      try { await navigator.share({ title, url }); return 'webshare'; } catch { return 'cancelled'; }
    }
    try { await navigator.clipboard.writeText(url); return 'clipboard'; } catch { return 'failed'; }
  }

  let _notifPermissionAsked = false;
  async function ensureNotifPermission() {
    if (!isNative()) return false;
    const LN = plugin('LocalNotifications');
    if (!LN) return false;
    try {
      const current = await LN.checkPermissions();
      if (current.display === 'granted') return true;
      if (_notifPermissionAsked) return false;
      _notifPermissionAsked = true;
      const req = await LN.requestPermissions();
      return req.display === 'granted';
    } catch { return false; }
  }

  function hashId(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return Math.abs(h) % 2147483647;
  }

  // Reschedule all future reminders based on current favorites.
  // items: [{ dateStr, time, title, comedians, venue }]
  async function scheduleReminders(items) {
    if (!isNative()) return { scheduled: 0 };
    const LN = plugin('LocalNotifications');
    if (!LN) return { scheduled: 0 };
    const granted = await ensureNotifPermission();
    if (!granted) return { scheduled: 0 };

    const prefs = (typeof loadPrefs === 'function') ? loadPrefs() : { faves: [] };
    const faveSet = new Set(prefs.faves || []);
    const now = Date.now();
    const toSchedule = [];
    for (const it of items) {
      if (!it || !it.dateStr || !it.time) continue;
      const matching = (it.comedians || []).filter(n => faveSet.has(n));
      if (matching.length === 0) continue;
      const when = parseShowDate(it.dateStr, it.time);
      if (!when) continue;
      const notifyAt = when.getTime() - 60 * 60 * 1000; // 1hr before
      if (notifyAt <= now + 60 * 1000) continue; // skip near-past
      const id = hashId(`${it.dateStr}|${it.time}|${it.title || ''}|${matching.join(',')}`);
      const who = matching.length === 1 ? matching[0] : `${matching[0]} +${matching.length - 1}`;
      toSchedule.push({
        id,
        title: `${who} on at ${it.time}`,
        body: `${it.venue || 'Show'} starts in 1 hr. Tap to open Tonight NYC.`,
        schedule: { at: new Date(notifyAt) },
      });
    }

    try {
      const pending = await LN.getPending();
      if (pending?.notifications?.length) {
        await LN.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
      }
    } catch {}
    if (toSchedule.length === 0) return { scheduled: 0 };
    try {
      await LN.schedule({ notifications: toSchedule });
      return { scheduled: toSchedule.length };
    } catch { return { scheduled: 0 }; }
  }

  function parseShowDate(dateStr, timeStr) {
    // dateStr: 'YYYY-MM-DD', timeStr: e.g. '7:30 PM' or '19:30'
    if (!dateStr) return null;
    const m24 = /^(\d{1,2}):(\d{2})$/.exec(timeStr || '');
    const m12 = /^(\d{1,2}):(\d{2})\s*([APap][Mm])$/.exec(timeStr || '');
    let hh = 0, mm = 0;
    if (m24) { hh = parseInt(m24[1], 10); mm = parseInt(m24[2], 10); }
    else if (m12) {
      hh = parseInt(m12[1], 10) % 12;
      mm = parseInt(m12[2], 10);
      if (m12[3].toUpperCase() === 'PM') hh += 12;
    } else return null;
    const [Y, M, D] = dateStr.split('-').map(n => parseInt(n, 10));
    if (!Y || !M || !D) return null;
    return new Date(Y, M - 1, D, hh, mm, 0, 0);
  }

  return { isNative, impact, selection, share, scheduleReminders, ensureNotifPermission };
})();
// ---- Preferences (localStorage + URL hash sync) ----
const STORAGE_KEY = 'cellar-tonight-prefs';

// Rewrite the URL keeping the path AND the query string, replacing only the
// hash. Passing a bare '#p=…' (or just pathname) to replaceState silently drops
// ?date=, so a shared day link would lose its day the moment you fav a comic.
function urlKeepingSearch(hash) {
  return window.location.pathname + window.location.search + (hash || '');
}
// bookmarkToastShown removed — only used in commented-out showBookmarkToast()

// Synchronous version — reads from localStorage only (used by isFav/isSkip/isLike/cycleComedian)
function loadPrefs() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    return { faves: stored.faves || [], skips: stored.skips || [], likes: stored.likes || [] };
  } catch { return { faves: [], skips: [], likes: [] }; }
}

// Async version — checks URL hash first (for shared links), called once at startup
async function loadPrefsFromHash() {
  try {
    const hashPrefs = await readHashPrefs();
    if (hashPrefs) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(hashPrefs));
      history.replaceState(null, '', urlKeepingSearch());
      return hashPrefs;
    }
    return loadPrefs();
  } catch { return loadPrefs(); }
}

function savePrefs(prefs) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  updateShareBtn();
  if (typeof window.__tonightNycQueueSync === 'function') window.__tonightNycQueueSync();
}

function updateShareBtn() {
  const p = loadPrefs();
  const hasPrefs = p.faves.length > 0 || p.skips.length > 0 || p.likes.length > 0;
  // Settings can also produce a non-default share link.
  const hasSettings = typeof window.__tonightNycHasNonDefault === 'function' && window.__tonightNycHasNonDefault();
  const visible = hasPrefs || hasSettings;
  const headerBtn = document.getElementById('header-share');
  if (headerBtn) headerBtn.classList.toggle('visible', visible);
  const modalBtn = document.getElementById('share-link');
  if (modalBtn) modalBtn.style.display = hasPrefs ? '' : 'none';
}

// Compressed prefs: deflate + base64url of "fave1|fave2\nskip1|skip2\nlike1|like2"
async function compressPrefs(prefs) {
  const raw = [
    (prefs.faves || []).join('|'),
    (prefs.skips || []).join('|'),
    (prefs.likes || []).join('|')
  ].join('\n');
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  let b64 = btoa(String.fromCharCode(...compressed));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function decompressPrefs(compressed) {
  let b64 = compressed.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const decoded = await new Response(stream).text();
  const [faveLine, skipLine, likeLine] = decoded.split('\n');
  return {
    faves: faveLine ? faveLine.split('|') : [],
    skips: skipLine ? skipLine.split('|') : [],
    likes: likeLine ? likeLine.split('|') : []
  };
}

// Encode prefs into URL hash (compressed, with fallback to legacy format)
async function updateHashFromPrefs(prefs) {
  try {
    if (prefs.faves.length === 0 && prefs.skips.length === 0 && prefs.likes.length === 0) {
      history.replaceState(null, '', urlKeepingSearch());
      return;
    }
    if (typeof CompressionStream !== 'undefined') {
      const compressed = await compressPrefs(prefs);
      history.replaceState(null, '', urlKeepingSearch('#p=' + compressed));
    } else {
      // Fallback: legacy uncompressed format (Safari < 16.4)
      const params = new URLSearchParams();
      if (prefs.faves.length) params.set('f', prefs.faves.join('|'));
      if (prefs.skips.length) params.set('s', prefs.skips.join('|'));
      if (prefs.likes.length) params.set('l', prefs.likes.join('|'));
      history.replaceState(null, '', urlKeepingSearch('#' + params.toString()));
    }
  } catch (e) {
    console.error('updateHashFromPrefs error:', e);
  }
}

// Read prefs from URL hash — supports both compressed (#p=...) and legacy (#f=...&s=...)
async function readHashPrefs() {
  const hash = window.location.hash.slice(1);
  if (!hash) return null;
  try {
    const params = new URLSearchParams(hash);
    // New compressed format
    if (params.get('p') && typeof DecompressionStream !== 'undefined') {
      try {
        return await decompressPrefs(params.get('p'));
      } catch (e) {
        console.error('Decompress failed:', e);
        return null;
      }
    }
    // Legacy format (backward compat)
    const faves = params.get('f') ? params.get('f').split('|') : [];
    const skips = params.get('s') ? params.get('s').split('|') : [];
    const likes = params.get('l') ? params.get('l').split('|') : [];
    if (faves.length === 0 && skips.length === 0 && likes.length === 0) return null;
    return { faves, skips, likes };
  } catch { return null; }
}

// Save-URL toast — commented out for now (revisit later)
// function showBookmarkToast() {
//   if (bookmarkToastShown) return;
//   const prefs = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
//   if ((prefs.faves?.length || 0) + (prefs.skips?.length || 0) + (prefs.likes?.length || 0) < 1) return;
//   bookmarkToastShown = true;
//
//   const toast = document.createElement('div');
//   toast.className = 'bookmark-toast';
//   toast.innerHTML = `
//     <span>Your picks are saved in the URL — copy it to keep them!</span>
//     <button class="toast-copy-btn" onclick="copyPrefsUrl(this)">Copy URL</button>
//     <button class="toast-close" onclick="this.parentElement.remove()">✕</button>
//   `;
//   document.body.appendChild(toast);
//   setTimeout(() => toast.classList.add('visible'), 50);
// }
function showBookmarkToast() { /* disabled */ }

async function copyPrefsUrl(btn) {
  const prefs = loadPrefs();
  const compressed = await compressPrefs(prefs);
  const url = window.location.origin + window.location.pathname + '#p=' + compressed;
  navigator.clipboard.writeText(url).then(() => {
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = 'Copy URL'; }, 2000);
  });
}

function isFav(name) { return loadPrefs().faves.includes(name); }
function isSkip(name) { return loadPrefs().skips.includes(name); }
function isLike(name) { return loadPrefs().likes.includes(name); }

function cycleComedian(name) {
  const prefs = loadPrefs();
  const inFavs = prefs.faves.includes(name);
  const inSkips = prefs.skips.includes(name);
  const inLikes = prefs.likes.includes(name);

  // Cycle: Neutral → Fave → Skip → Neutral
  prefs.faves = prefs.faves.filter(n => n !== name);
  prefs.skips = prefs.skips.filter(n => n !== name);
  prefs.likes = prefs.likes.filter(n => n !== name);

  if (!inFavs && !inSkips && !inLikes) {
    // Neutral → Fave
    prefs.faves.push(name);
    if (window.va) window.va('event', { name: 'fave', data: { comedian: name } });
    if (typeof Native !== 'undefined') Native.impact('Medium');
  } else if (inFavs) {
    // Fave → Skip
    prefs.skips.push(name);
    if (window.va) window.va('event', { name: 'skip', data: { comedian: name } });
    if (typeof Native !== 'undefined') Native.impact('Light');
  } else {
    if (typeof Native !== 'undefined') Native.impact('Light');
  }

  savePrefs(prefs);
  updateSettingsBtnState();
  if (typeof updateResetBtn === 'function') updateResetBtn();
  if (typeof window !== 'undefined' && typeof window._rescheduleReminders === 'function') {
    window._rescheduleReminders();
  }
}

function updateSettingsBtnState() {
  const btn = document.getElementById('open-settings');
  if (!btn) return;
  const prefs = loadPrefs();
  const has = prefs.faves.length > 0 || prefs.skips.length > 0 || prefs.likes.length > 0;
  btn.classList.toggle('has-comedians', has);
  if (has) btn.classList.remove('jingle-intro');
}

// ---- Comedian Database (loaded from /data/comedians.json) ----
let comedianDB = [];

let localPhotoMap = {}; // filename -> extension

function decodeHtmlEntities(str) {
  return str
    .replace(/&#8217;/g, '\u2019').replace(/&#8216;/g, '\u2018')
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#\d+;/g, '');
}

function localPhotoPath(name) {
  const decoded = decodeHtmlEntities(name);
  const filename = decoded.replace(/['''\u2018\u2019]/g, '').replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').toLowerCase();
  const ext = localPhotoMap[filename];
  return ext ? `/photos/${filename}${ext}` : '';
}

async function loadComedianDB() {
  try {
    // Load photo manifest first
    try {
      const mResp = await fetchWithTimeout('/data/photo-manifest.json', {}, 10000);
      localPhotoMap = await mResp.json();
    } catch {}

    const resp = await fetchWithTimeout('/data/comedians.json', {}, 10000);
    comedianDB = await resp.json();
    comedianDB.forEach(c => {
      // DB photos stay in comedianDB — accessed via getPhotoForVenue()
      // Populate legacy map as fallback for non-venue contexts (e.g. My Comedians modal)
      const local = localPhotoPath(c.name);
      if (local && !comedianPhotos[c.name]) comedianPhotos[c.name] = local;
      else if (c.photo_nycc && !comedianPhotos[c.name]) comedianPhotos[c.name] = c.photo_nycc;
      else if (c.photo_stand && !comedianPhotos[c.name]) comedianPhotos[c.name] = c.photo_stand;
    });
  } catch (e) {
    console.error('Failed to load comedian DB:', e);
  }
}

// Fetch Wikipedia bios for comedians missing bios (runs after init, last resort only)
async function enrichBiosFromWikipedia() {
  // Collect names that have no bio from any venue source
  const needBio = [...allComediansSeen].filter(n => {
    if (comedianTaglines[n]) return false; // has Cellar tagline
    const db = comedianDB.find(c => c.name === n);
    if (db?.bio && !isGenericBio(db.bio)) return false; // has NYCC bio
    if (db?.bio_stand && !isGenericBio(db.bio_stand)) return false; // has Stand bio
    return true;
  });
  if (needBio.length === 0) return;

  // Batch in groups of 20
  for (let i = 0; i < Math.min(needBio.length, 60); i += 20) {
    const batch = needBio.slice(i, i + 20);
    try {
      const resp = await fetch('/api/wiki-bio?names=' + encodeURIComponent(batch.join(',')));
      const data = await resp.json();
      if (data.results) {
        Object.entries(data.results).forEach(([name, info]) => {
          // Store in separate wiki map (last resort only)
          if (!comedianWikiBios[name] && info.bio && !isGenericBio(info.bio)) comedianWikiBios[name] = info.bio;
          if (!comedianPhotos[name] && info.image) comedianPhotos[name] = info.image;
        });
      }
    } catch (e) {
      console.error('Wiki bio fetch failed:', e);
    }
  }
}

// ---- Alerts (localStorage + backend sync) ----
const ALERTS_KEY = 'cellar-tonight-alerts';

function loadAlerts() {
  try { return JSON.parse(localStorage.getItem(ALERTS_KEY)) || { email: '', comedians: [] }; }
  catch { return { email: '', comedians: [] }; }
}

function saveAlerts(alerts) {
  localStorage.setItem(ALERTS_KEY, JSON.stringify(alerts));
  // Sync to backend if email is set
  if (alerts.email) {
    fetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: alerts.email, comedians: alerts.comedians }),
    }).catch(() => {});
  }
}

function isAlerted(name) { return loadAlerts().comedians.includes(name); }

function toggleAlert(name) {
  const alerts = loadAlerts();
  if (alerts.comedians.includes(name)) {
    alerts.comedians = alerts.comedians.filter(n => n !== name);
  } else {
    alerts.comedians.push(name);
  }
  saveAlerts(alerts);
}

function setAlertEmail(email) {
  const alerts = loadAlerts();
  alerts.email = email;
  saveAlerts(alerts);
}

function getAlertEmail() {
  return loadAlerts().email || '';
}

function removeAlert(name) {
  const alerts = loadAlerts();
  alerts.comedians = alerts.comedians.filter(n => n !== name);
  saveAlerts(alerts);
  const search = document.getElementById('comedian-search')?.value || '';
  renderModal(search);
}

// ---- Inline SVG icons (replaces emoji that render as ? on iOS) ----
const ICON = {
  bell: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  bellOff: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.33-5"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
  search: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  starFilled: '<svg class="ico ico-star" viewBox="0 0 24 24" fill="#FCC419" stroke="#FCC419" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  starOutline: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  x: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  minus: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  thumbsUp: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3z"/><line x1="7" y1="22" x2="7" y2="11"/></svg>',
  mic: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',
  warning: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  check: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
  smartphonePlus: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
};
// Expose so inline onerror handlers can reach the mic SVG to swap in a placeholder
window.ICON = ICON;
window.swapPhotoPlaceholder = function(img) {
  const span = document.createElement('span');
  span.className = 'comedian-photo comedian-photo-placeholder';
  span.innerHTML = ICON.mic;
  img.replaceWith(span);
};

// ---- NYC Comedy Regulars ----
// REMOVED session 8 — newcomer/regular logic needs rethinking. Will re-add later.

// ---- Cellar show posters (from comedycellar.com/#showtimes) ----
const CELLAR_POSTERS = {
  'CQ Room': 'https://www.comedycellar.com/wp-content/uploads/2024/12/ComedyCellar_CQROOM_Mondays-1.jpg',
  'Colin Quinn': 'https://www.comedycellar.com/wp-content/uploads/2024/12/ComedyCellar_CQROOM_Mondays-1.jpg',
  'New Joke Night': 'https://www.comedycellar.com/wp-content/uploads/2023/09/Mondays_NewJokeNight_600px.jpg',
  'Bobby Kelly': 'https://www.comedycellar.com/wp-content/uploads/2023/10/Tuesdays_Bobby_600px3.jpg',
  'Robert Kelly': 'https://www.comedycellar.com/wp-content/uploads/2023/10/Tuesdays_Bobby_600px3.jpg',
  'Hot Soup': 'https://www.comedycellar.com/wp-content/uploads/2023/09/Tuesdays_HotSoup_600px.jpg',
  'Jim Norton': 'https://www.comedycellar.com/wp-content/uploads/2023/09/Wednesdays_Norton_600px.jpg',
  'Sunday Brunch': 'https://www.comedycellar.com/wp-content/uploads/2025/05/ComedyCellar_SundayBrunch_2025.jpg',
  'Chris Redd': 'https://www.comedycellar.com/wp-content/uploads/2026/01/FEB_2026_CHRISREDD_RES_600px.jpg',
};

function getCellarPoster(venueName) {
  for (const [key, url] of Object.entries(CELLAR_POSTERS)) {
    if (venueName.toLowerCase().includes(key.toLowerCase())) return url;
  }
  return '';
}

// ---- API (static prebaked data first, live API fallback) ----
const API_URL = '/api/lineup';
const API_BATCH_URL = '/api/lineup-batch';
const STATIC_CELLAR = '/data/cellar-cache.json';
const STATIC_STAND = '/data/stand-cache.json';
const STATIC_GOTHAM = '/data/gotham-cache.json';
const STATIC_NYCC = '/data/nycc-cache.json';
const STATIC_STANDUPNY = '/data/standupny-cache.json';
const STATIC_UNIONHALL = '/data/unionhall-cache.json';
const STATIC_BIG_SHOWS = '/data/big-shows-cache.json';
const STATIC_AVAILABILITY = '/data/availability-cache.json';

// Availability data — keyed by date, each entry has shows with soldout/seatsLeft
let availabilityData = {};

function getDateRange() {
  const dates = [];
  const now = new Date();
  for (let i = 0; i < 30; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() + i);
    dates.push(d);
  }
  return dates;
}

function formatDateParam(d) { return d.toISOString().split('T')[0]; }
function getDayName(d) { return d.toLocaleDateString('en-US', { weekday: 'short' }); }
function getDateLabel(d) { return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
// Schedule-section header. Append the year for non-current-year dates so
// far-future shows (e.g. a Dec 2026 or Apr 2027 big show) don't read as orphan dates.
function getDayHeaderLabel(d) {
  const opts = { weekday: 'long', month: 'short', day: 'numeric' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-US', opts);
}

// Venues that sell tickets only through their own site. SeatGeek/Ticketmaster
// index these events but carry no inventory for them, so the aggregator
// "Tickets" link is a dead end — route the button to the venue's events page.
// Extend as more primary-only venues (bookstores etc.) appear in the feed.
const VENUE_TICKET_URLS = [
  { match: 'strand book store', url: 'https://www.strandbooks.com/events.html' },
];
function venueTicketUrl(venue) {
  const v = (venue || '').toLowerCase();
  const hit = VENUE_TICKET_URLS.find(o => v.includes(o.match));
  return hit ? hit.url : null;
}

// Global headshot maps: per-venue + fallback
const comedianPhotos = {};           // legacy fallback (any source)
const comedianPhotosCellar = {};     // from Cellar API
const comedianPhotosStand = {};      // from Stand scraper

// Persistent photo cache — survives across page loads so comedians
// who appeared in past lineups keep their photos even when not scheduled
const PHOTO_CACHE_KEY = 'cellar-tonight-photo-cache';
function loadPhotoCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(PHOTO_CACHE_KEY)) || {};
    Object.entries(cached).forEach(([name, url]) => {
      if (!comedianPhotosCellar[name]) comedianPhotosCellar[name] = url;
      if (!comedianPhotos[name]) comedianPhotos[name] = url;
    });
  } catch {}
}
function savePhotoCache() {
  try { localStorage.setItem(PHOTO_CACHE_KEY, JSON.stringify(comedianPhotosCellar)); } catch {}
}
loadPhotoCache();

// Auto-resolve missing photos via server-side scrape (NYCC/Stand)
const PHOTO_LOOKUP_CACHE_KEY = 'cellar-tonight-photo-lookup';
let photoLookupCache = {};
try { photoLookupCache = JSON.parse(localStorage.getItem(PHOTO_LOOKUP_CACHE_KEY)) || {}; } catch {}

// Detect bad photo URLs — Instagram icons, placeholder images, etc.
function isBadPhotoUrl(url) {
  if (!url) return false;
  // Instagram icon/logo served as og:image (not a real profile photo)
  if (/instagram\.com\/static\/images/i.test(url)) return true;
  if (/cdninstagram\.com.*\/instagram/i.test(url)) return true;
  // Instagram CDN profile pics that are actually the default/logo (very common false positive)
  // Real IG profile pics have /v/ or /t51/ paths; logos have /rsrc or /static
  if (/instagram\.com/i.test(url) && !/\/v\/|\/t51\.|\/p\//.test(url)) return true;
  // SeatGeek placeholders
  if (/seatgeek\.com/i.test(url) && /placeholder|generic/i.test(url)) return true;
  return false;
}

// Purge bad URLs from localStorage cache on load
let purged = false;
for (const [name, url] of Object.entries(photoLookupCache)) {
  if (isBadPhotoUrl(url)) {
    delete photoLookupCache[name];
    purged = true;
  }
}
if (purged) {
  try { localStorage.setItem(PHOTO_LOOKUP_CACHE_KEY, JSON.stringify(photoLookupCache)); } catch {}
}

const photoLookupInFlight = {};

function autoResolvePhoto(name, imgEl) {
  // Already have a cached result (even if empty — means we tried and found nothing)
  if (name in photoLookupCache) {
    if (photoLookupCache[name] && imgEl) {
      imgEl.src = photoLookupCache[name];
      imgEl.style.display = '';
    }
    return;
  }
  // Already in flight
  if (photoLookupInFlight[name]) {
    photoLookupInFlight[name].push(imgEl);
    return;
  }
  photoLookupInFlight[name] = [imgEl];
  fetchWithTimeout(`/api/photo-lookup?name=${encodeURIComponent(name)}`, {}, 12000)
    .then(r => r.json())
    .then(data => {
      const url = (data.url && !isBadPhotoUrl(data.url)) ? data.url : '';
      photoLookupCache[name] = url;
      try { localStorage.setItem(PHOTO_LOOKUP_CACHE_KEY, JSON.stringify(photoLookupCache)); } catch {}
      if (url) {
        // Also save to global maps so future renders don't need lookup
        if (!comedianPhotos[name]) comedianPhotos[name] = url;
        // Patch all waiting img elements
        (photoLookupInFlight[name] || []).forEach(el => {
          if (el) { el.src = url; el.style.display = ''; }
        });
      }
      delete photoLookupInFlight[name];
    })
    .catch(() => {
      photoLookupCache[name] = '';
      delete photoLookupInFlight[name];
    });
}

// Venue-aware photo lookup: local prebaked first (verified), then external fallbacks
function getPhotoForVenue(name, venueSource) {
  const dbEntry = comedianDB.find(c => c.name === name);
  const local = localPhotoPath(name);
  // 1. Venue-specific photo from that venue's own site (takes priority over generic local)
  if (venueSource === 'stand') {
    if (comedianPhotosStand[name]) return comedianPhotosStand[name];
    if (dbEntry?.photo_stand) return dbEntry.photo_stand;
  }
  if (venueSource === 'cellar' && comedianPhotosCellar[name]) return comedianPhotosCellar[name];
  if (venueSource === 'nycc' && dbEntry?.photo_nycc) return dbEntry.photo_nycc;
  // 2. Local prebaked photo (CDN, generic fallback)
  if (local) return local;
  // 3. Cross-venue external fallbacks
  if (dbEntry?.photo_nycc) return dbEntry.photo_nycc;
  if (comedianPhotosCellar[name]) return comedianPhotosCellar[name];
  if (comedianPhotosStand[name]) return comedianPhotosStand[name];
  if (dbEntry?.photo_stand) return dbEntry.photo_stand;
  // 4. Wikipedia headshot (prebaked into the DB for touring/marquee names —
  //    e.g. the Stand Up NY / Union Hall headliners we extract from titles).
  if (dbEntry?.photo_wiki && !isBadPhotoUrl(dbEntry.photo_wiki)) return dbEntry.photo_wiki;
  // 5. Legacy pool (Wikipedia, SeatGeek, etc.) — reject bad URLs
  const legacy = comedianPhotos[name] || '';
  return isBadPhotoUrl(legacy) ? '' : legacy;
}

function parseShows(html, dateStr) {
  // Split by show blocks — each show starts with <div><div class="set-header">
  const blocks = html.split('<div><div class="set-header">').slice(1);
  const shows = [];

  // Extract name-to-photo and name-to-tagline mappings
  const photoMatches = [...html.matchAll(/<img src="([^"]+)"[^>]*>[\s\S]*?<span class="name">([^<]+)<\/span>/g)];
  let newPhotos = false;
  photoMatches.forEach(m => {
    const name = normalizeName(m[2].trim());
    const imgUrl = m[1].startsWith('http') ? m[1] : 'https://www.comedycellar.com' + m[1];
    if (!comedianPhotosCellar[name]) { comedianPhotosCellar[name] = imgUrl; newPhotos = true; }
    if (!comedianPhotos[name]) comedianPhotos[name] = imgUrl;
  });
  if (newPhotos) savePhotoCache();
  // Taglines: text after </span> inside the <p> that contains the name
  const tagMatches = [...html.matchAll(/<span class="name">([^<]+)<\/span>\s*(.*?)<\/p>/g)];
  tagMatches.forEach(m => {
    const name = normalizeName(m[1].trim());
    let tagline = m[2].trim().replace(/^,\s*/, '').replace(/<[^>]+>/g, '').trim();
    if (tagline && !comedianTaglines[name] && !isGenericBio(tagline)) {
      comedianTaglines[name] = toProperCase(tagline);
    }
  });

  const seen = new Set();
  blocks.forEach(block => {
    const timeMatch = block.match(/<span class="bold">(.*?)<span/);
    const venueMatch = block.match(/<span class="title">(.*?)<\/span>/);
    const linkMatch = block.match(/href="(\/reservations-newyork\/\?showid=(\d+))"/);
    const names = [...block.matchAll(/<span class="name">(.*?)<\/span>/g)].map(m => normalizeName(m[1]));

    const time = timeMatch ? timeMatch[1].trim() : '';
    const venue = venueMatch ? venueMatch[1].trim() : '';
    const reserveUrl = linkMatch
      ? 'https://www.comedycellar.com' + linkMatch[1] + '&date=' + dateStr
      : '';

    if (!time) return;
    const key = linkMatch ? `id:${linkMatch[2]}` : `tv:${time}|${venue}|${names.join(',')}`;
    if (seen.has(key)) return;
    seen.add(key);
    shows.push({ time, venue, comedians: names, reserveUrl });
  });

  return shows;
}

// ---- Name normalization (fix API inconsistencies) ----
const NAME_FIXES = {
  'Will Sylvince': 'Wil Sylvince',
  'Wil Sylvince': 'Wil Sylvince',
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
  // Sanitize HTML entities to prevent XSS from API data
  const clean = name.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return NAME_FIXES[clean] || clean;
}

// ---- Time helpers ----
function to24h(timeStr) {
  // Convert "9:35 pm" -> "21:35", "6:45 pm" -> "18:45"
  const m = (timeStr || '').match(/(\d+):(\d+)\s*(am|pm)/i);
  // NY Comedy Club's feed ships bare 24-hour clock times ("19:00") with no
  // meridiem. Without this branch to24h returned null for every NYCC show, which
  // silently disabled the past-show filter, the time filter and time sorting on
  // that venue (and left formatTime printing the raw "19:00").
  if (!m) {
    const h24 = (timeStr || '').trim().match(/^(\d{1,2}):([0-5]\d)$/);
    if (h24 && +h24[1] <= 23) return `${h24[1].padStart(2, '0')}:${h24[2]}`;
    return null;
  }
  let h = parseInt(m[1]);
  const min = m[2];
  const ampm = m[3].toLowerCase();
  if (ampm === 'pm' && h !== 12) h += 12;
  if (ampm === 'am' && h === 12) h = 0;
  return `${h.toString().padStart(2, '0')}:${min}`;
}

// For time-filter and sort comparisons only: a show starting after midnight
// (00:00-04:59) is a LATE show — it belongs after the evening, not before it.
// Bump its hour past 24 so "00:30" compares/sorts as "24:30" (later than 9pm),
// instead of "00:30" reading as the earliest show of the day.
function to24hSortable(timeStr) {
  const t24 = to24h(timeStr);
  if (!t24) return t24;
  const h = parseInt(t24.slice(0, 2), 10);
  return h < 5 ? `${h + 24}:${t24.slice(3)}` : t24;
}

// Normalize display time to "6:45 PM" format (uppercase AM/PM, no "show" suffix)
function formatTime(timeStr) {
  if (!timeStr) return 'TBD';
  const m = timeStr.match(/(\d+:\d+)\s*(am|pm)/i);
  if (m) return m[1] + ' ' + m[2].toUpperCase();
  // Bare 24-hour clock (NY Comedy Club) -> the same "7:30 PM" every other
  // venue's card shows.
  const h24 = timeStr.trim().match(/^(\d{1,2}):([0-5]\d)$/);
  if (h24 && +h24[1] <= 23) {
    const h = +h24[1];
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${hour12}:${h24[2]} ${h < 12 ? 'AM' : 'PM'}`;
  }
  return timeStr;
}

// ---- Past show filter ----
// Returns true if a show's start time is 2+ hours ago (should be hidden)
function isShowPast(dateStr, timeStr) {
  if (!dateStr || !timeStr) return false;
  const t24 = to24h(timeStr);
  if (!t24) return false;
  const [h, m] = t24.split(':').map(Number);
  const showDate = new Date(dateStr + 'T00:00:00');
  showDate.setHours(h, m, 0, 0);
  const cutoff = new Date(Date.now() - 2 * 60 * 60 * 1000); // 2 hours ago
  return showDate < cutoff;
}

// ---- Venue normalization ----
// Map all venue variants to the 3 main rooms
// Map special show names to their known rooms (from comedycellar.com/#showtimes)
const SPECIAL_SHOW_ROOMS = {
  'cq room': 'Fat Black Pussycat',
  'colin quinn': 'Fat Black Pussycat',
  'robert kelly': 'Fat Black Pussycat',
  'bobby kelly': 'Fat Black Pussycat',
  'jim norton': 'Fat Black Pussycat',
  'new joke night': 'Fat Black Pussycat',
  'hot soup': 'Fat Black Pussycat',
  'chris redd': 'Fat Black Pussycat',
  'sunday brunch': 'MacDougal Street',
};

function normalizeVenue(venue) {
  const v = venue.toLowerCase();
  // Check special show room map FIRST (overrides generic venue strings)
  for (const [key, room] of Object.entries(SPECIAL_SHOW_ROOMS)) {
    if (v.includes(key)) return room;
  }
  if (v.includes('macdougal')) return 'MacDougal Street';
  if (v.includes('fat black') || v.includes('fbpc') || v.includes('pussycat')) return 'Fat Black Pussycat';
  if (v.includes('village underground')) return 'Village Underground';
  return '';
}

// ---- Big Shows venue name cleanup ----
function cleanVenueName(venue) {
  if (!venue) return '';
  // Strip " - New York" / " - NYC" suffixes
  let v = venue.replace(/\s*-\s*New York$/i, '').replace(/\s*-\s*NYC$/i, '').trim();
  // Normalize known variants
  if (/^the\s+town\s+hall$/i.test(v)) v = 'Town Hall';
  if (/apollo.*jonelle|jonelle.*procope/i.test(v)) v = 'Apollo Theater';
  return v;
}

// ---- Show scoring ----
function scoreShow(show) {
  let faves = 0;
  let skips = 0;
  let newFaces = 0;
  for (const name of show.comedians) {
    if (isFav(name) || isLike(name)) faves++;
    else if (isSkip(name)) skips++;
    else newFaces++;
  }
  // Weighted score: faves +2, skips -1, neutrals 0
  const score = (faves * 2) - skips;
  return { faves, likes: 0, skips, newFaces, score };
}

// Date-strip fave badge helpers. scoreShow above is Cellar-flavored and not
// defensive about `.comedians`; these are safe across every source (Stand /
// NYCC / Gotham / Big Shows, including Big Shows' performers-string events).

// Favorited/liked comedians on a single lineup.
function lineupFaves(show) {
  let n = 0;
  for (const name of (show.comedians || [])) {
    if (isFav(name) || isLike(name)) n++;
  }
  return n;
}

// Max lineupFaves across an array of shows (caller pre-filters by date).
function maxLineupFaves(shows) {
  let max = 0;
  for (const s of (shows || [])) {
    const n = lineupFaves(s);
    if (n > max) max = n;
  }
  return max;
}

// All Venues: max faves on any single lineup that date, across every source.
function dayMaxFaves(dateStr) {
  let max = maxLineupFaves(allData[dateStr]);
  const bump = (arr) => {
    if (!arr) return;
    const n = maxLineupFaves(arr.filter(s => s.date === dateStr));
    if (n > max) max = n;
  };
  if (typeof standShows !== 'undefined') bump(standShows);
  if (typeof nyccShows !== 'undefined') bump(nyccShows);
  if (typeof gothamShows !== 'undefined') bump(gothamShows);
  if (typeof standupnyShows !== 'undefined') bump(standupnyShows);
  if (typeof bigShows !== 'undefined') bump(bigShows);
  return max;
}

// "3 faves" / "1 fave" badge HTML, empty string if no faves.
function faveBadgeHtml(n) {
  return n >= 1 ? `<span class="tab-badge">${n} fave${n === 1 ? '' : 's'}</span>` : '';
}

// Snap the viewport to the top after a re-render. Instant, not smooth: a
// smooth animation started right after renderShows() rebuilds the DOM gets
// interrupted by image-load reflows, which left the page stranded mid-scroll
// ("sometimes doesn't go to top" when jumping from the footer strip).
function scrollToTop() {
  window.scrollTo(0, 0);
}

// Top date-strip tab click: toggle the day (re-click clears to Full Schedule),
// re-render, then jump to top so the new day's lineups start at the viewport top.
function selectDayTab(dateStr) {
  activeDate = activeDate === dateStr ? 'all' : dateStr;
  syncUrlToDate(activeDate);
  renderTabs();
  renderShows();
  scrollToTop();
}

// Footer strip / Full Schedule: jump straight to a day (no toggle), re-render,
// snap to top.
function jumpToDay(dateStr) {
  activeDate = dateStr;
  syncUrlToDate(activeDate);
  renderTabs();
  renderShows();
  scrollToTop();
}

// Does a date have any shows in the currently-active venue source? Used when
// switching source tabs to decide whether to keep the selected date or reset
// to Full Schedule (so the user never lands on a blank day).
function dateInActiveSource(dateStr) {
  if (!dateStr || dateStr === 'all') return true;
  switch (activeSource) {
    case 'top-pick':
    case 'all':
      return !!(allData[dateStr] && allData[dateStr].length)
        || (typeof standShows !== 'undefined' && standShows.some(s => s.date === dateStr))
        || (typeof nyccShows !== 'undefined' && nyccShows.some(s => s.date === dateStr))
        || (typeof gothamShows !== 'undefined' && gothamShows.some(s => s.date === dateStr))
        || (typeof standupnyShows !== 'undefined' && standupnyShows.some(s => s.date === dateStr))
        || (typeof bigShows !== 'undefined' && bigShows.some(e => e.date === dateStr));
    case 'cellar':
      return !!(allData[dateStr] && allData[dateStr].length);
    case 'the-stand':
      return typeof standShows !== 'undefined' && standShows.some(s => s.date === dateStr);
    case 'big-shows':
      return typeof bigShows !== 'undefined' && bigShows.some(e => e.date === dateStr);
    case 'gotham':
      return typeof gothamShows !== 'undefined' && gothamShows.some(s => s.date === dateStr);
    case 'nycc':
      return typeof nyccShows !== 'undefined' && nyccShows.some(s => s.date === dateStr);
    case 'standupny':
      return typeof standupnyShows !== 'undefined' && standupnyShows.some(s => s.date === dateStr);
    default:
      return false; // comedians directory etc. — no date concept
  }
}

// ---- Fetch with timeout ----
function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

// ---- Fetch ----
async function fetchDay(dateStr) {
  try {
    const resp = await fetchWithTimeout(`${API_URL}?date=${dateStr}`, {}, 15000);

    const data = await resp.json();
    const html = data?.show?.html || '';
    if (!html) return [];
    return parseShows(html, dateStr);
  } catch (e) {
    console.error(`Failed to fetch ${dateStr}:`, e);
    return null;
  }
}

// ---- The Stand fetch ----
let standShows = [];

async function fetchTheStand() {
  try {
    // Try prebaked static data first (CDN, no function invocation)
    const resp = await fetchWithTimeout(STATIC_STAND, {}, 5000)
      .catch(() => fetchWithTimeout('/api/clubs?venue=the-stand', {}, 15000));
    const data = await resp.json();
    standShows = data.shows || [];
    // Extract comedian photos from Stand data into venue-specific map
    // Apply NAME_FIXES so normalized names get the right photos
    standShows.forEach(show => {
      if (show.comedianPhotos) {
        Object.entries(show.comedianPhotos).forEach(([rawName, url]) => {
          if (url) {
            const name = NAME_FIXES[rawName] || rawName;
            if (!comedianPhotosStand[name]) comedianPhotosStand[name] = url;
            if (!comedianPhotos[name]) comedianPhotos[name] = url;
            // Also store under raw name for backward compat
            if (rawName !== name) {
              if (!comedianPhotosStand[rawName]) comedianPhotosStand[rawName] = url;
            }
          }
        });
      }
    });
    return standShows;
  } catch (e) {
    console.error('Failed to fetch The Stand:', e);
    return [];
  }
}

// ---- Big Shows (SeatGeek) fetch ----
let bigShows = [];
let nyccShows = [];
let gothamShows = [];
let standupnyShows = [];
let unionhallShows = [];

async function fetchNYCC() {
  try {
    const resp = await fetchWithTimeout(STATIC_NYCC, {}, 5000)
      .catch(() => fetchWithTimeout('/api/clubs?venue=nycc', {}, 15000));
    const data = await resp.json();
    // Drop past shows — the NYCC feed/cache retains weeks-old dates, which
    // otherwise pollute the All-Venues date strip and show list.
    nyccShows = (data.shows || []).filter(s => !isShowPast(s.date, s.time));
    return nyccShows;
  } catch (e) {
    console.error('Failed to fetch NYCC:', e);
    return [];
  }
}

async function fetchStandupNY() {
  try {
    const resp = await fetchWithTimeout(STATIC_STANDUPNY, {}, 5000)
      .catch(() => fetchWithTimeout('/api/clubs?venue=standupny', {}, 15000));
    const data = await resp.json();
    standupnyShows = (data.shows || []).filter(s => !isShowPast(s.date, s.time));
    // Seed poster-OCR headshots (name->url) into the shared photo pool so the
    // extracted comedian tiles aren't blank.
    standupnyShows.forEach(s => {
      if (s.comedianPhotos) Object.entries(s.comedianPhotos).forEach(([n, u]) => {
        if (u && !comedianPhotos[n]) comedianPhotos[n] = u;
      });
    });
    return standupnyShows;
  } catch (e) {
    console.error('Failed to fetch Stand Up NY:', e);
    return [];
  }
}

async function fetchUnionHall() {
  try {
    const resp = await fetchWithTimeout(STATIC_UNIONHALL, {}, 5000)
      .catch(() => fetchWithTimeout('/api/clubs?venue=union-hall', {}, 15000));
    const data = await resp.json();
    unionhallShows = (data.shows || []).filter(s => !isShowPast(s.date, s.time));
    return unionhallShows;
  } catch (e) {
    console.error('Failed to fetch Union Hall:', e);
    return [];
  }
}

// NY Comedy Club's renderer lives in render.js beside the other venue renderers
// (renderGothamShows / renderPosterVenueShows) — it needs their chip + day-header
// helpers.

async function fetchGotham() {
  try {
    const resp = await fetchWithTimeout(STATIC_GOTHAM, {}, 5000)
      .catch(() => fetchWithTimeout('/api/clubs?venue=gotham', {}, 15000));
    const data = await resp.json();
    gothamShows = data.shows || [];
    return gothamShows;
  } catch (e) {
    console.error('Failed to fetch Gotham:', e);
    return [];
  }
}

async function fetchBigShows() {
  try {
    // Try static cache first (prebaked SeatGeek + Ticketmaster merged)
    const resp = await fetchWithTimeout(STATIC_BIG_SHOWS, {}, 5000)
      .catch(async () => {
        // Live fallback: fetch both APIs and merge
        const [sgResp, tmResp] = await Promise.all([
          fetchWithTimeout('/api/big-shows', {}, 15000).catch(() => null),
          fetchWithTimeout('/api/ticketmaster', {}, 15000).catch(() => null),
        ]);
        const sgData = sgResp ? await sgResp.json() : { events: [] };
        const tmData = tmResp ? await tmResp.json() : { events: [] };
        // Merge: attach TM URLs to matching SG events, add unique TM events
        const sgKeyToIdx = new Map();
        const merged = sgData.events.map(e => ({ ...e, ticketLinks: [{ source: 'seatgeek', url: e.url }] }));
        merged.forEach((e, i) => {
          sgKeyToIdx.set(e.title.toLowerCase().replace(/[^a-z0-9]/g, '') + '|' + e.date, i);
          if (e.performers) e.performers.split(', ').forEach(p => sgKeyToIdx.set(p.toLowerCase().replace(/[^a-z0-9]/g, '') + '|' + e.date, i));
        });
        tmData.events.forEach(e => {
          const k = e.title.toLowerCase().replace(/[^a-z0-9]/g, '') + '|' + e.date;
          const pKeys = e.performers ? e.performers.split(', ').map(p => p.toLowerCase().replace(/[^a-z0-9]/g, '') + '|' + e.date) : [];
          let idx = sgKeyToIdx.get(k);
          if (idx === undefined) for (const pk of pKeys) { idx = sgKeyToIdx.get(pk); if (idx !== undefined) break; }
          if (idx !== undefined) {
            if (!merged[idx].ticketLinks.some(l => l.source === 'ticketmaster')) {
              merged[idx].ticketLinks.push({ source: 'ticketmaster', url: e.url });
            }
            if (!merged[idx].price && e.price) merged[idx].price = e.price;
            if (!merged[idx].eventImage && e.eventImage) merged[idx].eventImage = e.eventImage;
          } else {
            merged.push({ ...e, ticketLinks: [{ source: 'ticketmaster', url: e.url }] });
          }
        });
        return new Response(JSON.stringify({ events: merged }));
      });
    const data = await resp.json();
    bigShows = data.events || [];
    return bigShows;
  } catch (e) {
    console.error('Failed to fetch big shows:', e);
    return [];
  }
}

// ---- Availability (sold out detection) ----
async function fetchAvailability() {
  try {
    const resp = await fetchWithTimeout(STATIC_AVAILABILITY, {}, 5000);
    const data = await resp.json();
    availabilityData = data.availability || {};
  } catch (e) {
    // Static cache not available — sold out badges just won't show
    // Availability cache not loaded — sold out badges won't show
  }
}

// Check if a Cellar show is sold out by matching date + time
function isShowSoldOut(dateStr, showTime) {
  const dayAvail = availabilityData[dateStr];
  if (!dayAvail || !Array.isArray(dayAvail)) return false;
  // Match by show time — parse "6:45 pm" to "18:45:00"
  const normalized = normalizeTimeTo24(showTime);
  const match = dayAvail.find(s => s.time === normalized);
  return match ? match.soldout : false;
}

function getSeatsLeft(dateStr, showTime) {
  const dayAvail = availabilityData[dateStr];
  if (!dayAvail || !Array.isArray(dayAvail)) return null;
  const normalized = normalizeTimeTo24(showTime);
  const match = dayAvail.find(s => s.time === normalized);
  return match ? match.seatsLeft : null;
}

function getCoverPrice(dateStr, showTime) {
  const dayAvail = availabilityData[dateStr];
  if (!dayAvail || !Array.isArray(dayAvail)) return null;
  const normalized = normalizeTimeTo24(showTime);
  const match = dayAvail.find(s => s.time === normalized);
  return match ? match.cover : null;
}

// Convert "6:45 pm" / "6:45 PM" to "18:45:00"
function normalizeTimeTo24(timeStr) {
  if (!timeStr) return '';
  const clean = timeStr.toLowerCase().replace(/\s*show\s*/i, '').trim();
  const m = clean.match(/(\d{1,2}):(\d{2})\s*(am|pm)/);
  if (!m) return '';
  let h = parseInt(m[1]);
  const min = m[2];
  if (m[3] === 'pm' && h !== 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${min}:00`;
}

// ---- State ----
let allData = {};
let activeDate = null;
let dates = [];
let allComediansSeen = new Set();
let activeVenue = 'all'; // venue filter
let activeStandRoom = 'all'; // Stand room filter
let activeSource = 'all'; // venue source tab — default to All Venues
let activeNeighborhood = 'all'; // All Venues tab: all/downtown/midtown/uptown
let topPickDates = []; // dates that actually have a Top Pick, fed by renderTopPick()

// ---- Render ----
function renderTabs() {
  const nav = document.getElementById('day-tabs');
  nav.innerHTML = '';

  nav.style.display = '';

  // Hiding just the <nav> used to strand the calendar button alone on an empty
  // row, so show/hide the whole row together.
  const tabsRow = nav.closest('.day-tabs-row');
  if (tabsRow) tabsRow.style.display = '';

  // Top Pick before its picks are computed (first paint) or with every night
  // filtered out: nothing to point at, so drop the row rather than leave a
  // lone calendar button hanging.
  if (activeSource === 'top-pick' && !topPickDates.length) {
    if (tabsRow) tabsRow.style.display = 'none';
    nav.style.display = 'none';
    return;
  }

  // "Full Schedule" tab first (far left)
  const allTab = document.createElement('button');
  allTab.className = 'day-tab' + (activeDate === 'all' ? ' active' : '');
  allTab.innerHTML = `<span class="tab-day">Full</span><span class="tab-date">Schedule</span>`;
  allTab.addEventListener('click', () => jumpToDay('all'));
  nav.appendChild(allTab);

  // Top Pick: one tab per night that actually has a pick, so every tab lands on
  // a card. renderTopPick() keeps topPickDates in sync.
  if (activeSource === 'top-pick') {
    topPickDates.forEach(dateStr => {
      const d = new Date(dateStr + 'T12:00:00');
      const tab = document.createElement('button');
      tab.className = 'day-tab' + (dateStr === activeDate ? ' active' : '');
      tab.innerHTML = `<span class="tab-day">${getDayName(d)}</span><span class="tab-date">${getDateLabel(d)}</span>${faveBadgeHtml(dayMaxFaves(dateStr))}`;
      tab.addEventListener('click', () => selectDayTab(dateStr));
      nav.appendChild(tab);
    });
    return;
  }

  if (activeSource === 'the-stand') {
    // The Stand has its own date grouping
    const standDates = [...new Set(standShows.map(s => s.date))].sort();
    standDates.forEach(dateStr => {
      const d = new Date(dateStr + 'T12:00:00');
      const tab = document.createElement('button');
      tab.className = 'day-tab' + (dateStr === activeDate ? ' active' : '');
      const maxFavs = maxLineupFaves(standShows.filter(s => s.date === dateStr));
      tab.innerHTML = `
        <span class="tab-day">${getDayName(d)}</span>
        <span class="tab-date">${getDateLabel(d)}</span>
        ${faveBadgeHtml(maxFavs)}
      `;
      tab.addEventListener('click', () => selectDayTab(dateStr));
      nav.appendChild(tab);
    });
    return;
  }

  if (activeSource === 'big-shows') {
    const bigDates = [...new Set(bigShows.map(e => e.date))].sort();
    bigDates.forEach(dateStr => {
      const d = new Date(dateStr + 'T12:00:00');
      const tab = document.createElement('button');
      tab.className = 'day-tab' + (dateStr === activeDate ? ' active' : '');
      const maxFavs = maxLineupFaves(bigShows.filter(e => e.date === dateStr));
      tab.innerHTML = `<span class="tab-day">${getDayName(d)}</span><span class="tab-date">${getDateLabel(d)}</span>${faveBadgeHtml(maxFavs)}`;
      tab.addEventListener('click', () => selectDayTab(dateStr));
      nav.appendChild(tab);
    });
    return;
  }

  if (activeSource === 'gotham') {
    const gothamDates = [...new Set(gothamShows.map(s => s.date))].sort();
    gothamDates.forEach(dateStr => {
      const d = new Date(dateStr + 'T12:00:00');
      const tab = document.createElement('button');
      tab.className = 'day-tab' + (dateStr === activeDate ? ' active' : '');
      const maxFavs = maxLineupFaves(gothamShows.filter(s => s.date === dateStr));
      tab.innerHTML = `<span class="tab-day">${getDayName(d)}</span><span class="tab-date">${getDateLabel(d)}</span>${faveBadgeHtml(maxFavs)}`;
      tab.addEventListener('click', () => selectDayTab(dateStr));
      nav.appendChild(tab);
    });
    return;
  }

  // For All Venues, build the date strip from the union of every venue's dates so
  // future Stand / Big Shows / NYCC / Gotham dates aren't hidden behind the 7-day Cellar window.
  // Cap at 12 months out — drops TBD/placeholder events (some sources emit dates 5 years ahead).
  let renderDates = dates;
  if (activeSource === 'all') {
    const cap = new Date(); cap.setFullYear(cap.getFullYear() + 1);
    const capStr = cap.toISOString().split('T')[0];
    // Floor at today. A source's cache can carry weeks-old dates (NYCC's does) —
    // without this lower bound they sort to the front of the strip and shove the
    // current dates off-screen. Upper cap drops far-future TBD placeholders.
    const todayStr = formatDateParam(new Date());
    const inRange = (d) => d && d >= todayStr && d <= capStr;
    // Only union in dates from venues actually shown in the All feed, so a
    // hidden venue's far-future shows don't add date tabs that render empty.
    const hiddenStrip = allFeedHiddenSet();
    const union = new Set(dates.map(formatDateParam));
    if (!hiddenStrip.has('stand')) standShows.forEach(s => inRange(s.date) && union.add(s.date));
    nyccShows.forEach(s => inRange(s.date) && union.add(s.date));
    if (!hiddenStrip.has('gotham') && typeof gothamShows !== 'undefined') gothamShows.forEach(s => inRange(s.date) && union.add(s.date));
    if (!hiddenStrip.has('standupny') && typeof standupnyShows !== 'undefined') standupnyShows.forEach(s => inRange(s.date) && union.add(s.date));
    if (!hiddenStrip.has('union-hall') && typeof unionhallShows !== 'undefined') unionhallShows.forEach(s => inRange(s.date) && union.add(s.date));
    if (!hiddenStrip.has('big')) bigShows.forEach(e => inRange(e.date) && union.add(e.date));
    renderDates = [...union].sort().map(s => new Date(s + 'T12:00:00'));
  }

  renderDates.forEach(d => {
    const dateStr = formatDateParam(d);
    const tab = document.createElement('button');
    const shows = allData[dateStr];
    const hasCellar = shows && shows.length > 0;
    let noLineup;
    if (activeSource === 'all') {
      // All Venues: a day has a lineup if any ENABLED feed venue has a show then.
      const hv = allFeedHiddenSet();
      const has =
        (!hv.has('cellar') && hasCellar) ||
        (!hv.has('stand') && standShows.some(s => s.date === dateStr)) ||
        nyccShows.some(s => s.date === dateStr) ||
        (!hv.has('gotham') && typeof gothamShows !== 'undefined' && gothamShows.some(s => s.date === dateStr)) ||
        (!hv.has('standupny') && typeof standupnyShows !== 'undefined' && standupnyShows.some(s => s.date === dateStr)) ||
        (!hv.has('union-hall') && typeof unionhallShows !== 'undefined' && unionhallShows.some(s => s.date === dateStr)) ||
        (!hv.has('big') && bigShows.some(e => e.date === dateStr));
      noLineup = !has;
    } else {
      // Cellar tab (default): only check Cellar data
      noLineup = !hasCellar;
    }
    tab.className = 'day-tab' + (dateStr === activeDate ? ' active' : '') + (noLineup ? ' no-lineup' : '');
    // All Venues: count faves across every source. Cellar tab: Cellar shows only.
    const maxFavs = activeSource === 'all'
      ? dayMaxFaves(dateStr)
      : maxLineupFaves(shows);

    tab.innerHTML = `
      <span class="tab-day">${getDayName(d)}</span>
      <span class="tab-date">${getDateLabel(d)}</span>
      ${faveBadgeHtml(maxFavs)}
    `;

    tab.addEventListener('click', () => selectDayTab(dateStr));
    nav.appendChild(tab);
  });
}

let moreDaysLoaded = false;
async function loadMoreDays() {
  const now = new Date();
  const extraDates = [];
  for (let i = 30; i < 60; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() + i);
    extraDates.push(d);
  }
  try {
    const resp = await fetchWithTimeout(`${API_BATCH_URL}?days=60&skip=30`, {}, 15000);
    const batchData = await resp.json();
    extraDates.forEach(d => {
      const dateStr = formatDateParam(d);
      const dayData = batchData?.results?.[dateStr];
      const html = dayData?.show?.html || '';
      if (html) {
        allData[dateStr] = parseShows(html, dateStr);
        allData[dateStr].forEach(show => {
          show.comedians.forEach(name => allComediansSeen.add(name));
        });
      } else {
        allData[dateStr] = null;
      }
    });
    dates.push(...extraDates);
    moreDaysLoaded = true;
    renderTabs();
    renderShows();
  } catch (e) {
    console.error('Failed to load more days:', e);
  }
}

// ---- Calendar Picker ----
let calendarOpen = false;
let calendarSelectedDates = new Set();

function initCalendar() {
  const btn = document.getElementById('calendar-btn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    calendarOpen = !calendarOpen;
    btn.classList.toggle('active', calendarOpen);
    renderCalendar();
  });
}

function renderCalendar() {
  const picker = document.getElementById('calendar-picker');
  if (!picker) return;
  if (!calendarOpen) { picker.style.display = 'none'; return; }
  picker.style.display = 'block';

  const today = new Date();
  today.setHours(0,0,0,0);
  const maxDate = new Date(today);
  maxDate.setDate(today.getDate() + 13); // 14 days default

  // Hard cap any source's "latest" date at 12 months from today — drops TBD/placeholder events
  // (e.g. SeatGeek emits 2031-03-20 for ongoing shows with no real date yet).
  const HARD_CAP = new Date(today); HARD_CAP.setFullYear(HARD_CAP.getFullYear() + 1);
  const capStr = HARD_CAP.toISOString().split('T')[0];
  const safeMax = (d) => d && d <= capStr ? d : '';

  // Every date that has shows in the ACTIVE source — drives both the max-date
  // extension below and the .no-shows greying further down, so the calendar
  // always matches whatever venue tab you're on.
  const sourceDates = (() => {
    const cellar = () => Object.keys(allData).filter(d => allData[d] && allData[d].length > 0);
    const arr = (a) => (typeof a !== 'undefined' ? a : []).map(s => s.date).filter(Boolean);
    switch (activeSource) {
      case 'cellar':    return cellar();
      case 'the-stand': return arr(standShows);
      case 'big-shows': return arr(bigShows);
      case 'gotham':    return arr(typeof gothamShows !== 'undefined' ? gothamShows : undefined);
      case 'nycc':      return arr(typeof nyccShows !== 'undefined' ? nyccShows : undefined);
      case 'standupny': return arr(typeof standupnyShows !== 'undefined' ? standupnyShows : undefined);
      case 'union-hall': return arr(typeof unionhallShows !== 'undefined' ? unionhallShows : undefined);
      default:          return [
        ...cellar(),
        ...arr(standShows),
        ...arr(bigShows),
        ...arr(typeof nyccShows !== 'undefined' ? nyccShows : undefined),
        ...arr(typeof gothamShows !== 'undefined' ? gothamShows : undefined),
        ...arr(typeof standupnyShows !== 'undefined' ? standupnyShows : undefined),
        ...arr(typeof unionhallShows !== 'undefined' ? unionhallShows : undefined),
      ];
    }
  })();

  // Extend the calendar's max date (default 14-day window) to the latest event
  // in the active source so far-out shows stay reachable.
  const latestInSource = sourceDates.reduce((max, d) => {
    const s = safeMax(d);
    return s > max ? s : max;
  }, '');
  if (latestInSource) {
    const latestDate = new Date(latestInSource + 'T12:00:00');
    if (latestDate > maxDate) maxDate.setTime(latestDate.getTime());
  }

  // Find the Monday of the week containing today
  const startOfWeek = new Date(today);
  const dow = startOfWeek.getDay();
  startOfWeek.setDate(startOfWeek.getDate() - ((dow + 6) % 7)); // Monday

  // End on Sunday of the week containing the LAST DAY of maxDate's month — never spill
  // into a month with no events.
  const endOfMonth = new Date(maxDate.getFullYear(), maxDate.getMonth() + 1, 0);
  const endOfWeek = new Date(endOfMonth);
  const edow = endOfWeek.getDay();
  if (edow !== 0) endOfWeek.setDate(endOfWeek.getDate() + (7 - edow));

  let html = '<div class="calendar-grid">';

  let lastMonth = -1;
  let lastYear = -1;
  const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  // Add initial month + day headers
  const cursor = new Date(startOfWeek);
  lastMonth = cursor.getMonth();
  lastYear = cursor.getFullYear();
  html += `<div class="cal-month-label">${monthNames[lastMonth]} ${lastYear}</div>`;
  ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].forEach(d => {
    html += `<div class="cal-header">${d}</div>`;
  });

  // Dates with shows in the active source (computed above) — days in range but
  // not in this set get struck through (.no-shows).
  const datesWithShows = new Set(sourceDates);

  while (cursor <= endOfWeek) {
    // Month separator row when month changes (at start of a week / Monday)
    if (cursor.getMonth() !== lastMonth && cursor.getDay() === 1) {
      lastMonth = cursor.getMonth();
      lastYear = cursor.getFullYear();
      html += `<div class="cal-month-label">${monthNames[lastMonth]} ${lastYear}</div>`;
    }
    const dateStr = cursor.toISOString().split('T')[0];
    const isToday = cursor.getTime() === today.getTime();
    const inRange = cursor >= today && cursor <= maxDate;
    const isSelected = calendarSelectedDates.has(dateStr);
    const hasNoShows = inRange && !datesWithShows.has(dateStr);
    const classes = ['cal-day'];
    if (isToday) classes.push('today');
    if (isSelected) classes.push('selected');
    if (!inRange) classes.push('disabled');
    if (hasNoShows) classes.push('no-shows');
    html += `<div class="${classes.join(' ')}" data-date="${dateStr}">${cursor.getDate()}</div>`;
    cursor.setDate(cursor.getDate() + 1);
  }
  html += '</div>';
  html += '<div class="calendar-actions">';
  html += '<button onclick="calendarClear()">Clear</button>';
  html += '<button class="primary" onclick="calendarApply()">Show selected</button>';
  html += '</div>';

  picker.innerHTML = html;

  // Click handlers for day cells.
  // Plain click = single-select + auto-apply + close. Cmd/Shift-click = additive multi-select (use Show selected).
  picker.querySelectorAll('.cal-day:not(.disabled)').forEach(cell => {
    cell.addEventListener('click', (e) => {
      const d = cell.dataset.date;
      const additive = e.metaKey || e.ctrlKey || e.shiftKey;
      if (additive) {
        if (calendarSelectedDates.has(d)) calendarSelectedDates.delete(d);
        else calendarSelectedDates.add(d);
        cell.classList.toggle('selected');
        return;
      }
      // Single-tap → replace selection with this date and apply immediately.
      calendarSelectedDates.clear();
      calendarSelectedDates.add(d);
      calendarApply();
    });
  });
}

function calendarClear() {
  calendarSelectedDates.clear();
  // Reset to default view
  activeDate = 'all';
  syncUrlToDate('all');
  renderCalendar();
  renderTabs();
  renderShows();
}

async function calendarApply() {
  if (calendarSelectedDates.size === 0) return calendarClear();

  // Ensure all selected dates have data loaded
  const needed = [...calendarSelectedDates].filter(d => !(d in allData));
  if (needed.length > 0) {
    // Fetch missing days via batch
    try {
      const resp = await fetchWithTimeout(
        `${API_BATCH_URL}?days=60`, {}, 15000
      );
      const batchData = await resp.json();
      for (const dateStr of needed) {
        const dayData = batchData?.results?.[dateStr];
        const html = dayData?.show?.html || '';
        if (html) {
          allData[dateStr] = parseShows(html, dateStr);
          allData[dateStr].forEach(show => {
            show.comedians.forEach(name => allComediansSeen.add(name));
          });
        } else {
          allData[dateStr] = null;
        }
        // Add to dates array if not present
        const d = new Date(dateStr + 'T12:00:00');
        if (!dates.find(dd => formatDateParam(dd) === dateStr)) {
          dates.push(d);
          dates.sort((a, b) => a - b);
        }
      }
      moreDaysLoaded = true;
    } catch (e) {
      console.error('Failed to fetch calendar dates:', e);
    }
  }

  // If exactly 1 date selected, go to that day tab
  if (calendarSelectedDates.size === 1) {
    activeDate = [...calendarSelectedDates][0];
  } else {
    // Multi-select: set to 'all' and filter in render
    activeDate = 'calendar';
  }
  syncUrlToDate(activeDate);

  calendarOpen = false;
  document.getElementById('calendar-btn')?.classList.remove('active');
  renderCalendar();
  renderTabs();
  renderShows();
}

// ---- Venue Source Tab Rendering ----
function renderSourceTabs() {
  const container = document.getElementById('venue-source-tabs');
  container.querySelectorAll('.venue-source-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.source === activeSource);
  });

  // Update counts
  const cellarCount = Object.values(allData).flat().filter(Boolean).length;
  const standCount = standShows.length;
  const bigCount = bigShows.length;

  container.querySelectorAll('.venue-source-tab').forEach(btn => {
    const src = btn.dataset.source;
    let count = 0;
    if (src === 'cellar') count = cellarCount;
    else if (src === 'the-stand') count = standCount;
    else if (src === 'big-shows') count = bigCount;
    else if (src === 'gotham') count = gothamShows.length;
    else if (src === 'nycc') count = (typeof nyccShows !== 'undefined') ? nyccShows.length : 0;
    else if (src === 'standupny') count = (typeof standupnyShows !== 'undefined') ? standupnyShows.length : 0;
    else if (src === 'union-hall') count = (typeof unionhallShows !== 'undefined') ? unionhallShows.length : 0;
    const existing = btn.querySelector('.source-count');
    if (existing) existing.remove();
    if (count > 0) {
      btn.insertAdjacentHTML('beforeend', `<span class="source-count">(${count})</span>`);
    }
  });
}

// Insert filter banner at top of container AFTER content has been rendered
function _insertFilterBanner(container) {
  const old = document.getElementById('comedian-filter-banner-wrap');
  if (old) old.remove();
  if (!activeComedianFilter && !activeSearchQuery) return;
  const wrap = document.createElement('div');
  wrap.id = 'comedian-filter-banner-wrap';
  wrap.className = 'comedian-filter-banner-wrap';
  const banner = document.createElement('div');
  banner.id = 'comedian-filter-banner';
  banner.className = 'comedian-filter-banner';
  if (activeComedianFilter) {
    banner.innerHTML = `Showing shows with <strong>${activeComedianFilter}</strong> <button onclick="filterByComedian('${activeComedianFilter.replace(/'/g, "\\'")}')">${ICON.x} Clear</button>`;
  } else {
    const safe = activeSearchQuery.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    banner.innerHTML = `Search: <strong>${safe}</strong> <button onclick="clearSearch()">${ICON.x} Clear</button>`;
  }
  wrap.appendChild(banner);
  container.prepend(wrap);
}

function renderShows() {
  const container = document.getElementById('shows-container');

  // Neighborhood filter lives in the Filters dropdown; only relevant on All Venues.
  const nbSel = document.getElementById('neighborhood-filter');
  if (nbSel) {
    nbSel.style.display = activeSource === 'all' ? '' : 'none';
    nbSel.value = activeNeighborhood;
  }

  // Toggle directory-mode body class for CSS-based hiding of irrelevant filters
  document.body.classList.toggle('dir-mode', activeSource === 'comedians');

  // Route to correct renderer based on active source
  if (activeSource === 'top-pick') {
    const stale = document.getElementById('bottom-tabs');
    if (stale) stale.remove();
    renderTopPick(container);
    return;
  }
  if (activeSource === 'the-stand') {
    renderTheStandShows(container);
    renderBottomTabs();
    _insertFilterBanner(container);
    return;
  }
  if (activeSource === 'big-shows') {
    renderBigShows(container);
    _insertFilterBanner(container);
    return;
  }
  if (activeSource === 'comedians') {
    // Comedians directory has its own controls; the bottom-tabs "Full Schedule" + day picker
    // is irrelevant here, so kill any stale nav from previous renders.
    const stale = document.getElementById('bottom-tabs');
    if (stale) stale.remove();
    renderComedianDirectory(container);
    return;
  }
  if (activeSource === 'all') {
    renderAllVenues(container);
    renderBottomTabs();
    _insertFilterBanner(container);
    return;
  }
  if (activeSource === 'nycc') {
    renderNYCCShows(container);
    renderBottomTabs();
    _insertFilterBanner(container);
    return;
  }
  if (activeSource === 'gotham') {
    renderGothamShows(container);
    renderBottomTabs();
    _insertFilterBanner(container);
    return;
  }
  if (activeSource === 'standupny') {
    renderStandupNYShows(container);
    renderBottomTabs();
    _insertFilterBanner(container);
    return;
  }
  if (activeSource === 'union-hall') {
    renderUnionHallShows(container);
    renderBottomTabs();
    _insertFilterBanner(container);
    return;
  }

  const hideSkips = document.getElementById('hide-skips').checked;
  const onlyFavs = document.getElementById('only-faves').checked;
  const pictureMode = document.getElementById('picture-mode')?.checked;

  if (pictureMode) container.classList.add('picture-mode');
  else container.classList.remove('picture-mode');

  // Always render venue filters
  const allShowsFlat = Object.values(allData).flat().filter(Boolean);
  renderVenueFilters(allShowsFlat);

  // Sort dropdown — if sorting, always use per-showtime view (across all days)
  const sortVal = document.getElementById('sort-select')?.value || 'none';
  if (sortVal === 'faves') {
    renderSortedByFaves(container);
    renderBottomTabs();
    _insertFilterBanner(container);
    return;
  }


  // "All" or "calendar" schedule view — show all/selected days
  if (activeDate === 'all' || activeDate === 'calendar') {
    renderAllDaysSchedule(container);
    renderBottomTabs();
    _insertFilterBanner(container);
    return;
  }

  const shows = allData[activeDate];

  if (shows === null) {
    container.innerHTML = '<div class="no-shows">Could not load lineup. Try refreshing.</div>';
    return;
  }

  if (!shows || shows.length === 0) {
    // Figure out which day this is to give a helpful message
    const d = new Date(activeDate + 'T12:00:00');
    const dow = d.getDay(); // 0=Sun, 5=Fri, 6=Sat
    let hint = '';
    if (dow >= 1 && dow <= 4) {
      // Mon-Thu: weekday lineups post day-of or day-before
      hint = 'Check back — weekday lineups usually drop the day before.';
    } else {
      // Fri-Sun: weekend lineups post Thursday
      hint = 'Check back Thursday — that\'s when weekend lineups are posted.';
    }
    container.innerHTML = `<div class="no-shows">No lineup posted yet for this day.<br><span style="font-size:13px;color:var(--text-dim);margin-top:6px;display:inline-block;">${hint}</span></div>`;
    return;
  }

  const prefs = loadPrefs();
  const hasAnyPrefs = prefs.faves.length > 0 || prefs.skips.length > 0 || prefs.likes.length > 0;

  let sorted = shows;

  let html = '';

  // Onboarding banner — commented out for now (revisit later)
  // if (!hasAnyPrefs && !localStorage.getItem('onboard-dismissed')) {
  //   html += `
  //     <div class="onboard-banner" id="onboard-banner">
  //       <p><strong>New here?</strong> Turn on "Ratings mode" to tap comedian names and mark favorites or skips. Or use "My Comedians" to set them all at once.</p>
  //       <button class="onboard-btn" onclick="openModal()">Set Up</button>
  //       <button class="onboard-dismiss" onclick="this.parentElement.remove(); localStorage.setItem('onboard-dismissed','1');">&times;</button>
  //     </div>
  //   `;
  // }

  html += sorted.map(show => renderShowCard(show, hideSkips, onlyFavs, activeDate)).join('');

  container.innerHTML = html;

  // Render bottom nav tabs
  renderBottomTabs();
  _insertFilterBanner(container);
}

function showTitlePopup(el) {
  if (el.scrollWidth <= el.clientWidth) return; // not truncated, no popup needed
  const popup = document.createElement('div');
  popup.className = 'big-show-title-popup';
  popup.textContent = el.title || el.textContent;
  document.body.appendChild(popup);
  const dismiss = () => { popup.remove(); document.removeEventListener('click', dismiss); };
  requestAnimationFrame(() => document.addEventListener('click', dismiss));
}

// Sold-out filter mode: 'all' (default), 'hide' (skip sold-out), 'only' (skip not-sold-out).
function getSoldOutFilter() {
  return document.getElementById('soldout-filter')?.value || 'all';
}
function shouldHideShow(isSoldOut) {
  const f = getSoldOutFilter();
  if (f === 'hide' && isSoldOut) return true;
  if (f === 'only' && !isSoldOut) return true;
  return false;
}
// Inline per-card toggle replaced by the toolbar dropdown — keep stub for compatibility.
function hideSoldOutToggle() { return ''; }

function toggleHideSoldOut() {
  const cb = document.getElementById('hide-sold-out');
  if (!cb) return;
  // Poof animation on all sold-out cards
  const cards = document.querySelectorAll('.show-card.sold-out, .big-show-card.sold-out');
  cards.forEach(c => c.classList.add('poof'));
  // Highlight the toolbar toggle
  const toolbarLabel = cb.closest('label');
  if (toolbarLabel) toolbarLabel.classList.add('toggle-highlight');
  setTimeout(() => {
    cb.checked = true;
    updateResetBtn();
    renderShows();
    if (toolbarLabel) setTimeout(() => toolbarLabel.classList.remove('toggle-highlight'), 1200);
  }, 500);
}

// ---- Shared show card renderer ----
function renderShowCard(show, hideSkips, onlyFavs, dateStr) {
  try {
  // Comedian filter
  if (activeComedianFilter && !show.comedians.some(c => c.toLowerCase() === activeComedianFilter.toLowerCase())) return '';
  if (!showMatchesSearch(show, 'Comedy Cellar')) return '';

  // Hide past shows (2+ hours ago)
  const showDateStr = dateStr || activeDate;
  if (showDateStr && showDateStr !== 'all' && showDateStr !== 'calendar' && isShowPast(showDateStr, show.time)) return '';

  // Venue filter (compare against normalized venue name)
  if (activeVenue !== 'all' && normalizeVenue(show.venue) !== activeVenue) return '';

  // Time filter (range)
  const timeFilter = document.getElementById('time-filter')?.value;
  const timeFilterMin = window._timeFilterMin;
  const showTime24_tf = to24hSortable(show.time);
  if (timeFilter && timeFilter !== 'any' && showTime24_tf && showTime24_tf > timeFilter) return '';
  if (timeFilterMin && showTime24_tf && showTime24_tf < timeFilterMin) return '';

  const stats = scoreShow(show);
  const hasFavOrLike = stats.faves > 0 || stats.likes > 0;

  if (onlyFavs && !hasFavOrLike) return '';

  // Hide entire show if any comedian is a skip
  if (hideSkips && stats.skips > 0) return '';

  const comediansHtml = renderComedianChips(show.comedians, hideSkips, 'cellar');

  let badge = '';
  const totalScore = stats.faves + stats.likes;
  if (stats.faves >= 3) {
    badge = `<span class="show-badge badge-must-go">${stats.faves} FAVES</span>`;
  } else if (stats.faves >= 2) {
    badge = `<span class="show-badge badge-faves">${stats.faves} FAVES</span>`;
  }

  const soldOut = dateStr ? isShowSoldOut(dateStr, show.time) : false;
  if (shouldHideShow(soldOut)) return '';
  const cardClass = (stats.faves >= 3 ? 'show-card must-go' : 'show-card') + (soldOut ? ' sold-out' : '');

  // Detect named/special shows vs plain venue variants
  const normalizedVenue = normalizeVenue(show.venue);
  const venueStart = show.venue.toLowerCase();
  const isPlainVenue = venueStart.startsWith('macdougal') || venueStart.startsWith('fat black') || venueStart.startsWith('village');

  return `
    <div class="${cardClass}" data-venue-source="cellar">
      <div class="show-header">
        <div>
          <span class="show-time">${formatTime(show.time)}</span>
          ${badge}
        </div>
        ${!isPlainVenue ? (getCellarPoster(show.venue) ? `<span class="show-name poster-wrap">Comedy Cellar: ${show.venue}<img class="poster-preview" src="${getCellarPoster(show.venue)}" alt="${show.venue}"></span>` : `<span class="show-name">Comedy Cellar: ${show.venue}</span>`) : '<span class="show-name">Comedy Cellar</span>'}
        <span class="show-venue">${normalizedVenue}</span>
      </div>
      <div class="show-lineup">${comediansHtml}</div>
      <div class="show-footer">
        ${show.reserveUrl
          ? `<span class="reserve-group"><a href="${show.reserveUrl}" target="_blank" class="reserve-btn${soldOut ? ' sold-out-btn' : ''}" onclick="trackReserve(this)">${soldOut ? 'Sold Out' : 'Reserve'}</a>${soldOut ? '<span class="standby-note">Standby list opens 1 hr before</span>' : ''}</span>`
          : '<span></span>'}
        ${soldOut ? hideSoldOutToggle(soldOut) : `<span class="fav-count">${stats.faves > 0 ? `${ICON.starFilled} ${stats.faves} fave${stats.faves > 1 ? 's' : ''}` : ''}</span>`}
      </div>
    </div>
  `;
  } catch (e) { console.error('renderShowCard error:', e, show); return ''; }
}

// ---- Shared comedian chip renderer ----
// venueSource: 'cellar', 'stand', 'gotham', 'nycc', 'big' — used for bio priority
function renderComedianChips(comedians, hideSkips, venueSource) {
  const showPhotos = document.getElementById('show-photos')?.checked ?? true;
  const expandBios = document.getElementById('expand-bios')?.checked;
  const expandLongBios = document.getElementById('expand-long-bios')?.checked;
  const noPhotoFilter = document.getElementById('no-photo-filter')?.checked;

  return comedians.map(name => {
    const favd = isFav(name);
    const skipped = isSkip(name);
    const liked = isLike(name);
    let cls = 'comedian';
    if (activeComedianFilter && name.toLowerCase() === activeComedianFilter.toLowerCase()) cls += ' filter-highlight';
    let prefix = '';

    if (favd) {
      cls += ' fav';
      prefix = `<span class="star">${ICON.starFilled}</span>`;
    } else if (liked) {
      // Legacy likes treated as faves
      cls += ' fav';
      prefix = `<span class="star">${ICON.starFilled}</span>`;
    } else if (skipped) {
      cls += ' skip';
      if (hideSkips) cls += ' hidden-skip';
    } else {
      cls += ' new-face';
    }

    const photoUrl = getPhotoForVenue(name, venueSource || 'cellar');
    const hasPhoto = !!photoUrl;
    // No-photo filter: hide comedians that have photos, highlight those without
    if (noPhotoFilter && hasPhoto) return '';
    if (noPhotoFilter && !hasPhoto) cls += ' no-photo-highlight';
    const photoHtml = showPhotos
      ? (photoUrl
          ? `<img class="comedian-photo" src="${photoUrl}" alt="" loading="lazy" onerror="window.swapPhotoPlaceholder(this)">`
          : `<span class="comedian-photo comedian-photo-placeholder">${ICON.mic}</span>`)
      : '';
    // Get venue-aware bio
    const tagline = getBioForVenue(name, venueSource || 'cellar');
    const titleAttr = tagline ? ` title="${tagline.replace(/"/g, '&quot;')}"` : '';

    // Long bios: show full bio panel inline for every comedian
    if (expandLongBios && !window.V2_MODE && !window.V3_MODE) {
      if (!tagline) {
        return `<div class="comedian-long-wrap" onclick="handleComedianClick(this)" data-name="${name.replace(/"/g, '&quot;')}">
          <span class="${cls}" data-name="${name.replace(/"/g, '&quot;')}">${photoHtml}${name}${prefix}</span>
        </div>`;
      }
      return `<div class="comedian-long-wrap" onclick="handleComedianClick(this)" data-name="${name.replace(/"/g, '&quot;')}">
        <span class="${cls}" data-name="${name.replace(/"/g, '&quot;')}">${photoHtml}${name}${prefix}</span>
        <div class="comedian-long-bio">${tagline}</div>
      </div>`;
    }

    // Short bios: show tagline below name
    if (expandBios && !window.V2_MODE && !window.V3_MODE) {
      const taglineHtml = tagline ? `<span class="comedian-tagline-inline">${tagline}</span>` : '';
      return `<span class="${cls}" data-name="${name.replace(/"/g, '&quot;')}"${titleAttr} onclick="handleComedianClick(this)">${photoHtml}<span class="comedian-name-wrap">${name}${prefix}${taglineHtml}</span></span>`;
    }

    // v2 card mode: show tagline text below name
    if (window.V2_MODE) {
      const taglineHtml = tagline ? `<span class="comedian-tagline">${tagline}</span>` : '';
      return `<span class="${cls}" data-name="${name.replace(/"/g, '&quot;')}" onclick="handleComedianClick(this)">${photoHtml}<span class="comedian-name">${name}</span>${prefix}${taglineHtml}</span>`;
    }

    return `<span class="${cls}" data-name="${name.replace(/"/g, '&quot;')}"${titleAttr} onclick="handleComedianClick(this)">${photoHtml}${name}${prefix}</span>`;
  }).join('');
}

function renderSortedByFaves(container) {
  const hideSkips = document.getElementById('hide-skips').checked;
  const onlyFavs = document.getElementById('only-faves')?.checked;

  // Collect all shows from all days with their date
  let allShows = [];
  dates.forEach(d => {
    const dateStr = formatDateParam(d);
    const shows = allData[dateStr];
    if (!shows) return;
    shows.forEach(show => {
      if (isShowPast(dateStr, show.time)) return;
      if (activeVenue !== 'all' && normalizeVenue(show.venue) !== activeVenue) return;
      const stats = scoreShow(show);
      if (onlyFavs && stats.faves === 0 && stats.likes === 0) return;
      // Hide entire show if any comedian is a skip
      if (hideSkips && stats.skips > 0) return;
      const timeFilter = document.getElementById('time-filter')?.value;
      const timeFilterMin2 = window._timeFilterMin;
      const showTime24_sf = to24hSortable(show.time);
      if (timeFilter && timeFilter !== 'any' && showTime24_sf && showTime24_sf > timeFilter) return;
      if (timeFilterMin2 && showTime24_sf && showTime24_sf < timeFilterMin2) return;
      const soldOut = isShowSoldOut(dateStr, show.time);
      if (shouldHideShow(soldOut)) return;
      allShows.push({ ...show, dateStr, dateObj: d, faves: stats.faves, score: stats.score, stats, soldOut });
    });
  });

  // Sort by weighted score (faves*2 - skips), then by fave count, then chronologically
  allShows.sort((a, b) => b.score - a.score || b.faves - a.faves || a.dateStr.localeCompare(b.dateStr) || (a.time || '').localeCompare(b.time || ''));

  if (allShows.length === 0) {
    container.innerHTML = '<div class="no-shows">No shows match your filters.</div>';
    renderBottomTabs();
    return;
  }

  let lastDateStr = '';
  let html = '<div class="schedule-view">';

  allShows.forEach(show => {
    try {
    const stats = show.stats;
    const dayLabel = getDayHeaderLabel(show.dateObj);
    if (show.dateStr !== lastDateStr) {
      html += `<h2 class="schedule-day-header">${dayLabel}</h2>`;
      lastDateStr = show.dateStr;
    }

    const soldOut = show.soldOut;
    const cardClass = (stats.faves >= 3 ? 'show-card must-go' : 'show-card') + (soldOut ? ' sold-out' : '');
    let badge = '';
    if (stats.faves >= 3) badge += `<span class="show-badge badge-must-go">${stats.faves} FAVES</span>`;
    else if (stats.faves >= 2) badge += `<span class="show-badge badge-faves">${stats.faves} FAVES</span>`;
    if (stats.likes > 0) badge += ` <span class="show-badge badge-likes">${stats.likes} LIKE${stats.likes > 1 ? 'S' : ''}</span>`;

    const normalizedVenue = normalizeVenue(show.venue);
    const venueStart = show.venue.toLowerCase();
    const isPlainVenue = venueStart.startsWith('macdougal') || venueStart.startsWith('fat black') || venueStart.startsWith('village');
    const chips = renderComedianChips(show.comedians, hideSkips, 'cellar');

    html += `
      <div class="${cardClass}" data-venue-source="cellar">
        <div class="show-header">
          <div><span class="show-time">${formatTime(show.time)}</span>${badge}</div>
          ${!isPlainVenue ? (getCellarPoster(show.venue) ? `<span class="show-name poster-wrap">Comedy Cellar: ${show.venue}<img class="poster-preview" src="${getCellarPoster(show.venue)}" alt="${show.venue}"></span>` : `<span class="show-name">Comedy Cellar: ${show.venue}</span>`) : '<span class="show-name">Comedy Cellar</span>'}
          <span class="show-venue">${normalizedVenue}</span>
        </div>
        <div class="show-lineup">${chips}</div>
        <div class="show-footer">
          ${show.reserveUrl ? `<span class="reserve-group"><a href="${show.reserveUrl}" target="_blank" class="reserve-btn${soldOut ? ' sold-out-btn' : ''}" onclick="trackReserve(this)">${soldOut ? 'Sold Out' : 'Reserve'}</a>${soldOut ? '<span class="standby-note">Standby list opens 1 hr before</span>' : ''}</span>` : '<span></span>'}
          ${soldOut ? hideSoldOutToggle(soldOut) : `<span class="fav-count">${stats.faves > 0 ? `${ICON.starFilled} ${stats.faves} fave${stats.faves > 1 ? 's' : ''}` : ''} ${stats.likes > 0 ? `${ICON.thumbsUp} ${stats.likes}` : ''}</span>`}
        </div>
      </div>`;
    } catch (e) { console.error('renderSortedByFaves card error:', e, show); }
  });

  html += '</div>';
  container.innerHTML = html;
  renderBottomTabs();
}


function renderAllDaysSchedule(container) {
  const hideSkips = document.getElementById('hide-skips').checked;
  const onlyFavs = document.getElementById('only-faves')?.checked;
  const sortVal2 = document.getElementById('sort-select')?.value || 'none';
  const shouldSort = sortVal2 === 'faves';
  // Show onboarding if no prefs
  const prefs2 = loadPrefs();
  const hasAnyPrefs2 = prefs2.faves.length > 0 || prefs2.skips.length > 0 || prefs2.likes.length > 0;
  let html = '';
  // Onboarding banner — commented out for now (revisit later)
  // if (!hasAnyPrefs2 && !localStorage.getItem('onboard-dismissed')) {
  //   html += `
  //     <div class="onboard-banner" id="onboard-banner">
  //       <p><strong>New here?</strong> Turn on "Ratings mode" to tap comedian names and mark favorites or skips. Or use "My Comedians" to set them all at once.</p>
  //       <button class="onboard-btn" onclick="openModal()">Set Up</button>
  //       <button class="onboard-dismiss" onclick="this.parentElement.remove(); localStorage.setItem('onboard-dismissed','1');">&times;</button>
  //     </div>
  //   `;
  // }
  html += '<div class="schedule-view">';

  // For The Stand, iterate over stand show dates
  if (activeSource === 'the-stand') {
    const timeFilterStand = document.getElementById('time-filter')?.value;
    const standDates = [...new Set(standShows.map(s => s.date))].sort();
    standDates.forEach(dateStr => {
      const d = new Date(dateStr + 'T12:00:00');
      const dayLabel = getDayHeaderLabel(d);
      let dayShows = standShows.filter(s => s.date === dateStr && !isShowPast(dateStr, s.time));
      if (activeStandRoom !== 'all') {
        dayShows = dayShows.filter(s => {
          return cleanStandRoom(s.room) === activeStandRoom;
        });
      }
      if (timeFilterStand && timeFilterStand !== 'any') {
        dayShows = dayShows.filter(s => {
          const t24 = to24hSortable(s.time);
          return !t24 || t24 <= timeFilterStand;
        });
      }
      const tfMinStand = window._timeFilterMin;
      if (tfMinStand) {
        dayShows = dayShows.filter(s => { const t24 = to24hSortable(s.time); return !t24 || t24 >= tfMinStand; });
      }
      // Filter sold-out shows per dropdown
      dayShows = dayShows.filter(s => !shouldHideShow(isShowSoldOut(s.date, s.time)));
      if (dayShows.length === 0) return;
      html += `<h2 class="schedule-day-header">${dayLabel}</h2>`;
      dayShows.forEach(show => {
        try { html += renderStandShowCard(show); } catch (e) { console.error('renderAllDaysSchedule Stand card error:', e, show); }
      });
    });
    html += '</div>';
    container.innerHTML = html;
    return;
  }

  const timeFilterCellar = document.getElementById('time-filter')?.value;

  dates.forEach(d => {
    const dateStr = formatDateParam(d);
    // Calendar multi-select: skip days not in selection
    if (activeDate === 'calendar' && !calendarSelectedDates.has(dateStr)) return;
    const shows = allData[dateStr];
    const dayLabel = getDayHeaderLabel(d);

    if (!shows || shows.length === 0) {
      html += `<h2 class="schedule-day-header">${dayLabel}</h2>`;
      const dow = d.getDay();
      let hint = '';
      if (dow >= 1 && dow <= 4) hint = 'Weekday lineups usually drop the day before.';
      else hint = 'Weekend lineups usually post Thursday.';
      html += `<div class="no-shows" style="padding:16px 0;">No lineup posted.${hint ? `<br><span style="font-size:12px;color:var(--text-dim)">${hint}</span>` : ''}</div>`;
      return;
    }

    let sorted = shows;
    if (shouldSort) sorted = [...shows].sort((a, b) => scoreShow(b).score - scoreShow(a).score || scoreShow(b).faves - scoreShow(a).faves);

    let dayHtml = '';
    sorted.forEach(show => {
      try {
        const card = renderShowCard(show, document.getElementById('hide-skips').checked, onlyFavs, dateStr);
        if (card) dayHtml += card;
      } catch (e) { console.error('renderAllDaysSchedule Cellar card error:', e, show); }
    });
    // Only render day header if there are visible shows
    if (dayHtml) {
      html += `<h2 class="schedule-day-header">${dayLabel}</h2>`;
      html += dayHtml;
    }
  });

  html += '</div>';
  container.innerHTML = html;
}

// ---- Stand room helpers ----
function cleanStandRoom(room) {
  if (!room) return 'Main room';
  let r = room.replace('&nbsp;', ' ').replace(/^The Stand\s*[-–—]\s*/i, '').trim();
  // Discard street addresses (e.g. "407 W 15th St") — these are venue addresses, not rooms
  if (/^\d+\s/.test(r)) return 'Main room';
  return r || 'Main room';
}

// ---- Stand room filter ----
function renderStandRoomFilters() {
  const container = document.getElementById('venue-filters');
  if (!container) return;
  if (activeSource !== 'the-stand') return;

  // Get unique rooms from Stand shows
  const rooms = [...new Set(standShows.map(s => cleanStandRoom(s.room)))].sort();

  const allRooms = ['all', ...rooms];
  container.innerHTML = allRooms.map(r => {
    const label = r === 'all' ? 'All Rooms' : r;
    const cls = r === activeStandRoom ? 'venue-btn active' : 'venue-btn';
    return `<button class="${cls}" onclick="setStandRoom('${r.replace(/'/g, "\\'")}')">${label}</button>`;
  }).join('');
}

function setStandRoom(r) {
  activeStandRoom = r;
  updateResetBtn();
  renderShows();
}

// ---- The Stand Renderer ----
function renderTheStandShows(container) {
  const pictureMode = document.getElementById('picture-mode')?.checked;
  if (pictureMode) container.classList.add('picture-mode');
  else container.classList.remove('picture-mode');

  // Show Stand room filters
  renderStandRoomFilters();

  if (activeDate === 'all') {
    renderAllDaysSchedule(container);
    return;
  }

  let dayShows = standShows.filter(s => s.date === activeDate);
  if (activeStandRoom !== 'all') {
    dayShows = dayShows.filter(s => {
      const r = s.room ? s.room.replace('&nbsp;', ' ').replace(/^The Stand\s*[-–—]\s*/i, '').trim() : 'Main';
      return r === activeStandRoom;
    });
  }
  if (dayShows.length === 0) {
    container.innerHTML = '<div class="no-shows">No shows for this day.</div>';
    return;
  }

  container.innerHTML = dayShows.map(show => renderStandShowCard(show)).join('');
}

function renderStandShowCard(show) {
  try {
  // Comedian filter
  if (activeComedianFilter && !show.comedians.some(c => c.toLowerCase() === activeComedianFilter.toLowerCase())) return '';
  if (!showMatchesSearch(show, 'The Stand')) return '';

  const soldOut = !!show.soldout;
  if (shouldHideShow(soldOut)) return '';

  const hideSkipsStand = document.getElementById('hide-skips')?.checked;
  // Hide entire show if any comedian is a skip
  if (hideSkipsStand && show.comedians.length > 0 && show.comedians.some(name => isSkip(name))) return '';

  const chips = show.comedians.length > 0
    ? renderComedianChips(show.comedians, hideSkipsStand, 'stand')
    : `<span style="color:var(--text-dim);font-size:13px;">Lineup TBD</span>`;

  // Determine if this is a special/named show vs regular
  let showLabel = 'The Stand';
  if (show.title) {
    const t = show.title.trim();
    const isPresents = /^The Stand Presents?/i.test(t);
    // Check if title is just a comedian's name from the lineup
    const isComedianName = show.comedians.some(c => t.toLowerCase() === c.toLowerCase());
    if (!isPresents && !isComedianName && t.toLowerCase() !== 'the stand') {
      showLabel = 'The Stand: ' + t;
    }
  }

  const shortRoom = cleanStandRoom(show.room);
  const venueText = shortRoom === 'Main' ? 'The Stand' : shortRoom.replace(/\b\w/g, c => c.toUpperCase());

  // Poster hover
  const posterHtml = show.poster
    ? `<span class="show-name poster-wrap">${showLabel}<img class="poster-preview" src="${show.poster}" alt="${showLabel}"></span>`
    : `<span class="show-name">${showLabel}</span>`;

  const cardClass = 'show-card' + (soldOut ? ' sold-out' : '');

  return `
    <div class="${cardClass}" data-venue-source="stand">
      <div class="show-header">
        <div><span class="show-time">${formatTime(show.time)}</span></div>
        ${posterHtml}
        <span class="show-venue">${venueText}${priceChip(show.price)}</span>
      </div>
      <div class="show-lineup">${chips}</div>
      <div class="show-footer">
        ${show.url ? `<span class="reserve-group"><a href="${show.url}" target="_blank" class="reserve-btn${soldOut ? ' sold-out-btn' : ''}" onclick="trackReserve(this)">${soldOut ? 'Sold Out' : 'Tickets'}</a></span>` : '<span></span>'}
        ${soldOut ? hideSoldOutToggle(soldOut) : '<span class="fav-count"></span>'}
      </div>
    </div>
  `;
  } catch (e) { console.error('renderStandShowCard error:', e, show); return ''; }
}

// ---- Gotham Comedy Club Renderer ----
function renderGothamShows(container) {
  container.classList.remove('picture-mode');
  const vf = document.getElementById('venue-filters');
  if (vf) vf.innerHTML = '';

  if (gothamShows.length === 0) {
    container.innerHTML = '<div class="no-shows">Loading Gotham Comedy Club shows...<br><a href="https://gothamcomedyclub.com/events" target="_blank" style="color:var(--accent);font-size:13px;margin-top:8px;display:inline-block;">View on their site →</a></div>';
    return;
  }

  let filtered = activeDate === 'all' || activeDate === 'calendar'
    ? (activeDate === 'calendar' ? gothamShows.filter(s => calendarSelectedDates.has(s.date)) : gothamShows)
    : gothamShows.filter(s => s.date === activeDate);
  filtered = filtered.filter(s => !isShowPast(s.date, s.time));
  filtered = filtered.filter(s => showMatchesSearch(s, 'Gotham Comedy Club'));

  let html = '<div class="schedule-view">';
  let lastDate = '';
  filtered.forEach(show => {
    try {
    if (show.date !== lastDate) {
      const d = new Date(show.date + 'T12:00:00');
      html += `<h2 class="schedule-day-header">${getDayHeaderLabel(d)}</h2>`;
      lastDate = show.date;
    }
    html += `
      <div class="show-card">
        <div class="show-header">
          <div><span class="show-time">${formatTime(show.time)}</span></div>
          <span class="show-name">${show.title}</span>
          <span class="show-venue">Gotham${priceChip(show.price)}</span>
        </div>
        ${show.description ? `<div style="padding:8px 16px;font-size:12px;color:var(--text-dim);">${show.description}</div>` : ''}
        <div class="show-footer">
          ${show.url ? `<a href="${show.url}" target="_blank" class="reserve-btn" onclick="trackReserve(this)">Tickets</a>` : '<span></span>'}
          <span class="fav-count"></span>
        </div>
      </div>`;
    } catch (e) { console.error('renderGothamShows card error:', e, show); }
  });
  html += '</div>';
  container.innerHTML = html;
  renderBottomTabs();
}

// ---- NY Comedy Club Renderer ----
// NYCC publishes a real structured lineup (206 of 219 cached shows carry a
// `comedians` array), so it gets the full Stand treatment — day headers, the
// day picker, search, hide-skips and favable comedian chips with photos —
// rather than the bare time/title rows it used to render.
function renderNYCCShows(container) {
  const pictureMode = document.getElementById('picture-mode')?.checked;
  if (pictureMode) container.classList.add('picture-mode');
  else container.classList.remove('picture-mode');
  const vf = document.getElementById('venue-filters');
  if (vf) vf.innerHTML = '';

  const all = (typeof nyccShows !== 'undefined') ? nyccShows : [];
  if (all.length === 0) {
    container.innerHTML = '<div class="no-shows">Loading NY Comedy Club shows...<br><a href="https://newyorkcomedyclub.com/shows" target="_blank" style="color:var(--accent);font-size:13px;margin-top:8px;display:inline-block;">View on their site &rarr;</a></div>';
    return;
  }

  const hideSkips = document.getElementById('hide-skips')?.checked;

  let filtered = activeDate === 'all' || activeDate === 'calendar'
    ? (activeDate === 'calendar' ? all.filter(s => calendarSelectedDates.has(s.date)) : all)
    : all.filter(s => s.date === activeDate);
  filtered = filtered.filter(s => !isShowPast(s.date, s.time));
  filtered = filtered.filter(s => showMatchesSearch(s, 'NY Comedy Club'));
  filtered = filtered.filter(s => !shouldHideShow(!!s.soldout));
  if (activeComedianFilter) {
    const fl = activeComedianFilter.toLowerCase();
    filtered = filtered.filter(s => (s.comedians || []).some(c => c.toLowerCase() === fl));
  }
  // Match the Stand: a lineup containing someone you've skipped drops out entirely.
  if (hideSkips) filtered = filtered.filter(s => !(s.comedians || []).some(n => isSkip(n)));

  filtered = filtered.slice().sort((a, b) =>
    a.date.localeCompare(b.date) || (to24hSortable(a.time) || '00:00').localeCompare(to24hSortable(b.time) || '00:00'));

  if (filtered.length === 0) {
    container.innerHTML = '<div class="no-shows">No NY Comedy Club shows for this day.</div>';
    renderBottomTabs();
    return;
  }

  let html = '<div class="schedule-view">';
  let lastDate = '';
  filtered.forEach(show => {
    try {
      if (show.date !== lastDate) {
        const d = new Date(show.date + 'T12:00:00');
        html += `<h2 class="schedule-day-header">${getDayHeaderLabel(d)}</h2>`;
        lastDate = show.date;
      }
      html += renderNYCCShowCard(show, hideSkips);
    } catch (e) { console.error('renderNYCCShows card error:', e, show); }
  });
  html += '</div>';
  container.innerHTML = html;
  renderBottomTabs();
}

function renderNYCCShowCard(show, hideSkips) {
  const comedians = show.comedians || [];
  const soldOut = !!show.soldout;
  // NYCC's title IS the bill on the nights it announces one ("Elon Gold, Mike
  // Britt, ..."), so repeating it above the chips just says the same thing twice.
  const title = (show.title || '').trim();
  // Strike the chip names out of the title; if only separators and filler like
  // "+ Surprise Guest" survive, the title was the bill and adds nothing.
  let residue = title;
  comedians.forEach(n => {
    residue = residue.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
  });
  residue = residue.replace(/[\s,&+\-\u2013\u2014:.]+/g, ' ').trim();
  const titleIsLineup = comedians.length > 0
    && (residue === '' || /^(?:surprise guests?|special guests?|guests?|and more|more|others?)$/i.test(residue));
  let showLabel = title;
  if (titleIsLineup) {
    showLabel = '';
  } else if (comedians.length > 0) {
    // "Anxiety Attack ft: Maddy Smith, Sean Patton, ..." -> just "Anxiety Attack";
    // the bill is already the chip row underneath.
    const head = title.match(/^(.*?)\s(?:ft|feat|featuring|presents|presented\s+by|starring)\.?\s*:?\s+/i)
      || title.match(/^([^:]{2,}):\s+/);
    if (head && head[1].trim() && comedians.some(n => title.slice(head[0].length).includes(n))) {
      showLabel = head[1].trim();
    }
  }
  // No announced lineup means the title is the show ("Yerrrlywood", "Chris
  // Distefano") — a "Lineup TBD" row would be a lie, so drop the row entirely
  // and let it read like the Gotham card.
  const lineupRow = comedians.length > 0
    ? `<div class="show-lineup">${renderComedianChips(comedians, hideSkips, 'nycc')}</div>`
    : '';
  return `
    <div class="show-card${soldOut ? ' sold-out' : ''}" data-venue-source="nycc">
      <div class="show-header">
        <div><span class="show-time">${formatTime(show.time)}</span></div>
        <span class="show-name">${showLabel}</span>
        <span class="show-venue">NY Comedy Club${priceChip(show.price)}</span>
      </div>
      ${lineupRow}
      <div class="show-footer">
        ${show.url ? `<a href="${show.url}" target="_blank" class="reserve-btn${soldOut ? ' sold-out-btn' : ''}" onclick="trackReserve(this)">${soldOut ? 'Sold Out' : 'Tickets'}</a>` : '<span></span>'}
        ${soldOut ? hideSoldOutToggle(soldOut) : '<span class="fav-count"></span>'}
      </div>
    </div>`;
}

// ---- Poster-venue Renderer (Stand Up NY, Union Hall) ----
// Neither venue publishes a structured lineup — the bill lives on the poster
// image — so we surface the poster (via the poster-wrap pattern, tap/hover to
// enlarge) so it's readable. For Stand Up NY we ALSO extract announced headliners
// into show.comedians (see lib/club-scrapers.js), rendered as favable chips that
// feed search + Top Pick.
// Subtle price tag — only where a source actually exposes a price (The Stand,
// Union Hall via Eventbrite, big shows). Most clubs return null → no tag.
function priceChip(price) {
  // Off by default — user opts in via Settings → "Ticket prices". Big Shows have
  // their own always-on price (top-right of card) and don't go through here.
  const show = (typeof window !== 'undefined' && typeof window.showClubPrices === 'function')
    ? window.showClubPrices() : false;
  if (!show) return '';
  if (price == null || price === '') return '';
  const p = String(price).trim();
  if (p === '0' || /free/i.test(p)) return `<span class="price-tag">Free</span>`;
  const n = parseFloat(p.replace(/[^\d.]/g, ''));
  if (!isFinite(n) || n <= 0) return '';
  return `<span class="price-tag">$${Math.round(n)}</span>`;
}

function renderPosterVenueCard(show, venueLabel, source, hideSkips) {
  const soldOut = !!show.soldOut;
  const nameHtml = show.image
    ? `<span class="show-name poster-wrap">${show.title}<img class="poster-preview" src="${show.image}" alt="${show.title}" loading="lazy"></span>`
    : `<span class="show-name">${show.title}</span>`;
  const chips = (show.comedians && show.comedians.length)
    ? `<div class="show-lineup">${renderComedianChips(show.comedians, hideSkips, source)}</div>` : '';
  return `
    <div class="show-card${soldOut ? ' sold-out' : ''}">
      <div class="show-header">
        <div><span class="show-time">${formatTime(show.time)}</span></div>
        ${nameHtml}
        <span class="show-venue">${venueLabel}${priceChip(show.price)}</span>
      </div>
      ${chips}
      <div class="show-footer">
        ${show.url ? `<a href="${show.url}" target="_blank" class="reserve-btn${soldOut ? ' sold-out-btn' : ''}" onclick="trackReserve(this)">${soldOut ? 'Sold Out' : 'Tickets'}</a>` : '<span></span>'}
        <span class="fav-count"></span>
      </div>
    </div>`;
}

function renderPosterVenueShows(container, shows, opts) {
  const { venueLabel, siteUrl, source } = opts;
  const pictureMode = document.getElementById('picture-mode')?.checked;
  if (pictureMode) container.classList.add('picture-mode');
  else container.classList.remove('picture-mode');
  const vf = document.getElementById('venue-filters');
  if (vf) vf.innerHTML = '';
  const hideSkips = document.getElementById('hide-skips')?.checked;

  if (!shows || shows.length === 0) {
    container.innerHTML = `<div class="no-shows">Loading ${venueLabel} shows...<br><a href="${siteUrl}" target="_blank" style="color:var(--accent);font-size:13px;margin-top:8px;display:inline-block;">View on their site →</a></div>`;
    return;
  }

  let filtered = activeDate === 'all' || activeDate === 'calendar'
    ? (activeDate === 'calendar' ? shows.filter(s => calendarSelectedDates.has(s.date)) : shows)
    : shows.filter(s => s.date === activeDate);
  filtered = filtered.filter(s => !isShowPast(s.date, s.time));
  filtered = filtered.filter(s => showMatchesSearch(s, venueLabel));
  filtered = filtered.filter(s => !shouldHideShow(!!s.soldOut));

  let html = '<div class="schedule-view">';
  let lastDate = '';
  filtered.forEach(show => {
    try {
      if (show.date !== lastDate) {
        const d = new Date(show.date + 'T12:00:00');
        html += `<h2 class="schedule-day-header">${getDayHeaderLabel(d)}</h2>`;
        lastDate = show.date;
      }
      html += renderPosterVenueCard(show, venueLabel, source, hideSkips);
    } catch (e) { console.error('renderPosterVenueShows card error:', e, show); }
  });
  html += '</div>';
  container.innerHTML = html;
  renderBottomTabs();
}

function renderStandupNYShows(container) {
  renderPosterVenueShows(container, (typeof standupnyShows !== 'undefined' ? standupnyShows : []),
    { venueLabel: 'Stand Up NY', siteUrl: 'https://standupny.com/', source: 'standupny' });
}
function renderUnionHallShows(container) {
  renderPosterVenueShows(container, (typeof unionhallShows !== 'undefined' ? unionhallShows : []),
    { venueLabel: 'Union Hall', siteUrl: 'https://www.unionhallny.com/', source: 'unionhall' });
}

// ---- Big Shows (SeatGeek) Renderer ----
// ---- All Venues combined view ----
// ---- Top Pick: the single best show per date, scored by YOUR faves ----
// Collects every upcoming show across all venues, scores each by the user's
// faved/skipped comedians (fave +2, skip -1), and keeps only the highest-scoring
// show on each date. Falls back to biggest lineup when no faves are set yet.
function topPickComedians(item) {
  const s = item.show;
  if (item.type === 'cellar' || item.type === 'stand' || item.type === 'nycc') return s.comedians || [];
  if (item.type === 'gotham') return s.title ? [s.title] : [];
  if (item.type === 'standupny' || item.type === 'union-hall') return (s.comedians && s.comedians.length) ? s.comedians : (s.title ? [s.title] : []);
  // big shows: performers string "Name - role, Name2" or fall back to title
  if (s.performers) return s.performers.split(',').map(p => p.split(' - ')[0].trim()).filter(Boolean);
  return s.title ? [s.title] : [];
}

function renderTopPick(container) {
  container.classList.remove('picture-mode');
  const hideSkips = document.getElementById('hide-skips')?.checked;
  const prefs = loadPrefs();
  const hasPrefs = prefs.faves.length > 0 || prefs.likes.length > 0;

  // Collect all upcoming shows (same sources as All Venues)
  let items = [];
  dates.forEach(d => {
    const dateStr = formatDateParam(d);
    const shows = allData[dateStr];
    if (shows) shows.forEach(show => items.push({ type: 'cellar', dateStr, time24: to24hSortable(show.time) || '00:00', show }));
  });
  standShows.forEach(show => items.push({ type: 'stand', dateStr: show.date, time24: to24hSortable(show.time) || '00:00', show }));
  if (typeof gothamShows !== 'undefined') gothamShows.forEach(show => items.push({ type: 'gotham', dateStr: show.date, time24: to24hSortable(show.time) || '00:00', show }));
  if (typeof nyccShows !== 'undefined') nyccShows.forEach(show => items.push({ type: 'nycc', dateStr: show.date, time24: to24hSortable(show.time) || '00:00', show }));
  if (typeof standupnyShows !== 'undefined') standupnyShows.forEach(show => items.push({ type: 'standupny', dateStr: show.date, time24: to24hSortable(show.time) || '00:00', show }));
  if (typeof unionhallShows !== 'undefined') unionhallShows.forEach(show => items.push({ type: 'union-hall', dateStr: show.date, time24: to24hSortable(show.time) || '00:00', show }));
  bigShows.forEach(evt => items.push({ type: 'big', dateStr: evt.date, time24: to24hSortable(evt.time) || '00:00', show: evt }));

  // Keep the view focused on the near term: today through +45 days. Drops
  // far-future one-off big shows that would otherwise each own a lone date.
  const todayStr = formatDateParam(new Date());
  const capD = new Date(); capD.setDate(capD.getDate() + 45);
  const capStr = formatDateParam(capD);
  items = items.filter(item => item.dateStr && item.dateStr >= todayStr && item.dateStr <= capStr);

  // Drop past shows and (unless "only sold out") sold-out ones
  items = items.filter(item => !isShowPast(item.dateStr, item.show.time));
  items = items.filter(item => {
    const soldOut = item.type === 'cellar' ? isShowSoldOut(item.dateStr, item.show.time) : !!item.show.soldout;
    return !shouldHideShow(soldOut);
  });

  // Score each item by the user's own faves/skips
  items.forEach(item => {
    const names = topPickComedians(item);
    let faves = 0, skips = 0;
    const faveNames = [];
    for (const n of names) {
      if (isFav(n) || isLike(n)) { faves++; faveNames.push(n); }
      else if (isSkip(n)) skips++;
    }
    item.faveCount = faves;
    item.faveNames = faveNames;
    item.lineupSize = names.length;
    item.score = (faves * 2) - skips;
  });

  // Keep the single best show per date
  const bestByDate = {};
  items.forEach(item => {
    const cur = bestByDate[item.dateStr];
    const better = !cur
      || item.score > cur.score
      || (item.score === cur.score && item.faveCount > cur.faveCount)
      || (item.score === cur.score && item.faveCount === cur.faveCount && item.lineupSize > cur.lineupSize)
      || (item.score === cur.score && item.faveCount === cur.faveCount && item.lineupSize === cur.lineupSize && item.time24 < cur.time24);
    if (better) bestByDate[item.dateStr] = item;
  });

  // Only surface nights with an actual announced lineup — never present a
  // "Lineup TBD" show (0 known comedians) as the pick of the night. Cellar posts
  // day-of and future Stand shows fill in later, so those dates appear as they firm up.
  let picks = Object.values(bestByDate)
    .filter(item => item.lineupSize > 0)
    .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.time24.localeCompare(b.time24));

  // Feed the day strip with exactly the nights that have a pick, so no tab can
  // land on an empty view. Rebuild the strip only when that set changes —
  // renderShows() reruns on every filter toggle and renderTabs() redraws the nav.
  const pickDates = picks.map(p => p.dateStr);
  if (activeSource === 'top-pick' && pickDates.join(',') !== topPickDates.join(',')) {
    topPickDates = pickDates;
    renderTabs();
  }

  // Honor a specific date if one is selected via the calendar
  if (activeDate === 'calendar') picks = picks.filter(p => calendarSelectedDates.has(p.dateStr));
  else if (activeDate && activeDate !== 'all') picks = picks.filter(p => p.dateStr === activeDate);

  const VENUE_LABEL = { cellar: 'Comedy Cellar', stand: 'The Stand', gotham: 'Gotham', nycc: 'NY Comedy Club', standupny: 'Stand Up NY', 'union-hall': 'Union Hall', big: 'Big Shows' };
  let html = '';
  html += `<div class="top-pick-intro">⭐ <strong>Top Pick</strong> — the single best show each night, ranked by ${hasPrefs ? 'your favorite comedians' : 'lineup'}.` +
    (hasPrefs ? '' : ` <button class="top-pick-setup" onclick="openModal()">Add your faves</button> to personalize these picks.`) + `</div>`;

  if (!picks.length) {
    html += `<p class="top-pick-empty">No upcoming shows in the schedule yet — check back soon.</p>`;
    container.innerHTML = html;
    return;
  }

  html += '<div class="schedule-view">';
  picks.forEach(item => {
    try {
      const d = new Date(item.dateStr + 'T12:00:00');
      html += `<h2 class="schedule-day-header">${getDayHeaderLabel(d)}</h2>`;
      // Why-this-pick line
      let why;
      if (item.faveNames.length) {
        why = `⭐ ${item.faveNames.slice(0, 4).join(', ')}${item.faveNames.length > 4 ? ` +${item.faveNames.length - 4} more` : ''} on the bill`;
      } else if (hasPrefs) {
        why = `Best available at ${VENUE_LABEL[item.type] || 'a top club'} — no faves booked this night`;
      } else {
        why = `Biggest lineup at ${VENUE_LABEL[item.type] || 'a top club'}`;
      }
      html += `<div class="top-pick-why">${why}</div>`;
      if (item.type === 'cellar') html += renderShowCard(item.show, hideSkips, false, item.dateStr);
      else if (item.type === 'stand') html += renderStandShowCard(item.show);
      else if (item.type === 'gotham') {
        const show = item.show;
        html += `<div class="show-card"><div class="show-header"><div><span class="show-time">${formatTime(show.time)}</span></div><span class="show-name">${show.title}</span><span class="show-venue">Gotham</span></div><div class="show-footer">${show.url ? `<a href="${show.url}" target="_blank" class="reserve-btn" onclick="trackReserve(this)">Tickets</a>` : '<span></span>'}<span class="fav-count"></span></div></div>`;
      } else if (item.type === 'nycc') {
        html += renderNYCCShowCard(item.show, hideSkips);
      } else if (item.type === 'standupny' || item.type === 'union-hall') {
        const src = item.type === 'standupny' ? 'standupny' : 'unionhall';
        html += renderPosterVenueCard(item.show, VENUE_LABEL[item.type], src, hideSkips);
      } else {
        const evt = item.show;
        const evtSoldOut = !!evt.soldout;
        const evtPerformers = evt.performers ? evt.performers.split(',').map(p => p.split(' - ')[0].trim()).filter(Boolean) : [evt.title];
        const evtChips = renderComedianChips(evtPerformers, hideSkips, 'big');
        const links = evt.ticketLinks || (evt.url ? [{ source: evt.source || 'tickets', url: evt.url }] : []);
        const preferred = links.find(l => l.source === 'seatgeek') || links[0];
        const ticketUrl = venueTicketUrl(evt.venue) || preferred?.url || evt.url;
        html += `<div class="show-card${evtSoldOut ? ' sold-out' : ''}" data-venue-source="big"><div class="show-header"><div><span class="show-time">${formatTime(evt.time)}</span></div><span class="show-name">${evt.title}</span><span class="show-venue">${cleanVenueName(evt.venue) || ''}</span></div><div class="show-lineup">${evtChips}</div><div class="show-footer">${ticketUrl ? `<a href="${ticketUrl}" target="_blank" class="reserve-btn${evtSoldOut ? ' sold-out-btn' : ''}" onclick="trackReserve(this)">${evtSoldOut ? 'Sold Out' : 'Tickets'}</a>` : '<span></span>'}<span class="fav-count"></span></div></div>`;
      }
    } catch (e) { console.error('renderTopPick card error:', e, item); }
  });
  html += '</div>';
  container.innerHTML = html;
}

// Venue item-types hidden from the "All" feed, per Settings. Returns a Set of
// tokens matching renderAllVenues() item.type / renderTabs() venue arrays
// (cellar, stand, gotham, standupny, union-hall, big). Bridged from init.js.
function allFeedHiddenSet() {
  try {
    if (typeof window !== 'undefined' && typeof window.allFeedHidden === 'function') {
      return new Set(window.allFeedHidden());
    }
  } catch {}
  return new Set(['standupny', 'union-hall', 'gotham']);
}

function renderAllVenues(container) {
  const hideSkips = document.getElementById('hide-skips')?.checked;
  const pictureMode = document.getElementById('picture-mode')?.checked;
  if (pictureMode) container.classList.add('picture-mode');
  else container.classList.remove('picture-mode');

  renderAllVenuesSourceFilter();

  // Show onboarding if no prefs
  const prefsAV = loadPrefs();
  const hasPrefsAV = prefsAV.faves.length > 0 || prefsAV.skips.length > 0 || prefsAV.likes.length > 0;

  // Collect ALL shows into one list with date + sort key
  let allItems = [];

  // Cellar shows
  dates.forEach(d => {
    const dateStr = formatDateParam(d);
    if (activeDate === 'calendar' && !calendarSelectedDates.has(dateStr)) return;
    const shows = allData[dateStr];
    if (!shows) return;
    shows.forEach(show => {
      const time24 = to24hSortable(show.time) || '00:00';
      allItems.push({ type: 'cellar', dateStr, time24, show });
    });
  });

  // Stand shows
  standShows.forEach(show => {
    const time24 = to24hSortable(show.time) || '00:00';
    allItems.push({ type: 'stand', dateStr: show.date, time24, show });
  });

  // Gotham shows
  gothamShows.forEach(show => {
    const time24 = to24hSortable(show.time) || '00:00';
    allItems.push({ type: 'gotham', dateStr: show.date, time24, show });
  });

  // NY Comedy Club shows
  if (typeof nyccShows !== 'undefined') nyccShows.forEach(show => {
    const time24 = to24hSortable(show.time) || '00:00';
    allItems.push({ type: 'nycc', dateStr: show.date, time24, show });
  });

  // Stand Up NY shows
  if (typeof standupnyShows !== 'undefined') standupnyShows.forEach(show => {
    const time24 = to24hSortable(show.time) || '00:00';
    allItems.push({ type: 'standupny', dateStr: show.date, time24, show });
  });

  // Union Hall shows
  if (typeof unionhallShows !== 'undefined') unionhallShows.forEach(show => {
    const time24 = to24hSortable(show.time) || '00:00';
    allItems.push({ type: 'union-hall', dateStr: show.date, time24, show });
  });

  // Big Shows
  bigShows.forEach(evt => {
    const time24 = to24hSortable(evt.time) || '00:00';
    allItems.push({ type: 'big', dateStr: evt.date, time24, show: evt });
  });

  // Drop venues the user has hidden from the "All" feed (Settings → "Show in All
  // feed"). Gotham etc. are off by default so their blank cards don't clutter it.
  const hiddenAV = allFeedHiddenSet();
  if (hiddenAV.size) allItems = allItems.filter(item => !hiddenAV.has(item.type));

  // Filter by selected date if not "all"
  if (activeDate === 'calendar') {
    allItems = allItems.filter(item => calendarSelectedDates.has(item.dateStr));
  } else if (activeDate && activeDate !== 'all') {
    allItems = allItems.filter(item => item.dateStr === activeDate);
  }

  // Filter by neighborhood if not "all"
  if (activeNeighborhood !== 'all') {
    allItems = allItems.filter(item => getNeighborhood(item) === activeNeighborhood);
  }

  // Time filter
  const timeFilterAV = document.getElementById('time-filter')?.value;
  if (timeFilterAV && timeFilterAV !== 'any') {
    allItems = allItems.filter(item => !item.time24 || item.time24 <= timeFilterAV);
  }
  const tfMinAV = window._timeFilterMin;
  if (tfMinAV) {
    allItems = allItems.filter(item => !item.time24 || item.time24 >= tfMinAV);
  }

  // Comedian filter
  if (activeComedianFilter) {
    const filterLower = activeComedianFilter.toLowerCase();
    allItems = allItems.filter(item => {
      const comedians = item.show.comedians || [];
      if (comedians.some(c => c.toLowerCase() === filterLower)) return true;
      // Big Shows: check performers field
      if (item.show.performers && item.show.performers.toLowerCase().includes(filterLower)) return true;
      return false;
    });
  }

  // Free-text search across comedians, show names, and venues
  if (activeSearchQuery) {
    allItems = allItems.filter(item => showMatchesSearch(item.show, VENUE_LABEL_BY_TYPE[item.type] || ''));
  }

  // Hide past shows (2+ hours ago)
  allItems = allItems.filter(item => !isShowPast(item.dateStr, item.show.time));

  // Apply sold-out filter (hide / only / all)
  allItems = allItems.filter(item => {
    const soldOut = item.type === 'cellar' ? isShowSoldOut(item.dateStr, item.show.time) : !!item.show.soldout;
    return !shouldHideShow(soldOut);
  });

  // Sort — by faves if dropdown selected, otherwise by date+time
  const sortValAV = document.getElementById('sort-select')?.value || 'none';
  if (sortValAV === 'faves') {
    // Score each item by fave count
    allItems.forEach(item => {
      const comedians = item.show.comedians || [];
      let faves = 0, skips = 0;
      for (const name of comedians) {
        if (isFav(name) || isLike(name)) faves++;
        else if (isSkip(name)) skips++;
      }
      item.faveCount = faves;
      item.score = (faves * 2) - skips;
    });
    allItems.sort((a, b) => b.score - a.score || b.faveCount - a.faveCount || a.dateStr.localeCompare(b.dateStr) || a.time24.localeCompare(b.time24));
  } else {
    allItems.sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.time24.localeCompare(b.time24));
  }

  let html = '';
  // Onboarding banner — commented out for now (revisit later)
  // if (!hasPrefsAV && !localStorage.getItem('onboard-dismissed')) {
  //   html += `<div class="onboard-banner"><p><strong>New here?</strong> Turn on "Ratings mode" to tap comedian names and mark favorites or skips. Or use "My Comedians" to set them all at once.</p><button class="onboard-btn" onclick="openModal()">Set Up</button><button class="onboard-dismiss" onclick="this.parentElement.remove(); localStorage.setItem('onboard-dismissed','1');">&times;</button></div>`;
  // }
  html += '<div class="schedule-view">';
  let lastDate = '';

  allItems.forEach(item => {
    try {
    if (item.dateStr !== lastDate) {
      const d = new Date(item.dateStr + 'T12:00:00');
      const dayLabel = getDayHeaderLabel(d);
      html += `<h2 class="schedule-day-header">${dayLabel}</h2>`;
      lastDate = item.dateStr;
    }

    if (item.type === 'cellar') {
      html += renderShowCard(item.show, hideSkips, false, item.dateStr);
    } else if (item.type === 'stand') {
      html += renderStandShowCard(item.show);
    } else if (item.type === 'gotham') {
      const show = item.show;
      html += `
        <div class="show-card">
          <div class="show-header">
            <div><span class="show-time">${formatTime(show.time)}</span></div>
            <span class="show-name">${show.title}</span>
            <span class="show-venue">Gotham</span>
          </div>
          <div class="show-footer">
            ${show.url ? `<a href="${show.url}" target="_blank" class="reserve-btn" onclick="trackReserve(this)">Tickets</a>` : '<span></span>'}
            <span class="fav-count"></span>
          </div>
        </div>`;
    } else if (item.type === 'nycc') {
      html += renderNYCCShowCard(item.show, hideSkips);
    } else if (item.type === 'standupny' || item.type === 'union-hall') {
      const src = item.type === 'standupny' ? 'standupny' : 'unionhall';
      const label = item.type === 'standupny' ? 'Stand Up NY' : 'Union Hall';
      html += renderPosterVenueCard(item.show, label, src, hideSkips);
    } else {
      const evt = item.show;
      const evtSoldOut = !!evt.soldout;
      if (shouldHideShow(evtSoldOut)) return;
      // Build performer list for comedian chips — use performers string or fall back to title
      const evtPerformers = evt.performers
        ? evt.performers.split(',').map(p => p.split(' - ')[0].trim()).filter(Boolean)
        : [evt.title];
      // Seed performerImages into comedianPhotos so renderComedianChips can find them
      if (evt.performerImages) {
        Object.entries(evt.performerImages).forEach(([name, url]) => {
          if (!comedianPhotos[name]) comedianPhotos[name] = url;
        });
      }
      const hideSkipsBig = document.getElementById('hide-skips')?.checked;
      const evtChips = renderComedianChips(evtPerformers, hideSkipsBig, 'big');
      const cardClass = 'show-card' + (evtSoldOut ? ' sold-out' : '');
      const links = evt.ticketLinks || (evt.url ? [{ source: evt.source || 'tickets', url: evt.url }] : []);
      const preferred = links.find(l => l.source === 'seatgeek') || links[0];
      const ticketUrl = venueTicketUrl(evt.venue) || preferred?.url || evt.url;
      html += `
        <div class="${cardClass}" data-venue-source="big">
          <div class="show-header">
            <div><span class="show-time">${formatTime(evt.time)}</span></div>
            <span class="show-name">${evt.title}</span>
            <span class="show-venue">${cleanVenueName(evt.venue) || ''}</span>
          </div>
          <div class="show-lineup">${evtChips}</div>
          <div class="show-footer">
            ${ticketUrl ? `<a href="${ticketUrl}" target="_blank" class="reserve-btn${evtSoldOut ? ' sold-out-btn' : ''}" onclick="trackReserve(this)">${evtSoldOut ? 'Sold Out' : 'Tickets'}</a>` : '<span></span>'}
            ${evtSoldOut ? hideSoldOutToggle(evtSoldOut) : '<span class="fav-count"></span>'}
          </div>
        </div>`;
    }
    } catch (e) { console.error('renderAllVenues card error:', e, item); }
  });

  html += '</div>';
  container.innerHTML = html;
}

function getNeighborhood(item) {
  if (item.type === 'cellar' || item.type === 'stand') return 'downtown';
  if (item.type === 'gotham') return 'midtown';
  if (item.type === 'standupny') return 'uptown'; // Upper West Side
  if (item.type === 'union-hall') return 'brooklyn'; // Park Slope
  if (item.type === 'nycc') return 'downtown'; // E 24th St / Gramercy
  const venue = (item.show.venue || '').toLowerCase();
  if (venue.includes('beacon') || venue.includes('apollo')) return 'uptown';
  if (venue.includes('gramercy theatre') || venue.includes('irving plaza')) return 'downtown';
  if (venue.includes('ny comedy club') || venue.includes('new york comedy club')) return 'downtown';
  // Default: Big Shows Midtown (MSG, Radio City, Town Hall, Sony Hall, City Winery, Gotham)
  return 'midtown';
}

function renderAllVenuesSourceFilter() {
  // Neighborhood (Downtown/Midtown/Uptown) now lives in the Filters dropdown
  // (#neighborhood-filter); see renderShows() for its show/hide + value sync.
  const container = document.getElementById('venue-filters');
  if (container) container.innerHTML = '';
}

function setNeighborhood(nb) {
  activeNeighborhood = nb;
  updateResetBtn();
  renderShows();
}

// ---- Responsive toolbar: keep it to <=3 rows. When the controls would spill
//      onto a 4th row, roll the secondary ones (Big Pics, sold-out, Sort) into
//      the Filters dropdown; the search + Filters buttons always stay visible. ----
const TOOLBAR_COLLAPSIBLE = ['big-pics-toggle', 'soldout-filter', 'sort-select'];

function _toolbarRowCount() {
  const rg = document.getElementById('toolbar-right-group');
  const items = [
    document.getElementById('open-settings'),
    document.getElementById('quick-mode-label'),
    ...(rg ? Array.from(rg.children) : []),
  ].filter(el => el && el.getClientRects().length);
  if (!items.length) return 1;
  // align-items:center means same-row items share a center; bucket centers ~rows.
  const centers = items
    .map(el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; })
    .sort((a, b) => a - b);
  let rows = 0, last = -1e9;
  for (const c of centers) { if (c - last > 18) { rows++; last = c; } }
  return rows || 1;
}

function reflowToolbar() {
  try {
    const rg = document.getElementById('toolbar-right-group');
    const fi = document.getElementById('filters-inline');
    const searchBtn = document.getElementById('search-btn');
    const filtersBtn = document.getElementById('filters-toggle');
    if (!rg || !fi || !searchBtn) return;
    const nodes = TOOLBAR_COLLAPSIBLE.map(id => document.getElementById(id)).filter(Boolean);
    if (!nodes.length) return;
    // 1) Expand: secondary controls back in the toolbar, in order, before search.
    nodes.forEach(n => { rg.insertBefore(n, searchBtn); n.classList.remove('rolled-up'); });
    // 2) Measure the expanded layout (sync read, no paint between moves -> no flicker).
    if (_toolbarRowCount() > 3) {
      // 3) Roll them into the Filters dropdown, preserving order at its front.
      const ref = fi.firstChild;
      nodes.forEach(n => { fi.insertBefore(n, ref); n.classList.add('rolled-up'); });
      filtersBtn?.classList.add('has-rolled-up');
    } else {
      filtersBtn?.classList.remove('has-rolled-up');
    }
  } catch (e) { /* on any measurement error, leave the toolbar untouched */ }
}
window.reflowToolbar = reflowToolbar;

let activeBigVenue = 'all';

function renderBigShowVenueFilters() {
  const container = document.getElementById('venue-filters');
  if (!container) return;
  if (activeSource !== 'big-shows') return;
  const venueSet = [...bigShows.map(e => cleanVenueName(e.venue)), ...gothamShows.map(() => 'Gotham Comedy Club')].filter(Boolean);
  const venueCounts = {};
  venueSet.forEach(v => { venueCounts[v] = (venueCounts[v] || 0) + 1; });
  const venues = [...new Set(venueSet)].sort((a, b) => venueCounts[b] - venueCounts[a] || a.localeCompare(b));
  const allVenues = ['all', ...venues];
  container.innerHTML = allVenues.map(v => {
    const label = v === 'all' ? 'All Venues' : v;
    const cls = v === activeBigVenue ? 'venue-btn active' : 'venue-btn';
    return `<button class="${cls}" onclick="setBigVenue('${v.replace(/'/g, "\\'")}')">${label}</button>`;
  }).join('');
}

function setBigVenue(v) {
  activeBigVenue = v;
  updateResetBtn();
  renderShows();
}

function renderBigShows(container) {
  container.classList.remove('picture-mode');
  renderBigShowVenueFilters();

  if (bigShows.length === 0) {
    container.innerHTML = '<div class="no-shows">Loading big shows...</div>';
    return;
  }

  // Filter by selected date and venue
  let filtered = activeDate === 'all' || activeDate === 'calendar'
    ? (activeDate === 'calendar' ? bigShows.filter(e => calendarSelectedDates.has(e.date)) : bigShows)
    : bigShows.filter(e => e.date === activeDate);
  if (activeBigVenue !== 'all') {
    filtered = filtered.filter(e => cleanVenueName(e.venue) === activeBigVenue);
  }
  filtered = filtered.filter(e => !isShowPast(e.date, e.time));
  filtered = filtered.filter(e => showMatchesSearch(e, 'Big Show'));

  // Store SeatGeek performer images in global map
  filtered.forEach(evt => {
    if (evt.performerImages) {
      Object.entries(evt.performerImages).forEach(([name, url]) => {
        if (!comedianPhotos[name]) comedianPhotos[name] = url;
      });
    }
  });

  // Clean venue names before grouping
  filtered.forEach(evt => { evt.venue = cleanVenueName(evt.venue); });

  // Group by primary performer name — handles tour name variations, rescheduled suffixes, age tags
  const byPerformer = {};
  filtered.forEach(evt => {
    // Use first performer name as grouping key (strips tour names, "- Full Name" suffixes, etc.)
    const firstPerformer = (evt.performers || '').split(',')[0].trim().split(' - ')[0].trim();
    const cleanTitle = (evt.title || 'Unknown').replace(/\s*\(Rescheduled.*?\)/i, '').replace(/\s*\(Postponed.*?\)/i, '').replace(/\s*\(\d+\+\)/i, '').trim();
    let key = (firstPerformer || cleanTitle).toLowerCase();
    // Fuzzy merge: if no performer and title-based key doesn't match an existing group,
    // check if an existing group's performer words match the start of this title
    // Handles spelling variations like SG "Ruslan Bely" vs TM "RUSLAN BELIY STAND UP SHOW"
    if (!firstPerformer && !byPerformer[key]) {
      const titleWords = key.replace(/[^a-z\s]/g, '').trim().split(/\s+/);
      for (const [existingKey, existingData] of Object.entries(byPerformer)) {
        const perfWords = (existingData.performers || existingKey).toLowerCase().replace(/[^a-z\s]/g, '').trim().split(/\s+/).filter(w => w.length >= 3);
        if (perfWords.length < 2) continue;
        const titleStart = titleWords.slice(0, perfWords.length + 2);
        const allMatch = perfWords.every(w => titleStart.some(tw => {
          if (tw === w) return true;
          const min = Math.min(tw.length, w.length);
          let shared = 0; for (let i = 0; i < min; i++) { if (tw[i] === w[i]) shared++; }
          return shared >= 3 && shared >= min - 1;
        }));
        if (allMatch) {
          key = existingKey;
          break;
        }
      }
    }
    // Pick best display title: prefer descriptive show names over redundant "Name - Name" patterns
    const titleScore = (t) => {
      const lower = t.toLowerCase();
      // Penalize "Name - Name" redundancy (e.g. "Modi - Modi Rosenfeld")
      if (/ - /.test(t) && lower.includes(firstPerformer.toLowerCase())) return 0;
      // Prefer titles with tour/show names (colon = "Name: Tour Name")
      if (/: /.test(t)) return 3;
      // Prefer titles with "with" (e.g. "Garden of Laughs with Ronny Chieng")
      if (/\bwith\b/i.test(t)) return 2;
      return 1;
    };
    if (!byPerformer[key]) {
      byPerformer[key] = { events: [], venue: evt.venue, performers: evt.performers, performerImages: evt.performerImages, displayTitle: cleanTitle };
    } else if (titleScore(cleanTitle) > titleScore(byPerformer[key].displayTitle)) {
      byPerformer[key].displayTitle = cleanTitle;
    }
    // Merge performerImages from all sources
    if (evt.performerImages) {
      Object.entries(evt.performerImages).forEach(([n, url]) => {
        if (!byPerformer[key].performerImages) byPerformer[key].performerImages = {};
        if (!byPerformer[key].performerImages[n]) byPerformer[key].performerImages[n] = url;
      });
    }
    byPerformer[key].events.push(evt);
  });

  // Sort groups by earliest show date
  const sortedGroups = Object.entries(byPerformer).sort((a, b) => {
    const aMin = a[1].events.reduce((m, e) => e.date < m ? e.date : m, '9999');
    const bMin = b[1].events.reduce((m, e) => e.date < m ? e.date : m, '9999');
    return aMin.localeCompare(bMin);
  });

  let html = '<div class="big-shows-section">';

  sortedGroups.forEach(([groupKey, data]) => {
    try {
    const title = data.displayTitle;
    const firstEvt = data.events[0];
    // Performer photo
    let photoUrl = '';
    if (data.performerImages) {
      // Find first non-bad performer image
      for (const url of Object.values(data.performerImages)) {
        if (url && !isBadPhotoUrl(url)) { photoUrl = url; break; }
      }
    }
    if (!photoUrl) {
      photoUrl = getPhotoForVenue(title, 'cellar') || localPhotoPath(title) || '';
      if (!photoUrl && data.performers) {
        for (const p of data.performers.split(', ')) {
          photoUrl = getPhotoForVenue(p, 'cellar') || localPhotoPath(p) || '';
          if (photoUrl) break;
        }
      }
    }
    const lookupName = data.performers ? data.performers.split(', ')[0] : title;
    if (!photoUrl && photoLookupCache[lookupName] && !isBadPhotoUrl(photoLookupCache[lookupName])) photoUrl = photoLookupCache[lookupName];
    if (!photoUrl && photoLookupCache[title] && !isBadPhotoUrl(photoLookupCache[title])) photoUrl = photoLookupCache[title];
    // Last resort: use event-level image (TM promotional poster)
    if (!photoUrl && data.events) {
      for (const evt of data.events) {
        if (evt.eventImage && !isBadPhotoUrl(evt.eventImage)) { photoUrl = evt.eventImage; break; }
      }
    }
    const needsLookup = !photoUrl;
    const photoId = needsLookup ? `photo-lookup-${title.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    const photoHtml = photoUrl
      ? `<img src="${photoUrl}" alt="${title}" class="big-show-photo" style="cursor:zoom-in" onerror="this.style.display='none'" onclick="event.stopPropagation(); if(this.src)_dirOpenPhoto(this.src, this.alt)">`
      : `<img id="${photoId}" alt="${title}" class="big-show-photo" style="display:none;cursor:zoom-in" onerror="this.style.display='none'" onclick="event.stopPropagation(); if(this.src)_dirOpenPhoto(this.src, this.alt)" data-lookup-name="${lookupName.replace(/"/g, '&quot;')}" data-lookup-title="${title.replace(/"/g, '&quot;')}">`;

    // Date boxes — sorted by date, deduplicated by date+time (merges SG/TM duplicates)
    // Also drop time-less entries when another entry on the same date has a time
    const datesWithTime = new Set(data.events.filter(e => e.time).map(e => e.date));
    const seen = new Set();
    const sortedEvents = data.events
      .filter(evt => evt.time || !datesWithTime.has(evt.date))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''))
      .filter(evt => {
        const key = evt.date + '|' + (evt.time || '');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    // Apply sold-out filter (hide / only / all)
    const visibleEvents = sortedEvents.filter(evt => !shouldHideShow(!!evt.soldout));
    if (visibleEvents.length === 0) return;
    const allSoldOut = visibleEvents.every(evt => evt.soldout);
    // Subtle price for the card's top-right corner. Big Shows keep their price
    // even when club-show prices are toggled off. Uses the lowest across dates.
    const bigPrices = visibleEvents
      .map(e => parseFloat(String(e.price || '').replace(/[^\d.]/g, '')))
      .filter(n => isFinite(n) && n > 0);
    const bigMinPrice = bigPrices.length ? Math.min(...bigPrices) : null;
    const bigPriceLabel = bigMinPrice == null ? ''
      : (Math.max(...bigPrices) > bigMinPrice ? `from $${Math.round(bigMinPrice)}` : `$${Math.round(bigMinPrice)}`);
    const dateBoxes = visibleEvents.map(evt => {
      const d = new Date(evt.date + 'T12:00:00');
      const shortDate = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const shortDay = d.toLocaleDateString('en-US', { weekday: 'short' });
      const timeStr = evt.time || '';
      const evtSoldOut = !!evt.soldout;
      const links = evt.ticketLinks || (evt.url ? [{ source: evt.source || 'tickets', url: evt.url }] : []);

      // Sold out: grey button with white text, no links
      if (evtSoldOut) {
        return `<div class="bdb-wrap"><span class="big-date-box sold-out"><span class="bdb-day">${shortDay} ${shortDate}</span><span class="bdb-time">${timeStr}</span><span class="bdb-sold-out">SOLD OUT</span></span></div>`;
      }

      const dateContent = `<span class="bdb-day">${shortDay} ${shortDate}</span><span class="bdb-time">${timeStr}</span>`;

      // TODO: Multi-source SG/TM badges — revisit later
      // if (links.length > 1) {
      //   const sourceButtons = links.map(l =>
      //     `<a href="${l.url}" target="_blank" class="bdb-source-link" title="${l.source === 'seatgeek' ? 'SeatGeek' : 'Ticketmaster'}" onclick="trackReserve(this)">${l.source === 'seatgeek' ? 'SG' : 'TM'}</a>`
      //   ).join('');
      //   return `<div class="bdb-wrap"><a href="${links[0].url}" target="_blank" class="big-date-box" onclick="trackReserve(this)">${dateContent}</a><span class="bdb-sources">${sourceButtons}</span></div>`;
      // }

      // Single link per date box (uses first available source)
      const singleUrl = venueTicketUrl(data.venue) || links[0]?.url || evt.url;
      return singleUrl
        ? `<div class="bdb-wrap"><a href="${singleUrl}" target="_blank" class="big-date-box" onclick="trackReserve(this)">${dateContent}</a></div>`
        : `<div class="bdb-wrap"><span class="big-date-box">${dateContent}</span></div>`;
    }).join('');

    html += `
      <div class="big-show-card${allSoldOut ? ' sold-out' : ''}">
        ${bigPriceLabel ? `<span class="big-show-price">${bigPriceLabel}</span>` : ''}
        <div class="big-show-info">
          ${photoHtml}
          <div class="big-show-details">
            <div class="big-show-title" onclick="showTitlePopup(this)" title="${title.replace(/"/g, '&quot;')}">${title}</div>
            <div class="big-show-venue">${cleanVenueName(data.venue)}</div>
            <div class="big-date-boxes">${dateBoxes}</div>
          </div>
        </div>
      </div>`;
    } catch (e) { console.error('renderBigShows card error:', e, title); }
  });

  html += '</div>';
  container.innerHTML = html;
  renderBottomTabs();

  // Auto-resolve missing photos via server-side scrape
  container.querySelectorAll('img[data-lookup-name]').forEach(img => {
    const name = img.dataset.lookupName;
    const title = img.dataset.lookupTitle;
    autoResolvePhoto(name, img);
    if (name !== title) autoResolvePhoto(title, img);
  });
}

function renderVenueFilters(shows) {
  const container = document.getElementById('venue-filters');
  if (!container) return;
  if (activeSource !== 'cellar') { container.innerHTML = ''; return; }
  if (!shows || shows.length === 0) { container.innerHTML = ''; return; }

  // Always show the 3 main venues
  const mainVenues = ['all', 'MacDougal Street', 'Village Underground', 'Fat Black Pussycat'];
  container.innerHTML = mainVenues.map(v => {
    const label = v === 'all' ? 'All Venues' : v;
    const cls = v === activeVenue ? 'venue-btn active' : 'venue-btn';
    return `<button class="${cls}" onclick="setVenue('${v.replace(/'/g, "\\'")}')">${label}</button>`;
  }).join('');
}

function setVenue(v) {
  activeVenue = v;
  updateResetBtn();
  renderShows();
}

function renderBottomTabs() {

  let nav = document.getElementById('bottom-tabs');
  if (!nav) {
    nav = document.createElement('nav');
    nav.id = 'bottom-tabs';
    nav.className = 'day-tabs bottom-tabs';
    document.querySelector('.shows-container').after(nav);
  }
  nav.innerHTML = '';
  // Full Schedule first
  const allTab = document.createElement('button');
  allTab.className = 'day-tab' + (activeDate === 'all' ? ' active' : '');
  allTab.innerHTML = `<span class="tab-day">Full</span><span class="tab-date">Schedule</span>`;
  allTab.addEventListener('click', () => jumpToDay('all'));
  nav.appendChild(allTab);

  if (activeSource === 'the-stand') {
    const standDates = [...new Set(standShows.map(s => s.date))].sort();
    standDates.forEach(dateStr => {
      const d = new Date(dateStr + 'T12:00:00');
      const tab = document.createElement('button');
      tab.className = 'day-tab' + (dateStr === activeDate ? ' active' : '');
      tab.innerHTML = `
        <span class="tab-day">${getDayName(d)}</span>
        <span class="tab-date">${getDateLabel(d)}</span>
      `;
      tab.addEventListener('click', () => jumpToDay(dateStr));
      nav.appendChild(tab);
    });
    return;
  }

  if (activeSource === 'big-shows') {
    const bigDates = [...new Set(bigShows.map(e => e.date))].sort();
    bigDates.forEach(dateStr => {
      const d = new Date(dateStr + 'T12:00:00');
      const tab = document.createElement('button');
      tab.className = 'day-tab' + (dateStr === activeDate ? ' active' : '');
      tab.innerHTML = `<span class="tab-day">${getDayName(d)}</span><span class="tab-date">${getDateLabel(d)}</span>`;
      tab.addEventListener('click', () => jumpToDay(dateStr));
      nav.appendChild(tab);
    });
    return;
  }

  dates.forEach(d => {
    const dateStr = formatDateParam(d);
    const shows = allData[dateStr];
    const hasCellar = shows && shows.length > 0;
    let noLineup;
    if (activeSource === 'all') {
      noLineup = !hasCellar && !standShows.some(s => s.date === dateStr) && !nyccShows.some(s => s.date === dateStr) && !gothamShows.some(s => s.date === dateStr) && !(typeof standupnyShows !== 'undefined' && standupnyShows.some(s => s.date === dateStr)) && !(typeof unionhallShows !== 'undefined' && unionhallShows.some(s => s.date === dateStr)) && !bigShows.some(e => e.date === dateStr);
    } else {
      noLineup = !hasCellar;
    }
    const tab = document.createElement('button');
    tab.className = 'day-tab' + (dateStr === activeDate ? ' active' : '') + (noLineup ? ' no-lineup' : '');
    tab.innerHTML = `
      <span class="tab-day">${getDayName(d)}</span>
      <span class="tab-date">${getDateLabel(d)}</span>
    `;
    tab.addEventListener('click', () => jumpToDay(dateStr));
    nav.appendChild(tab);
  });
}

// Click a comedian chip
function handleComedianClick(el) {
  // Find the comedian element (might have clicked a child)
  const comedianEl = el.dataset.name ? el : el.closest('[data-name]');
  if (!comedianEl) return;
  const name = comedianEl.dataset.name;
  const quickMode = document.getElementById('quick-mode')?.checked;

  // Quick fav/skip mode: cycle
  if (quickMode) {
    cycleComedian(name);
    renderTabs();
    renderShows();
    return;
  }

  // Default: expand bio panel
  const container = el.closest('.show-lineup') || el.parentElement;
  const existing = container.querySelector(`.comedian-expanded[data-for="${name}"]`);

  if (existing) {
    existing.remove();
    return;
  }
  container.querySelectorAll('.comedian-expanded').forEach(e => e.remove());

  // Determine venue source from show card context
  const showCard = el.closest('.show-card');
  let panelVenueSource = 'cellar'; // default
  // Check data attribute first (most reliable)
  if (showCard?.dataset?.venueSource) {
    panelVenueSource = showCard.dataset.venueSource;
  } else if (activeSource === 'the-stand') {
    panelVenueSource = 'stand';
  } else if (activeSource === 'all' && showCard) {
    const venueEl = showCard.querySelector('.show-venue');
    const showNameEl = showCard.querySelector('.show-name');
    const venueText = venueEl?.textContent?.toLowerCase() || '';
    const showName = showNameEl?.textContent?.toLowerCase() || '';
    if (venueText.includes('stand') || showName.includes('stand')) panelVenueSource = 'stand';
    else if (venueText.includes('gotham')) panelVenueSource = 'gotham';
    else if (venueText.includes('comedy club')) panelVenueSource = 'nycc';
  }

  const fullBio = getBioForVenue(name, panelVenueSource);
  const photo = getPhotoForVenue(name, panelVenueSource);
  const prefs = loadPrefs();
  const isFavd = prefs.faves.includes(name);
  const isSkipd = prefs.skips.includes(name);
  const isLiked = prefs.likes.includes(name);
  const isNeutral = !isFavd && !isSkipd && !isLiked;
  const esc = name.replace(/'/g, "\\'");
  const alerted = isAlerted(name);

  const dbEntry = comedianDB.find(c => c.name === name);
  const dbPhoto = photo; // already venue-aware via getPhotoForVenue
  // Format venue names: exclude current source AND only show venues we actively have data for
  const venueNameMap = {
    'the_stand': 'The Stand',
    'comedy_cellar': 'Comedy Cellar',
    'nycc': 'NY Comedy Club',
    'ny_comedy_club': 'NY Comedy Club',
  };
  // Only show "Also at" if comedian has a live upcoming show at that venue
  const standComedianNames = new Set();
  standShows.forEach(show => show.comedians.forEach(n => standComedianNames.add(n)));
  const cellarComedianNames = new Set();
  Object.values(allData).forEach(dayShows => { if (dayShows) dayShows.forEach(show => show.comedians.forEach(n => cellarComedianNames.add(n))); });
  const liveVenueCheck = {
    'comedy_cellar': (n) => cellarComedianNames.has(n),
    'the_stand': (n) => standComedianNames.has(n),
  };
  // Exclude the venue the user is currently browsing — no "Also at: Comedy Cellar" on the Cellar tab
  const excludeVenues = new Set();
  if (activeSource === 'cellar') excludeVenues.add('comedy_cellar');
  else if (activeSource === 'the-stand') excludeVenues.add('the_stand');
  else if (activeSource === 'all') {
    // In "All Venues" mode, exclude any venue the comedian actually appears in
    if (cellarComedianNames.has(name)) excludeVenues.add('comedy_cellar');
    if (standComedianNames.has(name)) excludeVenues.add('the_stand');
  }
  const venues = dbEntry?.venues
    ?.filter(v => !excludeVenues.has(v) && liveVenueCheck[v]?.(name))
    ?.map(v => venueNameMap[v] || v.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()))
    ?.join(', ') || '';

  const panel = document.createElement('div');
  panel.className = 'comedian-expanded open';
  panel.dataset.for = name;
  panel.dataset.venueSource = panelVenueSource;
  if (fullBio) panel.dataset.fullBio = fullBio;
  panel.innerHTML = `
    ${dbPhoto ? `<img src="${dbPhoto}" alt="${name}" class="exp-photo" onclick="event.stopPropagation();_panelOpenPhoto(this)">` : ''}
    <div class="exp-info">
      <div class="exp-name">${name}</div>
      ${fullBio ? (() => {
        const longMode = document.getElementById('expand-long-bios')?.checked;
        const MAX = 300;
        if (longMode || fullBio.length <= MAX) return `<div class="exp-tagline">${fullBio}</div>`;
        const truncated = fullBio.substring(0, MAX).replace(/\s+\S*$/, '') + '...';
        return `<div class="exp-tagline exp-bio-truncated">${truncated} <a href="#" class="bio-more-link" onclick="event.preventDefault();expandBioInPanel(this);" style="color:var(--text-dim);font-weight:500;">more</a></div>`;
      })() : ''}
      ${venues ? `<div style="font-size:11px;color:var(--text-dim);margin-top:4px;">Also at: ${venues}</div>` : ''}
      <div class="exp-actions">
        <button class="exp-btn ${isFavd ? 'is-fav' : ''}" onclick="setPref('${esc}','${isFavd ? 'neutral' : 'fav'}')">
          ${isFavd ? `${ICON.starFilled} Favorited` : `${ICON.starOutline} Favorite`}
        </button>
        <button class="exp-btn ${isNeutral ? 'is-neutral' : ''}" onclick="setPref('${esc}','neutral')">
          ${isNeutral ? '● Neutral' : '○ Neutral'}
        </button>
        <button class="exp-btn ${isSkipd ? 'is-skip' : ''}" onclick="setPref('${esc}','${isSkipd ? 'neutral' : 'skip'}')">
          ${isSkipd ? `${ICON.x} Skipped` : `${ICON.minus} Skip`}
        </button>
        <button class="exp-btn" onclick="filterByComedian('${esc}')">
          ${ICON.search} Filter shows
        </button>
        <button class="exp-btn exp-btn-bell ${alerted ? 'is-alert' : ''}" onclick="toggleAlertBtn('${esc}', this)" title="${alerted ? 'Turn off email alerts' : 'Email me when this comedian is booked'}" aria-label="Notify me">
          ${ICON.bell}
        </button>
      </div>
    </div>
  `;
  // Append at end of lineup (before reserve/footer), not after clicked card
  container.appendChild(panel);
}

function expandBioInPanel(link) {
  const panel = link.closest('.comedian-expanded');
  if (!panel) return;
  const tagline = panel.querySelector('.exp-tagline');
  if (tagline && panel.dataset.fullBio) {
    tagline.textContent = panel.dataset.fullBio;
    tagline.classList.remove('exp-bio-truncated');
  }
}

function toggleAlertBtn(name, btn) {
  // Prompt for email on first alert if not set
  if (!isAlerted(name) && !getAlertEmail()) {
    const email = prompt('Enter your email to get notified when this comedian is in an upcoming lineup:');
    if (!email || !email.includes('@')) return;
    setAlertEmail(email.trim());
  }
  toggleAlert(name);
  const alerted = isAlerted(name);
  btn.classList.toggle('is-alert', alerted);
  btn.title = alerted ? 'Turn off email alerts' : 'Email me when this comedian is booked';
}

// Global filter state for comedian filtering
let activeComedianFilter = null;
// Free-text search across comedians, show names, and venues (set from the toolbar search popup)
let activeSearchQuery = '';

function filterByComedian(name) {
  if (activeComedianFilter === name) {
    // Toggle off — clear filter
    activeComedianFilter = null;
  } else {
    activeComedianFilter = name;
    activeSearchQuery = ''; // exact-comedian filter and free-text search are mutually exclusive
  }
  // Collapse expanded panel
  document.querySelectorAll('.expanded-panel').forEach(p => p.remove());
  renderShows();
  scrollToTop();
}

function setSearchQuery(q) {
  activeSearchQuery = (q || '').toLowerCase().trim();
  activeComedianFilter = null;
  document.querySelectorAll('.expanded-panel').forEach(p => p.remove());
  renderShows();
  scrollToTop();
}

function clearSearch() {
  activeSearchQuery = '';
  renderShows();
}

// True if a show matches the active free-text search. venueLabel is the human venue
// name for the show's source so queries like "cellar" or "gotham" match.
function showMatchesSearch(show, venueLabel) {
  if (!activeSearchQuery) return true;
  if (!show) return false;
  const parts = [venueLabel];
  if (show.comedians) parts.push(...show.comedians);
  if (show.title) parts.push(show.title);
  if (show.venue) parts.push(show.venue);
  if (show.room) parts.push(show.room);
  if (show.performers) parts.push(show.performers);
  if (show.description) parts.push(show.description);
  return parts.filter(Boolean).join(' | ').toLowerCase().includes(activeSearchQuery);
}

const VENUE_LABEL_BY_TYPE = { cellar: 'Comedy Cellar', stand: 'The Stand', gotham: 'Gotham Comedy Club', standupny: 'Stand Up NY', 'union-hall': 'Union Hall', big: 'Big Show', nycc: 'NY Comedy Club' };

function setPref(name, type) {
  const prefs = loadPrefs();
  prefs.faves = prefs.faves.filter(n => n !== name);
  prefs.skips = prefs.skips.filter(n => n !== name);
  prefs.likes = prefs.likes.filter(n => n !== name);
  if (type === 'fav') prefs.faves.push(name);
  else if (type === 'like') prefs.likes.push(name);
  else if (type === 'skip') prefs.skips.push(name);
  // 'neutral' = just remove from all (already done above)
  savePrefs(prefs);
  renderTabs();
  renderShows();
}

// ---- Comedian Directory (archive + alert browse) ----
window._dirSearch = window._dirSearch || '';
window._dirOnlyFaves = window._dirOnlyFaves || false;
window._dirOnlyLive = window._dirOnlyLive || false;
window._dirAlphaMode = window._dirAlphaMode || false;
window._dirShowCount = window._dirShowCount || 60;

// Hide-empty filter: previously hid ~124 orphans with no venue/bio/photo,
// but per user feedback (2026-05-18) these include real emerging comedians
// with blank venue profiles. Now we keep everyone — user audits junk
// entries via data/comedian-review.csv and deletes manually.
//
// Entries flagged not_a_person:true (set manually) ARE hidden — escape
// hatch for clearly non-person entries like event titles.
function _dirIsEmpty(c) {
  return !!c.not_a_person;
}

function _dirLiveSet() {
  const live = new Set();
  Object.values(allData).forEach(day => { if (day) day.forEach(s => s.comedians.forEach(n => live.add(n))); });
  standShows.forEach(s => s.comedians.forEach(n => live.add(n)));
  if (typeof gothamShows !== 'undefined') gothamShows.forEach(s => (s.comedians || []).forEach(n => live.add(n)));
  if (typeof bigShows !== 'undefined') bigShows.forEach(e => {
    if (e.title) live.add(e.title.trim());
    if (e.performers) e.performers.split(/,\s*/).forEach(n => { if (n.trim()) live.add(n.trim()); });
  });
  return live;
}

// Section bucketing for the comedian directory.
// One divider per tier (fav / live / alpha) — NOT per letter. The letter is shown inside
// the sticky header via a span that gets updated by _dirUpdateStickyLetters as you scroll.
// Faves header has no letter slot per Jacob's spec.
function _dirSectionFor(c, prefs, liveSet) {
  if (window._dirAlphaMode) {
    return { key: 'alpha', label: '<span class="dir-letter" data-tier="alpha">A</span>' };
  }
  if (prefs.faves.includes(c.name)) return { key: 'fav', label: 'Your Favorites' };
  if (liveSet.has(c.name)) return { key: 'live', label: 'Booked This Week · <span class="dir-letter" data-tier="live">A</span>' };
  return { key: 'alpha', label: 'Alphabetical · <span class="dir-letter" data-tier="alpha">A</span>' };
}

// Tag each card with its tier + first-letter so the scroll listener can quickly find the
// topmost-visible card per tier and update the sticky header's letter slot.
function _dirTierFor(c, prefs, liveSet) {
  // Deceased + featured render in their own sections — give them dedicated tiers
  // so their sticky headers get a scrolling letter slot like the others.
  if (c.deceased) return 'rip';
  if (c.featured) return 'featured';
  if (window._dirAlphaMode) return 'alpha';
  if (prefs.faves.includes(c.name)) return 'fav';
  if (liveSet.has(c.name)) return 'live';
  return 'alpha';
}

function _dirLetterFor(c) {
  const ch = (c.name[0] || '#').toUpperCase();
  return /[A-Z]/.test(ch) ? ch : '#';
}

// Render a slice of cards with sticky section headers inserted at section boundaries.
// `prevSectionKey` lets the infinite-scroll path resume without duplicating a header.
function _dirCardsWithSections(slice, prefs, liveSet, prevSectionKey) {
  let last = prevSectionKey || null;
  let html = '';
  for (const c of slice) {
    const s = _dirSectionFor(c, prefs, liveSet);
    if (s.key !== last) {
      html += `<div class="dir-section-header" data-section="${s.key}">${s.label}</div>`;
      last = s.key;
    }
    html += _dirCardHTML(c, prefs, liveSet);
  }
  // Stash the last-emitted section so infinite scroll can pick up where this slice ended.
  window._dirLastSection = last;
  return html;
}

function renderComedianDirectory(container) {
  const prefs = loadPrefs();
  const liveSet = _dirLiveSet();
  const search = (window._dirSearch || '').toLowerCase().trim();
  const onlyFaves = window._dirOnlyFaves;
  const onlyLive = window._dirOnlyLive;
  const onlyFeatured = window._dirOnlyFeatured;
  const alphaOnly = window._dirAlphaMode;

  // Filter
  let list = (comedianDB || []).slice().filter(c => !_dirIsEmpty(c));
  if (search) list = list.filter(c => c.name.toLowerCase().includes(search));
  if (onlyFaves) list = list.filter(c => prefs.faves.includes(c.name));
  if (onlyLive) list = list.filter(c => liveSet.has(c.name));

  // Split deceased AND featured (touring legends) into their own sections
  const deceasedList = list.filter(c => c.deceased).sort((a, b) => a.name.localeCompare(b.name));
  const featuredList = list.filter(c => c.featured && !c.deceased).sort((a, b) => a.name.localeCompare(b.name));
  list = list.filter(c => !c.deceased && !c.featured);

  // "Jump-to-section" filter: isolate Touring Legends by emptying everything else
  // (the main living grid + the In Memoriam list) so only that section renders.
  if (onlyFeatured) { list = []; deceasedList.length = 0; }

  // Sort: faves first, then live, then alphabetical
  const alphaMode = !!window._dirAlphaMode;
  list.sort((a, b) => {
    if (!alphaMode) {
      const af = prefs.faves.includes(a.name) ? 0 : 1;
      const bf = prefs.faves.includes(b.name) ? 0 : 1;
      if (af !== bf) return af - bf;
      const al = liveSet.has(a.name) ? 0 : 1;
      const bl = liveSet.has(b.name) ? 0 : 1;
      if (al !== bl) return al - bl;
    }
    return a.name.localeCompare(b.name);
  });

  const total = list.length + deceasedList.length + featuredList.length;
  const livingShown = Math.min(window._dirShowCount, list.length);
  const visible = list.slice(0, livingShown);
  // Featured + RIP sections always visible — not gated on scrolling.
  const showFeatured = !onlyFaves && !onlyLive && featuredList.length > 0;
  const showRip = !onlyFaves && !onlyLive && deceasedList.length > 0;

  const scrollY = window.scrollY;

  container.innerHTML = `
    <div class="comedian-directory">
      <div class="dir-controls">
        <input type="text" id="dir-search" class="dir-search" placeholder="Search ${total} comedians..." value="${(window._dirSearch || '').replace(/"/g, '&quot;')}">
        <div class="dir-toggles">
          <label class="dir-toggle"><input type="checkbox" id="dir-only-faves" ${onlyFaves ? 'checked' : ''}><span>My faves only</span></label>
          <label class="dir-toggle"><input type="checkbox" id="dir-only-live" ${onlyLive ? 'checked' : ''}><span>Booked this week</span></label>
          <label class="dir-toggle"><input type="checkbox" id="dir-alpha-mode" ${alphaOnly ? 'checked' : ''}><span>Alphabetical</span></label>
          <label class="dir-toggle"><input type="checkbox" id="dir-only-featured" ${onlyFeatured ? 'checked' : ''}><span>Touring legends</span></label>
        </div>
        <div class="dir-count">${total === 0 ? 'No comedians match' : `${livingShown === list.length ? total : livingShown + ' of ' + total} comedian${total === 1 ? '' : 's'}`}</div>
      </div>
      <div class="dir-grid">
        ${_dirCardsWithSections(visible, prefs, liveSet)}
      </div>
      ${livingShown < list.length ? `<div id="dir-sentinel" class="dir-sentinel" aria-hidden="true"></div>` : ''}
      ${showFeatured ? `
        <div class="dir-featured-section">
          <h3 class="dir-featured-heading">Touring Legends · <span class="dir-letter" data-tier="featured">A</span></h3>
          <div class="dir-grid">
            ${featuredList.map(c => _dirCardHTML(c, prefs, liveSet)).join('')}
          </div>
        </div>
      ` : ''}
      ${showRip ? `
        <div class="dir-rip-section">
          <h3 class="dir-rip-heading">In Memoriam · <span class="dir-letter" data-tier="rip">A</span></h3>
          <div class="dir-grid">
            ${deceasedList.map(c => _dirCardHTML(c, prefs, liveSet)).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  `;

  // Restore scroll for in-place updates (e.g. after fave toggle)
  if (scrollY > 0) window.scrollTo(0, scrollY);

  // Track the height of .dir-controls so section headers can stick directly below it.
  // Without this, sticky letter dividers would slide *under* the controls bar.
  const ctrls = document.querySelector('.dir-controls');
  if (ctrls) {
    const setVar = () => document.documentElement.style.setProperty('--dir-ctrl-h', ctrls.offsetHeight + 'px');
    setVar();
    if (window._dirCtrlObserver) window._dirCtrlObserver.disconnect();
    window._dirCtrlObserver = new ResizeObserver(setVar);
    window._dirCtrlObserver.observe(ctrls);
  }

  // Wire controls
  const searchInput = document.getElementById('dir-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      window._dirSearch = e.target.value;
      window._dirShowCount = 60;
      _dirRerenderDebounced();
    });
    if (document.activeElement !== searchInput && search) {
      // keep focus if user was typing — but only if they're already focused; don't steal focus
    }
  }
  const onlyFavesCb = document.getElementById('dir-only-faves');
  if (onlyFavesCb) onlyFavesCb.addEventListener('change', (e) => {
    window._dirOnlyFaves = e.target.checked;
    window._dirShowCount = 60;
    renderShows();
  });
  const onlyLiveCb = document.getElementById('dir-only-live');
  if (onlyLiveCb) onlyLiveCb.addEventListener('change', (e) => {
    window._dirOnlyLive = e.target.checked;
    window._dirShowCount = 60;
    renderShows();
  });
  const onlyFeaturedCb = document.getElementById('dir-only-featured');
  if (onlyFeaturedCb) onlyFeaturedCb.addEventListener('change', (e) => {
    window._dirOnlyFeatured = e.target.checked;
    window._dirShowCount = 60;
    renderShows();
  });
  const alphaModeCb = document.getElementById('dir-alpha-mode');
  if (alphaModeCb) alphaModeCb.addEventListener('change', (e) => {
    window._dirAlphaMode = e.target.checked;
    window._dirShowCount = 60;
    renderShows();
  });
  _dirAttachInfiniteScroll();
  _dirAttachStickyLetterUpdater();
}

// Updates the letter span inside each sticky tier header so the visible header always shows
// the letter of the topmost card currently in that tier. Throttled via rAF; scan stops as
// soon as we've resolved a letter for every tier currently in the DOM.
function _dirUpdateStickyLetters() {
  const headers = document.querySelectorAll('.dir-section-header');
  if (!headers.length) return;
  const ctrls = document.querySelector('.dir-controls');
  const threshold = ctrls ? ctrls.getBoundingClientRect().bottom : 0;
  const headerH = headers[0].getBoundingClientRect().height || 0;
  // We want the letter of the first card whose top is below the sticky header — i.e., the
  // topmost not-yet-scrolled-past card. Threshold = bottom of controls + sticky header height.
  const cutoff = threshold + headerH;
  const cards = document.querySelectorAll('.dir-card');
  const currentByTier = {};
  for (const card of cards) {
    const tier = card.dataset.tier;
    if (!tier || currentByTier[tier]) continue;
    const rect = card.getBoundingClientRect();
    if (rect.bottom < cutoff) continue;
    currentByTier[tier] = card.dataset.letter || '';
  }
  document.querySelectorAll('.dir-letter[data-tier]').forEach(span => {
    const next = currentByTier[span.dataset.tier];
    if (next && span.textContent !== next) span.textContent = next;
  });
}

function _dirAttachStickyLetterUpdater() {
  if (window._dirStickyAttached) {
    _dirUpdateStickyLetters();
    return;
  }
  let queued = false;
  const handler = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; _dirUpdateStickyLetters(); });
  };
  window.addEventListener('scroll', handler, { passive: true });
  window.addEventListener('resize', handler, { passive: true });
  window._dirStickyAttached = true;
  _dirUpdateStickyLetters();
}

// Auto-load more comedian cards when the sentinel scrolls into view.
// Avoids a full renderShows() call to preserve scroll position.
function _dirAttachInfiniteScroll() {
  const sentinel = document.getElementById('dir-sentinel');
  if (!sentinel) return;
  if (window._dirObserver) window._dirObserver.disconnect();
  window._dirObserver = new IntersectionObserver((entries) => {
    if (!entries.some(e => e.isIntersecting)) return;
    const grid = document.querySelectorAll('.dir-grid')[0];
    if (!grid) return;
    const prefs = loadPrefs();
    const liveSet = _dirLiveSet();
    const search = (window._dirSearch || '').toLowerCase().trim();
    let list = (comedianDB || []).slice().filter(c => !_dirIsEmpty(c));
    if (search) list = list.filter(c => c.name.toLowerCase().includes(search));
    if (window._dirOnlyFaves) list = list.filter(c => prefs.faves.includes(c.name));
    if (window._dirOnlyLive) list = list.filter(c => liveSet.has(c.name));
    list = list.filter(c => !c.deceased && !c.featured);
    const alphaMode = !!window._dirAlphaMode;
    list.sort((a, b) => {
      if (!alphaMode) {
        const af = prefs.faves.includes(a.name) ? 0 : 1;
        const bf = prefs.faves.includes(b.name) ? 0 : 1;
        if (af !== bf) return af - bf;
        const al = liveSet.has(a.name) ? 0 : 1;
        const bl = liveSet.has(b.name) ? 0 : 1;
        if (al !== bl) return al - bl;
      }
      return a.name.localeCompare(b.name);
    });
    const prev = window._dirShowCount;
    const next = Math.min(prev + 60, list.length);
    if (next <= prev) return;
    const slice = list.slice(prev, next);
    grid.insertAdjacentHTML('beforeend', _dirCardsWithSections(slice, prefs, liveSet, window._dirLastSection));
    window._dirShowCount = next;
    const countEl = document.querySelector('.dir-count');
    const deceasedCount = (comedianDB || []).filter(c => c.deceased).length;
    const featuredCount = (comedianDB || []).filter(c => c.featured && !c.deceased).length;
    const total = list.length + deceasedCount + featuredCount;
    if (countEl) countEl.textContent = total === 0 ? 'No comedians match' : `${next === list.length ? total : next + ' of ' + total} comedian${total === 1 ? '' : 's'}`;
    if (next >= list.length) {
      window._dirObserver.disconnect();
      sentinel.remove();
    }
    _dirUpdateStickyLetters();
  }, { rootMargin: '600px 0px' });
  window._dirObserver.observe(sentinel);
}

let _dirSearchTimer = null;
function _dirRerenderDebounced() {
  clearTimeout(_dirSearchTimer);
  _dirSearchTimer = setTimeout(() => {
    const grid = document.querySelector('.dir-grid');
    const countEl = document.querySelector('.dir-count');
    const loadMore = document.getElementById('dir-load-more');
    if (!grid) { renderShows(); return; }
    const prefs = loadPrefs();
    const liveSet = _dirLiveSet();
    const search = (window._dirSearch || '').toLowerCase().trim();
    let list = (comedianDB || []).slice().filter(c => !_dirIsEmpty(c));
    if (search) list = list.filter(c => c.name.toLowerCase().includes(search));
    if (window._dirOnlyFaves) list = list.filter(c => prefs.faves.includes(c.name));
    if (window._dirOnlyLive) list = list.filter(c => liveSet.has(c.name));
    list = list.filter(c => !c.deceased && !c.featured); // RIP + Touring Legends sections are static between renders
    const alphaMode = !!window._dirAlphaMode;
    list.sort((a, b) => {
      if (!alphaMode) {
        const af = prefs.faves.includes(a.name) ? 0 : 1;
        const bf = prefs.faves.includes(b.name) ? 0 : 1;
        if (af !== bf) return af - bf;
        const al = liveSet.has(a.name) ? 0 : 1;
        const bl = liveSet.has(b.name) ? 0 : 1;
        if (al !== bl) return al - bl;
      }
      return a.name.localeCompare(b.name);
    });
    const livingShown = Math.min(window._dirShowCount, list.length);
    const visible = list.slice(0, livingShown);
    // Keep this update scoped to the LIVING grid (first .dir-grid). RIP grid is below.
    window._dirLastSection = null;
    grid.innerHTML = _dirCardsWithSections(visible, prefs, liveSet);
    const deceasedCount = (comedianDB || []).filter(c => c.deceased).length;
    const featuredCount = (comedianDB || []).filter(c => c.featured && !c.deceased).length;
    const total = list.length + deceasedCount + featuredCount;
    if (countEl) countEl.textContent = total === 0 ? 'No comedians match' : `${livingShown === list.length ? total : livingShown + ' of ' + total} comedian${total === 1 ? '' : 's'}`;
    // Re-attach infinite-scroll sentinel after a debounced filter change.
    let sentinel = document.getElementById('dir-sentinel');
    if (livingShown < list.length) {
      if (!sentinel) {
        sentinel = document.createElement('div');
        sentinel.id = 'dir-sentinel';
        sentinel.className = 'dir-sentinel';
        sentinel.setAttribute('aria-hidden', 'true');
        grid.parentNode.insertBefore(sentinel, grid.nextSibling);
      }
      _dirAttachInfiniteScroll();
    } else if (sentinel) {
      if (window._dirObserver) window._dirObserver.disconnect();
      sentinel.remove();
    }
    if (loadMore) {
      if (livingShown < list.length) {
        loadMore.textContent = `Show more (${list.length - livingShown} left)`;
        loadMore.style.display = '';
      } else {
        loadMore.style.display = 'none';
      }
    }
    _dirUpdateStickyLetters();
  }, 120);
}

function _dirCardHTML(c, prefs, liveSet) {
  const name = c.name;
  const esc = name.replace(/'/g, "\\'").replace(/"/g, '&quot;');
  const isFavd = prefs.faves.includes(name);
  const isSkipd = prefs.skips.includes(name);
  const alerted = (typeof isAlerted === 'function') ? isAlerted(name) : false;
  const isLive = liveSet.has(name);
  const isDeceased = !!c.deceased;
  // Photo: prefer prebaked local, then DB venue photos, then Wikipedia thumbnail
  let photo = (typeof getPhotoForVenue === 'function') ? getPhotoForVenue(name, '') : (c.photo_stand || c.photo_nycc || '');
  if (!photo && c.photo_wiki) photo = c.photo_wiki;
  const bio = (typeof getBioForVenue === 'function') ? getBioForVenue(name, '') : (c.bio || c.bio_wiki || '');
  // Three-stage bio: card-short (140) → paragraph (400) → full (entire stored bio).
  // - card-short to paragraph: click anywhere on the bio (whole div is the trigger)
  // - paragraph to full: click the "..." trigger at the end (only if there's more)
  // - any expanded state to card-short: click the paragraph text body
  const _bio = bio || '';
  const SHORT_LEN = 140;
  const MED_LEN = 400;
  const isLong = _bio.length > SHORT_LEN;
  const hasMore = _bio.length > MED_LEN;
  const bioShortText = isLong ? _bio.substring(0, SHORT_LEN).replace(/\s+\S*$/, '') : _bio;
  const bioMedText = hasMore ? _bio.substring(0, MED_LEN).replace(/\s+\S*$/, '') : _bio;
  const bioAttr = isLong ? _bio.replace(/"/g, '&quot;') : '';
  const bioShortAttr = isLong ? bioShortText.replace(/"/g, '&quot;') : '';
  const bioMedAttr = isLong ? bioMedText.replace(/"/g, '&quot;') : '';
  const tier = _dirTierFor(c, prefs, liveSet);
  const letter = _dirLetterFor(c);
  return `
    <div class="dir-card ${isFavd ? 'is-fav' : ''} ${isSkipd ? 'is-skip' : ''} ${isDeceased ? 'deceased' : ''} ${c.featured ? 'featured' : ''}" data-tier="${tier}" data-letter="${letter}">
      <div class="dir-card-photo"${photo ? ` data-dir-name="${name.replace(/"/g, '&quot;')}" data-dir-photo="${photo.replace(/"/g, '&quot;')}" onclick="_dirCardOpenPhoto(this)"` : ''}><div class="dir-photo-placeholder">${ICON.mic}</div>${photo ? `<img src="${photo}" alt="${name}" loading="lazy" onerror="this.style.display='none'">` : ''}</div>
      <div class="dir-card-body">
        <div class="dir-card-name">${name}${isLive ? ' <span class="dir-live-dot" title="Booked in upcoming lineup">●</span>' : ''}</div>
        ${bio ? (isLong
          ? `<div class="dir-card-bio truncated" data-full="${bioAttr}" data-short="${bioShortAttr}" data-medium="${bioMedAttr}" data-has-more="${hasMore ? '1' : '0'}" onclick="_dirBioClick(event, this)" title="Read more">${bioShortText}<span class="bio-more">…</span></div>`
          : `<div class="dir-card-bio">${bioShortText}</div>`) : ''}
        ${isDeceased ? '' : `<div class="dir-card-actions">
          <button class="dir-btn ${isFavd ? 'is-fav' : ''}" onclick="setPref('${esc}','${isFavd ? 'neutral' : 'fav'}')" title="${isFavd ? 'Remove favorite' : 'Favorite'}">${isFavd ? ICON.starFilled : ICON.starOutline}</button>
          <button class="dir-btn ${isSkipd ? 'is-skip' : ''}" onclick="setPref('${esc}','${isSkipd ? 'neutral' : 'skip'}')" title="${isSkipd ? 'Un-skip' : 'Skip'}">${isSkipd ? ICON.x : ICON.minus}</button>
          <button class="dir-btn ${alerted ? 'is-alert' : ''}" onclick="toggleAlertBtn('${esc}', this)" title="${alerted ? 'Turn off email alerts' : 'Email me when booked'}">${ICON.bell}</button>
        </div>`}
      </div>
    </div>
  `;
}

// Three-stage bio expand/collapse.
//
//   truncated (~140 chars + red "...")
//     -- click anywhere on bio --> expanded-medium
//   expanded-medium (~400 chars / one paragraph; trailing "..." if more available)
//     -- click "..." --> expanded-full
//     -- click text body --> truncated
//   expanded-full (entire stored bio, up to 2000 chars)
//     -- click anywhere --> truncated
//
// Single delegated onclick on the .dir-card-bio div routes based on (state, target).
// Bio text and ellipsis are rendered as innerHTML — children don't have their own handlers.
function _dirBioClick(e, el) {
  e.stopPropagation();
  const isMore = e.target && e.target.classList && e.target.classList.contains('bio-more');
  const medium = (el.dataset.medium || '').replace(/&quot;/g, '"');
  const full = (el.dataset.full || '').replace(/&quot;/g, '"');
  const short = (el.dataset.short || '').replace(/&quot;/g, '"');
  const hasMore = el.dataset.hasMore === '1';

  if (el.classList.contains('expanded-full')) {
    el.classList.remove('expanded-full');
    el.classList.add('truncated');
    el.innerHTML = `${short}<span class="bio-more">…</span>`;
    el.title = 'Read more';
    return;
  }
  if (el.classList.contains('expanded-medium')) {
    if (isMore && hasMore) {
      el.classList.remove('expanded-medium');
      el.classList.add('expanded-full');
      el.innerHTML = full;
      el.title = 'Click to collapse';
    } else {
      el.classList.remove('expanded-medium');
      el.classList.add('truncated');
      el.innerHTML = `${short}<span class="bio-more">…</span>`;
      el.title = 'Read more';
    }
    return;
  }
  // truncated → medium
  el.classList.remove('truncated');
  el.classList.add('expanded-medium');
  el.innerHTML = hasMore ? `${medium}<span class="bio-more">…</span>` : medium;
  el.title = hasMore ? 'Click "..." for full bio, or click text to collapse' : 'Click to collapse';
}
window._dirBioClick = _dirBioClick;

// ---- Photo lightbox, with gallery paging ----
// Opened from a comedian's expanded bio panel, a directory card, or a big-show
// poster. When the caller hands over a gallery — the rest of that show's lineup,
// or the directory grid — the overlay gains prev/next chevrons, a "2 / 6"
// counter, dots, arrow-key support and horizontal swipe, the same paging
// HideScore's media modal uses. A single photo still opens exactly as before,
// with no extra chrome.
let _lbItems = [];
let _lbIdx = 0;
let _lbKeyHandler = null;

const _LB_CHEV_L = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
const _LB_CHEV_R = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';

function _lbEsc(v) {
  return String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function _dirOpenPhoto(photoUrl, name, gallery, startIdx) {
  const items = (Array.isArray(gallery) ? gallery : []).filter(g => g && g.photo);
  if (!photoUrl && !items.length) return;

  const existing = document.querySelector('.dir-lightbox');
  if (existing) existing.remove();
  if (_lbKeyHandler) { document.removeEventListener('keydown', _lbKeyHandler); _lbKeyHandler = null; }

  _lbItems = items.length ? items : [{ photo: photoUrl, name }];
  _lbIdx = 0;
  if (typeof startIdx === 'number' && startIdx >= 0 && startIdx < _lbItems.length) {
    _lbIdx = startIdx;
  } else {
    const hit = _lbItems.findIndex(g => g.name === name);
    if (hit >= 0) _lbIdx = hit;
  }

  const multi = _lbItems.length > 1;
  const overlay = document.createElement('div');
  overlay.className = 'dir-lightbox' + (multi ? ' has-gallery' : '');
  overlay.innerHTML = `
    <button class="dir-lightbox-close" aria-label="Close">&times;</button>
    <div class="dir-lightbox-content">
      <div class="dir-lightbox-frame">
        <img class="dir-lightbox-img" src="" alt="">
        ${multi ? `
        <span class="dir-lightbox-counter" aria-hidden="true"></span>
        <button class="dir-lightbox-nav prev" type="button" aria-label="Previous performer" title="Previous performer">${_LB_CHEV_L}</button>
        <button class="dir-lightbox-nav next" type="button" aria-label="Next performer" title="Next performer">${_LB_CHEV_R}</button>` : ''}
      </div>
      <div class="dir-lightbox-name"></div>
      ${multi ? '<div class="dir-lightbox-dots" aria-hidden="true"></div><span class="dir-lightbox-live" role="status" aria-live="polite"></span>' : ''}
    </div>
  `;

  const close = () => {
    overlay.remove();
    if (_lbKeyHandler) { document.removeEventListener('keydown', _lbKeyHandler); _lbKeyHandler = null; }
  };
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('.dir-lightbox-close')) close();
  });

  if (multi) {
    overlay.querySelector('.dir-lightbox-nav.prev').addEventListener('click', (e) => { e.stopPropagation(); _lbStep(-1); });
    overlay.querySelector('.dir-lightbox-nav.next').addEventListener('click', (e) => { e.stopPropagation(); _lbStep(1); });
    // Horizontal swipe — mobile parity with the chevrons. Ignore multi-touch
    // (pinch-zoom on the photo) and mostly-vertical drags.
    let sx = 0, sy = 0, tracking = false;
    const frame = overlay.querySelector('.dir-lightbox-frame');
    frame.addEventListener('touchstart', (e) => {
      tracking = e.touches.length === 1;
      if (tracking) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }
    }, { passive: true });
    frame.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) < 45 || Math.abs(dx) <= Math.abs(dy)) return;
      _lbStep(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  document.body.appendChild(overlay);
  _lbPaint();

  _lbKeyHandler = (e) => {
    if (e.key === 'Escape') { close(); return; }
    if (!multi || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); _lbStep(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); _lbStep(1); }
  };
  document.addEventListener('keydown', _lbKeyHandler);
}

// Wraps at both ends — a show lineup is a small ring, so a dead end at the last
// face is worse than looping back to the first.
function _lbStep(dir) {
  if (_lbItems.length < 2) return;
  _lbIdx = (_lbIdx + dir + _lbItems.length) % _lbItems.length;
  _lbPaint();
}

function _lbPaint() {
  const overlay = document.querySelector('.dir-lightbox');
  if (!overlay) return;
  const item = _lbItems[_lbIdx];
  if (!item) return;
  const img = overlay.querySelector('.dir-lightbox-img');
  img.src = item.photo;
  img.alt = item.name || '';
  overlay.querySelector('.dir-lightbox-name').textContent = item.name || '';
  const counter = overlay.querySelector('.dir-lightbox-counter');
  if (counter) counter.textContent = `${_lbIdx + 1} / ${_lbItems.length}`;
  const dots = overlay.querySelector('.dir-lightbox-dots');
  if (dots) {
    dots.innerHTML = _lbItems.map((_, i) =>
      `<span class="dir-lightbox-dot${i === _lbIdx ? ' on' : ''}"></span>`).join('');
  }
  const live = overlay.querySelector('.dir-lightbox-live');
  if (live) live.textContent = `${item.name || 'Photo'} — ${_lbIdx + 1} of ${_lbItems.length}`;
  // Warm the neighbours so a tap on the chevron swaps instantly.
  if (_lbItems.length > 1) {
    [1, -1].forEach(d => {
      const n = _lbItems[(_lbIdx + d + _lbItems.length) % _lbItems.length];
      if (n && n.photo) { const pre = new Image(); pre.src = n.photo; }
    });
  }
}

// Distinct names, in bill order, for every comedian on the show card that owns
// this expanded panel — so the lightbox can page through the whole lineup.
function _lineupGallery(fromEl, venueSource) {
  const lineup = fromEl.closest('.show-lineup');
  if (!lineup) return [];
  const seen = new Set();
  const out = [];
  lineup.querySelectorAll('[data-name]').forEach(el => {
    const n = el.dataset.name;
    if (!n || seen.has(n)) return;
    seen.add(n);
    const photo = (typeof getPhotoForVenue === 'function') ? getPhotoForVenue(n, venueSource || 'cellar') : '';
    if (photo) out.push({ name: n, photo });
  });
  return out;
}

// Click handler for the bio panel's photo. Reads the lineup out of the DOM at
// click time rather than baking a JSON blob into an inline onclick attribute.
function _panelOpenPhoto(imgEl) {
  const panel = imgEl.closest('.comedian-expanded');
  const name = panel?.dataset?.for || imgEl.alt || '';
  const src = panel?.dataset?.venueSource || 'cellar';
  const gallery = _lineupGallery(imgEl, src);
  const at = gallery.findIndex(g => g.name === name);
  _dirOpenPhoto(imgEl.getAttribute('src'), name, gallery, at >= 0 ? at : 0);
}
window._panelOpenPhoto = _panelOpenPhoto;

// Click handler for a comedian-directory card photo — pages through every card
// currently rendered in the grid.
function _dirCardOpenPhoto(el) {
  const name = el.dataset.dirName || '';
  const grid = el.closest('#shows-container') || document;
  const seen = new Set();
  const gallery = [];
  grid.querySelectorAll('.dir-card-photo[data-dir-name]').forEach(card => {
    const n = card.dataset.dirName;
    const photo = card.dataset.dirPhoto;
    if (!n || !photo || seen.has(n)) return;
    seen.add(n);
    gallery.push({ name: n, photo });
  });
  const at = gallery.findIndex(g => g.name === name);
  _dirOpenPhoto(el.dataset.dirPhoto, name, gallery, at >= 0 ? at : 0);
}
window._dirCardOpenPhoto = _dirCardOpenPhoto;

window._dirOpenPhoto = _dirOpenPhoto;

window.renderComedianDirectory = renderComedianDirectory;

// ---- Modal ----
function openModal() {
  document.getElementById('modal-overlay').classList.remove('hidden');
  renderModal();
  if (window.va) window.va('event', { name: 'modal_open' });
}

function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
  showBookmarkToast();
  updateSettingsBtnState();
  updateResetBtn();
  renderTabs();
  renderShows();
}

function renderModal(filter = '') {
  const prefs = loadPrefs();
  const filterLower = filter.toLowerCase();

  // Favs section
  const favList = document.getElementById('fav-list');
  favList.innerHTML = prefs.faves
    .filter(n => n.toLowerCase().includes(filterLower))
    .map(n => `<span class="chip fav-state" onclick="modalCycle('${n.replace(/'/g, "\\'")}')">${n}</span>`)
    .join('') || '<span style="color:var(--text-dim);font-size:13px;">None yet — tap names below</span>';
  document.getElementById('fav-count').textContent = `(${prefs.faves.length})`;

  // Skips section
  const skipList = document.getElementById('skip-list');
  skipList.innerHTML = prefs.skips
    .filter(n => n.toLowerCase().includes(filterLower))
    .map(n => `<span class="chip skip-state" onclick="modalCycle('${n.replace(/'/g, "\\'")}')">${n}</span>`)
    .join('') || '<span style="color:var(--text-dim);font-size:13px;">None yet</span>';
  document.getElementById('skip-count').textContent = `(${prefs.skips.length})`;

  // Alerts section
  const alerts = loadAlerts();
  const alertList = document.getElementById('alert-list');
  if (alertList) {
    alertList.innerHTML = alerts.comedians
      .filter(n => n.toLowerCase().includes(filterLower))
      .map(n => `<span class="chip alert-state" onclick="removeAlert('${n.replace(/'/g, "\\'")}')">${n} ${ICON.x}</span>`)
      .join('') || '<span style="color:var(--text-dim);font-size:13px;">No alerts set</span>';
    document.getElementById('alert-count').textContent = `(${alerts.comedians.length})`;
    const emailInput = document.getElementById('alert-email');
    if (emailInput && !emailInput.value) emailInput.value = alerts.email || '';
  }

  // Build per-venue comedian lists
  const allList = document.getElementById('all-list');

  const cellarComedians = new Set();
  Object.values(allData).flat().filter(Boolean).forEach(show => {
    show.comedians.forEach(n => cellarComedians.add(n));
  });

  const standComedians = new Set();
  standShows.forEach(show => show.comedians.forEach(n => standComedians.add(n)));

  const otherComedians = new Set();
  bigShows.forEach(evt => {
    if (evt.performers) evt.performers.split(/,\s*/).forEach(n => { if (n.trim()) otherComedians.add(n.trim()); });
  });
  gothamShows.forEach(show => {
    if (show.title) otherComedians.add(show.title.trim());
  });
  // Remove names already in Cellar/Stand from Others (avoid duplicates)
  cellarComedians.forEach(n => otherComedians.delete(n));
  standComedians.forEach(n => otherComedians.delete(n));

  function chipHtml(n) {
    let cls = 'chip';
    if (prefs.faves.includes(n)) cls += ' fav-state';
    else if (prefs.likes.includes(n)) cls += ' like-state';
    else if (prefs.skips.includes(n)) cls += ' skip-state';
    return `<span class="${cls}" onclick="modalCycle('${n.replace(/'/g, "\\'")}')">${n}</span>`;
  }

  const cellarSorted = [...cellarComedians].sort().filter(n => n.toLowerCase().includes(filterLower));
  const standSorted = [...standComedians].sort().filter(n => n.toLowerCase().includes(filterLower));
  const otherSorted = [...otherComedians].sort().filter(n => n.toLowerCase().includes(filterLower));

  let html = '';
  if (cellarSorted.length > 0) {
    html += `<h3 class="modal-section-title">Comedy Cellar</h3>`;
    html += `<div class="chip-list">${cellarSorted.map(chipHtml).join('')}</div>`;
  }
  if (standSorted.length > 0) {
    html += `<h3 class="modal-section-title" style="margin-top:16px;">The Stand</h3>`;
    html += `<div class="chip-list">${standSorted.map(chipHtml).join('')}</div>`;
  }
  if (otherSorted.length > 0) {
    html += `<h3 class="modal-section-title" style="margin-top:16px;">Big Shows</h3>`;
    html += `<div class="chip-list">${otherSorted.map(chipHtml).join('')}</div>`;
  }
  allList.innerHTML = html;
}

function modalCycle(name) {
  cycleComedian(name);
  const search = document.getElementById('comedian-search').value;
  renderModal(search);
}

// ---- Reset filters visibility ----
function updateResetBtn() {
  const btn = document.getElementById('reset-filters');
  const row = document.getElementById('reset-row');
  if (!btn || !row) return;
  const sortVal = document.getElementById('sort-select')?.value;
  const prefs = loadPrefs();
  const hasRatedComedians = prefs.faves.length > 0 || prefs.skips.length > 0 || prefs.likes.length > 0;
  const anyActive =
    document.getElementById('quick-mode')?.checked ||
    !document.getElementById('picture-mode')?.checked ||
    (sortVal !== 'none' && hasRatedComedians) ||
    document.getElementById('expand-bios')?.checked ||
    document.getElementById('expand-long-bios')?.checked ||
    (document.getElementById('time-filter')?.value !== 'any') ||
    !!window._timeFilterMin ||
    document.getElementById('hide-sold-out')?.checked ||
    (typeof activeNeighborhood !== 'undefined' && activeNeighborhood !== 'all') ||
    !!activeComedianFilter;
  btn.style.visibility = anyActive ? 'visible' : 'hidden';
  // Show row if reset button is visible OR filters panel is open
  const filtersOpen = document.getElementById('filters-inline')?.style.display !== 'none';
  row.classList.toggle('visible', anyActive || filtersOpen);
}

// ---- Theme toggle ----
// ---- Venue-specific footer info ----
function updateFooterInfo() {
  const el = document.getElementById('footer-venue-info');
  if (!el) return;
  if (activeSource === 'cellar') {
    el.innerHTML = `
      <p class="footer-venue-detail">Nearby parking: Minetta / W 3rd St — between 6th Ave &amp; MacDougal</p>
      <p class="footer-venue-detail">Cover: $0 (2-drink minimum, ~$12-15/drink). Cash &amp; card accepted.</p>
      <p class="footer-venue-detail">Shows are about 1 hour 15 min (5-7 comics). Arrive 15 min early — seats are first-come in your reservation group.</p>
      <p class="footer-venue-detail">3 rooms: MacDougal St (original), Village Underground (bigger stage), Fat Black Pussycat (intimate)</p>
      <p class="footer-venue-detail"><a href="https://www.google.com/maps/search/?api=1&query=Comedy%20Cellar%20NYC" target="_blank" rel="noopener" onclick="trackMap('cellar')">Map &amp; directions</a></p>
    `;
  } else if (activeSource === 'the-stand') {
    el.innerHTML = `
      <p class="footer-venue-detail">The Stand NYC — 239 Third Ave (between 19th &amp; 20th St), Gramercy</p>
      <p class="footer-venue-detail">Tickets: $20-25 + 2-drink minimum. Full food menu available.</p>
      <p class="footer-venue-detail">Shows run ~90 min. Reserved seating — book early for front rows.</p>
      <p class="footer-venue-detail"><a href="https://www.google.com/maps/search/?api=1&query=The%20Stand%20NYC" target="_blank" rel="noopener" onclick="trackMap('the-stand')">Map &amp; directions</a></p>
    `;
  } else {
    el.innerHTML = '';
  }
}

// 'light' | 'dark' | 'system'. Stored under the same 'cellar-theme' key the
// inline bootstrap in index.html reads, so there is one source of truth and no
// flash of the wrong theme on the next load. Deliberately NOT a `settings` key:
// it stays out of account sync and out of shared "copy my setup" links, because
// which theme this phone should use is a fact about this phone.
function readThemeChoice() {
  let saved = null;
  try { saved = localStorage.getItem('cellar-theme'); } catch {}
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

function setThemeChoice(choice) {
  try {
    if (choice === 'system') localStorage.removeItem('cellar-theme');
    else localStorage.setItem('cellar-theme', choice);
  } catch {}
  // The bootstrap owns resolving system -> light/dark and keeps the OS listener
  // live; calling it back is what makes System take effect without a reload.
  if (typeof window.__tonightNycApplyTheme === 'function') window.__tonightNycApplyTheme();
  else document.documentElement.dataset.theme = choice === 'system' ? 'dark' : choice;
}

function initTheme() {
  const btn = document.getElementById('theme-toggle');
  const pills = document.getElementById('theme-pills');

  function refresh() {
    const isDark = document.documentElement.dataset.theme === 'dark';
    if (btn) btn.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    if (pills) {
      const choice = readThemeChoice();
      pills.querySelectorAll('.settings-pill').forEach(p => {
        p.setAttribute('aria-checked', p.dataset.value === choice ? 'true' : 'false');
      });
    }
  }
  refresh();

  // The header button stays a plain light/dark flip. Someone who taps it wants
  // the other theme now, not a third state to cycle past.
  btn?.addEventListener('click', () => {
    setThemeChoice(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    refresh();
  });

  pills?.addEventListener('click', (e) => {
    const pill = e.target.closest('.settings-pill');
    if (!pill) return;
    setThemeChoice(pill.dataset.value);
    refresh();
  });

  // Following the OS while System is selected repaints the page from the
  // bootstrap's own listener, so the header title and pills need re-syncing.
  window.matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', refresh);
}

function initSettingsJingle() {
  if (localStorage.getItem('settings-jingle-shown')) return;
  localStorage.setItem('settings-jingle-shown', '1');
  const btn = document.getElementById('open-settings');
  if (!btn) return;
  btn.classList.add('jingle-intro');
  btn.addEventListener('animationend', () => {
    btn.classList.remove('jingle-intro');
  }, { once: true });
}

// ---- Tagline helpers ----
const comedianTaglines = {};       // Cellar API taglines (live)
const comedianWikiBios = {};       // Wikipedia bios (last resort)

// Venue-aware bio lookup: venue-specific → NYCC DB → Cellar tagline → DB fallbacks → Wikipedia → ''
function getBioForVenue(name, venueSource) {
  const dbEntry = comedianDB.find(c => c.name === name);
  // 1. If Cellar show, prefer Cellar live tagline
  if (venueSource === 'cellar') {
    const cellarTag = comedianTaglines[name];
    if (cellarTag && !isGenericBio(cellarTag)) return cellarTag;
    // Fallback to prebaked Cellar tagline from DB
    if (dbEntry?.tagline_cellar && !isGenericBio(dbEntry.tagline_cellar)) return dbEntry.tagline_cellar;
  }
  // 2. If Stand show, prefer Stand bio from DB
  if (venueSource === 'stand') {
    if (dbEntry?.bio_stand && !isGenericBio(dbEntry.bio_stand)) return dbEntry.bio_stand;
  }
  // 3. NYCC bio from DB (works for any venue as fallback)
  if (dbEntry?.bio && !isGenericBio(dbEntry.bio)) return dbEntry.bio;
  // 4. Cellar tagline as fallback for non-Cellar shows too
  const cellarTag = comedianTaglines[name];
  if (cellarTag && !isGenericBio(cellarTag)) return cellarTag;
  // 5. Prebaked Cellar tagline from DB
  if (dbEntry?.tagline_cellar && !isGenericBio(dbEntry.tagline_cellar)) return dbEntry.tagline_cellar;
  // 6. Wikipedia — live map first, then prebaked DB
  const wiki = comedianWikiBios[name];
  if (wiki && !isGenericBio(wiki)) return wiki;
  if (dbEntry?.bio_wiki && !isGenericBio(dbEntry.bio_wiki)) return dbEntry.bio_wiki;
  return '';
}

function isGenericBio(bio) {
  if (!bio) return true;
  const lower = bio.toLowerCase();
  // Filler patterns (no real content) — block regardless of opener
  if (/performs regularly|regular at the|clubs across the city|comedy circuit|nyc comedy scene|performing on the/.test(lower) && bio.length < 200) return true;
  const startsGeneric = /^[a-z\s.'-]+ is a (stand-up )?comedian/.test(lower);
  if (startsGeneric) {
    // If it has real credits, keep it despite generic opener
    if (/appeared on|starred in|featured on|netflix|hbo|comedy central|conan|tonight show|letterman|fallon|colbert|snl|saturday night live|published|author|podcast|youtube|special|award|emmy|grammy/.test(lower)) return false;
    // Block all generic filler patterns
    if (/performs (regularly )?on the/.test(lower) || /performing (in|on)/.test(lower) ||
        /performs at clubs/.test(lower) || /regular at/.test(lower) ||
        /known for (his|her|their) (unique|sharp|fresh|energetic)/.test(lower) ||
        /across the city/.test(lower) || /comedy scene/.test(lower)) return true;
    // Short generic bios with no substance
    if (bio.length < 120) return true;
  }
  return false;
}

function toProperCase(str) {
  // Convert ALL CAPS taglines to proper case
  if (str !== str.toUpperCase()) return str; // already mixed case
  return str.toLowerCase().replace(/(?:^|\s|["'(])\w/g, c => c.toUpperCase())
    .replace(/\bNbc\b/g, 'NBC').replace(/\bHbo\b/g, 'HBO').replace(/\bSnl\b/g, 'SNL')
    .replace(/\bBet\b/g, 'BET').replace(/\bFox\b/g, 'FOX').replace(/\bMtv\b/g, 'MTV')
    .replace(/\bIfc\b/g, 'IFC').replace(/\bTbs\b/g, 'TBS').replace(/\bWb\b/g, 'WB')
    .replace(/\bNyc\b/g, 'NYC').replace(/\bNycf\b/g, 'NYCF').replace(/\bUsa\b/g, 'USA')
    .replace(/\bTv\b/gi, 'TV').replace(/\bLgbtq\b/g, 'LGBTQ');
}

// ---- Reserve button click tracking ----
function trackUmami(name, data) {
  if (window.umami && typeof window.umami.track === 'function') window.umami.track(name, data);
}

function reserveVenue(el) {
  const raw = el?.closest?.('[data-venue-source]')?.dataset?.venueSource || 'unknown';
  return String(raw).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32) || 'unknown';
}

function trackReserve(el) {
  // Increment localStorage counter
  const count = parseInt(localStorage.getItem('cellar-reserve-clicks') || '0') + 1;
  localStorage.setItem('cellar-reserve-clicks', count.toString());
  // Log for Vercel Analytics custom event (if available)
  if (window.va) window.va('event', { name: 'reserve_click', data: { url: el?.href || '', count } });
  trackUmami('ticket-open', { venue: reserveVenue(el) });
}

function trackMap(venue) {
  trackUmami('map-open', { venue: String(venue || 'unknown').slice(0, 32) });
}

// ---- Close info popups on click outside ----
document.addEventListener('click', (e) => {
  if (!e.target.closest('.info-icon')) {
    document.querySelectorAll('.info-popup.visible').forEach(p => p.classList.remove('visible'));
  }
});

// ---- Init ----
async function init() {
  // Mode toggle (comedy / jazz). When jazz, the rest of the comedy pipeline is skipped.
  if (typeof setupModeSelect === 'function') setupModeSelect();
  if (typeof getMode === 'function' && getMode() === 'jazz') {
    await initJazzMode();
    return;
  }

  // Import prefs from URL hash (shared link) before anything renders
  await loadPrefsFromHash();

  dates = getDateRange();
  activeDate = 'all';

  // Fetch all sources in parallel — prebaked static JSON first, live API fallback for any gap.
  const [batchData] = await Promise.all([
    fetchWithTimeout(STATIC_CELLAR, {}, 5000).then(r => r.json())
      .catch(() => fetchWithTimeout(`${API_BATCH_URL}?days=${dates.length}`, {}, 15000).then(r => r.json()))
      .catch(() => null)
      .then(async (d) => {
        // If static cache covers fewer dates than `dates`, fetch the rest from the live API and merge.
        if (!d || !d.results) return d;
        const haveDates = new Set(Object.keys(d.results));
        const missing = dates.map(formatDateParam).filter(s => !haveDates.has(s));
        if (missing.length === 0) return d;
        try {
          const live = await fetchWithTimeout(`${API_BATCH_URL}?days=${dates.length}`, {}, 15000).then(r => r.json());
          if (live?.results) Object.assign(d.results, live.results);
        } catch {}
        return d;
      }),
    fetchTheStand(),
    fetchBigShows(),
    fetchNYCC(),
    loadComedianDB(),
    fetchGotham(),
    fetchStandupNY(),
    fetchUnionHall(),
    fetchAvailability()
  ]);

  dates.forEach(d => {
    const dateStr = formatDateParam(d);
    const dayData = batchData?.results?.[dateStr];
    const html = dayData?.show?.html || '';
    if (html) {
      allData[dateStr] = parseShows(html, dateStr);
      allData[dateStr].forEach(show => {
        show.comedians.forEach(name => allComediansSeen.add(name));
      });
    } else {
      allData[dateStr] = null;
    }
  });

  // Add Stand comedians to the seen list too
  standShows.forEach(show => {
    show.comedians.forEach(name => allComediansSeen.add(name));
  });

  // Add Gotham shows to seen list
  gothamShows.forEach(show => {
    if (show.title) allComediansSeen.add(show.title.trim());
  });

  // Add Big Shows performers to seen list
  bigShows.forEach(evt => {
    if (evt.performers) {
      evt.performers.split(/,\s*/).forEach(n => { if (n.trim()) allComediansSeen.add(n.trim()); });
    }
    if (evt.title) allComediansSeen.add(evt.title.trim());
  });

  // Show warning if any data source failed
  const failedSources = [];
  if (!batchData) failedSources.push('Comedy Cellar');
  if (!standShows.length) failedSources.push('The Stand');
  if (!bigShows.length) failedSources.push('Big Shows');
  if (failedSources.length) {
    const warn = document.createElement('div');
    warn.className = 'data-warning';
    warn.innerHTML = `${ICON.warning} Could not load: ${failedSources.join(', ')}. <button onclick="this.parentElement.remove()">${ICON.x}</button>`;
    document.getElementById('shows-container')?.prepend(warn);
  }

  // Guarded: Sentry caught `Cannot read properties of null (reading 'style')`
  // thrown right here on 2026-08-14, in the Android WebView. init() can run on a
  // document that never had #loading, and an uncaught throw at this point aborts
  // the rest of init() — theme, calendar, tabs and share button all never run,
  // so the whole page is dead rather than just missing a spinner. jazz.js already
  // guards the same element; this call site did not.
  const loadingEl = document.getElementById('loading');
  if (loadingEl) loadingEl.style.display = 'none';
  // Default to big picture mode
  const pmEl = document.getElementById('picture-mode');
  if (pmEl && !pmEl.checked) pmEl.checked = true;
  initTheme();
  initCalendar();
  initSettingsJingle();
  updateSettingsBtnState();
  updateShareBtn();
  applyPathToSource();
  syncUrlToSource(activeSource);
  applyDateFromUrl();
  renderSourceTabs();
  renderTabs();
  renderShows();
  updateFooterInfo();
  document.getElementById('schedule-filter-area')?.classList.add('ready');

  // Eagerly pull Cellar days 31-60 in the background so the full date window is
  // exposed without a "More days" tab. Non-blocking — first paint is already
  // done; loadMoreDays() re-renders the strip when the extra days arrive.
  loadMoreDays();

  // Open My Comedians modal if #alerts in URL
  if (window.location.hash === '#alerts') {
    openModal();
  }

  // Enrich bios from Wikipedia in background (don't block render)
  enrichBiosFromWikipedia().then(() => {
    // Re-render to show new bios if user has bios toggled on
    if (document.getElementById('expand-bios')?.checked || document.getElementById('expand-long-bios')?.checked) {
      renderShows();
    }
  });

  // Auto-schedule local reminders for favorited comedians' upcoming shows (native only)
  function _collectReminderItems() {
    const items = [];
    Object.entries(allData).forEach(([dateStr, shows]) => {
      (shows || []).forEach(show => {
        items.push({ dateStr, time: show.time, title: show.room || 'Comedy Cellar', venue: 'Comedy Cellar', comedians: show.comedians || [] });
      });
    });
    (standShows || []).forEach(show => {
      if (show.date && show.time) items.push({ dateStr: show.date, time: show.time, title: show.room || 'The Stand', venue: 'The Stand', comedians: show.comedians || [] });
    });
    return items;
  }
  window._rescheduleReminders = function() {
    if (!Native.isNative()) return;
    Native.scheduleReminders(_collectReminderItems());
  };
  window._rescheduleReminders();

  // Venue source tab listeners
  document.querySelectorAll('.venue-source-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      Native.selection();
      const prevDate = activeDate;
      // Unselect: clicking active source goes back to All Venues
      const newSource = btn.dataset.source;
      activeSource = (newSource === activeSource && newSource !== 'all') ? 'all' : newSource;
      syncUrlToSource(activeSource);
      activeVenue = 'all';
      activeStandRoom = 'all';
      activeNeighborhood = 'all';
      // Keep the selected date across tabs only if the new source actually has
      // shows that day — otherwise reset to Full Schedule so the switch never
      // lands on a blank screen (e.g. Big Shows has nothing on the picked date).
      activeDate = (prevDate && prevDate !== 'all' && dateInActiveSource(prevDate))
        ? prevDate
        : 'all';
      syncUrlToDate(activeDate);
      if (window.va) window.va('event', { name: 'tab_switch', data: { source: activeSource } });
      if (activeSource !== 'all') trackUmami('venue-open', { venue: activeSource });
      renderSourceTabs();
      renderTabs();
      renderShows();
      updateFooterInfo();
    });
  });

  // Filter listeners
  document.getElementById('hide-skips').addEventListener('change', () => { updateResetBtn(); renderShows(); });
  document.getElementById('only-faves').addEventListener('change', () => { updateResetBtn(); renderShows(); });
  document.getElementById('show-photos')?.addEventListener('change', () => { updateResetBtn(); renderShows(); });
  document.getElementById('time-filter')?.addEventListener('change', () => { updateResetBtn(); renderShows(); });
  document.getElementById('sort-select')?.addEventListener('change', () => {
    updateResetBtn(); renderShows();
  });
  document.getElementById('expand-bios')?.addEventListener('change', (e) => {
    if (e.target.checked) { const lb = document.getElementById('expand-long-bios'); if (lb) lb.checked = false; }
    updateResetBtn(); renderShows();
  });
  document.getElementById('expand-long-bios')?.addEventListener('change', (e) => {
    if (e.target.checked) { const sb = document.getElementById('expand-bios'); if (sb) sb.checked = false; }
    updateResetBtn(); renderShows();
  });
  document.getElementById('bio-mode')?.addEventListener('change', (e) => {
    const sb = document.getElementById('expand-bios');
    const lb = document.getElementById('expand-long-bios');
    if (sb) sb.checked = e.target.value === 'short';
    if (lb) lb.checked = e.target.value === 'long';
    // Show short label after selection
    const sel = e.target;
    sel.options[0].text = 'Bios';
    sel.options[1].text = sel.value === 'short' ? 'Short' : 'Short bios';
    sel.options[2].text = sel.value === 'long' ? 'Long' : 'Long bios';
    updateResetBtn(); renderShows();
  });
  document.getElementById('quick-mode')?.addEventListener('change', (e) => {
    updateResetBtn();
    const hint = document.getElementById('quick-mode-hint');
    if (hint) {
      hint.classList.toggle('visible', e.target.checked);
    }
  });
  document.getElementById('picture-mode')?.addEventListener('change', () => {
    updateResetBtn(); renderShows();
  });
  document.getElementById('no-photo-filter')?.addEventListener('change', () => {
    updateResetBtn(); renderShows();
  });

  // Time range slider drives hidden time-filter select + earliest start
  const timeSteps = ['any', '19:00', '20:00', '21:00', '22:00', '23:00'];
  const timeLabels = ['Any', '7 PM', '8 PM', '9 PM', '10 PM', '11 PM'];
  const sliderMin = document.getElementById('time-slider-min');
  const sliderMax = document.getElementById('time-slider-max');
  const rangeValue = document.getElementById('time-range-value');
  const rangeFill = document.getElementById('time-range-fill');
  function updateTimeRange() {
    if (!sliderMin || !sliderMax) return;
    let lo = parseInt(sliderMin.value);
    let hi = parseInt(sliderMax.value);
    if (lo > hi) { sliderMin.value = hi; sliderMax.value = lo; lo = parseInt(sliderMin.value); hi = parseInt(sliderMax.value); }
    // Update fill bar position
    if (rangeFill) {
      const pctL = (lo / 5) * 100;
      const pctR = (hi / 5) * 100;
      rangeFill.style.left = pctL + '%';
      rangeFill.style.width = (pctR - pctL) + '%';
    }
    // Update label
    if (rangeValue) {
      if (lo === 0 && hi === 5) rangeValue.textContent = 'Any';
      else if (lo === 0) rangeValue.textContent = 'Before ' + timeLabels[hi];
      else if (hi === 5) rangeValue.textContent = 'After ' + timeLabels[lo];
      else if (lo === hi) rangeValue.textContent = timeLabels[lo];
      else rangeValue.textContent = timeLabels[lo] + ' – ' + timeLabels[hi];
    }
    // Drive the hidden time-filter (latest/max)
    const tf = document.getElementById('time-filter');
    if (tf) { tf.value = timeSteps[hi]; }
    // Set global earliest start
    window._timeFilterMin = lo === 0 ? null : timeSteps[lo];
    updateResetBtn(); renderShows();
  }
  if (sliderMin) sliderMin.addEventListener('input', updateTimeRange);
  if (sliderMax) sliderMax.addEventListener('input', updateTimeRange);
  // Initialize fill bar
  if (rangeFill) { rangeFill.style.left = '0%'; rangeFill.style.width = '100%'; }

  // Reset filters
  document.getElementById('reset-filters')?.addEventListener('click', () => {
    document.getElementById('hide-skips').checked = false;
    document.getElementById('only-faves').checked = false;
    const ss = document.getElementById('sort-select'); if (ss) ss.value = 'none';
    document.getElementById('expand-bios').checked = false;
    const elb = document.getElementById('expand-long-bios'); if (elb) elb.checked = false;
    const bm = document.getElementById('bio-mode');
    if (bm) { bm.value = 'none'; bm.options[1].text = 'Short bios'; bm.options[2].text = 'Long bios'; }
    document.getElementById('quick-mode').checked = false;
    const pm = document.getElementById('picture-mode'); if (pm) pm.checked = true;
    const npf = document.getElementById('no-photo-filter'); if (npf) npf.checked = false;
    const hso = document.getElementById('hide-sold-out'); if (hso) hso.checked = false;
    const sp = document.getElementById('show-photos'); if (sp) sp.checked = true;
    const tf = document.getElementById('time-filter');
    if (tf) tf.value = 'any';
    const tfv = document.getElementById('time-filter-visible');
    if (tfv) tfv.value = 'any';
    const tsMin = document.getElementById('time-slider-min');
    const tsMax = document.getElementById('time-slider-max');
    if (tsMin) tsMin.value = 0;
    if (tsMax) tsMax.value = 5;
    window._timeFilterMin = null;
    const rv = document.getElementById('time-range-value');
    if (rv) rv.textContent = 'Any';
    const rf = document.getElementById('time-range-fill');
    if (rf) { rf.style.left = '0%'; rf.style.width = '100%'; }
    activeVenue = 'all';
    activeStandRoom = 'all';
    activeBigVenue = 'all';
    activeNeighborhood = 'all';
    activeComedianFilter = null;
    activeSearchQuery = '';
    updateResetBtn();
    renderShows();
  });

  // Modal listeners
  document.getElementById('open-settings').addEventListener('click', openModal);
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-done').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal();
  });
  // Escape closes whichever modal overlay is open (My Comedians / Settings).
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const myComedians = document.getElementById('modal-overlay');
    if (myComedians && !myComedians.classList.contains('hidden')) { closeModal(); return; }
    const appSettings = document.getElementById('app-settings-overlay');
    if (appSettings && !appSettings.classList.contains('hidden')) {
      document.getElementById('app-settings-close')?.click();
    }
  });
  document.getElementById('comedian-search').addEventListener('input', e => {
    renderModal(e.target.value);
  });
  document.getElementById('save-alert-email')?.addEventListener('click', () => {
    const email = document.getElementById('alert-email')?.value?.trim();
    if (email && email.includes('@')) {
      setAlertEmail(email);
      const btn = document.getElementById('save-alert-email');
      btn.textContent = 'Saved!';
      setTimeout(() => { btn.textContent = 'Save'; }, 1500);
    }
  });
  document.getElementById('reset-prefs').addEventListener('click', () => {
    if (confirm('Reset all favorites and skips?')) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ faves: [], skips: [], likes: [] }));
      history.replaceState(null, '', urlKeepingSearch());
      document.getElementById('comedian-search').value = '';
      renderModal();
      renderTabs();
      updateSettingsBtnState();
      updateResetBtn();
      updateShareBtn();
    }
  });

  // "Filters" dropdown toggle
  const filtersBtn = document.getElementById('filters-toggle');
  const filtersInline = document.getElementById('filters-inline');
  if (filtersBtn && filtersInline) {
    filtersBtn.addEventListener('click', () => {
      const visible = filtersInline.style.display !== 'none';
      filtersInline.style.display = visible ? 'none' : 'flex';
      filtersBtn.textContent = visible ? 'Filters ▾' : 'Filters ▴';
      filtersBtn.classList.toggle('active', !visible);
      updateResetBtn();
    });
  }

  // Keep the toolbar capped at 3 rows; re-evaluate on resize and after fonts load.
  let _reflowTimer = null;
  const _scheduleReflow = () => { clearTimeout(_reflowTimer); _reflowTimer = setTimeout(reflowToolbar, 120); };
  window.addEventListener('resize', _scheduleReflow);
  window.addEventListener('load', reflowToolbar);
  if (typeof reflowToolbar === 'function') reflowToolbar();

  async function buildShareUrl() {
    // Unified format includes prefs + non-default settings.
    if (typeof window.__tonightNycBuildShareLink === 'function') {
      try { return await window.__tonightNycBuildShareLink(); } catch { /* fall through */ }
    }
    const prefs = loadPrefs();
    try {
      if (typeof CompressionStream !== 'undefined') {
        const compressed = await compressPrefs(prefs);
        return window.location.origin + window.location.pathname + '#p=' + compressed;
      } else {
        throw new Error('no CompressionStream');
      }
    } catch {
      const params = new URLSearchParams();
      if (prefs.faves.length) params.set('f', prefs.faves.join('|'));
      if (prefs.skips.length) params.set('s', prefs.skips.join('|'));
      if (prefs.likes.length) params.set('l', prefs.likes.join('|'));
      return window.location.origin + window.location.pathname + '#' + params.toString();
    }
  }

  async function doShare(sourceBtn, onCopyFeedback) {
    const url = await buildShareUrl();
    const result = await Native.share('My Comedians', url);
    if (result === 'clipboard' || result === 'failed') {
      onCopyFeedback && onCopyFeedback();
    }
  }

  document.getElementById('share-link').addEventListener('click', () => {
    Native.impact('Light');
    doShare(null, () => {
      const btn = document.getElementById('share-link');
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = 'Copy Share Link'; }, 2000);
    });
  });

  document.getElementById('import-go')?.addEventListener('click', async () => {
    const input = document.getElementById('import-url');
    const status = document.getElementById('import-status');
    const raw = (input.value || '').trim();
    if (!raw) return;
    const pMatch = raw.match(/[#?&]p=([A-Za-z0-9_-]+)/);
    if (!pMatch) {
      status.textContent = 'Could not find a share code in that link. Make sure the URL contains #p=...';
      status.style.color = 'var(--accent)';
      return;
    }
    try {
      Native.impact('Light');
      const imported = await decompressPrefs(pMatch[1]);
      const current = loadPrefs();
      const merged = {
        faves: [...new Set([...(current.faves || []), ...(imported.faves || [])])],
        skips: [...new Set([...(current.skips || []), ...(imported.skips || [])])],
        likes: [...new Set([...(current.likes || []), ...(imported.likes || [])])]
      };
      savePrefs(merged);
      input.value = '';
      Native.impact('Medium');
      if (typeof renderModal === 'function') renderModal('');
      if (typeof renderShows === 'function') renderShows();
      updateShareBtn();
      status.style.color = 'var(--text-dim)';
      status.textContent = `Imported ${imported.faves.length} faves, ${imported.skips.length} skips, ${imported.likes.length} likes. Merged with what you had.`;
      setTimeout(() => {
        status.textContent = 'Merges favorites & skips from another device’s share link with what you have here.';
      }, 5000);
    } catch (e) {
      console.error('Import failed:', e);
      status.style.color = 'var(--accent)';
      status.textContent = 'Could not import — link may be invalid or corrupted.';
    }
  });

  // Null-guarded because the header share button is commented out in index.html
  // (2026-08-24). Without the guard the whole init function throws here and every
  // listener bound after this point silently never attaches.
  const shareBtn = document.getElementById('header-share');
  if (shareBtn) shareBtn.addEventListener('click', () => {
    Native.impact('Light');
    doShare(null, () => {
      const btn = shareBtn;
      btn.querySelector('.share-icon-svg').style.display = 'none';
      btn.querySelector('.share-check').style.display = '';
      btn.title = 'Link copied!';
      setTimeout(() => {
        btn.querySelector('.share-icon-svg').style.display = '';
        btn.querySelector('.share-check').style.display = 'none';
        btn.title = 'Copy share link';
      }, 2000);
    });
  });
}

init();

// ---- Deep-linkable venue views: URL path <-> activeSource tab ----
// Each venue tab gets its own shareable URL (/cellar, /stand, /big, /comics).
// vercel.json rewrites these to index.html, so they all load the same SPA — the
// path only chooses which tab is active. The prefs hash (#p=...) lives in a
// separate slot, so path and shared-picks never collide (e.g. /cellar#p=abc).
const VIEW_BY_PATH = {
  '/tonight': 'top-pick',
  '/cellar': 'cellar',
  '/stand': 'the-stand',
  '/gotham': 'gotham',
  '/nycc': 'nycc',
  '/standupny': 'standupny',
  '/unionhall': 'union-hall',
  '/big': 'big-shows',
  '/comics': 'comedians',
};
const VIEW_META = {
  'all':       { path: '/', h1: 'Tonight NYC',       title: 'Tonight NYC — Comedy Lineups',
    description: 'NYC comedy lineups from Comedy Cellar, The Stand, and more. Per-show breakdowns, favorites, skips, and direct booking.' },
  'top-pick':  { path: '/tonight', h1: 'Top Pick Tonight', title: 'Top Pick Tonight — The Best NYC Comedy Show Each Night | Tonight NYC',
    description: 'The best NYC comedy show tonight, picked from every club lineup. See who is on, compare sets, and book the right show.' },
  'cellar':    { path: '/cellar', h1: 'Comedy Cellar', title: 'Comedy Cellar Tonight — Lineups | Tonight NYC',
    description: 'Comedy Cellar lineups tonight for every room and show time. See which comedians are on, mark favorites, and book a set.' },
  'the-stand': { path: '/stand', h1: 'The Stand',  title: 'The Stand Tonight — Lineups | Tonight NYC',
    description: 'The Stand NYC lineups tonight. See which comedians are on each show, mark favorites, skip regulars, and book tickets.' },
  'gotham':    { path: '/gotham', h1: 'Gotham Comedy Club', title: 'Gotham Comedy Club Tonight — Shows | Tonight NYC',
    description: 'Gotham Comedy Club shows tonight. See the lineups and headliners for each show time, mark favorites, and book tickets.' },
  'nycc':      { path: '/nycc', h1: 'New York Comedy Club',   title: 'NY Comedy Club Tonight — Lineups | Tonight NYC',
    description: 'New York Comedy Club lineups tonight. See which comedians are on each show, mark favorites, and book the right set.' },
  'standupny': { path: '/standupny', h1: 'Stand Up NY', title: 'Stand Up NY Tonight — Shows | Tonight NYC',
    description: 'Stand Up NY shows tonight on the Upper West Side. See the lineups for each show time, mark favorites, and book tickets.' },
  'union-hall': { path: '/unionhall', h1: 'Union Hall', title: 'Union Hall Tonight — Brooklyn Comedy Shows | Tonight NYC',
    description: 'Union Hall comedy shows tonight in Park Slope, Brooklyn. See the lineups for each show, mark favorites, and book tickets.' },
  'big-shows': { path: '/big', h1: 'Big Comedy Shows in NYC',    title: 'Big Comedy Shows in NYC | Tonight NYC',
    description: 'Big-name comedy shows at NYC theaters and arenas. See upcoming dates, venues, and ticket links in one list.' },
  'comedians': { path: '/comics', h1: 'NYC Comedians', title: "NYC Comedians — Who's On Tonight | Tonight NYC",
    description: 'A directory of NYC comedians with photos and bios. Search for a comic, see who is booked this week, and mark favorites.' },
};

function viewSourceFromPath() {
  const p = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  return VIEW_BY_PATH[p] || null;
}

// ---- Date deep-links (?date=YYYY-MM-DD) ----------------------------------
// The path picks the venue tab and the hash carries shared prefs, so the day
// lives in the query string — the one slot nothing else writes to. That makes
// /cellar?date=2026-08-16 shareable and bookmarkable, and it survives a
// tab switch (syncUrlToSource preserves the search).
// Also accepts ?date=today and ?date=tomorrow.
function localISODate(offsetDays) {
  const d = new Date();
  if (offsetDays) d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dateParamFromUrl() {
  const raw = (new URLSearchParams(window.location.search).get('date') || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'today') return localISODate(0);
  if (raw === 'tomorrow') return localISODate(1);
  if (raw === 'all') return 'all';
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

// Set the active day from ?date= on load. Only honours a day the loaded data
// actually has, so a stale bookmark degrades to Full Schedule instead of a
// blank screen.
function applyDateFromUrl() {
  const d = dateParamFromUrl();
  if (!d || d === 'all') return;
  // `dates` holds Date objects, not ISO strings — compare on the formatted key.
  if (typeof dates !== 'undefined' && Array.isArray(dates) && dates.length
      && !dates.map(formatDateParam).includes(d)) return;
  activeDate = d;
}

// Reflect the selected day back into ?date=. 'all'/'calendar' drop the param.
function syncUrlToDate(dateStr) {
  const url = new URL(window.location.href);
  if (!dateStr || dateStr === 'all' || dateStr === 'calendar') url.searchParams.delete('date');
  else url.searchParams.set('date', dateStr);
  history.replaceState(null, '', url.pathname + url.search + url.hash);
}

// Set the active tab from the URL path. An explicit path wins over saved defaultTab.
function applyPathToSource() {
  const s = viewSourceFromPath();
  if (s) activeSource = s;
}

// Reflect the active tab in the URL path + document title, preserving the prefs hash.
function syncUrlToSource(source) {
  const meta = VIEW_META[source] || VIEW_META.all;
  const current = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  if (current !== meta.path) {
    // Keep ?date= and the prefs hash across a tab switch.
    history.replaceState(null, '', meta.path + window.location.search + window.location.hash);
  }
  document.title = meta.title;
  // Venue pages carry a visually hidden H1 (scripts/build-pages.js). It follows the tab.
  const venueH1 = document.querySelector('#venue-static h1');
  if (venueH1 && meta.h1) venueH1.textContent = meta.h1;
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    canonical.setAttribute('href', 'https://tonightnyc.com' + (meta.path === '/' ? '' : meta.path));
  }
}

function resetToHome() {
  if (typeof getMode === 'function' && getMode() === 'jazz') {
    if (typeof jazzResetHome === 'function') jazzResetHome();
    return;
  }
  activeSource = 'all';
  syncUrlToSource('all');
  activeDate = 'all';
  syncUrlToDate('all');
  activeVenue = 'all';
  activeStandRoom = 'all';
  activeBigVenue = 'all';
  activeNeighborhood = 'all';
  activeComedianFilter = null;
  activeSearchQuery = '';
  renderSourceTabs();
  renderTabs();
  renderShows();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

(function setupHeaderHome() {
  const go = () => { Native.impact('Light'); resetToHome(); };
  const region = document.getElementById('header-home');
  region.addEventListener('click', go);
  region.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
  });
})();

(function setupPullToRefresh() {
  const indicator = document.getElementById('ptr-indicator');
  // Wrap all body children except the indicator into a #page-wrap div so the pull
  // transform applies to the wrapper, NOT body. This keeps #ptr-indicator (a sibling
  // of the wrapper) viewport-fixed instead of being trapped by body's transform's
  // new containing block. Idempotent — runs once.
  let pageWrap = document.getElementById('page-wrap');
  if (!pageWrap && indicator) {
    pageWrap = document.createElement('div');
    pageWrap.id = 'page-wrap';
    Array.from(document.body.children).forEach(child => {
      if (child !== indicator) pageWrap.appendChild(child);
    });
    document.body.appendChild(pageWrap);
  }
  const THRESHOLD = 70;
  const MAX_PULL = 110;
  let startY = 0;
  let startX = 0;
  let pulling = false;
  let pullingClass = false;
  let pullDistance = 0;
  let refreshing = false;
  let pendingDy = null;
  let rafId = 0;
  let refreshStartedAt = 0;
  const STRIP_SEL = '.venue-source-tabs, .day-tabs';

  function isScrollLocked() {
    // PTR should only fire when the main page is at the top.
    // Block it when any modal/expanded overlay is open OR when the touch happens inside one.
    if (document.querySelector('.modal-overlay:not(.hidden)')) return true;
    return false;
  }

  function applyPull() {
    rafId = 0;
    if (pendingDy === null || !pulling) return;
    if (pendingDy <= 0) {
      pullDistance = 0;
      if (pullingClass) {
        indicator.classList.remove('pulling');
        pageWrap?.classList.remove('ptr-pulling');
        pullingClass = false;
      }
      if (pageWrap) pageWrap.style.transform = '';
      indicator.style.opacity = '';
      return;
    }
    pullDistance = Math.min(pendingDy * 0.55, MAX_PULL);
    if (!pullingClass) {
      indicator.classList.add('pulling');
      pageWrap?.classList.add('ptr-pulling');
      pullingClass = true;
    }
    if (pageWrap) pageWrap.style.transform = `translateY(${pullDistance}px)`;
    indicator.style.opacity = Math.min(pullDistance / 40, 1);
  }

  function resetPull() {
    pulling = false;
    pullDistance = 0;
    pendingDy = null;
    if (pullingClass) {
      indicator.classList.remove('pulling');
      pageWrap?.classList.remove('ptr-pulling');
      pullingClass = false;
    }
    if (pageWrap) pageWrap.style.transform = '';
    if (!refreshing) indicator.style.opacity = '';
  }

  document.addEventListener('touchstart', (e) => {
    if (refreshing) return;
    if (window.scrollY > 0) { pulling = false; return; }
    if (isScrollLocked()) { pulling = false; return; }
    if (e.target.closest('.modal-overlay, .calendar-popup, .expanded-card, .comedian-bio-panel')) { pulling = false; return; }
    // A touch that starts in a horizontal strip is a sideways scroll, never a pull.
    if (e.target.closest(STRIP_SEL)) { pulling = false; return; }
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    pulling = true;
    pullDistance = 0;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!pulling || refreshing) return;
    const dy = e.touches[0].clientY - startY;
    const dx = e.touches[0].clientX - startX;
    // More sideways than down: give the gesture back to the page.
    if (Math.abs(dx) > Math.abs(dy)) { resetPull(); return; }
    pendingDy = dy;
    if (!rafId) rafId = requestAnimationFrame(applyPull);
  }, { passive: true });

  document.addEventListener('touchend', () => {
    if (!pulling || refreshing) { pulling = false; return; }
    if (pullDistance >= THRESHOLD) {
      refreshing = true;
      refreshStartedAt = Date.now();
      setTimeout(() => {
        if (refreshing && Date.now() - refreshStartedAt >= 15000) console.warn('pull-to-refresh: still refreshing after 15s');
      }, 15000);
      pulling = false;
      if (pullingClass) {
        indicator.classList.remove('pulling');
        pageWrap?.classList.remove('ptr-pulling');
        pullingClass = false;
      }
      // Hold the gap open while we refetch
      if (pageWrap) pageWrap.style.transform = `translateY(${THRESHOLD}px)`;
      indicator.classList.add('refreshing');
      indicator.style.opacity = '1';
      Native.impact('Medium');
      // In-place refresh: re-fetch data, preserve tab/date state, snap back.
      refreshShowsInPlace().finally(() => {
        if (pageWrap) pageWrap.style.transform = '';
        indicator.classList.remove('refreshing');
        indicator.style.opacity = '';
        refreshing = false;
      });
    } else {
      resetPull();
    }
  }, { passive: true });

  document.addEventListener('touchcancel', resetPull, { passive: true });
})();

// Block pinch-zoom: Safari ignores user-scalable=no for accessibility, so explicitly
// preventDefault on gesture* events. (touch-action: pan-x pan-y handles double-tap zoom.)
['gesturestart', 'gesturechange', 'gestureend'].forEach(ev =>
  document.addEventListener(ev, (e) => e.preventDefault())
);

// Global poster preview — renders outside card stacking contexts so opacity doesn't trap it.
// Desktop shows it on hover; touch devices have no hover, so a tap opens a "pinned"
// (sticky) preview that stays until you tap again/anywhere. This is what makes the
// Stand Up NY & Union Hall posters — where the actual bill lives — readable on phones.
(function() {
  let overlay = null;
  let pinned = false; // opened by tap/click; ignore hover in/out until dismissed
  let hint = null;
  function show(src, alt, pin) {
    if (overlay) overlay.remove();
    if (hint) { hint.remove(); hint = null; }
    overlay = document.createElement('img');
    overlay.id = 'global-poster-preview';
    if (pin) overlay.classList.add('pinned');
    overlay.src = src;
    overlay.alt = alt || '';
    document.body.appendChild(overlay);
    if (pin) {
      hint = document.createElement('div');
      hint.id = 'poster-close-hint';
      hint.textContent = '✕  tap anywhere or Esc to close';
      document.body.appendChild(hint);
    }
    pinned = !!pin;
  }
  function hide() {
    if (overlay) overlay.remove(); overlay = null;
    if (hint) { hint.remove(); hint = null; }
    pinned = false;
  }

  document.addEventListener('mouseover', e => {
    if (pinned) return;
    const wrap = e.target.closest('.poster-wrap');
    if (!wrap) return;
    const img = wrap.querySelector('.poster-preview');
    if (!img) return;
    show(img.src, img.alt, false);
  });
  document.addEventListener('mouseout', e => {
    if (pinned) return;
    const wrap = e.target.closest('.poster-wrap');
    if (wrap && overlay) hide();
  });
  // Tap/click: on touch (no hover) this is the only way to open the poster.
  // While pinned, a tap anywhere closes it (the overlay itself is pointer-events:none).
  document.addEventListener('click', e => {
    if (pinned) { hide(); return; }
    const wrap = e.target.closest('.poster-wrap');
    if (!wrap) return;
    const img = wrap.querySelector('.poster-preview');
    if (!img) return;
    e.preventDefault();
    show(img.src, img.alt, true);
  });
  // Escape closes the pinned (tapped-open) poster.
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && pinned) { hide(); e.stopPropagation(); }
  });
})();

// Back to top button
(function() {
  const btn = document.getElementById('back-to-top');
  if (!btn) return;
  window.addEventListener('scroll', () => {
    btn.classList.toggle('visible', window.scrollY > 200);
  }, { passive: true });
  btn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
})();

// PWA install prompt
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btn = document.getElementById('pwa-install-btn');
  if (btn) btn.style.display = 'inline-block';
});

function pwaInstall() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  deferredInstallPrompt.userChoice.then(() => {
    deferredInstallPrompt = null;
    const btn = document.getElementById('pwa-install-btn');
    if (btn) btn.style.display = 'none';
  });
}

// Cmd+F keyboard shortcut intentionally NOT bound — native browser find should win.
// The popup is reached via the toolbar search-icon button (showSearchPopup, exposed below).
/*
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
    e.preventDefault();
    showSearchPopup();
  }
});
*/

// Build a unified searchable index: comedians, named shows, and venues.
function _buildSearchIndex() {
  const items = [];
  const seen = new Set();
  const push = (label, type) => {
    if (!label) return;
    const key = type + '|' + label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ label, type });
  };
  if (typeof allComediansSeen !== 'undefined') [...allComediansSeen].forEach(n => push(n, 'comedian'));
  ['Comedy Cellar', 'The Stand', 'Gotham Comedy Club', 'NY Comedy Club'].forEach(v => push(v, 'venue'));
  try { (typeof bigShows !== 'undefined' ? bigShows : []).forEach(e => { push(e.venue, 'venue'); push(e.title, 'show'); }); } catch {}
  try { (typeof standShows !== 'undefined' ? standShows : []).forEach(s => push(s.title, 'show')); } catch {}
  try { (typeof gothamShows !== 'undefined' ? gothamShows : []).forEach(s => push(s.title, 'show')); } catch {}
  return items;
}

function showSearchPopup() {
  let overlay = document.getElementById('search-popup-overlay');
  if (overlay) { overlay.remove(); return; }
  const index = _buildSearchIndex();
  overlay = document.createElement('div');
  overlay.id = 'search-popup-overlay';
  overlay.innerHTML = `
    <div class="search-popup">
      <input type="text" id="search-popup-input" placeholder="Search comedians, shows, venues…" autocomplete="off" />
      <div id="search-popup-results"></div>
      <div class="search-popup-actions">
        <button onclick="openModal();document.getElementById('search-popup-overlay')?.remove();"><b>My</b> Comedians</button>
        <button onclick="document.querySelector('.venue-source-tab[data-source=comedians]')?.click();document.getElementById('search-popup-overlay')?.remove();"><b>All</b> Comedians</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  const esc = s => String(s).replace(/'/g, "\\'");
  const escHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const input = document.getElementById('search-popup-input');
  input.focus();
  const TYPE_LABEL = { comedian: 'Comedian', show: 'Show', venue: 'Venue' };
  const TYPE_RANK = { comedian: 0, show: 1, venue: 2 };
  input.addEventListener('input', () => {
    const q = input.value.toLowerCase().trim();
    const results = document.getElementById('search-popup-results');
    if (!q) { results.innerHTML = ''; return; }
    const matches = index
      .filter(it => it.label.toLowerCase().includes(q))
      .sort((a, b) => (TYPE_RANK[a.type] - TYPE_RANK[b.type]) || a.label.localeCompare(b.label))
      .slice(0, 10);
    // For comedians use exact filterByComedian; for shows/venues use free-text search.
    results.innerHTML = matches.map(it => {
      const action = it.type === 'comedian'
        ? `filterByComedian('${esc(it.label)}')`
        : `setSearchQuery('${esc(it.label)}')`;
      return `<button class="search-result-item" onclick="${action};document.getElementById('search-popup-overlay')?.remove();">${escHtml(it.label)}<span class="search-result-type">${TYPE_LABEL[it.type]}</span></button>`;
    }).join('') || `<button class="search-result-item" onclick="setSearchQuery('${esc(q)}');document.getElementById('search-popup-overlay')?.remove();">Search all for “${escHtml(q)}”</button>`;
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'Enter') {
      const q = input.value.trim();
      if (q) { setSearchQuery(q); close(); }
    }
  });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
}

// Expose functions needed by inline onclick handlers (terser mangles names)
window.openModal = openModal;
window.closeModal = closeModal;
window.modalCycle = modalCycle;
window.handleComedianClick = handleComedianClick;
window.copyPrefsUrl = copyPrefsUrl;
window.setVenue = setVenue;
window.setPref = setPref;
window.setStandRoom = setStandRoom;
window.setBigVenue = setBigVenue;
window.toggleAlertBtn = toggleAlertBtn;
window.filterByComedian = filterByComedian;
window.setSearchQuery = setSearchQuery;
window.clearSearch = clearSearch;
window.trackReserve = trackReserve;
window.removeAlert = removeAlert;
window.expandBioInPanel = expandBioInPanel;
window.showSearchPopup = showSearchPopup;
window.pwaInstall = pwaInstall;

// In-place refresh used by pull-to-refresh: refetch data sources, re-parse
// cellar HTML, re-render the current view without resetting tab/date filters.
async function refreshShowsInPlace() {
  try {
    const [batchData] = await Promise.all([
      fetchWithTimeout(STATIC_CELLAR, {}, 5000).then(r => r.json())
        .catch(() => fetchWithTimeout(`${API_BATCH_URL}?days=${dates.length}`, {}, 15000).then(r => r.json()))
        .catch(() => null),
      fetchTheStand(),
      fetchBigShows(),
      fetchNYCC(),
      fetchGotham(),
      fetchStandupNY(),
      fetchUnionHall(),
      fetchAvailability()
    ]);
    if (batchData?.results) {
      dates.forEach(d => {
        const dateStr = formatDateParam(d);
        const dayData = batchData.results[dateStr];
        const html = dayData?.show?.html || '';
        if (html) allData[dateStr] = parseShows(html, dateStr);
      });
    }
    renderShows();
  } catch (e) {
    console.error('refreshShowsInPlace failed:', e);
  }
}

// === App Settings (brand color, defaults, filters, unified share/import, QR, toast) ===
(function setupAppSettings(){
  const KEY = 'tonight-nyc-settings';
  const DEFAULTS = {
    accent: '#e63636',
    defaultTab: 'all',
    scheduleDay: 'all',
    neighborhood: 'all',
    soldOutMode: 'all',
    timeFilter: 'any',
    sort: 'none',
    bioMode: 'none',
    ratingsMode: 'off',
    priceMode: 'off',   // 'off' hides the price chip on club cards (Big Shows keep their own)
    hiddenTabs: [],   // venue-source-tab data-source values the user hid
    hiddenTools: [],  // toolbar control ids the user hid
    // Venue item-types NOT shown in the "All" feed (each toggle-able in Settings).
    // Gotham never publishes names (blank "All-Stars" cards) and the poster
    // venues have thinner data, so they're off by default; core clubs + big
    // marquee shows stay on. Values match renderAllVenues() item.type tokens.
    allHidden: ['standupny', 'union-hall', 'gotham', 'nycc'],
  };
  const PILL_GROUPS = {
    defaultTab: 'default-tab-pills',
    scheduleDay: 'default-schedule-pills',
    neighborhood: 'default-neighborhood-pills',
    soldOutMode: 'default-soldout-pills',
    timeFilter: 'default-time-pills',
    sort: 'default-sort-pills',
    bioMode: 'default-bio-pills',
    ratingsMode: 'default-ratings-pills',
    priceMode: 'default-price-pills',
  };
  // Mirror selects (hidden) we keep so external code that polls these IDs still works.
  const MIRROR_SELECTS = {
    defaultTab: 'default-tab-select',
    soldOutMode: 'default-soldout-mode',
    timeFilter: 'default-time-filter',
    sort: 'default-sort',
    bioMode: 'default-bio-mode',
  };

  function load(){
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY)) || {}); }
    catch { return { ...DEFAULTS }; }
  }
  function save(s){
    localStorage.setItem(KEY, JSON.stringify(s));
    if (typeof window.__tonightNycQueueSync === 'function') window.__tonightNycQueueSync();
  }
  function isDefault(s){
    for (const k of Object.keys(DEFAULTS)) {
      if (Array.isArray(DEFAULTS[k])) {
        if ((s[k] || []).length !== DEFAULTS[k].length) return false;
      } else if (s[k] !== DEFAULTS[k]) {
        return false;
      }
    }
    return true;
  }

  // Show/hide venue tabs + toolbar controls per the user's settings. A hidden
  // active tab falls back to All Venues so the schedule is never left blank.
  function applyVisibility(s){
    const hiddenTabs = s.hiddenTabs || [];
    document.querySelectorAll('.venue-source-tab').forEach(tab => {
      const src = tab.dataset.source;
      if (src === 'all') return; // All Venues is always available
      tab.style.display = hiddenTabs.includes(src) ? 'none' : '';
    });
    if (typeof activeSource !== 'undefined' && activeSource !== 'all' && hiddenTabs.includes(activeSource)) {
      activeSource = 'all';
      if (typeof syncUrlToSource === 'function') syncUrlToSource('all');
    }
    const hiddenTools = s.hiddenTools || [];
    ['quick-mode-label', 'big-pics-toggle', 'soldout-filter', 'sort-select', 'search-btn', 'filters-toggle']
      .forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = hiddenTools.includes(id) ? 'none' : '';
      });
  }

  // ---- Unified share encoding (prefs + settings) using CompressionStream when available ----
  function b64uEncode(bytes){
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64uDecode(str){
    let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function compressJson(obj){
    const json = JSON.stringify(obj);
    if (typeof CompressionStream === 'undefined') {
      // Fallback: plain base64 of UTF-8
      const enc = new TextEncoder().encode(json);
      return 'r' + b64uEncode(enc); // 'r' prefix = raw (uncompressed)
    }
    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    return 'd' + b64uEncode(bytes); // 'd' prefix = deflate-raw
  }
  async function decompressJson(str){
    if (!str) return null;
    try {
      const prefix = str[0];
      const body = str.slice(1);
      const bytes = b64uDecode(body);
      if (prefix === 'r') return JSON.parse(new TextDecoder().decode(bytes));
      if (prefix === 'd') {
        if (typeof DecompressionStream === 'undefined') return null;
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        const json = await new Response(stream).text();
        return JSON.parse(json);
      }
      return null;
    } catch { return null; }
  }

  function snapshotPrefs(){
    try {
      return typeof loadPrefs === 'function'
        ? loadPrefs()
        : (JSON.parse(localStorage.getItem('cellar-tonight-prefs')) || { faves: [], skips: [], likes: [] });
    } catch { return { faves: [], skips: [], likes: [] }; }
  }
  function writePrefs(p){
    if (typeof savePrefs === 'function') { savePrefs(p); return; }
    localStorage.setItem('cellar-tonight-prefs', JSON.stringify(p));
  }
  function buildPayload(){
    const prefs = snapshotPrefs();
    // Omit defaults from settings to keep payload small. Decoder fills in via DEFAULTS.
    const s = {};
    for (const k of Object.keys(DEFAULTS)) {
      if (settings[k] !== DEFAULTS[k]) s[k] = settings[k];
    }
    const p = {};
    if (prefs.faves?.length) p.f = prefs.faves;
    if (prefs.skips?.length) p.s = prefs.skips;
    if (prefs.likes?.length) p.l = prefs.likes;
    const out = {};
    if (Object.keys(s).length) out.s = s;
    if (Object.keys(p).length) out.p = p;
    return out;
  }
  async function buildShareLink(){
    const payload = buildPayload();
    if (Object.keys(payload).length === 0) {
      return window.location.origin + window.location.pathname;
    }
    const compressed = await compressJson(payload);
    return window.location.origin + window.location.pathname + '#cfg=' + compressed;
  }

  // ---- Hash import: handles #cfg= (new), #p= (legacy prefs), #s= (legacy settings) ----
  // Runs synchronously at script load so the imported state flows through normal init.
  let didImport = false;
  let priorSnapshot = null;
  async function tryImportFromHash(hashStr){
    if (!hashStr) return null;
    const cfgMatch = hashStr.match(/[#&]cfg=([^&]+)/);
    const pMatch = hashStr.match(/[#&]p=([A-Za-z0-9_-]+)/);
    const sMatch = hashStr.match(/[#&]s=([^&]+)/);
    if (cfgMatch) {
      const decoded = await decompressJson(cfgMatch[1]);
      if (!decoded) return null;
      return { prefs: decoded.p, settings: decoded.s };
    }
    if (pMatch && typeof decompressPrefs === 'function') {
      try {
        const prefs = await decompressPrefs(pMatch[1]);
        return { prefs: { f: prefs.faves, s: prefs.skips, l: prefs.likes } };
      } catch { /* ignore */ }
    }
    if (sMatch) {
      // Legacy #s= was plain base64 of settings JSON
      try {
        const bytes = b64uDecode(sMatch[1]);
        const json = new TextDecoder().decode(bytes);
        return { settings: JSON.parse(json) };
      } catch { /* ignore */ }
    }
    return null;
  }

  function pickPrefsFromImport(p){
    if (!p) return null;
    return {
      faves: p.f || p.faves || [],
      skips: p.s || p.skips || [],
      likes: p.l || p.likes || [],
    };
  }

  // ---- Visual application ----
  function setFavicon(color){
    const svg = `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path fill="${color}" d="m0 0h32v32h-32z"/><text fill="#fff" font-family="Helvetica,-apple-system,BlinkMacSystemFont,sans-serif" font-size="19" font-weight="700" text-anchor="middle" x="16" y="23">TN</text></svg>`;
    const url = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
    document.querySelectorAll('link[rel="icon"]').forEach(l => l.href = url);
  }
  function resetFavicon(){
    document.querySelectorAll('link[rel="icon"]').forEach(l => l.href = 'favicon.svg');
  }
  function applyAccent(s){
    document.documentElement.style.setProperty('--accent', s.accent);
    if (s.accent !== DEFAULTS.accent) setFavicon(s.accent); else resetFavicon();
  }

  // Resolve "schedule day" setting → activeDate value.
  function resolveScheduleDay(value){
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const now = new Date();
    if (value === 'today') return fmt(now);
    if (value === 'tomorrow') { const t = new Date(now); t.setDate(t.getDate()+1); return fmt(t); }
    if (value === 'weekend') {
      const d = new Date(now);
      const dow = d.getDay(); // 0=Sun, 6=Sat
      if (dow === 0 || dow === 6) return fmt(d);
      const daysUntilSat = (6 - dow + 7) % 7;
      d.setDate(d.getDate() + daysUntilSat);
      return fmt(d);
    }
    return 'all';
  }

  // Apply filter defaults to the live toolbar controls so the first render reflects them.
  function applyFilterDefaults(s){
    // Time filter
    const tfVisible = document.getElementById('time-filter-visible');
    const tfHidden = document.getElementById('time-filter');
    if (tfHidden && s.timeFilter) tfHidden.value = s.timeFilter;
    if (tfVisible && s.timeFilter) tfVisible.value = s.timeFilter;
    // Sort
    const sortSel = document.getElementById('sort-select');
    if (sortSel && s.sort) sortSel.value = s.sort;
    // Bio mode
    const bioSel = document.getElementById('bio-mode');
    if (bioSel && s.bioMode) bioSel.value = s.bioMode;
    // Ratings (quick-mode)
    const qm = document.getElementById('quick-mode');
    if (qm) qm.checked = s.ratingsMode === 'on';
    // Neighborhood
    if (typeof activeNeighborhood !== 'undefined' && s.neighborhood) {
      activeNeighborhood = s.neighborhood;
    }
    // Schedule day → activeDate
    if (typeof activeDate !== 'undefined' && s.scheduleDay) {
      activeDate = resolveScheduleDay(s.scheduleDay);
    }
  }

  // ---- Synchronous import → save → strip-hash, then load merged settings ----
  // (Runs in a top-level async IIFE — but we need it to complete BEFORE init resumes
  //  from its first `await`. We trigger it sync and let it set localStorage immediately
  //  on the synchronous portion via fallback when CompressionStream is unavailable;
  //  for the compressed path we rely on the loadPrefsFromHash awaited in init to
  //  read what we wrote.)
  (async function importFromHashOnLoad(){
    const hashStr = window.location.hash;
    const imported = await tryImportFromHash(hashStr);
    if (!imported) return;
    priorSnapshot = { prefs: snapshotPrefs(), settings: load() };
    if (imported.settings) {
      const merged = Object.assign({}, DEFAULTS, imported.settings);
      save(merged);
      Object.assign(settings, merged);
      applyAccent(settings);
      // If init has already mounted, re-apply filter defaults now.
      applyFilterDefaults(settings);
      // Sold-out filter dropdown:
      const soldSelNow = document.getElementById('soldout-filter');
      if (soldSelNow) soldSelNow.value = settings.soldOutMode || 'all';
      const hideCbNow = document.getElementById('hide-sold-out');
      if (hideCbNow) hideCbNow.checked = settings.soldOutMode === 'hide';
    }
    const prefs = pickPrefsFromImport(imported.prefs);
    if (prefs && (prefs.faves.length || prefs.skips.length || prefs.likes.length)) {
      writePrefs(prefs);
    }
    didImport = true;
    // Strip cfg/p/s from the hash.
    const cleaned = window.location.hash
      .replace(/[#&]?cfg=[^&]+/, '')
      .replace(/[#&]?p=[^&]+/, '')
      .replace(/[#&]?s=[^&]+/, '')
      .replace(/^#&/, '#');
    history.replaceState(null, '', urlKeepingSearch(cleaned === '#' ? '' : cleaned));
    // Toast (after a tick so the modal/render is up).
    setTimeout(() => {
      showImportToast(imported);
      if (typeof renderShows === 'function') renderShows();
      if (typeof updateShareBtn === 'function') updateShareBtn();
    }, 200);
  })();

  const settings = load();
  applyAccent(settings);

  // Bridge for render.js: which venue types are hidden from the "All" feed.
  // Falls back to DEFAULTS so the feed is correct even if called very early.
  window.allFeedHidden = () => (settings && settings.allHidden) || DEFAULTS.allHidden;
  // Bridge for render.js: whether club-show price chips are shown (off by default).
  window.showClubPrices = () => !!(settings && settings.priceMode === 'on');

  // Pre-set the venue tab before init's first render. activeSource is declared in data.js.
  if (settings.defaultTab && typeof activeSource !== 'undefined') {
    activeSource = settings.defaultTab;
  }
  applyFilterDefaults(settings);
  applyVisibility(settings);
  const soldSel = document.getElementById('soldout-filter');
  if (soldSel && settings.soldOutMode) soldSel.value = settings.soldOutMode;
  const hideCb = document.getElementById('hide-sold-out');
  if (hideCb) hideCb.checked = settings.soldOutMode === 'hide';

  // ---- DOM refs ----
  const overlay = document.getElementById('app-settings-overlay');
  const openBtn = document.getElementById('header-settings');
  const closeBtn = document.getElementById('app-settings-close');
  const doneBtn = document.getElementById('app-settings-done');
  const swatches = document.getElementById('color-swatches');
  const custom = document.getElementById('color-custom-input');
  const resetColorBtn = document.getElementById('reset-color');
  const shareBtn = document.getElementById('copy-settings-link');
  const qrBtn = document.getElementById('show-settings-qr');
  const resetAllBtn = document.getElementById('reset-all-settings');
  const importInput = document.getElementById('settings-import-url');
  const importGoBtn = document.getElementById('settings-import-go');
  const importStatus = document.getElementById('settings-import-status');
  const qrOverlay = document.getElementById('settings-qr-overlay');
  const qrCloseBtn = document.getElementById('settings-qr-close');
  const qrCanvas = document.getElementById('settings-qr-canvas');
  const qrUrlOut = document.getElementById('settings-qr-url');

  // ---- Pill / swatch refresh helpers ----
  function refreshPills(key){
    const groupId = PILL_GROUPS[key];
    if (!groupId) return;
    const group = document.getElementById(groupId);
    if (!group) return;
    const value = String(settings[key] ?? DEFAULTS[key]);
    group.querySelectorAll('.settings-pill').forEach(p => {
      p.setAttribute('aria-checked', p.dataset.value === value ? 'true' : 'false');
    });
    // Mirror into hidden select
    const mirrorId = MIRROR_SELECTS[key];
    if (mirrorId) {
      const sel = document.getElementById(mirrorId);
      if (sel) sel.value = value;
    }
  }
  function refreshSwatches(){
    // Position the brand-color slider thumb at the closest point to the current
    // accent. (Preset dots + gradient are built once when handlers are wired.)
    const sl = document.getElementById('color-slider');
    if (sl && typeof nearestVal === 'function') sl.value = nearestVal(settings.accent || DEFAULTS.accent);
  }
  function refreshShareUI(){
    const show = !isDefault(settings) || hasAnyPrefs();
    if (shareBtn) {
      shareBtn.style.display = show ? '' : 'none';
      shareBtn.textContent = 'Copy my setup';
    }
    if (qrBtn) qrBtn.style.display = show ? '' : 'none';
    if (typeof updateShareBtn === 'function') updateShareBtn();
  }
  function hasAnyPrefs(){
    const p = snapshotPrefs();
    return (p.faves?.length || 0) + (p.skips?.length || 0) + (p.likes?.length || 0) > 0;
  }
  function persist(){
    save(settings);
    refreshShareUI();
  }

  function syncToolbarFromSettings(){
    // Push current settings.* into live toolbar controls + re-render.
    applyFilterDefaults(settings);
    applyVisibility(settings);
    if (soldSel) soldSel.value = settings.soldOutMode;
    if (hideCb) hideCb.checked = settings.soldOutMode === 'hide';
    // Switch venue tab + reset date when starting tab changes.
    if (typeof activeSource !== 'undefined' && settings.defaultTab) {
      activeSource = settings.defaultTab;
      if (typeof syncUrlToSource === 'function') syncUrlToSource(activeSource);
    }
    if (typeof renderSourceTabs === 'function') renderSourceTabs();
    if (typeof renderTabs === 'function') renderTabs();
    if (typeof updateFooterInfo === 'function') updateFooterInfo();
    if (typeof updateResetBtn === 'function') updateResetBtn();
    if (typeof renderShows === 'function') renderShows();
  }

  function openSettings(){
    if (!overlay) return;
    if (custom) custom.value = settings.accent;
    Object.keys(PILL_GROUPS).forEach(refreshPills);
    refreshToggles('visible-tabs-toggles', 'tab', 'hiddenTabs');
    refreshToggles('visible-tools-toggles', 'tool', 'hiddenTools');
    refreshToggles('all-venues-toggles', 'allvenue', 'allHidden');
    refreshSwatches();
    refreshShareUI();
    if (importStatus) importStatus.textContent = '';
    if (importInput) importInput.value = '';
    overlay.classList.remove('hidden');
  }
  function closeSettings(){ overlay?.classList.add('hidden'); }

  openBtn?.addEventListener('click', openSettings);
  closeBtn?.addEventListener('click', closeSettings);
  doneBtn?.addEventListener('click', closeSettings);
  overlay?.addEventListener('click', (e) => { if (e.target === overlay) closeSettings(); });

  // ---- Brand color (gradient slider + preset dots) ----
  const PRESETS = ['#e63636', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff'];
  const colorSlider = document.getElementById('color-slider');
  const presetMarks = document.getElementById('color-preset-marks');
  const hex2rgb = h => { h = (h || '').replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0); };
  const rgb2hex = a => '#' + a.map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
  const colorAt = t => { // t in 0..1 across the preset gradient
    const seg = t * (PRESETS.length - 1);
    const i = Math.min(PRESETS.length - 2, Math.floor(seg));
    const f = seg - i, a = hex2rgb(PRESETS[i]), b = hex2rgb(PRESETS[i + 1]);
    return rgb2hex(a.map((v, k) => v + (b[k] - v) * f));
  };
  const nearestVal = hex => { // slider value (0..1000) closest to a color
    const target = hex2rgb(hex); let best = 0, bd = Infinity;
    for (let v = 0; v <= 1000; v += 4) {
      const c = hex2rgb(colorAt(v / 1000));
      const d = c.reduce((s, x, k) => s + (x - target[k]) ** 2, 0);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  };
  if (colorSlider) colorSlider.style.background =
    `linear-gradient(to right, ${PRESETS.map((c, i) => `${c} ${i / (PRESETS.length - 1) * 100}%`).join(', ')})`;
  if (presetMarks) presetMarks.innerHTML = PRESETS.map((c, i) =>
    `<button type="button" class="color-preset-mark" data-color="${c}" style="left:${i / (PRESETS.length - 1) * 100}%;--c:${c}" aria-label="Preset color ${i + 1}"></button>`).join('');

  colorSlider?.addEventListener('input', () => {
    settings.accent = colorAt(colorSlider.value / 1000);
    persist(); applyAccent(settings);
    if (custom) custom.value = settings.accent;
  });
  presetMarks?.addEventListener('click', (e) => {
    const m = e.target.closest('.color-preset-mark');
    if (!m) return;
    settings.accent = m.dataset.color;
    if (colorSlider) colorSlider.value = nearestVal(settings.accent);
    persist(); applyAccent(settings);
    if (custom) custom.value = settings.accent;
  });
  custom?.addEventListener('input', () => {
    settings.accent = custom.value;
    persist(); applyAccent(settings); refreshSwatches();
  });
  resetColorBtn?.addEventListener('click', () => {
    settings.accent = DEFAULTS.accent;
    persist(); applyAccent(settings);
    if (custom) custom.value = settings.accent;
    refreshSwatches();
  });

  // ---- Pill groups (all default-* sections) — generic handler ----
  Object.entries(PILL_GROUPS).forEach(([key, groupId]) => {
    const group = document.getElementById(groupId);
    group?.addEventListener('click', (e) => {
      const pill = e.target.closest('.settings-pill');
      if (!pill) return;
      settings[key] = pill.dataset.value;
      persist();
      refreshPills(key);
      // Live-apply the change to the home page so the user sees the effect immediately.
      syncToolbarFromSettings();
    });
  });

  // ---- Visibility toggle chips (venue tabs + toolbar controls) — multi-select ----
  // Each chip is a switch: aria-checked=true means SHOWN. The settings store the
  // HIDDEN ids, so the app defaults to showing everything.
  function refreshToggles(groupId, attr, hiddenKey){
    const group = document.getElementById(groupId);
    if (!group) return;
    const hidden = settings[hiddenKey] || [];
    group.querySelectorAll('.settings-pill').forEach(chip => {
      chip.setAttribute('aria-checked', hidden.includes(chip.dataset[attr]) ? 'false' : 'true');
    });
  }
  function wireToggles(groupId, attr, hiddenKey){
    const group = document.getElementById(groupId);
    group?.addEventListener('click', (e) => {
      const chip = e.target.closest('.settings-pill');
      if (!chip) return;
      const id = chip.dataset[attr];
      const hidden = new Set(settings[hiddenKey] || []);
      if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
      settings[hiddenKey] = [...hidden];
      persist();
      refreshToggles(groupId, attr, hiddenKey);
      applyVisibility(settings);
      // Re-render so a freshly hidden active tab (now switched to All) repaints.
      if (typeof renderSourceTabs === 'function') renderSourceTabs();
      if (typeof renderShows === 'function') renderShows();
    });
  }
  wireToggles('visible-tabs-toggles', 'tab', 'hiddenTabs');
  wireToggles('visible-tools-toggles', 'tool', 'hiddenTools');
  wireToggles('all-venues-toggles', 'allvenue', 'allHidden');

  // ---- Copy share link ----
  shareBtn?.addEventListener('click', async () => {
    const url = await buildShareLink();
    try {
      await navigator.clipboard.writeText(url);
      shareBtn.textContent = 'Copied!';
      setTimeout(() => { shareBtn.textContent = 'Copy my setup'; }, 1800);
    } catch {
      shareBtn.textContent = 'Copy failed';
      setTimeout(() => { shareBtn.textContent = 'Copy my setup'; }, 1800);
    }
  });

  // ---- QR ----
  async function loadQrLib(){
    if (window.qrcode) return window.qrcode;
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js';
      s.onload = () => resolve(window.qrcode);
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  qrBtn?.addEventListener('click', async () => {
    if (!qrOverlay) return;
    qrCanvas.innerHTML = '<p style="color:var(--text-dim);text-align:center;">Generating…</p>';
    qrOverlay.classList.remove('hidden');
    try {
      const qrcode = await loadQrLib();
      const url = await buildShareLink();
      qrUrlOut.textContent = url;
      // Build QR with error-correction L for max data capacity; size 0 = auto.
      const qr = qrcode(0, 'L');
      qr.addData(url);
      qr.make();
      qrCanvas.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 4, scalable: true });
    } catch (e) {
      qrCanvas.innerHTML = '<p style="color:var(--accent);">Could not load QR generator.</p>';
    }
  });
  qrCloseBtn?.addEventListener('click', () => qrOverlay?.classList.add('hidden'));
  qrOverlay?.addEventListener('click', (e) => { if (e.target === qrOverlay) qrOverlay.classList.add('hidden'); });

  // ---- Import ----
  importGoBtn?.addEventListener('click', async () => {
    const raw = (importInput?.value || '').trim();
    if (!raw) return;
    // Extract hash portion from full URL or accept bare hash.
    let hashPart = raw;
    const hashIdx = raw.indexOf('#');
    if (hashIdx >= 0) hashPart = raw.slice(hashIdx);
    else if (!/^cfg=|^p=|^s=/.test(raw)) hashPart = '#' + raw;
    else hashPart = '#' + raw;
    const imported = await tryImportFromHash(hashPart);
    if (!imported) {
      if (importStatus) { importStatus.style.color = 'var(--accent)'; importStatus.textContent = 'Could not read that link.'; }
      return;
    }
    priorSnapshot = { prefs: snapshotPrefs(), settings: load() };
    let summary = [];
    if (imported.settings) {
      const merged = Object.assign({}, DEFAULTS, imported.settings);
      save(merged);
      Object.assign(settings, merged);
      applyAccent(settings);
      syncToolbarFromSettings();
      summary.push('settings');
    }
    const prefsIn = pickPrefsFromImport(imported.prefs);
    if (prefsIn && (prefsIn.faves.length || prefsIn.skips.length || prefsIn.likes.length)) {
      // Merge with existing, like the prefs modal import does.
      const current = snapshotPrefs();
      const merged = {
        faves: [...new Set([...(current.faves || []), ...prefsIn.faves])],
        skips: [...new Set([...(current.skips || []), ...prefsIn.skips])],
        likes: [...new Set([...(current.likes || []), ...prefsIn.likes])],
      };
      writePrefs(merged);
      summary.push(`${prefsIn.faves.length} faves, ${prefsIn.skips.length} skips`);
    }
    if (importStatus) {
      importStatus.style.color = 'var(--text-dim)';
      importStatus.textContent = `Imported: ${summary.join(' · ') || 'nothing'}.`;
    }
    if (importInput) importInput.value = '';
    // Refresh modal UI
    openSettings();
    if (typeof renderShows === 'function') renderShows();
    if (typeof updateShareBtn === 'function') updateShareBtn();
    showImportToast(imported);
  });

  // ---- Toast ----
  const toast = document.getElementById('settings-toast');
  const toastMsg = document.getElementById('settings-toast-msg');
  const toastUndo = document.getElementById('settings-toast-undo');
  const toastClose = document.getElementById('settings-toast-close');
  let toastTimer = null;
  function hideToast(){ toast?.classList.add('hidden'); if (toastTimer) clearTimeout(toastTimer); toastTimer = null; }
  function showImportToast(imported){
    if (!toast) return;
    const parts = [];
    if (imported.settings) parts.push('settings');
    const prefsIn = pickPrefsFromImport(imported.prefs);
    if (prefsIn && (prefsIn.faves.length || prefsIn.skips.length || prefsIn.likes.length)) parts.push('faves');
    if (parts.length === 0) return;
    toastMsg.textContent = `Applied shared ${parts.join(' + ')}.`;
    toast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 6000);
  }
  toastUndo?.addEventListener('click', () => {
    if (!priorSnapshot) { hideToast(); return; }
    save(priorSnapshot.settings);
    Object.assign(settings, priorSnapshot.settings);
    applyAccent(settings);
    syncToolbarFromSettings();
    writePrefs(priorSnapshot.prefs);
    priorSnapshot = null;
    refreshShareUI();
    if (typeof renderShows === 'function') renderShows();
    hideToast();
  });
  toastClose?.addEventListener('click', hideToast);

  // ---- Reset all ----
  resetAllBtn?.addEventListener('click', () => {
    if (!confirm('Reset all app settings to defaults? Your faves and skips are kept.')) return;
    Object.assign(settings, DEFAULTS);
    persist();
    applyAccent(settings);
    if (custom) custom.value = settings.accent;
    Object.keys(PILL_GROUPS).forEach(refreshPills);
    refreshSwatches();
    syncToolbarFromSettings();
  });

  // Initial visibility of share + qr buttons after first render.
  setTimeout(refreshShareUI, 200);

  // Expose for the share button in the header.
  window.__tonightNycBuildShareLink = buildShareLink;
  window.__tonightNycHasNonDefault = () => !isDefault(settings) || hasAnyPrefs();
})();
// Optional account + cross-device sync. Anonymous use remains entirely local.
(function setupAccountSync(){
  const PREFS_KEY = 'cellar-tonight-prefs';
  const SETTINGS_KEY = 'tonight-nyc-settings';
  const SYNC_META_KEY = 'tonight-nyc-sync-meta';
  const SYNC_BACKUP_KEY = 'tonight-nyc-sync-backup';
  // Last answer syncStoreButton got, so the inline script in index.html can
  // apply it before first paint instead of after /api/me comes back.
  const STORE_HIDDEN_KEY = 'tonight-nyc-store-hidden';
  let signedIn = false;
  let pushTimer = null;
  let lastPull = 0;

  const status = document.getElementById('account-status');
  const signedOut = document.getElementById('account-signed-out');
  const signedInBox = document.getElementById('account-signed-in');
  const emailOut = document.getElementById('account-email');
  const signInBtn = document.getElementById('account-apple-signin');
  const googleBtn = document.getElementById('account-google-signin');
  const emailForm = document.getElementById('account-email-form');
  const emailRequestRow = document.getElementById('account-email-request-row');
  const emailCodeRow = document.getElementById('account-email-code-row');
  const emailInput = document.getElementById('account-email-input');
  const emailCode = document.getElementById('account-email-code');
  const emailSendBtn = document.getElementById('account-email-send');
  const emailVerifyBtn = document.getElementById('account-email-verify');
  const emailChangeBtn = document.getElementById('account-email-change');
  const linkActions = document.getElementById('account-link-actions');
  const linkAppleBtn = document.getElementById('account-link-apple');
  const linkGoogleBtn = document.getElementById('account-link-google');
  const linkEmailBtn = document.getElementById('account-link-email');
  const signOutBtn = document.getElementById('account-signout');
  const deleteBtn = document.getElementById('account-delete');
  const accountSection = document.querySelector('.account-section');

  function readJson(key, fallback){
    try { return JSON.parse(localStorage.getItem(key)) || fallback; }
    catch { return fallback; }
  }

  function localPayload(){
    const rawPrefs = readJson(PREFS_KEY, {});
    return {
      prefs: {
        faves: Array.isArray(rawPrefs.faves) ? rawPrefs.faves : [],
        skips: Array.isArray(rawPrefs.skips) ? rawPrefs.skips : [],
        likes: Array.isArray(rawPrefs.likes) ? rawPrefs.likes : [],
      },
      settings: readJson(SETTINGS_KEY, {}),
    };
  }

  function samePayload(a, b){
    return JSON.stringify(a?.prefs || {}) === JSON.stringify(b?.prefs || {}) &&
      JSON.stringify(a?.settings || {}) === JSON.stringify(b?.settings || {});
  }

  function setStatus(message, error){
    if (!status) return;
    status.textContent = message || '';
    status.classList.toggle('account-error', Boolean(error));
  }

  function renderAuth(auth){
    signedIn = Boolean(auth?.signedIn);
    const appleAvailable = auth?.providers?.apple !== false && (!isNative() || !!nativeAppleBridge());
    const googleAvailable = auth?.providers?.google === true && (!isNative() || !!nativeGoogleBridge());
    const emailAvailable = auth?.providers?.email === true;
    const linked = Array.isArray(auth?.linkedProviders) && auth.linkedProviders.length
      ? auth.linkedProviders
      : auth?.provider ? [auth.provider] : [];
    if (signInBtn) signInBtn.hidden = !appleAvailable;
    if (googleBtn) googleBtn.hidden = !googleAvailable;
    if (signedOut) signedOut.hidden = signedIn || (!appleAvailable && !googleAvailable && !emailAvailable);
    if (signedInBox) signedInBox.hidden = !signedIn;
    // Signed in, the email form is the *link* flow, not a sign-in prompt: it
    // stays collapsed behind "Link email" so an Apple/Google account never shows
    // an empty "Email address / Email me a code" box under "Signed in as …".
    if (emailForm) emailForm.hidden = !emailAvailable || signedIn;
    if (emailOut) emailOut.textContent = auth?.email || 'your account';
    if (linkAppleBtn) linkAppleBtn.hidden = !signedIn || !appleAvailable || linked.includes('apple');
    if (linkGoogleBtn) linkGoogleBtn.hidden = !signedIn || !googleAvailable || linked.includes('google');
    if (linkEmailBtn) linkEmailBtn.hidden = !signedIn || !emailAvailable || linked.includes('email');
    if (linkActions) {
      linkActions.hidden = linkAppleBtn?.hidden !== false &&
        linkGoogleBtn?.hidden !== false &&
        linkEmailBtn?.hidden !== false;
    }
    syncStoreButton(auth);
    if (signedIn) setStatus('Synced automatically.');
    else if (!appleAvailable && !googleAvailable && !emailAvailable) setStatus('Account sync is not configured yet.');
    else setStatus('Sign in to sync your comedians and settings across devices.');
  }

  async function pushNow(keepalive){
    if (!signedIn) return;
    const response = await fetch('/api/prefs', {
      method: 'PUT',
      credentials: 'include',
      headers: tnHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(localPayload()),
      keepalive: Boolean(keepalive),
    });
    if (!response.ok) throw new Error(`sync failed: ${response.status}`);
    const data = await response.json();
    localStorage.setItem(SYNC_META_KEY, JSON.stringify({ updatedAt: data.updatedAt || null }));
    setStatus('Synced automatically.');
  }

  function queueSync(){
    if (!signedIn) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      pushNow(false).catch(() => setStatus('Saved on this device; sync will retry.', true));
    }, 800);
  }
  window.__tonightNycQueueSync = queueSync;

  function flushSync(){
    if (!pushTimer) return;
    clearTimeout(pushTimer);
    pushTimer = null;
    pushNow(true).catch(() => {});
  }

  async function pullRemote(){
    if (!signedIn) return;
    lastPull = Date.now();
    const response = await fetch('/api/prefs', { credentials: 'include', headers: tnHeaders() });
    if (!response.ok) throw new Error(`sync failed: ${response.status}`);
    const { sync } = await response.json();
    if (!sync) {
      await pushNow(false);
      return;
    }
    const remote = { prefs: sync.prefs || {}, settings: sync.settings || {} };
    const local = localPayload();
    localStorage.setItem(SYNC_META_KEY, JSON.stringify({ updatedAt: sync.updatedAt || null }));
    if (samePayload(local, remote)) return;
    localStorage.setItem(SYNC_BACKUP_KEY, JSON.stringify({ ...local, savedAt: new Date().toISOString() }));
    localStorage.setItem(PREFS_KEY, JSON.stringify(remote.prefs));
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(remote.settings));
    window.location.reload();
  }

  function isNative(){
    return !!window.Capacitor?.isNativePlatform?.();
  }

  // Mirrors hsPlatform() in HideScore's src/lib/prefsSync.ts. The native shells
  // load tonightnyc.com remotely, so the server cannot tell an app open from a
  // browser visit without this — it is sent as X-TN-Client and read by
  // platformOf() in server/account-auth.js.
  function tnPlatform(){
    const cap = window.Capacitor;
    if (!cap?.isNativePlatform?.()) return 'web';
    return cap.getPlatform?.() === 'android' ? 'android' : 'ios';
  }

  function tnHeaders(extra){
    return Object.assign({ 'X-TN-Client': tnPlatform() }, extra || {});
  }

  // Once an account has been used inside the downloaded app on either platform
  // there is no point advertising the store to it, so the header button retires
  // itself for good. Anonymous visitors keep seeing it — we have no way to know
  // they installed. HideScore does the same thing but only checks iOS
  // (HomeContent.tsx: `!isNativeApp && !hasIosAccountUse`); Jacob asked for
  // either platform here, 2026-08-24.
  function syncStoreButton(auth){
    const platforms = auth?.platforms || {};
    const usedTheApp = Boolean(auth?.signedIn) && Boolean(platforms.ios || platforms.android);
    // Remember it. /api/me takes a second or so to answer for a signed-in
    // account, and until 2026-08-24 that was a second of App Store button
    // sitting in the header of someone who already had the app, followed by it
    // disappearing. The inline script next to the button in index.html replays
    // this before the first paint; this write is what gives it something to
    // replay. Written on every real answer, including false, so signing out on
    // another device brings the button back on the next load.
    try { localStorage.setItem(STORE_HIDDEN_KEY, usedTheApp ? '1' : '0'); } catch { /* private mode — the cache is an optimisation */ }
    const btn = document.getElementById('header-appstore');
    if (!btn) return;
    // Attribute only, never btn.style — .header-icon-btn sets `display: flex`,
    // which beats the UA's [hidden] rule, so the hiding is done by the
    // `.header-appstore-btn[hidden]` rule in style.css that outranks it.
    btn.hidden = usedTheApp;
  }

  function nativeAppleBridge(){
    const cap = window.Capacitor;
    if (!cap?.isNativePlatform?.()) return null;
    return cap.Plugins?.TonightAppleAuth || null;
  }

  function nativeGoogleBridge(){
    const cap = window.Capacitor;
    if (!cap?.isNativePlatform?.()) return null;
    return cap.Plugins?.TonightGoogleAuth || null;
  }

  function base64url(bytes){
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function googleVerifier(){
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return { verifier, challenge: base64url(new Uint8Array(digest)) };
  }

  async function waitForGoogleCallback(plugin){
    for (let attempt = 0; attempt < 240; attempt += 1) {
      const result = await plugin.consumeCallback?.();
      if (result?.callbackUrl) return result.callbackUrl;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error('Google sign-in timed out');
  }

  async function signIn(link){
    const cap = window.Capacitor;
    if (!cap?.isNativePlatform?.()) {
      window.location.href = `/api/auth/apple/login?returnTo=/${link ? '&link=1' : ''}`;
      return;
    }
    const plugin = nativeAppleBridge();
    if (!plugin) {
      if (accountSection) accountSection.hidden = true;
      return;
    }
    signInBtn.disabled = true;
    try {
      const nonce = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
      const result = await plugin.authorize({ nonce });
      const response = await fetch('/api/auth/apple/native', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identityToken: result?.identityToken,
          email: result?.email || null,
          nonce,
          link: Boolean(link),
        }),
      });
      if (!response.ok) throw new Error(`native sign-in failed: ${response.status}`);
      window.location.reload();
    } catch (error) {
      if (!/cancel|1001/i.test(String(error?.message || error))) {
        setStatus('Apple sign-in failed. Please try again.', true);
      }
      signInBtn.disabled = false;
    }
  }

  async function signInGoogle(link){
    const plugin = nativeGoogleBridge();
    if (!isNative()) {
      window.location.href = `/api/auth/google/login?returnTo=/${link ? '&link=1' : ''}`;
      return;
    }
    if (!plugin) return;
    googleBtn && (googleBtn.disabled = true);
    linkGoogleBtn && (linkGoogleBtn.disabled = true);
    try {
      const { verifier, challenge } = await googleVerifier();
      const start = new URL('/api/auth/google/login', window.location.origin);
      start.searchParams.set('returnTo', '/');
      start.searchParams.set('nativeChallenge', challenge);
      if (link) {
        const proofResponse = await fetch('/api/auth/google/native', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'link_token' }),
        });
        if (!proofResponse.ok) throw new Error('could not authorize account linking');
        const proof = await proofResponse.json();
        if (!proof.linkToken) throw new Error('server returned no link token');
        start.searchParams.set('nativeLinkToken', proof.linkToken);
      }
      const launched = await plugin.authorize({ url: start.toString(), callbackScheme: 'tonight-auth' });
      const callbackUrl = launched.callbackUrl || await waitForGoogleCallback(plugin);
      const callback = new URL(callbackUrl);
      const code = callback.searchParams.get('code');
      if (!code) throw new Error('Google returned no handoff code');
      const response = await fetch('/api/auth/google/native', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, verifier }),
      });
      if (!response.ok) throw new Error(`native sign-in failed: ${response.status}`);
      window.location.reload();
    } catch (error) {
      if (!/cancel/i.test(String(error?.message || error))) setStatus('Google sign-in failed. Please try again.', true);
      googleBtn && (googleBtn.disabled = false);
      linkGoogleBtn && (linkGoogleBtn.disabled = false);
    }
  }

  async function emailCodeStep(event){
    event.preventDefault();
    const verifying = emailCodeRow?.hidden === false;
    const button = verifying ? emailVerifyBtn : emailSendBtn;
    button && (button.disabled = true);
    try {
      const response = await fetch(verifying ? '/api/auth/email/verify' : '/api/auth/email/request', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailInput?.value || '', code: verifying ? emailCode?.value || '' : undefined }),
      });
      if (!response.ok) {
        if (response.status === 429) throw new Error('Too many tries. Wait a little and try again.');
        if (verifying && response.status === 401) throw new Error('That code is wrong or expired.');
        throw new Error(verifying ? 'Could not verify that code.' : 'Could not send a code.');
      }
      if (verifying) {
        window.location.reload();
        return;
      }
      if (emailRequestRow) emailRequestRow.hidden = true;
      if (emailCodeRow) emailCodeRow.hidden = false;
      emailInput && (emailInput.readOnly = true);
      emailCode?.focus();
      setStatus('Check your email for a six-digit code.');
    } catch (caught) {
      setStatus(caught?.message || 'Email sign-in failed. Please try again.', true);
    } finally {
      button && (button.disabled = false);
    }
  }

  async function signOut(){
    const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    if (response.ok) window.location.reload();
    else setStatus('Could not sign out. Please try again.', true);
  }

  async function deleteAccount(){
    if (!confirm('Permanently delete your account and synced data? Your favorites on this device will stay here.')) return;
    const typed = prompt('Type DELETE to confirm. This cannot be undone.');
    if (typed?.trim().toUpperCase() !== 'DELETE') return;
    const response = await fetch('/api/account', { method: 'DELETE', credentials: 'include' });
    if (response.ok) window.location.reload();
    else setStatus('Could not delete the account. Please try again.', true);
  }

  signInBtn?.addEventListener('click', () => signIn(false));
  googleBtn?.addEventListener('click', () => signInGoogle(false));
  emailForm?.addEventListener('submit', emailCodeStep);
  emailChangeBtn?.addEventListener('click', () => {
    if (emailRequestRow) emailRequestRow.hidden = false;
    if (emailCodeRow) emailCodeRow.hidden = true;
    if (emailInput) { emailInput.readOnly = false; emailInput.focus(); }
    if (emailCode) emailCode.value = '';
  });
  linkAppleBtn?.addEventListener('click', () => signIn(true));
  linkGoogleBtn?.addEventListener('click', () => signInGoogle(true));
  linkEmailBtn?.addEventListener('click', () => {
    // /api/auth/email/verify links onto the live session when one exists, so the
    // same two-step form doubles as "add email to this account".
    if (emailForm) emailForm.hidden = false;
    linkEmailBtn.hidden = true;
    if (emailRequestRow) emailRequestRow.hidden = false;
    if (emailCodeRow) emailCodeRow.hidden = true;
    if (emailInput) { emailInput.readOnly = false; emailInput.focus(); }
    setStatus('Enter an email to add it as another way into this account.');
  });
  signOutBtn?.addEventListener('click', signOut);
  deleteBtn?.addEventListener('click', deleteAccount);
  window.addEventListener('pagehide', flushSync);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSync();
    else if (signedIn && Date.now() - lastPull > 30000) pullRemote().catch(() => {});
  });

  (async () => {
    // The released native shell predates the Apple-auth bridge but loads the
    // current web bundle. Keep account controls out of that version until an
    // App Store build containing the bridge is actually available.
    const error = new URLSearchParams(window.location.search).get('auth_error');
    if (error) setStatus('Apple sign-in did not finish. Please try again.', true);
    try {
      const response = await fetch('/api/me', { credentials: 'include', headers: tnHeaders() });
      if (!response.ok) throw new Error('auth unavailable');
      const auth = await response.json();
      renderAuth(auth);
      if (auth.signedIn) await pullRemote();
    } catch {
      renderAuth({ signedIn: false, providers: { apple: false, google: false, email: false } });
    }
  })();
})();
