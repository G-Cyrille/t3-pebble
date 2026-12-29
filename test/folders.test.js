'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Controller} = require('../src/pkjs/controller');
const {command, kind, row: flag} = require('../src/pkjs/protocol');
const i18n = require('../src/pkjs/i18n');
i18n.set('en');
const alpha = {id: 'alpha', name: 'Alpha', icon: {kind: 'lucide', name: 'rocket', color: 'orange'}}, beta = {id: 'beta', name: 'Beta'};
function defaults() {
  return [
    {environmentId: 'home', threadId: 'ask', status: 'waiting', group: alpha, projectId: 'p1'},
    {environmentId: 'home', threadId: 'run', status: 'running', group: alpha, projectId: 'p1'},
    {environmentId: 'laptop', threadId: 'done', status: 'completed', group: alpha, projectId: 'p2'},
    {environmentId: 'home', threadId: 'done2', status: 'completed', group: alpha, projectId: 'p1'},
    {environmentId: 'home', threadId: 'nap', status: 'completed', snoozed: true, group: alpha, projectId: 'p1'},
    {environmentId: 'home', threadId: 'closed', status: 'completed', settled: true, group: alpha, projectId: 'p1'},
    {environmentId: 'home', threadId: 'loose', status: 'completed', projectId: 'p1'},
    {environmentId: 'home', threadId: 'other', status: 'completed', group: beta, projectId: 'p1'},
    {environmentId: 'home', threadId: 'history', status: 'completed', settled: true, group: {id: 'past', name: 'Past'}, projectId: 'p1'}
  ].map((t, i) => ({title: t.threadId, itemCount: 1, latestRunId: 'r-' + t.threadId, updatedAt: new Date(Date.UTC(2026, 11, 20, 12, -i)).toISOString(), ...t}));
}
function setup({access = 'full-access', threads = defaults(), refuse} = {}) {
  const values = new Map(), sent = [], calls = [];
  const client = {url: 'https://t3.example.org', token: 'test-token', access, tool(name, args, cb) {
    calls.push({name, args});
    const error = refuse && refuse(name, args, calls);
    if (error) return cb(error);
    if (name === 't3_environment_read') return cb(null, {environmentId: 'home', label: 'Server'});
    if (name === 't3_environment_links') return cb(null, {links: [{environmentId: 'laptop', label: 'Laptop', status: 'reachable'}]});
    if (name === 't3_thread_list') return cb(null, {threads: threads.filter(t => t.environmentId === args.environmentId).map(t => ({...t})), nextCursor: null});
    if (name === 't3_project_list') return cb(null, {projects: [{id: 'p1', title: 'Project one'}, {id: 'p2', title: 'Project two'}], nextCursor: null});
    if (name === 't3_thread_launch') return cb(null, {threadId: 'created', status: 'running'});
    const thread = threads.find(t => t.environmentId === args.environmentId && t.threadId === args.threadId);
    if (name === 't3_thread_group') {
      if (args.action === 'group') {
        assert.ok(!thread || !thread.group || thread.group.id === args.group.id, 'T3 refuses a direct move');
        if (thread) thread.group = args.group;
      } else delete thread.group;
      return cb(null, {sequence: 1});
    }
    if (name === 't3_thread_organize') {
      if (/settle/.test(args.action)) thread.settled = args.action === 'settle'; else thread.snoozed = args.action === 'snooze';
      return cb(null, {sequence: 1});
    }
    assert.fail('Unexpected tool ' + name);
  }};
  const c = new Controller({client, send: m => sent.push(m), storage: {getItem: k => values.get(k) || null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k)}});
  let id = 0;
  function handle(payload) {sent.length = 0; c.handle({Request: ++id, ...payload}); return sent.slice();}
  const list = (Category, extra = {}) => handle({Command: command.LIST, Category, Limit: 60, ...extra});
  const find = (messages, title) => messages.find(m => m.Title === title && m.Route);
  const written = () => calls.filter(call => /group|organize|launch/.test(call.name)).map(call => call.args);
  return {c, calls, handle, list, find, written, threads};
}
const titles = messages => messages.filter(m => m.Kind === kind.ROW).map(m => m.Title);

