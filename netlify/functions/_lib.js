const DEFAULT_SETTINGS = {
  displaySymbol: 'XAUUSD',
  twelveDataSymbol: 'XAU/USD',
  timezone: 'Europe/London',
  restEnabled: true,
  websocketEnabled: false,
  normalWindows: [
    { name: 'Morning', start: '08:00', end: '11:00' },
    { name: 'Afternoon', start: '13:30', end: '16:00' }
  ],
  scanIntervalMinutes: 5,
  continueOutsideWindows: false,
  extendedFinishTime: '22:00',
  weekdaysOnly: true,
  timeframes: ['M5', 'M15', 'H1', 'D1'],
  outputSize: { M5: 120, M15: 120, H1: 120, D1: 30 },
  staleAfterMinutes: { M5: 7, M15: 20, H1: 75, D1: 1500, LIVE: 1 },
  dailyApiBudget: 800
};

const TD_INTERVALS = {
  M1: '1min',
  M5: '5min',
  M15: '15min',
  M30: '30min',
  H1: '1h',
  H4: '4h',
  D1: '1day'
};

function json(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...extraHeaders
    },
    body: JSON.stringify(body, null, 2)
  };
}

function cleanBaseUrl(value) {
  if (!value) return '';
  let v = String(value).trim();
  const idx = v.indexOf('https://');
  const idxHttp = v.indexOf('http://');
  if (idx > 0) v = v.slice(idx);
  if (idxHttp > 0 && idx === -1) v = v.slice(idxHttp);
  v = v.replace(/\/+$/, '');
  v = v.replace(/\/rest\/v1$/i, '');
  return v;
}

function getEnv() {
  const supabaseUrl = cleanBaseUrl(process.env.SUPABASE_URL);
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const twelveDataKey = process.env.TWELVE_DATA_API_KEY || '';
  const appTimezone = process.env.APP_TIMEZONE || 'Europe/London';
  return { supabaseUrl, serviceKey, twelveDataKey, appTimezone };
}

function validateSupabaseEnv() {
  const env = getEnv();
  if (!env.supabaseUrl || !/^https?:\/\/.+\.supabase\.co$/i.test(env.supabaseUrl)) {
    throw new Error('SUPABASE_URL is missing or invalid. Use base URL only, e.g. https://project.supabase.co');
  }
  if (!env.serviceKey) throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing.');
  return env;
}

