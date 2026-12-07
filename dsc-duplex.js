/* ============================================================
 * dsc-duplex.js —— 豆包端到端实时语音（Seeduplex）全双工通话前端
 * ------------------------------------------------------------
 * 链路：
 *   麦克风 → WebAudio 采集 → 降采样到 16k → 20ms 一帧 PCM16
 *        → base64 → WebSocket（本地服务代理）→ 火山引擎
 *   火山引擎 → response.output_audio.delta（PCM16 24k）
 *        → AudioBuffer 队列播放；同时把字幕推到通话面板
 *
 * 关键约束（来自官方文档）：
 *   · 输入采样率只支持 16000，输出只支持 24000
 *   · 每帧建议 20ms（16k / int16 → 640 字节）
 *   · 关麦后必须发 input_audio_mute.commit，否则服务端超时无响应
 *   · 打断用 response.cancel
 *   · model 固定 1.2.6.1（由后端补齐，前端不必传）
 *
 * 本文件不伪造任何成功：连不上、鉴权失败、服务端报错都会原样显示。
 * ============================================================ */
(function () {
    'use strict';

    var CFG_API = '/api/doubao/config';
    var WS_PATH = '/api/doubao/realtime';

    var IN_RATE = 16000;
    var OUT_RATE = 24000;
    var FRAME = 320;          // 16000 * 0.02 = 320 samples = 640 bytes
    var MAX_BUFFERED = 512 * 1024;

    var D = {
        ws: null,
        active: false,
        connecting: false,
        micOn: true,
        // ★ 音色渲染：默认播放豆包端到端回传的原生 PCM（豆包官方原生音色）。
        //   端到端模型直接生成带情绪语气的语音，不再走 Edge TTS 二次合成。
        //   只有显式把 edgeVoice 设成 true 才回到 Edge TTS 兜底。
        edgeVoice: false,
        // 本轮是否收到过豆包原生音频（output_audio.delta）。
        // 收到过就用豆包 vivi 音色；没收到则回落到 Edge TTS 兜底，避免 AI 全程哑巴。
        gotAudio: false,
        // 本轮真正排进播放器的音频块数 / 失败块数。
        // 「收到 delta」不等于「真的能听见」：解码或排程失败必须让 gotAudio
        // 保持 false，兜底 TTS 才有机会出声（长通话静音修复 2026-12-05）。
        audioOk: 0,
        audioFail: 0,
        pcmMissing: false,
        // ★ 后台本地播放（服务端 Termux 播放器）：
        //   页面隐藏时浏览器 AudioContext 会被挂起，音频交给服务端出声；
        //   回到前台再交还页面内播放。localAudioStarted 标记本轮音频
        //   确实已由服务端接管，避免浏览器再用 Edge TTS 叠加读一遍。
        localAudio: false,
        localAudioPending: false,
        localAudioStarted: false,
        localAudioWant: false,
        // 本地播放器中途崩了且页面仍在后台：有限次自动重启，别让长通话哑掉
        localAudioRetry: 0,
        stream: null,
        ctx: null,
        lastAudioAt: 0,
        micMuteAt: 0,
        micBusy: false,
        micWatchdog: null,
        bgPulse: null,
        bgAnchor: null,
        src: null,
        proc: null,
        inRate: 48000,
        pend: [],
        playCtx: null,
        nextTime: 0,
        sources: [],
        lang: 'zh',
        voice: '',
        // 待朗读文本：一轮回复可能分多段返回，先攒起来，等 response.done
        // 一次性朗读，避免同一句话被读两遍。
        pendingSay: '',
        // 兜底朗读定时器：个别情况下服务端不发 response.done，
        // 只发 output_text.done。没有这个兜底，文本攒住了却永远不出声
        //（表现就是「通话一直不说话」）。攒到文本后 2.5 秒仍未收到
        // response.done，就自己读一次。
        sayTimer: null,
        // 上一条已显示的气泡文本：服务端偶尔把同一句发两遍，界面上也要去重
        lastBubbleText: '',
        // ★ 打断修复：追踪当前/已作废的 response_id，用于丢弃打断后旧 response
        //   迟到的音频/文字残留（否则旧音频会在打断后继续响、旧文字被读出来）。
        activeRid: null,
        staleRid: null,
        instructions: '',
        sending: 0,
        reopened: 0,
        // 通话记录：一次通话 = 一次保存（纯文本），通话结束写入 kewe/data/voice/
        history: [],
        callSeq: 0,
        // 用户语音转文字的流式累计（delta 逐字下发，completed 不带文本字段）
        userTranscript: '',
        // 打断后需要丢弃的回声窗口帧数：AI 说话时的回声若继续上行，
        // 会被服务端 VAD 误判为「还在说话」，导致打断后识别不到用户语音。
        // 打断后丢弃约 200ms（10 帧 × 20ms）采集，让回声消散再恢复上行。
        skipFrames: 0,
        // ★ 防抢答（2026-12-03）：服务端只按静音时长判停，用户话没说完
        //   （长句/唱歌的句中停顿）会提前开新一轮。这里用本地麦克风能量
        //   二次确认：触发时人还在说 → 压住音频观察 320ms，仍在说就取消。
        micFloor: 0.004,
        voiceAt: 0,
        voiceRunMs: 0,
        respAt: 0,
        holdTimer: null,
        holdBuf: [],
        holdBytes: 0,
        holdVoicedMs: 0,
        dropAll: false,
        guardUntil: 0,
        playHead: 0.05,
        lastTail: null,
        play: null,
        playUntilWall: 0,
        stopToken: 0
    };

    var HOLD_MS = 320;
    var HOLD_VOICE_MS = 130;
    var VOICE_FRESH_MS = 240;
    var GUARD_COOLDOWN_MS = 1500;

    function $(id) { return document.getElementById(id); }

    function T(s) {
        try {
            if (!(window.I18N && window.I18N.t)) return s;
            var args = [s].concat(Array.prototype.slice.call(arguments, 1));
            return window.I18N.t.apply(null, args);
        } catch (e) { return s; }
    }

    // 后端错误是中文原文 + 动态原因，直接显示会在英文/韩文界面漏中文。
    // 统一走共享本地化（dscCallErrorText），失败时才回退原文。
    function errText(raw) {
        var s = String(raw == null ? '' : raw);
        if (!s) return '';
        if (typeof window.dscCallErrorText === 'function') {
            try {
                var v = window.dscCallErrorText(s);
                if (v) return v;
            } catch (e) {}
        }
        return s;
    }

    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined && text !== null) n.textContent = text;
        return n;
    }

    function toast(msg, type) {
        try {
            if (typeof window.dscToast === 'function') { window.dscToast(msg, type); return; }
        } catch (e) {}
        var wrap = $('dscToastWrap');
        if (!wrap) { console.log('[DUPLEX]', msg); return; }
        var t = el('div', 'dsc-toast ' + (type || ''), msg);
        wrap.appendChild(t);
        setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 4000);
    }

    function uiStatus(text, cls) {
        var n = $('dscDbCallStatus');
        if (n) n.textContent = text;
        var orb = $('dscDbCallOrb');
        if (orb) orb.className = 'dsc-db-call-orb' + (cls ? ' ' + cls : '');
    }

    // 通话字幕跟随：`.dsc-db-call-log` 的 overflow 是 visible，对它赋 scrollTop
    // 是空操作（这就是全双工通话「字幕不自动滚动」的根因）。真正可滚的是外层
    // `.dsc-db-call-logwrap`，这里向上找第一个可滚动祖先，并补帧重试。
    function callLogScroll() {
        if (typeof window.dscCallScrollToLatest === 'function') {
            try { window.dscCallScrollToLatest(); return; } catch (e) {}
        }
        var log = $('dscDbCallLog');
        if (!log) return;
        var targets = [];
        var n = log.parentNode;
        while (n && n.nodeType === 1) {
            var oy = '';
            try { oy = window.getComputedStyle(n).overflowY || ''; } catch (e) { oy = ''; }
            if (/(auto|scroll|overlay)/.test(oy)) { targets.push(n); break; }
            n = n.parentNode;
        }
        var stage = log.closest ? log.closest('.dsc-db-call-stage') : null;
        if (stage && targets.indexOf(stage) < 0) targets.push(stage);
        function apply() {
            for (var i = 0; i < targets.length; i++) {
                var t = targets[i];
                if (!t || t.isConnected === false) continue;
                if (t.clientHeight <= 0) continue;
                if (t.scrollHeight > t.clientHeight + 1) t.scrollTop = t.scrollHeight;
            }
        }
        apply();
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(function () { apply(); requestAnimationFrame(apply); });
        }
        setTimeout(apply, 120);
    }

    function uiBubble(kind, text) {
        // 不画气泡框：改成纯文本字幕行（用户明确要求禁止气泡框）
        var log = $('dscDbCallLog');
        if (log) {
            var b = el('div', 'dsc-call-line ' + kind, text);
            log.appendChild(b);
            callLogScroll();
        }
        // 记录到通话历史（纯文本），通话结束时由上层保存到 kewe/data/voice/*.sts
        if (text && kind !== 'sys') {
            D.callSeq++;
            D.history.push({
                role: (kind === 'user') ? 'user' : 'ai',
                text: String(text),
                seq: D.callSeq,
                at: Date.now()
            });
        }
    }

    function newId() {
        return 'ev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    // ------------------------------------------------------------
    // 编解码
    // ------------------------------------------------------------
    function b64FromBytes(bytes) {
        var bin = '';
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }

    function bytesFromB64(b64) {
        var bin = atob(b64);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    /// 线性插值降采样
    function downsample(buf, inRate, outRate) {
        if (outRate >= inRate) return buf;
        var ratio = inRate / outRate;
        var outLen = Math.round(buf.length / ratio);
        var out = new Float32Array(outLen);
        for (var i = 0; i < outLen; i++) {
            var pos = i * ratio;
            var i0 = Math.floor(pos);
            var i1 = Math.min(i0 + 1, buf.length - 1);
            var f = pos - i0;
            out[i] = buf[i0] * (1 - f) + buf[i1] * f;
        }
        return out;
    }

    // ------------------------------------------------------------
    // 发送
    // ------------------------------------------------------------
    function send(obj) {
        if (!D.ws || D.ws.readyState !== 1) return false;
        try {
            D.ws.send(JSON.stringify(obj));
            return true;
        } catch (e) {
            return false;
        }
    }

    function sendPcm(f32) {
        if (!D.ws || D.ws.readyState !== 1) return;
        // 上行拥塞时丢弃本帧，避免内存堆积导致越来越延迟
        if (D.ws.bufferedAmount > MAX_BUFFERED) return;
        var i16 = new Int16Array(f32.length);
        for (var i = 0; i < f32.length; i++) {
            var v = Math.max(-1, Math.min(1, f32[i]));
            i16[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
        }
        var bytes = new Uint8Array(i16.buffer);
        D.sending++;
        send({
            type: 'input_audio_buffer.append',
            event_id: newId(),
            audio: b64FromBytes(bytes)
        });
    }

    // ------------------------------------------------------------
    // 采集
    // ------------------------------------------------------------
    function rmsOf(arr) {
        var n = arr ? arr.length : 0;
        if (!n) return 0;
        var s = 0;
        for (var i = 0; i < n; i++) s += arr[i] * arr[i];
        return Math.sqrt(s / n);
    }

    function noteMicLevel(rms) {
        var now = Date.now();
        // 自己外放时麦克风里是回声，不参与判停（否则会把自己判成“用户还在说”）
        if (now < (D.playUntilWall || 0) + 180) return;
        if (!(D.micFloor > 0.0005)) D.micFloor = 0.004;
        if (rms < D.micFloor * 1.8) D.micFloor = D.micFloor * 0.98 + rms * 0.02;
        // 门限取 0.010（约 -40dBFS）：正常说话/唱歌远高于它，
        // 呼吸、空调、麦克风底噪低于它，避免把换气当成“还在说话”。
        var th = Math.max(0.010, D.micFloor * 2.8);
        if (rms >= th) {
            D.voiceAt = now;
            D.voiceRunMs = Math.min(6000, D.voiceRunMs + 43);
            if (D.holdTimer) D.holdVoicedMs += 43;
        } else {
            D.voiceRunMs = Math.max(0, D.voiceRunMs - 60);
        }
    }

    function onAudioProcess(ev) {
        if (!D.active || !D.micOn) return;
        D.lastAudioAt = Date.now();
        // 打断后的回声窗口：丢弃指定帧数，避免 AI 回声被服务端误判
        if (D.skipFrames > 0) { D.skipFrames--; return; }
        var input = ev.inputBuffer.getChannelData(0);
        var f32 = downsample(input, D.inRate, IN_RATE);
        noteMicLevel(rmsOf(f32));
        for (var i = 0; i < f32.length; i++) D.pend.push(f32[i]);
        while (D.pend.length >= FRAME) {
            var chunk = D.pend.slice(0, FRAME);
            D.pend = D.pend.slice(FRAME);
            sendPcm(chunk);
        }
    }

    // ------------------------------------------------------------
    // 播放
    // ------------------------------------------------------------
    // 下行播放统一交给 audio-pcm.js：起播点连续、欠载补静音、块尾淡出、
    // 采样率/位深按上游声明解码。语音通话与视频通话共用这一份实现。
    function ensurePlayGraph() {
        var ctx = D.playCtx;
        if (!ctx || D.play) return;
        if (typeof window === 'undefined' || !window.KewePcm) {
            // 公共播放管线没加载：必须显式报错，不能静默变成哑巴
            if (!D.pcmMissing) {
                D.pcmMissing = true;
                uiBubble('sys', T('音声の再生に失敗しました'));
            }
            return;
        }
        var sink = null;
        // 通话音频走「通话音量」：把输出接进 WebRTC 回环，系统按
        // USAGE_VOICE_COMMUNICATION 播放，音量键调的是通话音量。
        // 回环失败会自动退回 ctx.destination，不会没有声音。
        if (window.KeweVoiceOut && window.KeweVoiceOut.enabled()) {
            try {
                D.voiceDest = ctx.createMediaStreamDestination();
                D.voiceOut = window.KeweVoiceOut.create(D.voiceDest.stream, {
                    id: 'dscVoiceOut',
                    forceSpeaker: false,
                    onFail: function () {
                        // 回环在运行中失效：立刻把声音接回扬声器直连，不能变哑
                        if (D.play && window.KewePcm && window.KewePcm.setSink) {
                            try { window.KewePcm.setSink(D.play, ctx.destination); } catch (e) {}
                        }
                    }
                });
                if (D.voiceOut) sink = D.voiceDest;
            } catch (e) {
                D.voiceOut = null;
                D.voiceDest = null;
                sink = null;
            }
        }
        // ★ 底增益回到 1.0（2026-12-07）：12 倍（+21.6dB）会把整段语音推进
        //   12:1 限峰器的削波区（离线实测 12 倍输出峰值 6.9、52% 样本被削平），
        //   听感就是喇叭破音 + 静音段底噪被同倍放大成沙沙。响度改由
        //   audio-pcm 的峰值归一（目标 0.90，最多补 6 倍）负责，不再削波。
        D.play = window.KewePcm.create(ctx, { baseGain: 1.0, sink: sink || undefined });
        if (D.voiceOut && D.voiceOut.ready) {
            D.voiceOut.ready.then(function (ok) {
                var dead = !!(D.voiceOut && D.voiceOut.isClosed && D.voiceOut.isClosed());
                if ((!ok || dead) && D.play && window.KewePcm && window.KewePcm.setSink) {
                    try { window.KewePcm.setSink(D.play, ctx.destination); } catch (e) {}
                }
            });
        }
        D.playGain = D.play.gain;
        D.playComp = D.play.comp;
    }

    // 播放失败必须让用户看见（不允许把声音报错提示删掉），同一问题 8 秒最多一条
    var audioErrAt = 0;
    var lastAudioErr = '';
    function noteAudioFailure() {
        var now = Date.now();
        if (D.audioFail < 3 || now - audioErrAt < 8000) return;
        audioErrAt = now;
        try { console.warn('[DUPLEX] 音频播放失败 ' + D.audioFail + ' 块：' + lastAudioErr); } catch (e) {}
        uiBubble('sys', T('音声の再生に失敗しました'));
    }

    function playPcm(b64, rate, bits) {
        if (!D.playCtx) return false;
        ensurePlayGraph();
        if (!D.play) return false;
        var ok = false;
        try {
            ok = window.KewePcm.push(D.play, b64, { rate: rate, bits: bits });
        } catch (e) {
            lastAudioErr = String((e && e.message) || e);
            ok = false;
        }
        if (!ok) {
            D.audioFail++;
            noteAudioFailure();
            // 连续失败：把管线时间轴重新对齐到当前时钟，避免一处异常永久卡死
            if (D.audioFail >= 25 && window.KewePcm.reset) {
                try { window.KewePcm.reset(D.play); } catch (e2) {}
                D.audioFail = 0;
            }
            return false;
        }
        D.audioOk++;
        var sent = window.KewePcm.playUntil(D.play);
        if (sent > D.playUntilWall) D.playUntilWall = sent;
        return true;
    }

    // 停止播放：默认 30ms 淡出，避免打断瞬间的爆音
    function stopPlayback(smooth) {
        D.lastTail = null;
        D.playHead = 0.05;
        D.playUntilWall = Date.now() + 120;
        if (!D.play || !window.KewePcm) return;
        window.KewePcm.stop(D.play, smooth === false ? 0 : 30);
        var until = window.KewePcm.playUntil(D.play);
        if (until > D.playUntilWall) D.playUntilWall = until;
    }

    // ------------------------------------------------------------
    // 防抢答：话没说完，不许豆包开口
    // ------------------------------------------------------------
    // 每轮只判定一次：返回 true 表示已进入观察或已取消，调用方不要再切状态
    function beginResponse() {
        var now = Date.now();
        if (D.respAt && now - D.respAt < 500) return !!(D.holdTimer || D.dropAll);
        D.respAt = now;
        D.dropAll = false;
        resetHold();
        var freshVoice = D.micOn && (now - (D.voiceAt || 0)) <= VOICE_FRESH_MS;
        var again = (now < D.guardUntil) && freshVoice;
        if (again) { dropCurrentResponse(); return true; }
        if (freshVoice) { startHold(); return true; }
        return false;
    }

    function resetHold() {
        if (D.holdTimer) { clearTimeout(D.holdTimer); D.holdTimer = null; }
        D.holdBuf = [];
        D.holdBytes = 0;
        D.holdVoicedMs = 0;
    }

    function dropCurrentResponse() {
        D.dropAll = true;
        D.pendingSay = '';
        D.gotAudio = false;
        D.audioOk = 0;
        D.audioFail = 0;
        if (D.sayTimer) { clearTimeout(D.sayTimer); D.sayTimer = null; }
        if (D.activeRid) D.staleRid = D.activeRid;
        D.activeRid = null;
        stopPlayback(false);
        send({ type: 'response.cancel', event_id: newId() });
        uiStatus(T('聞き取り中…'), 'listening');
    }

    function startHold() {
        resetHold();
        D.holdVoicedMs = 0;
        D.holdTimer = setTimeout(resolveHold, HOLD_MS);
        uiStatus(T('聞き取り中…'), 'listening');
    }

    function resolveHold() {
        if (!D.holdTimer) return;
        clearTimeout(D.holdTimer);
        D.holdTimer = null;
        var still = D.micOn && (Date.now() - (D.voiceAt || 0)) <= 280 &&
            D.holdVoicedMs >= HOLD_VOICE_MS;
        var list = D.holdBuf;
        D.holdBuf = [];
        D.holdBytes = 0;
        D.holdVoicedMs = 0;
        if (still) {
            D.guardUntil = Date.now() + GUARD_COOLDOWN_MS;
            dropCurrentResponse();
            return;
        }
        uiStatus(T('読み上げ中…'), 'speaking');
        var shown = String(D.pendingSay || '').trim();
        if (shown) {
            uiBubble('ai', shown);
            D.lastBubbleText = shown;
        }
        for (var i = 0; i < list.length; i++) {
            if (playPcm(list[i].b64, list[i].rate, list[i].bits)) D.gotAudio = true;
        }
    }

    function pushHold(b64, rate, bits) {
        D.holdBuf.push({ b64: b64, rate: rate, bits: bits });
        D.holdBytes += b64.length;
        if (D.holdBytes > 34000) resolveHold();
    }

    // ------------------------------------------------------------
    // 朗读调度
    // ------------------------------------------------------------
    /// 把攒好的文本交给上层朗读，并清空队列（保证同一句只读一次）
    function sayNow() {
        if (D.sayTimer) { clearTimeout(D.sayTimer); D.sayTimer = null; }
        var sayText = String(D.pendingSay || '').trim();
        D.pendingSay = '';
        // 有原生音频就用豆包 vivi 音色（已由 playPcm 播放），这里只做兜底：
        // 只有「整轮都没收到任何音频」时才把文本交给上层用 Edge TTS 朗读，
        // 避免豆包音色与 Edge 音色叠加读两遍。
        var nativePlaying = !!D.gotAudio && D.audioOk > 0;
        // 后台本地播放：声音由服务端播放器出，浏览器绝不能再叠一遍 Edge
        if (D.localAudio && D.localAudioStarted) nativePlaying = true;
        if (sayText && !nativePlaying && window.dscDuplex &&
            typeof window.dscDuplex.onText === 'function') {
            // 「收到过 delta」不等于「真的出声了」：一块音频都没排进播放器时，
            // 仍交给上层用 Edge TTS 兜底，保证有字幕就有声音。
            try { window.dscDuplex.onText(sayText); } catch (e) {}
        }
        D.gotAudio = false;
        D.audioOk = 0;
        D.audioFail = 0;
        D.localAudioStarted = false;
    }

    /// 延时兜底：2.5 秒内没等到 response.done，就自己读一次
    function saySoon() {
        if (D.sayTimer) clearTimeout(D.sayTimer);
        D.sayTimer = setTimeout(function () {
            D.sayTimer = null;
            // 兜底：个别情况下服务端只发 output_text.done 不发 response.done / 音频，
            // 攒到文本 3.5 秒仍未收到音频就自己读一次（Edge TTS），绝不装高冷。
            if (D.pendingSay && !D.gotAudio) sayNow();
        }, 3500);
    }

    // 服务端文本流既可能是增量，也可能是累计全文或带重叠的修订。
    // 语音链路原来直接 `+= delta`，重发片段会被拼进正文和 Edge 兜底朗读；
    // 与视频通话统一按累计/重叠关系合并，正常增量仍原样保留。
    function transcriptKey(s) {
        return String(s || '').toLowerCase()
            .replace(/[\s，,。.？?！!、；;：:…·\-—~～'"“”‘’（）()\[\]【】]/g, '');
    }

    function mergeTranscript(prev, incoming) {
        prev = String(prev || '').replace(/\r/g, '');
        incoming = String(incoming || '').replace(/\r/g, '');
        if (!incoming) return prev;
        if (!prev) return incoming;
        var a = transcriptKey(prev);
        var b = transcriptKey(incoming);
        if (b && a && b.indexOf(a) === 0) return incoming; // 累计全文 / 更长修订
        if (b && a && (a.indexOf(b) === 0 || a.slice(-b.length) === b)) return prev;
        var maxK = Math.min(prev.length, incoming.length, 160);
        for (var k = maxK; k > 0; k--) {
            if (prev.slice(-k) === incoming.slice(0, k)) return prev + incoming.slice(k);
        }
        return prev + incoming;
    }

    // ------------------------------------------------------------
    // 下行事件
    // ------------------------------------------------------------
    function _staleEvent(m) {
        var rid = m && (m.response_id || m.id || '');
        return !!(rid && D.staleRid && rid === D.staleRid);
    }

    function onMessage(ev) {
        var m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        var t = m.type || '';

        if (t === 'session.created') {
            uiStatus(T('接続済み（全双工）'), 'listening');
            return;
        }
        if (t === 'session.closed') {
            uiStatus(T('セッション終了'), '');
            return;
        }
        if (t === 'kewe.tts') {
            // 后端朗读回执：失败必须让用户看见（cancelled / 切回前台属于正常噪声）
            if (m.ok === false && m.code !== 'cancelled' &&
                m.code !== 'local_playback_not_active') {
                uiBubble('sys', T('音声の再生に失敗しました') +
                    (m.message ? '（' + errText(m.message) + '）' : ''));
            }
            return;
        }
        if (t === 'kewe.playback.audio') {
            // 服务端确认「这一轮的声音确实由本机播放器播出」：跳过 Edge 兜底
            if (D.localAudio) D.localAudioStarted = true;
            return;
        }
        if (t === 'kewe.playback') {
            // 服务端对本机播放交接的回执
            D.localAudioPending = false;
            if (m.mode === 'local') {
                D.localAudio = !!m.ok;
                if (!m.ok) {
                    D.localAudioStarted = false;
                    // 起不来就放弃本次后台播放，避免反复重试；如实显示原因
                    D.localAudioWant = false;
                    uiBubble('sys', T('音声の再生に失敗しました') +
                        (m.message ? '（' + errText(m.message) + '）' : ''));
                }
            } else {
                D.localAudio = false;
                D.localAudioStarted = false;
                if (m.ok === false) {
                    D.localAudioWant = false;
                    if (m.message) {
                        uiBubble('sys', T('音声の再生に失敗しました') +
                            '（' + errText(m.message) + '）');
                    }
                }
            }
            // 回执期间用户又切了前后台：按最新意图补发，避免停在错误的一侧
            if (D.localAudioWant !== D.localAudio) requestLocalPlayback(D.localAudioWant);
            return;
        }
        if (t === 'conversation.item.input_audio_transcription.started') {
            D.userTranscript = '';
            uiStatus(T('聞き取り中…'), 'listening');
            return;
        }
        if (t === 'conversation.item.input_audio_transcription.delta') {
            var dt = m.delta || m.text || '';
            if (dt) {
                D.userTranscript = mergeTranscript(D.userTranscript, dt);
                uiStatus(T('聞き取り中…') + ' ' + dt, 'listening');
            }
            return;
        }
        if (t === 'conversation.item.input_audio_transcription.completed') {
            // 官方协议：completed 事件不带文本字段，文本来自 delta 的流式累计
            var ut = m.transcript || m.text || D.userTranscript || '';
            D.userTranscript = '';
            if (ut) uiBubble('user', ut);
            return;
        }
        if (t === 'conversation.item.input_audio_transcription.failed') {
            uiBubble('sys', T('音声認識に失敗しました'));
            return;
        }
        if (t === 'response.output_text.delta') {
            if (_staleEvent(m)) return;   // 旧 response 残留文字，丢弃
            var dl = m.delta || '';
            if (dl) {
                if (!D.curText) D.curText = '';
                D.curText = mergeTranscript(D.curText, dl);
                uiStatus(T('応答中…'), 'thinking');
            }
            return;
        }
        if (t === 'response.output_text.done') {
            if (_staleEvent(m)) { D.curText = ''; return; }   // 旧 response 残留，丢弃
            var tx = m.text || D.curText || '';
            D.curText = '';
            if (tx) {
                // 同一句重复到达时不再重复画气泡
                if (tx !== D.lastBubbleText) {
                    uiBubble('ai', tx);
                    D.lastBubbleText = tx;
                }
                // ★ 这里只把文字攒进待朗读队列，不立刻回调朗读。
                //   原先在本事件里直接朗读，一轮回复若分多段返回，
                //   就会被读两遍（用户反馈的「一句话说两次」）。
                //   现在统一等 response.done 再读一次，干净利落。
                // 拼装待朗读文本，三种情况分别处理，确保同一句不会读两遍：
                //   1) 还没有内容          → 直接作为第一段
                //   2) 新文本包含已有内容  → 用新文本替换（服务端重复发整句）
                //   3) 已有内容不含新片段  → 追加（正常的后续分段）
                D.pendingSay = mergeTranscript(D.pendingSay, tx);
                saySoon();
            }
            return;
        }
        if (t === 'response.created') {
            if (beginResponse()) return;
            return;
        }
        if (t === 'response.output_audio.started') {
            // 后台本地播放：本轮音频由服务端播放器接管（浏览器侧不会再收到 delta）
            if (D.localAudio) D.localAudioStarted = true;
            // 1.2.6.1 不一定下发 response.created：音频开始也要走一次同样的判定
            if (beginResponse()) return;
            if (D.dropAll) return;
            if (D.holdTimer) return;
            var rid0 = m && (m.response_id || m.id || '');
            if (rid0) {
                // 新一轮音频开始：清除作废标记，记录当前 response
                D.staleRid = null;
                D.activeRid = rid0;
            }
            uiStatus(T('読み上げ中…'), 'speaking');
            return;
        }
        if (t === 'response.output_audio.delta') {
            if (_staleEvent(m)) return;   // 旧 response 的残留音频，丢弃不播
            var rid2 = m && (m.response_id || m.id || '');
            if (rid2 && !D.activeRid) { D.activeRid = rid2; D.staleRid = null; }
            // 播放豆包端到端回传的原生 PCM（含情绪、语气，官方原生 vivi 音色）
            // 官方协议：输出音频 Base64 在 delta 字段下行（上行才用 audio 字段）。
            // 这里兼容 delta / audio 两种字段名，避免因字段名不匹配导致 AI 全程不出声。
            var audioB64 = m.delta || m.audio || '';
            if (!audioB64) return;
            if (D.dropAll) return;                       // 已判抢答：残留音频全部丢弃
            if (D.holdTimer) {                           // 观察窗内先压住
                pushHold(audioB64, m.rate, m.bits);
                D.gotAudio = true;
                D.audioOk++;
                return;
            }
            if (playPcm(audioB64, m.rate, m.bits)) D.gotAudio = true;
            return;
        }
        if (t === 'response.output_audio.done') {
            uiStatus(T('聞き取り中…'), 'listening');
            return;
        }
        if (t === 'response.done') {
            if (_staleEvent(m)) return;   // 旧 response 的 done，丢弃
            if (D.holdTimer) resolveHold();
            uiStatus(T('聞き取り中…'), 'listening');
            D.staleRid = null;
            D.activeRid = null;
            if (D.dropAll) {
                // 本轮被判抢答：文字与音频都不落地，也不做 Edge 兜底朗读
                D.dropAll = false;
                D.pendingSay = '';
                D.gotAudio = false;
                if (D.sayTimer) { clearTimeout(D.sayTimer); D.sayTimer = null; }
                return;
            }
            // 一轮回复彻底结束，把攒好的整段文本交出去朗读（只读一次）。
            sayNow();
            return;
        }
        if (t === 'response.canceled') {
            // 打断请求的确认（ack）
            D.dropAll = false;
            resetHold();
            uiStatus(T('聞き取り中…'), 'listening');
            return;
        }
        if (t === 'response.function_call_arguments.done') {
            uiBubble('sys', T('モデルがツール呼び出しを要求しました（未実装のため実行しません）'));
            return;
        }
        if (t === 'error') {
            var msg = m.message || (m.error && (m.error.message || m.error)) || T('不明なエラー');
            var code = m.code || '';
            if (code === 'upstream_connect_failed') {
                uiBubble('sys', T('接続に失敗しました：{0}', errText(msg)));
                uiStatus(T('接続失敗'), '');
            } else {
                uiBubble('sys', T('豆包エラー：{0}', errText(msg)));
            }
            return;
        }
    }

    // ------------------------------------------------------------
    // 启动 / 停止
    // ------------------------------------------------------------
    async function start() {
        if (D.active) return;
        if (D.connecting) return;
        D.connecting = true;
        D.curText = '';
        D.history = [];
        D.callSeq = 0;
        D.userTranscript = '';
        D.localAudio = false;
        D.localAudioPending = false;
        D.localAudioStarted = false;
        D.localAudioWant = false;
        D.localAudioRetry = 0;
        uiStatus(T('接続しています…'), 'thinking');

        try {
            var cfg = await fetch(CFG_API, { cache: 'no-store' }).then(function (r) { return r.json(); });
            // Seeduplex 认的是豆包语音控制台的 Key（或旧版 AppId+Token），
            // 方舟的 Key 通常会 401，因此这里不能只看 hasKey。
            var hasVoiceKey = !!(cfg && (cfg.hasDuplexKey || cfg.hasS2s));
            if (!cfg || !hasVoiceKey) {
                uiBubble('sys', T('⚠️ 音声サービス用の Key が未設定です（設定で豆包音声 API Key を入力してください）'));
                uiStatus(T('未設定'), '');
                D.connecting = false;
                return;
            }
            D.lang = cfg.duplexLang || 'zh';
            // ★ 修复音色切换失效：startCall() 已通过 setVoice() 把用户所选音色写入 D.voice，
            //   这里绝不能再用配置值覆盖它，否则切换音色永远回到默认 vivi。
            //   仅当用户从未选过音色（D.voice 为空）时才回落到配置默认值。
            if (!D.voice) if (!D.voice) D.voice = cfg.duplexVoice || '';
            D.instructions = cfg.duplexInstructions || '';
        } catch (e) {
            uiBubble('sys', T('設定の読み込みに失敗しました：{0}', e.message || e));
            D.connecting = false;
            return;
        }

        // ---- 音频采集 ----
        try {
            D.stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    // 保留硬件 AEC/ANS；关闭 AGC，避免静音段被抬增益后产生底噪呼吸感。
                    autoGainControl: false,
                    channelCount: 1
                }
            });
        } catch (e) {
            uiBubble('sys', T('マイクを使用できません：{0}', e.message || e));
            uiStatus(T('マイク使用不可'), '');
            D.connecting = false;
            return;
        }

        try {
            var AC = window.AudioContext || window.webkitAudioContext;
            D.ctx = new AC();
            D.inRate = D.ctx.sampleRate || 48000;
            D.src = D.ctx.createMediaStreamSource(D.stream);
            D.proc = D.ctx.createScriptProcessor(2048, 1, 1);
            D.proc.onaudioprocess = onAudioProcess;
            D.src.connect(D.proc);
            // ScriptProcessor 的输出只用来驱动回调，必须接零增益负载；
            // 直接接 destination 会在部分 Android WebView 把麦克风干声
            // 漏回扬声器，听感就是持续电流声/啸叫。
            D.micSink = D.ctx.createGain();
            // 不能设成精确 0：Chromium 会把“输出恒为静音”的分支优化掉，
            // onaudioprocess 在首包后停止触发，表现就是 AI 说两句就再也听不到。
            // 1e-4 约 -80dBFS，人耳不可闻，但足以让音频图持续拉取采集节点。
            D.micSink.gain.value = 0.0001;
            D.proc.connect(D.micSink);
            D.micSink.connect(D.ctx.destination);
            D.playCtx = new AC();
            D.play = null;
            D.nextTime = 0;
            D.sources = [];
            // 静音振荡器保持两个 AudioContext 常驻 running；切后台/回桌面时
            // 不能停麦克风、WebSocket 或上下文，否则其他 App 里无法继续说话。
            keepAlive(D.ctx);
            keepAlive(D.playCtx);
            resumeAudio();
            startBgAnchor();
            bindMicTrack(D.stream);
            startMicWatchdog();
            startBgPulse();
        } catch (e) {
            uiBubble('sys', T('音声処理の初期化に失敗しました：{0}', e.message || e));
            cleanup();
            D.connecting = false;
            return;
        }

        // ---- WebSocket ----
        var proto = (location.protocol === 'https:') ? 'wss:' : 'ws:';
        var q = [];
        if (D.lang) q.push('lang=' + encodeURIComponent(D.lang));
        if (D.voice) q.push('voice=' + encodeURIComponent(D.voice));
        if (D.instructions) q.push('instructions=' + encodeURIComponent(D.instructions));
        // Edge 接管音色：告诉后端不要指定豆包音色（账号无该音色权限时会直接被拒）
        if (D.edgeVoice) q.push('edge=1');
        var url = proto + '//' + location.host + WS_PATH + (q.length ? ('?' + q.join('&')) : '');

        var ws;
        try {
            ws = new WebSocket(url);
        } catch (e) {
            uiBubble('sys', T('WebSocket を作成できません：{0}', e.message || e));
            cleanup();
            D.connecting = false;
            return;
        }
        D.ws = ws;
        ws.binaryType = 'arraybuffer';

        ws.onopen = function () {
            D.active = true;
            D.connecting = false;
            // 通话音频固定由前端播放；不再切到 Termux 后端播放器。
            uiStatus(T('接続済み（全双工）'), 'listening');
            uiBubble('sys', T('全双工通話を開始しました。話しかけてください。'));

            // 必ず session.create を送る（model / 采样率 / 音色はバックエンドが補完）
            send({
                type: 'session.create',
                session: {
                    model: '1.2.6.1',
                    audio: {
                        input: { format: { type: 'pcm', rate: IN_RATE } },
                        output: {
                            format: { type: 'pcm_s16le', rate: OUT_RATE },
                            // Edge 接管音色时不再指定豆包音色（账号没有该音色权限，
                            // 带上去反而会让 session.create 被拒），留空由服务端给默认值。
                            voice: (D.edgeVoice ? undefined : (D.voice || 'zh_female_vv_uranus_bigtts'))
                        }
                    },
                    instructions: D.instructions || undefined
                }
            });
        };

        ws.onmessage = onMessage;

        ws.onerror = function () {
            uiBubble('sys', T('接続でエラーが発生しました（Key やネットワークを確認してください）'));
            uiStatus(T('接続エラー'), '');
        };

        ws.onclose = function (ev) {
            var wasActive = D.active;
            D.active = false;
            D.connecting = false;
            D.ws = null;
            D.localAudio = false;
            D.localAudioPending = false;
            D.localAudioStarted = false;
            D.localAudioWant = false;
            D.localAudioRetry = 0;
            if (wasActive) {
                uiStatus(T('通話を終了しました'), '');
                if (ev && ev.code && ev.code !== 1000) {
                    uiBubble('sys', T('接続が切断されました（code={0}）', ev.code));
                }
            }
        };
    }

    function keepAlive(ctx) {
        if (!ctx || ctx.__dscKeep) return;
        try {
            var o = ctx.createOscillator(), g = ctx.createGain();
            g.gain.value = 0.0000001;
            o.connect(g); g.connect(ctx.destination); o.start();
            ctx.__dscKeep = o;
            ctx.onstatechange = function () {
                if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume(); } catch (e) {} }
            };
        } catch (e) {}
    }

    function resumeAudio() {
        try { if (D.ctx && D.ctx.state === 'suspended' && D.ctx.resume) D.ctx.resume(); } catch (e) {}
        try { if (D.playCtx && D.playCtx.state === 'suspended' && D.playCtx.resume) D.playCtx.resume(); } catch (e) {}
        // 隐藏的 WebRTC 回环 <audio> 会被 Android 单独暂停：AudioContext
        // 还在 running，但元素不播，整通 AI 声音就断。每次恢复音频都把它拉回。
        try { if (D.voiceOut && D.voiceOut.resume) D.voiceOut.resume(); } catch (e) {}
        resumeBgAnchor();
    }

    // ------------------------------------------------------------
    // 麦克风保活
    // ------------------------------------------------------------
    function bindMicTrack(stream) {
        if (!stream || !stream.getAudioTracks) return;
        try {
            stream.getAudioTracks().forEach(function (t) {
                var syncMute = function () { D.micMuteAt = t.muted ? Date.now() : 0; };
                syncMute();
                t.addEventListener('ended', function () {
                    if (D.stream === stream) ensureMicAlive();
                });
                t.addEventListener('mute', function () {
                    syncMute();
                    if (D.stream === stream) setTimeout(ensureMicAlive, 500);
                });
                t.addEventListener('unmute', function () {
                    syncMute();
                    if (D.stream === stream) resumeAudio();
                });
            });
        } catch (e) {}
    }

    function createMicGraph(stream) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!D.ctx || D.ctx.state === 'closed') {
            D.ctx = new AC();
            D.inRate = D.ctx.sampleRate || 48000;
            keepAlive(D.ctx);
        }
        var oldStream = D.stream;
        var oldSrc = D.src;
        var oldProc = D.proc;
        var oldSink = D.micSink;
        try { if (oldProc) { oldProc.onaudioprocess = null; oldProc.disconnect(); } } catch (e) {}
        try { if (oldSrc) oldSrc.disconnect(); } catch (e) {}
        try { if (oldSink) oldSink.disconnect(); } catch (e) {}
        D.src = D.ctx.createMediaStreamSource(stream);
        D.proc = D.ctx.createScriptProcessor(2048, 1, 1);
        D.proc.onaudioprocess = onAudioProcess;
        D.src.connect(D.proc);
        D.micSink = D.ctx.createGain();
        D.micSink.gain.value = 0.0001;
        D.proc.connect(D.micSink);
        D.micSink.connect(D.ctx.destination);
        D.stream = stream;
        D.lastAudioAt = Date.now();
        try { stream.getAudioTracks().forEach(function (t) { t.enabled = D.micOn; }); } catch (eMute) {}
        bindMicTrack(stream);
        try { if (oldStream && oldStream !== stream) oldStream.getTracks().forEach(function (t) { t.stop(); }); } catch (eOld) {}
    }

    function startMicWatchdog() {
        stopMicWatchdog();
        D.micWatchdog = setInterval(function () {
            if (!D.active && !D.connecting) return;
            ensureMicAlive();
        }, 2500);
    }

    function stopMicWatchdog() {
        if (D.micWatchdog) clearInterval(D.micWatchdog);
        D.micWatchdog = null;
    }

    async function ensureMicAlive() {
        if ((!D.active && !D.connecting) || D.micBusy) return;
        var track = null;
        try { track = D.stream && D.stream.getAudioTracks && D.stream.getAudioTracks()[0]; } catch (e) {}
        var recent = !D.active || !D.micOn || (D.lastAudioAt && Date.now() - D.lastAudioAt < 4000);
        var ctxOk = !!(D.ctx && D.ctx.state !== 'closed' && D.src && D.proc);
        // muted 是安卓切后台/音频焦点被抢时最常见的状态：readyState 仍是
        // live，回调也可能继续给静音，只有 muted 能如实说明“麦克风没进来”。
        var mutedTooLong = !!(track && track.muted && D.micMuteAt &&
            Date.now() - D.micMuteAt > 1200);
        if (track && track.readyState === 'live' && !mutedTooLong && ctxOk && recent) {
            resumeAudio();
            return;
        }
        D.micBusy = true;
        try {
            var stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: false,
                    channelCount: 1
                }
            });
            if (!D.active && !D.connecting) {
                try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (eStop) {}
                return;
            }
            createMicGraph(stream);
            resumeAudio();
            uiStatus(T('聞き取り中…'), 'listening');
        } catch (e) {
            uiStatus(T('マイク使用不可'), '');
        } finally {
            D.micBusy = false;
        }
    }

    function startBgPulse() {
        if (D.bgPulse) return;
        D.bgPulse = setInterval(function () {
            if (!D.active && !D.connecting) return;
            resumeAudio();
            ensureMicAlive();
        }, 8000);
    }

    function stopBgPulse() {
        if (D.bgPulse) clearInterval(D.bgPulse);
        D.bgPulse = null;
    }

    // 隐藏的 <audio> 播放几乎无声的 MediaStream：Android Chrome 不会把
    // “正在播放”的标签页当成安静后台页冻结，配合 Termux wake lock 使用。
    function startBgAnchor() {
        if (D.bgAnchor || !D.playCtx) return;
        try {
            // 保留一个极低音量的隐藏媒体元素：Android WebView 只有在
            // 页面里确实有 <audio> 在播放时才稳定给 Web Audio 分配输出；
            // 之前把它换成纯振荡器后，部分机型直接整通电话没声音。
            var ctx = D.playCtx;
            var dest = ctx.createMediaStreamDestination();
            var osc = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = 40;
            gain.gain.value = 0.0000001;
            osc.connect(gain);
            gain.connect(dest);
            osc.start();
            var a = document.createElement('audio');
            a.id = 'dscDuplexBgAnchor';
            a.autoplay = true;
            a.loop = true;
            a.setAttribute('playsinline', '');
            a.setAttribute('webkit-playsinline', '');
            a.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px';
            a.srcObject = dest.stream;
            document.body.appendChild(a);
            var pr = a.play();
            if (pr && pr.catch) pr.catch(function () {});
            D.bgAnchor = { ctx: ctx, dest: dest, osc: osc, gain: gain, audio: a };
        } catch (e) {}
    }

    function resumeBgAnchor() {
        if (!D.bgAnchor) return;
        try { if (D.bgAnchor.ctx && D.bgAnchor.ctx.state === 'suspended' && D.bgAnchor.ctx.resume) D.bgAnchor.ctx.resume(); } catch (e) {}
        try { var p = D.bgAnchor.audio.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }

    function stopBgAnchor() {
        if (!D.bgAnchor) return;
        try { D.bgAnchor.osc.stop(); } catch (e) {}
        try { D.bgAnchor.audio.pause(); } catch (e) {}
        try { D.bgAnchor.audio.srcObject = null; } catch (e) {}
        try { if (D.bgAnchor.audio.parentNode) D.bgAnchor.audio.parentNode.removeChild(D.bgAnchor.audio); } catch (e) {}
        D.bgAnchor = null;
    }

    function cleanup() {
        stopMicWatchdog();
        stopBgPulse();
        stopBgAnchor();
        try { if (D.proc) { D.proc.onaudioprocess = null; D.proc.disconnect(); } } catch (e) {}
        D.proc = null;
        try { if (D.micSink) D.micSink.disconnect(); } catch (e) {}
        D.micSink = null;
        try { if (D.play && window.KewePcm) window.KewePcm.dispose(D.play, false); } catch (e) {}
        D.play = null;
        D.playGain = null;
        D.playComp = null;
        try { if (D.voiceOut) D.voiceOut.close(); } catch (e) {}
        D.voiceOut = null;
        D.voiceDest = null;
        try { if (D.src) D.src.disconnect(); } catch (e) {}
        D.src = null;
        try { if (D.ctx && D.ctx.close) D.ctx.close(); } catch (e) {}
        D.ctx = null;
        try { if (D.playCtx && D.playCtx.close) D.playCtx.close(); } catch (e) {}
        D.playCtx = null;
        try { if (D.stream) D.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        D.stream = null;
        D.pend = [];
        resetHold();
        stopPlayback(false);
    }

    function stop() {
        D.pendingSay = '';
        D.gotAudio = false;   // 断开连接：丢弃未朗读的旧句子
        D.audioOk = 0;
        D.audioFail = 0;
        D.localAudio = false;
        D.localAudioPending = false;
        D.localAudioStarted = false;
        D.localAudioWant = false;
        D.localAudioRetry = 0;
        if (D.sayTimer) { clearTimeout(D.sayTimer); D.sayTimer = null; }
        if (D.ws) {
            try { send({ type: 'session.close' }); } catch (e) {}
            try { D.ws.close(1000, 'client close'); } catch (e) {}
        }
        D.ws = null;
        D.active = false;
        D.connecting = false;
        resetHold();
        D.dropAll = false;
        cleanup();
        uiStatus(T('待機中'), '');
    }

    function setMic(on) {
        D.micOn = !!on;
        // 文档要求：关麦后必须显式发送静音事件，否则服务端会超时
        send({ type: on ? 'input_audio_unmute.commit' : 'input_audio_mute.commit', event_id: newId() });
        try {
            if (D.stream) D.stream.getAudioTracks().forEach(function (t) { t.enabled = D.micOn; });
        } catch (e) {}
        uiStatus(D.micOn ? T('聞き取り中…') : T('ミュート中'), D.micOn ? 'listening' : '');
        return D.micOn;
    }

    function cancel() {
        D.pendingSay = '';
        D.gotAudio = false;   // 打断：未朗读的旧句子一并作废
        D.audioOk = 0;
        D.audioFail = 0;
        if (D.sayTimer) { clearTimeout(D.sayTimer); D.sayTimer = null; }
        // ★ 把当前 response 标记为作废，打断后迟到的旧音频/旧文字一律丢弃
        if (D.activeRid) D.staleRid = D.activeRid;
        D.activeRid = null;
        resetHold();
        D.dropAll = true;
        stopPlayback();
        // ★ 清空本地采集残留：AI 说话时的回声残留在 pend 里，打断后继续上行
        //   会让服务端 VAD 误判为「还在说话」，表现就是打断后识别不到文字。
        D.pend = [];
        D.userTranscript = '';
        // ★ 打断后丢弃约 200ms（10 帧）采集，让 AI 回声消散后再恢复上行。
        //   否则打断瞬间扬声器里的 AI 声音会经麦克风回灌，服务端 VAD 误判。
        D.skipFrames = 10;
        // ★ 打断只发 response.cancel（官方 §2.2.12：取消进行中的响应，便于下一次识别）。
        //   input_audio_buffer.clear 在 Seeduplex 协议里根本不存在，
        //   发出去会被服务端 45000000「unknown event name」打回，这就是打断报错的根因。
        send({ type: 'response.cancel', event_id: newId() });
        // ★ 打断后无条件恢复麦克风（不管之前是否静音），并显式发送取消静音事件，
        //   让服务端 VAD 回到聆听态，能立即收到新一轮语音。
        D.micOn = true;
        send({ type: 'input_audio_unmute.commit', event_id: newId() });
        try {
            if (D.stream) D.stream.getAudioTracks().forEach(function (t) { t.enabled = true; });
        } catch (e) {}
        uiStatus(T('聞き取り中…'), 'listening');
    }

    // ★ 切换官方音色：通话建立前设置 D.voice；通话中则发送 session.update 即时生效
    function setVoice(v) {
        var vid = String(v || '').trim();
        if (!vid) return;
        D.voice = vid;
        if (D.ws && D.ws.readyState === 1) {
            send({ type: 'session.update', session: { voice: vid }, event_id: newId() });
        }
    }

    function sendText(text) {
        var v = String(text || '').trim();
        if (!v) return false;
        stopPlayback();
        // ★ 文本输入的正确事件是 conversation.item.create（role=user + input_text），
        //   模型收到这条 user 消息后会「理解并自动回复」。
        //   之前的 speech_text_buffer.commit 官方定义是「打招呼 / 直接 TTS 朗读」，
        //   所以会出现「你发的文字被原样读出来」而不是被理解回复。
        send({
            type: 'conversation.item.create',
            event_id: newId(),
            items: [{
                type: 'message',
                role: 'user',
                content: [{ type: 'input_text', text: v }]
            }]
        });
        uiBubble('user', v);
        return true;
    }

    window.dscDuplex = {
        // 由 dsc-doubao.js 覆盖：整句确定后回调，用于 Edge TTS 流式朗读
        onText: null,
        start: start,
        stop: stop,
        cancel: cancel,
        setMic: setMic,
        sendText: sendText,
        setVoice: setVoice,
        getHistory: function () { return D.history; },
        setVoice: function (v) { D.voice = String(v == null ? '' : v).trim(); },
        isActive: function () { return !!D.active; },
        isConnecting: function () { return !!D.connecting; }
    };

    // ============================================================
    // RTC AI 音视频互动（StartVoiceChat / StopVoiceChat）
    // ------------------------------------------------------------
    // 本模块只做「服务端任务编排」：把 Seeduplex 端到端模型挂到 RTC 房间。
    // 浏览器侧要真正收发音视频，必须用火山引擎官方 RTC Web SDK 加入同一房间，
    // 该 SDK 未随本项目分发——所以这里绝不会假装「已经能通话」。
    // 鉴权用 AccessKey/SecretKey 在 Dart 侧做 V4 签名，前端永远拿不到密钥。
    // ============================================================
    var R = {
        taskId: '',
        roomId: '',
        appId: '',
        busy: false,
        onLog: null,
        onStatus: null
    };

    function rlog(msg, kind) {
        // 回调签名是 addBubble(kind, text)，这里必须按 (kind, text) 传，
        // 否则消息与类名会互换（气泡里只剩 'sys'）。
        if (typeof R.onLog === 'function') {
            try { R.onLog(kind || 'sys', msg); } catch (e) {}
        }
    }

    function rstatus(text, cls) {
        if (typeof R.onStatus === 'function') {
            try { R.onStatus(text, cls || ''); } catch (e) {}
        }
    }

    function bind(logFn, statusFn) {
        R.onLog = (typeof logFn === 'function') ? logFn : null;
        R.onStatus = (typeof statusFn === 'function') ? statusFn : null;
    }

    async function probe() {
        try {
            var r = await fetch('/api/doubao/realtime/status', { cache: 'no-store' });
            var d = await r.json();
            return d || {};
        } catch (e) {
            return { ok: false, error: (e && e.message) || String(e) };
        }
    }

    async function startRtc(opts) {
        opts = opts || {};
        if (R.busy) return { ok: false, error: 'busy' };
        R.busy = true;
        rstatus(T('RTC タスクを起動しています…'), 'thinking');
        var body = {
            roomId: String(opts.roomId || '').trim(),
            userId: String(opts.userId || 'dsc_user').trim(),
            botUserId: String(opts.botUserId || 'dsc_bot').trim(),
            mixedMode: !!opts.mixedMode,
            lang: String(opts.lang || 'zh'),
            voice: String(opts.voice || '').trim(),
            instructions: String(opts.instructions || '').trim(),
            taskId: String(opts.taskId || '').trim(),
            llmModel: String(opts.llmModel || '').trim()
        };
        try {
            var r = await fetch('/api/doubao/rtc/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });
            var d = null;
            try { d = await r.json(); } catch (e2) { d = null; }
            if (d && d.success) {
                R.taskId = d.taskId || body.taskId || '';
                R.roomId = body.roomId;
                R.appId = d.appId || '';
                rlog(T('✅ RTC タスクを起動しました（TaskId: {0}）', R.taskId), 'ai');
                if (d.requestId) rlog('RequestId: ' + d.requestId, 'sys');
                rstatus(T('RTC 起動済み'), 'listening');
                return { ok: true, taskId: R.taskId, requestId: d.requestId || '' };
            }
            var em = (d && (d.error || d.message)) || T('不明なエラー');
            rlog(T('❌ RTC 起動失敗：{0}', errText(em)), 'sys');
            rstatus(T('RTC 起動失敗'), '');
            return { ok: false, error: em, raw: d };
        } catch (e) {
            var m2 = (e && e.message) || String(e);
            rlog(T('❌ RTC 起動失敗：{0}', m2), 'sys');
            rstatus(T('RTC 起動失敗'), '');
            return { ok: false, error: m2 };
        } finally {
            R.busy = false;
        }
    }

    async function stopRtc() {
        var taskId = R.taskId;
        if (!taskId) {
            rlog(T('停止する RTC タスクがありません'), 'sys');
            rstatus(T('RTC タスクは起動していません'), '');
            return { ok: false, error: 'no task' };
        }
        try {
            var r = await fetch('/api/doubao/rtc/stop', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ taskId: taskId, roomId: R.roomId })
            });
            var d = null;
            try { d = await r.json(); } catch (e2) { d = null; }
            if (d && d.success) {
                rlog(T('✅ RTC タスクを停止しました'), 'ai');
                rstatus(T('待機中'), '');
                R.taskId = '';
                return { ok: true };
            }
            var em = (d && (d.error || d.message)) || T('不明なエラー');
            rlog(T('❌ RTC 停止失敗：{0}', errText(em)), 'sys');
            return { ok: false, error: em };
        } catch (e) {
            var m3 = (e && e.message) || String(e);
            rlog(T('❌ RTC 停止失敗：{0}', m3), 'sys');
            return { ok: false, error: m3 };
        }
    }

    // ------------------------------------------------------------
    // 后台播放交接
    // ------------------------------------------------------------
    //   页面隐藏（切 App / 锁屏）→ 请服务端把 PCM 交给 Termux 播放器；
    //   回到前台 → 收回播放权，恢复页面内 AudioContext 播放。
    //   交接期间浏览器先停掉本地排程，避免两端同时出声。
    function requestLocalPlayback(on) {
        // 通话固定前端播放：后端 Termux 播放器在后台会被系统杀死，
        // 不再请求 local，只允许 remote（幂等）。
        on = false;
        D.localAudioWant = !!on;
        if (!D.active || !D.ws || D.ws.readyState !== 1) return;
        if (D.localAudioPending) return;   // 等回执后按最新意图补发
        if (D.localAudioWant === D.localAudio) return;
        if (!send({ type: 'kewe.playback', mode: D.localAudioWant ? 'local' : 'remote' })) return;
        D.localAudioPending = true;
        if (D.localAudioWant) {
            D.localAudioStarted = false;
            D.localAudio = true;        // 乐观置位：先停页面内播放，等回执修正
            stopPlayback(false);
        } else {
            D.localAudio = false;
            D.localAudioStarted = false;
        }
    }

    // 通话人声固定由浏览器前端播放：不再向服务端请求 kewe.tts。
    // 后端 Termux 播放器在后台会被系统杀死，留着这条路径只会制造
    // “一边报错一边继续读”的假象；页面切后台也保持前端音频链路。
    document.addEventListener('visibilitychange', function () {
        if (!D.active && !D.connecting) return;
        // 切后台/回前台都清一次下行积压：后台期间解码照常推进，
        // 音频输出被系统挂起，回来时积压块会同时开播，听感就是杂音爆音。
        try {
            if (D.play && window.KewePcm && window.KewePcm.reset) window.KewePcm.reset(D.play);
        } catch (e0) {}
        resumeAudio();
        // 后台也要检查：部分 WebView 在后台直接把 track 置为 muted/ended，
        // 等回前台再补就晚了，AI 已经收不到这一整段话。
        ensureMicAlive();
        // 通话音频固定由前端播放；切前后台都让后端保持 remote，
        // 避免 Termux 播放器被系统杀死后不断报错。
        if (!document.hidden) D.localAudioRetry = 0;
        requestLocalPlayback(false);
    });
    window.addEventListener('pageshow', function () {
        if (D.active) { resumeAudio(); ensureMicAlive(); }
    });
    window.addEventListener('focus', function () {
        if (D.active) { resumeAudio(); ensureMicAlive(); }
    });
    document.addEventListener('resume', function () {
        if (D.active) { resumeAudio(); ensureMicAlive(); }
    });

    window.dscRtc = {
        bind: bind,
        probe: probe,
        start: startRtc,
        stop: stopRtc,
        taskId: function () { return R.taskId; },
        isBusy: function () { return !!R.busy; }
    };
})();
