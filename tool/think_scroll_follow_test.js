#!/usr/bin/env node
/**
 * 思考链追底滚动回归测试
 * 从真实 deepseek-chat.js 抽取 dscFlushThinkText / dscThinkFollowBottom /
 * dscBindThinkFollow，在 mock DOM 上验证「大吞吐时仍自动贴底」。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC_PATH = path.join(__dirname, '..', 'deepseek-chat.js');
const src = fs.readFileSync(SRC_PATH, 'utf8');

const START = '    function dscFlushThinkText(t, forceScroll) {';
const END = '    function startTyper() {';
const s = src.indexOf(START);
const e = src.indexOf(END);
if (s < 0 || e < 0 || e <= s) {
    console.error('抽取失败：找不到函数边界');
    process.exit(1);
}
const code = src.slice(s, e);

// ---------------- mock ----------------
let clock = 1000;
const scrollToBottomCalls = [];

function makeEl() {
    const el = {
        scrollHeight: 300,
        clientHeight: 300,
        _scrollTop: 0,
        children: [],
        listeners: {},
        classList: {
            _s: { open: true },
            contains(c) { return !!this._s[c]; },
            add(c) { this._s[c] = true; },
            remove(c) { delete this._s[c]; },
            toggle(c) { if (this._s[c]) delete this._s[c]; else this._s[c] = true; },
        },
        addEventListener(t, f) { (el.listeners[t] = el.listeners[t] || []).push(f); },
        fire(t, ev) { (el.listeners[t] || []).forEach((f) => f(ev || {})); },
        appendChild(n) { n.parentNode = el; el.children.push(n); },
        querySelector() { return null; },
    };
    Object.defineProperty(el, 'scrollTop', {
        get() { return el._scrollTop; },
        set(v) {
            const max = Math.max(0, el.scrollHeight - el.clientHeight);
            const old = el._scrollTop;
            el._scrollTop = Math.max(0, Math.min(v, max));
            if (el._scrollTop !== old) {
                // 真实的 scroll 事件在下一帧才到
                setImmediate(() => el.fire('scroll', {}));
            }
        },
    });
    Object.defineProperty(el, 'textContent', {
        get() { return el.children.map((c) => c.data || '').join(''); },
        set(v) {
            el.children.forEach((n) => { n.parentNode = null; });
            el.children = [];
            if (v !== '' && v != null) {
                el.children.push({ nodeType: 3, data: String(v), parentNode: el });
            }
        },
    });
    Object.defineProperty(el, 'scroll', {
        get() { return { scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }; },
    });
    return el;
}

const msgWrap = makeEl();

function buildApi() {
    const ctx = {
        window: { performance: { now: () => clock } },
        performance: { now: () => clock },
        document: {
            createTextNode(txt) { return { nodeType: 3, data: String(txt), parentNode: null }; },
        },
        $: (id) => (id === 'dscMessages' ? msgWrap : null),
        isNearBottom: () => true,
        scrollToBottom: (f) => scrollToBottomCalls.push(f),
        NEAR_BOTTOM_THRESHOLD: 160,
        Math,
        Date,
        setTimeout,
        setImmediate,
        console,
    };
    vm.createContext(ctx);
    vm.runInContext(
        code +
        '\n;this.__api = { dscFlushThinkText: dscFlushThinkText, ' +
        'dscThinkFollowBottom: dscThinkFollowBottom, ' +
        'dscBindThinkFollow: dscBindThinkFollow };',
        ctx
    );
    return ctx.__api;
}

function newTyper(el) {
    const t = {
        thinkBodyEl: el,
        thinkPanelEl: el,          // 测试里面板与 body 共用同一对象，classList 带 open
        reasoningShown: '',
        thinkDomText: '',
        thinkDomNode: null,
        lastThinkScrollTs: 0,
        thinkUserDetached: false,
        thinkTouchActive: false,
        thinkScrollSetTop: 0,
        thinkOuterSynced: false,
    };
    // 真实代码里绑定发生在流开始时，这里按同样顺序绑定
    api.dscBindThinkFollow(t, el);
    return t;
}

function tick(ms) { clock += (ms || 50); }

let pass = 0;
let fail = 0;
function check(name, cond, detail) {
    if (cond) { pass++; console.log('  ✓ ' + name); }
    else { fail++; console.log('  ✗ ' + name + (detail ? '  → ' + detail : '')); }
}

// ---------------- 用例 ----------------
const api = buildApi();

console.log('\n[T1] 一次性增长 4000px（大吞吐主场景）');
{
    const el = makeEl();
    const t = newTyper(el);
    el.scrollHeight = 300 + 4000;      // 内容一次猛增
    t.reasoningShown = 'x'.repeat(4000);
    tick(50);
    api.dscFlushThinkText(t, false);
    check('贴到最底部', el.scrollTop === 4000, 'scrollTop=' + el.scrollTop);
}

console.log('\n[T2] 连续 10 次每次 +800px（流式渐进）');
{
    const el = makeEl();
    const t = newTyper(el);
    let h = 300;
    let allStuck = true;
    for (let i = 1; i <= 10; i++) {
        h += 800;
        el.scrollHeight = h;
        t.reasoningShown = 'y'.repeat(i * 100);
        tick(50);
        api.dscFlushThinkText(t, false);
        const max = el.scrollHeight - el.clientHeight;
        if (el.scrollTop !== max) allStuck = false;
    }
    check('每一轮都跟到底', allStuck, 'scrollTop=' + el.scrollTop + ' max=' + (el.scrollHeight - 300));
}

console.log('\n[T3] 用户手动上滚后保持原位');
{
    const el = makeEl();
    const t = newTyper(el);
    el.scrollHeight = 300 + 4000;
    t.reasoningShown = 'a'.repeat(4000);
    tick(50);
    api.dscFlushThinkText(t, false);
    check('前置：先贴底', el.scrollTop === 4000, 'scrollTop=' + el.scrollTop);

    // 用户往上拖到顶
    el._scrollTop = 0;
    el.fire('scroll', {});
    check('识别为用户上滚', t.thinkUserDetached === true, 'detached=' + t.thinkUserDetached);

    el.scrollHeight = 300 + 5000;
    t.reasoningShown = 'a'.repeat(5000);
    tick(50);
    api.dscFlushThinkText(t, false);
    check('不抢滚动位置', el.scrollTop === 0, 'scrollTop=' + el.scrollTop);
}

console.log('\n[T4] 用户滚回底部后自动恢复跟随');
{
    const el = makeEl();
    const t = newTyper(el);
    el.scrollHeight = 300 + 3000;
    t.reasoningShown = 'b'.repeat(3000);
    tick(50);
    api.dscFlushThinkText(t, false);

    el._scrollTop = 0;
    el.fire('scroll', {});
    check('前置：已脱离', t.thinkUserDetached === true);

    // 用户自己滑回底部
    el._scrollTop = el.scrollHeight - el.clientHeight;
    el.fire('scroll', {});
    check('回到底部后恢复', t.thinkUserDetached === false, 'detached=' + t.thinkUserDetached);

    el.scrollHeight = 300 + 4500;
    t.reasoningShown = 'b'.repeat(4500);
    tick(50);
    api.dscFlushThinkText(t, false);
    check('继续跟底', el.scrollTop === 4500, 'scrollTop=' + el.scrollTop);
}

console.log('\n[T5] 手指按住期间不抢滚动');
{
    const el = makeEl();
    const t = newTyper(el);
    el.scrollHeight = 300 + 2000;
    t.reasoningShown = 'c'.repeat(2000);
    tick(50);
    api.dscFlushThinkText(t, false);

    el.fire('touchstart', {});
    check('进入触摸态', t.thinkTouchActive === true);
    el.scrollHeight = 300 + 3500;
    t.reasoningShown = 'c'.repeat(3500);
    tick(50);
    api.dscFlushThinkText(t, false);
    check('触摸期间不动', el.scrollTop === 2000, 'scrollTop=' + el.scrollTop);

    el.fire('touchend', {});
    check('离开触摸态', t.thinkTouchActive === false);
}

console.log('\n[T6] 面板折叠后不再滚动');
{
    const el = makeEl();
    const t = newTyper(el);
    el.scrollHeight = 300 + 2000;
    t.reasoningShown = 'd'.repeat(2000);
    tick(50);
    api.dscFlushThinkText(t, false);
    const before = el.scrollTop;
    el.classList.remove('open');
    el.scrollHeight = 300 + 3000;
    t.reasoningShown = 'd'.repeat(3000);
    tick(50);
    api.dscFlushThinkText(t, false);
    check('折叠态不动', el.scrollTop === before, 'before=' + before + ' after=' + el.scrollTop);
}

console.log('\n[T7] 内容未溢出时不写 scrollTop');
{
    const el = makeEl();
    const t = newTyper(el);
    el.scrollHeight = 250;             // < clientHeight
    t.reasoningShown = 'e'.repeat(10);
    tick(50);
    api.dscFlushThinkText(t, false);
    check('scrollTop 保持 0', el.scrollTop === 0, 'scrollTop=' + el.scrollTop);
    check('基准值归零', t.thinkScrollSetTop === 0);
}

console.log('\n[T8] 程序滚动触发的 scroll 事件不误判');
{
    const el = makeEl();
    const t = newTyper(el);
    el.scrollHeight = 300 + 4000;
    t.reasoningShown = 'f'.repeat(4000);
    tick(50);
    api.dscFlushThinkText(t, false);
    el.fire('scroll', {});             // 模拟自己设置 scrollTop 之后浏览器派发的 scroll
    check('未被判为用户操作', t.thinkUserDetached === false, 'detached=' + t.thinkUserDetached);
}

console.log('\n[T9] force 忽略脱离状态');
{
    const el = makeEl();
    const t = newTyper(el);
    el.scrollHeight = 300 + 4000;
    t.reasoningShown = 'g'.repeat(4000);
    t.thinkUserDetached = true;
    tick(50);
    api.dscFlushThinkText(t, true);
    check('强制贴底', el.scrollTop === 4000, 'scrollTop=' + el.scrollTop);
}

console.log('\n[T10] 首次贴底时外层消息列表跟随一次');
{
    const el = makeEl();
    const t = newTyper(el);
    scrollToBottomCalls.length = 0;
    el.scrollHeight = 300 + 500;
    t.reasoningShown = 'h'.repeat(500);
    tick(50);
    api.dscFlushThinkText(t, false);
    check('调用了 scrollToBottom', scrollToBottomCalls.length === 1, 'calls=' + scrollToBottomCalls.length);
    tick(50);
    el.scrollHeight = 300 + 900;
    t.reasoningShown = 'h'.repeat(900);
    api.dscFlushThinkText(t, false);
    check('只跟随一次', scrollToBottomCalls.length === 1, 'calls=' + scrollToBottomCalls.length);
}

console.log('\n[T11] 旧实现对照（证明根因）');
{
    // 旧逻辑：gap < 48 才滚
    function oldFollow(t, el) {
        var gap = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (gap < 48) el.scrollTop = el.scrollHeight;
    }
    const el = makeEl();
    el.scrollHeight = 300 + 4000;
    oldFollow({}, el);
    check('旧逻辑在这种情况下不滚', el.scrollTop === 0, 'scrollTop=' + el.scrollTop);

    const el2 = makeEl();
    let h = 300;
    let stuck = 0;
    for (let i = 1; i <= 5; i++) {
        h += 200;
        el2.scrollHeight = h;
        oldFollow({}, el2);
        if (el2.scrollTop !== h - 300) stuck++;
    }
    check('旧逻辑 5 轮全部掉队', stuck === 5, 'stuck=' + stuck + '/5');
}

console.log('\n[T12] 源码结构断言');
{
    check('新函数已落地', src.includes('function dscThinkFollowBottom(') && src.includes('function dscBindThinkFollow('));
    check('旧 gap<48 判据已移除', !src.includes('if (forceScroll || gap < 48) el.scrollTop = el.scrollHeight;'));
    check('每次流重置标志', src.includes('t.thinkUserDetached = false;') && src.includes('t.thinkOuterSynced = false;'));
    check('展开历史面板贴底', src.includes('tb.scrollTop = tb.scrollHeight;'));
    check('search_progress 不再直写 textContent',
        !src.includes("t.reasoningShown = t.reasoningBuf;\n                            if (t.thinkBodyEl) t.thinkBodyEl.textContent = t.reasoningShown;"));
}

console.log('\n================ 结果 ================');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail === 0 ? 0 : 1);
