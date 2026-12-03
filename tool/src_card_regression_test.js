// 联网来源「交互卡片」三项回归：
// 1) 点标题栏折叠只能折叠列表，不能把整块卡片重绘掉（历史卡片会直接消失）
// 2) 卡片不随历史消息还原：刷新后不再从落库数据里复活
// 3) 插件卡片不自动配图：后端不再补图，前端也不再从正文抓图当封面
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'deepseek-chat.js'), 'utf8');
const dart = fs.readFileSync(path.join(root, 'lib/src/chat_send.dart'), 'utf8');

let pass = 0;
function ok(name, cond) {
  if (!cond) {
    console.error('SRC_CARD_REGRESSION_FAIL: ' + name);
    process.exit(1);
  }
  pass++;
}

// ---------- 1) 标题栏折叠：本地切换，不重绘 ----------
const headAt = js.indexOf("if (tn.closest('.dsc-src-head')) {");
ok('head_branch_exists', headAt >= 0);
const headBlock = js.slice(headAt, headAt + 900);
ok('head_branch_no_rerender', headBlock.indexOf('dscRenderSrcCards') < 0);
ok('head_branch_no_global_state_flip', headBlock.indexOf('state.srcOpenAll = !state.srcOpenAll') < 0);
ok('head_branch_local_toggle', headBlock.indexOf("classList.toggle('collapsed'") > 0);
ok('head_branch_persists_user_state', headBlock.indexOf('dataset.userCollapsed') > 0);

// ---------- 2) 渲染时保留用户折叠态 ----------
ok('render_keeps_user_collapsed', js.indexOf("host.dataset.userCollapsed === '1'") > 0);
ok('render_records_count', js.indexOf('host._dscSrcCount = items.length;') > 0);
ok('ensure_card_skips_same_count', js.indexOf('oldHost._dscSrcCount !== t.srcItems.length') > 0);

// ---------- 3) 历史消息（刷新后装载）不再还原卡片 ----------
ok('history_card_guarded_by_restored', js.indexOf('!m._restored') > 0);
const restoredMarks = js.split('m._restored = true').length - 1;
ok('restored_marked_on_all_hydration_paths', restoredMarks >= 3);

// ---------- 4) 后端不再自动补图 ----------
ok('backend_patch_calls_removed', dart.indexOf('dsPatchSourceImages') < 0);
ok('backend_patch_jobs_removed', dart.indexOf('patchJobs') < 0);

// ---------- 5) 前端不再抓正文图当封面 ----------
ok('render_no_harvest_pool', js.indexOf('var pool = [];') > 0);
ok('ensure_card_no_cover', js.indexOf("image: '',") > 0);
ok('inline_pics_skip_plugin', js.indexOf("s.kind === 'plugin_result' || s.plugin === 'moji'") > 0);

console.log('SRC_CARD_REGRESSION_PASS=' + pass);
