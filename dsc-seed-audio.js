/* ============================================================
 * dsc-seed-audio.js —— Seed Audio 1.5（方舟音频生成）前端
 * ------------------------------------------------------------
 * 与旧版 1.0 的 OpenSpeech 不同：这里走方舟 Content Generation API，
 * 由后端 /api/doubao/seed-audio 统一鉴权与落盘。
 *
 * 支持「提示词」与「提示词 + 参考图片」两种输入（图片与参考音频互斥，
 * 页面只开放图片）。图片在本地裁到上游允许的宽高比并压到 1600px 内，
 * 避免 10MB / 比例不合格被上游直接拒绝。
 *
 * 限制（上游硬约束，前端如实提示，不假装能生成）：
 *   · 不支持纯音乐，提示词里必须写明台词；
 *   · 模型只按写明的台词出声，不会自动补台词。
 * ============================================================ */
(function (global) {
    'use strict';

    var API = '/api/doubao/seed-audio';
    var state = { image: '', busy: false };

    function $(id) { return document.getElementById(id); }
    function tr(s) {
        try {
            if (global.I18N && global.I18N.t) return global.I18N.t.apply(null, arguments);
        } catch (e) {}
        return s;
    }
    function setStatus(msg, kind) {
        var el = $('dscSeedStatus');
        if (!el) return;
        el.textContent = msg || '';
        el.className = 'dsc-seed-status' + (kind ? ' ' + kind : '');
    }

    // 把任意图片裁成上游允许的比例（0.4~2.5），最长边 ≤1600，最短边 ≥320
    function prepareImage(file, cb) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
            try {
                var ratio = img.width / img.height;
                var target = ratio;
                if (ratio < 0.4) target = 0.4;
                else if (ratio > 2.5) target = 2.5;
                var sw = img.width;
                var sh = Math.round(sw / target);
                if (sh > img.height) {
                    sh = img.height;
                    sw = Math.round(sh * target);
                }
                var scale = Math.min(1, 1600 / Math.max(sw, sh));
                if (Math.min(sw, sh) * scale < 320) {
                    scale = Math.min(1, 320 / Math.min(sw, sh));
                }
                var w = Math.max(300, Math.round(sw * scale));
                var h = Math.max(300, Math.round(sh * scale));
                var cv = document.createElement('canvas');
                cv.width = w;
                cv.height = h;
                var cx = cv.getContext('2d');
                cx.drawImage(img,
                    (img.width - sw) / 2, (img.height - sh) / 2, sw, sh,
                    0, 0, w, h);
                var data = cv.toDataURL('image/jpeg', 0.9);
                URL.revokeObjectURL(url);
                cb(data, w, h);
            } catch (e) {
                try { URL.revokeObjectURL(url); } catch (e2) {}
                cb('', 0, 0);
            }
        };
        img.onerror = function () {
            try { URL.revokeObjectURL(url); } catch (e) {}
            cb('', 0, 0);
        };
        img.src = url;
    }

    function clearImage() {
        state.image = '';
        var f = $('dscSeedImageFile');
        if (f) f.value = '';
        var p = $('dscSeedImagePreview');
        if (p) { p.src = ''; p.style.display = 'none'; }
        var n = $('dscSeedImageName');
        if (n) n.textContent = tr('参考画像（任意）');
        var c = $('dscSeedImageClear');
        if (c) c.style.display = 'none';
    }

    function open() {
        var ov = $('dscSeedAudioOverlay');
        if (!ov) return;
        ov.classList.add('open');
        setStatus('');
    }
    function close() {
        var ov = $('dscSeedAudioOverlay');
        if (ov) ov.classList.remove('open');
        try { var a = $('dscSeedAudio'); if (a) a.pause(); } catch (e) {}
    }

    async function generate() {
        if (state.busy) return;
        var prompt = ($('dscSeedPrompt') && $('dscSeedPrompt').value || '').trim();
        if (!prompt) {
            setStatus(tr('台詞を入力してください'), 'error');
            return;
        }
        state.busy = true;
        var btn = $('dscSeedGo');
        if (btn) btn.disabled = true;
        var res = $('dscSeedResult');
        if (res) res.style.display = 'none';
        setStatus(tr('生成中…'));
        try {
            var resp = await fetch(API, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({
                    prompt: prompt,
                    image: state.image,
                    outputFormat: ($('dscSeedFormat') && $('dscSeedFormat').value) || 'mp3',
                    sampleRate: 44100,
                    speechRate: parseInt(($('dscSeedRate') && $('dscSeedRate').value) || '0', 10) || 0,
                    subtitles: true,
                    watermark: false
                })
            });
            var data = {};
            try { data = await resp.json(); } catch (e) { data = {}; }
            if (!resp.ok) {
                throw new Error((data && (data.error || data.message)) || ('HTTP ' + resp.status));
            }
            if (!data.audioUrl) throw new Error(tr('音声の再生に失敗しました'));
            var audio = $('dscSeedAudio');
            if (audio) { audio.src = data.audioUrl; }
            var dl = $('dscSeedDownload');
            if (dl) { dl.href = data.audioUrl; dl.setAttribute('download', 'seed-audio.' + (data.format || 'mp3')); }
            var box = $('dscSeedSubsBox');
            var pre = $('dscSeedSubs');
            if (data.srt && pre && box) {
                pre.textContent = data.srt;
                box.style.display = '';
            } else if (box) {
                box.style.display = 'none';
            }
            if (res) res.style.display = '';
            setStatus('');
            try { if (audio) await audio.play(); } catch (e) {}
        } catch (e) {
            setStatus((e && e.message) || tr('音声の再生に失敗しました'), 'error');
        } finally {
            state.busy = false;
            if (btn) btn.disabled = false;
        }
    }

    function bind() {
        var btn = $('dscSeedAudioBtn');
        if (btn) btn.addEventListener('click', function () {
            try {
                var m = $('dscMoreMenu');
                if (m) m.classList.remove('open');
                var mb = $('dscMoreBtn');
                if (mb) mb.classList.remove('active');
            } catch (e) {}
            open();
        });
        var ov = $('dscSeedAudioOverlay');
        if (ov) ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
        var cb = $('dscSeedClose');
        if (cb) cb.addEventListener('click', close);
        var go = $('dscSeedGo');
        if (go) go.addEventListener('click', generate);
        var fi = $('dscSeedImageFile');
        if (fi) fi.addEventListener('change', function () {
            var f = fi.files && fi.files[0];
            if (!f) return;
            setStatus(tr('画像を処理中…'));
            prepareImage(f, function (data, w, h) {
                if (!data) { clearImage(); setStatus(tr('音声の再生に失敗しました'), 'error'); return; }
                state.image = data;
                var p = $('dscSeedImagePreview');
                if (p) { p.src = data; p.style.display = ''; }
                var n = $('dscSeedImageName');
                if (n) n.textContent = w + '×' + h;
                var c = $('dscSeedImageClear');
                if (c) c.style.display = '';
                setStatus('');
            });
        });
        var ic = $('dscSeedImageClear');
        if (ic) ic.addEventListener('click', clearImage);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind);
    } else {
        bind();
    }

    global.dscSeedAudio = { open: open, close: close };
})(typeof window !== 'undefined' ? window : this);
