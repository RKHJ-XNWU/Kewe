/* ============================================================
 * audio-pcm.js — 通话下行 PCM 的唯一播放管线
 * ------------------------------------------------------------
 * 语音通话（dsc-duplex.js）与音视频通话（dsc-realtime-video.js）
 * 共用本模块，不再各自维护一份 playPcm。同声传译（dsc-interpret.js）
 * 保持原实现不动：它是本次修复的干净回归基线。
 *
 * 解决的问题：
 *   1) 起播点不连续：旧代码在帧迟到时把起点直接跳到 now+playHead，
 *      恢复后又因为 playHead 回落与上一块重叠 —— 空档与叠加每 20ms
 *      出现一次，听感就是滋滋 + 偶发爆音。这里改为 nextTime 连续，
 *      欠载补静音，永不重叠。
 *   2) 采样率/位深写死：旧代码一律按 24k/int16 解码，忽略上游声明。
 *      这里读消息里的 rate/bits，显式标记，并在日志里打印来源率 → 目标率。
 *   3) 实例泄漏：dispose() 负责 stop → disconnect → 清队列。
 *
 * 2026-12-07 第二轮（本次）—— 针对「滋滋 / 电流声 / 喇叭破音」：
 *   A) ★ 底增益 12 倍（+21.6dB）是破音主因。离线复现：12 倍之后输出峰值
 *      达 6.9（+16.8dBFS），59% 的样本被 12:1 限峰器压成一条平线 ——
 *      峰值全削平听感就是喇叭破音，静音段底噪同倍抬高听感就是持续沙沙。
 *      现改为「底增益 1.0 + 峰值归一（目标 0.90）」，响度与原来限峰后的
 *      输出基本一致，但全程不进削波区。
 *   B) ★ 每块 3ms 块尾淡出 + 6ms 块首淡入 = 每秒 50 次掐音量，
 *      频谱上就是一条 50Hz 包络调制 —— 正是用户听到的「电流声/嗡嗡」。
 *      现删除逐块淡变，只在真实空档（gap>20ms）与起播时淡入。
 *   C) ★ 24k→48k 若交给每块独立重采样，块首会有一次滤波器瞬态，
 *      20ms 一次同样是 50Hz 嗡声。现改为跨块连续线性重采样
 *      （用累计输入位置定位输出样本，长期速率精确，不漂移）。
 *   D) ★ 直流偏置被放大后会把扬声器推在直流上，听感是持续电流声。
 *      现在解码后先做 24Hz 一阶高通（跨块保状态），去掉直流与次低频。
 *   E) 电平增益在块内做线性斜坡（块尾值 = 本块目标），
 *      块与块之间不产生增益台阶，避免句间「咔」声。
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
    var FADE_OUT_MS = 3;          // 仅供外部常量兼容，块尾已不再淡出（见 B）
    var STOP_FADE_MS = 30;

    // ---- 电平归一（替代固定底增益）----
    var TARGET_PEAK = 0.90;       // 归一目标：-0.9dBFS，留 1dB 余量给重采样过冲
    var LEVEL_MIN = 0.30;         // 最狠衰减 -10.5dB
    var LEVEL_MAX = 6.0;          // 最多补 15.6dB：小声说话能拉满，同时比原来的 12 倍少 6dB 底噪
    var ENV_ATTACK = 0.80;        // 包络快攻：新峰值几乎立刻进包络，压住过冲
    var ENV_RELEASE = 0.06;       // 包络慢放：句内不抖，句间才回落
    var GATE_RMS = 0.0018;        // 噪声门（约 -55dBFS）：静音块不参与电平判定
    var GATE_PEAK = 0.006;

    // ---- 直流 / 次低频高通 ----
    var DC_FC = 24;               // 24Hz 以下全部砍掉：直流偏置与手机喇叭放不出的隆隆

    var LIMITER = { threshold: -1.5, knee: 6, ratio: 12, attack: 0.003, release: 0.25 };
    // 兼容旧字段名（外部若读过 constants.AGC 不会拿到 undefined）
    var AGC = { minRms: GATE_RMS, minPeak: GATE_PEAK, targetPeak: TARGET_PEAK,
                maxBoost: LEVEL_MAX, holdMs: 450 };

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

    /// 一阶高通（直流阻断）：y[n] = x[n] - x[n-1] + R*y[n-1]
    /// 状态跨块保存，块与块之间不会出现滤波器重新起振的瞬态。
    function dcBlock(pipe, ch, rate) {
        var n = ch.length;
        if (!n) return;
        if (pipe.dcRate !== rate) {
            pipe.dcRate = rate;
            pipe.dcR = 1 - 2 * Math.PI * DC_FC / rate;
            if (!(pipe.dcR > 0.9 && pipe.dcR < 1)) pipe.dcR = 0.995;
        }
        var R = pipe.dcR;
        var x1 = pipe.dcX || 0;
        var y1 = pipe.dcY || 0;
        for (var i = 0; i < n; i++) {
            var x = ch[i];
            var y = x - x1 + R * y1;
            x1 = x;
            y1 = y;
            ch[i] = y;
        }
        // 数值保护：极端输入下防止一阶高通的长尾把状态推到 inf
        if (!isFinite(x1) || !isFinite(y1)) { x1 = 0; y1 = 0; }
        pipe.dcX = x1;
        pipe.dcY = y1;
    }

    /// 峰值归一的增益：只用本块峰值推进「快攻慢放」包络，再换算成增益。
    /// 不返回 1 表示「不处理」—— 每个块都必须乘，否则增益在 1 与目标之间跳变。
    function levelTarget(pipe, ch) {
        var n = ch.length;
        if (!n) return pipe.lvGain || 1;
        var peak = 0, sum = 0;
        for (var i = 0; i < n; i++) {
            var v = ch[i] < 0 ? -ch[i] : ch[i];
            if (v > peak) peak = v;
            sum += ch[i] * ch[i];
        }
        var rms = Math.sqrt(sum / n);
        var voiced = rms >= GATE_RMS && peak >= GATE_PEAK;
        var env = pipe.lvEnv || 0;
        if (!env) env = Math.max(peak, GATE_PEAK);      // 首块直接用自身峰值，不起播爆音
        if (voiced) {
            if (peak > env) env += (peak - env) * ENV_ATTACK;  // 快攻：压住峰值过冲
            else env += (peak - env) * ENV_RELEASE;            // 慢放：句内不抖
            pipe.lvLast = Date.now();
        } else {
            // 静音/底噪：包络向噪声门回落，绝不把静音放大成沙沙声
            env += (GATE_PEAK - env) * 0.02;
            if (env < GATE_PEAK) env = GATE_PEAK;
        }
        pipe.lvEnv = env;
        var base = Number(pipe.baseGain) || 1;
        var post = env * base;
        if (!(post > 1e-6)) return 1;
        var g = TARGET_PEAK / post;
        if (g < LEVEL_MIN) g = LEVEL_MIN;
        if (g > LEVEL_MAX) g = LEVEL_MAX;
        return g;
    }

    /// 在块内做线性增益斜坡：从上一块末值过渡到本块目标值。
    /// 块内连续 → 块边界没有台阶，不会出现每秒 50 次的「咔/嗡嗡」。
    function applyGain(pipe, ch, g) {
        var n = ch.length;
        var prev = (pipe.lvGain === undefined || pipe.lvGain === null) ? g : pipe.lvGain;
        if (Math.abs(g - prev) < 1e-4) {
            if (Math.abs(g - 1) > 1e-6) for (var j = 0; j < n; j++) ch[j] *= g;
            pipe.lvGain = g;
            return;
        }
        var d = (g - prev) / (n > 1 ? n - 1 : 1);
        var cur = prev;
        for (var i = 0; i < n; i++) {
            ch[i] *= cur;
            cur += d;
        }
        pipe.lvGain = g;
    }

    /// 跨块连续重采样：srcRate → ctxRate。
    /// 输出样本序号 idx 在整通电话内单调递增，位置 = idx × ratio（输入采样坐标）。
    /// 每一块只产出「左右邻居都已在手」的那些采样点：
    ///   · 本块内位置 p ∈ [-1, n-1]，负值用上一块末样本 + 本块首样本插值，
    ///     这样上一块最后差的那一个点会在本块开头补齐，块与块之间严丝合缝；
    ///   · p 需要 p+1 的样本时留给下一块，绝不拿「重复上一个样本」凑数
    ///     （那会在每个块尾留半个样本的台阶 = 50Hz 咔哒声）。
    /// idx 按 ratio 递增，长期速率精确等于 ctxRate/srcRate，不会慢放漂移。
    function resample(pipe, ch, srcRate, ctxRate) {
        var n = ch.length;
        if (!n) return ch;
        if (srcRate === ctxRate) {
            pipe.rsInPos = (pipe.rsInPos || 0) + n;
            pipe.rsPrev = ch[n - 1];
            pipe.rsOutIdx = pipe.rsOutIdx || 0;
            return ch;
        }
        var ratio = srcRate / ctxRate;
        if (!(ratio > 0)) ratio = 1;
        var startPos = pipe.rsInPos || 0;
        var endPos = startPos + n;
        var idx = pipe.rsOutIdx || 0;

        // ext[0] = 上一块最后一个样本（历史点），ext[1..n] = 本块
        var ext = new Float32Array(n + 1);
        ext[0] = (pipe.rsPrev === undefined || pipe.rsPrev === null) ? ch[0] : pipe.rsPrev;
        ext.set(ch, 1);

        var out = [];
        for (;;) {
            var pos = idx * ratio;
            var p = pos - startPos;                   // 相对本块起点，可低至 -1
            if (p > n - 1 + 1e-9) break;              // 下一个点要下一块的样本
            if (p < -1 - 1e-9) { idx++; continue; }   // 落后过多：跳过（不应发生）
            var x = p + 1;                            // ext 坐标，∈ [0, n]
            var i0 = Math.floor(x + 1e-9);
            if (i0 < 0) i0 = 0;
            if (i0 > n) i0 = n;
            var f = x - i0;
            if (f < 0) f = 0;
            if (f > 1) f = 1;
            var s0 = ext[i0];
            var s1 = (i0 + 1 <= n) ? ext[i0 + 1] : s0;
            out.push(s0 + (s1 - s0) * f);
            idx++;
        }
        pipe.rsInPos = endPos;
        pipe.rsOutIdx = idx;
        pipe.rsPrev = ch[n - 1];
        if (!out.length) return new Float32Array(1);
        var arr = new Float32Array(out.length);
        for (var k = 0; k < out.length; k++) arr[k] = out[k];
        return arr;
    }

    /// 一条播放管线 = 一个 ctx + 入口增益 + 限峰 + 一条排程队列。
    function create(ctx, opts) {
        opts = opts || {};
        var baseGain = Number(opts.baseGain);
        if (!(baseGain > 0)) baseGain = 1;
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
            sink: sink,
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
            // 跨块状态
            dcX: 0, dcY: 0, dcRate: 0, dcR: 0.995,
            rsInPos: 0, rsPrev: null, rsOutIdx: 0,
            lvEnv: 0, lvGain: 1, lvLast: 0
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

        // ① 直流阻断（跨块状态）→ ② 峰值归一 → ③ 重采样到 ctxRate
        dcBlock(pipe, dec.data, srcRate);
        var lv = levelTarget(pipe, dec.data);
        applyGain(pipe, dec.data, lv);
        if (lv > 1.01 || lv < 0.99) pipe.stats.agc++;
        var data = resample(pipe, dec.data, srcRate, ctxRate);

        if (!pipe.rateNote) {
            pipe.rateNote = srcRate + ' → ' + ctxRate + '（跨块连续线性重采样）';
            try {
                if (global.console && console.log) {
                    console.log('[KEWE/AUDIO] 下行采样率 ' + pipe.rateNote +
                        ' / ' + dec.bits + 'bit / 归一 ' + TARGET_PEAK);
                }
            } catch (e) {}
        }

        // AudioBuffer 直接按 ctxRate 建：块内已经是目标采样率，
        // 不再交给浏览器逐块重采样（那会在块首留一次滤波器瞬态 = 50Hz 嗡声）。
        var buf;
        try {
            buf = pipe.ctx.createBuffer(1, data.length, ctxRate);
        } catch (e) {
            // 申请失败如实返回 false，由调用方报错，绝不静默吞掉
            return false;
        }
        var ch = buf.getChannelData(0);
        ch.set(data);

        var now = nowOf(pipe);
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
        // ★ 只按「时间轴空档」判定是否需要淡入。
        //   旧实现还比较相邻样本差（JUMP_DELTA），可在 24k 高频内容下
        //   每块都判成跳变 → 每块都淡入 → 又变回 50Hz 幅度调制。
        //   现在重采样跨块连续，样本本来就是连续的，不需要再靠比较值猜测。
        var jump = (pipe.lastTail === null) || (gap > 0.020);
        if (jump) { fadeIn(ch, FADE_IN_MS, ctxRate); pipe.stats.seams++; }
        // 块尾不再淡出（见文件头 B 条）。停止/打断时的淡出在 stop() 里做。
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

    function fadeIn(ch, ms, rate) {
        var n = Math.min(Math.floor(rate * ms / 1000), ch.length >> 1);
        for (var i = 0; i < n; i++) ch[i] *= i / n;
    }

    /// 清空跨块状态：起播/停止/重置后必须从头开始，不能带着上一通电话的
    /// 残留（直流状态、重采样历史、电平包络），否则第一块会有偏移或爆音。
    function resetState(pipe) {
        pipe.dcX = 0; pipe.dcY = 0;
        pipe.rsInPos = 0; pipe.rsPrev = null; pipe.rsOutIdx = 0;
        pipe.lvEnv = 0; pipe.lvGain = 1; pipe.lvLast = 0;
        pipe.lastTail = null;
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
        resetState(pipe);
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
        resetState(pipe);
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
            FADE_IN_MS: FADE_IN_MS, FADE_OUT_MS: FADE_OUT_MS, JUMP_DELTA: 0,
            LIMITER: LIMITER, AGC: AGC,
            TARGET_PEAK: TARGET_PEAK, LEVEL_MIN: LEVEL_MIN, LEVEL_MAX: LEVEL_MAX,
            DC_FC: DC_FC
        }
    };
})(typeof window !== 'undefined' ? window : globalThis);
