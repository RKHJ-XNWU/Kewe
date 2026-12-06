// ds-files.js - DeepSeek ファイル管理前端（修复版）
// 修正内容：
// 1. ファイル一覧APIにタイムスタンプ + no-store を付与し、キャッシュでアップロード後に表示されないのを防ぐ
// 2. renderAttachBar が dsFiles に強依存しないようにし、chip が描画されないのを防ぐ
// 3. アップロードキューを堅牢にし、固まるのを防ぐ
// 4. dscFileInput* の change イベントを一元処理（deepseek-chat.js 側の重複バインドは削除済み）
(function () {
    'use strict';
    console.log('[DSF] スクリプトの読み込みを開始');

    var dsFiles = [];
    var dsSearchQ = '';
    var dsFilterCat = 'all';
    var attachedFileIds = [];

    // Promise キューでアップロードを直列化し、並行競合を防ぐ
    var uploadQueue = Promise.resolve();

    function $(id) { return document.getElementById(id); }
    function dsT(k) {
        try { return (window.I18N && window.I18N.t) ? window.I18N.t.apply(null, arguments) : k; }
        catch (e) { return k; }
    }

    function dsEsc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
        });
    }

    function dsToast(msg, type) {
        var wrap = $('dscToastWrap');
        if (!wrap) { console.log('[DSF]', msg); return; }
        var el = document.createElement('div');
        el.className = 'dsc-toast ' + (type || '');
        el.textContent = msg;
        wrap.appendChild(el);
        setTimeout(function () { el.remove(); }, 2600);
    }

    function fmtSize(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
        return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
    }

    function fmtTime(iso) {
        if (!iso) return '';
        try {
            var d = new Date(iso);
            var pad = function (n) { return String(n).padStart(2, '0'); };
            return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        } catch (e) { return ''; }
    }

    function catIcon(cat) {
        switch (cat) {
            case 'image': return '🖼️';
            case 'video': return '🎬';
            case 'document': return '📄';
            case 'code': return '💻';
            case 'minecraft': return '🧱';
            case 'audio': return '🎵';
            default: return '📦';
        }
    }

    // 【修正】タイムスタンプ + no-store を付与し、ブラウザキャッシュを防ぐ
    async function loadDsFiles() {
        try {
            var url = '/api/ds-files/list?category=' + encodeURIComponent(dsFilterCat) + '&_t=' + Date.now();
            var res = await fetch(url, { cache: 'no-store' });
            var data = await res.json();
            dsFiles = data.files || [];
            renderDsFiles();
        } catch (e) {
            dsToast(dsT('ファイル一覧の読み込みに失敗'), 'error');
        }
    }

    function getFilteredDsFiles() {
        if (!dsSearchQ) return dsFiles;
        var q = dsSearchQ.toLowerCase();
        return dsFiles.filter(function (f) {
            return (f.name || '').toLowerCase().indexOf(q) !== -1 ||
                (f.prompt || '').toLowerCase().indexOf(q) !== -1 ||
                (f.category || '').toLowerCase().indexOf(q) !== -1;
        });
    }

    function renderDsFiles() {
        var list = $('dscFilesList');
        if (!list) return;
        var filtered = getFilteredDsFiles();
        list.innerHTML = '';
        if (filtered.length === 0) {
            list.innerHTML = '<div class="dsc-files-empty"><span class="emoji">📭</span><p>' +
                (dsSearchQ ? '一致するファイルがありません' : 'ファイルがまだありません') + '</p></div>';
            return;
        }
        var frag = document.createDocumentFragment();
        filtered.forEach(function (f) {
            var el = document.createElement('div');
            el.className = 'dsc-file-item';
            el.dataset.id = f.id;
            el.innerHTML =
                '<div class="dsc-file-icon ' + f.category + '">' + catIcon(f.category) + '</div>' +
                '<div class="dsc-file-info">' +
                '<div class="dsc-file-name">' + dsEsc(f.name) + '</div>' +
                '<div class="dsc-file-meta">' +
                '<span>' + fmtSize(f.size) + '</span>' +
                '<span>' + fmtTime(f.createdAt) + '</span>' +
                (f.source === 'ai_generated' ? '<span style="color:#f0b8c8;">AI 生成</span>' : '') +
                '</div></div>' +
                '<div class="dsc-file-actions">' +
                '<button class="dsc-file-act-btn" data-act="attach" title="添付">📎</button>' +
                '<button class="dsc-file-act-btn" data-act="download" title="ダウンロード">⬇️</button>' +
                '<button class="dsc-file-act-btn del" data-act="delete" title="削除">🗑️</button>' +
                '</div>';
            frag.appendChild(el);
        });
        list.appendChild(frag);
    }

    function attachFile(fileId) {
        if (attachedFileIds.indexOf(fileId) !== -1) { dsToast('このファイルを添付しました', 'info'); return; }
        if (attachedFileIds.length >= 50) { dsToast('添付は最大 50 ファイルまで', 'info'); return; }
        attachedFileIds.push(fileId);
        renderAttachBar();
        dsToast('メッセージに添付しました', 'success');
    }

    function removeAttach(fileId) {
        attachedFileIds = attachedFileIds.filter(function (id) { return id !== fileId; });
        renderAttachBar();
    }

    // 【修正】dsFiles にファイルがあるかに依存せず、一覧未読み込みでも chip を表示
    function renderAttachBar() {
        var bar = $('dscAttachBar');
        if (!bar) return;
        if (attachedFileIds.length === 0) {
            bar.classList.remove('visible');
            bar.innerHTML = '';
            return;
        }
        bar.classList.add('visible');
        bar.innerHTML = '';
        attachedFileIds.forEach(function (id) {
            var f = dsFiles.find(function (x) { return x.id === id; });
            var chip = document.createElement('div');
            chip.className = 'dsc-attach-chip';
            var icon = f ? catIcon(f.category) : '📎';
            var name = f ? f.name : ('ファイル ' + String(id).slice(-8));
            chip.innerHTML =
                '<span>' + icon + '</span>' +
                '<span class="nm">' + dsEsc(name) + '</span>' +
                '<button class="rm" data-id="' + id + '">✕</button>';
            bar.appendChild(chip);
        });
    }

    function dsDataUrlBlob(uri) {
        var comma = uri.indexOf(',');
        if (comma < 0) throw new Error('invalid data url');
        var header = uri.substring(5, comma);
        var mime = header.split(';')[0] || 'application/octet-stream';
        var bin = atob(uri.substring(comma + 1));
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Blob([bytes], { type: mime });
    }

    function dsTriggerDownload(href, name, revoke) {
        var a = document.createElement('a');
        a.href = href;
        a.download = name || 'file';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        if (revoke) {
            setTimeout(function () { try { URL.revokeObjectURL(href); } catch (e) {} }, 3000);
        }
    }

    // 统一下载入口：
    //   · 有生成预览时直接用预览 Blob 下载，不再走一次慢速解密；
    //   · 普通文件走浏览器原生 attachment，服务端流式发送首字节；
    //   · 不再把整个文件 fetch 进内存后再保存，避免大文件等待与内存峰值。
    function dsDownloadFile(file, previewUrl) {
        file = file || {};
        var id = file.id || '';
        var name = file.name || 'file';
        var preview = previewUrl || file.preview || '';
        var toastStart = dsT('ダウンロードを開始...');

        if (preview && preview.indexOf('data:') === 0) {
            dsToast(toastStart, 'info');
            try {
                dsTriggerDownload(URL.createObjectURL(dsDataUrlBlob(preview)), name, true);
            } catch (e) {
                dsToast(dsT('ダウンロードに失敗しました：{0}', (e && e.message) || ''), 'error');
            }
            return;
        }

        if (!id) {
            dsToast(dsT('ダウンロードに失敗しました：{0}', 'missing file id'), 'error');
            return;
        }

        // 服务端已经改为「边解密边流式发送」，响应头在 0.6 秒内就会到达。
        // 这里直接用原生 attachment 下载，让浏览器立即显示下载进度，避免
        // 先 fetch 整个大文件到内存、期间页面看起来像卡住。
        dsToast(toastStart, 'info');
        dsTriggerDownload('/api/ds-files/download?id=' + encodeURIComponent(id) + '&download=1', name, false);
    }
    window.dscDownloadFile = dsDownloadFile;

    function downloadFile(fileId) {
        var meta = dsFiles.find(function (f) { return f.id === fileId; });
        dsDownloadFile(meta || { id: fileId, name: 'file' });
    }

    async function deleteFile(fileId) {
        var meta = dsFiles.find(function (f) { return f.id === fileId; });
        if (!meta) return;
        // 2026-11-26 · 单文件删除补二次确认，避免误触 🗑 直接永久删除
        if (!confirm(dsT('「{0}」を削除しますか？この操作は元に戻せません。', meta.name || fileId))) return;
        try {
            var res = await fetch('/api/ds-files/delete?id=' + encodeURIComponent(fileId), { method: 'DELETE' });
            if (!res.ok) throw new Error('削除に失敗しました');
            dsFiles = dsFiles.filter(function (f) { return f.id !== fileId; });
            attachedFileIds = attachedFileIds.filter(function (id) { return id !== fileId; });
            renderDsFiles();
            renderAttachBar();
            dsToast('削除しました', 'success');
        } catch (e) {
            dsToast('削除に失敗: ' + e.message, 'error');
        }
    }

    function dsIsVideoFile(file) {
        var mime = String((file && file.type) || '').toLowerCase();
        if (mime.indexOf('video/') === 0) return true;
        var name = String((file && file.name) || '').toLowerCase();
        var dot = name.lastIndexOf('.');
        if (dot < 0) return false;
        return ['mp4','mov','m4v','mkv','webm','avi','flv','wmv','mpeg','mpg','ts','m2ts','3gp','ogv','rm','rmvb','asf','vob'].indexOf(name.slice(dot + 1)) >= 0;
    }

    // 单块失败自动重试；手机上行弱网下，一次 TCP 抖动不应该让 2GB 视频
    // 整条上传作废。4xx（例如会话不存在）重试也没意义，直接抛出。
    async function dsUploadChunkWithRetry(uploadId, index, blob, pct, end, totalSize, statEl) {
        var lastErr = null;
        for (var attempt = 1; attempt <= 4; attempt++) {
            var fatal = false;
            try {
                var chunkRes = await fetch(
                    '/api/ds-files/upload/chunk?uploadId=' + encodeURIComponent(uploadId) + '&chunkIndex=' + index,
                    { method: 'POST', body: blob }
                );
                if (chunkRes.ok) return;
                var errObj = await chunkRes.json().catch(function () { return {}; });
                var errMsg = errObj.error || ('分割 ' + index + ' のアップロードに失敗');
                if (chunkRes.status >= 400 && chunkRes.status < 500) {
                    fatal = true;
                    throw new Error(errMsg);
                }
                lastErr = new Error(errMsg);
            } catch (e) {
                lastErr = e || new Error('network error');
                if (fatal) throw lastErr;
            }
            if (attempt < 4) {
                if (statEl) statEl.innerHTML = '<span>' + dsT('再試行') + ' ' + attempt + '/3</span><span>' + fmtSize(end) + ' / ' + fmtSize(totalSize) + '</span>';
                await new Promise(function (resolve) { setTimeout(resolve, 1200 * attempt); });
            }
        }
        throw lastErr || new Error('分割 ' + index + ' のアップロードに失敗');
    }

    async function doUploadFile(file) {
        if (file.size > 5 * 1024 * 1024 * 1024) {
            dsToast('ファイルが 5GB の上限を超えています', 'error');
            return;
        }
        if (dsIsVideoFile(file) && file.size > 2 * 1024 * 1024 * 1024) {
            dsToast('動画は最大 2GB までアップロードできます', 'error');
            return;
        }
        var prog = $('dscUploadProgress');
        var fill = $('dscUpFill');
        var nameEl = $('dscUpName');
        var statEl = $('dscUpStat');
        if (prog) prog.style.display = 'block';
        if (nameEl) nameEl.textContent = file.name;

        try {
            var startRes = await fetch('/api/ds-files/upload/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fileName: file.name,
                    fileSize: file.size,
                    mimeType: file.type || 'application/octet-stream'
                })
            });
            var startData;
            try {
                startData = await startRes.json();
            } catch (e) {
                throw new Error('アップロード開始に失敗（サーバーが無効な応答を返しました）');
            }
            if (!startRes.ok) throw new Error(startData.error || 'アップロード開始に失敗');
            var uploadId = startData.uploadId;
            var totalChunks = startData.totalChunks;
            var chunkSize = startData.chunkSize;

            for (var i = 0; i < totalChunks; i++) {
                var start = i * chunkSize;
                var end = Math.min(start + chunkSize, file.size);
                var blob = file.slice(start, end);
                var pct = Math.round(((i + 1) / totalChunks) * 100);
                await dsUploadChunkWithRetry(uploadId, i, blob, pct, end, file.size, statEl);
                if (fill) fill.style.width = pct + '%';
                if (statEl) statEl.innerHTML = '<span>' + pct + '%</span><span>' + fmtSize(end) + ' / ' + fmtSize(file.size) + '</span>';
            }

            var doneRes = await fetch('/api/ds-files/upload/complete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ uploadId: uploadId })
            });
            var doneData = await doneRes.json();
            if (!doneRes.ok) throw new Error(doneData.error || '結合に失敗');
            dsToast('アップロード成功: ' + file.name, 'success');

            // メッセージ欄へ即座に添付し、一覧の更新を待たない
            if (doneData.fileId) {
                attachFile(doneData.fileId);
                // dsFiles にまだ記録がなければ、まずプレースホルダを置き renderAttachBar に名前を表示させる
                if (!dsFiles.find(function (x) { return x.id === doneData.fileId; })) {
                    dsFiles.unshift({
                        id: doneData.fileId,
                        name: doneData.name || file.name,
                        size: doneData.size || file.size,
                        mimeType: doneData.mimeType || file.type || 'application/octet-stream',
                        category: doneData.category || 'other',
                        createdAt: new Date().toISOString(),
                        source: 'upload'
                    });
                    renderDsFiles();
                }
            }

            // サーバー一覧をもう一度取得し、データの一致を保証
            await loadDsFiles();

            setTimeout(function () {
                if (prog) prog.style.display = 'none';
                if (fill) fill.style.width = '0%';
            }, 1500);
        } catch (e) {
            dsToast('アップロードに失敗: ' + e.message, 'error');
            if (prog) prog.style.display = 'none';
        }
    }

    function uploadFile(file) {
        uploadQueue = uploadQueue.then(function () {
            return doUploadFile(file);
        }).catch(function (e) {
            console.error('[DSF] アップロードキューのエラー:', e);
            return Promise.resolve();
        });
        return uploadQueue;
    }

    // （AI 生图入口已下线：文件管理只负责文件本身，不再提供图片生成面板）

    function initDsFiles() {
        console.log('[DSF] 初期化');
        var panel = $('dscFilesPanel');
        if (!panel) { console.warn('[DSF] #dscFilesPanel が見つかりません'); return; }

        var openBtn = $('dscFilesToggle');
        var closeBtn = $('dscFilesClose');
        if (openBtn) {
            openBtn.addEventListener('click', function () {
                panel.classList.toggle('open');
                if (panel.classList.contains('open')) loadDsFiles();
            });
        }
        if (closeBtn) closeBtn.addEventListener('click', function () { panel.classList.remove('open'); });

        var clearBtn = $('dscFilesClearAllBtn');
        if (clearBtn) {
            clearBtn.addEventListener('click', async function () {
                if (!confirm(dsT('すべてのファイルを消去しますか？この操作は元に戻せません。'))) return;
                clearBtn.disabled = true;
                clearBtn.textContent = dsT('消去中…');
                try {
                    var res = await fetch('/api/ds-files/clear-all', { method: 'DELETE' });
                    if (!res.ok) throw new Error(dsT('消去に失敗しました'));
                    var j = {};
                    try { j = await res.json(); } catch (e) {}
                    // 后端现在会回传实际删除的数量，前端同步显示，避免「点了没反应」的错觉
                    dsToast(typeof j.removed === 'number'
                        ? dsT('{0} 件のファイルを消去しました', j.removed)
                        : dsT('すべてのファイルを消去しました'), 'success');
                    dsFiles = [];
                    attachedFileIds = [];
                    renderDsFiles();
                    renderAttachBar();
                } catch (e) {
                    dsToast(dsT('消去に失敗しました：{0}', e.message), 'error');
                } finally {
                    clearBtn.disabled = false;
                    clearBtn.textContent = dsT('🗑️ クリア');
                }
            });
        }

        var zone = $('dscUploadZone');
        var fileInput = $('dscFileInput');
        if (zone && fileInput) {
            fileInput.multiple = true;
            zone.addEventListener('click', function () { fileInput.click(); });
            zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('dragover'); });
            zone.addEventListener('dragleave', function () { zone.classList.remove('dragover'); });

            zone.addEventListener('drop', function (e) {
                e.preventDefault();
                zone.classList.remove('dragover');
                if (e.dataTransfer.files.length > 0) {
                    for (var i = 0; i < e.dataTransfer.files.length; i++) {
                        uploadFile(e.dataTransfer.files[i]);
                    }
                }
            });

            fileInput.addEventListener('change', function (e) {
                if (e.target.files.length > 0) {
                    var files = Array.prototype.slice.call(e.target.files);
                    e.target.value = '';
                    for (var i = 0; i < files.length; i++) {
                        uploadFile(files[i]);
                    }
                }
            });
        }

        document.querySelectorAll('.dsc-filter-chip').forEach(function (chip) {
            chip.addEventListener('click', function () {
                document.querySelectorAll('.dsc-filter-chip').forEach(function (c) { c.classList.remove('active'); });
                chip.classList.add('active');
                dsFilterCat = chip.dataset.cat;
                loadDsFiles();
            });
        });

        var searchInput = $('dscFilesSearch');
        var searchClear = $('dscFilesSearchClear');
        if (searchInput) {
            // —— 阻挡浏览器自动填充（Autofill）把账号/地址误灌进文件名搜索框 ——
            // 该字段在 HTML 里带 readonly，浏览器启发式会跳过它；用户一碰即解锁。
            var dsUserTouched = false;
            var dsUnlockSearch = function () {
                // 首次交互时字段仍是 readonly —— 说明此前的值是浏览器灌进来的，
                // 用户在那个状态下根本打不出字，直接清掉即可，不可能是用户输入。
                if (searchInput.hasAttribute('readonly')) {
                    if (searchInput.value) {
                        searchInput.value = '';
                        dsSearchQ = '';
                        if (searchClear) searchClear.classList.remove('visible');
                        renderDsFiles();
                    }
                    searchInput.removeAttribute('readonly');
                    if (searchInput.hasAttribute('autocomplete')) searchInput.setAttribute('autocomplete', 'off');
                }
                dsUserTouched = true;
            };
            ['pointerdown', 'touchstart', 'keydown', 'focus'].forEach(function (ev) {
                searchInput.addEventListener(ev, dsUnlockSearch, { passive: true });
            });

            // 二道防线：若浏览器无视 readonly 仍然灌值，在多个时间点清空
            var dsPurgeSearchAutofill = function () {
                if (dsUserTouched) return;
                if (!searchInput.value) return;
                searchInput.value = '';
                dsSearchQ = '';
                if (searchClear) searchClear.classList.remove('visible');
                renderDsFiles();
            };
            [0, 50, 150, 400, 900, 1800, 3000].forEach(function (ms) {
                setTimeout(dsPurgeSearchAutofill, ms);
            });
            document.addEventListener('visibilitychange', dsPurgeSearchAutofill);
            window.addEventListener('pageshow', dsPurgeSearchAutofill);
            window.addEventListener('focus', function () { setTimeout(dsPurgeSearchAutofill, 100); });

            searchInput.addEventListener('input', function () {
                dsUserTouched = true;
                dsSearchQ = searchInput.value.trim();
                if (searchClear) searchClear.classList.toggle('visible', dsSearchQ.length > 0);
                renderDsFiles();
            });
        }
        if (searchClear) {
            searchClear.addEventListener('click', function () {
                if (searchInput) searchInput.value = '';
                dsSearchQ = '';
                searchClear.classList.remove('visible');
                renderDsFiles();
            });
        }

        var list = $('dscFilesList');
        if (list) {
            list.addEventListener('click', function (e) {
                var item = e.target.closest('.dsc-file-item');
                if (!item) return;
                var fileId = item.dataset.id;
                var actBtn = e.target.closest('[data-act]');
                if (actBtn) {
                    var act = actBtn.dataset.act;
                    if (act === 'attach') attachFile(fileId);
                    else if (act === 'download') downloadFile(fileId);
                    else if (act === 'delete') deleteFile(fileId);
                    return;
                }
                var f = dsFiles.find(function (x) { return x.id === fileId; });
                if (f) {
                    if (f.category === 'image') {
                        window.open('/api/ds-files/download?id=' + encodeURIComponent(fileId), '_blank');
                    } else {
                        downloadFile(fileId);
                    }
                }
            });
        }

        var attachBar = $('dscAttachBar');
        if (attachBar) {
            attachBar.addEventListener('click', function (e) {
                var rm = e.target.closest('.rm');
                if (rm) removeAttach(rm.dataset.id);
            });
        }

        // AI 生图入口已下线（免费额度取消），不再绑定生成按钮。

        // dscFileInput* の複数選択アップロードを一元処理（deepseek-chat.js 側の重複バインドは削除済み）
        ['dscFileInputImage', 'dscFileInputDoc', 'dscFileInputVideo', 'dscFileInputAny'].forEach(function (id) {
            var inp = $(id);
            if (!inp) return;
            inp.multiple = true;
            inp.addEventListener('change', function (e) {
                if (e.target.files.length > 0) {
                    // まず全ファイル参照を取り出してから input をクリア（ファイル消失を防ぐ）
                    var files = Array.prototype.slice.call(e.target.files);
                    e.target.value = '';
                    for (var i = 0; i < files.length; i++) {
                        uploadFile(files[i]);
                    }
                }
            });
        });

        window.dsGetAttachedFileIds = function () { return attachedFileIds.slice(); };
        window.dsClearAttach = function () { attachedFileIds = []; renderAttachBar(); };
        window.dsLoadFiles = loadDsFiles;
        window.dsUploadFileDirectly = uploadFile;
        console.log('[DSF] ✅ 初期化完了');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initDsFiles);
    } else {
        initDsFiles();
    }
})();