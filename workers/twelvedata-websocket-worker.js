/*
  Optional always-on Twelve Data WebSocket worker.

  Run this on a small always-on server/VPS, not inside a normal Netlify scheduled function.

  Required env variables:
    TWELVE_DATA_API_KEY
    SUPABASE_URL
    SUPABASE_SERVICE_ROLE_KEY

  Optional env variables:
    TWELVE_DATA_WS_SYMBOL=XAU/USD
    DISPLAY_SYMBOL=XAUUSD
*/

const WebSocket = require('ws');
const { createClient } = require('@supabase/supabase-js');

const apiKey = process.env.TWELVE_DATA_API_KEY;
const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '').replace(/\/rest\/v1$/i, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const twelveSymbol = process.env.TWELVE_DATA_WS_SYMBOL || 'XAU/USD';
const displaySymbol = process.env.DISPLAY_SYMBOL || 'XAUUSD';

if (!apiKey || !supabaseUrl || !serviceKey) {
  console.error('Missing required env vars: TWELVE_DATA_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
const wsUrl = `wss://ws.twelvedata.com/v1/quotes/price?apikey=${encodeURIComponent(apiKey)}`;
let ws;
let heartbeat;
let reconnectTimer;
let reconnectDelayMs = 5000;

function asNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

async function upsertLivePrice(payload) {
  const price = asNumber(payload.price || payload.close || payload.mid || payload.bid || payload.ask);
  const bid = asNumber(payload.bid);
  const ask = asNumber(payload.ask);
  const eventTime = payload.timestamp
    ? new Date(Number(payload.timestamp) * 1000).toISOString()
    : payload.datetime
      ? new Date(String(payload.datetime).replace(' ', 'T') + 'Z').toISOString()
      : new Date().toISOString();

  if (price === null && bid === null && ask === null) return;

  const { error } = await supabase
    .from('live_prices')
    .upsert({
      symbol: displaySymbol,
      price,
      bid,
      ask,
      event_time: eventTime,
      source: 'twelvedata_ws',
      status: 'fresh',
      raw: payload,
      updated_at: new Date().toISOString()
    }, { onConflict: 'symbol' });

  if (error) console.error('Supabase live_prices upsert error:', error.message);
}

function connect() {
  console.log('Connecting to Twelve Data WebSocket...');
  ws = new WebSocket(wsUrl);

  ws.on('open', () => {
    console.log(`Connected. Subscribing to ${twelveSymbol}`);
    reconnectDelayMs = 5000;
    ws.send(JSON.stringify({ action: 'subscribe', params: { symbols: twelveSymbol } }));
    heartbeat = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ action: 'heartbeat' }));
      }
    }, 10000);
  });

  ws.on('message', async (data) => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.event === 'heartbeat' || msg.status === 'ok') return;
      if (msg.symbol || msg.price || msg.bid || msg.ask) {
        await upsertLivePrice(msg);
        console.log('Live price updated:', msg.symbol || displaySymbol, msg.price || msg.bid || msg.ask);
      } else {
        console.log('WS message:', msg);
      }
    } catch (err) {
      console.error('WS message parse/upsert error:', err.message);
    }
  });

  ws.on('close', (code, reason) => {
    console.error('WebSocket closed:', code, reason.toString());
    cleanupAndReconnect();
  });

  ws.on('error', (err) => {
    console.error('WebSocket error:', err.message);
  });
}

function cleanupAndReconnect() {
  if (heartbeat) clearInterval(heartbeat);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, reconnectDelayMs);
  reconnectDelayMs = Math.min(reconnectDelayMs * 1.5, 60000);
}

process.on('SIGINT', () => {
  console.log('Shutting down worker...');
  if (heartbeat) clearInterval(heartbeat);
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ action: 'unsubscribe', params: { symbols: twelveSymbol } }));
    ws.close();
  }
  process.exit(0);
});

connect();
