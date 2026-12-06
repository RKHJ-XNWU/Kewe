/* ============================================================
 * dsc-pip.js —— Kewe 浏览器原生画中画（Picture-in-Picture）
 * ------------------------------------------------------------
 * 设计目标：
 *   · 只使用浏览器原生 HTMLVideoElement.requestPictureInPicture()
 *   · 语音通话 / 同声传译没有视频元素：用 canvas 画一张实时状态卡，
 *     canvas.captureStream() 生成视频轨，再对该 video 请求画中画
 *   · 视频通话：把页面里正在播放的摄像头 / 屏幕共享画面复制到画中画
 *     画布上，画中画自身始终使用稳定的 canvas 流，避免切换 srcObject
 *     导致部分 WebView 退出 PiP
 *   · 屏幕共享：点击共享时先开一张“正在准备共享”的画中画，用户选完
 *     屏幕后自动切换为真实共享画面；这样即使 getDisplayMedia 的
 *     await 消耗了手势，画中画窗口也已经建立
 *
 * 能力边界（不伪造）：
 *   · 原生 PiP 不是麦克风权限，不能绕过系统的麦克风/后台限制；
 *     它只是给页面保留一个可见媒体窗口，降低 WebView 被冻结的概率
 *   · document.pictureInPictureEnabled 只作参考，不再作为硬门禁；
 *     部分 OPPO/厂商浏览器不暴露该属性，但 requestPictureInPicture()
 *     仍可用，直接放行让真实调用决定结果
 *   · 画中画窗口由浏览器控制，页面不能指定位置/大小
 * ============================================================ */
