/* ============================================================
 * dsc-interpret.js —— 火山引擎「同声传译 AST 2.0」前端
 *
 * 链路：
 *   麦克风 → WebAudio 16k PCM16 20ms → /api/doubao/interpret
 *        → 官方 wss://openspeech.bytedance.com/api/v4/ast/v2/translate
 *   官方 protobuf → 本地 JSON → 原文/译文字幕 + 24k PCM 播放
 *
 * 官方约束：
 *   · 输入 16kHz / 16bit / 单声道；浏览器 20ms 上行，后端合成 80ms
 *   · 建连后先 StartSession，收到 SessionStarted 才能发音频
 *   · AudioWorklet 优先采集，ScriptProcessor 仅作旧 WebView 兜底
 *   · s2s 要求源或目标至少一个是中文/英语
 *   · s2t 支持 20 外语 + 2 方言；s2s 支持 8 种
 * ============================================================ */
(function () {
    'use strict';

    // 必须在 V 初始化之前赋值：否则 new Float32Array(undefined) 会得到长度 0 的数组，
    // 第一次 updateVoiceWindow 直接 RangeError（真机上表现为“一说就崩/没反应”）。
    var VOICE_WIN = 480; // 30ms @16k

    var V = {
        open: false,
        ws: null,
        ac: null,
        playCtx: null,
        stream: null,
        src: null,
        proc: null,
        worklet: null,
        sink: null,
        captureKind: '',
        workletDisabled: false,
        inRate: 48000,
        pend: [],
        ready: false,
        active: false,
        nextTime: 0,
        // 自适应预缓冲：20ms 太薄，移动网络抖动会造成连续空档。
        // 起播 60ms，欠载一次加 20ms，最多 180ms；稳定后缓慢回退。
        playLead: 0.060,
        lastUnderrunAt: 0,
        lastDecayAt: 0,
        // 译文播报的墙钟终点（Date.now() 口径）。
        // 不用 AudioContext.currentTime：上下文被系统挂起时 currentTime 会停走，
        // 一旦用它判定，上行会被永久静音，用户就"突然没人听见"了。
        playUntilWall: 0,
        sources: [],
        srcText: '',
        tgtText: '',
        srcHist: '',
        tgtHist: '',
        srcEndTime: -1,
        tgtEndTime: -1,
        srcFinalAt: 0,
        tgtFinalAt: 0,
        srcLast: null,
        tgtLast: null,
        srcSegStart: NaN,
        tgtSegStart: NaN,
        srcSegBase: 0,
        tgtSegBase: 0,
        srcPendingNew: false,
        tgtPendingNew: false,
        // 跨段重复同一句：允许下一行与上一行字面相同（只放行一次）。
        srcRepeatArmed: false,
        tgtRepeatArmed: false,
        // 客户端短停顿桥接：抑制上游把词间停顿误判为句尾。
        vadNoiseFloor: 0.0015,
        speechActive: false,
        pauseOpen: false,
        silenceFrames: [],
        silenceSamples: 0,
        playGain: null,
        // 译文播报底增益。浏览器无法读取/修改系统通话音量，但把输出挂到
        // <audio> 媒体流后，手机侧键/媒体音量会直接控制它。
        // 2026-12-05：上游 AST 译文电平实测仍偏小；底增益提到 8.0，
        // 再由句级自适应把弱句补到接近满刻度，峰值交给限峰器。
        playBaseGain: 12.0,
        // ★ 同传音量修复：上游译文电平本身偏小，旧的固定 2.1 倍
        //   遇到 -20dBFS 的弱句仍然听不清。这里在固定底增益之后再加一级
        //   自适应响度：按最近峰值把译文拉到接近满刻度，再把上限交给限峰器，
        //   既不靠“硬推”也不牺牲清晰度。
        normGain: null,
        peakEnv: 0,
        normCur: 1,
        // 句级响度：一句之内增益冻结。逐块跟着峰值跑会把气声、静音间隙
        // 当成“太轻”而放大，听感就是持续的滋滋底噪与呼吸感。
        sentPeak: 0,
        sentActive: false,
        // 播放接缝与停止的防爆音状态
        stopToken: 0,
        lastTail: null,
        prevEnd: 0,
        playComp: null,
        playDest: null,
        playEl: null,
        duckUntil: 0,
        duckOn: false,
        duckCooldown: 0,
        duckProvisional: false,
        duckConfirmed: false,
        voiceWin: new Float32Array(VOICE_WIN),
        voiceWinLen: 0,
        voicePeriodicity: 0,
        voiceZcr: 1,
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
        micMuteAt: 0,
        pendingChunks: [],
        pendingFlushTimer: null,
        // 两种软件回声模式都保留持续人声，阈值与确认时长不同。
        echoFloor: 0.008,
        noiseFloor: 0.004,
        bargeMs: 0,
        bargeFrames: [],
        barging: false,
        bargeUntil: 0,
        // 抢话确认后的短暂旧 TTS 隔离窗：窗内音频属于被打断的上一轮，
        // 必须丢弃而不是延时补播，否则旧半句会在新一轮前重新响起。
        bargeMuteUntil: 0,
        // 智能抢话在播报期暂存的最近 0.5 秒麦克风帧（打断后补发）。
        bargeBuf: [],
        bargeBufSamples: 0,
        echoMode: 'smart',
        // 连续播报模式下的上行硬门控：播报期间麦克风整体不上行，
        // 防止外放被自己收回去形成“一句读十遍”的回授。
        echoGateActive: false,
        // 公版音色与语速（仅 S2S 且目标为 zh/en/zhen 时生效）。
        speaker: '',
        rate: 0,
        // 154 UsageResponse 的计费时长（毫秒）与 TTS 播报态。
        billingMs: 0,
        startedAt: 0,
        ttsOn: false,
        ttsTimer: null,
        droppedPending: 0,
        bgAnchor: null,
        bgPulse: null,
        langObserver: null
    };

    // 顺序固定为 zh / en / ja / ko / ru / fr。选择器只显示当前 UI 语言
    // 的语种名 + 语种码，中文界面不会再被 Deutsch / Türkçe 等原名难住。
    var AST_UI_LANGS = ['zh', 'en', 'ja', 'ko', 'ru', 'fr'];
    var AST_LANG_NAMES = {
        'zh': ['中文', 'Chinese', '中国語', '중국어', 'Китайский', 'Chinois'],
        'en': ['英语', 'English', '英語', '영어', 'Английский', 'Anglais'],
        'ja': ['日语', 'Japanese', '日本語', '일본어', 'Японский', 'Japonais'],
        'ko': ['韩语', 'Korean', '韓国語', '한국어', 'Корейский', 'Coréen'],
        'fr': ['法语', 'French', 'フランス語', '프랑스어', 'Французский', 'Français'],
        'ru': ['俄语', 'Russian', 'ロシア語', '러시아어', 'Русский', 'Russe'],
        'de': ['德语', 'German', 'ドイツ語', '독일어', 'Немецкий', 'Allemand'],
        'es': ['西班牙语', 'Spanish', 'スペイン語', '스페인어', 'Испанский', 'Espagnol'],
        'pt': ['葡萄牙语', 'Portuguese', 'ポルトガル語', '포르투갈어', 'Португальский', 'Portugais'],
        'id': ['印尼语', 'Indonesian', 'インドネシア語', '인도네시아어', 'Индонезийский', 'Indonésien'],
        'it': ['意大利语', 'Italian', 'イタリア語', '이탈리아어', 'Итальянский', 'Italien'],
        'ar': ['阿拉伯语', 'Arabic', 'アラビア語', '아랍어', 'Арабский', 'Arabe'],
        'tr': ['土耳其语', 'Turkish', 'トルコ語', '터키어', 'Турецкий', 'Turc'],
        'ms': ['马来语', 'Malay', 'マレー語', '말레이어', 'Малайский', 'Malais'],
        'vi': ['越南语', 'Vietnamese', 'ベトナム語', '베트남어', 'Вьетнамский', 'Vietnamien'],
        'th': ['泰语', 'Thai', 'タイ語', '태국어', 'Тайский', 'Thaï'],
        'nl': ['荷兰语', 'Dutch', 'オランダ語', '네덜란드어', 'Нидерландский', 'Néerlandais'],
        'ro': ['罗马尼亚语', 'Romanian', 'ルーマニア語', '루마니아어', 'Румынский', 'Roumain'],
        'pl': ['波兰语', 'Polish', 'ポーランド語', '폴리시어', 'Польский', 'Polonais'],
        'cs': ['捷克语', 'Czech', 'チェコ語', '체코어', 'Чешский', 'Tchèque'],
        'yue-CN': ['粤语', 'Cantonese', '広東語', '광둥어', 'Кантонский', 'Cantonais'],
        'sh-CN': ['上海话', 'Shanghainese', '上海語', '상하이어', 'Шанхайский', 'Shanghaïen'],
        'zhen': ['中英互译（自动）', 'Chinese ↔ English (auto)', '中国語 ↔ 英語（自動）', '중국어 ↔ 영어(자동)', 'Китайский ↔ английский (авто)', 'Chinois ↔ anglais (auto)']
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

    function localizedLangName(code) {
        var names = AST_LANG_NAMES[code];
        if (!names) return code;
        var ui = 'zh';
        try {
            ui = window.I18N && window.I18N.getLang ? window.I18N.getLang() : 'zh';
        } catch (e) {}
        var idx = AST_UI_LANGS.indexOf(ui);
        return names[idx >= 0 ? idx : 0] || names[0];
    }

    function langLabel(code) {
        code = String(code || '');
        return localizedLangName(code) || code;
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

    function rmsOf(input) {
        var sum = 0;
        for (var i = 0; i < input.length; i++) sum += input[i] * input[i];
        return input.length ? Math.sqrt(sum / input.length) : 0;
    }

    function joinFrames(frames) {
        var len = 0, i, at = 0;
        for (i = 0; i < frames.length; i++) len += frames[i].length;
        var out = new Float32Array(len);
        for (i = 0; i < frames.length; i++) {
            out.set(frames[i], at);
            at += frames[i].length;
        }
        return out;
    }

    // 低音量不等于静音。适度提升弱语音，配合峰值限制避免 clipping；
    // 不改变采样率、声道或时序，也不做会损伤口音特征的激进降噪。
    function boostQuietSpeech(frame) {
        var rms = rmsOf(frame);
        if (rms < 0.0025 || rms >= 0.018) return frame;
        var gain = Math.min(3.2, Math.max(1, 0.026 / Math.max(rms, 0.0025)));
        if (gain <= 1.001) return frame;
        var out = new Float32Array(frame.length);
        for (var i = 0; i < frame.length; i++) {
            var v = frame[i] * gain;
            var a = Math.abs(v);
            if (a > 0.96) {
                // 只在接近满幅时软限幅，普通语音波形保持原样。
                v = (v < 0 ? -1 : 1) * (0.96 + 0.04 * Math.tanh((a - 0.96) / 0.04));
            }
            out[i] = v;
        }
        return out;
    }

    var AST_TRUE_PAUSE_SAMPLES = 7200; // 0.45s：超过词间停顿才放行整段静音
    var AST_RESUME_GAP_SAMPLES = 1280;  // 短停顿续说：仅保留 80ms 词间间隔
    var AST_ONSET_SAMPLES = 3200;       // 新句弱句首：最多保留 200ms 预滚音频

    function resetContinuousSpeech() {
        V.speechActive = false;
        V.pauseOpen = false;
        V.silenceFrames = [];
        V.silenceSamples = 0;
        V.vadNoiseFloor = 0.0015;
        V.voiceWin = new Float32Array(VOICE_WIN);
        V.voiceWinLen = 0;
        V.voicePeriodicity = 0;
        V.voiceZcr = 1;
    }

    function takeBufferedSilence(keepSamples) {
        var frames = V.silenceFrames || [];
        var out = [];
        if (keepSamples < 0) {
            out = frames.slice();
        } else {
            var left = keepSamples;
            for (var i = frames.length - 1; i >= 0 && left > 0; i--) {
                var f = frames[i];
                if (f.length <= left) {
                    out.unshift(f);
                    left -= f.length;
                } else {
                    out.unshift(f.subarray(f.length - left));
                    left = 0;
                }
            }
        }
        V.silenceFrames = [];
        V.silenceSamples = 0;
        return out;
    }

    // —— 人声判别：周期性与过零率 ——
    // 叹气、呼吸、空调噪声是宽带噪声：过零率高、没有基音周期。
    // 真实人声有明显谐波周期，自相关峰高、过零率低。只靠音量必然误判。

    function updateVoiceWindow(buf, frame) {
        var n = frame.length;
        if (!buf || buf.length !== VOICE_WIN) buf = new Float32Array(VOICE_WIN);
        if (n >= VOICE_WIN) {
            buf.set(frame.subarray(n - VOICE_WIN));
            return VOICE_WIN;
        }
        buf.copyWithin(0, n);
        buf.set(frame, VOICE_WIN - n);
        return n;
    }

    function voiceStats(buf, len) {
        if (!buf || len < 120) return { periodicity: 0, zcr: 1 };
        var i, crossings = 0;
        for (i = 1; i < len; i++) {
            if ((buf[i - 1] < 0) !== (buf[i] < 0)) crossings++;
        }
        var zcr = crossings / len;
        var energy = 0;
        for (i = 0; i < len; i++) energy += buf[i] * buf[i];
        if (energy < 1e-7) return { periodicity: 0, zcr: zcr };
        var minLag = 48;   // 16k / 333Hz
        var maxLag = 240;  // 16k / 66Hz
        if (maxLag > len - 60) maxLag = len - 60;
        var best = 0;
        for (var lag = minLag; lag <= maxLag; lag++) {
            var sum = 0;
            for (i = 0; i + lag < len; i++) sum += buf[i] * buf[i + lag];
            var corr = sum / energy;
            if (corr > best) best = corr;
        }
        return { periodicity: best, zcr: zcr };
    }

    // 第一阶段（短延迟）：先本地缓存静音，很快续说就只留 80ms 间隔。
    function continuousSpeechFrames(frame) {
        if (!frame || !frame.length) return [];
        var rawRms = rmsOf(frame);
        var threshold = Math.min(0.012, Math.max(0.0032, V.vadNoiseFloor * 2));
        var voiced = rawRms >= threshold;
        if (V.pauseOpen) {
            if (voiced) {
                V.pauseOpen = false;
                V.speechActive = true;
            }
            return [voiced ? boostQuietSpeech(frame) : frame];
        }
        if (voiced) {
            var resumed = takeBufferedSilence(V.speechActive
                ? AST_RESUME_GAP_SAMPLES : AST_ONSET_SAMPLES);
            V.speechActive = true;
            // 只在确认是人声后增益，避免把底噪放大成人声、误触发上游 VAD。
            resumed.push(boostQuietSpeech(frame));
            return resumed;
        }
        if (rawRms < 0.0032) {
            V.vadNoiseFloor = V.vadNoiseFloor * 0.98 + rawRms * 0.02;
        }
        V.silenceFrames.push(frame);
        V.silenceSamples += frame.length;
        if (V.silenceSamples < AST_TRUE_PAUSE_SAMPLES) return [];
        var finished = takeBufferedSilence(-1);
        V.speechActive = false;
        V.pauseOpen = true;
        return finished;
    }

    function flushContinuousSpeech() {
        V.speechActive = false;
        V.pauseOpen = false;
        return takeBufferedSilence(-1);
    }

    function duckPlayback(level) {
        // 即使当前 WebView 不支持增益节点，也要记录“已进入压低状态”，
        // 否则每帧都会重复触发检测。
        V.duckOn = true;
        var g = V.playGain;
        if (!g || !V.playCtx) return;
        try {
            var t = V.playCtx.currentTime;
            // level 是相对底增益的比例：底增益已经包含 5.0 的外放补偿，
            // 绝不能再用绝对值 0.12 直接把译文压成蚊子声。
            var target = (Number(V.playBaseGain) || 1) * Math.max(0, Number(level) || 0);
            if (g.gain.setTargetAtTime) {
                g.gain.cancelScheduledValues(t);
                g.gain.setTargetAtTime(target, t, 0.04);
            } else {
                g.gain.value = target;
            }
        } catch (e) {}
    }

    function unduckPlayback() {
        var g = V.playGain;
        V.duckOn = false;
        V.duckProvisional = false;
        V.duckConfirmed = false;
        // 恢复后 1.2 秒内不再压低，避免“压低→回声变小→立刻恢复→再压低”
        // 的来回抽动；真正常说话时人声会持续，不会受这一冷却影响。
        V.duckCooldown = Date.now() + 1200;
        if (!g || !V.playCtx) return;
        try {
            var t = V.playCtx.currentTime;
            var base = Number(V.playBaseGain) || 1;
            if (g.gain.setTargetAtTime) {
                g.gain.cancelScheduledValues(t);
                g.gain.setTargetAtTime(base, t, 0.12);
            } else {
                g.gain.value = base;
            }
        } catch (e) {}
    }

    // 唯一可信的“真的在说话”证据：上游已经识别出原文。
    // 本地能量、过零率与周期性只用于“试探性压低”，不能作为结论；
    // 只有收到 SourceSubtitle 才确认，并把压低状态续到这句话结束。
    function confirmUserSpeech(now) {
        // ★ 不再压低译文（旧值 0.12 会让对方完全听不见）。
        // stable 模式播放期间上行已被硬门控，smart 模式真抢话会直接停播，
        // 两条路径都不需要靠压低译音来防回授；这里只记录“用户在说”。
        V.duckProvisional = false;
        V.duckConfirmed = true;
        V.bargeUntil = now + 900;
    }

    // 连续播报（stable）本来就是“不打断”：播报期间直接不上行，
    // 从源头切断「TTS 外放 → 麦克风 → 再次识别」的回授；播完（含 200ms
    // 尾音）立即恢复。智能抢话（smart）仍走原来的持续人声判定，不静音。
    function uplinkGated(mode, ttsOn, playUntilWall, now) {
        // 只看真实播放结束时间，不看 ttsOn 的 1.2 秒 UI 尾灯：
        // 否则每句播完都会把麦克风多堵 1.2 秒，用户开口就被吞。
        if (mode !== 'stable') return false;
        return (Number(playUntilWall) || 0) + 200 > now;
    }

    function pushBargeFrame(frame) {
        V.bargeBuf.push(new Float32Array(frame));
        V.bargeBufSamples += frame.length;
        // 只留最近 0.5 秒：足够覆盖“确认抢话”所需的 240ms，又不会积压旧回声。
        while (V.bargeBufSamples > 8000 && V.bargeBuf.length) {
            V.bargeBufSamples -= V.bargeBuf[0].length;
            V.bargeBuf.shift();
        }
    }

    function takeBargeBuffer() {
        var out = new Float32Array(V.bargeBufSamples);
        var off = 0;
        for (var i = 0; i < V.bargeBuf.length; i++) {
            out.set(V.bargeBuf[i], off);
            off += V.bargeBuf[i].length;
        }
        V.bargeBuf = [];
        V.bargeBufSamples = 0;
        return out;
    }

    function filterEcho(frame, now) {
        var rms = rmsOf(frame);
        var frameMs = frame.length * 1000 / 16000;
        if (V.echoMode === 'off') {
            V.bargeMs = 0;
            V.echoGateActive = false;
            V.bargeBuf = [];
            V.bargeBufSamples = 0;
            return frame;
        }
        // 抢话确认后的 800ms 隔离窗只拦截上一轮在途 TTS；新一轮上行
        // 立即恢复，旧音频不再进入任何待播队列。
        var muteTts = now < (V.bargeMuteUntil || 0);
        // 200ms 尾音覆盖最后一包的房间混响；不用 ttsOn 的 UI 尾灯做门控。
        var playing = !muteTts && (Number(V.playUntilWall) || 0) + 200 > now;
        if (!playing) {
            V.echoGateActive = false;
            V.bargeMs = 0;
            V.bargeBuf = [];
            V.bargeBufSamples = 0;
            if (rms < 0.025) V.noiseFloor = V.noiseFloor * 0.97 + rms * 0.03;
            if (V.duckOn && now >= V.bargeUntil) unduckPlayback();
            return frame;
        }

        if (V.echoMode === 'stable') {
            // 连续播报（不打断）：播报期直接不上行，从源头切断回授。
            V.bargeMs = 0;
            if (!V.echoGateActive) {
                V.echoGateActive = true;
                // 播报开始前残留的半帧和断句缓冲不能带到播报结束后。
                resetContinuousSpeech();
                V.pend = [];
            }
            return null;
        }

        // 智能抢话：播报期先在本地缓冲、不上行；持续人声达到门槛才真打断。
        // 这样既不会把外放回声送回上游，也不会像硬门控那样吞掉抢话的前几个字。
        if (!V.echoGateActive) {
            V.echoGateActive = true;
            V.bargeBuf = [];
            V.bargeBufSamples = 0;
            V.bargeMs = 0;
            resetContinuousSpeech();
            V.pend = [];
        }
        pushBargeFrame(frame);
        var threshold = Math.max(0.012, V.echoFloor * 1.5, V.noiseFloor * 3);
        threshold = Math.min(0.045, threshold);
        var speechLike = false;
        if (rms >= threshold * 0.5) {
            V.voiceWinLen = updateVoiceWindow(V.voiceWin, frame);
            var stats = voiceStats(V.voiceWin, V.voiceWinLen);
            V.voicePeriodicity = stats.periodicity;
            V.voiceZcr = stats.zcr;
            speechLike = stats.zcr < 0.28 && stats.periodicity >= 0.32;
        }
        if (rms >= threshold && speechLike) {
            V.bargeMs += frameMs;
        } else {
            V.echoFloor = Math.max(0.002,
                V.echoFloor * 0.96 + Math.min(rms, 0.05) * 0.04);
        }
        if (V.bargeMs >= 240 && now >= V.duckCooldown) {
            // 真打断：停播并清空旧音频队列，随后立即补发打断前 0.5 秒
            // 麦克风缓冲，保证新一轮从第一个字开始识别。
            V.bargeMuteUntil = now + 800;
            stopAudio();
            V.bargeMs = 0;
            V.bargeUntil = 0;
            V.echoGateActive = false;
            var merged = takeBargeBuffer();
            var frames = continuousSpeechFrames(merged);
            for (var i = 0; i < frames.length; i++) emitAudioFrame(frames[i]);
        }
        return null;
    }

    function setStatus(text, cls) {
        if (cls === 'err' && window.dscLocalizeError) text = window.dscLocalizeError(text);
        var n = $('dscAstStatus');
        if (n) {
            n.textContent = text || '';
            n.className = 'dsc-ast-status' + (cls ? ' ' + cls : '');
        }
    }

    // ------------------------------------------------------------
    // 浏览器原生画中画：同传没有视频元素，用 canvas 状态卡承载
    //   · 画中画里实时显示原文/译文的最后一行
    //   · 切后台时悬浮窗仍是活动媒体窗口，降低 WebView 被冻结的概率
    // ------------------------------------------------------------
    function astLastLine(text) {
        var arr = String(text == null ? '' : text).split(/\n/);
        for (var i = arr.length - 1; i >= 0; i--) {
            var s = String(arr[i] || '').replace(/\s+/g, ' ').trim();
            if (s) return s;
        }
        return '';
    }

    function astPipStatus() {
        var n = $('dscAstStatus');
        var s = n ? String(n.textContent || '').trim() : '';
        return s || T('同传进行中');
    }

    function astPipLines() {
        var out = [];
        // 必须把“当前正在说的这一行”也算进去：V.srcHist/V.tgtHist 只保存
        // 已经收行的句子，最新一句仍在 V.srcText/V.tgtText 里。旧实现只看
        // history，画中画就会永远慢一句，用户已经听到 hello，悬浮窗还停在
        // 上一句翻译。
        var src = astLastLine(String(V.srcHist || '') + String(V.srcText || ''));
        var tgt = astLastLine(String(V.tgtHist || '') + String(V.tgtText || ''));
        if (src) out.push(T('原文') + '：' + src);
        if (tgt) out.push(T('译文') + '：' + tgt);
        return out;
    }

    function updateAstPipUi(on) {
        var b = $('dscAstPip');
        if (!b) return;
        b.classList.toggle('on', !!on);
        b.title = on ? T('退出画中画') : T('画中画');
        b.setAttribute('aria-label', b.title);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.textContent = (on ? '⤡ ' : '⧉ ') + (on ? T('退出画中画') : T('画中画'));
    }

    function astPipOpts() {
        return {
            title: T('豆包同声传译'),
            badge: T('同声传译画中画'),
            status: astPipStatus,
            lines: astPipLines,
            elapsed: function () {
                if (!V.startedAt) return 0;
                return Math.max(0, Math.floor((Date.now() - V.startedAt) / 1000));
            },
            mode: 'audio',
            accent: '#22d3ee',
            onState: updateAstPipUi
        };
    }

    function toggleAstPip() {
        if (!V.active) {
            setStatus(T('请先开始同传'), 'busy');
            return;
        }
        if (!window.KewePip) {
            setStatus(T('当前浏览器不支持画中画'), 'err');
            return;
        }
        if (!KewePip.supported()) {
            setStatus(T('画中画不可用：{0}', KewePip.reason()), 'err');
            return;
        }
        if (KewePip.isActive('ast')) {
            KewePip.close('ast');
            return;
        }
        KewePip.open('ast', astPipOpts()).then(function (r) {
            if (r && r.ok) {
                if (!r.already) setStatus(T('画中画已开启，切到后台仍会保留媒体窗口'), 'ok');
            } else {
                setStatus(T('画中画不可用：{0}', (r && r.error) || ''), 'err');
            }
        }).catch(function (e) {
            setStatus(T('画中画不可用：{0}', (e && e.message) || e), 'err');
        });
    }

    function usageText() {
        var parts = [];
        if (V.ttsOn) parts.push(T('译文播报中…'));
        if (V.billingMs > 0) {
            // 先交给 I18N 占位符替换；万一 I18N 还没加载完，自己再兜一层。
            var sec = (V.billingMs / 1000).toFixed(1);
            var line = T('本次计费 {0} 秒', sec);
            parts.push(line.indexOf('{0}') >= 0 ? line.replace('{0}', sec) : line);
        }
        return parts.join(' · ');
    }

    function renderUsage() {
        var n = $('dscAstUsage');
        if (n) n.textContent = usageText();
    }

    // 计费时长只增不减：上游可能累计上报，取 max 不会重复累加。
    function noteUsage(ms) {
        ms = Number(ms) || 0;
        if (ms > V.billingMs) V.billingMs = ms;
        renderUsage();
    }

    function noteTts(event) {
        if (event === 350) {
            // 350 = 本句 TTS 开始；连续说话时会紧接着来下一句，先点亮。
            if (V.ttsTimer) { clearTimeout(V.ttsTimer); V.ttsTimer = null; }
            V.ttsOn = true;
            // ★ 句边界：响度按句重定。连续播报时音频块首尾相接、播放永不空闲，
            //   只靠 idle 判定会让整场合一直沿用第一句的增益。
            V.sentActive = false;
            V.sentPeak = 0;
        } else if (event === 351) {
            // 351 = 本句合成结束，但播放还有尾音：留 1.2s 再灭，避免句间闪烁。
            if (V.ttsTimer) clearTimeout(V.ttsTimer);
            V.ttsTimer = setTimeout(function () {
                V.ttsTimer = null;
                V.ttsOn = false;
                renderUsage();
            }, 1200);
        } else if (event === 359) {
            // 359 = 整场 TTS 结束，立即熄灭。
            if (V.ttsTimer) { clearTimeout(V.ttsTimer); V.ttsTimer = null; }
            V.ttsOn = false;
        }
        renderUsage();
    }

    // 字幕更新时，只把 .dsc-ast-text 自己滚到底还不够：
    // 手机端整张弹窗卡片也在滚动，译文框常常位于表单/播报状态下方，
    // 用户看到的是卡片上半部分，最新一行其实在可视区外。
    // 这里把对应字幕框滚进卡片可视区底部，页面才会跟着最新译文下移。
    function subtitleScrollDelta(boxRect, cardRect, margin) {
        var m = Number(margin) || 8;
        if (!boxRect || !cardRect) return 0;
        if (boxRect.bottom > cardRect.bottom - m) {
            return boxRect.bottom - cardRect.bottom + m;
        }
        if (boxRect.top < cardRect.top + m) {
            return boxRect.top - cardRect.top - m;
        }
        return 0;
    }

    function pinSubtitle(textEl) {
        if (!V.active || !textEl) return;
        var ov = $('dscAstOverlay');
        var card = ov && ov.querySelector ? ov.querySelector('.dsc-ast-card') : null;
        var box = textEl.parentNode;
        if (!card || !box ||
            !card.getBoundingClientRect || !box.getBoundingClientRect) return;
        var apply = function () {
            // 先保证字幕框内部停在最后一行。
            textEl.scrollTop = textEl.scrollHeight;
            var delta = subtitleScrollDelta(
                box.getBoundingClientRect(),
                card.getBoundingClientRect(),
                8
            );
            if (delta) card.scrollTop += delta;
        };
        apply();
        // 文本刚写入时布局可能还没完成，下一帧再校正一次。
        var raf = window.requestAnimationFrame;
        if (typeof raf === 'function') raf(apply);
    }

    // 渲染前做最后一道“快照归一化”：历史行里连续重复的整行、
    // 或当前行只是历史最后一行的重复尾句，都不再进入 DOM。
    // 这里只影响显示，不销毁原始状态，避免把还在流式增长的内容提前清掉。
    function visibleSubtitle(kind) {
        var hist = kind === 'source' ? V.srcHist : V.tgtHist;
        var cur = kind === 'source' ? V.srcText : V.tgtText;
        var parts = String(hist || '').split('\n');
        var out = [];
        // ★ 2026-12-06 同文去重：上游重发的 final 常被别的行隔开，只比相邻行会漏。
        // ★ 2026-12-07 改成“近邻窗口”（最近 4 行）：上游重发通常只隔一两行，
        //   而用户隔一会儿真的又说了一遍同样的话（“好的。”）必须照常上屏，
        //   否则又变成“语音读两遍、字幕只有一遍”的反向割裂。
        var recent = [];
        var seenRecent = function (k) {
            if (!k || k.length < 2) return false;
            for (var j = 0; j < recent.length; j++) if (recent[j] === k) return true;
            return false;
        };
        var remember = function (k) {
            if (!k || k.length < 2) return;
            recent.push(k);
            if (recent.length > 4) recent.shift();
        };
        for (var i = 0; i < parts.length; i++) {
            var line = parts[i].trim();
            if (!line) continue;
            var nk = normSub(line);
            if (seenRecent(nk)) continue;
            if (!out.length) {
                remember(nk);
                out.push(line);
                continue;
            }
            var prev = out[out.length - 1];
            if (normSub(prev) === normSub(line)) continue;
            if (isSentenceSuffixDuplicate(prev, line)) {
                var tightened = tightenSuffix(prev, line);
                out[out.length - 1] = tightened;
                remember(normSub(tightened));
                continue;
            }
            remember(nk);
            out.push(line);
        }
        var shownCur = String(cur || '');
        if (out.length && shownCur.trim()) {
            var last = out[out.length - 1];
            var lastRec = kind === 'source' ? V.srcLast : V.tgtLast;
            var lastEnd = lastRec && Number.isFinite(lastRec.end) ? lastRec.end : undefined;
            var curStart = kind === 'source' ? V.srcSegStart : V.tgtSegStart;
            if (normSub(last) === normSub(shownCur)) {
                shownCur = '';
            } else if (isSentenceSuffixDuplicate(last, shownCur, curStart, lastEnd)) {
                out[out.length - 1] = tightenSuffix(last, shownCur);
                shownCur = '';
            }
        }
        return (out.length ? out.join('\n') + '\n' : '') + shownCur;
    }

    function renderText(kind) {
        var content = visibleSubtitle(kind);
        var n = $(kind === 'source' ? 'dscAstSrcText' : 'dscAstTgtText');
        if (n) {
            // 同一个快照不重复写 DOM：textContent 是覆盖式写入，
            // 重复写不会叠字，但会打断滚动/无谓刷新。
            if (n.textContent !== content) {
                n.textContent = content;
                n.scrollTop = n.scrollHeight;
                pinSubtitle(n);
            }
        }
        // 画中画有自己的 260ms 定时器，但部分手机浏览器切后台后会把定时器
        // 冻结到 1 秒一次；字幕一到就立即重绘，保证悬浮窗不会停在上一句。
        try {
            if (window.KewePip) KewePip.refresh('ast');
        } catch (ePip) {}
    }

    // 归一化：忽略大小写、空白（含全角空格/零宽字符）、标点与连字符。
    // “loop hole” 与 “loophole” 归一化后完全相同，属于同一句的两个版本。
    function normSub(s) {
        return String(s || '').toLowerCase()
            .replace(/[\s\u00a0\u200b\u200c\u200d\u3000]+/g, '')
            .replace(/[.,!?;:'"“”‘’()\[\]{}<>，。！？；：、…—–\-_/\\|]/g, '');
    }

    // 产品名纠错：上游 ASR 对“同声传译”的声母/同音词极易识别成
    // “同传传译”，表现为字幕少一个“声”字但音频仍在播。
    // 这是确定性词表修复，只处理已知产品名，不改写用户其它文本。
    function repairAstText(kind, text) {
        var s = String(text || '');
        if (kind !== 'source') return s;
        return s
            .replace(/同传[\s\u00a0\u200b·\-]*传译/g, '同声传译');
    }

    // 同一字母序列的两个版本，空格更少的更可能是正确拼写（loop hole → loophole）。
    function preferTighter(cur, text) {
        var a = String(cur).replace(/\s+/g, '');
        var b = String(text).replace(/\s+/g, '');
        if (a.toLowerCase() !== b.toLowerCase()) return text;
        var ca = (String(cur).match(/\s/g) || []).length;
        var cb = (String(text).match(/\s/g) || []).length;
        return cb <= ca ? text : cur;
    }

    function isSubsequence(shortS, longS) {
        var i = 0;
        for (var j = 0; j < longS.length && i < shortS.length; j++) {
            if (longS.charAt(j) === shortS.charAt(i)) i++;
        }
        return i === shortS.length;
    }

    // 一句话被上游切成“前半句 + 后半句”后，后半句又作为新段重复发一次：
    // 当前行已经是“麦克风。小米之家。”，新段又是“小米之家。”。
    // 真机还出现过没有句末标点的中文（“豆包你好，同传译大模型语言” →
    // “大模型语言”），以及英文只是空格/断词被修订（“Sim ult aneous
    // interpretation” → “Simultaneous interpretation”）。这两种都必须
    // 按归一化后的后缀判重，不能只比较字面后缀。
    // 判重仍设门槛：中文至少 3 字、英文至少 8 个字符且优先多词；
    // 有 startTime/上一段 finalEnd 时，只接受 1.6 秒内到达的片段，
    // 避免把用户隔了很久真的重复说的话吞掉。
    // 行尾是否是“被空格拆开的同一个词”的上游断词版。
    // 例：cur 结尾 “Trans lator”、text 为 “Translator”，归一化后相等，
    // 但字面永远对不上 literal、长度也只有一个词。只从行尾往前凑够归一化
    // 长度，且凑出来的片段必须真的含空格断点，所以 “Hello” 这类独立新词
    // 不会被误判成上一句的尾巴。
    function isSplitWordTail(cur, text) {
        var c = String(cur || '').replace(/\s+$/, '');
        var t = String(text || '').trim();
        if (!c || !t || /\s/.test(t)) return false;
        var nt = normSub(t);
        if (!nt || nt.length < 3) return false;
        if (c.length <= t.length) return false;
        var tail = '';
        for (var i = c.length - 1; i >= 0 && normSub(tail).length < nt.length; i--) {
            tail = c.charAt(i) + tail;
        }
        if (normSub(tail) !== nt) return false;
        return /\s/.test(tail);
    }

    function isSentenceSuffixDuplicate(cur, text, startTime, cutAt) {
        var c = String(cur || '').trim();
        var t = String(text || '').trim();
        if (!c || !t || c.length <= t.length) return false;
        var nc = normSub(c);
        var nt = normSub(t);
        if (!nc || !nt || nc.length <= nt.length) return false;
        if (nc.slice(-nt.length) !== nt) return false;
        var cjk = /[\u3400-\u9fff]/.test(t);
        var literal = c.slice(-t.length) === t;
        // ★ 2026-12-06 断词修订：上游把同一个英文词从中间断开又重发
        //   （Trans lator → Translator），归一化后同词、字面永远对不上
        //   literal、长度也常常只有一个词。这类必须并回上一行，
        //   否则屏幕上就是“语音读一遍、译文显示两行”。
        var splitWord = !cjk && isSplitWordTail(c, t);
        // 中文 2 字（“你好”）、英文短词（“Translator”）都可能是一句的尾巴；
        // 门槛只用来挡单个字符这种无意义碎片。
        if (nt.length < (cjk ? 2 : 4)) return false;
        // 英文只靠归一化后缀时，必须是断词修订或带空格的多词短语；
        // 单个完整单词容易与上一行尾部碰巧相同（Hello, Doubao. → Doubao.）。
        if (!cjk && !literal && !splitWord && !/\s/.test(t)) return false;
        // 上一行太长、待判片段又只是它很长一段尾巴时，优先当新句；
        // 真机这类重复通常只重复句尾的一小段。断词修订不受此限。
        if (!cjk && !splitWord && nc.length - nt.length > 24) return false;
        // ★ 2026-12-07：只有归一化后缀相同、字面却不相同的片段，如果它自己
        //   以句末标点收尾、上一行也已经以句末标点收尾，那就是两句各自完整的
        //   句子，不是同一句的断词修订（Hello, Doubao. → 用户独立说 Dou bao.）。
        //   这种情况必须另起一行，绝不能被“尾部修订”吞进上一行。
        var endsStop = function (x) { return /[.!?。！？]["'”’）)\]]*\s*$/.test(String(x).trim()); };
        if (!literal && endsStop(t) && endsStop(c)) return false;
        if (literal) {
            var before = c.slice(0, c.length - t.length);
            if (/[.!?。！？]["'”’）)\]]*\s*$/.test(before)) return true;
        }
        if (Number.isFinite(startTime) && Number.isFinite(cutAt)) {
            var gap = startTime - cutAt;
            // ★ 2026-12-06 负向不设限：同一句的多个 final 会重发“早于上一行
            //   结束时间”的分句起点（gap 可达 -数秒），那不是新句，必须按重复
            //   拦下。正向仍只认 1.6 秒内，隔久了才是用户真的重复说同一句。
            if (gap < -10000 || gap > 1600) return false;
        }
        return true;
    }

    // 把同一句的“较干净修订版”替换进原行，而不是丢掉修订、继续保留
    // “Sim ult aneous interpretation”这种上游断词版。
    // 只替换归一化后完全相同的尾部，找不到就原样返回。
    function tightenSuffix(cur, text) {
        var c = String(cur || '');
        var t = String(text || '').trim();
        if (!c || !t) return c;
        var nt = normSub(t);
        if (!nt) return c;
        for (var len = t.length; len <= c.length; len++) {
            var tail = c.slice(c.length - len);
            if (normSub(tail) !== nt) continue;
            var kept = c.slice(0, c.length - len);
            if (kept && /[A-Za-z0-9]$/.test(kept) && /^[A-Za-z0-9]/.test(t)) kept += ' ';
            return kept + t;
        }
        return c;
    }

    // 上游会对同一句先给初稿、再给修订稿（拼写/断词/个别字调整），
    // 而且只合成一次语音。若按字面拼接就会显示两遍、听起来只有一遍。
    // 这里按“同一句修订”处理，绝不把修订版拼成新的一句。
    function commonPrefixLen(a, b) {
        var n = Math.min(a.length, b.length);
        var i = 0;
        while (i < n && a.charAt(i) === b.charAt(i)) i++;
        return i;
    }

    function sameSentenceRevision(cur, text, allowTail) {
        var nc = normSub(cur);
        var nt = normSub(text);
        if (!nc || !nt) return '';
        if (nc === nt) return preferTighter(cur, text);
        // 同一句的完整快照：前半段完全相同、后半段被细化/纠错。
        // 真机复现“Enderman. Dragon. erm ite. Endermite.”就是这一种：
        // 旧逻辑只判严格前缀，错切后的尾词对不上，于是又追加了一遍。
        var cp = commonPrefixLen(nc, nt);
        // 必须占到“较长一版”的一半以上，否则 “Endermite.” 和
        // “Enderman…erm ite.” 只共用一个 enderm 词根也会被误判。
        if (cp >= 6 && cp >= Math.max(nc.length, nt.length) * 0.5) {
            return nt.length >= nc.length ? text : cur;
        }
        if (allowTail !== false && nt.indexOf(nc) === 0) return text;
        if (allowTail !== false && nc.indexOf(nt) === 0) return cur;
        // 后缀/子序列只适合同一段音频的“缩句修订”。
        // 不同 startTime 的新句子绝不能因为碰巧是上一行结尾（如
        // “Hello, Doubao.” 之后的独立一句 “Dou bao.”）而被吞掉。
        if (allowTail !== false) {
            if (nt.slice(-nc.length) === nc) return text;
            if (nc.slice(-nt.length) === nt) return cur;
            // 只差几个虚词/量词的修订：较短的是较长的子序列，且差距很小。
            if (Math.min(nc.length, nt.length) >= 4) {
                if (isSubsequence(nt, nc) && nc.length - nt.length <= 4) return cur;
                if (isSubsequence(nc, nt) && nt.length - nc.length <= 4) return text;
            }
        }
        return '';
    }

    function editDistance(a, b) {
        var n = a.length;
        var m = b.length;
        if (!n) return m;
        if (!m) return n;
        var prev = new Array(m + 1);
        var cur = new Array(m + 1);
        for (var j = 0; j <= m; j++) prev[j] = j;
        for (var i = 1; i <= n; i++) {
            cur[0] = i;
            for (var k = 1; k <= m; k++) {
                var cost = a.charAt(i - 1) === b.charAt(k - 1) ? 0 : 1;
                cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + cost);
            }
            var tmp = prev;
            prev = cur;
            cur = tmp;
        }
        return prev[m];
    }

    // 行尾是否已经有一份“同一句的旧译法/错切版本”。
    // 真机案例：先出 “Enderman. Dragon. erm ite.”，再出 “Endermite.”，
    // 严格前缀/后缀都对不上，但编辑距离只有 3，属于同一句的重译。
    function similarTailLength(line, text) {
        var nt = normSub(text);
        if (nt.length < 4) return 0;
        var maxLen = Math.min(line.length, 160);
        // 从最短的后缀开始找：只要“够像”就停。从长往短找会把
        // “Enderman. Dragon. erm ite.” 误砍成 “Enderman. Dra”。
        for (var len = 3; len <= maxLen; len++) {
            var norm = normSub(line.slice(line.length - len));
            if (norm.length < nt.length * 0.6) continue;
            if (norm.length > nt.length * 1.5) continue;
            var d = editDistance(norm, nt);
            if (d / Math.max(norm.length, nt.length) <= 0.34) return len;
        }
        return 0;
    }

    function mergeText(cur, text, allowTail) {
        cur = String(cur || '');
        text = String(text || '');
        if (!text) return cur;
        if (!cur) return text;
        if (text === cur) return text;
        var revised = sameSentenceRevision(cur, text, allowTail);
        if (revised !== '') return revised;
        // 行尾已有同一句的旧版本（错切/重译）：替换掉，不再追加第二遍。
        // allowTail === false 表示这是不同 startTime 的新句子，不能因为
        // 新句碰巧是上一句的结尾就被当成“尾部修订”吞掉。
        var sim = allowTail === false ? 0 : similarTailLength(cur, text);
        if (sim > 0) {
            var kept = cur.slice(0, cur.length - sim);
            // 别把英文词粘在一起：被替换的尾巴前面是字母/数字时补一个空格。
            if (kept && /[A-Za-z0-9]$/.test(kept) && /^[A-Za-z0-9]/.test(text)) kept += ' ';
            return kept + text;
        }
        // 官方字幕既有“整句替换”（累计式），也有“增量追加”（差分式），两种都兼容。
        // 累计式：新文本以旧文本开头 → 整体替换。
        if (text.indexOf(cur) === 0) return text;
        // 旧重发：旧文本以新文本开头 → 保持不变。不同 startTime 的新句
        // 不能走这条（“Hello, Doubao.” 之后独立说 “Hello” 会被吞掉）。
        if (allowTail !== false && cur.indexOf(text) === 0) return cur;
        // 差分重叠：新文本开头与旧文本结尾重复（同一段被切成两个半句送来）→ 去重追加。
        var maxK = Math.min(cur.length, text.length, 64);
        for (var k = maxK; k > 0; k--) {
            if (cur.slice(cur.length - k) === text.slice(0, k)) {
                return cur + text.slice(k);
            }
        }
        // 同一句的多个重译版本陆续送达时，旧逻辑会一份份追加，屏幕上就成了
        // “Is there a display error?  error? Is there an error?.”。
        // 已经完整上屏过的整句不再追加第二遍；用户真的重复说同一句，
        // 由 appendText 按音频时间戳推进判定换行，不走这里。
        var ncur = normSub(cur);
        var ntx = normSub(text);
        // ★ 2026-12-04：上游对同一句会发多个 final 修订版，字面常常一模一样。
        // 无论结尾时间戳怎么变，同一句只留一条，绝不追加第二遍。
        if (ncur && ntx && ncur === ntx) return cur;
        // 整句级的重复（占当前行六成以上且已出现过）不再追加；
        // 短片段（“好呀。”“'s wrong?”）仍然追加，避免把真实说出的话吞掉。
        if (allowTail !== false && ntx.length >= 2 && ncur.indexOf(ntx) >= 0 &&
            ntx.length >= ncur.length * 0.6) return cur;
        // 累计式增长：新文本以当前行开头，是更完整的一版，整行替换。
        if (ncur.length >= 2 && ntx.indexOf(ncur) === 0) return text;
        // 两个独立英文字片段合并时必须补空格；中文、标点不需要。
        // 撇号开头的英文片段（'s wrong?）也要补空格，否则会粘成 on?'s wrong?
        if (/[A-Za-z0-9][.!?]?$/.test(cur) && /^[A-Za-z0-9']/.test(text)) {
            return cur + ' ' + text;
        }
        return cur + text;
    }

    function pushHistory(kind, text, allowRepeat, startTime, endTime) {
        text = repairAstText(kind, String(text || '')).trim();
        if (!text) return;
        var hist = kind === 'source' ? V.srcHist : V.tgtHist;
        var last = kind === 'source' ? V.srcLast : V.tgtLast;
        var lastStart = last && Number.isFinite(last.start) ? last.start : NaN;
        var lastEnd = last && Number.isFinite(last.end) && last.end > 0 ? last.end : lastStart;
        var sameSeg = !(Number.isFinite(startTime) && Number.isFinite(lastStart)) ||
            Math.abs(startTime - lastStart) <= 40;
        // 同一句的修订稿（字面不同、归一化后只差断词/个别虚词）已经上屏：
        // 替换最后一行，不能新增一行造成“文字两遍、语音一遍”。
        // 完全相同的原文仍允许重复，那是用户真的说了两遍。
        var exactRepeat = !!(last && String(last.text || '').trim() === text);
        // 归一化尾句重复：英文只差空格/断词、中文没有句末标点也算。
        // 当前行是上一行完整尾句时直接丢弃，不能等到 flush 后多出一行。
        if (last && last.text && last.text !== text &&
            isSentenceSuffixDuplicate(last.text, text, startTime, lastEnd)) return;
        var revised = (last && last.text && last.text !== text && !(allowRepeat && exactRepeat))
            ? sameSentenceRevision(last.text, text, sameSeg) : '';
        if (revised !== '') {
            var body = hist.endsWith('\n') ? hist.slice(0, -1) : hist;
            var idx = body.lastIndexOf('\n');
            hist = (idx >= 0 ? body.slice(0, idx + 1) : '') + revised + '\n';
            var nn = normSub(revised);
            var keepStart = lastStart;
            if (kind === 'source') {
                V.srcHist = hist;
                V.srcLast = { text: revised, norm: nn, start: keepStart, end: lastEnd };
            } else {
                V.tgtHist = hist;
                V.tgtLast = { text: revised, norm: nn, start: keepStart, end: lastEnd };
            }
            return;
        }
        // 防止 652/655 与中间态重复写入同一句；真实重复由 allowRepeat 放行。
        if (!allowRepeat && hist.endsWith(text + '\n')) return;
        hist += text + '\n';
        var tn = normSub(text);
        var lineStart = Number.isFinite(startTime) ? startTime : lastStart;
        var lineEnd = Number.isFinite(endTime) && endTime > 0 ? endTime : lineStart;
        if (kind === 'source') {
            V.srcHist = hist;
            V.srcLast = { text: text, norm: tn, start: lineStart, end: lineEnd };
        } else {
            V.tgtHist = hist;
            V.tgtLast = { text: text, norm: tn, start: lineStart, end: lineEnd };
        }
    }


    function histLines(kind) {
        var h = kind === 'source' ? V.srcHist : V.tgtHist;
        if (!h) return 0;
        var parts = h.split('\n'), n = 0;
        for (var i = 0; i < parts.length; i++) if (parts[i].trim()) n++;
        return n;
    }

    function flushCurrent(kind) {
        var cur = kind === 'source' ? V.srcText : V.tgtText;
        var armed = kind === 'source' ? V.srcRepeatArmed : V.tgtRepeatArmed;
        if (kind === 'source') {
            V.srcPendingNew = false;
            V.srcRepeatArmed = false;
        } else {
            V.tgtPendingNew = false;
            V.tgtRepeatArmed = false;
        }
        // ★ 2026-12-06：删除“译文行数不能超过原文”的强制合并。
        // 旧逻辑在译文行数追平原文字数后，会把下一句全新译文并进上一行；
        // 一旦 mergeText 把它误判成尾部修订，就会出现“语音已经读了新一句，
        // 字幕还停在上一句”的严重滞后。译文和原文各自按 startTime 分行，
        // 允许短暂行数不一致，绝不吞掉新句。
        if (cur && cur.trim()) {
            var lineStart = kind === 'source' ? V.srcSegStart : V.tgtSegStart;
            var lineEnd = kind === 'source' ? V.srcEndTime : V.tgtEndTime;
            pushHistory(kind, cur, armed, lineStart, lineEnd);
        }
        if (kind === 'source') {
            V.srcText = '';
            V.srcEndTime = -1;
            V.srcFinalAt = 0;
            V.srcSegStart = NaN;
        } else {
            V.tgtText = '';
            V.tgtEndTime = -1;
            V.tgtFinalAt = 0;
            V.tgtSegStart = NaN;
        }
        renderText(kind);
    }

    function markLineFinal(kind, endTime) {
        if (kind === 'source') {
            V.srcEndTime = Number.isFinite(endTime) ? endTime : -1;
            V.srcFinalEnd = V.srcEndTime;
            V.srcFinalAt = Date.now();
        } else {
            V.tgtEndTime = Number.isFinite(endTime) ? endTime : -1;
            V.tgtFinalEnd = V.tgtEndTime;
            V.tgtFinalAt = Date.now();
        }
    }

    function appendToLastLine(kind, text, startTime, isFinal, endTime) {
        var hist = kind === 'source' ? V.srcHist : V.tgtHist;
        var last = kind === 'source' ? V.srcLast : V.tgtLast;
        if (!hist || !last || !last.text) return false;
        // 已收行后迟到的重复尾句（同一句被上游拆成多段 final）：
        // 无论 startTime 是否变化，都不能在下面再起一行。
        var cutAt = kind === 'source' ? V.srcFinalEnd : V.tgtFinalEnd;
        // ★ 2026-12-07：已收行的最后一行与新片段归一化后完全相同，就是同一句
        //   被上游又发了一遍（分句边界被切成两片、后一片与上一行末尾一致）。
        //   直接并回最后一行，绝不能在下一行再显示一遍同样的内容。
        if (normSub(last.text) === normSub(text)) {
            if (isFinal) markLineFinal(kind, endTime);
            renderText(kind);
            return true;
        }
        if (isSentenceSuffixDuplicate(last.text, text, startTime, cutAt)) {
            if (isFinal) markLineFinal(kind, endTime);
            renderText(kind);
            return true;
        }
        // ★ 2026-12-07：整场时间戳都是 0（上游没给 start_time）时没法判断
        //   “这是同一句的迟到分片”，一律按新句处理，否则每句都并回最后一行。
        if (!Number.isFinite(startTime) || !Number.isFinite(last.start)) return false;
        if (startTime === 0 && last.start === 0) return false;
        if (Math.abs(startTime - last.start) > 40) return false;
        // 上一句已经收行后，又迟到一个同 startTime 的碎片：
        // 必须并回最后一行，不能另起一行让译文比原文多一截。
        var body = hist.endsWith('\n') ? hist.slice(0, -1) : hist;
        var idx = body.lastIndexOf('\n');
        var head = idx >= 0 ? body.slice(0, idx + 1) : '';
        var prev = idx >= 0 ? body.slice(idx + 1) : body;
        var merged = mergeText(prev, text, true);
        if (kind === 'source') {
            V.srcHist = head + merged + '\n';
            V.srcText = '';
            V.srcLast = { text: merged, norm: normSub(merged), start: last.start };
            V.srcSegStart = last.start;
        } else {
            V.tgtHist = head + merged + '\n';
            V.tgtText = '';
            V.tgtLast = { text: merged, norm: normSub(merged), start: last.start };
            V.tgtSegStart = last.start;
        }
        if (isFinal) markLineFinal(kind, endTime);
        renderText(kind);
        return true;
    }

    function appendText(kind, text, isFinal, endTime, startTime) {
        text = repairAstText(kind, text);
        if (!text) {
            // End 不带正文时也只标记分片结束，不立刻换行；下一片到来时再
            // 根据音频时间戳判断它是同一句还是新的一句。
            if (isFinal) markLineFinal(kind, endTime);
            return;
        }
        var cur = kind === 'source' ? V.srcText : V.tgtText;
        // ★ 2026-12-04 硬保障：同一句只留一条。
        // 上游对同一句会基于同一段音频反复发 final（重译），字面往往一模一样。
        // 不管走 pendingNew、sameSeg 还是 mergeText 哪条路径，只要这一版的
        // 归一化文本与当前行相同，就只更新收尾时间，绝不追加、绝不换行。
        // 真机截图“只说一句却出现两行”就是这条路径缺失造成的。
        var sameText = normSub(cur);
        var incomingText = normSub(text);
        if (sameText && incomingText && sameText === incomingText) {
            if (kind === 'source') {
                V.srcText = text;
                V.srcPendingNew = false;
            } else {
                V.tgtText = text;
                V.tgtPendingNew = false;
            }
            if (isFinal) markLineFinal(kind, endTime);
            renderText(kind);
            return;
        }
        var pendingNew = kind === 'source' ? V.srcPendingNew : V.tgtPendingNew;
        if (pendingNew) {
            var cutAt = kind === 'source' ? V.srcFinalEnd : V.tgtFinalEnd;
            // ★ 2026-12-06：一句话被上游重复拆出“后半句”时，新段文本
            // 往往是当前行的完整尾句（麦克风。小米之家。→ 小米之家。）。
            // 这不是用户新说的一句，不能先收行再另起一行；保留当前行。
            if (cur && cur.trim() && isSentenceSuffixDuplicate(cur, text, startTime, cutAt)) {
                // 重复片段可能正好是更干净的修订版（去掉断词空格）；
                // 用它替换当前行尾部，不能为了去重把修订版丢掉。
                var tightened = tightenSuffix(cur, text);
                if (kind === 'source') V.srcText = tightened; else V.tgtText = tightened;
                if (kind === 'source') V.srcPendingNew = false; else V.tgtPendingNew = false;
                if (isFinal) markLineFinal(kind, endTime);
                renderText(kind);
                return;
            }
            if (kind === 'source') V.srcPendingNew = false; else V.tgtPendingNew = false;
            if (cur && cur.trim()) {
                var lineStart0 = kind === 'source' ? V.srcSegStart : V.tgtSegStart;
                // startTime 与当前行一致才是同句修订；不同 startTime 是上游
                // 明确开始的新句，不能再用“后缀/子序列”规则把新句吞掉。
                // ★ 2026-12-07：时间戳不可用（缺失，或整场都是 0）时，绝不能默认
                //   “这就是同一句”。旧写法在这种情况下直接放行后缀/子序列规则，
                //   于是每一句新话都被当成上一句的修订吞掉，屏幕上一行越滚越长。
                var hasClock0 = Number.isFinite(startTime) && Number.isFinite(lineStart0) &&
                    !(startTime === 0 && lineStart0 === 0);
                var sameSegBeforeFlush = hasClock0 ? Math.abs(startTime - lineStart0) <= 40 : false;
                var rev = sameSentenceRevision(cur, text, sameSegBeforeFlush);
                // 字面完全相同 + 已经判定是新的一段（间隔 >1.4s）：
                // 这是用户真的又说了同一句，必须落成两行，不能被当成修订覆盖。
                // 只差空格/连字符的修订（loop hole → loophole）字面不同，仍然合并。
                var exactRepeat = String(cur).trim() === String(text).trim();
                if (rev !== '' && !exactRepeat) {
                    // 上游晚到的修订版：覆盖当前行，绝不能先换行再显示第二遍。
                    if (kind === 'source') V.srcText = rev; else V.tgtText = rev;
                    if (isFinal) markLineFinal(kind, endTime);
                    renderText(kind);
                    return;
                }
                // ★ 2026-12-07 根治“说好几句却只有一行”：旧规则只要上一行没有
                //   句末标点、下一片在 300ms 内到达，就整段并回上一行。客户端短
                //   停顿桥接会把 0.6 秒内的停顿压成 80ms，于是每一句都满足条件，
                //   原文和译文被永久粘成一行（真机：豆包 / 大模型 / 大语言模型 /
                //   你好 全被拼进同一行）。新口径是「有停顿就分行」：
                //   · 两片之间音频完全连续（< 60ms）= 服务端在连续语音里硬切一刀，
                //     并回上一行；
                //   · 只要有停顿（含被桥接的 80ms）= 用户说完了这一句，另起一行；
                //   · 英文额外要求片段以小写/续接标点开头、上一行停在未收句状态。
                var nextHead = String(text).trim().charAt(0);
                var openTail = /[，、：；,;:（(—\-]$/.test(String(cur).trim());
                var contHead = /^[a-z]/.test(nextHead) || /^[，、,;:）)]/.test(nextHead);
                var onlyAscii = !/[\u3400-\u9fff]/.test(String(cur) + String(text));
                // 时间戳不可用（缺失 / 整场为 0）时不能算“音频连续”，
                // 否则每一句都会被当成硬切碎片拼进上一行。
                var clockOk = Number.isFinite(startTime) && Number.isFinite(cutAt) &&
                    cutAt >= 0 && !(startTime === 0 && cutAt === 0);
                var contGap = clockOk ? startTime - cutAt : NaN;
                var glued = Number.isFinite(contGap) && contGap >= -20 && contGap < 60 &&
                    !/[.!?。！？]\s*$/.test(String(cur).trim()) &&
                    (onlyAscii ? (openTail && contHead) : true);
                if (glued && rev === '') {
                    var gfull = mergeText(cur, text, sameSegBeforeFlush);
                    if (kind === 'source') V.srcText = gfull; else V.tgtText = gfull;
                    if (isFinal) markLineFinal(kind, endTime);
                    renderText(kind);
                    return;
                }
                flushCurrent(kind);
                cur = ''; // 已收进历史，新句从空行开始，绝不能拼到上一句后面
                // 这一行是用户重复说的同一句：下一次收行允许与上一行字面相同。
                if (exactRepeat) {
                    if (kind === 'source') V.srcRepeatArmed = true;
                    else V.tgtRepeatArmed = true;
                }
            }
        }
        // ★ 2026-12-06：当前行为空时，若这个片段的 startTime 与刚刚收行的
        // 最后一行相同，说明它是同一句的迟到分片。并回最后一行，不能新起一行。
        if ((!cur || !cur.trim()) && appendToLastLine(kind, text, startTime, isFinal, endTime)) {
            return;
        }
        // ★ 2026-12-04 删除按字符偏移（segBase）切 head/tail 的覆盖逻辑。
        // 那套做法在译文长度变化时会把词切两半（what's → what + 's），
        // 再拼成 “'s wrong?” 这类碎片。
        // 现在每句独占一行，同段重译直接整行替换，不同段才走 mergeText 合并。
        var segStart = kind === 'source' ? V.srcSegStart : V.tgtSegStart;
        var sameSeg = Number.isFinite(startTime) && Number.isFinite(segStart) &&
            Math.abs(startTime - segStart) <= 20 && cur && cur.trim().length > 0;
        var full;
        if (sameSeg) {
            // 同一段音频的另一种「整句」译法：整行替换，绝不做字符切片。
            // 只有以句末标点结尾、且长度与当前行相近的才算整句；
            // 半句分片（“这是没事，”）继续走合并，不会被当成重译吞掉。
            var tailLen = normSub(cur).length;
            var newLen = normSub(text).length;
            var endsSentence = /[.!?]\s*$|[。！？]\s*$/.test(String(text).trim());
            if (endsSentence && newLen >= tailLen * 0.55 && newLen <= tailLen * 2.2) {
                full = text;
            } else {
                full = mergeText(cur, text);
            }
        } else {
            full = mergeText(cur, text);
        }
        if (kind === 'source') {
            V.srcText = full;
            // 句子起点只在行首记录一次；后续分片沿用同一句的起点，
            // 这样「句子开始」事件才能正确判断是重译还是新句。
            if (!cur || !cur.trim()) {
                if (Number.isFinite(startTime)) V.srcSegStart = startTime;
                V.srcSegBase = 0;
            }
        } else {
            V.tgtText = full;
            if (!cur || !cur.trim()) {
                if (Number.isFinite(startTime)) V.tgtSegStart = startTime;
                V.tgtSegBase = 0;
            }
        }
        if (isFinal) markLineFinal(kind, endTime);
        renderText(kind);
    }

    function beginLine(kind, startTime) {
        var cur = kind === 'source' ? V.srcText : V.tgtText;
        if (!cur || !cur.trim()) {
            if (kind === 'source') { V.srcPendingNew = false; V.srcSegBase = 0; }
            else { V.tgtPendingNew = false; V.tgtSegBase = 0; }
            return;
        }
        // ★ 2026-12-06：同一个 startTime 的 Start 事件只是同句分片的重复
        // 通知，不能把它标成新句；否则下一片译文会被强行换行。
        var lineStart = kind === 'source' ? V.srcSegStart : V.tgtSegStart;
        var hasClock = Number.isFinite(startTime) && Number.isFinite(lineStart) &&
            !(startTime === 0 && lineStart === 0);
        if (hasClock && Math.abs(startTime - lineStart) <= 40) {
            if (kind === 'source') V.srcPendingNew = false; else V.tgtPendingNew = false;
            return;
        }
        // ★ 2026-12-07：上游没给 start_time（整场都是 0）时，靠“当前行是否
        //   已经收句”区分新句：行已 final 又来了新的 Start，就是下一句；
        //   行还没 final，则只是同一句分片的重复 Start 通知，不能换行。
        if (!hasClock) {
            var finalAt0 = kind === 'source' ? V.srcFinalAt : V.tgtFinalAt;
            if (!finalAt0) {
                if (kind === 'source') V.srcPendingNew = false; else V.tgtPendingNew = false;
                return;
            }
        }
        // 换行不再看时间间隔，也不立即收行；Start 事件只标记“可能出现了新句”，
        // 真正的切分推迟到正文到达后按 startTime + 文本相似度裁决。
        if (kind === 'source') V.srcPendingNew = true; else V.tgtPendingNew = true;
    }

    function outputLatency() {
        var ctx = V.playCtx;
        if (!ctx) return 0;
        var v = Number(ctx.outputLatency);
        if (!(v >= 0)) v = Number(ctx.baseLatency);
        return (v >= 0 && isFinite(v)) ? v : 0;
    }

    function playbackRateFor(backlog) {
        // 只调速、不删音频：积压越大越不能靠清空队列“解决”，否则整句不读。
        // ★ 上限从 1.35 降到 1.14：1.35 会把译文音调明显抬高（电音感、
        //   机械感），且相邻块速率不同会在接缝处产生相位跳变（滋滋声）。
        //   宁可让延迟缓慢消化，也不牺牲音色与语速稳定。
        // ★ 追速上限从 1.14 收到 1.06：1.14 倍速会把音高抬高 14%，
        //   在句内频繁变速时听感就是“变调 + 电流感”。
        if (backlog > 2.0) return 1.06;
        if (backlog > 1.0) return 1.04;
        if (backlog > 0.45) return 1.02;
        return 1;
    }

    function playPcm(b64, rate, bits) {
        if (!V.playCtx || !b64) return;
        // 旧轮在途 TTS 不得延时补播：补播会让被打断的半句重新响起，
        // 与新一轮译文串音。新一轮原话已在抢话瞬间完整补发给上游。
        if (Date.now() < (V.bargeMuteUntil || 0)) return;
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
            // 峰值 + 能量：噪声门用来区分“轻人声”和“气声/底噪”。
            var pk = 0, sum = 0;
            for (i = 0; i < ch.length; i++) {
                var av = ch[i] < 0 ? -ch[i] : ch[i];
                if (av > pk) pk = av;
                sum += ch[i] * ch[i];
            }
            var rms = Math.sqrt(sum / Math.max(1, ch.length));
            var voiced = rms >= 0.0035 && pk >= 0.01;   // 约 -49dBFS 以下视为非语音
            var now0 = V.playCtx.currentTime;
            // 新句判定：播放已空闲（句间空隙），才允许重新定响度。
            var idle = V.nextTime <= now0 + 0.03;
            if (idle) { V.sentActive = false; V.sentPeak = 0; }
            if (voiced) {
                if (pk > V.sentPeak) V.sentPeak = pk;
                if (pk > V.peakEnv) V.peakEnv = pk;
                else V.peakEnv = V.peakEnv * 0.985 + pk * 0.015;
            }
            if (voiced && !V.sentActive && V.normGain && V.sentPeak > 0.01) {
                // 一句只定一次增益：目标峰值 0.96；总增益允许到 16 倍，
                // 弱句不再被旧的 1.6 倍总上限压回蚊子声。
                // 句内冻结 → 不会把句中气声/停顿的底噪抬起来，也没有忽大忽小。
                V.sentActive = true;
                var baseG = Number(V.playBaseGain) || 1;
                var want = (0.99 / V.sentPeak) / baseG;
                if (!(want > 0)) want = 1;
                if (want > 3.0) want = 3.0;
                if (want < 0.35) want = 0.35;
                if (baseG * want > 20.0) want = 20.0 / baseG;
                V.normCur = want;
                try {
                    if (V.normGain.gain.setTargetAtTime) {
                        V.normGain.gain.setTargetAtTime(want, now0, 0.06);
                    } else {
                        V.normGain.gain.value = want;
                    }
                } catch (e) {}
            }
            var src = V.playCtx.createBufferSource();
            src.buffer = buf;
            // 统一经过主音量节点：检测到用户说话时只压低译文音量，
            // 不再 stop() 整段播报，避免长句后半段被直接截断。
            src.connect(V.playGain || V.playCtx.destination);
            var now = V.playCtx.currentTime;
            // 已接收的译文一帧也不能因为积压而删除：轻度/中度积压通过
            // 1.05～1.14 倍速平滑追回，保证长句和后续句子都会完整播报。
            var backlog = Math.max(0, V.nextTime - now);
            if (V.nextTime < now + 0.02) {
                // 真实欠载：上一块已经排到当前时钟之前。先抬高预缓冲，
                // 再把起播点放到 now+lead，给下一批网络包留吸收空间。
                var late = V.nextTime > 0 && (now - V.nextTime) > 0.004;
                if (late) {
                    V.lastUnderrunAt = Date.now();
                    V.playLead = Math.min(0.180, (V.playLead || 0.060) + 0.020);
                }
                V.nextTime = now + (V.playLead || 0.060);
                backlog = Math.max(0, V.nextTime - now);
            } else if (V.playLead > 0.020 && V.lastUnderrunAt &&
                       Date.now() - V.lastUnderrunAt > 2500 &&
                       Date.now() - V.lastDecayAt > 500) {
                // 稳定后每次回退 0.5ms，避免整通多出 180ms 延迟。
                V.lastDecayAt = Date.now();
                V.playLead = Math.max(0.020, V.playLead - 0.0005);
            }
            var playRate = playbackRateFor(backlog);
            // 接缝保护：块首与上一块末样本不连续、或中间有空档时做 6ms 淡入，
            // 消除阶跃带来的咔哒/滋滋；每块末尾再做 3ms 淡出，尾部不截断。
            var gap = V.nextTime - (V.prevEnd || 0);
            var jump = (V.lastTail === null) || Math.abs(ch[0] - V.lastTail) > 0.012 || gap > 0.03;
            if (jump && ch.length > 16) {
                var fi = Math.min(Math.floor((rate || 24000) * 0.006), ch.length >> 2);
                for (i = 0; i < fi; i++) ch[i] *= i / fi;
            }
            if (ch.length > 16) {
                var fo = Math.min(Math.floor((rate || 24000) * 0.003), ch.length >> 2);
                for (i = 0; i < fo; i++) ch[ch.length - 1 - i] *= i / fo;
            }
            V.lastTail = ch[ch.length - 1];
            V.prevEnd = V.nextTime + buf.duration / playRate;
            try {
                if (src.playbackRate.setTargetAtTime) {
                    // 只走 setTargetAtTime，不要再写 .value：
                    // 两者同时设置会让排程值被覆盖，块首速率突跳，听感是咔哒声。
                    src.playbackRate.setTargetAtTime(playRate, V.nextTime, 0.05);
                } else {
                    src.playbackRate.value = playRate;
                }
            } catch (e) {}
            try { src.start(V.nextTime); } catch (e) { return; }
            V.nextTime += buf.duration / playRate;
            // 记录「喇叭还会响多久」（墙钟），供采集端做回声判定。
            var wall = Date.now() + Math.max(0, V.nextTime - now) * 1000 +
                outputLatency() * 1000;
            if (wall > V.playUntilWall) V.playUntilWall = wall;
            V.sources.push(src);
            // ★ 不再 shift().stop()：那会直接掐掉还没播完的译文（漏译）。
            //   已结束的节点由 onended 自行移除；这里只在极端情况下丢弃引用，
            //   不调用 stop()，声音照常播完。
            while (V.sources.length > 2048) {
                V.sources.shift();
            }
            src.onended = function () {
                var k = V.sources.indexOf(src);
                if (k >= 0) V.sources.splice(k, 1);
            };
        } catch (e) {}
    }

    function stopAudio() {
        var list = V.sources;
        V.sources = [];
        V.nextTime = 0;
        V.playLead = 0.060;
        V.lastUnderrunAt = 0;
        V.lastDecayAt = 0;
        V.playUntilWall = 0;
        V.duckOn = false;
        V.duckUntil = 0;
        V.sentActive = false;
        V.sentPeak = 0;
        V.lastTail = null;
        V.prevEnd = 0;
        // 不保留任何旧轮待播状态；下一轮从空队列开始，杜绝叠音和半句残留。
        var g = V.playGain, ctx = V.playCtx;
        var base = Number(V.playBaseGain) || 1;
        var token = ++V.stopToken;
        var hardStop = function () {
            for (var i = 0; i < list.length; i++) {
                try { list[i].stop(); } catch (e) {}
            }
            if (g && token === V.stopToken) {
                try { g.gain.value = base; } catch (e) {}
            }
        };
        // 25ms 淡出再硬停：直接 stop() 会在波形中途截断，句尾出现“咔哒”。
        try {
            if (g && ctx && g.gain.cancelScheduledValues &&
                g.gain.setValueAtTime && g.gain.linearRampToValueAtTime) {
                var t = ctx.currentTime;
                g.gain.cancelScheduledValues(t);
                g.gain.setValueAtTime(g.gain.value, t);
                g.gain.linearRampToValueAtTime(0.0001, t + 0.025);
                setTimeout(hardStop, 45);
                return;
            }
        } catch (e) {}
        hardStop();
        try { if (V.normGain) V.normGain.gain.value = 1; } catch (e) {}
    }

    function syncPlaybackGate() {
        if (!V.playCtx || V.playCtx.state !== 'running') return;
        var left = Math.max(0, V.nextTime - V.playCtx.currentTime);
        if (left > 0 && V.sources.length) {
            V.playUntilWall = Date.now() + left * 1000 + outputLatency() * 1000;
        }
    }

    function resolvePlayOut() {
        // 回环 <audio> 与直连 <audio> 是两条独立的媒体元素：Android 可能
        // 只暂停其中一条。只恢复 playEl 不够，voiceOut 也必须一起拉回。
        try { if (V.voiceOut && V.voiceOut.resume) V.voiceOut.resume(); } catch (e0) {}
        if (!V.playEl) return;
        try {
            var p = V.playEl.play();
            if (p && p.catch) p.catch(function () {});
        } catch (e) {}
        if (V.playCtx && V.playCtx.state === 'suspended' && V.playCtx.resume) {
            try { V.playCtx.resume(); } catch (e) {}
        }
        try {
            if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
        } catch (e) {}
    }

    function startBgPulse() {
        if (V.bgPulse) return;
        V.bgPulse = setInterval(function () {
            if (!V.active) return;
            // 后台定时器会被降频，但每次触发都把被系统挂起的 AudioContext
            // 和媒体输出拉回 running；这不是断线重连，只是恢复音频焦点。
            resumeCtx();
            // 麦克风被系统暂停时，业务音频会停；补一条应用层心跳，
            // 避免本机反向代理把后台 WebSocket 当空闲连接掐掉。
            try {
                if (V.ws && V.ws.readyState === 1) {
                    V.ws.send(JSON.stringify({ type: 'ping', at: Date.now() }));
                }
            } catch (e) {}
        }, 8000);
    }

    function stopBgPulse() {
        if (V.bgPulse) clearInterval(V.bgPulse);
        V.bgPulse = null;
    }

    function resumeCtx() {
        if (V.ac && V.ac.state === 'suspended' && V.ac.resume) {
            try { V.ac.resume(); } catch (e) {}
        }
        if (V.playCtx && V.playCtx.state === 'suspended' && V.playCtx.resume) {
            try {
                var p = V.playCtx.resume();
                if (p && p.then) p.then(syncPlaybackGate);
            } catch (e) {}
        } else {
            syncPlaybackGate();
        }
        resolvePlayOut();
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

    // 官方约束：只有目标语种为 zh/en（含 zhen）时才允许公版音色播报。
    function publicVoiceOk(target) {
        return target === 'zh' || target === 'en' || target === 'zhen';
    }

    // 音色/语速只随 S2S 上行；s2t 没有 TTS，传了反而多两个无用字段。
    function astWsUrl() {
        var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        var url = proto + '//' + location.host + '/api/doubao/interpret?mode=' +
            encodeURIComponent(V.runMode) + '&source=' + encodeURIComponent(V.runSource) +
            '&target=' + encodeURIComponent(V.runTarget);
        // WebSocket 设不了自定义请求头，界面语言只能走 query。
        var uiLang = (window.I18N && window.I18N.getLang && window.I18N.getLang()) || 'zh';
        url += '&lang=' + encodeURIComponent(uiLang);
        // 官方热词表：把产品名/高频词固定成正确写法，避免 ASR 把
        // “同声传译”听成“同传传译”后连译文一起错。热词只影响识别偏置，
        // 不会替换用户原话。
        var hot = ['同声传译', '同声传译大模型', '豆包同声传译', '同传'];
        url += '&hotwords=' + encodeURIComponent(hot.join(','));
        if (V.runMode === 's2s') {
            if (V.speaker) url += '&speaker=' + encodeURIComponent(V.speaker);
            if (V.rate) url += '&rate=' + encodeURIComponent(V.rate);
        }
        return url;
    }

    function syncVoiceFields() {
        var mode = ($('dscAstMode') || {}).value || 's2s';
        var tgt = ($('dscAstTgt') || {}).value || 'en';
        var s2s = mode === 's2s';
        var publicOk = publicVoiceOk(tgt);
        var v = $('dscAstVoiceRow');
        var r = $('dscAstRateRow');
        if (v) v.style.display = s2s ? '' : 'none';
        if (r) r.style.display = s2s ? '' : 'none';
        var note = $('dscAstVoiceNote');
        if (note) {
            note.style.display = (s2s && !publicOk) ? 'block' : 'none';
            note.textContent = (s2s && !publicOk)
                ? T('非中英目标语种下，音色固定为服务端实时复刻本人音色；公版音色不可选，语速仍可调整。')
                : '';
        }
        var voice = $('dscAstVoice');
        if (voice) {
            voice.disabled = !publicOk;
            if (!publicOk) voice.value = '';
        }
        // 语速是 request.speech_rate，独立于 speaker_id；非中英复刻模式仍可调。
        if (r) r.disabled = false;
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
                // 显式使用当前 UI 语言的名称；不要再依赖 DOM 部分匹配翻译，
                // 否则 Deutsch/Türkçe 等母语名会在中文界面原样残留。
                o.textContent = localizedLangName(x.code) + ' (' + x.code + ')';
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
                if (idx === 1) syncVoiceFields();
            };
        });
        syncVoiceFields();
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
            '    <label>' + esc(T('播报与抢话')) + '<select id="dscAstEcho">',
            '      <option value="smart">' + esc(T('智能抢话（持续人声才打断）')) + '</option>',
            '      <option value="stable">' + esc(T('连续播报（推荐，不误打断）')) + '</option>',
            '      <option value="off">' + esc(T('耳机模式（关闭软件回声门控）')) + '</option>',
            '    </select></label>',
            '    <label id="dscAstVoiceRow">' + esc(T('音色')) + '<select id="dscAstVoice">',
            '      <option value="" selected>' + esc(T('默认（服务端）')) + '</option>',
            '      <option value="zh_female_vv_uranus_bigtts">' + esc(T('Vivi（女声）')) + '</option>',
            '      <option value="zh_male_jingqiangkanye_emo_mars_bigtts">' + esc(T('京腔侃爷（男声）')) + '</option>',
            '    </select></label>',
            '    <label id="dscAstRateRow">' + esc(T('语速')) + '<select id="dscAstRate">',
            '      <option value="-20">0.8x</option>',
            '      <option value="-10">0.9x</option>',
            '      <option value="0" selected>1.0x</option>',
            '      <option value="10">1.1x</option>',
            '      <option value="20">1.2x</option>',
            '    </select></label>',
            '  </div>',
            '  <div class="dsc-ast-note" id="dscAstVoiceNote"></div>',
            '  <div class="dsc-ast-actions">',
            '    <button type="button" class="dsc-ast-btn primary" id="dscAstStart">' + esc(T('开始同传')) + '</button>',
            '    <button type="button" class="dsc-ast-btn" id="dscAstStop" disabled>' + esc(T('结束')) + '</button>',
            '    <button type="button" class="dsc-ast-btn pip" id="dscAstPip" title="' + esc(T('画中画')) + '">⧉ ' + esc(T('画中画')) + '</button>',
            '  </div>',
            '  <div class="dsc-ast-status" id="dscAstStatus">' + esc(T('等待开始')) + '</div>',
            '  <div class="dsc-ast-usage" id="dscAstUsage"></div>',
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
        $('dscAstPip').addEventListener('click', toggleAstPip);
        var echoSel = $('dscAstEcho');
        try {
            var savedEcho = localStorage.getItem('dsc_ast_echo') || 'smart';
            if (['smart', 'stable', 'off'].indexOf(savedEcho) >= 0) echoSel.value = savedEcho;
        } catch (e) {}
        V.echoMode = echoSel.value;
        var voiceSel = $('dscAstVoice');
        if (voiceSel) {
            try {
                var savedVoice = localStorage.getItem('dsc_ast_speaker') || '';
                if (savedVoice === '' || savedVoice === 'zh_female_vv_uranus_bigtts' ||
                    savedVoice === 'zh_male_jingqiangkanye_emo_mars_bigtts') {
                    voiceSel.value = savedVoice;
                }
            } catch (e) {}
            voiceSel.addEventListener('change', function () {
                V.speaker = publicVoiceOk(($('dscAstTgt') || {}).value || 'en') ? voiceSel.value : '';
                try { localStorage.setItem('dsc_ast_speaker', voiceSel.value); } catch (e) {}
            });
        }
        var rateSel = $('dscAstRate');
        if (rateSel) {
            try {
                var savedRate = localStorage.getItem('dsc_ast_rate');
                var rateSchema = localStorage.getItem('dsc_ast_rate_schema');
                if (rateSchema === '2') {
                    if (savedRate !== null &&
                        ['-20', '-10', '0', '10', '20'].indexOf(savedRate) >= 0) {
                        rateSel.value = savedRate;
                    }
                } else {
                    // 旧版本把 0.8 写进了 localStorage，导致升级后仍显示 0.8。
                    // 只迁移一次旧默认值；迁移后的用户选择照常持久化。
                    rateSel.value = '0';
                    try {
                        localStorage.removeItem('dsc_ast_rate');
                        localStorage.setItem('dsc_ast_rate_schema', '2');
                    } catch (e2) {}
                }
            } catch (e) {
                rateSel.value = '0';
            }
            rateSel.addEventListener('change', function () {
                V.rate = parseInt(rateSel.value, 10) || 0;
                try {
                    localStorage.setItem('dsc_ast_rate', rateSel.value);
                    localStorage.setItem('dsc_ast_rate_schema', '2');
                } catch (e) {}
            });
        }
        echoSel.addEventListener('change', function () {
            V.echoMode = echoSel.value;
            V.bargeMs = 0;
            V.bargeFrames = [];
            V.barging = false;
            try { localStorage.setItem('dsc_ast_echo', V.echoMode); } catch (e) {}
        });
        ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
        loadLangs();
        // 六语切换后立刻重建语种名称，保留当前源/目标选择。
        if (!V.langObserver && window.MutationObserver && document.documentElement) {
            V.langObserver = new window.MutationObserver(function () {
                if (!V.open) return;
                rebuildLangs();
                if (V.active && V.ready) {
                    setStatus(T('同传中 · {0} → {1}', langLabel(V.runSource), langLabel(V.runTarget)), 'ok');
                }
            });
            V.langObserver.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['data-dsc-lang']
            });
        }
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
        V.billingMs = 0;
        V.startedAt = 0;
        V.ttsOn = false;
        renderUsage();
        V.srcText = '';
        V.tgtText = '';
        V.srcHist = '';
        V.tgtHist = '';
        V.srcEndTime = -1;
        V.tgtEndTime = -1;
        V.srcFinalAt = 0;
        V.tgtFinalAt = 0;
        V.srcLast = null;
        V.tgtLast = null;
        V.srcPendingNew = false;
        V.tgtPendingNew = false;
        V.srcRepeatArmed = false;
        V.tgtRepeatArmed = false;
        V.srcSegStart = NaN;
        V.tgtSegStart = NaN;
        V.srcSegBase = 0;
        V.tgtSegBase = 0;
        var a = $('dscAstSrcText'), b = $('dscAstTgtText');
        if (a) a.textContent = '';
        if (b) b.textContent = '';
    }

    function startBgAnchor() {
        if (!V.playCtx || V.bgAnchor) return;
        try {
            // 同传同样保留隐藏媒体元素；纯 AudioContext 输出在部分
            // Android WebView 上会被系统当成“无媒体”而静音。
            var dest = V.playCtx.createMediaStreamDestination();
            var osc = V.playCtx.createOscillator();
            var gain = V.playCtx.createGain();
            osc.type = 'sine';
            osc.frequency.value = 40;
            gain.gain.value = 0.0000001;
            osc.connect(gain);
            gain.connect(dest);
            osc.start(0);
            var a = document.createElement('audio');
            a.id = 'dscAstBgAnchor';
            a.srcObject = dest.stream;
            a.autoplay = true;
            a.setAttribute('playsinline', '');
            a.setAttribute('webkit-playsinline', '');
            a.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px';
            document.body.appendChild(a);
            var play = function () { try { var p = a.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} };
            play();
            V.bgAnchor = { dest: dest, osc: osc, audio: a, play: play };
        } catch (e) {
            V.bgAnchor = null;
        }
    }

    function resumeBgAnchor() {
        // 零增益锚点不需要恢复播放；AudioContext 的 resume 由 resumeAudio 负责。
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

    async function setupAudio(stream) {
        var AC = window.AudioContext || window.webkitAudioContext;
        var ac = new AC({ latencyHint: 'interactive' });
        V.inRate = ac.sampleRate || 48000;
        V.ac = ac;
        V.stream = stream;
        V.src = ac.createMediaStreamSource(stream);
        V.proc = null;
        V.worklet = null;
        V.sink = null;
        V.captureKind = '';
        if (ac.audioWorklet && !V.workletDisabled) {
            try {
                await ac.audioWorklet.addModule('dsc-ast-worklet.js?v=20261203-astworklet1');
                var node = new AudioWorkletNode(ac, 'kewe-ast-capture', {
                    numberOfInputs: 1,
                    numberOfOutputs: 1,
                    outputChannelCount: [1],
                    channelCount: 1,
                    channelCountMode: 'explicit'
                });
                node.port.onmessage = function (ev) {
                    var frame = ev.data;
                    if (frame instanceof Float32Array) onAudioFrame(frame);
                    else if (frame && frame.data instanceof Float32Array) onAudioFrame(frame.data);
                };
                node.onprocessorerror = function () {
                    V.workletDisabled = true;
                    V.captureKind = 'error';
                    V.lastAudioAt = 0;
                };
                var sink = ac.createGain();
                // 精确 0 会被 Chromium 判成静音分支优化掉；-80dBFS 不可闻，
                // 但能让 Worklet 持续被音频图拉取。
                sink.gain.value = 0.0001;
                V.src.connect(node);
                node.connect(sink);
                sink.connect(ac.destination);
                V.proc = node;
                V.worklet = node;
                V.sink = sink;
                V.captureKind = 'worklet';
            } catch (e) {
                try { if (V.src) V.src.disconnect(); } catch (e2) {}
                V.proc = null;
                V.worklet = null;
            }
        }
        if (!V.proc) {
            // 老 WebView 没有 AudioWorklet 时才走 ScriptProcessor。
            var proc = ac.createScriptProcessor(512, 1, 1);
            proc.onaudioprocess = onAudio;
            V.src.connect(proc);
            // 与 AudioWorklet 路径一致：只接零增益负载，避免旧 WebView
            // 把麦克风干声漏进扬声器形成电流/啸叫。
            var scriptSink = ac.createGain();
            // 同上：非精确 0，避免采集回调被当成静音分支跳过。
            scriptSink.gain.value = 0.0001;
            proc.connect(scriptSink);
            scriptSink.connect(ac.destination);
            V.proc = proc;
            V.sink = scriptSink;
            V.captureKind = 'script';
        }
        // 给新回调 3 秒到达窗口，避免看门狗立刻误判停滞。
        V.lastAudioAt = Date.now();
        if (!V.playCtx || V.playCtx.state === 'closed') {
            stopBgAnchor();
            V.playCtx = new AC({ latencyHint: 'interactive' });
            V.nextTime = 0;
            V.playLead = 0.060;
            V.lastUnderrunAt = 0;
            V.lastDecayAt = 0;
            V.playGain = null;
            V.playComp = null;
            V.playDest = null;
            V.playEl = null;
            try { V.playGain = V.playCtx.createGain(); } catch (e) { V.playGain = null; }
            try { V.normGain = V.playCtx.createGain(); } catch (e) { V.normGain = null; }
            V.peakEnv = 0;
            V.normCur = 1;
            V.sentActive = false;
            V.sentPeak = 0;
            V.lastTail = null;
            V.prevEnd = 0;
            if (V.normGain) V.normGain.gain.value = 1;
            if (V.playGain) {
                V.playGain.gain.value = Number(V.playBaseGain) || 1;
                try {
                    // 译文外放是“对方能不能听见”的关键路径：固定 8.0 倍补偿
                    // 之后接自适应响度，再接限峰器只削过载峰值。
                    // ★ 旧实现是 -14dB / 10:1 的压缩器：它会把整段译文压到
                    //   -14dB 附近，正是“同传声音特别小”的根因，已移除。
                    if (V.playCtx.createDynamicsCompressor) {
                        V.playComp = V.playCtx.createDynamicsCompressor();
                        V.playComp.threshold.value = -1.2;
                        V.playComp.knee.value = 6;
                        V.playComp.ratio.value = 12;
                        V.playComp.attack.value = 0.002;
                        V.playComp.release.value = 0.1;
                        if (V.normGain) {
                            V.playGain.connect(V.normGain);
                            V.normGain.connect(V.playComp);
                        } else {
                            V.playGain.connect(V.playComp);
                        }
                        try { V.playDest = V.playCtx.createMediaStreamDestination(); } catch (e2) { V.playDest = null; }
                        if (V.playDest) {
                            V.playComp.connect(V.playDest);
                            var a = document.createElement('audio');
                            a.id = 'dscAstPlayOut';
                            a.autoplay = true;
                            a.volume = 1;
                            a.setAttribute('playsinline', '');
                            a.setAttribute('webkit-playsinline', '');
                            a.setAttribute('aria-hidden', 'true');
                            a.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px';
                            // 回环建不起来/外放锁定失败时，直接用媒体流 <audio>
                            // 播放（媒体音量→扬声器），并显式 play()，不能只赋值。
                            var directPlay = function () {
                                if (!V.playDest) return;
                                try {
                                    a.srcObject = V.playDest.stream;
                                    var dp = a.play();
                                    if (dp && dp.catch) dp.catch(function () {});
                                } catch (e5) {}
                            };
                            var voiceOut = null;
                            if (window.KeweVoiceOut && window.KeweVoiceOut.enabled()) {
                                try {
                                    voiceOut = window.KeweVoiceOut.create(V.playDest.stream, {
                                        id: 'dscAstVoiceOut',
                                        forceSpeaker: false,
                                        onFail: directPlay
                                    });
                                } catch (e3) { voiceOut = null; }
                            }
                            V.voiceOut = voiceOut;
                            if (voiceOut) {
                                if (voiceOut.ready) {
                                    voiceOut.ready.then(function (ok) {
                                        var dead = !!(voiceOut.isClosed && voiceOut.isClosed());
                                        if (!ok || dead) directPlay();
                                    });
                                }
                            } else {
                                directPlay();
                            }
                            document.body.appendChild(a);
                            V.playEl = a;
                            V.playCtx.onstatechange = function () {
                                if (V.playCtx && V.playCtx.state === 'suspended') resolvePlayOut();
                            };
                            resolvePlayOut();
                        } else {
                            V.playComp.connect(V.playCtx.destination);
                        }
                    } else {
                        V.playGain.connect(V.playCtx.destination);
                    }
                } catch (e) {
                    try { V.playGain.connect(V.playCtx.destination); } catch (e2) {}
                }
            }
        }
        startBgAnchor();
        resumeCtx();
    }

    function queuePending(payload) {
        // 正常连接时这里是短暂缓冲，不是“丢话区”。上限放宽到 300 包
        // （约 6 秒），只有断线过久才丢弃最旧帧，避免长句后半段被裁掉。
        if (V.pendingChunks.length >= 300) {
            V.pendingChunks.shift();
            V.droppedPending++;
        }
        V.pendingChunks.push(payload);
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
        // 一旦已有缓存，新帧必须排队，绝不能越过旧帧造成乱序。
        if (V.pendingChunks.length || !V.ws || V.ws.readyState !== 1 ||
            !V.ready || V.ws.bufferedAmount > 262144) {
            queuePending(payload);
            return;
        }
        try { V.ws.send(payload); } catch (e) { queuePending(payload); }
    }

    function flushPendingChunks() {
        if (V.pendingFlushTimer || !V.pendingChunks.length ||
            !V.ws || V.ws.readyState !== 1 || !V.ready) return;
        var lastAt = 0;
        var step = function () {
            V.pendingFlushTimer = null;
            if (!V.ws || V.ws.readyState !== 1 || !V.ready) return;
            var now = Date.now();
            var elapsed = lastAt ? Math.max(0, now - lastAt) : 8;
            lastAt = now;
            // 每包是 20ms 音频。按真实经过时间补发，后台定时器被系统
            // 降频到 1 秒一次时也能一次补齐，不会越说越延迟。
            var budget = Math.ceil(elapsed / 20) + 2;
            if (budget > 50) budget = 50;
            var sent = 0;
            while (V.pendingChunks.length && sent < budget) {
                if (V.ws.bufferedAmount > 262144) break;
                var payload = V.pendingChunks.shift();
                if (payload == null) break;
                try { V.ws.send(payload); } catch (e) {
                    // 发送失败时放回原位置，不能排到更新帧后面造成乱序。
                    V.pendingChunks.unshift(payload);
                    if (V.pendingChunks.length > 300) V.pendingChunks.splice(1, 1);
                    break;
                }
                sent++;
            }
            if (V.pendingChunks.length) V.pendingFlushTimer = setTimeout(step, 8);
        };
        step();
    }

    function drainPendingNow() {
        if (V.pendingFlushTimer) {
            clearTimeout(V.pendingFlushTimer);
            V.pendingFlushTimer = null;
        }
        if (!V.ws || V.ws.readyState !== 1) return;
        // 用户主动结束时本地链路很短，一次性排空可确保 FinishSession
        // 严格排在全部音频之后，不能把最后半句留在浏览器缓存里。
        while (V.pendingChunks.length) {
            var payload = V.pendingChunks.shift();
            try { V.ws.send(payload); } catch (e) { break; }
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
        drainPendingNow();
    }

    function connectWs() {
        if (!V.active || V.stopping) return;
        if (V.ws) {
            try { V.ws.onclose = null; V.ws.onerror = null; V.ws.close(); } catch (e) {}
            V.ws = null;
        }
        V.ready = false;
        var url = astWsUrl();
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
                resolvePlayOut();
                if (m.resumed) {
                    setStatus(T('同传已自动恢复 · {0} → {1}',
                        langLabel(V.runSource), langLabel(V.runTarget)), 'ok');
                } else {
                    setStatus(T('同传中 · {0} → {1}',
                        langLabel(V.runSource), langLabel(V.runTarget)), 'ok');
                }
            } else if (m.type === 'reconnecting') {
                // 上游抖动由后端在同一条浏览器连接内换会话；前端只提示，
                // 绝不能关闭麦克风或重连整条 WebSocket。
                V.ready = false;
                setStatus(T('同传链路自动恢复中…'), 'busy');
            } else if (m.type === 'uplink_drop') {
                // 后端弱网/重连时超出缓存上限会丢弃部分上行语音：
                // 那部分原话上游根本没收到，必然没有译文。把原因摆到台面上，
                // 用户才知道“这句没译”是网络问题，而不是同传又出故障。
                V.uplinkDropMs = (V.uplinkDropMs || 0) + (Number(m.droppedMs) || 0);
                var nw = Date.now();
                if (nw - (V.uplinkDropNoticeAt || 0) > 6000) {
                    V.uplinkDropNoticeAt = nw;
                    setStatus(T('网络波动，部分语音未能送达（可能漏译）'), 'busy');
                }
            } else if (m.type === 'subtitle') {
                // 上游返回原文 = 用户确实在说话，这是唯一不失真的判据。
                if (m.kind === 'source') confirmUserSpeech(Date.now());
                var subStart = typeof m.startTime === 'number' && Number.isFinite(m.startTime)
                    ? m.startTime : NaN;
                var subEnd = typeof m.endTime === 'number' && Number.isFinite(m.endTime)
                    ? m.endTime : NaN;
                if (m.event === 650 || m.event === 653) {
                    beginLine(m.kind, subStart);
                } else {
                    var isFinal = m.event === 652 || m.event === 655;
                    appendText(m.kind, m.text || '', isFinal, subEnd, subStart);
                }
            } else if (m.type === 'audio') {
                playPcm(m.audio, m.rate || 24000, m.bits || 32);
            } else if (m.type === 'tts') {
                // TTS 句级事件只用来点亮“正在播报”，不改音频链路。
                noteTts(m.event);
            } else if (m.type === 'usage') {
                // 官方只在 UsageResponse 返回 duration_msec；可能是整场累计值，
                // 用 max 不会重复累加。若实测为每段增量，改成累加即可。
                noteUsage(m.billingDurationMs);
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

    function bindMicTrack(stream) {
        if (!stream || !stream.getAudioTracks) return;
        try {
            stream.getAudioTracks().forEach(function (t) {
                var syncMute = function () { V.micMuteAt = t.muted ? Date.now() : 0; };
                syncMute();
                t.addEventListener('mute', function () {
                    syncMute();
                    if (V.stream === stream) setTimeout(ensureAudio, 500);
                });
                t.addEventListener('unmute', function () {
                    syncMute();
                    if (V.stream === stream) resumeCtx();
                });
                t.addEventListener('ended', function () {
                    if (V.stream === stream) ensureAudio();
                });
            });
        } catch (e) {}
    }

    async function ensureAudio() {
        if (!V.active || V.stopping || V.rebuildBusy) return;
        var track = V.stream && V.stream.getAudioTracks && V.stream.getAudioTracks()[0];
        var mutedTooLong = !!(track && track.muted && V.micMuteAt &&
            Date.now() - V.micMuteAt > 1200);
        var need = !V.ac || V.ac.state === 'closed' || !V.stream || !track ||
            track.readyState === 'ended' || mutedTooLong ||
            !V.proc || V.captureKind === 'error';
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
            await setupAudio(stream);
            bindMicTrack(stream);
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
        resetContinuousSpeech();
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
        V.startedAt = Date.now();
        V.ready = false;
        V.userStopped = false;
        V.stopping = false;
        V.reconnectAttempts = 0;
        V.pendingChunks = [];
        V.pend = [];
        // 上一次异常结束后可能残留门控/抢话状态，新会话必须从干净状态开始。
        V.echoGateActive = false;
        V.bargeMs = 0;
        V.bargeMuteUntil = 0;
        V.bargeBuf = [];
        V.bargeBufSamples = 0;
        V.ttsOn = false;
        V.playUntilWall = 0;
        if (V.stopTimer) { clearTimeout(V.stopTimer); V.stopTimer = null; }
        if (V.reconnectTimer) { clearTimeout(V.reconnectTimer); V.reconnectTimer = null; }
        V.runMode = mode;
        V.runSource = source;
        V.runTarget = target;
        // 只有公版音色可用的组合才带 speaker；语速同样只在该组合下生效。
        var voiceEl = $('dscAstVoice');
        var rateEl = $('dscAstRate');
        V.speaker = (mode === 's2s' && publicVoiceOk(target) && voiceEl) ? String(voiceEl.value || '') : '';
        // speech_rate 独立于 speaker_id：日语等复刻模式也允许调整语速。
        V.rate = (mode === 's2s' && rateEl) ? (parseInt(rateEl.value, 10) || 0) : 0;
        // 音色/语速只在建联时生效，会话中改下拉不会热更新，直接锁住避免误解。
        if (voiceEl) voiceEl.disabled = true;
        if (rateEl) rateEl.disabled = true;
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
            await setupAudio(stream);
            bindMicTrack(stream);
        } catch (e) {
            setStatus(T('无法使用麦克风：{0}', e.message || e), 'err');
            cleanup();
            return;
        }

        requestWake();
        startWatchdog();
        startBgPulse();
        connectWs();
    }

    function emitAudioFrame(f32) {
        if (!f32 || !f32.length) return;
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
        if (V.pendingChunks.length) flushPendingChunks();
    }

    function onAudioFrame(input) {
        if (!V.active || V.stopping) return;
        V.lastAudioAt = Date.now();
        var f32 = downsample(input, V.inRate, 16000);
        // 先判回声再按人声增益：底噪不会被放大成人声，轻声人声仍完整上行。
        f32 = filterEcho(f32, V.lastAudioAt);
        if (!f32 || !f32.length) return;
        var frames = continuousSpeechFrames(f32);
        for (var i = 0; i < frames.length; i++) emitAudioFrame(frames[i]);
    }

    function onAudio(ev) {
        if (ev && ev.inputBuffer) onAudioFrame(ev.inputBuffer.getChannelData(0));
    }

    function stop() {
        if (!V.active) return;
        if (V.stopping) return;
        V.stopping = true;
        V.userStopped = true;
        // 结束同传先收掉画中画，避免悬浮窗继续显示旧字幕。
        try { if (window.KewePip) KewePip.close('ast'); } catch (ePip) {}
        var tailFrames = flushContinuousSpeech();
        for (var i = 0; i < tailFrames.length; i++) emitAudioFrame(tailFrames[i]);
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
        stopBgPulse();
        try { if (window.KewePip) KewePip.close('ast'); } catch (ePip) {}
        V.active = false;
        V.startedAt = 0;
        V.ready = false;
        V.stopping = false;
        V.pend = [];
        V.pendingChunks = [];
        resetContinuousSpeech();
        if (V.pendingFlushTimer) {
            clearTimeout(V.pendingFlushTimer);
            V.pendingFlushTimer = null;
        }
        V.bargeMs = 0;
        V.bargeFrames = [];
        V.barging = false;
        V.bargeUntil = 0;
        V.bargeMuteUntil = 0;
        stopAudio();
        if (V.ttsTimer) { clearTimeout(V.ttsTimer); V.ttsTimer = null; }
        V.ttsOn = false;
        renderUsage();
        stopBgAnchor();
        try { if (V.voiceOut) V.voiceOut.close(); } catch (e) {}
        V.voiceOut = null;
        try {
            if (V.playEl) {
                V.playEl.pause();
                V.playEl.srcObject = null;
                if (V.playEl.parentNode) V.playEl.parentNode.removeChild(V.playEl);
            }
        } catch (e) {}
        V.playEl = null;
        V.playDest = null;
        try { if (V.proc) { V.proc.onaudioprocess = null; V.proc.disconnect(); } } catch (e) {}
        try { if (V.worklet) { V.worklet.port.postMessage('stop'); V.worklet.disconnect(); } } catch (e) {}
        try { if (V.sink) V.sink.disconnect(); } catch (e) {}
        try { if (V.src) V.src.disconnect(); } catch (e) {}
        try { if (V.stream) V.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        try { if (V.ac && V.ac.close) V.ac.close(); } catch (e) {}
        try { if (V.playCtx && V.playCtx.close) V.playCtx.close(); } catch (e) {}
        V.ac = null; V.playCtx = null; V.src = null; V.proc = null; V.stream = null;
        V.worklet = null; V.sink = null; V.captureKind = '';
        try { if (V.ws) { V.ws.onclose = null; V.ws.onerror = null; V.ws.close(); } } catch (e) {}
        V.ws = null;
        releaseWake();
        var s = $('dscAstStart'), e = $('dscAstStop');
        if (s) s.disabled = false;
        if (e) e.disabled = true;
        var v = $('dscAstVoice'), r = $('dscAstRate');
        if (v) v.disabled = false;
        if (r) r.disabled = false;
        if (!V.open) return;
    }

    function close() {
        stop();
        try { if (window.KewePip) KewePip.close('ast'); } catch (ePip) {}
        V.open = false;
        var ov = $('dscAstOverlay');
        if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
    }

    function open() {
        build();
        V.open = true;
    }

    document.addEventListener('dsc:langchange', function () {
        if (!document.getElementById('dscAstPip')) return;
        try { updateAstPipUi(!!(window.KewePip && KewePip.isActive('ast'))); } catch (e) {}
    });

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
    window.addEventListener('focus', resumeCtx);
    document.addEventListener('resume', resumeCtx);
    document.addEventListener('pointerdown', function () { resolvePlayOut(); }, { once: true });

    window.dscInterpret = {
        open: open,
        close: close,
        isActive: function () { return V.active; },
        _debug: function () { return V; },
        // 仅供自动化测试引用的纯函数/队列入口，不对外暴露业务能力。
        _test: {
            mergeText: mergeText,
            repairAstText: repairAstText,
            visibleSubtitle: visibleSubtitle,
            pushHistory: pushHistory,
            flushCurrent: flushCurrent,
            beginLine: beginLine,
            appendText: appendText,
            boostQuietSpeech: boostQuietSpeech,
            continuousSpeechFrames: continuousSpeechFrames,
            flushContinuousSpeech: flushContinuousSpeech,
            resetContinuousSpeech: resetContinuousSpeech,
            downsample: downsample,
            rmsOf: rmsOf,
            filterEcho: filterEcho,
            uplinkGated: uplinkGated,
            queuePending: queuePending,
            drainPendingNow: drainPendingNow,
            onAudioFrame: onAudioFrame,
            playPcm: playPcm,
            playbackRateFor: playbackRateFor,
            pinSubtitle: pinSubtitle,
            subtitleScrollDelta: subtitleScrollDelta,
            astWsUrl: astWsUrl,
            publicVoiceOk: publicVoiceOk,
            usageText: usageText,
            noteUsage: noteUsage,
            noteTts: noteTts,
            astPipLines: astPipLines,
            localizedLangName: localizedLangName,
            confirmUserSpeech: confirmUserSpeech,
            langNames: AST_LANG_NAMES,
            uiLangs: AST_UI_LANGS
        }
    };
})();