async function supabaseFetch(path, options = {}) {
  const env = validateSupabaseEnv();
  const url = `${env.supabaseUrl}/rest/v1/${path.replace(/^\//, '')}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      apikey: env.serviceKey,
      authorization: `Bearer ${env.serviceKey}`,
      'content-type': 'application/json',
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = typeof data === 'string' ? data : JSON.stringify(data);
    throw new Error(`Supabase ${res.status}: ${msg}`);
  }
  return data;
}

async function getSettings() {
  try {
    const rows = await supabaseFetch('hub_settings?key=eq.default&select=value&limit=1');
    const saved = rows && rows[0] && rows[0].value ? rows[0].value : {};
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch (err) {
    // If schema not installed yet, return defaults so /api/health can still explain the problem.
    return { ...DEFAULT_SETTINGS, _settingsError: err.message };
  }
}

async function saveSettings(settings) {
  const clean = sanitizeSettings(settings);
  const payload = [{ key: 'default', value: clean, updated_at: new Date().toISOString() }];
  await supabaseFetch('hub_settings?on_conflict=key', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(payload)
  });
  return clean;
}

function sanitizeSettings(input = {}) {
  const base = { ...DEFAULT_SETTINGS, ...input };
  base.scanIntervalMinutes = clampInt(base.scanIntervalMinutes, 1, 60, 5);
  base.extendedFinishTime = normalizeTime(base.extendedFinishTime, '22:00');
  base.timezone = base.timezone || 'Europe/London';
  base.displaySymbol = base.displaySymbol || 'XAUUSD';
  base.twelveDataSymbol = base.twelveDataSymbol || 'XAU/USD';
  base.timeframes = Array.isArray(base.timeframes) && base.timeframes.length ? base.timeframes : DEFAULT_SETTINGS.timeframes;
  base.normalWindows = Array.isArray(base.normalWindows) && base.normalWindows.length ? base.normalWindows.map((w, i) => ({
    name: w.name || (i === 0 ? 'Morning' : 'Afternoon'),
    start: normalizeTime(w.start, i === 0 ? '08:00' : '13:30'),
    end: normalizeTime(w.end, i === 0 ? '11:00' : '16:00')
  })) : DEFAULT_SETTINGS.normalWindows;
  base.outputSize = { ...DEFAULT_SETTINGS.outputSize, ...(base.outputSize || {}) };
  base.staleAfterMinutes = { ...DEFAULT_SETTINGS.staleAfterMinutes, ...(base.staleAfterMinutes || {}) };
  base.restEnabled = !!base.restEnabled;
  base.websocketEnabled = !!base.websocketEnabled;
  base.continueOutsideWindows = !!base.continueOutsideWindows;
  base.weekdaysOnly = base.weekdaysOnly !== false;
  base.dailyApiBudget = clampInt(base.dailyApiBudget, 50, 100000, 800);
  return base;
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeTime(value, fallback) {
  const m = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  let h = Number(m[1]);
  let min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function localParts(date = new Date(), timezone = 'Europe/London') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(date).reduce((acc, p) => {
    if (p.type !== 'literal') acc[p.type] = p.value;
    return acc;
  }, {});
  const weekdayMap = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 0 };
  return {
    weekdayName: parts.weekday,
    weekday: weekdayMap[parts.weekday] ?? 0,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
    minutesOfDay: Number(parts.hour) * 60 + Number(parts.minute)
  };
}

function timeToMinutes(t) {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
}

function isWithinWindow(settings, now = new Date()) {
  const s = sanitizeSettings(settings);
  const lp = localParts(now, s.timezone);
  if (s.weekdaysOnly && (lp.weekday === 0 || lp.weekday === 6)) {
    return { active: false, reason: 'weekend_off', local: lp, windowName: null };
  }
  for (const w of s.normalWindows) {
    const start = timeToMinutes(w.start);
    const end = timeToMinutes(w.end);
    if (lp.minutesOfDay >= start && lp.minutesOfDay <= end) {
      return { active: true, reason: 'inside_normal_window', local: lp, windowName: w.name };
    }
  }
  if (s.continueOutsideWindows) {
    const firstStart = Math.min(...s.normalWindows.map(w => timeToMinutes(w.start)));
    const extendedEnd = timeToMinutes(s.extendedFinishTime);
    if (lp.minutesOfDay >= firstStart && lp.minutesOfDay <= extendedEnd) {
      return { active: true, reason: 'extended_scanning_enabled', local: lp, windowName: 'Extended' };
    }
  }
  return { active: false, reason: 'outside_active_windows', local: lp, windowName: null };
}

async function getLastRestRefresh() {
  const rows = await supabaseFetch('hub_refresh_log?mode=eq.rest&status=eq.success&select=completed_at&order=completed_at.desc&limit=1');
  return rows && rows[0] ? rows[0].completed_at : null;
}

async function getTodayCallCount(settings, now = new Date()) {
  const lp = localParts(now, settings.timezone || 'Europe/London');
  const startIso = new Date(`${lp.date}T00:00:00Z`).toISOString();
  const rows = await supabaseFetch(`hub_refresh_log?mode=eq.rest&status=eq.success&started_at=gte.${encodeURIComponent(startIso)}&select=calls_used`);
  return (rows || []).reduce((sum, r) => sum + (Number(r.calls_used) || 0), 0);
}

function isDue(settings, lastCompletedAt, now = new Date()) {
  if (!lastCompletedAt) return { due: true, reason: 'no_previous_refresh' };
  const last = new Date(lastCompletedAt).getTime();
  const ageMin = (now.getTime() - last) / 60000;
  const interval = Number(settings.scanIntervalMinutes || 5);
  return ageMin >= interval
    ? { due: true, reason: `due_after_${Math.round(ageMin * 10) / 10}_minutes`, ageMin }
    : { due: false, reason: `not_due_${Math.round(ageMin * 10) / 10}_minutes_old`, ageMin };
}

function parseTwelveDatetime(value) {
  if (!value) return null;
  if (/Z$|[+-]\d\d:?\d\d$/.test(value)) return new Date(value).toISOString();
  return new Date(String(value).replace(' ', 'T') + 'Z').toISOString();
}

function tdInterval(timeframe) {
  return TD_INTERVALS[timeframe] || timeframe;
}

async function insertLog(log) {
  const payload = [{
    started_at: log.started_at || new Date().toISOString(),
    completed_at: log.completed_at || new Date().toISOString(),
    status: log.status || 'info',
    mode: log.mode || 'rest',
    calls_used: Number(log.calls_used || 0),
    message: log.message || null,
    details: log.details || null
  }];
  try {
    await supabaseFetch('hub_refresh_log', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    console.error('Failed to insert hub_refresh_log:', err.message);
  }
}

function ageMinutes(iso, now = new Date()) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, (now.getTime() - t) / 60000);
}

module.exports = {
  DEFAULT_SETTINGS,
  TD_INTERVALS,
  tdInterval,
  json,
  cleanBaseUrl,
  getEnv,
  validateSupabaseEnv,
  supabaseFetch,
  getSettings,
  saveSettings,
  sanitizeSettings,
  isWithinWindow,
  getLastRestRefresh,
  getTodayCallCount,
  isDue,
  parseTwelveDatetime,
  insertLog,
  ageMinutes
};
