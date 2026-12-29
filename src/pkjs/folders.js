'use strict';
// T3 thread groups, shown as folders. Threads that share a group id form one
// folder across projects and machines. T3 omits the group while its setting is off.
var sha256 = require('js-sha256').sha256;
var i18n = require('./i18n');
var api = require('./client');
var activity = require('./activity');
var text = require('./text');
var colors = {gray: 0xaaaaaa, red: 0xff0000, orange: 0xff5500, amber: 0xffaa00, yellow: 0xffaa00, lime: 0x55aa00, green: 0x00aa00,
  emerald: 0x00aa55, teal: 0x00aaaa, cyan: 0x00aaff, sky: 0x00aaff, blue: 0x0055ff, indigo: 0x5555ff, violet: 0xaa55ff,
  purple: 0xaa00ff, fuchsia: 0xff00ff, pink: 0xff55aa, rose: 0xff0055};
function routeOf(id) { return sha256('folder:' + id).slice(0, 16); }
function clean(group) {
  if (!group || !group.id || !group.name) return null;
  var copy = {id: group.id, name: group.name};
  if (group.icon) copy.icon = group.icon;
  return copy;
}
// The latest thread names the folder: a rename reaches its threads one at a time.
function build(rows) {
  var result = {};
  rows.forEach(function (row) {
    if (!row.group) return;
    var route = routeOf(row.group.id), folder = result[route];
    if (!folder) folder = result[route] = {route: route, group: row.group, updatedAt: row.updatedAt, members: []};
    folder.members.push(row);
    if (row.updatedAt > folder.updatedAt) { folder.updatedAt = row.updatedAt; folder.group = row.group; }
  });
  return result;
}
// Rows arrive sorted. A folder takes the place of its most urgent thread, and
// a thread that waits for the user stays reachable in one press.
function outline(rows, folders, hoist) {
  var first = [], rest = [], shown = {};
  rows.forEach(function (row) {
    var urgent = hoist && !row.offline && activity.needsInput(row);
    if (urgent) first.push(row); else if (!row.group) rest.push(row);
    if (!row.group) return;
    var route = routeOf(row.group.id);
    if (!shown[route]) {
      shown[route] = {route: route, folder: folders[route], title: folders[route].group.name, lead: row, visible: []};
      rest.push(shown[route]);
    }
    shown[route].visible.push(row);
  });
  return first.concat(rest);
}
function contents(folder) {
  function rank(row) { return row.settled ? 4 : row.snoozed ? 3 : activity.needsInput(row) ? 0 : activity.working(row) ? 1 : 2; }
  return folder.members.slice().sort(function (a, b) {
    return rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt) || a.route.localeCompare(b.route);
  });
}
function size(entry) {
  var count = entry.visible.length, total = entry.folder.members.length;
  if (count !== total) return i18n.t('count_of').replace('%d', count).replace('%d', total);
  return count === 1 ? i18n.t('count_one') : i18n.t('count_many').replace('%d', count);
}
function color(entry) { return colors[(entry.folder.group.icon || {}).color] || colors.gray; }
// As in T3, a folder whose threads are all settled is history, not a destination.
function destinations(folders, row) {
  var current = row.group ? routeOf(row.group.id) : '', result = [];
  if (current) result.push({route: 'remove', title: i18n.t('folder_remove'), subtitle: row.group.name});
  result.push({route: 'new', title: i18n.t('folder_new'), subtitle: i18n.t('folder_new_help')});
  return result.concat(Object.keys(folders).map(function (route) { return folders[route]; }).filter(function (folder) {
    return folder.route !== current && folder.members.some(function (member) { return !member.settled; });
  }).sort(function (a, b) { return b.updatedAt.localeCompare(a.updatedAt) || a.route.localeCompare(b.route); }).map(function (folder) {
    return {route: folder.route, title: folder.group.name, subtitle: folder.members.length === 1 ? i18n.t('count_one') : i18n.t('count_many').replace('%d', folder.members.length)};
  }));
}
function create(name, folders) {
  name = text.clip(String(name || '').replace(/[\x00-\x20\x7f-\xa0]+/g, ' ').trim().replace(/\.$/, ''), 80).trim();
  if (!name) return null;
  var same = Object.keys(folders).filter(function (route) {
    return folders[route].group.name.toLowerCase() === name.toLowerCase() && folders[route].members.some(function (row) { return !row.settled; });
  })[0];
  if (same) return folders[same].group;
  var id = sha256(name + ':' + Date.now() + ':' + Math.random());
  return {id: [id.slice(0, 8), id.slice(8, 12), '4' + id.slice(13, 16), 'a' + id.slice(17, 20), id.slice(20, 32)].join('-'),
    name: name, icon: {kind: 'lucide', name: 'folder', color: 'blue'}};
}
function set(client, target, group, callback) {
  var args = {environmentId: target.environmentId, threadId: target.threadId, action: group ? 'group' : 'ungroup'};
  if (group) args.group = group;
  client.tool('t3_thread_group', args, function (error) {
    // T3 denies the call while Thread groups is off. An older server has no such tool.
    if (error && (error.code === 'capability_denied' || (!error.refused && /^(protocol|invalid_request)$/.test(error.code)))) error = api.problem(i18n.t('folder_unavailable'), 'folder');
    else if (error && error.code === 'invalid_request') error = api.problem(i18n.t('stale_list'), 'stale');
    callback(error || null);
  });
}
// T3 refuses a direct move. Put the thread back if its new folder is refused.
function move(client, row, group, callback) {
  var previous = row.group || null;
  if (previous && group && previous.id === group.id) return callback(null);
  function join() {
    if (!group) { row.group = null; return callback(null); }
    set(client, row, group, function (error) {
      if (!error) { row.group = group; return callback(null); }
      if (!previous) return callback(error);
      set(client, row, previous, function (failed) { row.group = failed ? null : previous; callback(error); });
    });
  }
  if (!previous) return join();
  set(client, row, null, function (error) { if (error) callback(error); else join(); });
}
module.exports = {routeOf: routeOf, clean: clean, build: build, outline: outline, contents: contents, size: size, color: color,
  destinations: destinations, create: create, set: set, move: move};
