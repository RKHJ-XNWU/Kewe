/* ============================================================
 * dsc-interpret.js —— 火山引擎「同声传译 AST 2.0」前端
 *
 * 链路：
 *   麦克风 → WebAudio 16k PCM16 20ms → /api/doubao/interpret
 *        → 官方 wss://openspeech.bytedance.com/api/v4/ast/v2/translate
 *   官方 protobuf → 本地 JSON → 原文/译文字幕 + 24k PCM 播放
 *
 * 官方约束：
 *   · 输入 16kHz / 16bit / 单声道，建议 80ms 一包；这里用 20ms 一包
 *   · 建连后先 StartSession，收到 SessionStarted 才能发音频
 *   · s2s 要求源或目标至少一个是中文/英语
 *   · s2t 支持 20 外语 + 2 方言；s2s 支持 8 种
 * ============================================================ */
(function () {
    'use strict';

    var V = {
        open: false,
        ws: null,
        ac: null,
        playCtx: null,
        stream: null,
        src: null,
        proc: null,
        inRate: 48000,
        pend: [],
        ready: false,
        active: false,
        nextTime: 0,
        // 译文播报的墙钟终点（Date.now() 口径）。
        // 不用 AudioContext.currentTime：上下文被系统挂起时 currentTime 会停走，
        // 一旦用它判定，上行会被永久静音，用户就"突然没人听见"了。
        playUntilWall: 0,
        sources: [],
        srcText: '',
        tgtText: '',
        srcHist: '',
        tgtHist: '',
        wake: null,
        langs: [],
        mode: 's2s',
        runMode: 's2s',
        runSource: 'zh',
        runTarget: 'en',
        userStopped: false,
        stopping: false,
        stoppingTimer: null,
        stopTimer: null,
        reconnectTimer: null,
        reconnectAttempts: 0,
        watchdog: null,
        rebuildBusy: false,
        lastAudioAt: 0,
        pendingChunks: [],
        bgAnchor: null
    };

    function $(id) { return document.getElementById(id); }

    function T(s) {
        try {
            if (!(window.I18N && window.I18N.t)) return s;
            var args = [s].concat(Array.prototype.slice.call(arguments, 1));
            return window.I18N.t.apply(null, args);
        } catch (e) { return s; }
    }

    // 后端错误消息是中文（含动态尾部，如「官方不支持源语种：xx」）。
    // 先精确匹配整句；失败则拆出「xx：」前缀单独翻译，尾部（语言码/状态码）原样保留。
    function astErrText(msg) {
        var m = String(msg || '').trim();
        if (!m) return '';
        var whole = T(m);
        if (whole !== m) return whole;
        var i = m.search(/[：:]/);
        if (i > 0 && i < m.length - 1) {
            var head = m.slice(0, i + 1);
            var rest = m.slice(i + 1);
            var th = T(head);
            if (th !== head) return th + rest;
        }
        return m;
    }

    function langLabel(code) {
        code = String(code || '');
        for (var i = 0; i < (V.langs || []).length; i++) {
            if (V.langs[i].code === code) return V.langs[i].label || code;
        }
        return code;
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function b64FromBytes(bytes) {
        var s = '';
        for (var i = 0; i < bytes.length; i += 0x8000) {
            s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        }
        return btoa(s);
    }

    function bytesFromB64(b64) {
        var raw = atob(b64);
        var out = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
    }

    function downsample(input, from, to) {
        if (from === to) return input;
        var ratio = from / to;
        var len = Math.floor(input.length / ratio);
        var out = new Float32Array(len);
        for (var i = 0; i < len; i++) {
            var start = Math.floor(i * ratio);
            var end = Math.min(input.length, Math.floor((i + 1) * ratio));
            var sum = 0, n = 0;
            for (var j = start; j < end; j++) { sum += input[j]; n++; }
            out[i] = n ? (sum / n) : 0;
        }
        return out;
    }

    function setStatus(text, cls) {
        var n = $('dscAstStatus');
        if (n) {
            n.textContent = text || '';
            n.className = 'dsc-ast-status' + (cls ? ' ' + cls : '');
        }
    }

    function renderText(kind) {
        var hist = kind === 'source' ? V.srcHist : V.tgtHist;
        var cur = kind === 'source' ? V.srcText : V.tgtText;
        var n = $(kind === 'source' ? 'dscAstSrcText' : 'dscAstTgtText');
        if (n) { n.textContent = hist + cur; n.scrollTop = n.scrollHeight; }
    }

    function mergeText(cur, text) {
        cur = String(cur || '');
        text = String(text || '');
        if (!text) return cur;
        if (!cur) return text;
        if (text === cur) return text;
        // 官方字幕既有“整句替换”（累计式），也有“增量追加”（差分式），两种都兼容。
        // 累计式：新文本以旧文本开头 → 整体替换。
        if (text.indexOf(cur) === 0) return text;
        // 旧重发：旧文本以新文本开头 → 保持不变。
        if (cur.indexOf(text) === 0) return cur;
        // 差分重叠：新文本开头与旧文本结尾重复（同一段被切成两个半句送来）→ 去重追加。
        var maxK = Math.min(cur.length, text.length, 64);
        for (var k = maxK; k > 0; k--) {
            if (cur.slice(cur.length - k) === text.slice(0, k)) {
                return cur + text.slice(k);
            }
        }
        return cur + text;
    }

    function pushHistory(kind, text) {
        text = String(text || '').trim();
        if (!text) return;
        var hist = kind === 'source' ? V.srcHist : V.tgtHist;
        // 防止 652/655 与中间态重复写入同一句。
        if (hist.endsWith(text + '\n')) return;
        hist += text + '\n';
        if (kind === 'source') V.srcHist = hist; else V.tgtHist = hist;
    }

    function flushCurrent(kind) {
        var cur = kind === 'source' ? V.srcText : V.tgtText;
        if (cur && cur.trim()) pushHistory(kind, cur);
        if (kind === 'source') V.srcText = ''; else V.tgtText = '';
        renderText(kind);
    }

    function appendText(kind, text, isFinal) {
        if (!text) {
            // 结束事件偶尔只带时间戳、不带文本；此时必须把当前行收进历史，
            // 不能让它停留在“当前行”里被下一句覆盖。
            if (isFinal) flushCurrent(kind);
            return;
        }
        var cur = kind === 'source' ? V.srcText : V.tgtText;
        var full = mergeText(cur, text);
        if (isFinal) {
            // 关键修复：结束事件可能只带最后半句，不能只把 text 入历史，
            // 否则前面已经显示的中间结果会被直接丢掉。
            pushHistory(kind, full);
            if (kind === 'source') V.srcText = ''; else V.tgtText = '';
            renderText(kind);
            return;
        }
        if (kind === 'source') V.srcText = full; else V.tgtText = full;
        renderText(kind);
    }

    function beginLine(kind) {
        // 新一句开始时，先把上一句没等到结束事件的残留收进历史，绝不丢字。
        flushCurrent(kind);
    }

    function playPcm(b64, rate, bits) {
        if (!V.playCtx || !b64) return;
        try {
            var bytes = bytesFromB64(b64);
            var buf, ch, i;
            if (bits === 16) {
                var i16 = new Int16Array(bytes.buffer, bytes.byteOffset,
                    Math.floor(bytes.byteLength / 2));
                if (!i16.length) return;
                buf = V.playCtx.createBuffer(1, i16.length, rate || 24000);
                ch = buf.getChannelData(0);
                for (i = 0; i < i16.length; i++) ch[i] = i16[i] / 32768;
            } else {
                // 官方 target_audio=pcm, 24000Hz 默认 32 位浮点（32float），不是 PCM16。
                var f32 = new Float32Array(bytes.buffer, bytes.byteOffset,
                    Math.floor(bytes.byteLength / 4));
                if (!f32.length) return;
                buf = V.playCtx.createBuffer(1, f32.length, rate || 24000);
                ch = buf.getChannelData(0);
                for (i = 0; i < f32.length; i++) ch[i] = f32[i];
            }
            var src = V.playCtx.createBufferSource();
            src.buffer = buf;
            src.connect(V.playCtx.destination);
            var now = V.playCtx.currentTime;
            // 实时同传不能无限排队：若播放队列已落后/积压超过 0.35s，
            // 直接把时间轴拉回当前，宁可丢掉一点旧音频，也不让延迟越滚越大。
            if (V.nextTime > now + 0.35) V.nextTime = now + 0.03;
            if (V.nextTime < now + 0.02) V.nextTime = now + 0.02;
            try { src.start(V.nextTime); } catch (e) { return; }
            V.nextTime += buf.duration;
            // 记录「喇叭还会响多久」（墙钟），供采集端做回声判定。
            var wall = Date.now() + Math.max(0, V.nextTime - now) * 1000;
            if (wall > V.playUntilWall) V.playUntilWall = wall;
            V.sources.push(src);
            while (V.sources.length > 24) {
                try { V.sources.shift().stop(); } catch (e) {}
            }
            src.onended = function () {
                var k = V.sources.indexOf(src);
                if (k >= 0) V.sources.splice(k, 1);
            };
        } catch (e) {}
    }

    function stopAudio() {
        for (var i = 0; i < V.sources.length; i++) {
            try { V.sources[i].stop(); } catch (e) {}
        }
        V.sources = [];
        V.nextTime = 0;
        V.playUntilWall = 0;
    }

    function resumeCtx() {
        if (V.ac && V.ac.state === 'suspended' && V.ac.resume) {
            try { V.ac.resume(); } catch (e) {}
        }
        if (V.playCtx && V.playCtx.state === 'suspended' && V.playCtx.resume) {
            try { V.playCtx.resume(); } catch (e) {}
        }
        resumeBgAnchor();
    }

    async function requestWake() {
        try {
            if (navigator.wakeLock && navigator.wakeLock.request) {
                V.wake = await navigator.wakeLock.request('screen');
            }
        } catch (e) {}
    }

    function releaseWake() {
        try { if (V.wake && V.wake.release) V.wake.release(); } catch (e) {}
        V.wake = null;
    }

    function rebuildLangs() {
        var mode = ($('dscAstMode') || {}).value || 's2s';
        V.mode = mode;
        var list = (V.langs || []).filter(function (x) {
            return mode === 's2t' || x.s2s;
        });
        ['dscAstSrc', 'dscAstTgt'].forEach(function (id, idx) {
            var sel = $(id);
            if (!sel) return;
            var old = sel.value;
            var saved = '';
            try { saved = localStorage.getItem(idx === 0 ? 'dsc_ast_src' : 'dsc_ast_tgt') || ''; } catch (e) {}
            // 官方约束：粤语/上海话仅支持作为源语种，不能作为目标语种。
            var opts = (idx === 1 && mode === 's2t')
                ? list.filter(function (x) { return x.code !== 'yue-CN' && x.code !== 'sh-CN'; })
                : list;
            sel.innerHTML = '';
            opts.forEach(function (x) {
                var o = document.createElement('option');
                o.value = x.code;
                // 语种名的本地化交给 i18n 的 DOM 翻译层（translateTree 的部分匹配），
                // 这里不要重复翻译，避免双重处理。
                o.textContent = x.label + ' (' + x.code + ')';
                sel.appendChild(o);
            });
            // 优先保留当前选择，其次恢复上次保存的选择；两者都不合法才回退。
            var prefer = old || saved;
            if (prefer && opts.some(function (x) { return x.code === prefer; })) {
                sel.value = prefer;
            } else if (saved && opts.some(function (x) { return x.code === saved; })) {
                sel.value = saved;
            } else {
                sel.value = idx === 0 ? (opts.some(function (x) { return x.code === 'zh'; }) ? 'zh' : (opts[0] || {}).code || 'zh')
                    : (opts.some(function (x) { return x.code === 'en'; }) ? 'en' : (opts[0] || {}).code || 'en');
            }
            sel.onchange = function () {
                try { localStorage.setItem(idx === 0 ? 'dsc_ast_src' : 'dsc_ast_tgt', sel.value); } catch (e) {}
            };
        });
    }

    function build() {
        if ($('dscAstOverlay')) return;
        var ov = document.createElement('div');
        ov.id = 'dscAstOverlay';
        ov.className = 'dsc-ast-overlay';
        ov.innerHTML = [
            '<div class="dsc-ast-card">',
            '  <div class="dsc-ast-head">',
            '    <div><div class="dsc-ast-title">' + esc(T('豆包同声传译')) + '</div>',
            '    <div class="dsc-ast-sub">' + esc(T('火山引擎 AST 2.0 · 实时语音转写与翻译')) + '</div></div>',
            '    <button type="button" class="dsc-ast-close" id="dscAstClose">×</button>',
            '  </div>',
            '  <div class="dsc-ast-form">',
            '    <label>' + esc(T('模式')) + '<select id="dscAstMode">',
            '      <option value="s2s">' + esc(T('语音 → 语音')) + '</option>',
            '      <option value="s2t">' + esc(T('语音 → 文本')) + '</option>',
            '    </select></label>',
            '    <label>' + esc(T('源语言')) + '<select id="dscAstSrc"></select></label>',
            '    <label>' + esc(T('目标语言')) + '<select id="dscAstTgt"></select></label>',
            '  </div>',
            '  <div class="dsc-ast-actions">',
            '    <button type="button" class="dsc-ast-btn primary" id="dscAstStart">' + esc(T('开始同传')) + '</button>',
            '    <button type="button" class="dsc-ast-btn" id="dscAstStop" disabled>' + esc(T('结束')) + '</button>',
            '  </div>',
            '  <div class="dsc-ast-status" id="dscAstStatus">' + esc(T('等待开始')) + '</div>',
            '  <div class="dsc-ast-boxes">',
            '    <div class="dsc-ast-box"><div class="dsc-ast-boxhead">' + esc(T('原文')) + '</div><div class="dsc-ast-text" id="dscAstSrcText"></div></div>',
            '    <div class="dsc-ast-box"><div class="dsc-ast-boxhead">' + esc(T('译文')) + '</div><div class="dsc-ast-text" id="dscAstTgtText"></div></div>',
            '  </div>',
            '  <div class="dsc-ast-hint">' + esc(T('官方约束：输入 16kHz/16bit/单声道；S2S 源或目标必须包含中文或英语；S2T 支持 20 外语 + 2 方言。每月额度与计费以火山引擎控制台为准。')) + '</div>',
            '</div>'
        ].join('');
        document.body.appendChild(ov);
        $('dscAstClose').addEventListener('click', close);
        $('dscAstMode').addEventListener('change', rebuildLangs);
        $('dscAstStart').addEventListener('click', start);
        $('dscAstStop').addEventListener('click', stop);
        ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
        loadLangs();
    }

    async function loadLangs() {
        try {
            var cfg = await fetch('/api/doubao/config', { cache: 'no-store' })
                .then(function (r) { return r.json(); });
            V.langs = (cfg && cfg.astLanguages) || [];
        } catch (e) {
            V.langs = [
                { code: 'zh', label: '中文', s2s: true },
                { code: 'en', label: 'English', s2s: true },
                { code: 'ja', label: '日本語', s2s: true },
                { code: 'ko', label: '한국어', s2s: false },
                { code: 'fr', label: 'Français', s2s: true },
                { code: 'ru', label: 'Русский', s2s: false },
                { code: 'zhen', label: '中英互译（自动）', s2s: true }
            ];
        }
        if (!V.langs.length) V.langs = [{ code: 'zh', label: '中文', s2s: true }, { code: 'en', label: 'English', s2s: true }];
        rebuildLangs();
    }

    function resetText() {
        V.srcText = '';
        V.tgtText = '';
        V.srcHist = '';
        V.tgtHist = '';
        var a = $('dscAstSrcText'), b = $('dscAstTgtText');
        if (a) a.textContent = '';
        if (b) b.textContent = '';
    }

    function startBgAnchor() {
        if (!V.playCtx || V.bgAnchor) return;
        try {
            var dest = V.playCtx.createMediaStreamDestination();
            var osc = V.playCtx.createOscillator();
            var gain = V.playCtx.createGain();
            osc.type = 'sine';
            osc.frequency.value = 40;
            gain.gain.value = 0.00001;
            osc.connect(gain);
            gain.connect(dest);
            osc.start(0);
            var a = document.createElement('audio');
            a.id = 'dscAstBgAnchor';
            a.srcObject = dest.stream;
            a.autoplay = true;
            a.setAttribute('playsinline', '');
            a.volume = 0.001;
            a.style.display = 'none';
            document.body.appendChild(a);
            var play = function () { try { var p = a.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} };
            play();
            V.bgAnchor = { osc: osc, audio: a, play: play };
        } catch (e) {
            V.bgAnchor = null;
        }
    }

    function resumeBgAnchor() {
        if (V.bgAnchor && V.bgAnchor.play) V.bgAnchor.play();
    }

    function stopBgAnchor() {
        var b = V.bgAnchor;
        V.bgAnchor = null;
        if (!b) return;
        try { if (b.osc) b.osc.stop(); } catch (e) {}
        try {
            if (b.audio) {
                b.audio.pause();
                b.audio.srcObject = null;
                if (b.audio.parentNode) b.audio.parentNode.removeChild(b.audio);
            }
        } catch (e) {}
    }

    function setupAudio(stream) {
        var AC = window.AudioContext || window.webkitAudioContext;
        var ac = new AC();
        V.inRate = ac.sampleRate || 48000;
        V.ac = ac;
        V.stream = stream;
        V.src = ac.createMediaStreamSource(stream);
        V.proc = ac.createScriptProcessor(1024, 1, 1);
        V.proc.onaudioprocess = onAudio;
        V.src.connect(V.proc);
        // ScriptProcessor 必须直接连到 destination 才会被音频线程持续拉取。
        // 之前接 0 增益节点会被 Chrome 优化成静音分支，回调在首包后停掉，
        // 表现就是“同传刚开始就断、后面的语音全丢”。这里恢复直连。
        V.proc.connect(ac.destination);
        // 重建后重置回调基线，给新回调 3 秒到达窗口，避免看门狗立刻误判停滞。
        V.lastAudioAt = Date.now();
        if (!V.playCtx || V.playCtx.state === 'closed') {
            stopBgAnchor();
            V.playCtx = new AC();
            V.nextTime = 0;
        }
        startBgAnchor();
        resumeCtx();
    }

    function sendPcmChunk(i16) {
        if (!i16 || !i16.length) return;
        var payload;
        try {
            payload = JSON.stringify({
                type: 'audio',
                audio: b64FromBytes(new Uint8Array(i16.buffer))
            });
        } catch (e) { return; }
        if (V.ws && V.ws.readyState === 1) {
            try { V.ws.send(payload); } catch (e) {
                if (V.pendingChunks.length < 250) V.pendingChunks.push(payload);
            }
        } else {
            // 建连/重连期间先缓存，最多约 5 秒，连上后由后端在 SessionStarted
            // 之前排队，避免“第一句话开头被吃掉”。
            if (V.pendingChunks.length < 250) V.pendingChunks.push(payload);
        }
    }

    function flushPendingChunks() {
        if (!V.ws || V.ws.readyState !== 1) return;
        while (V.pendingChunks.length) {
            var payload = V.pendingChunks.shift();
            try { V.ws.send(payload); } catch (e) { V.pendingChunks.unshift(payload); break; }
        }
    }

    function flushTail() {
        if (V.pend.length) {
            var chunk = V.pend.slice(0);
            while (chunk.length < 320) chunk.push(0);
            var i16 = new Int16Array(320);
            for (var j = 0; j < 320; j++) {
                var v = Math.max(-1, Math.min(1, chunk[j]));
                i16[j] = v < 0 ? v * 0x8000 : v * 0x7fff;
            }
            sendPcmChunk(i16);
            V.pend = [];
        }
        flushPendingChunks();
    }

    function connectWs() {
        if (!V.active || V.stopping) return;
        if (V.ws) {
            try { V.ws.onclose = null; V.ws.onerror = null; V.ws.close(); } catch (e) {}
            V.ws = null;
        }
        V.ready = false;
        var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        var url = proto + '//' + location.host + '/api/doubao/interpret?mode=' +
            encodeURIComponent(V.runMode) + '&source=' + encodeURIComponent(V.runSource) +
            '&target=' + encodeURIComponent(V.runTarget);
        setStatus(V.reconnectAttempts > 0 ? T('同传重连中…') : T('连接火山引擎同声传译…'), 'busy');
        try {
            V.ws = new WebSocket(url);
        } catch (e) {
            scheduleReconnect();
            return;
        }
        V.ws.onopen = function () {
            flushPendingChunks();
        };
        V.ws.onmessage = function (ev) {
            var m;
            try { m = JSON.parse(ev.data); } catch (e) { return; }
            if (m.type === 'ready') {
                V.ready = true;
                V.reconnectAttempts = 0;
                if (m.target) V.runTarget = String(m.target);
                if (m.source) V.runSource = String(m.source);
                flushPendingChunks();
                setStatus(T('同传中 · {0} → {1}', langLabel(V.runSource), langLabel(V.runTarget)), 'ok');
            } else if (m.type === 'subtitle') {
                if (m.event === 650 || m.event === 653) {
                    beginLine(m.kind);
                } else {
                    var isFinal = m.event === 652 || m.event === 655;
                    appendText(m.kind, m.text || '', isFinal);
                }
            } else if (m.type === 'audio') {
                playPcm(m.audio, m.rate || 24000, m.bits || 32);
            } else if (m.type === 'error') {
                var emsg = String(m.message || '').trim();
                if (m.fatal) {
                    // 致命错误（Key 未配置 / 语种不支持 / 鉴权失败）：
                    // 绝不能自动重连，否则会无限重连刷日志且用户永远看不到原因。
                    // cleanup() 会把 V.active 置 false 并解绑 onclose，天然阻断重连。
                    cleanup();
                    setStatus(T('同传错误：{0}', emsg ? astErrText(emsg) : T('未知错误')), 'err');
                    return;
                }
                if (emsg && emsg !== 'OK') setStatus(T('同传错误：{0}', astErrText(emsg)), 'err');
                // 上游会话失败时连接通常马上关闭；这里不主动停麦克风，
                // 由 onclose 统一自动重连，保证用户还在说话时不中断。
            } else if (m.type === 'finished') {
                if (V.userStopped || V.stopping) {
                    setStatus(T('同传已结束'), '');
                    cleanup();
                } else {
                    setStatus(T('同传会话结束，正在自动恢复…'), 'busy');
                    scheduleReconnect();
                }
            }
        };
        V.ws.onerror = function () {
            if (V.active && !V.userStopped) {
                V.ready = false;
                setStatus(T('同传连接错误，正在自动重连…'), 'err');
            }
        };
        V.ws.onclose = function () {
            V.ws = null;
            if (!V.active) return;
            if (V.userStopped || V.stopping) {
                cleanup();
                return;
            }
            V.ready = false;
            setStatus(T('同传连接断开，正在自动重连…'), 'busy');
            scheduleReconnect();
        };
    }

    function scheduleReconnect() {
        if (!V.active || V.userStopped || V.stopping) return;
        if (V.reconnectTimer) return;
        var attempt = V.reconnectAttempts++;
        var delay = Math.min(5000, 500 + attempt * 500);
        V.reconnectTimer = setTimeout(function () {
            V.reconnectTimer = null;
            if (!V.active || V.userStopped || V.stopping) return;
            connectWs();
        }, delay);
    }

    async function ensureAudio() {
        if (!V.active || V.stopping || V.rebuildBusy) return;
        var track = V.stream && V.stream.getAudioTracks && V.stream.getAudioTracks()[0];
        var need = !V.ac || V.ac.state === 'closed' || !V.stream || !track || track.readyState === 'ended' || !V.proc;
        // 挂起的上下文先尝试恢复（比重建便宜），恢复后回调自然回流。
        if (V.ac && V.ac.state === 'suspended') resumeCtx();
        // ★ 音频回调停滞检测：安卓 Chrome 后台/焦点切换后 ScriptProcessor 可能
        // 停止触发 onaudioprocess，而 track 仍 live、AudioContext 也没关——
        // 表现就是“说两句后面全丢”。onaudioprocess 对静音也照常触发，
        // 所以回调静默超过 3 秒就是真停滞，立即重建采集链恢复。
        if (!need && V.lastAudioAt && Date.now() - V.lastAudioAt > 3000) {
            need = true;
        }
        if (!need) return;
        V.rebuildBusy = true;
        var oldStream = V.stream, oldAc = V.ac, oldSrc = V.src, oldProc = V.proc;
        try {
            var stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                    channelCount: 1
                }
            });
            try { if (oldProc) { oldProc.onaudioprocess = null; oldProc.disconnect(); } } catch (e) {}
            try { if (oldSrc) oldSrc.disconnect(); } catch (e) {}
            try { if (oldStream) oldStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
            try { if (oldAc && oldAc.close) oldAc.close(); } catch (e) {}
            setupAudio(stream);
            setStatus(T('麦克风已恢复，继续同传'), 'ok');
        } catch (e) {
            setStatus(T('麦克风恢复失败，继续重试：{0}', e.message || e), 'err');
        } finally {
            V.rebuildBusy = false;
        }
    }

    function startWatchdog() {
        stopWatchdog();
        V.watchdog = setInterval(ensureAudio, 1500);
    }

    function stopWatchdog() {
        if (V.watchdog) clearInterval(V.watchdog);
        V.watchdog = null;
    }

    async function start() {
        if (V.active) return;
        resetText();
        var mode = ($('dscAstMode') || {}).value || 's2s';
        var source = ($('dscAstSrc') || {}).value || 'zh';
        var target = ($('dscAstTgt') || {}).value || 'en';
        try {
            localStorage.setItem('dsc_ast_src', source);
            localStorage.setItem('dsc_ast_tgt', target);
        } catch (e) {}
        // 官方特殊值 zhen（中英反转互译）：源和目标必须同时选「中英互译」。
        var isZhen = source === 'zhen' || target === 'zhen';
        if ((source === 'zhen') !== (target === 'zhen')) {
            setStatus(T('中英反转互译需要源语言和目标语言都选择「中英互译」'), 'err');
            return;
        }
        if (!isZhen && source !== 'zh' && source !== 'en' && target !== 'zh' && target !== 'en') {
            setStatus(T('官方约束：S2T/S2S 的源或目标必须包含中文/英语，请改语种'), 'err');
            return;
        }
        if (!isZhen && source === target) {
            setStatus(T('源语言与目标语言不能相同'), 'err');
            return;
        }

        var startBtn = $('dscAstStart'), stopBtn = $('dscAstStop');
        if (startBtn) startBtn.disabled = true;
        if (stopBtn) stopBtn.disabled = false;
        V.active = true;
        V.ready = false;
        V.userStopped = false;
        V.stopping = false;
        V.reconnectAttempts = 0;
        V.pendingChunks = [];
        V.pend = [];
        if (V.stopTimer) { clearTimeout(V.stopTimer); V.stopTimer = null; }
        if (V.reconnectTimer) { clearTimeout(V.reconnectTimer); V.reconnectTimer = null; }
        V.runMode = mode;
        V.runSource = source;
        V.runTarget = target;
        setStatus(T('请求麦克风…'), 'busy');

        try {
            var stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                    channelCount: 1
                }
            });
            setupAudio(stream);
        } catch (e) {
            setStatus(T('无法使用麦克风：{0}', e.message || e), 'err');
            cleanup();
            return;
        }

        requestWake();
        startWatchdog();
        connectWs();
    }

    function onAudio(ev) {
        if (!V.active || V.stopping) return;
        V.lastAudioAt = Date.now();
        var input = ev.inputBuffer.getChannelData(0);
        // ★ 回声自打断抑制（外放场景的头号问题）：
        //   喇叭正在播译文时，麦克风必然收到译文回声。服务端 VAD 会把它
        //   当成「用户又说话了」，于是立刻打断当前译文 —— 表现就是
        //   「翻译刚出一句就被掐断」。getUserMedia 的 echoCancellation
        //   在安卓 WebView 上对 WebAudio 播放的参考信号覆盖并不完整，
        //   必须再加一层软件判据：播放期内若采集能量处于「回声量级」，
        //   就送上等长静音帧维持流，绝不把回声喂给上游；若用户真的
        //   开口抢话（能量显著高于回声），照常上行，由服务端正常打断。
        if (V.playUntilWall > 0 && Date.now() < V.playUntilWall + 120) {
            var sum = 0;
            for (var k = 0; k < input.length; k++) sum += input[k] * input[k];
            var rms = input.length ? Math.sqrt(sum / input.length) : 0;
            // 0.035 ≈ -29 dBFS：外放译文回声典型在 -40 dBFS 以下，
            // 正常说话在 -25 dBFS 以上，留出足够间隔防误伤。
            if (rms < 0.035) {
                input = new Float32Array(input.length);
            }
        }
        var f32 = downsample(input, V.inRate, 16000);
        for (var i = 0; i < f32.length; i++) V.pend.push(f32[i]);
        while (V.pend.length >= 320) {
            var chunk = V.pend.slice(0, 320);
            V.pend = V.pend.slice(320);
            var i16 = new Int16Array(320);
            for (var j = 0; j < 320; j++) {
                var v = Math.max(-1, Math.min(1, chunk[j]));
                i16[j] = v < 0 ? v * 0x8000 : v * 0x7fff;
            }
            sendPcmChunk(i16);
        }
    }

    function stop() {
        if (!V.active) return;
        if (V.stopping) return;
        V.stopping = true;
        V.userStopped = true;
        flushCurrent('source');
        flushCurrent('translation');
        flushTail();
        try {
            if (V.ws && V.ws.readyState === 1) V.ws.send(JSON.stringify({ type: 'finish' }));
        } catch (e) {}
        setStatus(T('正在结束…'), 'busy');
        if (V.stopTimer) clearTimeout(V.stopTimer);
        V.stopTimer = setTimeout(function () { cleanup(); }, 12000);
    }

    function cleanup() {
        if (V.stopTimer) { clearTimeout(V.stopTimer); V.stopTimer = null; }
        if (V.reconnectTimer) { clearTimeout(V.reconnectTimer); V.reconnectTimer = null; }
        stopWatchdog();
        V.active = false;
        V.ready = false;
        V.stopping = false;
        V.pend = [];
        V.pendingChunks = [];
        stopAudio();
        stopBgAnchor();
        try { if (V.proc) { V.proc.onaudioprocess = null; V.proc.disconnect(); } } catch (e) {}
        try { if (V.src) V.src.disconnect(); } catch (e) {}
        try { if (V.stream) V.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        try { if (V.ac && V.ac.close) V.ac.close(); } catch (e) {}
        try { if (V.playCtx && V.playCtx.close) V.playCtx.close(); } catch (e) {}
        V.ac = null; V.playCtx = null; V.src = null; V.proc = null; V.stream = null;
        try { if (V.ws) { V.ws.onclose = null; V.ws.onerror = null; V.ws.close(); } } catch (e) {}
        V.ws = null;
        releaseWake();
        var s = $('dscAstStart'), e = $('dscAstStop');
        if (s) s.disabled = false;
        if (e) e.disabled = true;
        if (!V.open) return;
    }

    function close() {
        stop();
        V.open = false;
        var ov = $('dscAstOverlay');
        if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
    }

    function open() {
        build();
        V.open = true;
    }

    document.addEventListener('visibilitychange', function () {
        if (!V.open) return;
        // 官方语音链路依靠 AudioContext 持续运行；切后台只恢复上下文，
        // 绝不停止麦克风/WebSocket，否则其他 App 里就无法继续说话。
        resumeCtx();
        // 回前台时立刻体检一次音频链路：后台停滞的回调不会自己好，
        // 趁刚回前台音频焦点恢复，3 秒停滞看门狗能马上把链路重建回来。
        if (!document.hidden) requestWake();
        ensureAudio();
    });
    window.addEventListener('pageshow', resumeCtx);

    window.dscInterpret = {
        open: open,
        close: close,
        isActive: function () { return V.active; },
        _debug: function () { return V; },
        // 仅供自动化测试引用的内部函数（合并/字幕逻辑），不对外暴露业务能力。
        _test: { mergeText: mergeText, pushHistory: pushHistory }
    };
})();
