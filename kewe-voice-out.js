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

        function fail() {
            if (failed || closed) return;
            failed = true;
            try { if (opts.onFail) opts.onFail(); } catch (x) {}
            close();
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
            var s = (e.streams && e.streams[0]) || new global.MediaStream([e.track]);
            try {
                el.srcObject = s;
                var p = el.play();
                if (p && p.catch) p.catch(fail);
                else if (!p) fail();
            } catch (x) { fail(); }
        };
        pc2.onconnectionstatechange = function () {
            if (pc2.connectionState === 'failed' || pc2.connectionState === 'closed') fail();
        };

        tracks.forEach(function (t) { try { pc1.addTrack(t, stream); } catch (x) {} });

        function close() {
            if (closed) return;
            closed = true;
            try { el.pause(); } catch (x) {}
            try { el.srcObject = null; } catch (x) {}
            try { if (el.parentNode) el.parentNode.removeChild(el); } catch (x) {}
            try { pc1.close(); } catch (x) {}
            try { pc2.close(); } catch (x) {}
            // 源轨也要停掉：否则旧的 MediaStreamDestination 还挂在 AudioContext 上，
            // 下一次重建会出现两条同时出声的路径（叠加 = 梳状滤波，听着像滋滋）
            try {
                tracks.forEach(function (t) { try { t.stop(); } catch (y) {} });
            } catch (x) {}
        }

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
            .then(function () { return true; })
            .catch(function (e) {
                try { console.warn('[VOICE-OUT] 通话音频回环失败，回退媒体音量：' + e); } catch (x) {}
                close();
                return false;
            });

        return { el: el, ready: ready, close: close, isClosed: function () { return closed; } };
    }

    global.KeweVoiceOut = {
        KEY: KEY,
        enabled: enabled,
        supported: supported,
        create: create
    };
})(typeof window !== 'undefined' ? window : this);
