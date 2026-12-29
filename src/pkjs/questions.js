'use strict';
// Answers an agent's structured question. Permission requests stay on the computer.
var i18n = require('./i18n');
var api = require('./client');
var text = require('./text');
var protocol = require('./protocol');
function Questions(controller) { this.owner = controller; this.client = controller.client; this.current = null; }
function stale() { return api.problem(i18n.t('question_none'), 'stale'); }
Questions.prototype.start = function (row, callback, generation) {
  var self = this, target = {environmentId: row.environmentId, threadId: row.threadId};
  self.current = null;
  if (self.client.access === 'read-only') return callback(api.problem(i18n.t('rights_readonly'), 'capability_denied'));
  self.client.tool('t3_pending_request', {environmentId: target.environmentId, threadId: target.threadId, action: 'list'}, function (error, list) {
    if (generation !== self.owner.generation) return;
    if (error) return callback(error);
    var id = (list.requestIds || [])[0];
    if (!id) return callback(stale());
    self.client.tool('t3_pending_request', {environmentId: target.environmentId, threadId: target.threadId, action: 'read', requestId: id}, function (error, request) {
      if (generation !== self.owner.generation) return;
      if (error) return callback(error);
      if (!(request.questions || []).length) return callback(stale());
      self.current = {route: row.route, target: target, id: id, questions: request.questions, index: 0, answers: {}, labels: [], picked: {}, uncertain: false};
      callback(null, self.prompt());
    });
  });
};
Questions.prototype.prompt = function () {
  var state = this.current, question = state.questions[state.index], total = state.questions.length;
  if (!question) return [{Kind: protocol.kind.PROMPT, Action: 1, Title: i18n.t('answer_confirm'),
    Text: text.clip(state.labels.join('\n\n'), protocol.textBytes)}];
  var body = question.question, options = question.options || [];
  options.forEach(function (option) { body += '\n\n- ' + option.label + (option.description ? '\n' + option.description : ''); });
  return [{Kind: protocol.kind.PROMPT, Action: options.length ? 0 : 2,
    Title: text.clip((total > 1 ? state.index + 1 + '/' + total + ' · ' : '') + question.header, 78),
    Text: text.clip(text.readable(body), protocol.textBytes)}];
};
Questions.prototype.options = function (offset, selected) {
  var state = this.current, question = state.questions[state.index];
  var rows = (question.options || []).map(function (option, index) {
    return {route: 'o' + index, title: (question.multiSelect ? state.picked[index] ? '[x] ' : '[  ] ' : '') + option.label, subtitle: option.description};
  });
  if (question.multiSelect) rows.push({route: 'done', title: i18n.t('answer_done')});
  if (question.allowCustomAnswer !== false) rows.push({route: 'dictate', title: i18n.t('reply_dictate')});
  if (question.required === false) rows.push({route: 'skip', title: i18n.t('answer_skip')});
  var result = this.owner.creation.page(rows, offset, 3);
  result[0].Index = selected || 0;
  return result;
};
Questions.prototype.show = function (row, action, offset, callback, generation) {
  var state = this.current;
  if (!action) return this.start(row, callback, generation);
  if (!state || state.route !== row.route || (action === 1 && !state.questions[state.index])) return callback(stale());
  callback(null, action === 1 ? this.options(offset) : this.prompt());
};
Questions.prototype.answer = function (row, message, callback) {
  var self = this, state = self.current, choice = message.Choice;
  if (!state || state.route !== row.route) return callback(stale());
  if (message.Action === 2) return self.submit(row, callback);
  var question = state.questions[state.index];
  if (!question) return callback(null, self.prompt());
  function record(value, label) {
    if (value !== undefined) state.answers[question.id] = value;
    state.labels.push(question.header + '\n- ' + label);
    state.index++; state.picked = {};
    callback(null, self.prompt());
  }
  function value(option) { return option.value === undefined ? option.label : option.value; }
  if (choice === 'dictate') {
    if (typeof message.Message !== 'string' || !message.Message.trim() || text.bytes(message.Message) > 900) return callback(api.problem(i18n.t('reply_long'), 'input'));
    return record(message.Message.trim(), message.Message.trim());
  }
  if (choice === 'skip' && question.required === false) return record((question.options || []).length ? undefined : '', i18n.t('answer_skip'));
  if (choice === 'done' && question.multiSelect) {
    var picked = question.options.filter(function (_, index) { return state.picked[index]; });
    if (picked.length < (question.minSelections || (question.required ? 1 : 0))) return callback(null, self.options(message.Offset || 0));
    return record(picked.map(value), picked.map(function (option) { return option.label; }).join(', ') || i18n.t('answer_nothing'));
  }
  var index = /^o\d+$/.test(choice || '') ? +choice.slice(1) : -1, option = (question.options || [])[index];
  if (!option) return callback(stale());
  if (!question.multiSelect) return record(value(option), option.label);
  state.picked[index] = !state.picked[index];
  callback(null, self.options(message.Offset || 0, index % protocol.pageSize));
};
Questions.prototype.submit = function (row, callback) {
  var self = this, state = self.current;
  if (state.questions[state.index]) return callback(null, self.prompt());
  function call(action, extra, done) {
    var args = {environmentId: state.target.environmentId, threadId: state.target.threadId, action: action};
    Object.keys(extra).forEach(function (key) { args[key] = extra[key]; });
    self.client.tool('t3_pending_request', args, done);
  }
  function sent() {
    if (self.current === state) self.current = null;
    delete self.owner.documents[row.route];
    callback(null, [{Kind: protocol.kind.SENT, Text: i18n.t('reply_sent')}]);
  }
  function respond() {
    call('respond', {requestId: state.id, answers: state.answers}, function (error) {
      if (!error) return sent();
      if (/^(network|timeout|http|protocol|auth)$/.test(error.code)) { state.uncertain = true; return callback(api.problem(i18n.t('answer_retry'), 'pending')); }
      if (self.current === state) self.current = null;
      callback(error.code === 'invalid_request' ? stale() : error);
    });
  }
  if (!state.uncertain) return respond();
  // A lost response may have been accepted. A question no longer pending was answered.
  call('list', {}, function (error, list) {
    if (error) return callback(api.problem(i18n.t('answer_retry'), 'pending'));
    if ((list.requestIds || []).indexOf(state.id) < 0) return sent();
    respond();
  });
};
module.exports = {Questions: Questions};
