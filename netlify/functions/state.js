const {
  json,
  supabaseFetch,
  getSettings,
  sanitizeSettings,
  isWithinWindow,
  getLastRestRefresh,
  getTodayCallCount,
  ageMinutes
} = require('./_lib');

async function latestCandle(symbol, timeframe) {
  const rows = await supabaseFetch(`market_candles?symbol=eq.${encodeURIComponent(symbol)}&timeframe=eq.${encodeURIComponent(timeframe)}&select=symbol,timeframe,candle_time,open,high,low,close,volume,updated_at&order=candle_time.desc&limit=1`);
  return rows && rows[0] ? rows[0] : null;
}

exports.handler = async () => {
  try {
    const settings = sanitizeSettings(await getSettings());
    const now = new Date();
    const windowState = isWithinWindow(settings, now);
    const lastRestRefresh = await getLastRestRefresh().catch(() => null);
    const apiCallsToday = await getTodayCallCount(settings, now).catch(() => null);

    const timeframes = settings.timeframes || ['M5', 'M15', 'H1', 'D1'];
    const latest = [];
    for (const tf of timeframes) {
      const c = await latestCandle(settings.displaySymbol, tf).catch(err => ({ error: err.message }));
      const age = c && c.candle_time ? ageMinutes(c.candle_time, now) : null;
      const staleAfter = Number(settings.staleAfterMinutes?.[tf] || 999999);
      latest.push({
        timeframe: tf,
        candle: c,
        ageMinutes: age === null ? null : Math.round(age * 10) / 10,
        staleAfterMinutes: staleAfter,
        status: age === null ? 'missing' : age > staleAfter ? 'stale' : 'fresh'
      });
    }

    const liveRows = await supabaseFetch(`live_prices?symbol=eq.${encodeURIComponent(settings.displaySymbol)}&select=*&limit=1`).catch(() => []);
    const live = liveRows && liveRows[0] ? liveRows[0] : null;
    const liveAge = live?.updated_at ? ageMinutes(live.updated_at, now) : null;
    const liveStaleAfter = Number(settings.staleAfterMinutes?.LIVE || 1);

    const logs = await supabaseFetch('hub_refresh_log?select=started_at,completed_at,status,mode,calls_used,message,details&order=started_at.desc&limit=10').catch(() => []);

    const allCandlesFresh = latest.every(x => x.status === 'fresh');
    const candleStatus = latest.some(x => x.status === 'missing') ? 'missing' : allCandlesFresh ? 'fresh' : 'stale';

    return json(200, {
      ok: true,
      now: now.toISOString(),
      settings,
      windowState,
      rest: {
        status: candleStatus,
        lastRefresh: lastRestRefresh,
        apiCallsToday,
        dailyApiBudget: settings.dailyApiBudget,
        latest
      },
      websocket: {
        enabled: !!settings.websocketEnabled,
        status: !live ? 'missing' : (liveAge > liveStaleAfter ? 'stale' : 'fresh'),
        livePrice: live,
        ageMinutes: liveAge === null ? null : Math.round(liveAge * 10) / 10,
        staleAfterMinutes: liveStaleAfter
      },
      logs
    });
  } catch (err) {
    return json(500, { ok: false, error: err.message });
  }
};
