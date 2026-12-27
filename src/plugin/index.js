'use strict';
const {Client, problem} = require('../pkjs/client');
const activity = require('../pkjs/activity');
const {set, t} = require('../pkjs/i18n');

function saved(key) {
  return JSON.parse(localStorage.getItem('t3.' + key) || 'null');
}

// The plugin runtime has fetch, but no XMLHttpRequest. Reuse the app's MCP
// session negotiation, JSON/SSE handling and session renewal.
function request(options, callback) {
  fetch(options.url, {method: 'POST', headers: options.headers, body: options.body, redirect: 'error'})
    .then(async response => ({
      status: response.status, body: await response.text(),
      session: response.headers.get('Mcp-Session-Id'), type: response.headers.get('Content-Type')
    })).then(response => callback(null, response), error => callback(problem(t('network_failed'),
      error.name === 'NotAllowedError' ? 'auth' : 'network')));
}
function reader(connection) {
  const client = new Client({...connection, request});
  return (name, args) => new Promise((resolve, reject) =>
    client.tool(name, args, (error, data) => error ? reject(error) : resolve(data)));
}
async function* pages(call, method, args) {
  let cursor = 0;
  while (true) {
    const page = await call(method, {...args, cursor, limit: 100});
    yield page;
    if (page.nextCursor == null) return;
    if (!Number.isInteger(page.nextCursor) || page.nextCursor <= cursor) throw Error(t('pagination_stalled'));
    cursor = page.nextCursor;
  }
}
function label(text, short) {
  return {shortText: {text: short || Array.from(text).slice(0, 7).join('').trim() || ' '}, longText: {text}};
}
function state(key) {
  const full = t(key);
  return label(full, full.length > 7 ? t('short_' + key) : full);
}
function count(n, key, zeros) {
  if (!n && !zeros) return label(' ');
  return {numericValue: {value: n}, shortText: {text: String(n)}, longText: {text: n + ' · ' + t(key)}};
}
function elapsed(ms, estimate) {
  if (!Number.isFinite(ms)) return label(' ');
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const short = minutes < 60 ? minutes + 'm' : Math.floor(minutes / 60) + 'h' + String(minutes % 60).padStart(2, '0');
  const prefix = estimate ? '~' : '';
  const compact = minutes >= 1440 ? Math.floor(minutes / 1440) + t('day_unit') + Math.floor(minutes % 1440 / 60) + 'h' : short;
  return {...label(prefix + short, prefix + compact), numericValue: {value: minutes, unit: 'min'}};
}
function flag(value, yes, no) {
  return {...state(value ? yes : no), boolean: {value}};
}
function empty() { return {waiting: 0, working: 0, failed: 0, oldest: Infinity}; }

async function machine(call, environmentId, now) {
  const counts = empty(), seen = new Set();
  const args = {environmentId, allProjects: true, archived: false, settled: false,
    snoozed: false, includeSubagents: false, statuses: activity.active.concat('failed')};
  for await (const page of pages(call, 't3_thread_list', args)) {
    for (const thread of page.threads) {
      if (thread.movedTo || thread.archivedAt || thread.snoozed || thread.settled || seen.has(thread.threadId)) continue;
      seen.add(thread.threadId);
      const updated = Date.parse(thread.updatedAt);
      if (activity.needsInput(thread)) {
        counts.waiting++;
        if (Number.isFinite(updated)) counts.oldest = Math.min(counts.oldest, updated);
      } else if (activity.working(thread)) counts.working++;
      else if (thread.status === 'failed' && updated >= now - 86400000) counts.failed++;
    }
  }
  return counts;
}
function instance(instanceId, name, counts, online, zeros, now) {
  const properties = {name: label(name), online: flag(online, 'online', instanceId === 'all' ? 'partial' : 'offline')};
  if (counts) {
    properties.waiting = count(counts.waiting, 'waiting_for_you', zeros);
    properties.working = count(counts.working, 'working', zeros);
    properties.failed = count(counts.failed, 'failed_day', zeros);
    properties.oldest = elapsed(now - counts.oldest, true);
    // A disconnected machine must never look like an all-clear.
    if (!online) {
      for (const key of ['waiting', 'working', 'failed', 'oldest']) {
        const value = properties[key];
        if (!value.numericValue || !value.numericValue.value) properties[key] = label('?');
        else {
          value.shortText.text += '+';
          value.longText.text += ' · ' + t('partial');
        }
      }
    }
  } else {
    for (const key of ['waiting', 'working', 'failed', 'oldest']) properties[key] = label('?');
  }
  return {instanceId, properties};
}
async function summary(call, zeros) {
  const home = await call('t3_environment_read', {});
  let links;
  try { links = (await call('t3_environment_links', {})).links; }
  catch (error) { if (error.code !== 'capability_denied') throw error; links = []; }
  const now = Date.now(), seen = new Set(), total = empty(), machines = [];
  let complete = true;
  for (const env of [{...home, status: 'reachable'}, ...links]) {
    if (seen.has(env.environmentId)) continue;
    seen.add(env.environmentId);
    let counts;
    if (env.status === 'reachable') {
      try { counts = await machine(call, env.environmentId, now); }
      catch (error) {
        if (env.environmentId === home.environmentId || error.code === 'auth') throw error;
      }
    }
    if (counts) {
      for (const key of ['waiting', 'working', 'failed']) total[key] += counts[key];
      total.oldest = Math.min(total.oldest, counts.oldest);
    } else complete = false;
    machines.push(instance('env-' + env.environmentId, env.label, counts, !!counts, zeros, now));
  }
  return [instance('all', 'T3', total, complete, zeros, now), ...machines];
}

