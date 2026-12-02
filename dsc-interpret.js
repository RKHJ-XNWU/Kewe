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
        sources: [],
        srcText: '',
        tgtText: '',
        wake: null,
        langs: [],
        mode: 's2s'
    };

    function $(id) { return document.getElementById(id); }

    function T(s) {
        try {
            if (!(window.I18N && window.I18N.t)) return s;
            var args = [s].concat(Array.prototype.slice.call(arguments, 1));
            return window.I18N.t.apply(null, args);
        } catch (e) { return s; }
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

    function appendText(kind, text, isFinal) {
        if (!text) return;
        var cur = kind === 'source' ? V.srcText : V.tgtText;
        var next;
        if (isFinal) {
            // 652/655 是整句结束文本：整句入历史，当前行清空，避免下一句
            // 的中间态和上一句粘在一起。
            var hist = kind === 'source' ? V.srcHist : V.tgtHist;
            if (!hist.endsWith(text + '\n')) {
                hist += text + '\n';
                if (kind === 'source') V.srcHist = hist; else V.tgtHist = hist;
            }
            if (kind === 'source') V.srcText = ''; else V.tgtText = '';
            renderText(kind);
            return;
        }
        if (text === cur || (cur && text.indexOf(cur) === 0)) {
            next = text;
        } else if (cur && cur.indexOf(text) === 0) {
            next = cur;
        } else {
            next = cur + text;
        }
        if (kind === 'source') V.srcText = next; else V.tgtText = next;
        renderText(kind);
    }

    function beginLine(kind) {
        if (kind === 'source') V.srcText = ''; else V.tgtText = '';
        renderText(kind);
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
    }

    function resumeCtx() {
        if (V.ac && V.ac.state === 'suspended' && V.ac.resume) {
            try { V.ac.resume(); } catch (e) {}
        }
        if (V.playCtx && V.playCtx.state === 'suspended' && V.playCtx.resume) {
            try { V.playCtx.resume(); } catch (e) {}
        }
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
                { code: 'ru', label: 'Русский', s2s: false }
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
        if (source !== 'zh' && source !== 'en' && target !== 'zh' && target !== 'en') {
            setStatus(T('官方约束：S2T/S2S 的源或目标必须包含中文/英语，请改语种'), 'err');
            return;
        }
        if (source === target) {
            setStatus(T('源语言与目标语言不能相同'), 'err');
            return;
        }

        var startBtn = $('dscAstStart'), stopBtn = $('dscAstStop');
        if (startBtn) startBtn.disabled = true;
        if (stopBtn) stopBtn.disabled = false;
        V.active = true;
        V.ready = false;
        setStatus(T('请求麦克风…'), 'busy');

        try {
            V.stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                    channelCount: 1
                }
            });
        } catch (e) {
            setStatus(T('无法使用麦克风：{0}', e.message || e), 'err');
            cleanup();
            return;
        }

        try {
            var AC = window.AudioContext || window.webkitAudioContext;
            V.ac = new AC();
            V.inRate = V.ac.sampleRate || 48000;
            V.src = V.ac.createMediaStreamSource(V.stream);
            V.proc = V.ac.createScriptProcessor(1024, 1, 1);
            V.proc.onaudioprocess = onAudio;
            V.src.connect(V.proc);
            V.proc.connect(V.ac.destination);
            V.playCtx = new AC();
            V.nextTime = 0;
            resumeCtx();
        } catch (e) {
            setStatus(T('音频初始化失败：{0}', e.message || e), 'err');
            cleanup();
            return;
        }

        requestWake();
        var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        var url = proto + '//' + location.host + '/api/doubao/interpret?mode=' +
            encodeURIComponent(mode) + '&source=' + encodeURIComponent(source) +
            '&target=' + encodeURIComponent(target);
        setStatus(T('连接火山引擎同声传译…'), 'busy');
        try {
            V.ws = new WebSocket(url);
        } catch (e) {
            setStatus(T('WebSocket 创建失败：{0}', e.message || e), 'err');
            cleanup();
            return;
        }
        V.ws.onmessage = function (ev) {
            var m;
            try { m = JSON.parse(ev.data); } catch (e) { return; }
            if (m.type === 'ready') {
                V.ready = true;
                setStatus(T('同传中 · {0} → {1}', langLabel(source), langLabel(target)), 'ok');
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
                // 兼容旧后端：官方成功码会带 message=OK，绝不能显示成错误。
                if (emsg && emsg !== 'OK') setStatus(T('同传错误：{0}', emsg), 'err');
            } else if (m.type === 'finished') {
                setStatus(T('同传已结束'), '');
                cleanup();
            }
        };
        V.ws.onerror = function () {
            if (V.active) setStatus(T('同传连接错误'), 'err');
        };
        V.ws.onclose = function () {
            if (V.active) setStatus(T('同传连接已断开'), 'err');
            cleanup();
        };
    }

    function onAudio(ev) {
        if (!V.active || !V.ready || !V.ws || V.ws.readyState !== 1) return;
        var input = ev.inputBuffer.getChannelData(0);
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
            try {
                V.ws.send(JSON.stringify({
                    type: 'audio',
                    audio: b64FromBytes(new Uint8Array(i16.buffer))
                }));
            } catch (e) {}
        }
    }

    function stop() {
        if (!V.active) return;
        try {
            if (V.ws && V.ws.readyState === 1) V.ws.send(JSON.stringify({ type: 'finish' }));
        } catch (e) {}
        setStatus(T('正在结束…'), 'busy');
        // 官方要求：发 FinishSession 后等服务端 SessionFinished(152) 再断开；
        // 这里不再 1.2 秒强断，最多等 8 秒，避免上游 ContextCanceled。
        if (V.stopTimer) clearTimeout(V.stopTimer);
        V.stopTimer = setTimeout(function () { cleanup(); }, 8000);
    }

    function cleanup() {
        if (V.stopTimer) { clearTimeout(V.stopTimer); V.stopTimer = null; }
        V.active = false;
        V.ready = false;
        V.pend = [];
        stopAudio();
        try { if (V.proc) { V.proc.onaudioprocess = null; V.proc.disconnect(); } } catch (e) {}
        try { if (V.src) V.src.disconnect(); } catch (e) {}
        try { if (V.stream) V.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        try { if (V.ac && V.ac.close) V.ac.close(); } catch (e) {}
        try { if (V.playCtx && V.playCtx.close) V.playCtx.close(); } catch (e) {}
        V.ac = null; V.playCtx = null; V.src = null; V.proc = null; V.stream = null;
        try { if (V.ws) { V.ws.onclose = null; V.ws.close(); } } catch (e) {}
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
        if (!document.hidden) requestWake();
    });
    window.addEventListener('pageshow', resumeCtx);

    window.dscInterpret = {
        open: open,
        close: close,
        isActive: function () { return V.active; }
    };
})();