(function (global) {
    'use strict';

    var HAS_DOC = typeof document !== 'undefined';
    var active = null;
    var seq = 0;
    var PIP_CLASS = 'kewe-pip-on';

    function T(s) {
        try {
            if (global.I18N && typeof global.I18N.t === 'function') {
                var args = [s].concat(Array.prototype.slice.call(arguments, 1));
                return global.I18N.t.apply(null, args);
            }
        } catch (e) {}
        return s;
    }

    var probeCache = null;
    function probeVideo() {
        if (probeCache) return probeCache;
        try {
            if (!HAS_DOC || !document.createElement) return null;
            var v = document.createElement('video');
            // 部分 OPPO/厂商浏览器只在 video 真正进入 DOM 后才挂上
            // requestPictureInPicture / webkitSetPresentationMode。
            // 探测时短暂插入 1px 节点再移除，避免只看 detached 实例误判。
            try {
                v.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
                if (document.body && document.body.appendChild) {
                    document.body.appendChild(v);
                    if (document.body.removeChild) document.body.removeChild(v);
                }
            } catch (eInsert) {}
            probeCache = v;
            return v;
        } catch (e) {
            return null;
        }
    }

    function standardPip() {
        // 用真实 video 实例探测：部分厂商浏览器把方法放在实例上，
        // 只看 HTMLVideoElement.prototype 会误判为不支持。
        var v = probeVideo();
        // 只要求 request 方法存在；少数厂商浏览器不实现
        // document.exitPictureInPicture()，但 request 仍能打开 PiP，
        // 关闭时移除承载 video 也会让原生窗口一起消失。
        return !!(v && typeof v.requestPictureInPicture === 'function');
    }

    function webkitPip() {
        var v = probeVideo();
        return !!(v && typeof v.webkitSetPresentationMode === 'function');
    }

    function supported() {
        try {
            if (!HAS_DOC) return false;
            var standard = standardPip();
            var webkit = webkitPip();
            // 不再用 isSecureContext 一票否决：实测 HTTP 局域网页面在
            // Chromium/Edge 的 isSecureContext=false，但 PiP API 仍然
            // 完整可用；旧门禁会把能用误报成“不支持”。
            // pictureInPictureEnabled 也只是提示位，部分 OPPO 浏览器
            // 明明有 requestPictureInPicture() 却返回 false，因此只信
            // 真实方法是否存在，失败交给 requestPip() 返回具体错误。
            return !!(standard || webkit);
        } catch (e) {
            return false;
        }
    }

    function reason() {
        if (!HAS_DOC) return T('当前浏览器不支持画中画');
        var standard = standardPip();
        var webkit = webkitPip();
        if (standard || webkit) return T('当前浏览器不支持画中画');
        // 厂商浏览器常把“系统自带视频小窗”与“网页 PiP API”混在一起：
        // 系统播放器能小窗，不代表网页能调用。这里给出可操作的提示，
        // 不再用一句“不支持”掩盖真实原因。
        if (document.pictureInPictureEnabled === false) {
            return T('浏览器已关闭画中画，请在浏览器设置中允许');
        }
        return T('浏览器未开放网页画中画接口，请用 Edge/Chrome 或系统播放器小窗');
    }

    function errText(e) {
        var name = (e && e.name) ? String(e.name) : '';
        if (name === 'NotAllowedError') return T('画中画被浏览器拒绝，请再点一次');
        if (name === 'NotSupportedError') return T('当前浏览器不支持画中画');
        if (name === 'InvalidStateError') return T('视频尚未准备好，请稍后重试');
        if (name === 'SecurityError') return T('当前页面不允许使用画中画');
        return T('画中画启动失败：{0}', (e && e.message) ? e.message : String(e || ''));
    }

    function isPipVideo(video) {
        if (!video) return false;
        try {
            if (HAS_DOC && document.pictureInPictureElement === video) return true;
            if (video.webkitPresentationMode === 'picture-in-picture') return true;
            // 少数厂商浏览器不实现 document.pictureInPictureElement，
            // requestPictureInPicture() 却能成功；用事件维护的标记兜底。
            if (video.__kewePipActive === true) return true;
        } catch (e) {}
        return false;
    }

    function webkitRequestPip(video) {
        if (typeof video.webkitSetPresentationMode !== 'function') {
            return Promise.reject(new Error('picture-in-picture unsupported'));
        }
        if (typeof video.webkitSupportsPresentationMode === 'function' &&
            !video.webkitSupportsPresentationMode('picture-in-picture')) {
            return Promise.reject(new Error('picture-in-picture unsupported'));
        }
        video.webkitSetPresentationMode('picture-in-picture');
        video.__kewePipActive = true;
        return Promise.resolve();
    }

    function requestPip(video) {
        if (!video) return Promise.reject(new Error('no video'));
        try {
            if (typeof video.requestPictureInPicture === 'function') {
                // 标准 API 存在但被厂商实现成空壳时，继续尝试 WebKit
                // 回退；两个都失败才把标准错误抛给调用方。
                return Promise.resolve(video.requestPictureInPicture()).catch(function (e) {
                    if (typeof video.webkitSetPresentationMode === 'function') {
                        return webkitRequestPip(video);
                    }
                    throw e;
                });
            }
            // OPPO / 部分厂商浏览器只实现了 Safari 风格的 WebKit PiP。
            if (typeof video.webkitSetPresentationMode === 'function') {
                return webkitRequestPip(video);
            }
        } catch (e) {
            return Promise.reject(e);
        }
        return Promise.reject(new Error('picture-in-picture unsupported'));
    }

    function exitPip(video) {
        try {
            // WebKit 路径优先：这类浏览器即使页面里有 document.exitPictureInPicture
            // 的空壳，也不会改变 webkitPresentationMode。
            if (video && video.webkitPresentationMode === 'picture-in-picture' &&
                typeof video.webkitSetPresentationMode === 'function') {
                video.__kewePipActive = false;
                video.webkitSetPresentationMode('inline');
                return Promise.resolve();
            }
            if (video && video.__kewePipActive &&
                HAS_DOC && typeof document.exitPictureInPicture === 'function') {
                video.__kewePipActive = false;
                return Promise.resolve(document.exitPictureInPicture());
            }
            if (HAS_DOC && document.pictureInPictureElement === video &&
                typeof document.exitPictureInPicture === 'function') {
                return Promise.resolve(document.exitPictureInPicture());
            }
        } catch (e) {}
        return Promise.resolve();
    }

    function pad2(n) { return n < 10 ? '0' + n : String(n); }

    function fmtDuration(sec) {
        sec = Math.max(0, Math.floor(Number(sec) || 0));
        var h = Math.floor(sec / 3600);
        var m = Math.floor((sec % 3600) / 60);
        var s = sec % 60;
        return (h > 0 ? pad2(h) + ':' : '') + pad2(m) + ':' + pad2(s);
    }

    function value(v, fallback) {
        try {
            return (typeof v === 'function') ? v() : (v == null ? fallback : v);
        } catch (e) {
            return fallback;
        }
    }

    function truncate(s, n) {
        s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
        if (!n || s.length <= n) return s;
        return s.slice(0, Math.max(1, n - 1)) + '…';
    }

    function roundRect(ctx, x, y, w, h, r) {
        var rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
        ctx.beginPath();
        ctx.moveTo(x + rr, y);
        ctx.arcTo(x + w, y, x + w, y + h, rr);
        ctx.arcTo(x + w, y + h, x, y + h, rr);
        ctx.arcTo(x, y + h, x, y, rr);
        ctx.arcTo(x, y, x + w, y, rr);
        ctx.closePath();
    }

    function wrapText(ctx, text, maxWidth, maxLines) {
        text = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
        if (!text) return [];
        var lines = [];
        var cur = '';
        var truncated = false;
        var i;
        for (i = 0; i < text.length; i++) {
            var ch = text.charAt(i);
            var probe = cur + ch;
            if (ctx.measureText(probe).width > maxWidth && cur) {
                lines.push(cur);
                cur = ch;
                if (lines.length >= maxLines) { truncated = true; break; }
            } else {
                cur = probe;
            }
        }
        if (lines.length < maxLines && cur) lines.push(cur);
        if (truncated && lines.length) {
            var last = lines[lines.length - 1];
            while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) {
                last = last.slice(0, -1);
            }
            lines[lines.length - 1] = last + '…';
        }
        return lines;
    }

    function drawOrb(ctx, x, y, r, accent) {
        var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.12, x, y, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.18, accent || '#a78bfa');
        g.addColorStop(0.62, '#4c1d95');
        g.addColorStop(1, '#1e1b4b');
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.shadowColor = 'rgba(139,92,246,.55)';
        ctx.shadowBlur = 18;
        ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.font = '700 ' + Math.max(10, Math.round(r * 0.95)) + 'px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('◈', x, y + 1);
        ctx.restore();
    }

    function drawWave(ctx, x, y, w, h, t, color) {
        var bars = 7;
        var gap = w / bars;
        ctx.save();
        ctx.fillStyle = color || 'rgba(196,181,253,.92)';
        for (var i = 0; i < bars; i++) {
            var phase = t / 190 + i * 0.82;
            var amp = 0.24 + 0.76 * Math.abs(Math.sin(phase));
            var bh = Math.max(4, h * amp);
            var bw = Math.max(4, gap * 0.42);
            roundRect(ctx, x + i * gap, y + (h - bh) / 2, bw, bh, bw / 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function drawBadge(ctx, x, y, text, accent) {
        ctx.save();
        ctx.font = '600 15px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        var tw = ctx.measureText(text).width;
        var w = tw + 34;
        var h = 28;
        roundRect(ctx, x, y, w, h, 14);
        ctx.fillStyle = 'rgba(255,255,255,.13)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.16)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + 14, y + h / 2, 4, 0, Math.PI * 2);
        ctx.fillStyle = accent || '#a78bfa';
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, x + 24, y + h / 2 + 0.5);
        ctx.restore();
    }

    function drawCard(entry) {
        var canvas = entry.canvas;
        var ctx = entry.ctx;
        var W = canvas.width;
        var H = canvas.height;
        var accent = value(entry.opts.accent, '#8b5cf6');
        var t = Date.now();

        var bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#111827');
        bg.addColorStop(0.48, '#1e1b4b');
        bg.addColorStop(1, '#0f172a');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        var glow = ctx.createRadialGradient(W * 0.18, H * 0.2, 10, W * 0.18, H * 0.2, W * 0.55);
        glow.addColorStop(0, 'rgba(139,92,246,.28)');
        glow.addColorStop(0.55, 'rgba(79,70,229,.10)');
        glow.addColorStop(1, 'rgba(15,23,42,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);

        drawOrb(ctx, 42, 42, 18, accent);
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,.94)';
        ctx.font = '700 21px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(truncate(value(entry.opts.title, T('豆包语音通话')), 24), 72, 42);
        ctx.restore();

        var mode = String(value(entry.opts.mode, 'audio') || 'audio');
        var badge = value(entry.opts.badge, '');
        if (!badge) {
            badge = mode === 'screen' ? T('屏幕共享中') : (mode === 'camera' ? T('视频通话中') : T('语音通话中'));
        }
        drawBadge(ctx, 24, 72, truncate(badge, 16), accent);

        var status = truncate(value(entry.opts.status, T('画中画保活中')), 26);
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,.96)';
        ctx.font = '700 25px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(status, 26, 142);
        ctx.restore();

        var lines = value(entry.opts.lines, []) || [];
        if (!Array.isArray(lines)) lines = [lines];
        ctx.save();
        ctx.font = '400 16px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,.72)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        var ly = 174;
        for (var i = 0; i < lines.length && i < 2; i++) {
            var wrapped = wrapText(ctx, lines[i], W - 52, 2);
            for (var j = 0; j < wrapped.length; j++) {
                ctx.fillText(wrapped[j], 26, ly);
                ly += 23;
                if (ly > 272) break;
            }
            if (ly > 272) break;
        }
        ctx.restore();

        drawWave(ctx, 26, H - 48, 150, 24, t, 'rgba(196,181,253,.9)');

        var elapsed = fmtDuration(value(entry.opts.elapsed, 0));
        ctx.save();
        ctx.font = '600 16px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,.7)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(elapsed, W - 26, H - 38);
        ctx.restore();

        ctx.save();
        ctx.font = '500 12px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,.38)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(T('画中画保活中'), W - 26, H - 17);
        ctx.restore();
    }

    function drawVideoFrame(entry, video) {
        var canvas = entry.canvas;
        var ctx = entry.ctx;
        var W = canvas.width;
        var H = canvas.height;
        var vw = video.videoWidth || 0;
        var vh = video.videoHeight || 0;
        if (!vw || !vh) return false;

        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        var scale = Math.max(W / vw, H / vh);
        var dw = vw * scale;
        var dh = vh * scale;
        try {
            ctx.drawImage(video, (W - dw) / 2, (H - dh) / 2, dw, dh);
        } catch (e) {
            return false;
        }

        var top = ctx.createLinearGradient(0, 0, 0, 84);
        top.addColorStop(0, 'rgba(0,0,0,.62)');
        top.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = top;
        ctx.fillRect(0, 0, W, 84);

        var bottom = ctx.createLinearGradient(0, H - 82, 0, H);
        bottom.addColorStop(0, 'rgba(0,0,0,0)');
        bottom.addColorStop(1, 'rgba(0,0,0,.72)');
        ctx.fillStyle = bottom;
        ctx.fillRect(0, H - 82, W, 82);

        var accent = value(entry.opts.accent, '#8b5cf6');
        ctx.save();
        ctx.beginPath();
        ctx.arc(28, 30, 5, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.shadowColor = accent;
        ctx.shadowBlur = 10;
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,.94)';
        ctx.font = '700 18px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(truncate(value(entry.opts.title, T('豆包实时视频通话')), 22), 42, 30);
        ctx.restore();

        var elapsed = fmtDuration(value(entry.opts.elapsed, 0));
        ctx.save();
        ctx.font = '600 15px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,.82)';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(elapsed, W - 24, 30);
        ctx.restore();

        var status = truncate(value(entry.opts.status, T('视频通话中')), 28);
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.font = '600 16px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(status, 24, H - 26);
        ctx.restore();

        var lines = value(entry.opts.lines, []) || [];
        if (!Array.isArray(lines)) lines = [lines];
        // 视频画中画同时显示「用户刚说的」与「豆包正在说的」两行；
        // 之前的实现只画最后一行，用户字幕被豆包字幕顶掉，且豆包文本
        // 未收口前为空，于是 PiP 里永远只剩状态栏。
        if (lines.length) {
            var maxChars = Math.max(16, Math.floor((W - 48) / 16));
            var shown = lines.slice(-2);
            ctx.save();
            ctx.font = '600 16px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            for (var li = 0; li < shown.length; li++) {
                var line = truncate(shown[li], maxChars);
                if (!line) continue;
                // 最后一行（最新豆包回复）贴近状态栏，用户行在其上方。
                var y = H - 50 - (shown.length - 1 - li) * 20;
                ctx.fillStyle = li === shown.length - 1
                    ? 'rgba(255,255,255,.88)' : 'rgba(196,181,253,.86)';
                ctx.fillText(line, W - 24, y);
            }
            ctx.restore();
        }
        return true;
    }

    function tick(entry) {
        if (!entry || entry.cleaned) return;
        var video = null;
        try {
            video = entry.opts.videoSource ? entry.opts.videoSource() : null;
        } catch (e) {}
        var hasVideo = !!(video &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.videoHeight > 0);
        if (hasVideo) {
            var ok = drawVideoFrame(entry, video);
            if (ok) return;
        }
        drawCard(entry);
    }

    function captureStream(canvas) {
        try {
            if (canvas.captureStream) return canvas.captureStream(6);
            if (canvas.mozCaptureStream) return canvas.mozCaptureStream(6);
        } catch (e) {}
        return null;
    }

    function waitReady(video, timeout) {
        return new Promise(function (resolve) {
            if (!video || video.readyState >= 2) { resolve(); return; }
            var done = false;
            var timer = null;
            function finish() {
                if (done) return;
                done = true;
                if (timer) clearTimeout(timer);
                video.removeEventListener('loadeddata', finish);
                video.removeEventListener('canplay', finish);
                resolve();
            }
            video.addEventListener('loadeddata', finish);
            video.addEventListener('canplay', finish);
            timer = setTimeout(finish, timeout || 2000);
        });
    }

    function cleanupEntry(entry) {
        if (!entry || entry.cleaned) return;
        entry.cleaned = true;
        if (entry.timer) {
            clearInterval(entry.timer);
            entry.timer = null;
        }
        try { entry.video.pause(); } catch (e) {}
        try { entry.video.__kewePipActive = false; } catch (e) {}
        try { entry.video.srcObject = null; } catch (e) {}
        try { entry.video.removeAttribute('src'); } catch (e) {}
        try {
            if (entry.video.parentNode) entry.video.parentNode.removeChild(entry.video);
        } catch (e) {}
        try {
            if (entry.stream && entry.stream.getTracks) {
                entry.stream.getTracks().forEach(function (track) {
                    try { track.stop(); } catch (e) {}
                });
            }
        } catch (e) {}
        if (active === entry) active = null;
        try {
            if (document.documentElement && !document.pictureInPictureElement) {
                document.documentElement.classList.remove(PIP_CLASS);
            }
        } catch (e) {}
        try {
            if (typeof entry.opts.onState === 'function') entry.opts.onState(false);
        } catch (e) {}
    }

    function stopEntry(entry, exit) {
        if (!entry || entry.cleaned) return Promise.resolve();
        var p = Promise.resolve();
        try {
            if (exit && isPipVideo(entry.video)) {
                p = exitPip(entry.video);
            }
        } catch (e) {
            p = Promise.resolve();
        }
        return Promise.resolve(p).catch(function () {}).then(function () {
            cleanupEntry(entry);
        });
    }

    function start(key, opts) {
        var canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        var ctx = canvas.getContext('2d');
        if (!ctx) return Promise.resolve({ ok: false, error: T('画中画启动失败：{0}', 'canvas unavailable') });

        var entry = {
            key: key,
            opts: opts || {},
            canvas: canvas,
            ctx: ctx,
            video: null,
            stream: null,
            timer: null,
            cleaned: false,
            opened: false,
            promise: null
        };
        drawCard(entry);

        var stream = captureStream(canvas);
        if (!stream) {
            return Promise.resolve({ ok: false, error: T('当前浏览器不支持画中画') });
        }
        entry.stream = stream;

        var video = document.createElement('video');
        video.id = 'kewePipVideo' + (++seq);
        video.width = 640;
        video.height = 360;
        video.muted = true;
        video.defaultMuted = true;
        video.autoplay = true;
        video.controls = false;
        video.loop = false;
        video.disablePictureInPicture = false;
        video.setAttribute('muted', '');
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
        // 必须留在视口内且不是 display:none / visibility:hidden，否则部分
        // WebView 会认为 video 不可见而拒绝 PiP；2×2 + opacity .01 足够隐藏。
        video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;' +
            'opacity:.01;pointer-events:none;z-index:2147483647;background:#000';
        video.srcObject = stream;
        document.body.appendChild(video);
        entry.video = video;

        video.addEventListener('enterpictureinpicture', function () {
            video.__kewePipActive = true;
        });
        video.addEventListener('leavepictureinpicture', function () {
            video.__kewePipActive = false;
            cleanupEntry(entry);
        });
        // Safari / OPPO 的 WebKit 风格 PiP 不发 leavepictureinpicture，
        // 只会改 webkitPresentationMode；回到 inline 就是用户关了悬浮窗。
        video.addEventListener('webkitpresentationmodechanged', function () {
            if (video.webkitPresentationMode !== 'picture-in-picture') {
                video.__kewePipActive = false;
                cleanupEntry(entry);
            }
        });
        video.addEventListener('pause', function () {
            // 用户用原生 PiP 控件暂停时不强行恢复；页面回前台时再续播。
        });

        active = entry;

        var playPromise;
        try {
            playPromise = video.play();
        } catch (e) {
            playPromise = Promise.reject(e);
        }

        var chain = Promise.resolve(playPromise).catch(function (e) {
            return Promise.reject(e);
        }).then(function () {
            return waitReady(video, 2200);
        }).then(function () {
            if (entry.cleaned) throw new Error('closed');
            return requestPip(video);
        }).then(function () {
            if (entry.cleaned) return { ok: true };
            video.__kewePipActive = true;
            entry.opened = true;
            tick(entry);
            entry.timer = setInterval(function () { tick(entry); }, 260);
            try {
                if (document.documentElement) document.documentElement.classList.add(PIP_CLASS);
            } catch (e) {}
            try {
                if (typeof entry.opts.onState === 'function') entry.opts.onState(true);
            } catch (e) {}
            return { ok: true };
        }).catch(function (e) {
            var error = errText(e);
            cleanupEntry(entry);
            return { ok: false, error: error, raw: e };
        });

        entry.promise = chain;
        return chain;
    }

    function open(key, opts) {
        opts = opts || {};
        if (!supported()) {
            return Promise.resolve({ ok: false, error: reason(), unsupported: true });
        }
        if (active && active.key === key) {
            // 仍真正处于原生 PiP：只刷新绘制参数。
            if (active.opened && isPipVideo(active.video)) {
                active.opts = opts;
                tick(active);
                return Promise.resolve({ ok: true, already: true });
            }
            // active 还在、但原生窗口已被系统/用户关掉（部分 WebView 不发
            // leavepictureinpicture）：先清掉旧 video，再重新建立。
            if (active.opened) {
                var stale = active;
                return stopEntry(stale, true).then(function () {
                    return start(key, opts);
                });
            }
            return active.promise || Promise.resolve({ ok: false, error: T('画中画正在启动…') });
        }
        var prev = active ? stopEntry(active, true) : Promise.resolve();
        return prev.then(function () {
            return start(key, opts);
        });
    }

    function close(key) {
        if (!active) return Promise.resolve();
        if (key && active.key !== key) return Promise.resolve();
        return stopEntry(active, true);
    }

    function toggle(key, opts) {
        if (active && active.key === key && active.opened && isPipVideo(active.video)) {
            return close(key).then(function () { return { ok: true, closed: true }; });
        }
        return open(key, opts);
    }

    function isActive(key) {
        return !!(active && active.key === key && active.opened && isPipVideo(active.video));
    }

    function refresh(key) {
        if (active && (!key || active.key === key)) tick(active);
    }

    function current() {
        return active ? active.key : '';
    }

    if (HAS_DOC) {
        document.addEventListener('visibilitychange', function () {
            if (document.hidden || !active || active.cleaned) return;
            try { active.video.play(); } catch (e) {}
            tick(active);
        });
        if (global.addEventListener) {
            global.addEventListener('pageshow', function () {
                if (!active || active.cleaned) return;
                try { active.video.play(); } catch (e) {}
                tick(active);
            });
            global.addEventListener('focus', function () {
                if (!active || active.cleaned) return;
                try { active.video.play(); } catch (e) {}
                tick(active);
            });
        }
    }

    global.KewePip = {
        supported: supported,
        reason: reason,
        open: open,
        close: close,
        toggle: toggle,
        isActive: isActive,
        refresh: refresh,
        current: current,
        t: T,
        _debug: function () { return active; }
    };
})(window);
