const { json, getEnv, supabaseFetch, getSettings } = require('./_lib');

exports.handler = async () => {
  const checks = [];
  const env = getEnv();
  checks.push({ name: 'SUPABASE_URL', ok: /^https?:\/\/.+\.supabase\.co$/i.test(env.supabaseUrl), value: env.supabaseUrl ? env.supabaseUrl.replace(/https?:\/\//, '') : null });
  checks.push({ name: 'SUPABASE_SERVICE_ROLE_KEY', ok: !!env.serviceKey, value: env.serviceKey ? 'present' : 'missing' });
  checks.push({ name: 'TWELVE_DATA_API_KEY', ok: !!env.twelveDataKey, value: env.twelveDataKey ? 'present' : 'missing' });
  checks.push({ name: 'APP_TIMEZONE', ok: !!env.appTimezone, value: env.appTimezone });

  let supabaseOk = false;
  let settingsOk = false;
  let message = 'OK';
  try {
    await supabaseFetch('hub_settings?select=key&limit=1');
    supabaseOk = true;
    await getSettings();
    settingsOk = true;
  } catch (err) {
    message = err.message;
  }

  return json(supabaseOk ? 200 : 500, {
    ok: supabaseOk && settingsOk && checks.every(c => c.ok),
    message,
    checks,
    supabaseOk,
    settingsOk
  });
};
