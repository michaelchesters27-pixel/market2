const { json, supabaseFetch, getSettings, sanitizeSettings } = require('./_lib');

exports.handler = async (event) => {
  try {
    const settings = sanitizeSettings(await getSettings());
    const symbol = event.queryStringParameters?.symbol || settings.displaySymbol || 'XAUUSD';
    const timeframe = event.queryStringParameters?.timeframe || 'M15';
    const limit = Math.max(1, Math.min(500, Number.parseInt(event.queryStringParameters?.limit || '200', 10)));
    const rows = await supabaseFetch(`market_candles?symbol=eq.${encodeURIComponent(symbol)}&timeframe=eq.${encodeURIComponent(timeframe)}&select=symbol,timeframe,candle_time,open,high,low,close,volume,source,updated_at&order=candle_time.desc&limit=${limit}`);
    return json(200, { ok: true, symbol, timeframe, limit, candles: rows || [] });
  } catch (err) {
    return json(500, { ok: false, error: err.message });
  }
};
