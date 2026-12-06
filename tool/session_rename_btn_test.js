// 会话列表：显式改名按钮（替代长按误触）
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'deepseek-chat.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'deepseek-chat.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond) {
    if (cond) { pass++; }
    else { fail++; console.log('FAIL: ' + name); }
}

// 1. 会话行渲染包含铅笔改名按钮
ok('buildItem 含 dsc-s-edit 按钮', js.includes('<button class="dsc-s-edit" data-rename="1"'));
ok('改名按钮带本地化 title', js.includes("data-rename=\"1\" title=\"' + escapeHtml(dscT('セッション名を変更'))"));
ok('测量探针行同步包含按钮', (js.match(/data-rename="1"/g) || []).length >= 2);
ok('改名按钮排在引用按钮之前', js.indexOf('data-rename="1"') < js.indexOf('data-ref="1"'));

// 2. 事件委托优先处理改名，且不触发会话选中
const clickBlock = js.slice(js.indexOf("sl.addEventListener('click'"), js.indexOf("sl.addEventListener('dblclick'"));
ok('click 委托识别 [data-rename]', clickBlock.includes("closest('[data-rename]')"));
ok('点击改名后调用 renameSession(id)', /renameBtn[^\n]*renameSession\(id\)/.test(clickBlock));
ok('改名分支先于引用/删除判断', clickBlock.indexOf('renameBtn') < clickBlock.indexOf('refBtn'));

// 3. 移除长按 600ms 改名
ok('不再存在长按计时器', !js.includes('pressTimer'));
ok('不再有 600ms 长按改名', !/setTimeout\([^)]*renameSession/s.test(js));
const touchBlock = js.slice(js.indexOf("sl.addEventListener('touchstart'"), js.indexOf("sl.addEventListener('touchmove'") === -1 ? js.length : js.indexOf("sl.addEventListener('touchmove'"));
ok('touchstart 不再触发改名', !touchBlock.includes('renameSession'));
ok('双击仍仅作桌面端辅助入口', js.includes("sl.addEventListener('dblclick'"));

// 4. 样式：按钮存在、多选态隐藏、固定行高不受影响
ok('css 定义 .dsc-s-edit', css.includes('.dsc-session-item .dsc-s-edit {'));
ok('css 定义 hover 态', css.includes('.dsc-session-item .dsc-s-edit:hover'));
ok('多选态隐藏改名按钮', css.includes('.dsc-sidebar.select-mode .dsc-session-item .dsc-s-edit { display: none; }'));
ok('按钮固定尺寸 flex-shrink:0', /\.dsc-s-edit \{[^}]*width: 26px; height: 26px;[^}]*flex-shrink: 0;/.test(css));

// 5. 缓存版本号
ok('js 版本号已更新', html.includes('deepseek-chat.js?v=20261206-noautofill1'));
ok('css 版本号已更新', html.includes('deepseek-chat.css?v=20261206-noautofill1'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
