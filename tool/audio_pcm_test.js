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
const mains = started.filter(x => Math.abs(x.buf.duration - 0.02) < 1e-9);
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
ok(first.t >= ctx.currentTime + Pcm.constants.BASE_LEAD - 1e-6, '起播点落在 now+20ms，不再贴脸硬塞');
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
ok(pr.nextTime === 0 && pr.prevEnd === 0 && pr.sources.length === 0, 'reset 后时间轴归零');
ok(pr.ctx !== null, 'reset 不销毁上下文，麦克风/WebSocket 不受影响');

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
