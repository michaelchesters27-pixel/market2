const { json, insertLog } = require('./_lib');
const { refreshCandles } = require('./refresh');

exports.handler = async () => {
  try {
    const result = await refreshCandles({ force: false, trigger: 'scheduled' });
    return json(200, result);
  } catch (err) {
    await insertLog({ status: 'error', mode: 'rest', calls_used: 0, message: err.message, details: { trigger: 'scheduled' } });
    return json(500, { ok: false, error: err.message });
  }
};

// Wakes every minute, but the function only calls Twelve Data when the saved interval says it is due.
// This lets you use intervals like 3, 4, or 5 minutes from the dashboard settings.
exports.config = {
  schedule: '* * * * *'
};