test('a category lists each folder once, and requests for the user stay in reach', () => {
  const s = setup();
  const ended = s.list(0, {Action: 1});
  assert.deepEqual(titles(ended), ['Alpha', 'loose', 'Beta']);
  const folder = s.find(ended, 'Alpha');
  assert.equal(folder.Flags, flag.FOLDER); assert.equal(folder.Subtitle, '2 of 6 · Done'); assert.equal(folder.Color, 0xff5500);
  assert.equal(s.find(ended, 'Beta').Subtitle, '1 thread · Done');
  const working = s.list(1);
  assert.deepEqual(titles(working), ['ask', 'Alpha']);
  assert.match(working[1].Subtitle, /Alpha$/); assert.match(working[2].Subtitle, /^2 of 6 · /);
  assert.deepEqual(titles(s.list(3)), ['Alpha', 'Past']);
});

test('an open folder holds every category and machine, with the state of each thread', () => {
  const s = setup();
  const Folder = s.find(s.list(0, {Action: 1}), 'Alpha').Route;
  const messages = s.list(0, {Folder});
  assert.equal(messages[0].Folder, Folder); assert.equal(messages[0].Title, 'Alpha');
  assert.deepEqual(titles(messages), ['ask', 'run', 'done', 'done2', 'nap', 'closed']);
  assert.match(messages[3].Subtitle, /Laptop$/);
  assert.deepEqual(messages.slice(1).map(m => m.Flags), [0, 0, 0, 0, flag.SNOOZED, flag.SETTLED]);
  // Paging stays inside the folder, and leaving it selects its row again.
  const page = s.list(0, {Folder, Offset: 4, Limit: 6, Action: 2, Revision: messages[0].Revision});
  assert.deepEqual(titles(page), ['nap', 'closed']);
  const back = s.list(0, {Route: Folder, Index: 2, Limit: 6});
  assert.equal(back[0].Folder, ''); assert.equal(titles(back)[back[0].Index], 'Alpha');
});

test('servers without groups keep the flat list', () => {
  const s = setup({threads: defaults().map(({group, ...t}) => t)});
  assert.deepEqual(titles(s.list(0, {Action: 1})), ['done', 'done2', 'loose', 'other']);
});

test('moving a thread leaves its old folder first; settled folders are not offered', () => {
  const s = setup();
  const Route = s.find(s.list(0, {Action: 1}), 'Beta').Route;
  const thread = s.find(s.list(0, {Folder: Route}), 'other').Route;
  const choices = s.handle({Command: command.FOLDERS, Route: thread});
  assert.deepEqual(choices.slice(1).map(m => m.Title), ['Remove from group', 'New group', 'Alpha']);
  const result = s.handle({Command: command.FILE, Route: thread, Choice: choices[3].Route, Folder: Route, Limit: 60});
  assert.deepEqual(s.written(), [{environmentId: 'home', threadId: 'other', action: 'ungroup'}, {environmentId: 'home', threadId: 'other', action: 'group', group: alpha}]);
  assert.equal(result[0].Folder, '', 'the emptied folder closes'); assert.equal(result[0].Notice, 'Moved to Alpha');
  assert.deepEqual(titles(result), ['Alpha', 'loose']);
});

test('a refused move puts the thread back and reports the failure', () => {
  const s = setup({refuse: (name, args) => name === 't3_thread_group' && args.action === 'group' && args.group.id === 'alpha' ? Object.assign(new Error('off'), {code: 'capability_denied', refused: true}) : null});
  const ended = s.list(0, {Action: 1}), beta = s.find(ended, 'Beta').Route;
  const thread = s.find(s.list(0, {Folder: beta}), 'other').Route;
  const result = s.handle({Command: command.FILE, Route: thread, Choice: s.find(ended, 'Alpha').Route, Folder: beta});
  assert.equal(result[0].Kind, kind.ERROR); assert.match(result[0].Text, /Thread groups/);
  assert.equal(s.threads.find(t => t.threadId === 'other').group.id, 'beta');
  assert.deepEqual(titles(s.list(0)), ['Alpha', 'loose', 'Beta']);
});

