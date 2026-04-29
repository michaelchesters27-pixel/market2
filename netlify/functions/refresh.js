const {
  json,
  getEnv,
  supabaseFetch,
  getSettings,
  sanitizeSettings,
  isWithinWindow,
  getLastRestRefresh,
  getTodayCallCount,
  isDue,
  parseTwelveDatetime,
  tdInterval,
  insertLog
} = require('./_lib');

async function fetchTimeSeries({ apiKey, symbol, timeframe, outputSize }) {
  const interval = tdInterval(timeframe);
  const url = new URL('https://api.twelvedata.com/time_series');
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('interval', interval);
  url.searchParams.set('outputsize', String(outputSize || 120));
  url.searchParams.set('format', 'JSON');
  url.searchParams.set('timezone', 'UTC');
  url.searchParams.set('apikey', apiKey);

  const res = await fetch(url.toString(), { headers: { accept: 'application/json' } });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Twelve Data HTTP ${res.status}`);
  if (!data || data.status === 'error' || data.code) {
    throw new Error(data && data.message ? data.message : 'Twelve Data returned an error');
  }
  if (!Array.isArray(data.values)) throw new Error(`No values returned for ${timeframe}`);
  return data.values;
}

async function refreshCandles({ force = false, trigger = 'manual' } = {}) {
  const env = getEnv();
  if (!env.twelveDataKey) throw new Error('TWELVE_DATA_API_KEY is missing.');

  const startedAt = new Date().toISOString();
  const rawSettings = await getSettings();
  const settings = sanitizeSettings(rawSettings);

  if (!settings.restEnabled) {
    await insertLog({ started_at: startedAt, status: 'skipped', mode: 'rest', calls_used: 0, message: 'REST candle engine disabled', details: { trigger } });
    return { skipped: true, reason: 'rest_disabled', settings };
  }

  const windowState = isWithinWindow(settings);
  if (!force && !windowState.active) {
    await insertLog({ started_at: startedAt, status: 'skipped', mode: 'rest', calls_used: 0, message: 'Outside active scan windows', details: { trigger, windowState } });
    return { skipped: true, reason: 'outside_active_windows', windowState, settings };
  }

  const lastRefresh = await getLastRestRefresh().catch(() => null);
  const dueState = isDue(settings, lastRefresh);
  if (!force && !dueState.due) {
    await insertLog({ started_at: startedAt, status: 'skipped', mode: 'rest', calls_used: 0, message: dueState.reason, details: { trigger, dueState, lastRefresh } });
    return { skipped: true, reason: dueState.reason, lastRefresh, dueState, settings };
  }

  const currentCalls = await getTodayCallCount(settings).catch(() => 0);
  const plannedCalls = settings.timeframes.length;
  if (!force && currentCalls + plannedCalls > Number(settings.dailyApiBudget || 800)) {
    await insertLog({ started_at: startedAt, status: 'skipped', mode: 'rest', calls_used: 0, message: 'Daily API call budget reached', details: { trigger, currentCalls, plannedCalls, dailyApiBudget: settings.dailyApiBudget } });
    return { skipped: true, reason: 'daily_api_budget_reached', currentCalls, plannedCalls, settings };
  }

  const results = [];
  let callsUsed = 0;
  let totalCandles = 0;
  const errors = [];

  for (const timeframe of settings.timeframes) {
    try {
      const values = await fetchTimeSeries({
        apiKey: env.twelveDataKey,
        symbol: settings.twelveDataSymbol,
        timeframe,
        outputSize: settings.outputSize[timeframe] || 120
      });
      callsUsed += 1;
      const rows = values.map(v => ({
        symbol: settings.displaySymbol,
        timeframe,
        candle_time: parseTwelveDatetime(v.datetime),
        open: Number(v.open),
        high: Number(v.high),
        low: Number(v.low),
        close: Number(v.close),
        volume: v.volume === undefined || v.volume === null || v.volume === '' ? null : Number(v.volume),
        source: 'twelvedata_rest',
        raw: v,
        updated_at: new Date().toISOString()
      })).filter(r => r.candle_time && Number.isFinite(r.open) && Number.isFinite(r.high) && Number.isFinite(r.low) && Number.isFinite(r.close));

      if (rows.length) {
        await supabaseFetch('market_candles?on_conflict=symbol,timeframe,candle_time', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(rows)
        });
      }
      totalCandles += rows.length;
      results.push({ timeframe, ok: true, candles: rows.length, latest: rows[0]?.candle_time || null });
    } catch (err) {
      errors.push({ timeframe, error: err.message });
      results.push({ timeframe, ok: false, error: err.message });
    }
  }

  const okCount = results.filter(r => r.ok).length;
  const status = errors.length ? (okCount ? 'partial' : 'error') : 'success';
  const message = errors.length ? `Refresh completed with ${errors.length} timeframe error(s)` : `Refresh saved ${totalCandles} candles`;
  await insertLog({
    started_at: startedAt,
    completed_at: new Date().toISOString(),
    status,
    mode: 'rest',
    calls_used: callsUsed,
    message,
    details: { trigger, results, errors, totalCandles, windowState, force }
  });

  return {
    skipped: false,
    status,
    message,
    callsUsed,
    totalCandles,
    results,
    errors,
    windowState,
    settings: {
      displaySymbol: settings.displaySymbol,
      timeframes: settings.timeframes,
      scanIntervalMinutes: settings.scanIntervalMinutes,
      continueOutsideWindows: settings.continueOutsideWindows
    }
  };
}

exports.handler = async (event) => {
  try {
    const force = event.queryStringParameters?.force === '1' || event.queryStringParameters?.force === 'true' || event.httpMethod === 'POST';
    const result = await refreshCandles({ force, trigger: force ? 'manual_force' : 'manual' });
    return json(200, result);
  } catch (err) {
    await insertLog({ status: 'error', mode: 'rest', calls_used: 0, message: err.message, details: { trigger: 'manual' } });
    return json(500, { ok: false, error: err.message });
  }
};

exports.refreshCandles = refreshCandles;
