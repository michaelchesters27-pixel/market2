const $ = (id) => document.getElementById(id);
let currentState = null;

function statusClass(status) {
  if (['fresh', 'success', 'healthy', 'active'].includes(String(status).toLowerCase())) return 'good';
  if (['stale', 'error', 'missing'].includes(String(status).toLowerCase())) return 'bad';
  if (['skipped', 'partial', 'paused'].includes(String(status).toLowerCase())) return 'warn';
  return 'neutral';
}

function showAlert(message, type = 'neutral') {
  const el = $('alert');
  el.className = `alert ${type}`;
  el.textContent = message;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 7000);
}

function fmtTime(iso) {
  if (!iso) return '--';
  try { return new Date(iso).toLocaleString('en-GB', { hour12: false }); } catch { return iso; }
}

function fmtPrice(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '--';
  return n.toFixed(2);
}

async function api(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `Request failed: ${res.status}`);
  return data;
}

async function loadState() {
  try {
    currentState = await api('/api/state');
    renderState(currentState);
  } catch (err) {
    showAlert(err.message, 'bad');
    $('restStatus').textContent = 'Error';
    $('restStatus').className = 'big-status bad';
    $('restMeta').textContent = err.message;
  }
}

function renderState(state) {
  const restStatus = state.rest?.status || 'unknown';
  $('restStatus').textContent = restStatus.toUpperCase();
  $('restStatus').className = `big-status ${statusClass(restStatus)}`;
  $('restMeta').textContent = `Last refresh: ${fmtTime(state.rest?.lastRefresh)} • API calls today: ${state.rest?.apiCallsToday ?? '--'} / ${state.rest?.dailyApiBudget ?? '--'}`;

  const wsStatus = state.websocket?.status || 'unknown';
  $('wsStatus').textContent = wsStatus.toUpperCase();
  $('wsStatus').className = `big-status ${statusClass(wsStatus)}`;
  $('wsMeta').textContent = state.websocket?.enabled ? `Live price age: ${state.websocket.ageMinutes ?? '--'}m` : 'Optional. Enable only when your WebSocket worker is running.';

  const active = !!state.windowState?.active;
  $('scheduleStatus').textContent = active ? 'ACTIVE' : 'PAUSED';
  $('scheduleStatus').className = `big-status ${active ? 'good' : 'warn'}`;
  $('scheduleMeta').textContent = `${state.windowState?.reason || '--'} • Local time ${state.windowState?.local?.time || '--'} (${state.settings?.timezone || 'Europe/London'})`;

  renderCandles(state.rest?.latest || []);
  renderLive(state.websocket || {});
  renderSettings(state.settings || {});
  renderLogs(state.logs || []);
}

function renderCandles(items) {
  const box = $('candlesGrid');
  box.innerHTML = items.map(item => {
    const c = item.candle || {};
    const cls = statusClass(item.status);
    return `<div class="candle">
      <strong>${item.timeframe}</strong>
      <span class="${cls}">${String(item.status || 'unknown').toUpperCase()}</span>
      <div class="price">${fmtPrice(c.close)}</div>
      <p class="muted">Candle: ${fmtTime(c.candle_time)}<br>Age: ${item.ageMinutes ?? '--'}m / stale after ${item.staleAfterMinutes}m</p>
    </div>`;
  }).join('') || '<p class="muted">No candle data yet. Run the Supabase SQL, add Netlify variables, then press Run Hub Refresh.</p>';
}

function renderLive(ws) {
  const live = ws.livePrice || {};
  $('livePrice').textContent = fmtPrice(live.price);
  $('liveMeta').textContent = live.updated_at ? `Updated ${fmtTime(live.updated_at)} • Age ${ws.ageMinutes ?? '--'}m` : 'No live price stored yet.';
}

function renderSettings(s) {
  const windows = s.normalWindows || [];
  $('morningStart').value = windows[0]?.start || '08:00';
  $('morningEnd').value = windows[0]?.end || '11:00';
  $('afternoonStart').value = windows[1]?.start || '13:30';
  $('afternoonEnd').value = windows[1]?.end || '16:00';
  $('scanInterval').value = String(s.scanIntervalMinutes || 5);
  $('extendedFinish').value = s.extendedFinishTime || '22:00';
  $('continueOutside').checked = !!s.continueOutsideWindows;
  $('websocketEnabled').checked = !!s.websocketEnabled;
}

function renderLogs(logs) {
  const body = $('logBody');
  if (!logs.length) {
    body.innerHTML = '<tr><td colspan="4">No hub logs yet.</td></tr>';
    return;
  }
  body.innerHTML = logs.map(log => `<tr>
    <td>${fmtTime(log.started_at)}</td>
    <td class="${statusClass(log.status)}">${String(log.status).toUpperCase()}</td>
    <td>${log.calls_used ?? 0}</td>
    <td>${log.message || '--'}</td>
  </tr>`).join('');
}

async function runRefresh() {
  const btn = $('refreshBtn');
  btn.disabled = true;
  btn.textContent = 'Refreshing...';
  try {
    const result = await api('/api/refresh?force=1');
    showAlert(result.skipped ? `Skipped: ${result.reason}` : result.message || 'Hub refreshed', result.status === 'error' ? 'bad' : 'good');
    await loadState();
  } catch (err) {
    showAlert(err.message, 'bad');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Run Hub Refresh';
  }
}

async function saveSettings(reset = false) {
  const btn = reset ? $('resetSettingsBtn') : $('saveSettingsBtn');
  btn.disabled = true;
  try {
    const settings = reset ? null : {
      normalWindows: [
        { name: 'Morning', start: $('morningStart').value, end: $('morningEnd').value },
        { name: 'Afternoon', start: $('afternoonStart').value, end: $('afternoonEnd').value }
      ],
      scanIntervalMinutes: Number($('scanInterval').value),
      extendedFinishTime: $('extendedFinish').value,
      continueOutsideWindows: $('continueOutside').checked,
      websocketEnabled: $('websocketEnabled').checked
    };
    await api('/api/settings', { method: 'POST', body: JSON.stringify(reset ? { reset: true } : { settings }) });
    showAlert(reset ? 'Settings reset to defaults.' : 'Settings saved.', 'good');
    await loadState();
  } catch (err) {
    showAlert(err.message, 'bad');
  } finally {
    btn.disabled = false;
  }
}

$('refreshBtn').addEventListener('click', runRefresh);
$('stateBtn').addEventListener('click', loadState);
$('saveSettingsBtn').addEventListener('click', () => saveSettings(false));
$('resetSettingsBtn').addEventListener('click', () => saveSettings(true));

loadState();
setInterval(loadState, 60000);
