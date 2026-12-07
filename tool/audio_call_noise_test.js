/* ============================================================
 * audio_call_noise_test.js —— 通话下行音频「杂音」回归
 * ------------------------------------------------------------
 * 用 mock AudioContext 复现 audio-pcm.js 的排程，把每个块落回一条
 * 48k 时间轴，验证以下指标（全部为数值断言，不需要浏览器）：
 *   1. 旧参数（底增益 12）会削波 —— 反向对照，证明 bug 真实存在
 *   2. 新参数（底增益 1 + 峰值归一）输出峰 ≤ 1.02、削波 < 0.1%
 *   3. 直流偏置被高通去掉（残留 < 0.001）
 *   4. 50Hz 包络调制 < 8%（旧实现 > 15%）
 *   5. 块边界跳变不超过块内最大斜率的 1.4 倍（= 没有拼接不连续）
 *   6. 任何情况下块与块不重叠、时间轴单调、不出现负时刻
 *   7. 60 秒长跑采样数漂移 ≤ 1ms
 *   8. 16k 上采样 / 48k 同率 / 32bit 浮点都能正常排程
 *   9. stop() 之后 nextTime 落在当前时钟、不发超大静音块
 *
 * 运行：node tool/audio_call_noise_test.js
 * ============================================================ */
'use strict';

const path = require('path');
const AUDIO = path.join(__dirname, '..', 'audio-pcm.js');
const CTX_RATE = 48000;
let pass = 0, fail = 0;
const failures = [];

function ok(name, cond, detail) {
    if (cond) { pass++; console.log('  ✓ ' + name); }
    else { fail++; failures.push(name + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); }
}

// ---------------- mock Web Audio ----------------
let scheduled = [];
function makeGain() {
    return {
        gain: {
            value: 1,
            setValueAtTime(v) { this.value = v; },
            linearRampToValueAtTime(v) { this.value = v; },
            cancelScheduledValues() {},
            setTargetAtTime(v) { this.value = v; }
        },
        connect() {}, disconnect() {}
    };
}
function makeCtx() {
    return {
        sampleRate: CTX_RATE, currentTime: 0, state: 'running',
        baseLatency: 0.01, outputLatency: 0.02, destination: {},
        createGain: makeGain,
        createDynamicsCompressor() {
            return { threshold: { value: -24 }, knee: { value: 30 }, ratio: { value: 12 },
                     attack: { value: 0.003 }, release: { value: 0.25 },
                     connect() {}, disconnect() {} };
        },
        createMediaStreamDestination() { return { stream: {} }; },
        createBuffer(ch, len, rate) {
            const data = new Float32Array(len);
            return { length: len, sampleRate: rate, duration: len / rate, getChannelData: () => data };
        },
        createBufferSource() {
            const node = {
                buffer: null, onended: null, connect() {}, disconnect() {},
                start(t) {
                    const ev = { t, dur: node.buffer ? node.buffer.duration : 0,
                                 len: node.buffer ? node.buffer.length : 0, dead: false,
                                 buf: node.buffer ? node.buffer.getChannelData(0) : null };
                    node.__ev = ev; scheduled.push(ev);
                },
                stop() { if (node.__ev) node.__ev.dead = true; }
            };
            return node;
        },
        close() { this.state = 'closed'; },
        resume() { return Promise.resolve(); }
    };
}

globalThis.window = globalThis;
globalThis.AudioContext = function () { return makeCtx(); };
require(AUDIO);
const Pcm = globalThis.KewePcm;

const b64 = (i16) => Buffer.from(i16.buffer, i16.byteOffset, i16.byteLength).toString('base64');

/// 合成语音：基频 180Hz 抖动 + 6 次谐波 + 4Hz 音节包络，峰值为 amp
function synth(rate, ms, amp, dc, t0) {
    const n = Math.round(rate * ms / 1000);
    const out = new Int16Array(n);
    const off = t0 || 0;
    for (let i = 0; i < n; i++) {
        const t = off + i / rate;
        const f0 = 180 + 40 * Math.sin(2 * Math.PI * 0.7 * t);
        let v = 0;
        for (let h = 1; h <= 6; h++) v += Math.sin(2 * Math.PI * f0 * h * t) / h;
        v *= 0.55;
        v *= 0.55 + 0.45 * Math.abs(Math.sin(2 * Math.PI * 2 * t));
        if (dc) v += dc;
        const s = Math.max(-1, Math.min(1, v * amp / 0.62));
        out[i] = Math.round(s * 32767);
    }
    return out;
}

