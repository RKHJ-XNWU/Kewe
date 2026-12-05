/* ============================================================
 * dsc-seed-audio.js —— Seed Audio 1.5（方舟音频生成）前端
 * ------------------------------------------------------------
 * 只走 1.5：后端把 model 固定为 doubao-seed-audio-1-5-261128，
 * 任何回退到 1.0 / 其他音频模型的路径都不存在，额度只记音频生成 1.5。
 *
 * 输入形态（上游互斥）：
 *   · 提示词
 *   · 提示词 + 参考图片（role=reference_image）
 *   · 提示词 + 参考音频（role=reference_audio，1~6 段）
 * 图片与音频不能同时传；前端加入一侧时会清掉另一侧并提示。
 *
 * 约束：单段音频 2~30 秒、≤15MB、最多 6 段、合计 ≤180 秒；
 *       单次生成时长上限 6 分钟。
 * ============================================================ */
(function (global) {
    'use strict';

    var API = '/api/doubao/seed-audio';
    var MIN_AUDIO_SEC = 2;
    var MAX_AUDIO_SEC = 30;

    var state = { image: '', audios: [], busy: false };

    // 两个模型能力不同：1.0 单次最长 2 分钟、最多 3 段参考音频（单段 10MB）；
    // 1.5 单次最长 6 分钟、最多 6 段（单段 15MB）。
    function currentVersion() {
        var el = $('dscSeedVersion');
        return el && el.value === '1.0' ? '1.0' : '1.5';
    }
    function limitsFor(v) {
        return v === '1.0'
            ? { maxFiles: 3, maxBytes: 10 * 1024 * 1024, totalSec: 90, maxMinutes: 2 }
            : { maxFiles: 6, maxBytes: 15 * 1024 * 1024, totalSec: 180, maxMinutes: 6 };
    }
    function updateLimitHint() {
        var v = currentVersion();
        var el = $('dscSeedLimit');
        if (el) {
            el.textContent = v === '1.0'
                ? tr('1回の生成は最大2分です')
                : tr('1回の生成は最大6分です');
        }
        var title = $('dscSeedTitleText');
        if (title) title.textContent = v === '1.0' ? 'Seed Audio 1.0' : 'Seed Audio 1.5';
        renderAudios();
    }

    function $(id) { return document.getElementById(id); }
    function tr(s) {
        try {
            if (global.I18N && global.I18N.t) return global.I18N.t.apply(null, arguments);
        } catch (e) {}
        return s;
    }
    var warnTimer = 0;
    // 互斥提醒：显示 3 秒后自动消失，避免被后续成功状态立刻抹掉
    function warn(msg) {
        setStatus(msg, 'error');
        try { clearTimeout(warnTimer); } catch (e) {}
        warnTimer = setTimeout(function () {
            var el = $('dscSeedStatus');
            if (el && el.classList.contains('error')) setStatus('');
        }, 3000);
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

    function clearAudios() {
        state.audios = [];
        var f = $('dscSeedAudioFile');
        if (f) f.value = '';
        renderAudios();
    }

    function totalSeconds() {
        return state.audios.reduce(function (n, a) { return n + (a.dur || 0); }, 0);
    }

    function renderAudios() {
        var box = $('dscSeedAudioList');
        if (!box) return;
        box.innerHTML = '';
        state.audios.forEach(function (a, idx) {
            var row = document.createElement('div');
            row.className = 'dsc-seed-audio-item';
            var name = document.createElement('span');
            name.className = 'dsc-seed-audio-name';
            name.textContent = a.name + ' · ' + a.dur.toFixed(1) + 's';
            var del = document.createElement('button');
            del.type = 'button';
            del.className = 'dsc-seed-audio-del';
            del.textContent = tr('音声を削除');
            del.addEventListener('click', function () {
                state.audios.splice(idx, 1);
                renderAudios();
            });
            row.appendChild(name);
            row.appendChild(del);
            box.appendChild(row);
        });
        var hint = $('dscSeedAudioHint');
        if (hint) {
            var lim = limitsFor(currentVersion());
            hint.textContent = state.audios.length
                ? state.audios.length + '/' + lim.maxFiles + ' · ' + totalSeconds().toFixed(1) + 's'
                : tr(lim.maxFiles === 3 ? '参考音声（任意・最大3件）' : '参考音声（任意・最大6件）');
        }
    }

    function readDuration(file) {
        return new Promise(function (resolve) {
            var url = URL.createObjectURL(file);
            var au = new Audio();
            au.preload = 'metadata';
            au.onloadedmetadata = function () {
                var d = au.duration;
                URL.revokeObjectURL(url);
                resolve(isFinite(d) ? d : 0);
            };
            au.onerror = function () { URL.revokeObjectURL(url); resolve(0); };
            au.src = url;
        });
    }

    function readDataUrl(file) {
        return new Promise(function (resolve, reject) {
            var fr = new FileReader();
            fr.onload = function () { resolve(String(fr.result || '')); };
            fr.onerror = function () { reject(new Error('read failed')); };
            fr.readAsDataURL(file);
        });
    }

    async function addAudioFiles(files) {
        var list = Array.prototype.slice.call(files || []);
        if (!list.length) return;
        var lim = limitsFor(currentVersion());
        var warned = false;
        if (state.image) {
            clearImage();
            warned = true;
        }
        for (var i = 0; i < list.length; i++) {
            if (state.audios.length >= lim.maxFiles) {
                setStatus(tr(lim.maxFiles === 3 ? '音声は最大3件まで' : '音声は最大6件まで'), 'error');
                break;
            }
            var f = list[i];
            if (f.size > lim.maxBytes) {
                setStatus(tr(lim.maxBytes === 10 * 1024 * 1024
                    ? 'ファイルが大きすぎます（10MBまで）'
                    : 'ファイルが大きすぎます（15MBまで）'), 'error');
                continue;
            }
            if (!warned) setStatus(tr('音声を読み込み中…'));
            var dur = await readDuration(f);
            if (!(dur >= MIN_AUDIO_SEC && dur <= MAX_AUDIO_SEC)) {
                setStatus(tr('音声の長さは2〜30秒にしてください'), 'error');
                continue;
            }
            if (totalSeconds() + dur > lim.totalSec) {
                setStatus(tr(lim.totalSec === 90 ? '合計90秒までです' : '合計180秒までです'), 'error');
                break;
            }
            try {
                var data = await readDataUrl(f);
                state.audios.push({ name: f.name, dur: dur, data: data });
            } catch (e) {
                setStatus(tr('音声の再生に失敗しました'), 'error');
            }
        }
        renderAudios();
        if (warned) warn(tr('画像と音声は同時に指定できません'));
        else if (state.audios.length) setStatus('');
    }

    function open() {
        var ov = $('dscSeedAudioOverlay');
        if (!ov) return;
        ov.classList.add('open');
        updateLimitHint();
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
            setStatus(tr('プロンプトを入力してください'), 'error');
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
                    audios: state.audios.map(function (a) { return a.data; }),
                    version: currentVersion(),
                    outputFormat: ($('dscSeedFormat') && $('dscSeedFormat').value) || 'mp3',
                    sampleRate: 44100,
                    speechRate: parseInt(($('dscSeedRate') && $('dscSeedRate').value) || '0', 10) || 0,
                    subtitles: currentVersion() === '1.5',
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
            if (currentVersion() === '1.5' && data.srt && pre && box) {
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
        if (btn) {
            btn.setAttribute('title', tr('Seed Audio 1.5 音声生成'));
            btn.addEventListener('click', function () {
                try {
                    var m = $('dscMoreMenu');
                    if (m) m.classList.remove('open');
                    var mb = $('dscMoreBtn');
                    if (mb) mb.classList.remove('active');
                } catch (e) {}
                open();
            });
        }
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
            var warned = false;
            if (state.audios.length) {
                clearAudios();
                warned = true;
            }
            prepareImage(f, function (data, w, h) {
                if (!data) { clearImage(); setStatus(tr('音声の再生に失敗しました'), 'error'); return; }
                state.image = data;
                var p = $('dscSeedImagePreview');
                if (p) { p.src = data; p.style.display = ''; }
                var n = $('dscSeedImageName');
                if (n) n.textContent = w + '×' + h;
                var c = $('dscSeedImageClear');
                if (c) c.style.display = '';
                if (warned) warn(tr('画像と音声は同時に指定できません'));
                else if (!state.audios.length) setStatus('');
            });
        });
        var ic = $('dscSeedImageClear');
        if (ic) ic.addEventListener('click', clearImage);

        var af = $('dscSeedAudioFile');
        if (af) af.addEventListener('change', function () {
            addAudioFiles(af.files);
        });

        var ver = $('dscSeedVersion');
        if (ver) ver.addEventListener('change', function () {
            updateLimitHint();
            var lim = limitsFor(currentVersion());
            var kept = [];
            var total = 0;
            var why = '';
            state.audios.forEach(function (a) {
                var comma = a.data.indexOf(',');
                var bytes = comma > 0 ? Math.round((a.data.length - comma - 1) * 3 / 4) : 0;
                if (kept.length >= lim.maxFiles) { why = why || 'count'; return; }
                if (bytes > lim.maxBytes) { why = why || 'size'; return; }
                if (total + a.dur > lim.totalSec) { why = why || 'time'; return; }
                kept.push(a);
                total += a.dur;
            });
            if (why) {
                state.audios = kept;
                renderAudios();
                setStatus(tr(why === 'size'
                    ? 'ファイルが大きすぎます（10MBまで）'
                    : (why === 'time' ? '合計90秒までです' : '音声は最大3件まで')), 'error');
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind);
    } else {
        bind();
    }

    global.dscSeedAudio = { open: open, close: close };
})(typeof window !== 'undefined' ? window : this);
