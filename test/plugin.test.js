'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const manifest = require('../package.json').pebble.plugin;
const source = fs.readFileSync(manifest.script, 'utf8');
const now = Date.parse('2026-01-03T11:00:00Z');
const ago = minutes => new Date(now - minutes * 60000).toISOString();

// Execute the actual standalone script with no WebView, XMLHttpRequest or
// CommonJS globals. Make MCP session establishment and permissions observable.
async function read(item, tool, settings = {}) {
  let handler;
  const values = {connection: {url: 'https://t3.example', token: 'secret'}, ...settings};
  const calls = [];
  const fetch = async (url, options) => {
    const {method, params, id} = JSON.parse(options.body);
    calls.push({url, options, method, params});
    if (method === 'initialize') return Response.json({result: {}}, {headers: {'Mcp-Session-Id': 'session'}});
    if (method === 'notifications/initialized') return new Response(null, {status: 202});
    const result = tool(params.name, params.arguments, values);
    if (result instanceof Response) return result;
    return Response.json({id, result: {structuredContent: result}});
  };
  vm.runInNewContext(source, {
    Date: class extends Date {static now() {return now;}}, fetch,
    localStorage: {getItem: key => JSON.stringify(values[key.slice(3)])},
    Pebble: {registerSourceHandler(fn) {handler = fn;}}
  });
  let response;
  await handler({category: 't3', item}, {
    data(data) {response = JSON.parse(JSON.stringify(data));},
    error(code) {response = {error: code};}
  });
  for (const {url, options, method} of calls) {
    assert.equal(url, 'https://t3.example/mcp');
    assert.equal(options.headers.Authorization, 'Bearer secret');
    if (method !== 'initialize') assert.equal(options.headers['Mcp-Session-Id'], 'session');
  }
  for (const {properties} of response.instances || []) {
    const allowed = manifest.sources.find(s => s.items.includes(item)).properties;
    for (const [key, shapes] of Object.entries(properties)) {
      for (const shape of Object.keys(shapes)) assert.ok(allowed[key].includes(shape));
    }
  }
  return {...response, calls: calls.filter(c => c.method === 'tools/call').map(c => c.params)};
}
const home = {environmentId: 'home', label: 'Server'};
const laptop = {environmentId: 'laptop', label: 'Laptop', status: 'reachable'};
function summary(links, list) {
  return (name, args) => {
    if (name === 't3_environment_read') return home;
    if (name === 't3_environment_links') return {links};
    if (name === 't3_thread_list') return list(args);
    throw Error('unexpected tool');
  };
}

test('summary aggregates human waits, ongoing runs and failures in the last day across pages and machines', async () => {
  const wait = {threadId: '1', status: 'running', waitingForInput: true, updatedAt: ago(12)};
  const result = await read('summary', summary([home, laptop], args => {
    if (args.environmentId === 'laptop') return {threads: [
      {threadId: '1', status: 'waiting', updatedAt: ago(19)},
      {threadId: '2', status: 'failed', updatedAt: ago(1441)}
    ]};
    if (args.cursor) return {threads: [wait, {threadId: '5', status: 'failed', updatedAt: ago(20)}]};
    return {threads: [wait,
      {threadId: '2', status: 'waiting', blockedOnThreadWait: true},
      {threadId: '3', status: 'waiting', waitingForInput: false},
      {threadId: '4', status: 'waiting', movedTo: {}},
      {...wait, threadId: '6', snoozed: true}, {...wait, threadId: '7', settled: true}
    ], nextCursor: 6};
  }));
  assert.equal(result.instances.length, 3);
  assert.equal(result.calls.length, 5);
  for (const call of result.calls.slice(2)) {
    assert.equal(call.name, 't3_thread_list');
    assert.equal(call.arguments.includeSubagents, false);
    assert.ok(!call.arguments.statuses.includes('completed'));
    assert.equal(call.arguments.snoozed, false);
  }
  const [all, server, remote] = result.instances.map(i => i.properties);
  assert.equal(all.waiting.numericValue.value, 2);
  assert.equal(all.working.numericValue.value, 2);
  assert.equal(all.failed.numericValue.value, 1);
  assert.equal(all.oldest.shortText.text, '~19m');
  assert.equal(server.oldest.numericValue.value, 12);
  assert.equal(remote.working.shortText.text, ' ');
  assert.equal(remote.working.numericValue, undefined);
});
test('opt-in zero is distinct from offline, partial results and refused credentials', async () => {
  const result = await read('summary', summary([{...laptop, status: 'offline'}], () => ({threads: []})), {preferences: {zeros: true}});
  const [all, server, disconnected] = result.instances.map(i => i.properties);
  assert.equal(server.waiting.numericValue.value, 0);
  assert.equal(all.online.boolean.value, false);
  assert.equal(all.waiting.shortText.text, '?');
  assert.equal(disconnected.waiting.numericValue, undefined);
  assert.equal((await read('summary', () => new Response(null, {status: 401}))).error, 'PERMISSION_DENIED');
  assert.equal((await read('summary', null, {connection: null})).calls.length, 0);
});

