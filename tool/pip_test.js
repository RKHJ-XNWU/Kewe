// 浏览器原生画中画（dsc-pip.js）回归：
//   · 能力检测：只信真实 API；HTTP 非安全上下文和厂商的 enabled=false 不误杀
//   · 语音/同传这类纯音频模块：canvas.captureStream() → 隐藏 video → requestPictureInPicture
//   · close() 必须 exitPictureInPicture 并清理隐藏 video / canvas 流
//   · 三处入口都接线：语音通话、实时音视频通话、同声传译
//   · 屏幕共享用 pointerdown 预热 PiP、click 留给 getDisplayMedia
//     （requestPictureInPicture 会消耗一次 transient activation）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '..');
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
    pictureInPictureEnabled: opts.webkit ? false : (opts.supported !== false),
    pictureInPictureElement: null,
    hidden: false,
    documentElement: { classList: { add() {}, remove() {} } },
    body: {
      appendChild(el) { appended.push(el); el.parentNode = doc.body; },
      removeChild(el) { const i = appended.indexOf(el); if (i >= 0) appended.splice(i, 1); el.parentNode = null; }
    },
    createElement(tag) {
      if (tag === 'video') return new FakeVideo(doc, opts);
      if (tag === 'canvas') return new FakeCanvas();
      return { style: {}, setAttribute() {}, appendChild() {} };
    },
    addEventListener() {},
    exitPictureInPicture() {
      if (opts.noApi) return Promise.resolve();
      const v = doc.pictureInPictureElement;
      doc.pictureInPictureElement = null;
      if (v && v.fire) v.fire('leavepictureinpicture');
      return Promise.resolve();
    }
  };

  class FakeVideo {
    constructor(d, opts) {
      this.doc = d;
      this.opts = opts || {};
      this.id = '';
      this.style = {};
      this.srcObject = null;
      this.readyState = 4;
      this.videoWidth = 640;
      this.videoHeight = 360;
      this.paused = true;
      this.muted = false;
      this.listeners = {};
      this.requestCount = 0;
      this.webkitPresentationMode = 'inline';
      if (this.opts.webkit || this.opts.noApi) {
        this.requestPictureInPicture = null;
      }
    }
    play() { this.paused = false; this.readyState = 4; return Promise.resolve(); }
    pause() { this.paused = true; }
    setAttribute() {}
    removeAttribute() {}
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
    removeEventListener(ev, fn) {
      const a = this.listeners[ev] || [];
      const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1);
    }
    fire(ev) { (this.listeners[ev] || []).slice().forEach((fn) => fn({ type: ev })); }
    requestPictureInPicture() {
      this.requestCount++;
      this.doc.pictureInPictureElement = this;
      return Promise.resolve();
    }
  }

  if (opts.webkit) {
    FakeVideo.prototype.webkitSupportsPresentationMode = function (mode) {
      return mode === 'picture-in-picture';
    };
    FakeVideo.prototype.webkitSetPresentationMode = function (mode) {
      this.webkitPresentationMode = mode;
      this.fire('webkitpresentationmodechanged');
    };
  }

  class FakeCanvas {
    constructor() {
      this.width = 640;
      this.height = 360;
      this._ctx = new FakeCtx();
    }
    getContext() { return this._ctx; }
    captureStream() {
      return {
        getTracks() { return [{ stopped: false, stop() { this.stopped = true; } }]; }
      };
    }
  }

  class FakeCtx {
    constructor() {
      this.font = '';
      this.fillStyle = '';
      this.strokeStyle = '';
      this.textAlign = '';
      this.textBaseline = '';
      this.lineWidth = 1;
      this.shadowColor = '';
      this.shadowBlur = 0;
      this.drawImageCalls = 0;
      this.fillTexts = [];
    }
    createLinearGradient() { return { addColorStop() {} }; }
    createRadialGradient() { return { addColorStop() {} }; }
    fillRect() {}
    beginPath() {}
    arc() {}
    fill() {}
    stroke() {}
    moveTo() {}
    arcTo() {}
    closePath() {}
    save() {}
    restore() {}
    measureText(s) { return { width: String(s).length * 8 }; }
    fillText(s, x, y) { this.fillTexts.push({ s: String(s), x, y }); }
    drawImage() { this.drawImageCalls++; }
  }

  const win = {
    document: doc,
    isSecureContext: opts.secure !== false,
    HTMLVideoElement: FakeVideo,
    I18N: { t: (s) => s },
    console: { log() {}, warn() {} },
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    addEventListener() {}
  };
  win.window = win;
  return { win, doc, appended, FakeVideo };
}