test('a dictated name creates a valid T3 group, or joins the open one with that name', () => {
  const s = setup();
  const Route = s.find(s.list(0, {Action: 1}), 'loose').Route;
  s.handle({Command: command.FILE, Route, Choice: 'new', Message: '  Été   à venir. '});
  const {group} = s.written()[0];
  assert.equal(group.name, 'Été à venir'); assert.match(group.id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-a[a-f0-9]{3}-[a-f0-9]{12}$/);
  s.handle({Command: command.FILE, Route, Choice: 'new', Message: 'alpha'});
  assert.deepEqual(s.written().at(-1).group, alpha);
  s.handle({Command: command.FILE, Route, Choice: 'new', Message: 'past'});
  assert.notEqual(s.written().at(-1).group.id, 'past');
  assert.equal(s.handle({Command: command.FILE, Route, Choice: 'new', Message: ' . '})[0].Kind, kind.ERROR);
});

test('folder actions touch only the threads listed under it in the category', () => {
  const s = setup();
  const Route = s.find(s.list(0, {Action: 1}), 'Alpha').Route;
  s.handle({Command: command.ORGANIZE, Route, Category: 0, Action: 1});
  assert.deepEqual(s.written().map(a => [a.action, a.threadId]), [['settle', 'done'], ['settle', 'done2']]);
  assert.equal(s.handle({Command: command.ORGANIZE, Route, Category: 1, Action: 1})[0].Kind, kind.ERROR, 'active work is never settled in bulk');
  assert.equal(s.handle({Command: command.ORGANIZE, Route, Category: 3, Action: 5})[0].Kind, kind.ERROR);
  assert.equal(s.written().length, 2);
  s.handle({Command: command.ORGANIZE, Route, Category: 1, Action: 10});
  assert.deepEqual(s.written().slice(2).map(a => [a.action, a.threadId, a.snoozedUntil]), [['snooze', 'ask', undefined], ['snooze', 'run', undefined]]);
});

test('a new thread in a folder offers its projects, joins it, and survives a refused group', () => {
  for (const refused of [false, true]) {
    const s = setup({refuse: name => refused && name === 't3_thread_group' ? Object.assign(new Error('off'), {code: 'capability_denied'}) : null});
    const Folder = s.find(s.list(0, {Action: 1}), 'Alpha').Route;
    const projects = s.handle({Command: command.ENVIRONMENTS, Folder});
    assert.equal(projects[0].Action, 1);
    assert.deepEqual(projects.slice(1).map(m => [m.Title, m.Subtitle]), [['Project one', 'Server'], ['Project two', 'Laptop']]);
    const input = {Command: command.CREATE, Creation: projects[0].Creation, Route: projects[2].Route, Message: 'Go.'};
    assert.equal(s.handle(input)[0].Kind, kind.CREATED);
    assert.deepEqual(s.written().at(-1), {environmentId: 'laptop', threadId: 'created', action: 'group', group: alpha});
    const count = s.written().length;
    s.handle(input); assert.equal(s.written().length, count, 'a repeated packet neither launches nor files again');
    assert.equal(s.list(1, {Action: 1})[0].Notice, refused ? 'Thread created outside its group' : '');
  }
});

test('read-only connections browse folders and change nothing', () => {
  const s = setup({access: 'read-only'});
  const ended = s.list(0, {Action: 1}), Folder = s.find(ended, 'Alpha').Route, Route = s.find(ended, 'loose').Route;
  assert.equal(titles(s.list(0, {Folder})).length, 6);
  for (const payload of [{Command: command.FOLDERS, Route}, {Command: command.FILE, Route, Choice: Folder}, {Command: command.ORGANIZE, Route: Folder, Category: 0, Action: 1}, {Command: command.ENVIRONMENTS, Folder}])
    assert.equal(s.handle(payload)[0].Kind, kind.ERROR);
  assert.equal(s.written().length, 0);
});