const followed = {threadId: 'picked', environmentId: 'laptop'};
const thread = {...followed, projectId: 'p', title: 'Release notes', latestRunId: 'r'};
test('follow reads only the selected run and project, freezes elapsed time on completion and never exposes messages', async () => {
  const result = await read('followed', (name, args) => {
    if (name === 't3_project_list') return args.cursor ? {projects: [{id: 'p', title: 'Example'}]} : {projects: [], nextCursor: 1};
    return {thread: {...thread, status: 'completed'}, items: [{text: 'PRIVATE'}],
      recentRuns: [{runId: 'r', startedAt: ago(90), completedAt: ago(20)}]};
  }, {followed});
  const p = result.instances[0].properties;
  assert.equal(p.duration.shortText.text, '1h10');
  assert.equal(p.finished.timestamp.value, Date.parse(ago(20)) / 1000);
  assert.equal(p.project.longText.text, 'Example');
  assert.equal(p.status.longText.text, 'Finished');
  assert.equal(result.calls[0].name, 't3_thread_read');
  assert.deepEqual(result.calls[0].arguments, {...followed, limit: 1, maxCharsPerItem: 1, runLimit: 1});
  assert.ok(!JSON.stringify(p).includes('PRIVATE'));
});
test('followed thread detects pending input, rejects stale run times and drops an in-flight reply after unfollow', async () => {
  const task = {thread: {...thread, projectId: null, status: 'running', pendingQuestionRequestIds: ['q']},
    recentRuns: [{runId: 'previous', startedAt: ago(30), completedAt: ago(10)}]};
  const result = await read('followed', () => task, {followed, preferences: {language: 'fr'}});
  const p = result.instances[0].properties;
  assert.equal(p.status.longText.text, 'À toi');
  assert.equal(p.waiting.boolean.value, true);
  assert.equal(p.duration.numericValue, undefined);
  assert.equal(p.finished.timestamp, undefined);
  assert.equal((await read('followed', (name, args, data) => {delete data.followed; return task;}, {followed})).error, 'PLUGIN_UNAVAILABLE');
  assert.equal((await read('followed', null)).calls.length, 0);
});

test('French compact labels and multi-day waits fit the small complication', async () => {
  const {instances} = await read('summary', summary([], () => ({threads: [
    {threadId: 'old', status: 'waiting', updatedAt: ago(50 * 1440 + 80)}
  ]})), {preferences: {language: 'fr'}});
  const p = instances[0].properties;
  assert.equal(p.oldest.shortText.text, '~50j1h');
  assert.equal(p.online.shortText.text, 'OK');
  assert.equal(p.online.longText.text, 'En ligne');
});
