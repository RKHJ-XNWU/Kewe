#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import io

JS = '/data/data/com.termux/files/home/kewe/deepseek-chat.js'
with io.open(JS, 'r', encoding='utf-8') as f:
    src = f.read()

def rep(old, new, n=1):
    global src
    c = src.count(old)
    if c != n:
        raise SystemExit('MATCH COUNT %d != %d for: %r' % (c, n, old[:200]))
    src = src.replace(old, new)

# 1) 把 DSC_THINK_CHUNK_CHARS 提到 dscFlushThinkText 之前（dscFlushThinkText 也要用）
rep(
"""    var DSC_THINK_DOM_WINDOW = 24000;
    var DSC_THINK_DOM_KEEP = 16000;

    function dscFlushThinkText(t, forceScroll) {""",
"""    var DSC_THINK_DOM_WINDOW = 24000;
    var DSC_THINK_DOM_KEEP = 16000;
    var DSC_THINK_CHUNK_CHARS = 4000;

    function dscFlushThinkText(t, forceScroll) {""")

rep(
"""    //   54 万字的面板打开也不再卡死。
    var DSC_THINK_CHUNK_CHARS = 4000;
    function dscSetThinkContent(el, text) {""",
"""    //   54 万字的面板打开也不再卡死。
    function dscSetThinkContent(el, text) {""")

# 2) dscFlushThinkText：窗口内再分块 + 增量更新最后一块
rep(
"""        t.thinkDomBase = base;
        var txt = base > 0 ? full.slice(base) : full;
        var prev = (typeof t.thinkDomText === 'string') ? t.thinkDomText : '';
        if (txt !== prev) {
            var node = t.thinkDomNode;
            if (!node || node.parentNode !== el) {
                el.textContent = '';
                node = document.createTextNode(txt);
                el.appendChild(node);
                t.thinkDomNode = node;
            } else if (txt.length > prev.length && txt.indexOf(prev) === 0 &&
                       typeof node.appendData === 'function') {
                // ★ 追記のみ：毎回 node.data で全文を差し替えない。
                //   思考 4125 字を 32ms ごとに丸ごと置換すると、1 秒あたり
                //   約 12 万文字ぶんのテキスト再測定が走り、メインスレッドが埋まる。
                //   その間 本文の描画がその後ろで待たされ、
                //   「本文がなかなか出ない → 最後にまとめて出る」になる。
                //   前端末が一致するときは差分だけ追加し、レイアウトを増分に抑える。
                node.appendData(txt.slice(prev.length));
            } else {
                node.data = txt;
            }
            t.thinkDomText = txt;
        }""",
"""        var baseChanged = base !== (t.thinkDomBase || 0);
        t.thinkDomBase = base;
        var txt = base > 0 ? full.slice(base) : full;

        // ★ 窗口内再按 DSC_THINK_CHUNK_CHARS 分块（每块一个 .dsc-think-chunk，
        //   CSS content-visibility:auto）。实测 2.4 万字单个文本节点每次
        //   追加 + 重新布局 13.5ms（手机上更高，帧预算 16ms 直接吃满），
        //   分块后只有最后一块在长，追加 + 布局 0.1ms。窗口滑动时整窗重建一次。
        var chunks = t.thinkDomChunks;
        var chunksOk = chunks && chunks.length && chunks[0].parentNode === el;
        if (baseChanged || !chunksOk) {
            el.textContent = '';
            chunks = [];
            for (var ci = 0; ci < txt.length; ci += DSC_THINK_CHUNK_CHARS) {
                var cd = document.createElement('div');
                cd.className = 'dsc-think-chunk';
                cd.textContent = txt.slice(ci, ci + DSC_THINK_CHUNK_CHARS);
                el.appendChild(cd);
                chunks.push(cd);
            }
            t.thinkDomChunks = chunks;
            t.thinkDomNode = null;
            t.thinkDomText = txt;
        } else if (t.thinkDomText !== txt) {
            var need = Math.ceil(txt.length / DSC_THINK_CHUNK_CHARS);
            if (need < 1) need = 1;
            while (chunks.length < need) {
                var nd = document.createElement('div');
                nd.className = 'dsc-think-chunk';
                el.appendChild(nd);
                chunks.push(nd);
            }
            while (chunks.length > need) {
                var od = chunks.pop();
                if (od.parentNode === el) el.removeChild(od);
            }
            // 只有最后一块在增长（前面的块都是 txt 里完整的 4000 字切片）
            var li = chunks.length - 1;
            var want = txt.slice(li * DSC_THINK_CHUNK_CHARS);
            if (chunks[li].textContent !== want) chunks[li].textContent = want;
            t.thinkDomText = txt;
        }""")

# 3) state.typer 初始化新增 thinkDomChunks
rep(
"""            thinkDomBase: 0,
""",
"""            thinkDomBase: 0,
            thinkDomChunks: null,
""")

# 4) sendMessageStream 重置 thinkDomChunks
rep(
"""        t.thinkDomBase = 0;
        t.renderGap = 0;""",
"""        t.thinkDomBase = 0;
        t.thinkDomChunks = null;
        t.renderGap = 0;""")

with io.open(JS, 'w', encoding='utf-8') as f:
    f.write(src)
print('PATCH5 OK')
