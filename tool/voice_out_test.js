// 通话音频回环（kewe-voice-out.js）回归：
//   · 有 RTCPeerConnection 才启用；localStorage 可一键关闭
//   · SDP 交换成功 → ready=true，隐藏 <audio> 播远端音轨
//   · 任一步失败 / 自动播放被拒 → ready=false 或 onFail，调用方回退原输出
//   · close() 清理元素与 PeerConnection
//   · audio-pcm.js 的 setSink() 能切换输出目标（回环失败时退回扬声器）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

let passed = 0;
function ok(cond, name) {
  assert.ok(cond, 'FAIL: ' + name);
  passed++;
  console.log('ok ' + passed + ' ' + name);
}

function makeEnv(opts) {
  opts = opts || {};
  const appended = [];
  const doc = {
    body: {
      appendChild(el) { appended.push(el); el.parentNode = doc.body; },
      removeChild(el) { const i = appended.indexOf(el); if (i >= 0) appended.splice(i, 1); el.parentNode = null; }
    },
    createElement(tag) {
      return {
        tagName: tag, style: {}, srcObject: null, volume: 1, autoplay: false, id: '',
        setAttribute() {}, pause() {},
        play() { return opts.playRejects ? Promise.reject(new Error('NotAllowedError')) : Promise.resolve(); },
        parentNode: null
      };
    }
  };
  class FakePC {
    constructor() { this.closed = false; this.connectionState = 'new'; FakePC.instances.push(this); }
    addTrack(t, s) { this.track = t; this.stream = s; }
    createOffer() { return Promise.resolve({ type: 'offer', sdp: 'o' }); }
    setLocalDescription(d) { this.localDescription = d || { type: 'local' }; this.ld = d; return Promise.resolve(); }
    createAnswer() { return Promise.resolve({ type: 'answer', sdp: opts.opusSdp || 'a' }); }
    setRemoteDescription(d) {
      this.remoteDescription = d;
      if (opts.sdpFail) return Promise.reject(new Error('sdp fail'));
      if (this === FakePC.instances[0] && FakePC.onAnswer) { try { FakePC.onAnswer(); } catch (e) {} }
      return Promise.resolve();
    }
    close() { this.closed = true; this.connectionState = 'closed'; }
  }
  FakePC.instances = [];
  const store = {};
  const win = {
    RTCPeerConnection: opts.noRtc ? undefined : FakePC,
    MediaStream: opts.noRtc ? undefined : function (tracks) { this._t = tracks; },
    document: doc,
    localStorage: { getItem(k) { return store[k] === undefined ? null : store[k]; }, setItem(k, v) { store[k] = v; } },
    location: { search: opts.search || '' },
    console: { warn() {}, log() {} }
  };
  win.window = win;
  return { win, appended, FakePC, store, doc };
}

function load(env) {
  const code = fs.readFileSync(path.join(__dirname, '..', 'kewe-voice-out.js'), 'utf8');
  const ctx = vm.createContext(env.win);
  vm.runInContext(code, ctx);
  return ctx;
}