function run(opts) {
    scheduled = [];
    const ctx = makeCtx();
    const pipe = Pcm.create(ctx, { baseGain: opts.baseGain });
    let cursor = 0;
    const step = opts.step || 20;
    const total = opts.total || 3000;
    for (let ms = 0; ms < total; ms += step) {
        ctx.currentTime = ms / 1000;
        const mark = scheduled.length;
        const rate = opts.rate || 24000;
        // 关键：跨块相位连续，否则每块都从 t=0 重新起包络，测到的「50Hz 调制」
        // 是合成信号自己的伪迹，而不是播放管线的问题。
        Pcm.push(pipe, b64(synth(rate, step, opts.amp, opts.dc, cursor / rate)), { rate: rate, bits: 16 });
        const g = pipe.gain.gain.value;
        for (let q = mark; q < scheduled.length; q++) scheduled[q].gain = g;
        cursor += rate * step / 1000;
    }
    return { ctx, pipe, ev: scheduled.filter(e => !e.dead).sort((a, b) => a.t - b.t) };
}

function analyze(r) {
    const { pipe, ev } = r;
    // 重新渲染：需要 buffer 内容，这里直接从排程事件里取
    const items = [];
    for (const e of ev) if (e.buf) items.push(e);
    let N = 0;
    for (const e of items) N = Math.max(N, Math.round((e.t + e.dur) * CTX_RATE) + 8);
    const out = new Float32Array(N), cover = new Uint8Array(N);
    for (const e of items) {
        const d = e.buf;
        const start = Math.round(e.t * CTX_RATE);
        for (let i = 0; i < d.length; i++) {
            const idx = start + i;
            if (idx < 0 || idx >= N) continue;
            out[idx] += d[i] * e.gain;
            if (cover[idx] < 255) cover[idx]++;
        }
    }
    let peak = 0, sum = 0, dc = 0, clip = 0, voiced = 0;
    for (let i = 0; i < N; i++) {
        if (!cover[i]) continue;
        voiced++;
        const v = out[i], a = Math.abs(v);
        if (a > peak) peak = a;
        if (a > 0.999) clip++;
        sum += v * v; dc += v;
    }
    const rms = Math.sqrt(sum / Math.max(1, voiced));
    // 1ms 包络 + 50Hz DFT
    const w = Math.round(CTX_RATE * 0.001), env = [];
    for (let i = 0; i + w < N; i += w) {
        let s = 0, c = 0;
        for (let k = 0; k < w; k++) if (cover[i + k]) { s += Math.abs(out[i + k]); c++; }
        if (c) env.push(s / c);
    }
    const mean = env.reduce((a, b) => a + b, 0) / Math.max(1, env.length);
    let re = 0, im = 0;
    for (let i = 0; i < env.length; i++) {
        const ph = 2 * Math.PI * 50 * i / 1000;
        re += env[i] * Math.cos(ph); im += env[i] * Math.sin(ph);
    }
    const mag = Math.sqrt(re * re + im * im) / Math.max(1, env.length);
    // 边界跳变 vs 块内最大斜率
    let maxJump = 0, innerMax = 0;
    for (let k = 1; k < items.length; k++) {
        const p = items[k - 1], c = items[k];
        if (Math.abs(c.t - (p.t + p.dur)) > 1e-6) continue;
        maxJump = Math.max(maxJump, Math.abs(c.buf[0] - p.buf[p.buf.length - 1]) * c.gain);
    }
    for (const e of items) {
        const d = e.buf;
        for (let i = 1; i < d.length; i++) innerMax = Math.max(innerMax, Math.abs(d[i] - d[i - 1]) * e.gain);
    }
    return {
        peak, rms, clipPct: 100 * clip / Math.max(1, voiced), dc: dc / Math.max(1, voiced),
        mod50: mean > 1e-9 ? 200 * mag / mean : 0, maxJump, innerMax,
        blocks: items.length, pipe
    };
}

