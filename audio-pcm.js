/* ============================================================
 * audio-pcm.js — 通话下行 PCM 的唯一播放管线
 * ------------------------------------------------------------
 * 语音通话（dsc-duplex.js）与音视频通话（dsc-realtime-video.js）
 * 共用本模块，不再各自维护一份 playPcm。同声传译（dsc-interpret.js）
 * 保持原实现不动：它是本次修复的干净回归基线。
 *
 * 解决的问题（详见 docs/audio-noise-fix-report.md）：
 *   1) 起播点不连续：旧代码在帧迟到时把起点直接跳到 now+playHead，
 *      恢复后又因为 playHead 回落与上一块重叠 —— 空档与叠加每 20ms
 *      出现一次，听感就是滋滋 + 偶发爆音。这里改为 nextTime 连续，
 *      欠载补静音，永不重叠。
 *   2) 块尾无淡变：旧代码只有块首淡入。这里每块末尾 3ms 淡出，
 *      与同传基线一致。
 *   3) 采样率/位深写死：旧代码一律按 24k/int16 解码，忽略上游声明。
 *      这里读消息里的 rate/bits，显式标记，并在日志里打印来源率 → 目标率。
 *   4) 增益叠加：单一入口增益 + 固定限峰常量，不再逐处调数字。
 *   5) 实例泄漏：dispose() 负责 stop → disconnect → 清队列。
 *
 * 没有浏览器音频环境时（node 测试）本模块只导出纯函数，不碰 AudioContext。
 * ============================================================ */
