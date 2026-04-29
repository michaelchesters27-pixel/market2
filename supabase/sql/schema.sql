-- Gold Market Data Hub schema
-- Run this inside the NEW Gold Market Data Hub Supabase project.

create extension if not exists pgcrypto;

create table if not exists public.hub_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.market_candles (
  id uuid primary key default gen_random_uuid(),
  symbol text not null,
  timeframe text not null,
  candle_time timestamptz not null,
  open numeric not null,
  high numeric not null,
  low numeric not null,
  close numeric not null,
  volume numeric,
  source text not null default 'twelvedata_rest',
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(symbol, timeframe, candle_time)
);

create index if not exists idx_market_candles_symbol_tf_time
  on public.market_candles(symbol, timeframe, candle_time desc);

create table if not exists public.live_prices (
  symbol text primary key,
  price numeric,
  bid numeric,
  ask numeric,
  event_time timestamptz,
  source text not null default 'twelvedata_ws',
  status text not null default 'unknown',
  raw jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.hub_refresh_log (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  status text not null,
  mode text not null default 'rest',
  calls_used integer not null default 0,
  message text,
  details jsonb
);

create index if not exists idx_hub_refresh_log_completed
  on public.hub_refresh_log(completed_at desc);

create table if not exists public.hub_health_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  level text not null default 'info',
  message text not null,
  details jsonb
);

-- Default settings. Edit these from the dashboard later if needed.
insert into public.hub_settings(key, value)
values (
  'default',
  jsonb_build_object(
    'displaySymbol', 'XAUUSD',
    'twelveDataSymbol', 'XAU/USD',
    'timezone', 'Europe/London',
    'restEnabled', true,
    'websocketEnabled', false,
    'normalWindows', jsonb_build_array(
      jsonb_build_object('name', 'Morning', 'start', '08:00', 'end', '11:00'),
      jsonb_build_object('name', 'Afternoon', 'start', '13:30', 'end', '16:00')
    ),
    'scanIntervalMinutes', 5,
    'continueOutsideWindows', false,
    'extendedFinishTime', '22:00',
    'weekdaysOnly', true,
    'timeframes', jsonb_build_array('M5', 'M15', 'H1', 'D1'),
    'outputSize', jsonb_build_object('M5', 120, 'M15', 120, 'H1', 120, 'D1', 30),
    'staleAfterMinutes', jsonb_build_object('M5', 7, 'M15', 20, 'H1', 75, 'D1', 1500, 'LIVE', 1),
    'dailyApiBudget', 800
  )
)
on conflict (key) do nothing;

-- Keep tables private. Your frontend reads through Netlify functions using the service role key.
alter table public.hub_settings enable row level security;
alter table public.market_candles enable row level security;
alter table public.live_prices enable row level security;
alter table public.hub_refresh_log enable row level security;
alter table public.hub_health_events enable row level security;