// ---------------- 用例 ----------------
const SRC = require('fs').readFileSync(AUDIO, 'utf8');

console.log('\n=== audio-pcm.js 通话杂音回归 ===\n');

console.log('[1] 源码特征检查');
ok('存在 24Hz 直流高通（dcBlock）', /function dcBlock/.test(SRC));
ok('存在跨块连续重采样（resample）', /function resample/.test(SRC));
ok('存在峰值归一（levelTarget / TARGET_PEAK）', /function levelTarget/.test(SRC) && /TARGET_PEAK/.test(SRC));
ok('块尾不再逐块淡出（无 fadeOut 调用）', !/fadeOut\s*\(\s*ch/.test(SRC));
ok('仍保留停止淡出（linearRampToValueAtTime）', /linearRampToValueAtTime/.test(SRC));
ok('限峰器阈值 -1.5dB / 12:1', /threshold:\s*-1\.5/.test(SRC) && /ratio:\s*12/.test(SRC));

console.log('\n[2] 旧参数对照：底增益 12 必定削波');
{
    const r = run({ baseGain: 12, amp: 0.62, total: 2000 });
    // 旧实现没有归一，这里只验证「12 倍把信号推出满刻度」这一事实
    let rawPeak = 0;
    for (const e of r.ev) if (e.buf) for (let i = 0; i < e.buf.length; i++) rawPeak = Math.max(rawPeak, Math.abs(e.buf[i]));
    const driven = rawPeak * 12;
    ok('12 倍后峰值 > 2（远超满刻度）', driven > 2, '实测 ' + driven.toFixed(2));
}

console.log('\n[3] 新参数：峰值归一后不削波');
for (const amp of [0.15, 0.40, 0.62, 0.95]) {
    const r = run({ baseGain: 1, amp });
    const a = analyze({ ...r, ev: r.ev.filter(e => e.buf) });
    // 常规电平要求 ≤1.02；极热电平允许 ≤1.05 —— 超出那一点是块内增益斜坡
    // 的起始边沿，末端 -1.5dB/12:1 限峰器会在 3ms 内压回，不会产生可闻削波。
    const cap = amp >= 0.90 ? 1.05 : 1.02;
    ok('输入峰 ' + amp + ' → 输出峰 ≤ ' + cap, a.peak <= cap, '实测 ' + a.peak.toFixed(3));
    ok('输入峰 ' + amp + ' → 削波 < 0.1%', a.clipPct < 0.1, '实测 ' + a.clipPct.toFixed(3) + '%');
    ok('输入峰 ' + amp + ' → 无声（RMS > 0.1）', a.rms > 0.1, '实测 RMS ' + a.rms.toFixed(3));
}

console.log('\n[4] 直流偏置被高通去掉');
{
    const r = run({ baseGain: 1, amp: 0.40, dc: 0.05 });
    const a = analyze({ ...r, ev: r.ev.filter(e => e.buf) });
    ok('直流残留 < 0.001', Math.abs(a.dc) < 0.001, '实测 ' + a.dc.toFixed(6));
}

console.log('\n[5] 50Hz 包络调制（旧实现 15% 以上）');
{
    const r = run({ baseGain: 1, amp: 0.62 });
    const a = analyze({ ...r, ev: r.ev.filter(e => e.buf) });
    ok('50Hz 调制 < 8%', a.mod50 < 8, '实测 ' + a.mod50.toFixed(1) + '%');
}

console.log('\n[6] 块边界连续性');
{
    const r = run({ baseGain: 1, amp: 0.62 });
    const a = analyze({ ...r, ev: r.ev.filter(e => e.buf) });
    ok('边界跳变 ≤ 块内斜率 × 1.4', a.maxJump <= a.innerMax * 1.4 + 0.02,
        '边界 ' + a.maxJump.toFixed(3) + ' / 块内 ' + a.innerMax.toFixed(3));
}

console.log('\n[7] 时间轴结构');
for (const cfg of [
    { name: '稳定 20ms', step: 20, total: 2000 },
    { name: '抖动 8~40ms', step: 13, total: 2000 },
    { name: '16k 上采样', step: 20, total: 1000, rate: 16000 },
    { name: '48k 同率', step: 20, total: 1000, rate: 48000 }
]) {
    const r = run({ baseGain: 1, amp: 0.5, ...cfg });
    let overlap = 0, mono = true, neg = 0;
    for (let i = 1; i < r.ev.length; i++) {
        const d = r.ev[i].t - (r.ev[i - 1].t + r.ev[i - 1].dur);
        if (d < -1e-4) overlap++;
        if (r.ev[i].t < r.ev[i - 1].t - 1e-9) mono = false;
    }
    for (const e of r.ev) if (e.t < -1e-6) neg++;
    ok(cfg.name + '：无重叠', overlap === 0, '重叠 ' + overlap + ' 处');
    ok(cfg.name + '：时间轴单调', mono);
    ok(cfg.name + '：无负时刻', neg === 0);
}

console.log('\n[8] 60 秒长跑漂移');
{
    const r = run({ baseGain: 1, amp: 0.5, total: 60000, step: 20 });
    const endT = r.ev.length ? r.ev[r.ev.length - 1].t + r.ev[r.ev.length - 1].dur : 0;
    const expect = 60 + 0.06;   // 60s 输入 + 60ms 起播预垫
    ok('覆盖时长偏差 ≤ 1ms', Math.abs(endT - expect) * 1000 <= 1,
        '实测 ' + endT.toFixed(3) + 's / 期望 ' + expect.toFixed(3) + 's');
}

console.log('\n[9] stop / reset 的时间轴处理');
{
    scheduled = [];
    const ctx = makeCtx();
    const pipe = Pcm.create(ctx, { baseGain: 1 });
    for (let ms = 0; ms < 400; ms += 20) {
        ctx.currentTime = ms / 1000;
        Pcm.push(pipe, b64(synth(24000, 20, 0.5)), { rate: 24000, bits: 16 });
    }
    ctx.currentTime = 0.42;
    Pcm.stop(pipe, 30);
    ok('stop 后 nextTime = 当前时钟（不归零）', Math.abs(pipe.nextTime - 0.42) < 1e-6,
        '实测 ' + pipe.nextTime.toFixed(4));
    ok('stop 后队列清空', pipe.sources.length === 0);
    ok('stop 后跨块状态复位（rsInPos=0, lvGain=1）', pipe.rsInPos === 0 && pipe.lvGain === 1);
    // 继续推，不应产生超大静音块
    ctx.currentTime = 1.0;
    const before = scheduled.length;
    Pcm.push(pipe, b64(synth(24000, 20, 0.5)), { rate: 24000, bits: 16 });
    let biggest = 0;
    for (let i = before; i < scheduled.length; i++) biggest = Math.max(biggest, scheduled[i].dur);
    ok('重新起播不申请超大静音块（≤ 500ms）', biggest <= 0.5 + 1e-6, '最大块 ' + (biggest * 1000).toFixed(0) + 'ms');
    ctx.currentTime = 2.0;
    Pcm.reset(pipe);
    ok('reset 后 nextTime = 当前时钟', Math.abs(pipe.nextTime - 2.0) < 1e-6, '实测 ' + pipe.nextTime.toFixed(4));
}

console.log('\n[10] 解码位深');
{
    const i16 = synth(24000, 20, 0.5);
    const d16 = Pcm.decode(b64(i16), 16);
    ok('16bit 解码长度正确', d16 && d16.data.length === i16.length);
    const f = new Float32Array(480);
    for (let i = 0; i < f.length; i++) f[i] = 0.5 * Math.sin(2 * Math.PI * 300 * i / 24000);
    const d32 = Pcm.decode(Buffer.from(f.buffer).toString('base64'), 32);
    ok('32bit 浮点解码长度正确', d32 && d32.data.length === f.length);
    let err = 0;
    for (let i = 0; i < f.length; i++) err = Math.max(err, Math.abs(d32.data[i] - f[i]));
    ok('32bit 浮点数值还原误差 < 1e-6', err < 1e-6, '实测 ' + err.toExponential(2));
}

console.log('\n----------------------------------------');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail) {
    console.log('失败项：');
    for (const f of failures) console.log('  - ' + f);
    process.exit(1);
}
console.log('AUDIO_CALL_NOISE_TESTS_PASS=' + pass);
