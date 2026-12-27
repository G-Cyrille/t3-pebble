'use strict';
// Recent T3 builds distinguish a human prompt from a wait on another agent.
// For older servers, fall back to the original waiting status.
function needsInput(thread) {
  if (typeof thread.waitingForInput === 'boolean') return thread.waitingForInput;
  if (thread.pendingRequestCount > 0 || (thread.pendingQuestionRequestIds || []).length) return true;
  return thread.status === 'waiting' && !thread.blockedOnThreadWait;
}
var active = ['preparing', 'queued', 'starting', 'running', 'waiting'];
function working(thread) { return needsInput(thread) || active.indexOf(thread.status) >= 0; }
module.exports = {needsInput: needsInput, working: working, active: active};