async function projectName(call, environmentId, id) {
  if (!id) return ' ';
  for await (const page of pages(call, 't3_project_list', {environmentId})) {
    const match = page.projects.find(project => project.id === id);
    if (match) return match.title;
  }
  return ' ';
}
async function followed(call, target) {
  const properties = {name: state('followed'), project: label(' '), status: state('no_follow'),
    waiting: label(' '), duration: label(' '), finished: label(' ')};
  if (target) {
    const {environmentId, threadId} = target;
    // Only the run timestamps and thread metadata are used. Minimize the
    // mandatory message page and never forward or persist any message text.
    const {thread, recentRuns} = await call('t3_thread_read', {environmentId, threadId,
      limit: 1, maxCharsPerItem: 1, runLimit: 1});
    if (thread.movedTo || thread.archived) throw Error(t('stale_list'));
    const run = (recentRuns || [])[0];
    const waiting = activity.needsInput(thread);
    const status = {completed: 'state_finished', failed: 'state_failed', interrupted: 'state_interrupted',
      cancelled: 'state_cancelled', rolled_back: 'state_cancelled'};
    properties.name = thread.title ? label(thread.title) : state('followed');
    properties.project = label(await projectName(call, environmentId, thread.projectId));
    properties.status = state(waiting ? 'needs_you' : activity.working(thread) ? 'state_working' : status[thread.status] || 'state_idle');
    properties.waiting = flag(waiting, 'waiting_for_you', 'no');
    if (run && (!thread.latestRunId || thread.latestRunId === run.runId)) {
      const end = Date.parse(run.completedAt);
      if (Number.isFinite(end)) {
        const date = new Date(end);
        const clock = [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
        properties.finished = {...label(clock), timestamp: {value: Math.floor(end / 1000)}};
      }
      properties.duration = elapsed((Number.isFinite(end) ? end : activity.working(thread) ? Date.now() : NaN) - Date.parse(run.startedAt));
    }
  }
  return [{instanceId: 'followed', properties}];
}
Pebble.registerSourceHandler(async (query, respond) => {
  if (query.category !== 't3' || !['summary', 'followed'].includes(query.item)) return respond.error('INVALID_REQUEST');
  try {
    const preferences = saved('preferences') || {};
    set(preferences.language);
    const connection = saved('connection');
    if (!connection || !connection.token) return respond.error('PERMISSION_DENIED', t('open_settings'));
    const call = reader(connection), target = saved('followed');
    const tracking = query.item === 'followed';
    const instances = tracking ? await followed(call, target) : await summary(call, preferences.zeros);
    const current = saved('connection');
    if (!current || current.token !== connection.token || current.url !== connection.url ||
        (tracking && JSON.stringify(target) !== JSON.stringify(saved('followed')))) {
      return respond.error('PLUGIN_UNAVAILABLE', t('stale_list'));
    }
    respond.data({validUntilMs: Date.now() + (tracking ? 60000 : 120000), instances});
  } catch (error) {
    const refused = error.code === 'auth' || error.code === 'capability_denied' || error.status === 403;
    respond.error(refused ? 'PERMISSION_DENIED' : 'PLUGIN_UNAVAILABLE', refused ? t('auth_refused') : t('network_failed'));
  }
});
