const { json, getSettings, saveSettings, sanitizeSettings, DEFAULT_SETTINGS } = require('./_lib');

exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'GET') {
      const settings = sanitizeSettings(await getSettings());
      return json(200, { ok: true, settings, defaults: DEFAULT_SETTINGS });
    }

    if (event.httpMethod === 'POST') {
      const body = event.body ? JSON.parse(event.body) : {};
      const next = body.reset ? DEFAULT_SETTINGS : { ...(await getSettings()), ...(body.settings || body) };
      const saved = await saveSettings(next);
      return json(200, { ok: true, settings: saved });
    }

    return json(405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    return json(500, { ok: false, error: err.message });
  }
};
