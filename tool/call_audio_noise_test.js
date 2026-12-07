/* tool/call_audio_noise_test.js —— 通话下行链路杂音回归
 *
 * 不依赖真机/浏览器：用 mock AudioContext 跑 audio-pcm.js 的真实排程逻辑，
 * 检查三件与「杂音」直接相关的事：
 *   1) 连续帧之间排程时刻严格首尾相接（无重叠、无空档）——重叠=梳状滤波，空档=滋滋
 *   2) 每个 20ms 块末尾不再被淡出到 0（旧实现每秒 50 次掐音量 = 50Hz 嗡嗡颗粒）
 *   3) 欠载补的是静音，且时间轴不会被拉回 0（长通话永久静音的根因）
 *
 * 运行：node tool/call_audio_noise_test.js
 */
'use strict';
global.window = global;
require('../audio-pcm.js');

function mockCtx(rate) {
    var ctx = {
        sampleRate: rate || 48000,
        currentTime: 0,
        destination: { __sink: true },
        buffers: [],
        sources: [],
        createGain: function () {
            return { gain: { value: 1, cancelScheduledValues: function () {}, setValueAtTime: function () {},
                             linearRampToValueAtTime: function () {}, setTargetAtTime: function () {} },
                     connect: function () {}, disconnect: function () {} };
        },
        createDynamicsCompressor: function () {
            return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 1 },
                     attack: { value: 0 }, release: { value: 0 },
                     connect: function () {}, disconnect: function () {} };
        },
        createBuffer: function (ch, len, sr) {
            var data = new Float32Array(len);
            var buf = { numberOfChannels: ch, length: len, sampleRate: sr,
                        duration: len / sr, getChannelData: function () { return data; } };
            ctx.buffers.push(buf);
            return buf;
        },
        createBufferSource: function () {
            var src = { buffer: null, startedAt: null,
                        connect: function () {}, disconnect: function () {},
                        start: function (t) { src.startedAt = t; }, stop: function () {} };
            ctx.sources.push(src);
            return src;
        }
    };
    return ctx;
}

function pcm16B64(samples) {
    var buf = Buffer.alloc(samples.length * 2);
    for (var i = 0; i < samples.length; i++) {
        var v = Math.max(-1, Math.min(1, samples[i]));
        buf.writeInt16LE(v < 0 ? Math.round(v * 32768) : Math.round(v * 32767), i * 2);
    }
    return buf.toString('base64');
}

var fails = 0;
function check(name, ok, detail) {
    console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail ? '  ' + detail : ''));
    if (!ok) fails++;
}

// ---------- 1) 连续帧排程连续 ----------
(function () {
    var ctx = mockCtx(48000);
    var pipe = KewePcm.create(ctx, { baseGain: 2.0 });
    var SR_IN = 24000, n = 480;             // 20ms @24k
    var phase = 0;
    for (var f = 0; f < 40; f++) {
        var chunk = new Float32Array(n);
        for (var i = 0; i < n; i++) {
            chunk[i] = 0.3 * Math.sin(2 * Math.PI * 440 * (phase + i) / SR_IN);
        }
        phase += n;
        var ok = KewePcm.push(pipe, pcm16B64(chunk), { rate: SR_IN, bits: 16 });
        if (!ok) { check('第 ' + f + ' 帧排程', false); return; }
        ctx.currentTime += 0.02;            // 模拟实时到达
    }
    var list = ctx.sources.filter(function (s) { return s.startedAt !== null; });
    var maxGap = 0, maxOverlap = 0;
    for (var k = 1; k < list.length; k++) {
        var prevEnd = list[k - 1].startedAt + (list[k - 1].buffer ? list[k - 1].buffer.duration : 0);
        var d = list[k].startedAt - prevEnd;
        if (d > maxGap) maxGap = d;
        if (-d > maxOverlap) maxOverlap = -d;
    }
    check('40 帧排程无重叠', maxOverlap < 1e-6, 'maxOverlap=' + maxOverlap.toFixed(6) + 's');
    check('40 帧排程首尾相接（含补白块）', maxGap < 1e-6, 'maxGap=' + maxGap.toFixed(6) + 's');
})();