(async function main() {
  // 1) 环境不支持
  {
    const env = makeEnv({ noRtc: true });
    const ctx = load(env);
    ok(ctx.KeweVoiceOut.enabled() === false, '无 WebRTC 时不启用');
    ok(ctx.KeweVoiceOut.create({ getAudioTracks: () => [{}] }) === null, '不支持时 create 返回 null');
  }

  // 2) 开关关闭
  {
    const env = makeEnv();
    env.store['kewe_voice_stream'] = '0';
    const ctx = load(env);
    ok(ctx.KeweVoiceOut.enabled() === false, 'localStorage=0 可强制关闭');
    ok(ctx.KeweVoiceOut.create({ getAudioTracks: () => [{}] }) === null, '关闭时 create 返回 null');
  }

  // 3) 正常建立
  {
    const env = makeEnv();
    const ctx = load(env);
    ok(ctx.KeweVoiceOut.enabled() === true, '有 WebRTC 时默认启用');
    const track = { kind: 'audio' };
    const out = ctx.KeweVoiceOut.create({ getAudioTracks: () => [track] }, { id: 'testOut' });
    ok(!!out && out.el.id === 'testOut', '创建隐藏 audio 元素');
    ok(env.appended.length === 1, '元素已挂到 body');
    const ready = await out.ready;
    ok(ready === true, 'SDP 交换成功 ready=true');
    ok(env.FakePC.instances.length === 2, '两个 PeerConnection 组成回环');
    ok(env.FakePC.instances[0].track === track, '发送端挂上了音频轨');
    ok(typeof out.resume === 'function' && typeof out.el.onpause === 'function',
       '隐藏 audio 暴露 resume 且监听 pause');
    ok(out.resume() === true, '运行中 resume 返回 true');
    out.close();
    ok(out.resume() === false, 'close 后 resume 返回 false');
    ok(env.appended.length === 0, 'close() 移除元素');
    ok(env.FakePC.instances.every((p) => p.closed), 'close() 关闭两条 PeerConnection');
  }

  // 4) ontrack → 播放远端音轨
  {
    const env = makeEnv();
    const ctx = load(env);
    const out = ctx.KeweVoiceOut.create({ getAudioTracks: () => [{}] });
    const pc2 = env.FakePC.instances[1];
    const remote = { getAudioTracks: () => [{}] };
    pc2.ontrack({ streams: [remote], track: {} });
    ok(out.el.srcObject === remote, '远端音轨接到 audio.srcObject');
    out.close();
  }

  // 5) SDP 失败
  {
    const env = makeEnv({ sdpFail: true });
    const ctx = load(env);
    const out = ctx.KeweVoiceOut.create({ getAudioTracks: () => [{}] });
    ok((await out.ready) === false, 'SDP 失败 ready=false（调用方回退）');
    ok(env.appended.length === 0, 'SDP 失败后清理元素');
  }

  // 6) 自动播放被拒 → onFail
  {
    const env = makeEnv({ playRejects: true });
    let failed = 0;
    const ctx = load(env);
    const out = ctx.KeweVoiceOut.create({ getAudioTracks: () => [{}] }, { onFail: () => { failed++; } });
    ok((await out.ready) === true, 'SDP 成功先返回 true');
    env.FakePC.instances[1].ontrack({ streams: [{}], track: {} });
    await new Promise((r) => setTimeout(r, 10));
    ok(failed === 1, 'play() 被拒触发 onFail 回退');
  }

  // 7) audio-pcm.setSink
  {
    const pcmSrc = fs.readFileSync(path.join(__dirname, '..', 'audio-pcm.js'), 'utf8');
    const g = {};
    g.window = g;
    g.globalThis = g;
    g.atob = (b) => Buffer.from(b, 'base64').toString('binary');
    vm.runInContext(pcmSrc, vm.createContext(g));
    const links = [];
    function node(tag) {
      return {
        tag: tag, connect(t) { links.push([tag, t && t.tag ? t.tag : 'dest']); }, disconnect() {},
        gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {} },
        threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}
      };
    }
    const ctx = {
      currentTime: 1, destination: { tag: 'dest' },
      createGain: () => node('gain'), createDynamicsCompressor: () => node('comp')
    };
    const sinkA = { tag: 'sinkA' };
    const pipe = g.KewePcm.create(ctx, { sink: sinkA });
    ok(links.some((l) => l[0] === 'comp' && l[1] === 'sinkA'), 'create 使用传入 sink');
    links.length = 0;
    ok(g.KewePcm.setSink(pipe, ctx.destination) === true, 'setSink 返回成功');
    ok(links.some((l) => l[0] === 'comp' && l[1] === 'dest'), 'setSink 切回扬声器直连');
    links.length = 0;
    ok(g.KewePcm.setSink(pipe, sinkA) === true, 'setSink 可再次切到回环');
    ok(links.some((l) => l[0] === 'comp' && l[1] === 'sinkA'), '第二次切换生效');
  }

  // 8) 地址栏开关 ?voice=0
  {
    const env = makeEnv({ search: '?voice=0' });
    const ctx = load(env);
    ok(ctx.KeweVoiceOut.enabled() === false, '?voice=0 直接关闭回环');
    ok(env.store['kewe_voice_stream'] === '0', '?voice=0 会写进 localStorage 长期生效');
  }

  // 9) opus 参数（消掉编码侧的沙沙声）
  {
    const sdp = [
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=rtpmap:111 opus/48000/2',
      'a=fmtp:111 minptime=10;useinbandfec=1'
    ].join('\r\n');
    const env = makeEnv({ opusSdp: sdp });
    const ctx = load(env);
    const out = ctx.KeweVoiceOut.create({ getAudioTracks: () => [{ stop() {} }] });
    ok((await out.ready) === true, '带 opus 的 answer 正常建立');
    const sent = env.FakePC.instances[1].ld && env.FakePC.instances[1].ld.sdp || '';
    ok(/maxaveragebitrate=128000/.test(sent), '码率提到 128kbps');
    ok(/;stereo=0/.test(sent), '固定单声道');
    ok(/useinbandfec=1/.test(sent), '保留带内 FEC');
    out.close();
  }

  // 10) 关闭时停掉源轨（避免重建后两条通路叠加）
  {
    const env = makeEnv();
    const ctx = load(env);
    let stopped = 0;
    const track = { kind: 'audio', stop() { stopped++; } };
    const out = ctx.KeweVoiceOut.create({ getAudioTracks: () => [track] });
    out.close();
    ok(stopped === 1, 'close() 停掉源音轨');
  }

  // 11) 前端接线（静态）
  {
    const dup = fs.readFileSync(path.join(__dirname, '..', 'dsc-duplex.js'), 'utf8');
    ok(dup.includes('KeweVoiceOut.create'), '语音通话接入通话音频回环');
    ok(dup.includes('setSink(D.play, ctx.destination)'), '回环失败退回扬声器');
    const ast = fs.readFileSync(path.join(__dirname, '..', 'dsc-interpret.js'), 'utf8');
    ok(ast.includes('KeweVoiceOut.create'), '同传接入通话音频回环');
    const video = fs.readFileSync(path.join(__dirname, '..', 'dsc-realtime-video.js'), 'utf8');
    ok(video.includes('KeweVoiceOut.create'), '视频通话接入通话音频回环');
    ok(!/requestLocalPlayback\(true\)/.test(video), '视频通话不再交给后端播放');
    ok(!/requestLocalPlayback\(true\)/.test(dup), '语音通话不再交给后端播放');
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    ok(html.includes('kewe-voice-out.js'), '页面已加载回环模块');
    ok(html.includes('dsc-duplex.js?v=20261206-callstable1'), '语音通话脚本版本已刷新');
    ok(html.includes('dsc-interpret.js?v=20261206-callstable1'), '同传脚本版本已刷新');
    ok(html.includes('dsc-realtime-video.js?v=20261206-callstable1'), '视频通话脚本版本已刷新');
    const css = fs.readFileSync(path.join(__dirname, '..', 'kewe-ui.css'), 'utf8');
    const base = /#deepseekChatApp \.dsc-topbar \{[^}]*\}/.exec(css);
    ok(!!base && !/safe-area-inset-top/.test(base[0]), '顶栏基础规则不再叠视口安全区');
    ok(/display-mode: standalone/.test(css), '仅全屏模式才让出状态栏');
    ok(!!base && !/overflow:\s*hidden/.test(base[0]), '顶栏不得 overflow:hidden（会裁掉子菜单）');
    ok(!!base && /flex-wrap:\s*nowrap/.test(base[0]), '顶栏保持单行不换行');
    const chat = fs.readFileSync(path.join(__dirname, '..', 'deepseek-chat.js'), 'utf8');
    ok(chat.indexOf('var BACKEND_TTS_FIRST = false') >= 0 &&
        chat.indexOf('playTTSChunks(ttsPlayList') >= 0,
        '主聊天朗读固定走浏览器前端播放');
    ok(!/document\.addEventListener\('visibilitychange'[\s\S]{0,500}_bgTtsSpeak/.test(chat),
        '切后台不再把正文交给 Termux 后端');
    ok(!/document\.hidden && _bgTts\.text/.test(chat),
        '页面隐藏时也不再走后端播放');
    ok(chat.indexOf('function _bgTtsClear(gen)') >= 0 &&
        chat.indexOf('_bgTtsClear(gen)') >= 0,
        '朗读播完后清理轮次状态，避免下一轮复用旧正文');
    ok(/_bgTts\.text\s*=\s*queue\.map/.test(chat) &&
        !/_bgTts\.text\s*=\s*String\(originalText/.test(chat),
        '轮次状态保存正文，不能把喇叭按钮文案当成朗读内容');
    ok(chat.indexOf('function _ttsRemainingAt') >= 0 &&
        chat.indexOf('_bgTts.progress = function') >= 0,
        '历史断点函数仍可独立测试');
    const remMatch = chat.match(/function _ttsRemainingAt\(text, ratio\) \{[\s\S]*?\n    \}/);
    ok(!!remMatch, '历史断点函数可独立测试');
    if (remMatch) {
        const rem = new Function('return (' + remMatch[0] + ')')();
        ok(rem('第一句。第二句。第三句。', 0.5).indexOf('第二句') === 0,
            '读到第二句时从第二句续读');
        ok(rem('第一句。第二句。第三句。', 0.1).indexOf('第一句') === 0,
            '刚读开头时最多重读当前第一句，不回到整段开头');
        const long = '这是一个没有句号的长句子'.repeat(10);
        const tail = rem(long, 0.5);
        ok(tail.length > 0 && tail.length < long.length,
            '无标点长句也从中间续读，不回到开头');
    }
    ok(chat.indexOf('var BACKEND_TTS_FIRST = false') >= 0 &&
        chat.indexOf("'/api/doubao/tts/speak'") < 0,
        '消息朗读固定浏览器播放，不再保留后端调用');
    const chatPlayStart = chat.indexOf('async function playTTSChunks');
    const chatPlayEnd = chat.indexOf('// 把多个 mp3 blob', chatPlayStart);
    const chatPlay = chat.slice(chatPlayStart, chatPlayEnd);
    ok(chatPlay.includes('new Audio(url)') && chatPlay.includes('audio.play()'),
        '消息朗读用单个 HTMLAudioElement 播放整条连续音频');
    ok(!chatPlay.includes('window.AudioContext') && !chatPlay.includes('createBufferSource'),
        '消息朗读不再使用会被后台挂起的 AudioContext');
    ok(chatPlay.includes('fetchTTSBlob(queue[') && chatPlay.includes('mergeMp3Blobs'),
        '逐块合成后合并为一份连续音频');
    ok(chat.indexOf('function _mp3StripMeta') >= 0 &&
        chat.indexOf("_mp3HasTag(b, xing, 'Xing')") >= 0,
        '合并前剥掉 Xing/Info 时长头');
    const stripStart = chat.indexOf('    var _MP3_BITRATES = {');
    const stripEnd = chat.indexOf('    // 把多个 mp3 blob', stripStart);
    const stripSrc = chat.slice(stripStart, stripEnd);
    const stripMeta = new Function(stripSrc + '\nreturn _mp3StripMeta;')();
    function mp3Frame(meta) {
        const f = new Uint8Array(144);
        f[0] = 0xFF; f[1] = 0xF3; f[2] = 0x64; f[3] = 0xC4;
        if (meta) { f[13] = 0x49; f[14] = 0x6E; f[15] = 0x66; f[16] = 0x6F; }
        return f;
    }
    const two = new Uint8Array(288);
    two.set(mp3Frame(true), 0); two.set(mp3Frame(false), 144);
    const clean = stripMeta(two);
    ok(clean.length === 144 && clean[0] === 0xFF,
        'MP3 合并器剥掉 Info 帧，只保留音频帧');
    const withId3 = new Uint8Array(154);
    withId3.set(new TextEncoder().encode('ID3'), 0);
    withId3[5] = 0; withId3[6] = 0; withId3[7] = 0; withId3[8] = 0; withId3[9] = 0;
    withId3.set(mp3Frame(false), 10);
    ok(stripMeta(withId3).length === 144, 'MP3 合并器剥掉 ID3v2 头');
    ok(chatPlay.includes('state.ttsAbort') && chat.includes('playTTSChunks(ttsPlayList'),
        '停止朗读能中止未完成的合成，并保留统一入口');
    const mergeMatch = chat.match(/function mergeTTSSameLang\(list, maxLen\) \{[\s\S]*?\n    \}/);
    ok(!!mergeMatch, '后端朗读前合并同语言句子');
    if (mergeMatch) {
        const merge = new Function('return (' + mergeMatch[0] + ')')();
        const one = merge([
            { lang: 'ja', text: '第一句。' },
            { lang: 'ja', text: '第二句。' }
        ], 2000);
        ok(one.length === 1 && one[0].text === '第一句。第二句。', '同语言相邻句合并为一块');
        const two = merge([
            { lang: 'ja', text: '日本語。' },
            { lang: 'en', text: 'English.' }
        ], 2000);
        ok(two.length === 2, '不同语言不合并，保留各自音色');
    }
    const backendTts = fs.readFileSync(path.join(__dirname, '..', 'lib', 'src', 'backend_tts.dart'), 'utf8');
    ok(backendTts.indexOf('static Future<BackendTtsResult> speakSegments') >= 0 &&
        backendTts.indexOf('_stripMp3Id3') >= 0,
        '后端支持多语言段连续合成播放');
    const doubao = fs.readFileSync(path.join(__dirname, '..', 'dsc-doubao.js'), 'utf8');
    ok(doubao.indexOf("'/tts/speak'") < 0 &&
        doubao.indexOf('handTransToBackend') < 0,
        '翻译朗读不再交给 Termux 后端');
    ok(doubao.indexOf("apiAudio('/tts/raw'") >= 0 &&
        doubao.indexOf('new Audio(url)') >= 0,
        '翻译朗读固定走浏览器 Blob 播放');
  }

  console.log('VOICE_OUT_TEST_PASS=' + passed);
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
