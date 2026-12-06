/* audio_pcm_test.js — 公共播放管线的纯逻辑单测
 * 不依赖浏览器：用最小 AudioContext 替身验证解码/淡变/排程连续/欠载补静音。
 * 运行：node tool/audio_pcm_test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0;
function ok(cond, msg) {
    if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
    pass++;
}

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'audio-pcm.js'), 'utf8');
const sandbox = { console, setTimeout, Buffer, Float32Array, Uint8Array, Int32Array, Math, Date };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const Pcm = sandbox.KewePcm;
ok(!!Pcm, 'KewePcm 已加载');

// ---------- 解码：位深必须显式 ----------
function b64Of(bytes) { return Buffer.from(bytes).toString('base64'); }
function i16Bytes(vals) {
    const b = Buffer.alloc(vals.length * 2);
    vals.forEach((v, i) => {
        const x = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
        b.writeInt16LE(x, i * 2);
    });
    return b;
}
const d16 = Pcm.decode(b64Of(i16Bytes([0.5, -0.5, 0, 0.999])), 16);
ok(d16.bits === 16, 'int16 位深标记');
ok(Math.abs(d16.data[0] - 16383 / 32768) < 1e-4, 'int16 0.5 解出 0.4999');
ok(Math.abs(d16.data[1] + 16384 / 32768) < 1e-4, 'int16 -0.5 解出 -0.5');
ok(d16.data[2] === 0, 'int16 零值');

const f32 = Buffer.alloc(4 * 2);
f32.writeFloatLE(0.25, 0);
f32.writeFloatLE(-0.75, 4);
const d32 = Pcm.decode(b64Of(f32), 32);
ok(d32.bits === 32, '32bit 走 float 分支，不是 int16');
ok(Math.abs(d32.data[0] - 0.25) < 1e-7 && Math.abs(d32.data[1] + 0.75) < 1e-7, 'float32 数值正确');
ok(d32.data.length === 2, 'float32 长度 = 字节/4');

// 同一段字节按 16bit 与 32bit 解出的长度不同，证明没有隐式假设
const same = b64Of(f32);
ok(Pcm.decode(same, 16).data.length === 4 && Pcm.decode(same, 32).data.length === 2,
   '同字节按不同位深解码得到不同样本数');

// ---------- AudioContext 替身 ----------
let started = [];
function makeCtx(rate) {
    const ctx = {
        sampleRate: rate,
        currentTime: 0,
        createBuffer(ch, len, sr) {
            const data = new Float32Array(len);
            return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => data };
        },
        createGain() {
            return {
                gain: {
                    value: 1,
                    cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {}
                },
                connect() {}, disconnect() {}
            };
        },
        createDynamicsCompressor() { return { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {}, disconnect() {} }; },
        createBufferSource() {
            const s = { buffer: null, connect() {}, disconnect() {}, onended: null, start(t) { started.push({ t, buf: s.buffer }); }, stop() {} };
            return s;
        },
        destination: { connect() {}, disconnect() {} },
        close() { ctx.closed = true; }
    };
    return ctx;
}

const ctx = makeCtx(48000);
const pipe = Pcm.create(ctx, { baseGain: 1.12 });
ok(!!pipe.gain && !!pipe.comp, '入口增益与限峰只此一处');

// ---------- 排程连续：绝不重叠 ----------
started = [];
const chunk = b64Of(i16Bytes(new Array(480).fill(0.3))); // 480 样本 @24k = 20ms
let prevEnd = 0;
for (let i = 0; i < 6; i++) {
    ctx.currentTime += 0.020;
    ok(Pcm.push(pipe, chunk, { rate: 24000, bits: 16 }), 'push 成功 #' + i);
}
const mains = started.filter(x => x.buf.sampleRate === 24000);
ok(mains.length === 6, '6 次 push 产生 6 个音频块（静音补齐块另计）');
for (let i = 1; i < mains.length; i++) {
    const start = mains[i].t;
    const pEnd = mains[i - 1].t + mains[i - 1].buf.duration;
    ok(start >= pEnd - 1e-6, '第 ' + i + ' 块不起播在上一块之前（无重叠相加）');
    ok(Math.abs(start - pEnd) < 1e-6, '第 ' + i + ' 块与上一块首尾相接');
}
ok(pipe.rateNote.includes('24000 → 48000'), '日志打印来源率 → 目标率');

// ---------- 欠载补静音：迟到时插入静音而不是跳播 ----------
started = [];
pipe.nextTime = 0; pipe.prevEnd = 0; pipe.lastTail = null;
ctx.currentTime = 0.5;          // 时间轴突然落后 500ms（后台回来/网络停顿）
const before = pipe.stats.underruns;
ok(Pcm.push(pipe, chunk, { rate: 24000, bits: 16 }), '欠载后 push 仍成功');
ok(pipe.stats.underruns === before + 1, '欠载被计数');
const first = started[started.length - 1];
ok(first.t >= ctx.currentTime + Pcm.constants.INITIAL_LEAD - 1e-6,
   '起播点落在 now+初始预缓冲（60ms），不再贴脸硬塞');
ok(pipe.lead > Pcm.constants.INITIAL_LEAD, '真实欠载后预缓冲自动抬高');
ok(pipe.nextTime > first.t, '时间轴继续推进，没有停住');

// ---------- 块尾淡出：末样本必须收敛到 0 ----------
const buf = started[started.length - 1].buf;
const ch = buf.getChannelData(0);
ok(Math.abs(ch[ch.length - 1]) < 1e-4, '块尾做了淡出（末样本≈0）');
ok(Math.abs(ch[ch.length - 100]) > 0.1, '淡出只覆盖末尾 3ms（24k 下约 72 样本），不吞正文');

// ---------- 默认 24k / 16bit ----------
const p2 = Pcm.create(makeCtx(48000), {});
ok(Pcm.push(p2, chunk, {}), '缺省 meta 也能播');
ok(p2.rateNote.includes('24000 → 48000'), '缺省按 24000 声明');

// ---------- 视频通话可单独加厚抖动缓冲，且不改变语音默认值 ----------
const vctx = makeCtx(48000);
const vpipe = Pcm.create(vctx, { initialLead: 0.120, minLead: 0.080, maxLead: 0.300 });
ok(Math.abs(vpipe.lead - 0.120) < 1e-9, '视频初始预缓冲 120ms');
started = [];
vctx.currentTime = 1.0;
ok(Pcm.push(vpipe, chunk, { rate: 24000, bits: 16 }), '视频首块成功');
const vfirst = started.filter(x => x.buf.sampleRate === 24000)[0];
ok(vfirst && vfirst.t >= 1.120 - 1e-6, '视频首块起播在 now+120ms');
vctx.currentTime = 2.0; // 模拟一次明显欠载
Pcm.push(vpipe, chunk, { rate: 24000, bits: 16 });
ok(vpipe.lead > 0.120 && vpipe.lead <= 0.300 + 1e-9, '视频欠载后预缓冲在 120~300ms 内自适应');
ok(vpipe.minLead === 0.080 && vpipe.maxLead === 0.300, '视频预缓冲上下限可配置');
ok(p2.initialLead === Pcm.constants.INITIAL_LEAD && p2.maxLead === Pcm.constants.MAX_LEAD,
   '语音通话默认 60~180ms 不变');

// ---------- dispose 释放 ----------
const p3 = Pcm.create(makeCtx(48000), {});
Pcm.push(p3, chunk, { rate: 24000, bits: 16 });
Pcm.dispose(p3, true);
ok(p3.ctx === null, 'dispose 后 ctx 引用清空');
ok(p3.sources.length === 0, 'dispose 后节点队列清空');


// ---------- 切后台 reset：积压丢弃、时间轴归零、上下文保留 ----------
const pr = Pcm.create(makeCtx(48000), { baseGain: 1 });
Pcm.push(pr, b64Of(i16Bytes([0.2, 0.2, 0.2, 0.2, 0.2, 0.2])), { rate: 24000, bits: 16 });
Pcm.push(pr, b64Of(i16Bytes([0.3, 0.3, 0.3, 0.3, 0.3, 0.3])), { rate: 24000, bits: 16 });
const backlog = pr.sources.length;
ok(backlog > 0, 'reset 前存在积压块');
const dropped = Pcm.reset(pr);
ok(dropped === backlog, 'reset 丢弃全部积压块');
ok(pr.prevEnd === 0 && pr.sources.length === 0, 'reset 后积压队列清空');
ok(Math.abs(pr.nextTime - pr.ctx.currentTime) < 1e-9,
   'reset 后时间轴对齐当前播放时钟，绝不归零（归零会让长通话补静音按通话总时长膨胀）');
ok(pr.ctx !== null, 'reset 不销毁上下文，麦克风/WebSocket 不受影响');

// ---------- 长通话回归：90 分钟处打断，补静音不得随通话时长膨胀 ----------
// 旧实现 stop() 把 nextTime 归零，下一帧按 (now+20ms-0) 申请静音块：
// 90 分钟 = 2.6 亿样本 ≈ 989 MB，createBuffer 抛错后每一帧都失败 →
// 字幕继续、声音永久消失（用户反馈的「打一个半小时后只出字不说话」）。
const cl = makeCtx(48000);
const pl = Pcm.create(cl, { baseGain: 1 });
cl.currentTime = 90 * 60;                 // 通话已进行 90 分钟
let maxBufLen = 0;
const origCreate = cl.createBuffer;
cl.createBuffer = function (ch, len, sr) {
    if (len > maxBufLen) maxBufLen = len;
    return origCreate.call(cl, ch, len, sr);
};
Pcm.stop(pl, 0);                          // 90 分钟处被打断（barge-in / 切后台）
ok(pl.nextTime > 0, 'stop 后 nextTime 仍是绝对播放时钟，不归零');
ok(Pcm.push(pl, chunk, { rate: 24000, bits: 16 }), '90 分钟处打断后仍能继续出声');
ok(maxBufLen <= cl.sampleRate * Pcm.constants.MAX_PAD_SEC + 1,
   '补静音块 ≤ 0.5s（实测 ' + maxBufLen + ' 样本），不随通话时长膨胀');
ok(Math.abs(pl.nextTime - cl.currentTime) <= Pcm.constants.MAX_LEAD + 0.03,
   '时间轴继续贴着播放时钟推进，且预缓冲不超过上限');

// 8 小时通话同样不膨胀
const c8 = makeCtx(48000);
const p8 = Pcm.create(c8, {});
c8.currentTime = 8 * 3600;
let maxBufLen8 = 0;
const origCreate8 = c8.createBuffer;
c8.createBuffer = function (ch, len, sr) {
    if (len > maxBufLen8) maxBufLen8 = len;
    return origCreate8.call(c8, ch, len, sr);
};
Pcm.stop(p8, 0);
ok(Pcm.push(p8, chunk, { rate: 24000, bits: 16 }), '8 小时处打断后仍能继续出声');
ok(maxBufLen8 <= c8.sampleRate * Pcm.constants.MAX_PAD_SEC + 1,
   '8 小时通话补静音块仍 ≤ 0.5s（实测 ' + maxBufLen8 + ' 样本）');

// 全时长模拟：90 分钟里每分钟打断一次、每小时切一次后台，必须持续出声
const cs = makeCtx(48000);
const ps = Pcm.create(cs, {});
let failCount = 0;
for (let minute = 1; minute <= 90; minute++) {
    cs.currentTime = minute * 60;
    if (minute % 10 === 0) Pcm.reset(ps); else Pcm.stop(ps, 0);   // 切后台 / 用户打断
    for (let k = 0; k < 10; k++) {
        if (!Pcm.push(ps, chunk, { rate: 24000, bits: 16 })) failCount++;
        cs.currentTime += 0.02;
    }
}
ok(failCount === 0, '90 分钟逐分钟打断 + 切后台，播放始终不中断（失败 ' + failCount + ' 次）');

// 8 小时：每小时切一次后台
const c8s = makeCtx(48000);
const p8s = Pcm.create(c8s, {});
let fail8 = 0;
for (let hour = 1; hour <= 8; hour++) {
    c8s.currentTime = hour * 3600;
    Pcm.reset(p8s);
    for (let k = 0; k < 50; k++) {
        if (!Pcm.push(p8s, chunk, { rate: 24000, bits: 16 })) fail8++;
        c8s.currentTime += 0.02;
    }
}
ok(fail8 === 0, '8 小时逐小时切后台，播放始终不中断（失败 ' + fail8 + ' 次）');

// ---------- 自适应人声增益：弱句补，强句不补，静音不补 ----------
const cAgc = makeCtx(48000);
const pAgc = Pcm.create(cAgc, { baseGain: 8 });
started = [];
const quiet = b64Of(i16Bytes(new Array(480).fill(0.02)));
ok(Pcm.push(pAgc, quiet, { rate: 24000, bits: 16 }), '弱句仍可播放');
const quietBuf = started[started.length - 1].buf.getChannelData(0);
ok(quietBuf[300] > 0.02, '弱句被自适应增益拉高（' + quietBuf[300].toFixed(3) + '）');
ok(pAgc.stats.agc > 0, '自适应增益命中计数');
const cLoud = makeCtx(48000);
const pLoud = Pcm.create(cLoud, { baseGain: 8 });
started = [];
Pcm.push(pLoud, b64Of(i16Bytes(new Array(480).fill(0.5))), { rate: 24000, bits: 16 });
const loudBuf = started[started.length - 1].buf.getChannelData(0);
ok(Math.abs(loudBuf[300] - 0.5) < 0.03, '正常响度句不被额外放大（' + loudBuf[300].toFixed(3) + '）');
const cSil = makeCtx(48000);
const pSil = Pcm.create(cSil, { baseGain: 8 });
started = [];
Pcm.push(pSil, b64Of(i16Bytes(new Array(480).fill(0))), { rate: 24000, bits: 16 });
ok(pSil.stats.agc === 0, '静音不触发自适应增益');

// ---------- 回声门控必须计入系统输出延迟 ----------
const cLat = makeCtx(48000);
cLat.currentTime = 1.0;
cLat.outputLatency = 0.12;
const pLat = Pcm.create(cLat, {});
pLat.nextTime = 1.05;
const tLat = Date.now();
const untilLat = Pcm.playUntil(pLat);
const latDelta = untilLat - tLat;
ok(latDelta >= 165 && latDelta <= 190,
   'playUntil = 剩余 50ms + 输出延迟 120ms（实测 ' + latDelta + 'ms）');

// ---------- 通话脚本确实走这条管线 ----------
const duplex = fs.readFileSync(path.join(root, 'dsc-duplex.js'), 'utf8');
const video = fs.readFileSync(path.join(root, 'dsc-realtime-video.js'), 'utf8');
const interpret = fs.readFileSync(path.join(root, 'dsc-interpret.js'), 'utf8');
ok(duplex.includes('KewePcm.push') && video.includes('KewePcm.push'), '两条通话链路都用公共管线');
ok(!/createBuffer\(1, n, OUT_RATE\)/.test(duplex), '语音通话不再写死下游解码的 OUT_RATE');
ok(!/createBuffer\(1, n, OUT_RATE\)/.test(video), '视频通话不再写死下游解码的 OUT_RATE');
ok(!/var t = prevEnd;[\s\S]{0,200}t = now \+ D\.playHead/.test(duplex), '语音通话不再欠载跳播');
ok(!/var start = prevEnd;[\s\S]{0,220}start = now \+ V\.playHead/.test(video), '视频通话不再欠载跳播');
ok(duplex.includes('playPcm(b64, rate, bits)'), '语音通话把上游 rate/bits 传下来');
ok(video.includes('playPcm(b64, rate, bits)'), '视频通话把上游 rate/bits 传下来');
ok(!interpret.includes('KewePcm'), '同传未接入公共管线，仍是独立基线（本次不动）');
ok(duplex.includes('KewePcm.reset') && video.includes('KewePcm.reset'), '切后台/回前台清下行积压');

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const idxPcm = html.indexOf('audio-pcm.js');
const idxVideo = html.indexOf('dsc-realtime-video.js');
ok(idxPcm > 0 && idxPcm < idxVideo, 'audio-pcm.js 在通话脚本之前加载');

console.log('AUDIO_PCM_TEST_PASS=' + pass);