// ---------- 2) 块尾不再被淡出 ----------
(function () {
    var ctx = mockCtx(48000);
    var pipe = KewePcm.create(ctx, { baseGain: 2.0 });
    var SR_IN = 24000, n = 480;
    var phase = 0;
    var ratios = [], heads = [];
    for (var f = 0; f < 20; f++) {
        var chunk = new Float32Array(n);
        for (var i = 0; i < n; i++) {
            chunk[i] = 0.4 * Math.sin(2 * Math.PI * 300 * (phase + i) / SR_IN);
        }
        phase += n;
        KewePcm.push(pipe, pcm16B64(chunk), { rate: SR_IN, bits: 16 });
        ctx.currentTime += 0.02;
    }
    // 取音频块（跳过补白静音块：静音块全 0，RMS≈0）
    ctx.buffers.forEach(function (b) {
        var d = b.getChannelData();
        var full = 0, tail = 0, head = 0, k, tailN = Math.floor(b.sampleRate * 0.003);
        var headN = Math.floor(b.sampleRate * 0.006);
        for (k = 0; k < d.length; k++) full += d[k] * d[k];
        for (k = d.length - tailN; k < d.length; k++) tail += d[k] * d[k];
        for (k = 0; k < headN; k++) head += d[k] * d[k];
        full = Math.sqrt(full / d.length);
        tail = Math.sqrt(tail / tailN);
        head = Math.sqrt(head / headN);
        if (full > 0.02) { ratios.push(tail / full); heads.push(head / full); }
    });
    var minR = Math.min.apply(null, ratios);
    // 首块在补白之后，本来就该淡入；只校验连续块
    var minH = Math.min.apply(null, heads.slice(1));
    check('块尾 RMS 不再趋近 0（无块尾淡出）', minR > 0.9,
          'min(tailRMS/fullRMS)=' + minR.toFixed(3) + '（旧实现约 0.2~0.4）');
    check('块首不再逐块淡入（无 50Hz 调制）', minH > 0.9,
          'min(headRMS/fullRMS)=' + minH.toFixed(3) + '（旧实现 ≤0.6）');
})();

// ---------- 3) 长通话欠载不把时间轴拉回 0 ----------
(function () {
    var ctx = mockCtx(48000);
    var pipe = KewePcm.create(ctx, { baseGain: 2.0 });
    ctx.currentTime = 5400;                 // 模拟 90 分钟通话
    KewePcm.stop(pipe);
    var before = pipe.nextTime;
    KewePcm.push(pipe, pcm16B64(new Float32Array(480).fill(0.2)), { rate: 24000, bits: 16 });
    var maxLen = 0;
    ctx.buffers.forEach(function (b) { maxLen = Math.max(maxLen, b.length); });
    check('90 分钟后补白不超过 0.5s', maxLen <= 48000 * 0.5 + 1, 'maxPadSamples=' + maxLen);
    check('stop 后时间轴对齐当前时钟', Math.abs(before - 5400) < 1e-6, 'nextTime=' + before.toFixed(2));
})();

// ---------- 4) 解码位深 ----------
(function () {
    var s16 = new Float32Array([0.5, -0.5]);
    var dec = KewePcm.decode(pcm16B64(s16), 16);
    check('16bit 解码', dec && Math.abs(dec.data[0] - 0.5) < 0.01 && dec.data[1] < -0.49, '');
    var f32 = new Float32Array([0.25, -0.25]);
    var dec2 = KewePcm.decode(Buffer.from(f32.buffer).toString('base64'), 32);
    check('32bit float 解码', dec2 && Math.abs(dec2.data[0] - 0.25) < 1e-6, '');
})();

console.log(fails ? ('\n' + fails + ' 项失败') : '\n全部通过');
process.exit(fails ? 1 : 0);