function load(env) {
  const code = fs.readFileSync(path.join(root, 'dsc-pip.js'), 'utf8');
  const ctx = vm.createContext(env.win);
  vm.runInContext(code, ctx);
  return ctx;
}

(async function main() {
  // 1) 真正没有 API 时才明确失败，不能假装打开
  {
    const env = makeEnv({ noApi: true, supported: false });
    const ctx = load(env);
    ok(ctx.KewePip.supported() === false, '没有任何 PiP API 时 supported=false');
    const r = await ctx.KewePip.open('test', {});
    ok(r.ok === false && !!r.unsupported, '没有 API 时 open 返回 unsupported');
    ok(env.appended.length === 0, '没有 API 时不创建隐藏 video');
  }

  // 1.1) 厂商浏览器不暴露 pictureInPictureEnabled，但 requestPictureInPicture 可用
  {
    const env = makeEnv();
    env.doc.pictureInPictureEnabled = undefined;
    const ctx = load(env);
    ok(ctx.KewePip.supported() === true,
      'pictureInPictureEnabled 未暴露但 requestPictureInPicture 可用时 supported=true');
  }

  // 1.1.1) 厂商浏览器把 pictureInPictureEnabled 报成 false，但真实方法可用：
  //       必须放行，不能因为一个提示位误报“不支持”。
  {
    const env = makeEnv();
    env.doc.pictureInPictureEnabled = false;
    const ctx = load(env);
    ok(ctx.KewePip.supported() === true,
      'pictureInPictureEnabled=false 但真实 API 可用时 supported=true');
    const r = await ctx.KewePip.open('test', {});
    ok(r.ok === true, 'enabled=false 仍能真实打开 PiP');
  }

  // 1.1.2) HTTP 局域网页面 isSecureContext=false，Chromium/Edge 的 PiP 仍可用：
  //        不能再被安全上下文门禁一票否决。
  {
    const env = makeEnv({ secure: false });
    const ctx = load(env);
    ok(ctx.KewePip.supported() === true,
      'HTTP 非安全上下文（isSecureContext=false）仍 supported=true');
    const r = await ctx.KewePip.open('test', {});
    ok(r.ok === true, 'HTTP 非安全上下文仍能真实打开 PiP');
  }

  // 1.1.3) 只有 requestPictureInPicture()、没有 document.exitPictureInPicture()
  //        的厂商浏览器也必须放行；关闭时移除承载 video。
  {
    const env = makeEnv();
    env.doc.exitPictureInPicture = undefined;
    const ctx = load(env);
    ok(ctx.KewePip.supported() === true, '只有 request、没有 exit 时 supported=true');
    const r = await ctx.KewePip.open('test', {});
    ok(r.ok === true, '只有 request 时仍能打开 PiP');
    await ctx.KewePip.close('test');
    ok(ctx.KewePip.isActive('test') === false, '关闭后 isActive=false');
    ok(env.appended.length === 0, '关闭后承载 video 被移除');
  }

  // 1.2) WebKit 风格 PiP 回退（OPPO/部分厂商浏览器只实现这一套）
  {
    const env = makeEnv({ webkit: true });
    const ctx = load(env);
    ok(ctx.KewePip.supported() === true, 'WebKit PiP 回退可用时 supported=true');
    const r = await ctx.KewePip.open('ast', { title: '同传' });
    ok(r.ok === true, 'WebKit PiP 可以打开');
    const video = env.appended[0];
    ok(video.webkitPresentationMode === 'picture-in-picture',
      '调用了 webkitSetPresentationMode(picture-in-picture)');
    ok(ctx.KewePip.isActive('ast') === true, 'WebKit PiP isActive=true');
    await ctx.KewePip.close('ast');
    ok(video.webkitPresentationMode === 'inline', '关闭时回到 inline');
    ok(ctx.KewePip.isActive('ast') === false, 'WebKit PiP close 后 isActive=false');
  }

  // 1.2.1) 标准 API 是空壳、实际抛错时，回退到 WebKit PiP
  {
    const env = makeEnv({ webkit: true });
    env.FakeVideo.prototype.requestPictureInPicture = function () {
      return Promise.reject(new DOMException('stub', 'NotSupportedError'));
    };
    const ctx = load(env);
    const r = await ctx.KewePip.open('ast', { title: '同传' });
    ok(r.ok === true, '标准 API 空壳抛错时回退 WebKit PiP');
    const video = env.appended[0];
    ok(video.webkitPresentationMode === 'picture-in-picture',
      '标准失败后调用了 webkitSetPresentationMode');
  }

  // 1.3) 用户从 WebKit 原生窗口关闭：presentationmode 变回 inline 时要清理
  {
    const env = makeEnv({ webkit: true });
    const ctx = load(env);
    const r = await ctx.KewePip.open('ast', { title: '同传' });
    ok(r.ok === true, 'WebKit PiP 可再次打开');
    const video = env.appended[0];
    video.webkitSetPresentationMode('inline');
    ok(ctx.KewePip.isActive('ast') === false, 'WebKit 用户关闭后 isActive=false');
    ok(env.appended.length === 0, 'WebKit 用户关闭后隐藏 video 被清理');
  }

  // 2) 纯音频模块：canvas 状态卡 → 隐藏 video → 原生 PiP
  {
    const env = makeEnv();
    const ctx = load(env);
    ok(ctx.KewePip.supported() === true, '支持时 supported=true');
    const r = await ctx.KewePip.open('duplex', {
      title: '语音通话',
      status: '通话中',
      lines: () => ['第一句'],
      elapsed: () => 12
    });
    ok(r.ok === true, '纯音频模块可以建立画中画');
    ok(env.appended.length === 1, '创建了一个隐藏 video');
    const video = env.appended[0];
    ok(video.requestCount === 1, '对隐藏 video 调用了 requestPictureInPicture');
    ok(env.doc.pictureInPictureElement === video, 'document.pictureInPictureElement 指向该 video');
    ok(ctx.KewePip.isActive('duplex') === true, 'isActive(duplex)=true');
    const removed = video;
    await ctx.KewePip.close('duplex');
    ok(env.doc.pictureInPictureElement === null, 'close 后退出原生画中画');
    ok(env.appended.indexOf(removed) < 0, 'close 后隐藏 video 已从 DOM 移除');
    ok(ctx.KewePip.isActive('duplex') === false, 'close 后 isActive=false');
  }

  // 3) 用户从原生 PiP 窗口关闭：leavepictureinpicture 要清理状态
  {
    const env = makeEnv();
    const ctx = load(env);
    const r = await ctx.KewePip.open('ast', { title: '同传' });
    ok(r.ok === true, '同传画中画可打开');
    const video = env.appended[0];
    env.doc.pictureInPictureElement = null;
    video.fire('leavepictureinpicture');
    ok(ctx.KewePip.isActive('ast') === false, '用户关闭 PiP 后 isActive=false');
    ok(env.appended.length === 0, '用户关闭 PiP 后隐藏 video 被清理');
  }

  // 4) 视频源存在时，画中画从源 video 取帧（而不是黑屏）
  {
    const env = makeEnv();
    const ctx = load(env);
    const source = { readyState: 4, videoWidth: 1280, videoHeight: 720 };
    const r = await ctx.KewePip.open('video', {
      title: '视频通话',
      videoSource: () => source
    });
    ok(r.ok === true, '视频通话画中画可打开');
    const entry = ctx.KewePip._debug();
    ok(!!entry && entry.opts && typeof entry.opts.videoSource === 'function',
      '画中画保留视频源回调');
    ok(entry.opts.videoSource() === source, '视频源回调返回当前源');
    await ctx.KewePip.close('video');
  }

  // 4.1) 视频 PiP 必须同时画「你」和「豆包」两行，不能只画最后一行
  {
    const env = makeEnv();
    const ctx = load(env);
    const source = { readyState: 4, videoWidth: 1280, videoHeight: 720 };
    const r = await ctx.KewePip.open('video', {
      title: '视频通话',
      videoSource: () => source,
      lines: () => ['你：我刚说的话', '豆包：我正在流式回复'],
      status: '豆包正在说话'
    });
    ok(r.ok === true, '双行字幕画中画可打开');
    const entry = ctx.KewePip._debug();
    const drawn = entry.ctx.fillTexts.map((x) => x.s);
    ok(drawn.includes('你：我刚说的话'), '视频 PiP 绘制用户字幕');
    ok(drawn.includes('豆包：我正在流式回复'), '视频 PiP 绘制豆包流式字幕');
    await ctx.KewePip.close('video');
  }

  // 5) 三处入口的静态接线
  {
    const video = fs.readFileSync(path.join(root, 'dsc-realtime-video.js'), 'utf8');
    const doubao = fs.readFileSync(path.join(root, 'dsc-doubao.js'), 'utf8');
    const ast = fs.readFileSync(path.join(root, 'dsc-interpret.js'), 'utf8');
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const vcss = fs.readFileSync(path.join(root, 'dsc-realtime-video.css'), 'utf8');
    const dcss = fs.readFileSync(path.join(root, 'dsc-doubao.css'), 'utf8');
    const dl = fs.readFileSync(path.join(root, 'i18n/locales/dsc-doubao.js'), 'utf8');

    ok(video.includes('id="dscVcPipTop"'), '视频通话有画中画按钮');
    ok(video.includes('KewePip.open(\'video\''), '视频通话接入 KewePip.open(video)');
    ok(video.includes('function prewarmScreenPipOnPointerDown'),
      '屏幕共享有 pointerdown 预热函数');
    ok(video.includes("addEventListener('pointerdown', prewarmScreenPipOnPointerDown)"),
      '屏幕共享按钮绑定 pointerdown 预热');
    ok(!video.includes('var pipReady = prewarmScreenPip();'),
      'click 里不再同步启动 PiP（避免抢走 getDisplayMedia 激活）');
    const shareFn = video.slice(video.indexOf('async function toggleScreenShare'),
      video.indexOf('async function startBrowserScreenShare'));
    var browserBranch = shareFn.slice(shareFn.indexOf('browserScreenSupported()'));
    ok(shareFn.indexOf('await pipReady') < 0 &&
      browserBranch.indexOf('prewarmScreenPip();') < 0,
      '浏览器共享 click 不再 prewarm/await PiP');
    const browserFn = video.slice(video.indexOf('async function startBrowserScreenShare'),
      video.indexOf('// 手机端：手机浏览器没有 getDisplayMedia'));
    ok(browserFn.indexOf('getDisplayMedia') < browserFn.indexOf('KewePip.open(\'video\''),
      '浏览器共享先 getDisplayMedia，再接管 PiP');
    ok(shareFn.indexOf('browserScreenSupported()') < shareFn.indexOf('startAdbScreenShare()'),
      'Android 优先尝试浏览器 getDisplayMedia，再回退 ADB');

    ok(!video.includes('id="dscVcSubExpand"'), '视频通话不再有手动展开字幕按钮');
    ok(!video.includes('subsExpanded'), '视频通话不再有字幕展开状态');
    ok(/\.dsc-vc-subs \{[^}]*max-height:\s*calc\(100dvh - 190px\)/.test(vcss),
      '视频通话字幕默认按可用高度完整展开');
    ok(!vcss.includes('.dsc-vc-subs.expanded'), '视频通话不再有单独展开样式');
    ok(!doubao.includes("subToggle.id = 'dscDbCallSubExpand'"), '语音通话不再有手动展开字幕按钮');
    ok(!doubao.includes('function setCallSubExpanded'), '语音通话不再有收起字幕状态');
    ok(dcss.includes('.dsc-db-call-log') && !dcss.includes('.dsc-db-call-log.expanded'),
      '语音通话字幕固定按内容完整展开');
    ok(/\.dsc-db-modal\.dsc-db-call-modal \.dsc-db-call-log \{[^}]*max-height:\s*none/.test(dcss),
      '语音通话字幕不再限高');
    ok(dl.includes('展开字幕|') && dl.includes('收起字幕|'), '通话字幕展开词条已加入六语字典');

    ok(doubao.includes('id = \'dscDbCallPip\''), '语音通话有画中画按钮');
    ok(doubao.includes('KewePip.open(\'duplex\''), '语音通话接入 KewePip.open(duplex)');
    ok(doubao.includes('KewePip.close(\'duplex\')'), '语音通话结束时关闭画中画');

    ok(ast.includes('id="dscAstPip"'), '同声传译有画中画按钮');
    ok(ast.includes('KewePip.open(\'ast\''), '同声传译接入 KewePip.open(ast)');
    ok(ast.includes('KewePip.close(\'ast\')'), '同声传译结束时关闭画中画');

    ok(html.indexOf('<script src="dsc-pip.js') > 0 &&
      html.indexOf('<script src="dsc-pip.js') < html.indexOf('<script src="dsc-doubao.js'),
      'dsc-pip.js 在语音通话模块之前加载');
    ok(html.indexOf('dsc-pip.css') > 0, '画中画样式已加载');
  }

  // 6) 六语词条必须齐全，避免某语言直接回退中文
  {
    const dict = fs.readFileSync(path.join(root, 'i18n', 'locales', 'dsc-pip.js'), 'utf8');
    ['zh', 'ja', 'en', 'ko', 'ru', 'fr'].forEach((lang) => {
      ok(dict.includes("I18N.add('" + lang + "'"), '画中画词条包含 ' + lang);
    });
    ['画中画|', '退出画中画|', '豆包语音通话|', '豆包实时视频通话|', '豆包同声传译|']
      .forEach((key) => ok(dict.indexOf(key) >= 0, '画中画词条包含 ' + key));
  }

  console.log('PIP_TEST_PASS=' + passed);
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
