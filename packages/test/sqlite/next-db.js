'use strict';
require('../common');
const tmpdir = require('../tmpdir');
const { join } = require('node:path');

let cnt = 0;


function nextDb() {
  return join(tmpdir.path, `database-${cnt++}.db`);
}

module.exports = { nextDb };