(function (global) {
    'use strict';

    var DEFAULT_RATE = 24000;
    var BASE_LEAD = 0.020;        // 最小提前量 20ms，与同传基线一致
    var INITIAL_LEAD = 0.060;     // 起播预缓冲：先垫 60ms，吸收移动网络抖动
    var MAX_LEAD = 0.180;         // 弱网时最多攒到 180ms，不再无上限抬
    var LEAD_STEP = 0.020;        // 每次真实欠载增加 20ms 预缓冲
    var LEAD_DECAY = 0.0005;      // 稳定后每块回退 0.5ms，逐步恢复低延迟
    var LEAD_DECAY_AFTER = 2500;  // 连续 2.5 秒不欠载才允许回退
    var MAX_PAD_SEC = 0.500;      // 单次补静音硬上限：任何异常状态都不许申请超大缓冲
    var FADE_IN_MS = 6;
    var FADE_OUT_MS = 3;
    var STOP_FADE_MS = 30;
    var JUMP_DELTA = 0.012;       // 块首与上一块末样本差超过此值即视为跳变
    // 只削峰值、不做整体压缩：拐点 4dB 让正常语音完全不被压，
    // 只有接近满刻度的峰值才被 8:1 收住（旧值 -1.2dB/0:1/12:1 会把整段
    // 语音压成一条平线，听感就是破音 + 沙沙）。
    var LIMITER = { threshold: -3.0, knee: 4, ratio: 8, attack: 0.005, release: 0.12 };
    // 实时人声自适应增益：固定底增益仍不足以覆盖小声说话/远场输入。
    // 只在“本块峰值 × 底增益”明显低于满刻度时补，最多补 2.5 倍；
    // 同一句话内保持峰值包络，句间静音超过 450ms 才重新起算，避免抽气式忽大忽小。
    // 目标峰值 0.55（约 -5dBFS）：归一化后仍留 ~5dB 峰值余量，
    // 再经限峰器不会顶到 0dBFS。旧值 0.95 + 12 倍底增益正是削波的来源。
    var AGC = { minRms: 0.0025, minPeak: 0.006, targetPeak: 0.55, maxBoost: 2.5,
                holdMs: 450 };

    function bytesFromB64(b64) {
        var bin = global.atob ? global.atob(b64) : Buffer.from(b64, 'base64').toString('binary');
        var n = bin.length;
        var out = new Uint8Array(n);
        for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    /// 位深必须显式：16 = pcm_s16le，32 = 32bit float。禁止隐式假设。
    function decode(b64, bits) {
        var u8 = bytesFromB64(b64);
        var b = Number(bits) === 32 ? 32 : 16;
        if (b === 16) {
            var n16 = u8.length >> 1;
            if (!n16) return null;
            var f16 = new Float32Array(n16);
            for (var i = 0; i < n16; i++) {
                var v = u8[2 * i] | (u8[2 * i + 1] << 8);
                if (v >= 0x8000) v -= 0x10000;
                f16[i] = v / 32768;
            }
            return { data: f16, bits: 16 };
        }
        var n32 = Math.floor(u8.length / 4);
        if (!n32) return null;
        var f32 = new Float32Array(n32);
        for (var j = 0; j < n32; j++) {
            var w = u8[4 * j] | (u8[4 * j + 1] << 8) | (u8[4 * j + 2] << 16) | (u8[4 * j + 3] << 24);
            f32[j] = new Float32Array(new Int32Array([w]).buffer)[0];
        }
        return { data: f32, bits: 32 };
    }

    /// 句级自适应增益：只补弱人声，不压正常/偏大的句子。
    function applyAgc(pipe, ch) {
        var n = ch.length;
        if (!n) return 1;
        var peak = 0;
        var sum = 0;
        for (var i = 0; i < n; i++) {
            var v = ch[i] < 0 ? -ch[i] : ch[i];
            if (v > peak) peak = v;
            sum += ch[i] * ch[i];
        }
        var rms = Math.sqrt(sum / n);
        var voiced = rms >= AGC.minRms && peak >= AGC.minPeak;
        var now = Date.now();
        if (!voiced) {
            // 静音/底噪不放大；停顿足够长后重置，下一句从新峰值重新定增益。
            if (now - (pipe.agcLast || 0) > AGC.holdMs) {
                pipe.agcPeak = 0;
                pipe.agcGain = 1;
                pipe.agcActive = false;
            }
            return 1;
        }
        if (!pipe.agcActive || now - (pipe.agcLast || 0) > AGC.holdMs) {
            pipe.agcPeak = peak;
            pipe.agcActive = true;
        } else if (peak > pipe.agcPeak) {
            pipe.agcPeak = peak;
        } else {
            pipe.agcPeak = pipe.agcPeak * 0.995 + peak * 0.005;
        }
        pipe.agcLast = now;
        var postPeak = pipe.agcPeak * (Number(pipe.baseGain) || 1);
        var target = 1;
        if (postPeak > 0 && postPeak < AGC.targetPeak) {
            target = AGC.targetPeak / postPeak;
            if (target > AGC.maxBoost) target = AGC.maxBoost;
            if (target < 1) target = 1;
        }
        var k = target > pipe.agcGain ? 0.45 : 0.12;
        pipe.agcGain += (target - pipe.agcGain) * k;
        if (pipe.agcGain > AGC.maxBoost) pipe.agcGain = AGC.maxBoost;
        if (pipe.agcGain < 1) pipe.agcGain = 1;
        if (pipe.agcGain !== 1) {
            for (var j = 0; j < n; j++) ch[j] *= pipe.agcGain;
        }
        return pipe.agcGain;
    }

    /// 30Hz 一阶高通：去掉解码/上游带来的直流偏移，顺带压掉低频嗡声。
    /// 状态挂在 pipe 上，跨块连续，不会在块边产生新的阶跃。
    function dcBlock(pipe, ch, rate) {
        var r = 1 - (2 * Math.PI * 30) / (rate || 24000);
        var x1 = pipe.dcX || 0, y1 = pipe.dcY || 0;
        for (var i = 0; i < ch.length; i++) {
            var x = ch[i];
            y1 = x - x1 + r * y1;
            x1 = x;
            ch[i] = y1;
        }
        pipe.dcX = x1; pipe.dcY = y1;
    }

    function fadeIn(ch, ms, rate) {
        var n = Math.min(Math.floor(rate * ms / 1000), ch.length >> 1);
        for (var i = 0; i < n; i++) ch[i] *= i / n;
    }

    function fadeOut(ch, ms, rate) {
        var n = Math.min(Math.floor(rate * ms / 1000), ch.length >> 1);
        for (var i = 0; i < n; i++) ch[ch.length - 1 - i] *= i / n;
    }

    /// 一条播放管线 = 一个 ctx + 一个入口 gain + 一个限峰 + 一条排程队列。
    function create(ctx, opts) {
        opts = opts || {};
        var baseGain = Number(opts.baseGain) || 1;
        // 视频通话的上行是 2 FPS JPEG + 音频，网络抖动比纯语音大；
        // 允许调用方单独加厚抖动缓冲，默认值保持语音通话的 60~180ms。
        var initialLead = Number(opts.initialLead);
        if (!(initialLead > 0)) initialLead = INITIAL_LEAD;
        var maxLead = Number(opts.maxLead);
        if (!(maxLead >= initialLead)) maxLead = MAX_LEAD;
        var minLead = Number(opts.minLead);
        if (!(minLead >= 0) || minLead > initialLead) minLead = BASE_LEAD;
        // 视频通话沿用 MediaStreamDestination → <audio> 的既有输出拓扑
        // （跟随媒体音量），这里只接管排程与解码，不改拓扑。
        var sink = opts.sink || ctx.destination;
        var gain = ctx.createGain();
        gain.gain.value = baseGain;
        var comp = null;
        if (ctx.createDynamicsCompressor) {
            comp = ctx.createDynamicsCompressor();
            comp.threshold.value = LIMITER.threshold;
            comp.knee.value = LIMITER.knee;
            comp.ratio.value = LIMITER.ratio;
            comp.attack.value = LIMITER.attack;
            comp.release.value = LIMITER.release;
            gain.connect(comp);
            comp.connect(sink);
        } else {
            gain.connect(sink);
        }
        var pipe = {
            ctx: ctx,
            gain: gain,
            comp: comp,
            baseGain: baseGain,
            nextTime: 0,
            prevEnd: 0,
            lastTail: null,
            lead: initialLead,
            initialLead: initialLead,
            maxLead: maxLead,
            minLead: minLead,
            fresh: true,
            lastUnderrunAt: 0,
            lastDecayAt: 0,
            sources: [],
            stats: { underruns: 0, seams: 0, tails: 0, frames: 0, bytes: 0, agc: 0 },
            rateNote: '',
            agcGain: 1,
            agcPeak: 0,
            agcLast: 0,
            agcActive: false,
            dcX: 0,
            dcY: 0
        };
        return pipe;
    }

    function nowOf(pipe) {
        return pipe.ctx.currentTime;
    }

    /// 真实播放时长窗口（墙钟毫秒），供上层做回声门控。
    /// AudioContext.currentTime 是渲染时钟；声音真正到扬声器还要经过
    /// 系统输出缓冲（outputLatency/baseLatency）。不补这一段，回声门控
    /// 会提前结束，AI 自己的外放会被当成用户说话，触发抢答/取消。
    function outputLatency(pipe) {
        var ctx = pipe && pipe.ctx;
        if (!ctx) return 0;
        var v = Number(ctx.outputLatency);
        if (!(v >= 0)) v = Number(ctx.baseLatency);
        return (v >= 0 && isFinite(v)) ? v : 0;
    }

    function playUntil(pipe) {
        var left = Math.max(0, pipe.nextTime - nowOf(pipe));
        return Date.now() + left * 1000 + outputLatency(pipe) * 1000;
    }

    function push(pipe, b64, meta) {
        if (!pipe || !pipe.ctx || !b64) return false;
        meta = meta || {};
        var dec = decode(b64, meta.bits);
        if (!dec || !dec.data.length) return false;
        var srcRate = Number(meta.rate) > 0 ? Number(meta.rate) : DEFAULT_RATE;
        var ctxRate = pipe.ctx.sampleRate || 48000;

        // 采样率统一：AudioBuffer 显式声明来源率，由浏览器多相滤波器转换到
        // ctx.sampleRate。日志如实打印来源率 → 目标率，便于现场核对。
        var buf;
        try {
            buf = pipe.ctx.createBuffer(1, dec.data.length, srcRate);
        } catch (e) {
            // 申请失败如实返回 false，由调用方报错，绝不静默吞掉
            return false;
        }
        var ch = buf.getChannelData(0);
        ch.set(dec.data);
        dcBlock(pipe, ch, srcRate);
        var agc = applyAgc(pipe, ch);
        if (agc > 1.01) pipe.stats.agc++;
        if (!pipe.rateNote) {
            pipe.rateNote = srcRate + ' → ' + ctxRate + '（AudioBuffer 声明 · 浏览器多相）';
            try {
                if (global.console && console.log) {
                    console.log('[KEWE/AUDIO] 下行采样率 ' + pipe.rateNote +
                        ' / ' + dec.bits + 'bit');
                }
            } catch (e) {}
        }

        var now = nowOf(pipe);
        var padded = false;   // 本次是否在块前补了静音/重新起播（决定块首是否需要淡入）
        // 欠载：补齐到最小提前量，插入静音而不是把起点往后跳。
        // 旧实现直接 t = now + playHead，既有空档，恢复时又会与上一块重叠。
        //
        // ★ 长通话永久静音的根因（2026-12-05 修复）：
        //   nextTime 有两种来源：① 正常排程推进，是「绝对播放时钟」；
        //   ② stop()/reset() 之后为 0（旧实现把它当时间轴原点）。
        //   若直接用 (target - nextTime) 算补静音长度，一旦 nextTime 为 0，
        //   等于把「整通电话已经过去的时长」当成要补的静音：90 分钟要申请
        //   2.6 亿样本（≈989 MB）的静音缓冲，createBuffer 抛错；而 nextTime
        //   仍停在 0，之后每一帧都在同一处抛错 —— 字幕照常、声音永久消失。
        //   这里以播放时钟为锚点，补白最多一个 lead（语音默认 60ms，
        //   视频通话可配置到 300ms），并给单次补白设硬上限。
        if (pipe.nextTime < now + 0.008) {
            // 真实欠载（不是首次起播）：上一块已经排到 currentTime 之前。
            // 先抬高自适应预缓冲，再把时间轴补到 now+lead；下次网络抖动
            // 有更大余量，不会每 20ms 掉一块。
            // stop()/reset() 是主动清队列，不是网络欠载：下一次 push
            // 必须重新起播，不能把这段人为空档算成抖动，否则预缓冲会
            // 每轮回复都涨 20ms，最后整通电话多出 180ms 延迟。
            var late = !pipe.fresh && pipe.nextTime >= 0 && (now - pipe.nextTime) > 0.004;
            if (late) {
                pipe.stats.underruns++;
                pipe.lastUnderrunAt = Date.now();
                pipe.lead = Math.min(pipe.maxLead || MAX_LEAD,
                    (pipe.lead || pipe.initialLead || INITIAL_LEAD) + LEAD_STEP);
            }
            var target = now + (pipe.lead || pipe.initialLead || INITIAL_LEAD);
            var anchor = pipe.nextTime > now ? pipe.nextTime : now;
            if (target > anchor + 1e-4) {
                // 用一个静音块占住这段时间轴，保证后续块严格连续
                var padLen = Math.round((target - anchor) * ctxRate);
                var maxPad = Math.round(ctxRate * MAX_PAD_SEC);
                if (padLen > maxPad) padLen = maxPad;
                if (padLen < 1) padLen = 1;
                try {
                    var pad = pipe.ctx.createBuffer(1, padLen, ctxRate);
                    var padSrc = pipe.ctx.createBufferSource();
                    padSrc.buffer = pad;
                    padSrc.connect(pipe.gain);
                    padSrc.start(target - padLen / ctxRate);
                } catch (e) {
                    // 补白失败不影响主块：直接落在 target 起播，宁可留 20ms 空档
                }
                pipe.nextTime = target;
                padded = true;
            }
        } else if (pipe.lead > BASE_LEAD && pipe.lastUnderrunAt &&
                   Date.now() - pipe.lastUnderrunAt > LEAD_DECAY_AFTER &&
                   Date.now() - pipe.lastDecayAt > 500) {
            // 连续稳定一段时间后缓慢回退预缓冲，避免长期多出 180ms 延迟。
            pipe.lastDecayAt = Date.now();
            pipe.lead = Math.max(pipe.minLead || BASE_LEAD, pipe.lead - LEAD_DECAY);
        }
        pipe.fresh = false;
        var start = pipe.nextTime;
        var gap = start - (pipe.prevEnd || 0);
        // ★ 只在「补过静音 / 首次起播 / 排程真空档」时淡入（2026-12-07 修复）。
        //   旧实现按相邻样本差判断 jump（阈值 0.012），任何正常波形都会命中：
        //   440Hz 正弦相邻样本差最大 0.046，于是每个 20ms 块都淡入一次，
        //   加上块尾 3ms 淡出，等于每秒 50 次把音量掐到零再拉起 ——
        //   这就是用户听到的持续「嗡嗡/沙沙」颗粒感（50Hz 幅度调制的边带）。
        //   连续块本来按样本精确衔接，不存在阶跃，一律不淡变。
        if (padded || !pipe.prevEnd || gap > 0.03) {
            fadeIn(ch, FADE_IN_MS, srcRate);
            pipe.stats.seams++;
        }
        pipe.lastTail = ch[ch.length - 1];

        var src = pipe.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(pipe.gain);
        try { src.start(start); } catch (e) { return false; }
        pipe.prevEnd = start + buf.duration;
        pipe.nextTime = pipe.prevEnd;
        pipe.stats.frames++;
        pipe.stats.bytes += dec.data.length;
        pipe.sources.push(src);
        src.onended = function () {
            var k = pipe.sources.indexOf(src);
            if (k >= 0) pipe.sources.splice(k, 1);
        };
        return true;
    }

    /// 停止：先把入口增益淡出，再硬停所有节点，最后清空引用。
    function stop(pipe, fadeMs) {
        if (!pipe || !pipe.ctx) return;
        var ctx = pipe.ctx;
        var list = pipe.sources;
        pipe.sources = [];
        // ★ 停止后时间轴对齐「当前播放时钟」，绝不归零：
        //   归零会让下一帧把整通电话已过去的时长当成待补静音（见 push 内说明）。
        pipe.nextTime = (ctx && ctx.currentTime) || 0;
        pipe.fresh = true;
        pipe.prevEnd = 0;
        pipe.lastTail = null;
        if (!list.length) {
            try {
                pipe.gain.gain.cancelScheduledValues(ctx.currentTime);
                pipe.gain.gain.setValueAtTime(pipe.baseGain, ctx.currentTime);
            } catch (e) {}
            return;
        }
        var fade = (fadeMs === 0) ? 0 : (fadeMs || STOP_FADE_MS) / 1000;
        try {
            pipe.gain.gain.cancelScheduledValues(ctx.currentTime);
            pipe.gain.gain.setValueAtTime(pipe.baseGain, ctx.currentTime);
            pipe.gain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + fade);
        } catch (e) {}
        setTimeout(function () {
            for (var i = 0; i < list.length; i++) {
                try { list[i].stop(0); } catch (e) {}
                try { list[i].disconnect(); } catch (e) {}
            }
            try {
                pipe.gain.gain.cancelScheduledValues(ctx.currentTime);
                pipe.gain.gain.setValueAtTime(pipe.baseGain, ctx.currentTime);
            } catch (e) {}
        }, Math.ceil(fade * 1000) + 20);
    }


    /// 切后台/回前台时重置时间轴：丢弃还没播完的积压块。
    /// 后台期间系统会挂起音频输出，媒体解码却照常往前跑，回到前台时
    /// 几十块音频挤在同一时刻开播，听感就是"一阵杂音/爆音"。
    /// 这里只清队列、不动 ctx，麦克风和 WebSocket 都不受影响。
    function reset(pipe) {
        if (!pipe || !pipe.ctx) return 0;
        var list = pipe.sources;
        pipe.sources = [];
        // ★ 同上：清积压只清队列，时间轴要落在当前时钟，不能归零。
        pipe.nextTime = pipe.ctx.currentTime || 0;
        pipe.fresh = true;
        pipe.prevEnd = 0;
        pipe.lastTail = null;
        var dropped = 0;
        for (var i = 0; i < list.length; i++) {
            try { list[i].onended = null; list[i].stop(); dropped++; } catch (e) {}
        }
        try {
            var ctx = pipe.ctx;
            pipe.gain.gain.cancelScheduledValues(ctx.currentTime);
            pipe.gain.gain.value = pipe.baseGain;
        } catch (e0) {}
        return dropped;
    }

    /// 换输出目标：通话音频回环建立失败时要能立刻退回 ctx.destination，
    /// 不能把声音留在一个没人播的 MediaStreamDestination 上。
    function setSink(pipe, sink) {
        if (!pipe || !pipe.ctx) return false;
        var target = sink || pipe.ctx.destination;
        try { if (pipe.comp) pipe.comp.disconnect(); } catch (e) {}
        try { pipe.gain.disconnect(); } catch (e) {}
        try {
            if (pipe.comp) pipe.comp.connect(target);
            else pipe.gain.connect(target);
        } catch (e) { return false; }
        pipe.sink = target;
        return true;
    }

    /// 释放：通话退出必须走这里，避免节点和 ctx 泄漏。
    function dispose(pipe, closeCtx) {
        if (!pipe) return;
        try { stop(pipe, 0); } catch (e) {}
        try { pipe.gain.disconnect(); } catch (e) {}
        try { if (pipe.comp) pipe.comp.disconnect(); } catch (e) {}
        pipe.sources = [];
        if (closeCtx !== false && pipe.ctx && pipe.ctx.close) {
            try { pipe.ctx.close(); } catch (e) {}
        }
        pipe.ctx = null;
    }

    global.KewePcm = {
        create: create,
        push: push,
        stop: stop,
        reset: reset,
        setSink: setSink,
        dispose: dispose,
        playUntil: playUntil,
        decode: decode,
        constants: {
            DEFAULT_RATE: DEFAULT_RATE, BASE_LEAD: BASE_LEAD, MAX_LEAD: MAX_LEAD,
            INITIAL_LEAD: INITIAL_LEAD, LEAD_STEP: LEAD_STEP,
            MAX_PAD_SEC: MAX_PAD_SEC,
            FADE_IN_MS: FADE_IN_MS, FADE_OUT_MS: FADE_OUT_MS, JUMP_DELTA: JUMP_DELTA,
            LIMITER: LIMITER, AGC: AGC
        }
    };
})(typeof window !== 'undefined' ? window : globalThis);
