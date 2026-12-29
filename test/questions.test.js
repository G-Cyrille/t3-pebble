'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Controller} = require('../src/pkjs/controller');
const {command, kind} = require('../src/pkjs/protocol');
const i18n = require('../src/pkjs/i18n');
i18n.set('en');
const single = {id: 'q1', header: 'Rollout', question: 'Who first?', options: [{label: 'Everyone', description: 'Now', value: 'all'}, {label: 'Beta', description: ''}]};
const multi = {id: 'q2', header: 'Checks', question: 'Which?', multiSelect: true, minSelections: 1, allowCustomAnswer: false, options: [{label: 'Android', description: ''}, {label: 'Browser', description: ''}]};
const open = {id: 'q3', header: 'Name', question: 'Which name?', required: false, options: []};
function setup(questions, {access = 'full-access', respond} = {}) {
  const sent = [], answers = []; let pending = true, id = 0;
  const client = {url: 'https://t3.example.org', access, tool(name, args, cb) {
    assert.equal(name, 't3_pending_request'); assert.equal(args.environmentId, 'laptop'); assert.equal(args.threadId, 'thread');
    if (args.action === 'list') return cb(null, {requestIds: pending ? ['request'] : []});
    if (args.action === 'read') return cb(null, {requestId: 'request', questions});
    answers.push(args.answers);
    const error = respond && respond(answers.length, () => {pending = false;});
    if (error) return cb(error);
    pending = false; cb(null, {sequence: 1});
  }};
  const c = new Controller({client, send: m => sent.push(m), storage: {getItem: () => null, setItem() {}, removeItem() {}}});
  c.routes.route = {route: 'route', environmentId: 'laptop', threadId: 'thread', label: 'Laptop', title: 'Thread', status: 'waiting'};
  function handle(payload) {sent.length = 0; c.handle({Request: ++id, Route: 'route', ...payload}); return sent.slice();}
  return {handle, answers, resolve: () => {pending = false;}, ask: Action => handle({Command: command.QUESTION, Action}), pick: (Choice, Message) => handle({Command: command.ANSWER, Action: 0, Choice, Message}), submit: () => handle({Command: command.ANSWER, Action: 2})};
}

test('several questions are answered in order, reviewed, then sent once', () => {
  const s = setup([single, multi, open]);
  assert.match(s.ask(0)[0].Text, /Who first\?[\s\S]*Everyone\nNow/);
  assert.deepEqual(s.ask(1).slice(1).map(m => m.Title), ['Everyone', 'Beta', 'Dictate a reply'].map((t, i) => i < 2 ? t : i18n.t('reply_dictate')));
  assert.equal(s.pick('o0')[0].Title, '2/3 · Checks');
  assert.deepEqual(s.ask(1).slice(1).map(m => m.Route), ['o0', 'o1', 'done']);
  assert.equal(s.pick('done')[0].Kind, kind.CHOICES, 'the required minimum is enforced');
  const toggled = s.pick('o1'); assert.equal(toggled[0].Index, 1); assert.match(toggled[2].Title, /^\[x\]/);
  assert.equal(s.pick('done')[0].Action, 2, 'a free answer goes straight to dictation');
  const review = s.pick('dictate', 'Aurora')[0];
  assert.equal(review.Action, 1); assert.match(review.Text, /Everyone[\s\S]*Browser[\s\S]*Aurora/);
  assert.equal(s.answers.length, 0);
  assert.equal(s.submit()[0].Kind, kind.SENT);
  assert.deepEqual(s.answers, [{q1: 'all', q2: ['Browser'], q3: 'Aurora'}]);
});

test('a lost response is checked before answering again', () => {
  const lost = Object.assign(new Error('timeout'), {code: 'timeout'});
  for (const accepted of [true, false]) {
    const s = setup([single], {respond: (n, accept) => {if (n > 1) return null; if (accepted) accept(); return lost;}});
    s.ask(0); s.pick('o1');
    assert.match(s.submit()[0].Text, /not confirmed/);
    assert.equal(s.submit()[0].Kind, kind.SENT);
    assert.equal(s.answers.length, accepted ? 1 : 2);
  }
});

test('a question answered elsewhere, a permission request and read-only access send nothing', () => {
  const s = setup([single]); s.ask(0); s.resolve();
  assert.match(s.ask(0)[0].Text, /No question/); assert.equal(s.pick('o0')[0].Kind, kind.ERROR); assert.equal(s.submit()[0].Kind, kind.ERROR);
  const gone = setup([single], {respond: () => Object.assign(new Error('no'), {code: 'invalid_request', refused: true})});
  gone.ask(0); gone.pick('o0'); assert.match(gone.submit()[0].Text, /No question/);
  const reader = setup([single], {access: 'read-only'});
  assert.match(reader.ask(0)[0].Text, /[Rr]ead-only/);
  assert.equal(s.answers.length + reader.answers.length, 0);
});
