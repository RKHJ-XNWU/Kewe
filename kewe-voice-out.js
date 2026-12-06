/* ============================================================
 * kewe-voice-out.js —— 把页内音频改走「通话音频流」
 * ------------------------------------------------------------
 * 背景：
 *   AudioContext / <audio srcObject=MediaStream> 默认走媒体音量，
 *   通话时声音偏小，音量键调的是「媒体」而不是「通话」。
 *   WebRTC 收到的远端音轨由系统按 USAGE_VOICE_COMMUNICATION 播放，
 *   音量键调的是通话音量，也更接近打电话的响度。
 *
 * 做法：
 *   把已有的 MediaStream（MediaStreamDestination / 麦克风回环）送进一个
 *   本机回环 PeerConnection，再用隐藏 <audio> 播远端音轨。
 *   任何一步失败都返回 null / ready=false，调用方继续用原输出，绝不静默变哑。
 *
 * 开关：localStorage['kewe_voice_stream'] === '0' 可强制关闭。
 * ============================================================ */
(function (global) {
    'use strict';

    var KEY = 'kewe_voice_stream';

    function queryOff() {
        try {
            var q = String((global.location && global.location.search) || '');
            if (!/[?&]voice=(0|off|media)\b/i.test(q)) return false;
            try { global.localStorage.setItem(KEY, '0'); } catch (x) {}
            return true;
        } catch (e) { return false; }
    }

    function disabled() {
        if (queryOff()) return true;
        try { return !!global.localStorage && global.localStorage.getItem(KEY) === '0'; }
        catch (e) { return false; }
    }

    function supported() {
        return !!(global.RTCPeerConnection && global.MediaStream);
    }

    function enabled() { return supported() && !disabled(); }

    // 通话链路会把 48k 立体声重采样到 16k 单声道；opus 默认码率偏低，
    // 高频先被砍掉，听感就是持续的「沙沙/滋滋」。这里把码率拉满、
    // 固定单声道并打开带内 FEC，从编码侧先消掉这一类杂音。
    function tuneOpus(sdp) {
        if (typeof sdp !== 'string' || !sdp) return sdp;
        var m = /a=rtpmap:(\d+)\s+opus\/48000/i.exec(sdp);
        if (!m) return sdp;
        var pt = m[1];
        var re = new RegExp('a=fmtp:' + pt + ' ([^\\r\\n]*)');
        var hit = re.exec(sdp);
        if (hit) {
            var cur = hit[1];
            var extra = '';
            if (!/maxaveragebitrate=/.test(cur)) extra += ';maxaveragebitrate=128000';
            if (!/stereo=/.test(cur)) extra += ';stereo=0;sprop-stereo=0';
            if (!/useinbandfec=/.test(cur)) extra += ';useinbandfec=1';
            return extra ? sdp.replace(re, 'a=fmtp:' + pt + ' ' + cur + extra) : sdp;
        }
        return sdp.replace(
            new RegExp('a=rtpmap:' + pt + '\\s+opus/48000[^\\r\\n]*'),
            '$&\r\na=fmtp:' + pt +
            ' maxaveragebitrate=128000;stereo=0;sprop-stereo=0;useinbandfec=1');
    }

    // 通话音频流默认可能被 Android 路由到听筒：通话音量开到最大，
    // 听筒的物理响度仍然很小。这里显式把远端 <audio> 的 sink 指到
    // 扬声器/外放设备；找不到或 setSinkId 不支持时返回 false，
    // 调用方会立刻退回 ctx.destination（媒体音量→扬声器），保证“大声”。
    function forceSpeaker(el, enabled) {
        return new Promise(function (resolve) {
            if (!enabled) { resolve(true); return; }
            if (!el || typeof el.setSinkId !== 'function') { resolve(false); return; }
            var md = global.navigator && global.navigator.mediaDevices;
            if (!md || typeof md.enumerateDevices !== 'function') { resolve(false); return; }
            var p;
            try { p = md.enumerateDevices(); } catch (e) { resolve(false); return; }
            if (!p || !p.then) { resolve(false); return; }
            p.then(function (devs) {
                var outs = (devs || []).filter(function (d) {
                    return d && d.kind === 'audiooutput';
                });
                var hit = null;
                for (var i = 0; i < outs.length; i++) {
                    var s = String((outs[i].label || '') + ' ' + (outs[i].deviceId || ''));
                    if (/speaker|loud|外放|スピーカー|스피커|扬声器/i.test(s)) { hit = outs[i]; break; }
                }
                if (!hit) {
                    for (var j = 0; j < outs.length; j++) {
                        if (String(outs[j].deviceId || '') === 'speaker') { hit = outs[j]; break; }
                    }
                }
                if (!hit) {
                    for (var k = 0; k < outs.length; k++) {
                        var t = String((outs[k].label || '') + ' ' + (outs[k].deviceId || ''));
                        if (!/earpiece|receiver|听筒|受話器|이어피스|auricular/i.test(t) &&
                            outs[k].deviceId) { hit = outs[k]; break; }
                    }
                }
                if (!hit) { resolve(false); return; }
                var q;
                try { q = el.setSinkId(hit.deviceId); } catch (e2) { resolve(false); return; }
                if (q && q.then) q.then(function () { resolve(true); }, function () { resolve(false); });
                else resolve(true);
            }, function () { resolve(false); });
        });
    }

    function create(stream, opts) {
        opts = opts || {};
        if (!enabled() || !stream || !stream.getAudioTracks) return null;
        var tracks = stream.getAudioTracks();
        if (!tracks.length) return null;

        var doc = global.document;
        if (!doc || !doc.body) return null;

        var el = doc.createElement('audio');
        el.autoplay = true;
        el.setAttribute('playsinline', '');
        el.setAttribute('webkit-playsinline', '');
        el.setAttribute('aria-hidden', 'true');
        el.volume = 1;
        // 不能 display:none：部分 Android WebView 会把它当成“不可见媒体”
        // 而不分配通话音频输出。用 1px 移出屏幕，媒体仍在正常播放。
        el.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;' +
            'pointer-events:none;left:-9999px;top:0';
        el.id = opts.id || 'keweVoiceOut';
        doc.body.appendChild(el);

        var pc1 = new global.RTCPeerConnection({ iceServers: [] });
        var pc2 = new global.RTCPeerConnection({ iceServers: [] });
        var closed = false;
        var failed = false;
        var gotTrack = false;
        var trackTimer = null;
        var lastResumeAt = 0;
        var resumeTimer = null;

        function scheduleResume(delay) {
            if (closed || resumeTimer) return;
            try {
                resumeTimer = global.setTimeout(function () {
                    resumeTimer = null;
                    tryPlay(false);
                }, Math.max(20, delay || 200));
            } catch (x) {}
        }

        // 隐藏 <audio> 在 Android 上会被音频焦点/后台策略单独暂停：
        // WebRTC 回环和 AudioContext 都还活着，但这个元素一停，整通 AI
        // 声音就断了。必须能主动 resume，并在 pause/stalled 时自动拉回。
        function tryPlay(strict) {
            if (closed) return;
            var now = Date.now();
            if (!strict && now - lastResumeAt < 200) {
                scheduleResume(220 - (now - lastResumeAt));
                return;
            }
            lastResumeAt = now;
            try {
                var p = el.play();
                if (p && p.catch) {
                    // 首次 ontrack 的播放被拒 = 自动播放策略/音频焦点失败，
                    // 必须触发调用方回退；后续自动 resume 失败只静默重试，
                    // 不能因为一次后台暂停就把整条回环拆掉。
                    p.catch(function () {
                        if (!strict && !closed) scheduleResume(500);
                        else if (strict) fail();
                    });
                }
            } catch (x) {
                if (strict) fail();
                else scheduleResume(500);
            }
        }

        // 不要用 addEventListener：旧 WebView 的 <audio> 事件绑定差异较大，
        // 直接挂属性在所有 Chromium/WebView 都生效。
        el.onpause = function () { if (!closed) { try { global.setTimeout(tryPlay, 80); } catch (x) {} } };
        el.onstalled = function () { if (!closed) { try { global.setTimeout(tryPlay, 120); } catch (x) {} } };
        el.onended = function () { if (!closed) { try { global.setTimeout(tryPlay, 80); } catch (x) {} } };

        function fail() {
            if (failed || closed) return;
            failed = true;
            try { if (opts.onFail) opts.onFail(); } catch (x) {}
            // 失败回退时不能停源轨：调用方还要把同一路 MediaStream
            // 接回 ctx.destination / 原 <audio>，停轨会直接变哑。
            close(false);
        }

        pc1.onicecandidate = function (e) {
            if (!e.candidate || closed) return;
            try { pc2.addIceCandidate(e.candidate); } catch (x) {}
        };
        pc2.onicecandidate = function (e) {
            if (!e.candidate || closed) return;
            try { pc1.addIceCandidate(e.candidate); } catch (x) {}
        };
        pc2.ontrack = function (e) {
            if (closed) return;
            gotTrack = true;
            if (trackTimer) { try { global.clearTimeout(trackTimer); } catch (x0) {} trackTimer = null; }
            var s = (e.streams && e.streams[0]) || new global.MediaStream([e.track]);
            try {
                el.srcObject = s;
                tryPlay(true);
            } catch (x) { fail(); }
        };
        var discTimer = null;
        pc2.onconnectionstatechange = function () {
            var st = pc2.connectionState;
            if (st === 'failed' || st === 'closed') { fail(); return; }
            if (st === 'disconnected') {
                if (discTimer) return;
                discTimer = global.setTimeout(function () {
                    discTimer = null;
                    if (!closed && pc2.connectionState !== 'connected') fail();
                }, 1500);
                return;
            }
            if (st === 'connected') {
                if (discTimer) { try { global.clearTimeout(discTimer); } catch (x) {} discTimer = null; }
                tryPlay();
            }
        };

        tracks.forEach(function (t) { try { pc1.addTrack(t, stream); } catch (x) {} });

        function close(stopTracks) {
            if (!closed) {
                closed = true;
                if (discTimer) { try { global.clearTimeout(discTimer); } catch (x) {} discTimer = null; }
                if (resumeTimer) { try { global.clearTimeout(resumeTimer); } catch (x) {} resumeTimer = null; }
                try { el.pause(); } catch (x) {}
                try { el.srcObject = null; } catch (x) {}
                try { if (el.parentNode) el.parentNode.removeChild(el); } catch (x) {}
                try { pc1.close(); } catch (x) {}
                try { pc2.close(); } catch (x) {}
            }
            // 源轨也要停掉：否则旧的 MediaStreamDestination 还挂在 AudioContext 上，
            // 下一次重建会出现两条同时出声的路径（叠加 = 梳状滤波，听着像滋滋）。
            // 但 fail() 回退时必须保留，否则调用方接回去的是一组已 stop 的死轨；
            // 后续显式 close() 仍然要补停这些轨，避免回退路径泄漏。
            if (stopTracks !== false) {
                try {
                    tracks.forEach(function (t) { try { t.stop(); } catch (y) {} });
                } catch (x) {}
            }
        }

        // 没有远端音轨（SDP 没走通 / WebView 不派发 track）时不能把声音
        // 留在一个没人消费的 MediaStreamDestination 上；3 秒内没有 track
        // 就触发调用方回退 ctx.destination，宁可媒体音量也不能哑。
        try {
            trackTimer = global.setTimeout(function () {
                if (!gotTrack && !closed) fail();
            }, 3000);
        } catch (x) {}

        var ready = pc1.createOffer()
            .then(function (offer) { return pc1.setLocalDescription(offer); })
            .then(function () { return pc2.setRemoteDescription(pc1.localDescription); })
            .then(function () { return pc2.createAnswer(); })
            .then(function (ans) {
                // 本地 answer 先调 opus 参数再落地，另一侧拿到的就是调好的 SDP
                try { ans.sdp = tuneOpus(ans.sdp); } catch (x) {}
                return pc2.setLocalDescription(ans);
            })
            .then(function () { return pc1.setRemoteDescription(pc2.localDescription); })
            .then(function () { return forceSpeaker(el, opts.forceSpeaker === true); })
            .then(function (speakerOk) {
                // ★ 外放锁定是“加分项”，不是出声的前提。
                //   Android WebView 上 setSinkId 可能返回成功但实际没有
                //   可用 sink，之前把失败直接当成整体失败，会把已经建立
                //   好的通话回环一起关掉，表现就是“打电话完全没声音”。
                //   这里失败只记日志，保留默认音频输出，确保先有声音。
                if (!speakerOk) {
                    try { console.warn('[VOICE-OUT] 外放锁定失败，保留默认通话音频输出'); } catch (x) {}
                }
                tryPlay();
                return true;
            })
            .catch(function (e) {
                try { console.warn('[VOICE-OUT] 通话音频回环失败，回退媒体音量：' + e); } catch (x) {}
                close(false);
                return false;
            });

        return {
            el: el, ready: ready, close: close,
            resume: function () { tryPlay(); return !closed; },
            isClosed: function () { return closed; }
        };
    }

    global.KeweVoiceOut = {
        KEY: KEY,
        enabled: enabled,
        supported: supported,
        create: create
    };
})(typeof window !== 'undefined' ? window : this);
