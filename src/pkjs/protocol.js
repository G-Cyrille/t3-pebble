'use strict';
module.exports = {
  command: {LIST: 1, READ: 2, SEND: 3, POLL: 4, RETRY: 5, ORGANIZE: 6, SEEN: 7, ENVIRONMENTS: 8, PROJECTS: 9, CREATE: 10, CREATE_ACK: 11, FOLDERS: 12, FILE: 13, QUESTION: 14, ANSWER: 15},
  kind: {LIST: 1, ROW: 2, READ: 3, ERROR: 4, SENT: 5, NOTICE: 6, CONNECTED: 7, RESET: 8, UPDATED: 9, CHOICES: 10, CHOICE: 11, CREATED: 12, CREATION_DRAFT: 13, PROMPT: 14},
  // Row flags describe the thread itself: a folder mixes every category.
  row: {FOLDER: 1, SETTLED: 2, SNOOZED: 4},
  pageSize: 6,
  textBytes: 1100
};
