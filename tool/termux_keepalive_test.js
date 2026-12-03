// 通话保活必须静音：只允许 wake lock，禁止创建 Termux:API 通知。
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const file = path.join(__dirname, '..', 'lib/src/termux_keepalive.dart');
const src = fs.readFileSync(file, 'utf8');

assert(src.includes("'termux-wake-lock'"), 'call keepalive must retain wake lock');
assert(!src.includes("'termux-notification',"), 'must not create a Termux notification');
assert(!src.includes("'Kewe 通话中'"), 'old notification title must be gone');
assert(!src.includes("'--priority'"), 'no notification priority flags');
assert(src.includes("'termux-notification-remove'"), 'stale notifications should be removed silently');

console.log('TERMUX_KEEPALIVE_TEST_PASS=1');
