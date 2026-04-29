# Optional WebSocket Worker

This worker is optional. The main Gold Data Hub works using REST candle pulls on Netlify.

Use this worker later if you want live price updates in the hub for:

- entry triggered
- TP hit
- SL hit
- current distance to entry/stop/target
- live price display

## Important

A WebSocket connection needs an always-on process. Do not rely on a normal Netlify scheduled function for this.

Run this on a small VPS or any always-on Node host.

## Required environment variables

```text
TWELVE_DATA_API_KEY=your_key
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
```

Optional:

```text
TWELVE_DATA_WS_SYMBOL=XAU/USD
DISPLAY_SYMBOL=XAUUSD
```

## Run

```bash
npm install
npm run ws:worker
```
