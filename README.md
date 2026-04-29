# Gold Market Data Hub

Private XAUUSD data hub for your scanner system.

The hub has two layers:

1. **REST candle engine** — active now. Pulls XAUUSD M5, M15, H1 and D1 candles from Twelve Data and stores them in Supabase.
2. **WebSocket live-price worker** — optional. Built ready, but should be run later on an always-on server/VPS if you want live price updates.

## Why this exists

Instead of every scanner calling Twelve Data separately:

```text
Liquidity Scanner -> Twelve Data
Expansion Scanner -> Twelve Data
Referee -> Twelve Data
```

You can move toward:

```text
Twelve Data -> Gold Data Hub -> Supabase candles -> all scanners/referee/future AI layer
```

This means every tool reads the same candles and you reduce duplicate API usage.

## Deploy steps

### 1. Create a new Supabase project

Use a new clean Supabase project for the hub.

### 2. Run the SQL

Open Supabase SQL Editor and run:

```text
supabase/sql/schema.sql
```

### 3. Deploy this folder to GitHub + Netlify

Upload the project to GitHub and connect it to Netlify.

### 4. Add Netlify environment variables

Required:

```text
TWELVE_DATA_API_KEY
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
APP_TIMEZONE
```

Set:

```text
APP_TIMEZONE=Europe/London
```

Use the base Supabase URL only:

```text
https://your-project.supabase.co
```

Do not include:

```text
/rest/v1/
```

### 5. Test

After deploy, open:

```text
https://YOUR-HUB-SITE.netlify.app/api/health
https://YOUR-HUB-SITE.netlify.app/api/state
https://YOUR-HUB-SITE.netlify.app/api/refresh?force=1
https://YOUR-HUB-SITE.netlify.app/api/candles?symbol=XAUUSD&timeframe=M15
```

## Default schedule

The hub defaults to your gold scanner windows:

```text
08:00-11:00 UK time
13:30-16:00 UK time
```

Default interval:

```text
5 minutes
```

You can change the interval from the dashboard to:

```text
3, 4, 5, 10, 15, 30, or 60 minutes
```

You can also turn on:

```text
Continue scanning outside normal hours
```

## Netlify scheduled function

The scheduled function wakes every minute, but it only calls Twelve Data when the saved scan interval says it is due and the hub is inside the active scan window.

So if the interval is set to 5 minutes, it will not call Twelve Data every minute.

## Endpoints

### `/api/health`

Checks Netlify variables and Supabase connection.

### `/api/state`

Returns hub status, latest candles, freshness, WebSocket live price state, logs, and settings.

### `/api/refresh?force=1`

Forces a manual candle refresh.

### `/api/candles?symbol=XAUUSD&timeframe=M15&limit=200`

Returns candles stored in Supabase.

Supported internal timeframes in this package:

```text
M5, M15, H1, D1
```

## Stale-data safety

The dashboard shows candle freshness. Defaults:

```text
M5 stale after 7 minutes
M15 stale after 20 minutes
H1 stale after 75 minutes
D1 stale after 1500 minutes
LIVE stale after 1 minute
```

Later, scanners should be coded to refuse decisions if hub data is stale.

## Optional WebSocket worker

The worker is inside:

```text
workers/twelvedata-websocket-worker.js
```

It is not required for the hub to work.

Use it later if you want live price updates. It should run on an always-on server/VPS, not as a normal Netlify scheduled function.

## Future scanner change

Once this hub is live, each scanner can be updated to read:

```text
https://YOUR-HUB-SITE.netlify.app/api/candles?symbol=XAUUSD&timeframe=M15
```

instead of calling Twelve Data directly.

## Scheduled refresh note

This package declares the `scheduled-refresh` function in `netlify.toml`:

```toml
[functions."scheduled-refresh"]
  schedule = "* * * * *"
```

Netlify wakes the function every minute, but the function only calls Twelve Data when the saved scan interval and active windows say it is due. This means default behaviour remains every 5 minutes during 08:00–11:00 and 13:30–16:00 UK time.
