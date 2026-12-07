/* ============================================================
 * dsc-realtime-video.js
 * 豆包 Doubao-Seed-Realtime-1.0 端到端实时音视频通话（全屏单页覆盖层）
 *
 *   · 浏览器 ⇄ 本地 Dart 服务 WebSocket 代理 ⇄ 火山引擎 /api/v3/realtime
 *   · 20ms PCM16/16k 上行、24k PCM 下行；摄像头 JPEG 2 FPS 上行
 *   · 摄像头上/下/前后切换、静音、打断；音频/视频按摄像头状态分别计价
 *   · 通话结束（挂断/退出）才把五段格式 .sts 记录写入当前账号 data/jilmtshx
 *   · 六语 UI（zh/ja/en/ko/ru/fr），不新增页面，保持单页应用
 * ============================================================ */
(function () {
    'use strict';

    // 非中文界面使用 K 品牌字标，避免视频通话头像残留汉字；中文界面保留「豆」。
    function orbMark() {
        try { if (window.I18N && I18N.getLang && I18N.getLang() !== 'zh') return 'K'; } catch (e) {}
        return '豆';
    }

    var IN_RATE = 16000;
    var OUT_RATE = 24000;
    var FRAME = 320;                 // 20ms @ 16k
    var MAX_BUFFERED = 2 * 1024 * 1024;
    var VIDEO_W = 720;
    var VIDEO_H = 1280;
    var VIDEO_FPS_MS = 500;          // 官方上限 2 FPS
    var RATE_VIDEO = 0.4;            // 元/分钟（视频，4 毛）
    var RATE_VOICE = 0.2;            // 元/分钟（音频，2 毛）
    var RATE_SCREEN = 0.4;           // 元/分钟（屏幕共享，4 毛，业务定价）
    var SCREEN_W = 1280;             // 官方建议横屏 1280×720
    var SCREEN_H = 720;
    var SCREEN_FPS_MS = 500;         // 与摄像头一致：≤2 FPS
    var VOICES = [
        { id: 'zh_female_vv_uranus_bigtts', name: 'Vivi 2.0', names: { zh:'Vivi 2.0', ja:'Vivi 2.0', en:'Vivi 2.0', ko:'Vivi 2.0', ru:'Vivi 2.0', fr:'Vivi 2.0' }, gender: 'female', def: true },
        { id: 'zh_female_xiaohe_uranus_bigtts', name: '小何 2.0', names: { zh:'小何 2.0', ja:'シャオホー 2.0', en:'Xiaohe 2.0', ko:'샤오허 2.0', ru:'Сяохэ 2.0', fr:'Xiaohe 2.0' }, gender: 'female', def: false },
        { id: 'zh_male_m191_uranus_bigtts', name: '云舟 2.0', names: { zh:'云舟 2.0', ja:'ユンジョウ 2.0', en:'Yunzhou 2.0', ko:'윈저우 2.0', ru:'Юньчжоу 2.0', fr:'Yunzhou 2.0' }, gender: 'male', def: false },
        { id: 'zh_male_taocheng_uranus_bigtts', name: '小天 2.0', names: { zh:'小天 2.0', ja:'シャオティエン 2.0', en:'Xiaotian 2.0', ko:'샤오티엔 2.0', ru:'Сяотянь 2.0', fr:'Xiaotian 2.0' }, gender: 'male', def: false }
    ];

    var V = {
        open: false,
        active: false,
        connecting: false,
        finished: false,
        ws: null,
        wsUrl: '',
        voice: VOICES[0].id,
        lang: 'zh',
        callLang: 'auto',
        userName: '',
        status: null,
        turns: [],
        seq: 0,
        durationSec: 0,
        costFen: 0,
        costYuan: 0,
        startedAt: 0,
        timer: null,
        micStream: null,
        micOn: true,
        camStream: null,
        camOn: false,
        camFacing: 'environment',
        camToken: 0,
        camTimer: null,
        frameSeq: 0,
        // 手电筒（MediaStreamTrack torch）
        torchOn: false,
        torchStream: null,
        torchSupported: false,
        torchChecked: false,
        // 屏幕共享（getDisplayMedia → JPEG 帧）
        sharing: false,
        shareStream: null,
        shareSurface: '',
        shareWasCam: false,
        shareSec: 0,
        shareBusy: false,
        // 屏幕共享自动画中画：只有本模块自动拉起时才在共享结束时关闭，
        // 用户在共享前已经手动开的 PiP 不误关。
        pipAutoShare: false,
        pipPrewarm: null,
        adbSharing: false,
        adbFrames: 0,
        lastFrameB64: '',
        lastFrameAt: 0,
        ac: null,
        inRate: 48000,
        proc: null,
        src: null,
        pend: [],
        skipFrames: 0,
        // 外放自激门控（见 echoGate）
        echoGateUntil: 0,
        echoHits: 0,
        playCtx: null,
        play: null,
        playGain: null,
        playComp: null,
        playDest: null,
        playEl: null,
        // 底增益 2.0：12 倍会把底噪放大 12 倍并顶满限峰器（破音/沙沙）。
        playBaseGain: 2.0,
        voiceOut: null,
        voiceDest: null,
        sources: [],
        nextTime: 0,
        pipOpening: false,
        pipPulse: null,
        pipRefreshAt: 0,
        gotAudio: false,
        audioFail: 0,
        audioOk: 0,
        audioErrAt: 0,
        lastAudioErr: '',
        // 后台本地播放（服务端 Termux 播放器）：页面隐藏时音频交给后端出声
        localAudio: false,
        localAudioPending: false,
        localAudioWant: false,
        speaking: false,
        curText: '',
        curUserText: '',
        lastUserFinal: '',
        lastUserDelta: '',
        userDeltaCumulative: false,
        liveUserTurn: null,
        liveAiTurn: null,
        userItemId: '',
        userStarted: false,
        userOpen: false,
        subsTimer: null,
        audioText: '',
        audioFinal: '',
        audioTextSeen: false,
        textFinal: '',
        lastAssistantText: '',
        expandedSeqs: {},
        histOpen: false,
        histRecords: [],
        histSelected: {},
        histDetail: null,
        savePromise: null,
        pageHideBound: false,
        connectTimer: null,
        bgAnchor: null,
        bgPulse: null,
        wakeLock: null,
        micWatchdog: null,
        micBusy: false,
        micLastAt: 0,
        micMuteAt: 0,
        // ★ 防抢答（2026-12-03）：本地人声判定 + 新一轮回复的观察窗。
        //   服务端判停只认静音时长，用户读长句/唱歌时的句中停顿会被误判成
        //   “说完了”，于是话没说完豆包就开口。这里用本地麦克风能量做二次确认：
        //   触发时用户还在说 → 先压住音频 320ms，仍在说就 response.cancel。
        micFloor: 0.004,      // 噪声底（自适应）
        voiceAt: 0,           // 最近一次判定为“有人声”的时间戳
        voiceRunMs: 0,        // 连续人声累计时长
        holdTimer: null,      // 观察窗定时器
        holdUntil: 0,
        holdBuf: [],          // 观察窗内压住的音频（base64）
        holdBytes: 0,
        holdVoicedMs: 0,      // 观察窗内累计人声
        dropAll: false,       // 本轮被判抢答，后续残留全部丢弃
        guardUntil: 0,        // 抢答冷却：短时间内再抢答直接取消
        respAt: 0,            // 本轮 response.created 时间
        playHead: 0.06,       // 播放提前量（抖动缓冲，自适应 60~180ms）
        lastTail: null,       // 上一块 PCM 的末样本，用于跳变检测
        playUntilWall: 0,     // 喇叭还会响到什么时候（墙钟），用于回声豁免
        stopToken: 0,
        // 人设提示词：与语音通话共用 duplexInstructions，
        // 面板若提供独立的视频人设框（dscDbVideoInstr）则优先使用。
        instructions: ''
    };

    // 观察窗与判定阈值（单位 ms）
    var HOLD_MS = 320;
    var HOLD_VOICE_MS = 130;
    var VOICE_FRESH_MS = 240;
    var GUARD_COOLDOWN_MS = 1500;

    // ------------------------------------------------------------
    // 六语文案
    // ------------------------------------------------------------
    var L = {
        zh: {
            title: '豆包实时视频通话', subtitle: '端到端实时音视频 · 全屏 · 四种官方 2.0 音色',
            callLang: '通话语言（37 种）', callLangAuto: '自动跟随用户',
            voiceTitle: '选择音色', female: '女声', male: '男声', defaultTag: '默认',
            rate: '视频 ¥0.40/分钟 · 音频 ¥0.20/分钟 · 屏幕共享 ¥0.40/分钟', start: '开始视频通话',
            history: '通话记录', close: '关闭', connecting: '正在连接…', connected: '已连接',
            listening: '正在聆听…', speaking: '豆包正在说话…', muted: '已静音',
            expand: '展开', collapse: '收起',
            mic: '静音', unmute: '取消静音', camera: '摄像头', cameraOff: '摄像头已关闭',
            flashlight: '手电筒', flashlightOff: '关闭',
            torchUnsupported: '当前设备或浏览器不支持手电筒',
            torchFail: '手电筒操作失败：{0}',
            screenShare: '屏幕共享', screenShareStop: '停止共享',
            shareUnsupported: '当前浏览器没有屏幕共享 API，且没有可用的 ADB 通道。请改用支持屏幕共享的浏览器，或在 Termux 中开启 ADB。',
            shareFail: '屏幕共享失败：{0}',
            shareStarted: '屏幕共享已开启 · ¥0.40/分钟',
            shareStopped: '屏幕共享已结束',
            sharingBar: '屏幕共享中 · ¥0.40/分钟',
            shareAdbConnecting: '正在连接手机屏幕采集…', shareAdbStarted: '手机屏幕共享已开启 · 请切到要共享的应用 · ¥0.40/分钟',
            sharePreviewHidden: '屏幕共享中 · 预览已隐藏（防止递归镜像）',
            shareAdbEnded: '手机屏幕采集已结束',
            shareAdbUnavailable: 'ADB 屏幕采集不可用：请先在 Termux 执行 adb connect 127.0.0.1:5555，并开启无线调试',
            shareAdbBusy: '已有屏幕采集任务在运行，请稍后再试',
            shareAdbFail: '手机屏幕采集失败：{0}',
            shareAdbNotReady: '实时会话尚未就绪，请稍后再试',
            shareFfmpegMissing: '缺少 ffmpeg：请在 Termux 执行 pkg install ffmpeg 后重试',
            switchCam: '切换摄像头', switchShort: '切换', interrupt: '打断', hangup: '挂断',
            textPlaceholder: '输入文字，豆包会用语音回答…', send: '发送',
            you: '你', doubao: '豆包', noHistory: '暂无通话记录',
            selectAll: '全选', deleteSelected: '删除所选', clearAll: '清空全部',
            cancel: '取消', delete: '删除',
            confirmDelete: '删除选中的 {0} 条通话记录？此操作不可恢复。',
            confirmClear: '清空全部通话记录？此操作不可恢复。',
            deleted: '已删除 {0} 条记录', cleared: '已清空 {0} 条记录',
            readonly: '只读记录，不能修改', detail: '通话详情', back: '返回',
            saveFail: '通话记录保存失败：{0}', camFail: '无法打开摄像头：{0}',
            micFail: '无法使用麦克风：{0}', connFail: '连接失败：{0}',
            upstreamFail: '实时音视频服务连接失败：{0}', endedRemote: '通话已断开',
            configMissing: '配置不完整，请检查 API Key', loading: '正在检查配置…', network: '网络异常', mins: '分钟', secs: '秒',
            noRecords: '暂无记录', historySub: '只读 · 支持单条/批量删除与一键清空',
            userFallback: '用户', saved: '通话记录已保存', selected: '已选 {0} 条',
            camUnsupported: '当前环境不支持摄像头（需要 HTTPS 或 localhost）',
            textMode: '文字输入', cameraOn: '打开摄像头', retry: '重试'
        },
        ja: {
            title: '豆包リアルタイム映像通話', subtitle: '端末間リアルタイム映像音声 · 全画面 · 公式 2.0 音色 4 種',
            callLang: '通話言語（37 種）', callLangAuto: 'ユーザーに合わせる',
            voiceTitle: '音色を選択', female: '女性', male: '男性', defaultTag: '既定',
            rate: '映像 ¥0.40/分 · 音声 ¥0.20/分 · 画面共有 ¥0.40/分', start: '映像通話を開始',
            history: '通話履歴', close: '閉じる', connecting: '接続中…', connected: '接続済み',
            listening: '聞き取り中…', speaking: '豆包が話しています…', muted: 'ミュート中',
            expand: '展開', collapse: '閉じる',
            mic: 'ミュート', unmute: 'ミュート解除', camera: 'カメラ', cameraOff: 'カメラはオフです',
            flashlight: 'ライト', flashlightOff: 'オフ',
            torchUnsupported: 'この端末またはブラウザはライトに対応していません',
            torchFail: 'ライトの操作に失敗しました：{0}',
            screenShare: '画面共有', screenShareStop: '共有を停止',
            shareUnsupported: 'このブラウザには画面共有 API がなく、ADB チャネルも利用できません。画面共有対応ブラウザを使うか、Termux で ADB を有効にしてください。',
            shareFail: '画面共有に失敗しました：{0}',
            shareStarted: '画面共有を開始しました · ¥0.40/分',
            shareStopped: '画面共有を終了しました',
            sharingBar: '画面共有中 · ¥0.40/分',
            shareAdbConnecting: 'スマホ画面の取得に接続中…', shareAdbStarted: 'スマホ画面共有を開始しました · 共有するアプリに切り替えてください · ¥0.40/分',
            sharePreviewHidden: '画面共有中 · プレビューは再帰ミラー防止のため非表示です',
            shareAdbEnded: 'スマホ画面の取得が終了しました',
            shareAdbUnavailable: 'ADB 画面取得を利用できません：Termux で adb connect 127.0.0.1:5555 を実行し、ワイヤレスデバッグを有効にしてください',
            shareAdbBusy: '画面取得が実行中です。しばらくしてから再試行してください',
            shareAdbFail: 'スマホ画面の取得に失敗しました：{0}',
            shareAdbNotReady: 'リアルタイムセッションの準備ができていません。少し待ってから再試行してください',
            shareFfmpegMissing: 'ffmpeg がありません：Termux で pkg install ffmpeg を実行して再試行してください',
            switchCam: 'カメラ切替', switchShort: '切替', interrupt: '割り込み', hangup: '終了',
            textPlaceholder: '文字を入力すると、豆包が音声で回答します…', send: '送信',
            you: 'あなた', doubao: '豆包', noHistory: '通話履歴がありません',
            selectAll: 'すべて選択', deleteSelected: '選択を削除', clearAll: 'すべて削除',
            cancel: 'キャンセル', delete: '削除',
            confirmDelete: '選択した {0} 件の通話記録を削除しますか？元に戻せません。',
            confirmClear: 'すべての通話記録を削除しますか？元に戻せません。',
            deleted: '{0} 件の記録を削除しました', cleared: '{0} 件の記録を消去しました',
            readonly: '閲覧専用・編集不可', detail: '通話詳細', back: '戻る',
            saveFail: '通話記録の保存に失敗：{0}', camFail: 'カメラを開けません：{0}',
            micFail: 'マイクを使用できません：{0}', connFail: '接続に失敗：{0}',
            upstreamFail: 'リアルタイム映像通話サービスに接続できません：{0}', endedRemote: '通話が切断されました',
            configMissing: '設定が不完全です。API Key を確認してください', loading: '設定を確認しています…', network: 'ネットワーク異常', mins: '分', secs: '秒',
            noRecords: '記録なし', historySub: '閲覧専用・単件/一括削除と全削除に対応',
            userFallback: 'ユーザー', saved: '通話記録を保存しました', selected: '{0} 件選択中',
            camUnsupported: 'この環境ではカメラを使用できません（HTTPS または localhost が必要）',
            textMode: '文字入力', cameraOn: 'カメラを開く', retry: '再試行'
        },
        en: {
            title: 'Doubao realtime video call', subtitle: 'End-to-end realtime audio & video · Full screen · Four official 2.0 voices',
            callLang: 'Call language (37)', callLangAuto: 'Follow the user',
            voiceTitle: 'Choose a voice', female: 'Female', male: 'Male', defaultTag: 'Default',
            rate: 'Video ¥0.40/min · Audio ¥0.20/min · Screen ¥0.40/min', start: 'Start video call',
            history: 'Call history', close: 'Close', connecting: 'Connecting…', connected: 'Connected',
            listening: 'Listening…', speaking: 'Doubao is speaking…', muted: 'Muted',
            expand: 'Expand', collapse: 'Collapse',
            mic: 'Mute', unmute: 'Unmute', camera: 'Camera', cameraOff: 'Camera is off',
            flashlight: 'Flashlight', flashlightOff: 'Off',
            torchUnsupported: 'This device or browser does not support the flashlight',
            torchFail: 'Flashlight action failed: {0}',
            screenShare: 'Share screen', screenShareStop: 'Stop sharing',
            shareUnsupported: 'This browser has no screen-sharing API and no ADB channel. Use a browser that supports screen sharing, or enable ADB in Termux.',
            shareFail: 'Screen sharing failed: {0}',
            shareStarted: 'Screen sharing started · ¥0.40/min',
            shareStopped: 'Screen sharing stopped',
            sharingBar: 'Sharing screen · ¥0.40/min',
            shareAdbConnecting: 'Connecting to phone screen capture…', shareAdbStarted: 'Phone screen sharing started · switch to the app you want to share · ¥0.40/min',
            sharePreviewHidden: 'Screen sharing · preview hidden to prevent recursive mirroring',
            shareAdbEnded: 'Phone screen capture ended',
            shareAdbUnavailable: 'ADB screen capture unavailable: run adb connect 127.0.0.1:5555 in Termux and enable wireless debugging',
            shareAdbBusy: 'A screen capture is already running; try again shortly',
            shareAdbFail: 'Phone screen capture failed: {0}',
            shareAdbNotReady: 'The real-time session is not ready yet; try again shortly',
            shareFfmpegMissing: 'ffmpeg is missing: run pkg install ffmpeg in Termux and try again',
            switchCam: 'Switch camera', switchShort: 'Switch', interrupt: 'Interrupt', hangup: 'Hang up',
            textPlaceholder: 'Type a message; Doubao will answer with voice…', send: 'Send',
            you: 'You', doubao: 'Doubao', noHistory: 'No call records',
            selectAll: 'Select all', deleteSelected: 'Delete selected', clearAll: 'Clear all',
            cancel: 'Cancel', delete: 'Delete',
            confirmDelete: 'Delete {0} selected call records? This cannot be undone.',
            confirmClear: 'Clear all call records? This cannot be undone.',
            deleted: 'Deleted {0} records', cleared: 'Cleared {0} records',
            readonly: 'Read-only; editing is disabled', detail: 'Call details', back: 'Back',
            saveFail: 'Failed to save call record: {0}', camFail: 'Cannot open camera: {0}',
            micFail: 'Cannot use microphone: {0}', connFail: 'Connection failed: {0}',
            upstreamFail: 'Realtime video service connection failed: {0}', endedRemote: 'Call disconnected',
            configMissing: 'Configuration incomplete. Check the API key', loading: 'Checking configuration…', network: 'Network error', mins: 'min', secs: 'sec',
            noRecords: 'No records', historySub: 'Read-only · single/batch delete and clear all',
            userFallback: 'User', saved: 'Call record saved', selected: '{0} selected',
            camUnsupported: 'Camera is unavailable in this environment (HTTPS or localhost required)',
            textMode: 'Text input', cameraOn: 'Turn camera on', retry: 'Retry'
        },
        ko: {
            title: '豆包 실시간 영상 통화', subtitle: '종단 간 실시간 영상·음성 · 전체 화면 · 공식 2.0 음색 4종',
            callLang: '통화 언어(37개)', callLangAuto: '사용자 따라가기',
            voiceTitle: '음색 선택', female: '여성', male: '남성', defaultTag: '기본',
            rate: '영상 ¥0.40/분 · 음성 ¥0.20/분 · 화면 공유 ¥0.40/분', start: '영상 통화 시작',
            history: '통화 기록', close: '닫기', connecting: '연결 중…', connected: '연결됨',
            listening: '듣는 중…', speaking: '豆包가 말하고 있습니다…', muted: '음소거됨',
            expand: '펼치기', collapse: '접기',
            mic: '음소거', unmute: '음소거 해제', camera: '카메라', cameraOff: '카메라가 꺼져 있습니다',
            flashlight: '손전등', flashlightOff: '끄기',
            torchUnsupported: '이 기기 또는 브라우저는 손전등을 지원하지 않습니다',
            torchFail: '손전등 조작 실패: {0}',
            screenShare: '화면 공유', screenShareStop: '공유 중지',
            shareUnsupported: '이 브라우저에는 화면 공유 API가 없고 ADB 채널도 사용할 수 없습니다. 화면 공유를 지원하는 브라우저를 사용하거나 Termux에서 ADB를 켜세요.',
            shareFail: '화면 공유 실패: {0}',
            shareStarted: '화면 공유 시작 · ¥0.40/분',
            shareStopped: '화면 공유 종료',
            sharingBar: '화면 공유 중 · ¥0.40/분',
            shareAdbConnecting: '휴대폰 화면 캡처에 연결 중…', shareAdbStarted: '휴대폰 화면 공유 시작 · 공유할 앱으로 전환하십시오 · ¥0.40/분',
            sharePreviewHidden: '화면 공유 중 · 재귀 미러링 방지를 위해 미리보기를 숨겼습니다',
            shareAdbEnded: '휴대폰 화면 캡처 종료',
            shareAdbUnavailable: 'ADB 화면 캡처를 사용할 수 없습니다. Termux에서 adb connect 127.0.0.1:5555를 실행하고 무선 디버깅을 켜십시오',
            shareAdbBusy: '화면 캡처가 이미 실행 중입니다. 잠시 후 다시 시도하십시오',
            shareAdbFail: '휴대폰 화면 캡처 실패: {0}',
            shareAdbNotReady: '실시간 세션이 아직 준비되지 않았습니다. 잠시 후 다시 시도하십시오',
            shareFfmpegMissing: 'ffmpeg가 없습니다: Termux에서 pkg install ffmpeg를 실행한 뒤 다시 시도하십시오',
            switchCam: '카메라 전환', switchShort: '전환', interrupt: '중단', hangup: '종료',
            textPlaceholder: '문자를 입력하면 豆包가 음성으로 답합니다…', send: '보내기',
            you: '나', doubao: '豆包', noHistory: '통화 기록이 없습니다',
            selectAll: '모두 선택', deleteSelected: '선택 삭제', clearAll: '모두 지우기',
            cancel: '취소', delete: '삭제',
            confirmDelete: '선택한 통화 기록 {0}개를 삭제하시겠습니까? 되돌릴 수 없습니다.',
            confirmClear: '모든 통화 기록을 지우시겠습니까? 되돌릴 수 없습니다.',
            deleted: '{0}개의 기록을 삭제했습니다', cleared: '{0}개의 기록을 지웠습니다',
            readonly: '읽기 전용, 수정 불가', detail: '통화 상세', back: '뒤로',
            saveFail: '통화 기록 저장 실패: {0}', camFail: '카메라를 열 수 없습니다: {0}',
            micFail: '마이크를 사용할 수 없습니다: {0}', connFail: '연결 실패: {0}',
            upstreamFail: '실시간 영상 통화 서비스 연결 실패: {0}', endedRemote: '통화가 끊겼습니다',
            configMissing: '구성이 불완전합니다. API Key를 확인하세요', loading: '설정 확인 중…', network: '네트워크 오류', mins: '분', secs: '초',
            noRecords: '기록 없음', historySub: '읽기 전용 · 단일/일괄 삭제 및 전체 삭제 지원',
            userFallback: '사용자', saved: '통화 기록이 저장되었습니다', selected: '{0}개 선택됨',
            camUnsupported: '현재 환경에서는 카메라를 사용할 수 없습니다(HTTPS 또는 localhost 필요)',
            textMode: '문자 입력', cameraOn: '카메라 켜기', retry: '다시 시도'
        },
        ru: {
            title: 'Видеозвонок Doubao в реальном времени', subtitle: 'Сквозной обмен видео и аудио · Полный экран · Четыре официальных голоса 2.0',
            callLang: 'Язык звонка (37)', callLangAuto: 'Следовать за пользователем',
            voiceTitle: 'Выберите голос', female: 'Женский', male: 'Мужской', defaultTag: 'По умолчанию',
            rate: 'Видео ¥0.40/мин · Аудио ¥0.20/мин · Экран ¥0.40/мин', start: 'Начать видеозвонок',
            history: 'История звонков', close: 'Закрыть', connecting: 'Подключение…', connected: 'Подключено',
            listening: 'Слушаю…', speaking: 'Doubao говорит…', muted: 'Микрофон выключен',
            expand: 'Развернуть', collapse: 'Свернуть',
            mic: 'Без звука', unmute: 'Вкл. звук', camera: 'Камера', cameraOff: 'Камера выключена',
            flashlight: 'Фонарик', flashlightOff: 'Выкл.',
            torchUnsupported: 'Это устройство или браузер не поддерживает фонарик',
            torchFail: 'Не удалось переключить фонарик: {0}',
            screenShare: 'Показ экрана', screenShareStop: 'Стоп',
            shareUnsupported: 'В этом браузере нет API демонстрации экрана и недоступен канал ADB. Используйте браузер с поддержкой демонстрации экрана или включите ADB в Termux.',
            shareFail: 'Не удалось показать экран: {0}',
            shareStarted: 'Показ экрана включён · ¥0.40/мин',
            shareStopped: 'Показ экрана остановлен',
            sharingBar: 'Показ экрана · ¥0.40/мин',
            shareAdbConnecting: 'Подключение к захвату экрана телефона…', shareAdbStarted: 'Демонстрация экрана телефона включена · переключитесь на нужное приложение · ¥0.40/мин',
            sharePreviewHidden: 'Показ экрана · предпросмотр скрыт во избежание рекурсивного зеркала',
            shareAdbEnded: 'Захват экрана телефона завершён',
            shareAdbUnavailable: 'Захват экрана через ADB недоступен: выполните adb connect 127.0.0.1:5555 в Termux и включите отладку по Wi-Fi',
            shareAdbBusy: 'Захват экрана уже выполняется, повторите позже',
            shareAdbFail: 'Не удалось захватить экран телефона: {0}',
            shareAdbNotReady: 'Сеанс реального времени ещё не готов, повторите позже',
            shareFfmpegMissing: 'Нет ffmpeg: выполните pkg install ffmpeg в Termux и повторите',
            switchCam: 'Сменить камеру', switchShort: 'Сменить', interrupt: 'Стоп', hangup: 'Конец',
            textPlaceholder: 'Введите текст — Doubao ответит голосом…', send: 'Отправить',
            you: 'Вы', doubao: 'Doubao', noHistory: 'Нет записей звонков',
            selectAll: 'Выбрать все', deleteSelected: 'Удалить выбранные', clearAll: 'Очистить все',
            cancel: 'Отмена', delete: 'Удалить',
            confirmDelete: 'Удалить выбранные записи ({0})? Это нельзя отменить.',
            confirmClear: 'Очистить всю историю звонков? Это нельзя отменить.',
            deleted: 'Удалено записей: {0}', cleared: 'Очищено записей: {0}',
            readonly: 'Только чтение, редактирование запрещено', detail: 'Детали звонка', back: 'Назад',
            saveFail: 'Не удалось сохранить запись: {0}', camFail: 'Не удалось открыть камеру: {0}',
            micFail: 'Не удалось использовать микрофон: {0}', connFail: 'Ошибка подключения: {0}',
            upstreamFail: 'Нет подключения к сервису видеозвонка: {0}', endedRemote: 'Звонок прерван',
            configMissing: 'Конфигурация неполная. Проверьте API-ключ', loading: 'Проверка настроек…', network: 'Ошибка сети', mins: 'мин', secs: 'сек',
            noRecords: 'Нет записей', historySub: 'Только чтение · удаление по одной, пакетно и полностью',
            userFallback: 'Пользователь', saved: 'Запись звонка сохранена', selected: 'Выбрано: {0}',
            camUnsupported: 'Камера недоступна в этой среде (нужен HTTPS или localhost)',
            textMode: 'Текст', cameraOn: 'Включить камеру', retry: 'Повторить'
        },
        fr: {
            title: 'Appel vidéo Doubao en temps réel', subtitle: 'Audio et vidéo de bout en bout · Plein écran · Quatre voix officielles 2.0',
            callLang: 'Langue de l’appel (37)', callLangAuto: 'Suivre l’utilisateur',
            voiceTitle: 'Choisir une voix', female: 'Féminine', male: 'Masculine', defaultTag: 'Par défaut',
            rate: 'Vidéo ¥0.40/min · Audio ¥0.20/min · Écran ¥0.40/min', start: 'Démarrer l’appel vidéo',
            history: 'Historique des appels', close: 'Fermer', connecting: 'Connexion…', connected: 'Connecté',
            listening: 'Écoute…', speaking: 'Doubao parle…', muted: 'Micro coupé',
            expand: 'Développer', collapse: 'Réduire',
            mic: 'Micro', unmute: 'Micro', camera: 'Caméra', cameraOff: 'Caméra désactivée',
            flashlight: 'Torche', flashlightOff: 'Off',
            torchUnsupported: 'Cet appareil ou navigateur ne prend pas en charge la torche',
            torchFail: 'Échec de la torche : {0}',
            screenShare: 'Partager l’écran', screenShareStop: 'Arrêter',
            shareUnsupported: 'Ce navigateur n’a pas d’API de partage d’écran et aucun canal ADB. Utilisez un navigateur compatible ou activez ADB dans Termux.',
            shareFail: 'Échec du partage d’écran : {0}',
            shareStarted: 'Partage d’écran activé · ¥0.40/min',
            shareStopped: 'Partage d’écran arrêté',
            sharingBar: 'Partage d’écran · ¥0.40/min',
            shareAdbConnecting: 'Connexion à la capture d’écran du téléphone…', shareAdbStarted: 'Partage d’écran du téléphone activé · passez à l’application à partager · ¥0.40/min',
            sharePreviewHidden: 'Partage d’écran · aperçu masqué pour éviter le miroir récursif',
            shareAdbEnded: 'Capture d’écran du téléphone terminée',
            shareAdbUnavailable: 'Capture ADB indisponible : exécutez adb connect 127.0.0.1:5555 dans Termux et activez le débogage sans fil',
            shareAdbBusy: 'Une capture d’écran est déjà en cours, réessayez bientôt',
            shareAdbFail: 'Échec de la capture d’écran du téléphone : {0}',
            shareAdbNotReady: 'La session temps réel n’est pas encore prête, réessayez bientôt',
            shareFfmpegMissing: 'ffmpeg est absent : exécutez pkg install ffmpeg dans Termux puis réessayez',
            switchCam: 'Changer de caméra', switchShort: 'Changer', interrupt: 'Stop', hangup: 'Fin',
            textPlaceholder: 'Tapez un message ; Doubao répondra par la voix…', send: 'Envoyer',
            you: 'Vous', doubao: 'Doubao', noHistory: 'Aucun appel enregistré',
            selectAll: 'Tout sélectionner', deleteSelected: 'Supprimer la sélection', clearAll: 'Tout effacer',
            cancel: 'Annuler', delete: 'Supprimer',
            confirmDelete: 'Supprimer les {0} appels sélectionnés ? Action irréversible.',
            confirmClear: 'Effacer tout l’historique des appels ? Action irréversible.',
            deleted: '{0} enregistrements supprimés', cleared: '{0} enregistrements effacés',
            readonly: 'Lecture seule, modification interdite', detail: 'Détails de l’appel', back: 'Retour',
            saveFail: 'Échec de l’enregistrement : {0}', camFail: 'Impossible d’ouvrir la caméra : {0}',
            micFail: 'Impossible d’utiliser le micro : {0}', connFail: 'Échec de connexion : {0}',
            upstreamFail: 'Connexion au service vidéo impossible : {0}', endedRemote: 'Appel interrompu',
            configMissing: 'Configuration incomplète. Vérifiez la clé API', loading: 'Vérification de la configuration…', network: 'Erreur réseau', mins: 'min', secs: 's',
            noRecords: 'Aucun enregistrement', historySub: 'Lecture seule · suppression unitaire, groupée et totale',
            userFallback: 'Utilisateur', saved: 'Appel enregistré', selected: '{0} sélectionné(s)',
            camUnsupported: 'Caméra indisponible dans cet environnement (HTTPS ou localhost requis)',
            textMode: 'Texte', cameraOn: 'Activer la caméra', retry: 'Réessayer'
        }
    };

    function curLang() {
        try {
            var l = String((window.I18N && I18N.getLang && I18N.getLang()) || 'zh');
            l = l.slice(0, 2);
            return L[l] ? l : 'zh';
        } catch (e) {
            return 'zh';
        }
    }

    function tr(key) {
        var lang = curLang();
        var pack = L[lang] || L.zh;
        var s = pack[key];
        if (s == null) s = (L.zh[key] == null ? key : L.zh[key]);
        var args = Array.prototype.slice.call(arguments, 1);
        return String(s).replace(/\{(\d+)\}/g, function (m, i) {
            return args[i] == null ? m : args[i];
        });
    }

    // 后端错误是中文原文 + 动态原因，直接显示会在英文/韩文界面漏中文。
    // 统一走共享本地化（dscCallErrorText），失败时才回退原文。
    function callErr(raw) {
        var s = String(raw == null ? '' : raw);
        if (!s) return '';
        if (typeof window.dscCallErrorText === 'function') {
            try {
                var v = window.dscCallErrorText(s);
                if (v) return v;
            } catch (e) {}
        }
        return s;
    }

    function $(id) { return document.getElementById(id); }

    function newId() {
        return 'ev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    }

    function b64FromBytes(u8) {
        var s = '';
        for (var i = 0; i < u8.length; i += 0x8000) {
            s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
        }
        return btoa(s);
    }

    function bytesFromB64(b64) {
        var s = atob(b64);
        var u8 = new Uint8Array(s.length);
        for (var i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
        return u8;
    }

    function downsample(buf, from, to) {
        if (to >= from) return buf;
        var ratio = from / to;
        var outLen = Math.round(buf.length / ratio);
        var out = new Float32Array(outLen);
        for (var i = 0; i < outLen; i++) {
            var pos = i * ratio;
            var i0 = Math.floor(pos);
            var i1 = Math.min(i0 + 1, buf.length - 1);
            var f = pos - i0;
            out[i] = buf[i0] * (1 - f) + buf[i1] * f;
        }
        return out;
    }

    // ------------------------------------------------------------
    // 页面骨架
    // ------------------------------------------------------------
    function buildUi() {
        if ($('dscVideoCallOverlay')) return;
        var ov = document.createElement('div');
        ov.id = 'dscVideoCallOverlay';
        ov.className = 'dsc-vc-overlay';
        ov.innerHTML = [
            '<video id="dscVcVideo" class="dsc-vc-video" autoplay playsinline muted></video>',
            '<canvas id="dscVcShareCanvas" class="dsc-vc-sharecanvas" width="1280" height="720"></canvas>',
            '<div class="dsc-vc-scrim"></div>',
            '<div class="dsc-vc-camoff" id="dscVcCamOff">',
            '  <div class="dsc-vc-orb">' + orbMark() + '</div>',
            '  <div class="dsc-vc-camoff-text" data-vt="cameraOff">摄像头已关闭</div>',
            '</div>',
            '<div class="dsc-vc-call" id="dscVcCall">',
            '  <header class="dsc-vc-top">',
            '    <button class="dsc-vc-round" id="dscVcBack" type="button" title="关闭">‹</button>',
            '    <div class="dsc-vc-titlewrap">',
            '      <div class="dsc-vc-name">豆包</div>',
            '      <div class="dsc-vc-meter"><span id="dscVcTime">00:00</span><span class="dot">·</span><span id="dscVcCost">¥0.00</span></div>',
            '    </div>',
            '    <div class="dsc-vc-topright">',
            '      <button class="dsc-vc-round" id="dscVcHistIcon" type="button" title="通话记录">🕘</button>',
            '      <button class="dsc-vc-round pip" id="dscVcPipTop" type="button" title="画中画" aria-label="画中画" aria-pressed="false"><span class="pip-ico">⧉</span></button>',
            '      <button class="dsc-vc-round" id="dscVcSwitchTop" type="button" title="切换摄像头">🔄</button>',
            '    </div>',
            '  </header>',
            '  <div class="dsc-vc-centerstatus" id="dscVcCenterStatus" data-vt="connecting">正在连接…</div>',
            '  <div class="dsc-vc-sharebar" id="dscVcShareBar"><span class="dot"></span><span id="dscVcShareText"></span></div>',
            '  <div class="dsc-vc-subs" id="dscVcSubs"></div>',
            '  <div class="dsc-vc-controls" id="dscVcControls">',
            '    <button class="dsc-vc-ctrl" id="dscVcCamBtn" type="button"><span class="ico">📷</span><span class="lbl" data-vt="camera">摄像头</span></button>',
            '    <button class="dsc-vc-ctrl" id="dscVcSwitchBtn" type="button"><span class="ico">🔄</span><span class="lbl" data-vt="switchShort">切换</span></button>',
            '    <button class="dsc-vc-ctrl" id="dscVcMuteBtn" type="button"><span class="ico">🎙️</span><span class="lbl" data-vt="mic">静音</span></button>',
            '    <button class="dsc-vc-ctrl" id="dscVcIntBtn" type="button"><span class="ico">⏹</span><span class="lbl" data-vt="interrupt">打断</span></button>',
            '    <button class="dsc-vc-ctrl" id="dscVcTorchBtn" type="button"><span class="ico">🔦</span><span class="lbl" data-vt="flashlight">手电筒</span></button>',
            '    <button class="dsc-vc-ctrl" id="dscVcShareBtn" type="button"><span class="ico">🖥️</span><span class="lbl" data-vt="screenShare">屏幕共享</span></button>',
            '    <button class="dsc-vc-hang" id="dscVcHangBtn" type="button"><span class="ico">📞</span><span class="lbl" data-vt="hangup">挂断</span></button>',
            '  </div>',
            '</div>',
            '<div class="dsc-vc-start" id="dscVcStart">',
            '  <div class="dsc-vc-startcard">',
            '    <div class="dsc-vc-startorb">' + orbMark() + '</div>',
            '    <h1 class="dsc-vc-h1" data-vt="title">豆包实时视频通话</h1>',
            '    <p class="dsc-vc-intro" data-vt="subtitle"></p>',
            '    <div class="dsc-vc-vlabel" data-vt="voiceTitle">选择音色</div>',
            '    <div class="dsc-vc-voices" id="dscVcVoices"></div>',
            '    <div class="dsc-vc-vlabel" data-vt="callLang">通话语言（37 种）</div>',
            '    <select class="dsc-vc-lang" id="dscVcLang" aria-label=""></select>',
            '    <div class="dsc-vc-rate" id="dscVcRate"></div>',
            '    <div class="dsc-vc-startbtns">',
            '      <button class="dsc-vc-startbtn" id="dscVcStartBtn" type="button" data-vt="start">开始视频通话</button>',
            '      <div class="dsc-vc-startlinks">',
            '        <button class="dsc-vc-link" id="dscVcHistBtn" type="button" data-vt="history">通话记录</button>',
            '        <button class="dsc-vc-link" id="dscVcCloseBtn" type="button" data-vt="close">关闭</button>',
            '      </div>',
            '    </div>',
            '    <div class="dsc-vc-hint" id="dscVcHint"></div>',
            '  </div>',
            '</div>',
            '<div class="dsc-vc-sheet" id="dscVcHistSheet">',
            '  <div class="dsc-vc-sheetcard">',
            '    <div class="dsc-vc-sheethead">',
            '      <div class="dsc-vc-sheettitle" id="dscVcHistTitle">通话记录</div>',
            '      <button class="dsc-vc-sheetclose" id="dscVcHistClose" type="button">×</button>',
            '    </div>',
            '    <div class="dsc-vc-sheetsub" id="dscVcHistSub"></div>',
            '    <div class="dsc-vc-histbar" id="dscVcHistBar">',
            '      <button id="dscVcSelAll" type="button"></button>',
            '      <button id="dscVcDelSel" type="button" class="danger"></button>',
            '      <button id="dscVcClearAll" type="button" class="danger"></button>',
            '    </div>',
            '    <div class="dsc-vc-histlist" id="dscVcHistList"></div>',
            '    <div class="dsc-vc-sheetfoot"><span id="dscVcHistCount"></span></div>',
            '  </div>',
            '</div>',
            '<div class="dsc-vc-toast" id="dscVcToast"></div>'
        ].join('');
        document.body.appendChild(ov);

        bindUi();
        applyLang();
        renderVoices();
        renderCallLangs();
    }

    function applyLang() {
        V.lang = curLang();
        var nodes = document.querySelectorAll('#dscVideoCallOverlay [data-vt]');
        for (var i = 0; i < nodes.length; i++) {
            nodes[i].textContent = tr(nodes[i].getAttribute('data-vt'));
        }
        var ri = $('dscVcRate');
        if (ri) ri.textContent = tr('rate');
        var ht = $('dscVcHistTitle');
        if (ht) ht.textContent = V.histDetail ? tr('detail') : tr('history');
        var hs = $('dscVcHistSub');
        if (hs) hs.textContent = V.histDetail ? tr('readonly') : tr('historySub');
        var sa = $('dscVcSelAll');
        if (sa) sa.textContent = tr('selectAll');
        var ds = $('dscVcDelSel');
        if (ds) ds.textContent = tr('deleteSelected');
        var ca = $('dscVcClearAll');
        if (ca) ca.textContent = tr('clearAll');
        var hb = $('dscVcHistIcon');
        if (hb) hb.title = tr('history');
        var lg = $('dscVcLang');
        if (lg) lg.setAttribute('aria-label', tr('callLang'));
        var st = $('dscVcStartBtn');
        if (st && V.connecting) st.textContent = tr('connecting');
        var bt = $('dscVcBack');
        if (bt) bt.title = tr('close');
        var sb = $('dscVcSwitchTop');
        if (sb) sb.title = tr('switchCam');
        try { updateVideoPipUi(!!(window.KewePip && KewePip.isActive('video'))); } catch (ePip) {}
        renderVoices();
        updateCameraUi();
        updateMicUi();
        updateTorchUi();
        updateShareUi();
        // 通话中切换界面语言时，顶部消息栏的“你/豆包”也要跟着变。
        if (V.turns && V.turns.length) renderSubs();
    }

    // ------------------------------------------------------------
    // 开始界面
    // ------------------------------------------------------------
    function renderCallLangs() {
        var sel = $('dscVcLang');
        if (!sel) return;
        var langs = window.DSC_CALL_LANGS || [['zh', '中文'], ['en', 'English']];
        sel.innerHTML = '';
        var auto = document.createElement('option');
        auto.value = 'auto';
        auto.textContent = tr('callLangAuto');
        sel.appendChild(auto);
        langs.forEach(function (x) {
            var o = document.createElement('option');
            o.value = x[0];
            var nm = window.dscLangName ? window.dscLangName(x[0]) : x[1];
            o.textContent = nm + ' (' + x[0] + ')';
            sel.appendChild(o);
        });
        var saved = '';
        try { saved = localStorage.getItem('dsc_video_call_lang') || ''; } catch (e) {}
        V.callLang = saved || 'auto';
        if (!Array.prototype.some.call(sel.options, function (o) { return o.value === V.callLang; })) V.callLang = 'auto';
        sel.value = V.callLang;
        sel.onchange = function () {
            V.callLang = sel.value || 'auto';
            try { localStorage.setItem('dsc_video_call_lang', V.callLang); } catch (e) {}
        };
    }

    function renderVoices() {
        var wrap = $('dscVcVoices');
        if (!wrap) return;
        wrap.innerHTML = '';
        VOICES.forEach(function (v) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'dsc-vc-voice' + (V.voice === v.id ? ' active' : '');
            b.setAttribute('data-voice', v.id);
            var nm = document.createElement('span');
            nm.className = 'vname';
            nm.textContent = (v.names && v.names[curLang()]) || v.name;
            var sub = document.createElement('span');
            sub.className = 'vsub';
            sub.textContent = (v.gender === 'female' ? tr('female') : tr('male')) +
                (v.def ? ' · ' + tr('defaultTag') : '');
            b.appendChild(nm);
            b.appendChild(sub);
            b.addEventListener('click', function () {
                if (V.active) {
                    setVoice(v.id);
                } else {
                    V.voice = v.id;
                    try { localStorage.setItem('dsc_video_voice', v.id); } catch (e) {}
                    renderVoices();
                }
            });
            wrap.appendChild(b);
        });
    }

    function loadSavedVoice() {
        var saved = '';
        try { saved = localStorage.getItem('dsc_video_voice') || ''; } catch (e) {}
        V.voice = VOICES.some(function (v) { return v.id === saved; }) ? saved : VOICES[0].id;
    }

    function setVoice(id) {
        if (!VOICES.some(function (v) { return v.id === id; })) return;
        V.voice = id;
        try { localStorage.setItem('dsc_video_voice', id); } catch (e) {}
        renderVoices();
        if (V.active) {
            // 官方 session.update：只更新音色，下一轮生效。
            sendWs({
                type: 'session.update',
                event_id: newId(),
                session: { audio: { output: { voice: id } } }
            });
            var cur = VOICES.filter(function (v) { return v.id === id; })[0] || {};
            vcToast((cur.names && cur.names[curLang()]) || cur.name, 'info');
        }
    }

    function open() {
        buildUi();
        V.open = true;
        V.finished = false;
        V.turns = [];
        V.seq = 0;
        V.expandedSeqs = {};
        V.durationSec = 0;
        V.costFen = 0;
        V.costYuan = 0;
        V.histDetail = null;
        V.histSelected = {};
        var ov = $('dscVideoCallOverlay');
        ov.classList.add('show');
        $('dscVcStart').style.display = '';
        $('dscVcCall').style.display = 'none';
        $('dscVcHistSheet').classList.remove('show');
        $('dscVcSubs').innerHTML = '';
        $('dscVcHint').textContent = '';
        $('dscVcStartBtn').disabled = true;
        $('dscVcStartBtn').textContent = tr('loading');
        $('dscVcTime').textContent = '00:00';
        $('dscVcCost').textContent = '¥0.00';
        loadSavedVoice();
        renderVoices();
        resetStateForCall();
        applyLang();
        fetchStatus();
        fetchUser();
        document.documentElement.classList.add('dsc-vc-lock');
        bindViewport();
    }

    function closeOverlay() {
        var ov = $('dscVideoCallOverlay');
        if (ov) ov.classList.remove('show');
        document.documentElement.classList.remove('dsc-vc-lock');
        V.open = false;
        V.histOpen = false;
        unbindViewport();
    }

    function fetchStatus() {
        fetch('/api/doubao/realtime-video/status', { credentials: 'same-origin', cache: 'no-store' })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                V.status = (d && d.video) || null;
                var sb = $('dscVcStartBtn');
                if (!sb) return;
                if (V.status && V.status.available) {
                    sb.disabled = false;
                    sb.textContent = tr('start');
                    $('dscVcHint').textContent = '';
                } else {
                    sb.disabled = true;
                    sb.textContent = tr('start');
                    $('dscVcHint').textContent = (V.status && V.status.reason) ? callErr(V.status.reason) : tr('configMissing');
                }
            })
            .catch(function () {
                var sb = $('dscVcStartBtn');
                if (sb) { sb.disabled = true; sb.textContent = tr('start'); }
                $('dscVcHint').textContent = tr('network');
            });
    }

    function fetchUser() {
        fetch('/api/auth/status', { credentials: 'same-origin', cache: 'no-store' })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                var u = d && d.user;
                V.userName = (u && (u.username || u.name)) || '';
            })
            .catch(function () {});
    }

    // ------------------------------------------------------------
    // 通话启动
    // ------------------------------------------------------------
    function resetStateForCall() {
        // 新一通/关闭面板时先收掉旧画中画，避免残留悬浮窗。
        V.pipAutoShare = false;
        V.pipPrewarm = null;
        try { if (window.KewePip) KewePip.close('video'); } catch (ePip) {}
        V.active = false;
        V.connecting = false;
        V.finished = false;
        V.ws = null;
        V.startedAt = 0;
        V.timer = null;
        V.turns = [];
        V.seq = 0;
        V.expandedSeqs = {};
        V.micOn = true;
        V.camOn = false;
        V.camFacing = 'environment';
        V.camToken++;
        V.camTimer = null;
        V.torchOn = false;
        V.torchSupported = false;
        V.torchChecked = false;
        stopTorchStream();
        try { if (V.shareStream) V.shareStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        V.sharing = false;
        V.shareStream = null;
        V.shareWasCam = false;
        V.shareSec = 0;
        V.shareBusy = false;
        V.adbSharing = false;
        V.adbFrames = 0;
        V.serverSharing = false;
        V.shareStarting = false;
        V.shareWait = null;
        V.lastFrameB64 = '';
        V.lastFrameAt = 0;
        V.pend = [];
        V.skipFrames = 0;
        V.curText = '';
        V.curUserText = '';
        V.lastAssistantText = '';
        V.lastUserFinal = '';
        V.lastUserDelta = '';
        V.userDeltaCumulative = false;
        V.liveUserTurn = null;
        V.liveAiTurn = null;
        V.userItemId = '';
        V.userStarted = false;
        V.userOpen = false;
        if (V.subsTimer) { clearTimeout(V.subsTimer); V.subsTimer = null; }
        V.audioText = '';
        V.audioFinal = '';
        V.audioTextSeen = false;
        V.textFinal = '';
        V.speaking = false;
        V.savePromise = null;
        // 防抢答/播放抖动状态：每次通话重置，避免上一通残留
        resetHold();
        V.dropAll = false;
        V.guardUntil = 0;
        V.micFloor = 0.004;
        V.voiceAt = 0;
        V.voiceRunMs = 0;
        V.playHead = 0.06;
        V.lastTail = null;
        V.playUntilWall = 0;
    }

    // 读取人设提示词。此前视频通话的 session.create 从不携带 instructions，
    // 只能依赖后端 cfg 兜底，面板上看不到也无法按场景区分。现在显式下发：
    //   ① 视频独立人设框（若存在）→ ② 语音通话人设框 → ③ 已保存的配置。
    async function loadVideoInstructions() {
        try {
            var own = $('dscDbVideoInstr');
            if (own && own.value && own.value.trim()) return own.value.trim();
        } catch (e) {}
        try {
            var shared = $('dscDbDuplexInstr');
            if (shared && shared.value && shared.value.trim()) return shared.value.trim();
        } catch (e) {}
        try {
            var cfg = await fetch('/api/doubao/config', { cache: 'no-store' })
                .then(function (r) { return r.json(); });
            return String((cfg && cfg.duplexInstructions) || '').trim();
        } catch (e) {
            return '';
        }
    }

    async function startCall() {
        if (V.active || V.connecting) return;
        if (!V.status || !V.status.available) {
            $('dscVcHint').textContent = (V.status && V.status.reason) ? callErr(V.status.reason) : tr('configMissing');
            return;
        }
        V.connecting = true;
        V.finished = false;
        V.turns = [];
        V.seq = 0;
        V.expandedSeqs = {};
        V.durationSec = 0;
        V.costFen = 0;
        V.costYuan = 0;
        V.shareSec = 0;
        V.lastFrameB64 = '';
        V.lastFrameAt = 0;
        $('dscVcStart').style.display = 'none';
        $('dscVcCall').style.display = 'flex';
        $('dscVcTime').textContent = '00:00';
        $('dscVcCost').textContent = '¥0.00';
        $('dscVcSubs').innerHTML = '';
        setCenterStatus(tr('connecting'));
        // 人设提示词随本次通话快照：通话中途改面板不影响正在进行的一通。
        V.instructions = await loadVideoInstructions();

        var mic = null;
        try {
            mic = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    // 保留硬件 AEC/ANS；关闭 AGC，避免静音段被抬增益后产生底噪呼吸感。
                    autoGainControl: false,
                    channelCount: 1
                },
                video: false
            });
        } catch (e) {
            V.connecting = false;
            vcToast(tr('micFail', e && e.message ? e.message : e), 'error');
            endToStart();
            return;
        }
        V.micStream = mic;
        V.micLastAt = Date.now();
        bindMicTrack(mic);
        try { initAudio(mic); } catch (e) {
            V.connecting = false;
            vcToast(tr('micFail', e && e.message ? e.message : e), 'error');
            cleanupAudio();
            endToStart();
            return;
        }
        requestWakeLock();
        startMicWatchdog();

        // 摄像头是可选能力：拒绝也不阻断语音，只显示“摄像头已关闭”。
        await tryCamera(V.camFacing, true);

        var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        var q = 'lang=' + encodeURIComponent(V.callLang || 'auto') +
            '&voice=' + encodeURIComponent(V.voice);
        var url = proto + '//' + location.host + '/api/doubao/realtime-video?' + q;
        var ws;
        try {
            ws = new WebSocket(url);
        } catch (e) {
            V.connecting = false;
            vcToast(tr('connFail', e && e.message ? e.message : e), 'error');
            endToStart();
            return;
        }
        V.ws = ws;
        ws.binaryType = 'arraybuffer';
        if (V.connectTimer) clearTimeout(V.connectTimer);
        V.connectTimer = setTimeout(function () {
            if (V.connecting && !V.active) {
                try { ws.close(); } catch (e) {}
                V.connecting = false;
                vcToast(tr('upstreamFail', 'timeout'), 'error');
                endToStart();
            }
        }, 18000);

        ws.onopen = function () {
            if (ws !== V.ws) return;
            sendWs({
                type: 'session.create',
                event_id: newId(),
                session: {
                    model: '1.3.0.0',
                    // 人设提示词：显式下发到上游；后端 dbPrepareVideoUpstream
                    // 只在 session.instructions 为空时才用配置兜底，因此这里的
                    // 值优先级最高，且原样使用、不再追加语言后缀。
                    instructions: V.instructions || '',
                    audio: {
                        input: { format: { type: 'pcm', rate: IN_RATE } },
                        output: { format: { type: 'pcm_s16le', rate: OUT_RATE }, voice: V.voice }
                    }
                },
                extension: { video: { frame_format: 'JPEG', frame_rate: 2 } }
            });
        };
        ws.onmessage = function (ev) {
            if (ws !== V.ws) return;
            onWsMessage(ev);
        };
        ws.onerror = function () {
            if (ws !== V.ws) return;
            if (!V.active) setCenterStatus(tr('network'));
        };
        ws.onclose = function (ev) {
            if (ws !== V.ws) return;
            V.localAudio = false;
            V.localAudioPending = false;
            V.localAudioWant = false;
            if (V.finished) return;
            if (V.active) {
                finishCall('remote', tr('endedRemote'));
            } else if (V.connecting) {
                V.connecting = false;
                vcToast(tr('upstreamFail', 'WebSocket ' + (ev && ev.code ? ev.code : '')), 'error');
                endToStart();
            }
        };
    }

    function endToStart() {
        if (V.connectTimer) { clearTimeout(V.connectTimer); V.connectTimer = null; }
        V.pipAutoShare = false;
        V.pipPrewarm = null;
        try { if (window.KewePip) KewePip.close('video'); } catch (ePip) {}
        V.localAudio = false;
        V.localAudioPending = false;
        V.localAudioWant = false;
        stopMicWatchdog();
        releaseWakeLock();
        cleanupAudio();
        stopCamera();
        var st = $('dscVcStart');
        if (st) st.style.display = '';
        var cl = $('dscVcCall');
        if (cl) cl.style.display = 'none';
        var sb = $('dscVcStartBtn');
        if (sb) { sb.disabled = false; sb.textContent = tr('start'); }
        V.connecting = false;
        V.active = false;
    }

    // ------------------------------------------------------------
    // 音频采集 / 播放
    // ------------------------------------------------------------
    // ------------------------------------------------------------
    // 后台保活：屏幕 Wake Lock + 麦克风轨看门狗
    // ------------------------------------------------------------
    async function requestWakeLock() {
        if (!navigator.wakeLock || !navigator.wakeLock.request) return;
        if (V.wakeLock) return;
        try {
            var lock = await navigator.wakeLock.request('screen');
            V.wakeLock = lock;
            lock.addEventListener('release', function () {
                if (V.wakeLock === lock) V.wakeLock = null;
                // 系统在切后台/锁屏时会主动释放；回到前台再申请。
                if (V.active && !document.hidden) requestWakeLock();
            });
        } catch (e) {}
    }

    function releaseWakeLock() {
        try { if (V.wakeLock) V.wakeLock.release(); } catch (e) {}
        V.wakeLock = null;
    }

    function startMicWatchdog() {
        stopMicWatchdog();
        V.micWatchdog = setInterval(function () {
            if (!V.active && !V.connecting) return;
            ensureMicAlive();
        }, 2500);
    }

    function stopMicWatchdog() {
        if (V.micWatchdog) clearInterval(V.micWatchdog);
        V.micWatchdog = null;
    }

    function bindMicTrack(stream) {
        if (!stream || !stream.getAudioTracks) return;
        try {
            stream.getAudioTracks().forEach(function (t) {
                var syncMute = function () { V.micMuteAt = t.muted ? Date.now() : 0; };
                syncMute();
                t.addEventListener('ended', function () {
                    if (V.micStream === stream) ensureMicAlive();
                });
                t.addEventListener('mute', function () {
                    syncMute();
                    if (V.micStream === stream) setTimeout(ensureMicAlive, 500);
                });
                t.addEventListener('unmute', function () {
                    syncMute();
                    if (V.micStream === stream) resumeAudio();
                });
            });
        } catch (e) {}
    }

    function rebuildMicGraph(stream) {
        if (!V.ac || V.ac.state === 'closed') {
            initAudio(stream);
            return;
        }
        try { if (V.src) V.src.disconnect(); } catch (e) {}
        try {
            if (V.proc) {
                V.proc.onaudioprocess = null;
                V.proc.disconnect();
            }
        } catch (e) {}
        try { if (V.micSink) V.micSink.disconnect(); } catch (e) {}
        V.src = V.ac.createMediaStreamSource(stream);
        V.proc = V.ac.createScriptProcessor(2048, 1, 1);
        V.proc.onaudioprocess = onAudioProcess;
        V.src.connect(V.proc);
        V.micSink = V.ac.createGain();
        V.micSink.gain.value = 0.0001;
        V.proc.connect(V.micSink);
        V.micSink.connect(V.ac.destination);
    }

    async function ensureMicAlive() {
        if ((!V.active && !V.connecting) || V.micBusy) return;
        var track = null;
        try { track = V.micStream && V.micStream.getAudioTracks && V.micStream.getAudioTracks()[0]; } catch (e) {}
        // 静音时刻意没有 onaudioprocess，不能把“无回调”当成掉麦；
        // 只要 track 还 live 且没有被系统静音就保留。
        var recent = !V.active || !V.micOn || (V.micLastAt && Date.now() - V.micLastAt < 4000);
        var ctxOk = !!(V.ac && V.ac.state !== 'closed' && V.src && V.proc);
        var mutedTooLong = !!(track && track.muted && V.micMuteAt &&
            Date.now() - V.micMuteAt > 1200);
        if (track && track.readyState === 'live' && !mutedTooLong && ctxOk && recent) {
            resumeAudio();
            return;
        }
        V.micBusy = true;
        try {
            var mic = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    // 保留硬件 AEC/ANS；关闭 AGC，避免静音段被抬增益后产生底噪呼吸感。
                    autoGainControl: false,
                    channelCount: 1
                },
                video: false
            });
            if (!V.active && !V.connecting) {
                try { mic.getTracks().forEach(function (t) { t.stop(); }); } catch (eStop) {}
                return;
            }
            var old = V.micStream;
            V.micStream = mic;
            V.micLastAt = Date.now();
            try { mic.getAudioTracks().forEach(function (t) { t.enabled = V.micOn; }); } catch (eMute) {}
            bindMicTrack(mic);
            if (V.ac && V.ac.state !== 'closed' && V.proc) rebuildMicGraph(mic);
            else initAudio(mic);
            try { if (old) old.getTracks().forEach(function (t) { t.stop(); }); } catch (eOld) {}
            resumeAudio();
            setCenterStatus(tr('listening'));
        } catch (e) {
            setCenterStatus(tr('micFail', e && e.message ? e.message : e));
        } finally {
            V.micBusy = false;
        }
    }

    function ensurePlaybackContext() {
        if (V.playCtx && V.playCtx.state !== 'closed') return true;
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        // 播放上下文被系统/浏览器 close 后，push 只会永久失败；这里只重建
        // 下行播放图，不动麦克风采集（V.ac），避免把正在通话的麦克风打断。
        try { if (V.play && window.KewePcm && window.KewePcm.dispose) window.KewePcm.dispose(V.play, false); } catch (e0) {}
        try { if (V.voiceOut && V.voiceOut.close) V.voiceOut.close(); } catch (e1) {}
        try { if (V.playCtx && V.playCtx.close) V.playCtx.close(); } catch (e2) {}
        V.play = null;
        V.playGain = null;
        V.playComp = null;
        V.voiceOut = null;
        V.voiceDest = null;
        V.playCtx = new AC();
        setupPlaybackGraph();
        keepAlive(V.playCtx);
        resumeAudio();
        return !!V.play;
    }

    function setupPlaybackGraph() {
        var ctx = V.playCtx;
        if (!ctx || V.play) return;
        try { if (ctx.state === 'suspended' && ctx.resume) ctx.resume(); } catch (e) {}
        if (typeof window === 'undefined' || !window.KewePcm) return;
        // 视频通话也必须走「通话音量」，不能再用媒体音量。
        // 和语音通话一致：PCM → 增益/限峰 → MediaStreamDestination
        // → 本机 WebRTC 回环 → 隐藏 <audio> 播远端音轨。
        // 回环建不起来时退回 ctx.destination，绝不静默变哑。
        var sink = null;
        if (window.KeweVoiceOut && window.KeweVoiceOut.enabled()) {
            try {
                V.voiceDest = ctx.createMediaStreamDestination();
                V.voiceOut = window.KeweVoiceOut.create(V.voiceDest.stream, {
                    id: 'dscVcVoiceOut',
                    forceSpeaker: false,
                    onFail: function () {
                        if (V.play && window.KewePcm && window.KewePcm.setSink) {
                            try { window.KewePcm.setSink(V.play, ctx.destination); } catch (e) {}
                        }
                    }
                });
                if (V.voiceOut) sink = V.voiceDest;
            } catch (e) {
                V.voiceOut = null;
                V.voiceDest = null;
                sink = null;
            }
        }
        V.play = window.KewePcm.create(ctx, {
            baseGain: Number(V.playBaseGain) || 1,
            sink: sink || undefined,
            // 视频通话同时跑 2 FPS JPEG 上行，弱网下音频抖动明显大于纯语音；
            // 单独加厚到 120~300ms，优先保证不卡顿/不吞音，仍保持可对话延迟。
            initialLead: 0.120,
            minLead: 0.080,
            maxLead: 0.300
        });
        V.playGain = V.play.gain;
        V.playComp = V.play.comp;
        if (V.voiceOut && V.voiceOut.ready) {
            V.voiceOut.ready.then(function (ok) {
                var dead = !!(V.voiceOut && V.voiceOut.isClosed && V.voiceOut.isClosed());
                if ((!ok || dead) && V.play && window.KewePcm && window.KewePcm.setSink) {
                    try { window.KewePcm.setSink(V.play, ctx.destination); } catch (e) {}
                }
            });
        }
    }

    function initAudio(stream) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) throw new Error('AudioContext unavailable');
        V.ac = new AC();
        V.inRate = V.ac.sampleRate || 48000;
        V.src = V.ac.createMediaStreamSource(stream);
        V.proc = V.ac.createScriptProcessor(2048, 1, 1);
        V.proc.onaudioprocess = onAudioProcess;
        V.src.connect(V.proc);
        // ScriptProcessor 只负责取数，输出必须是静音负载；直接接 destination
        // 在部分 Android WebView 上会把麦克风干声漏回扬声器，听起来像电流/啸叫。
        var micSink = V.ac.createGain();
        // 不能精确为 0：安卓 Chromium 会优化掉恒静音分支，采集回调随后停止。
        // 1e-4 ≈ -80dBFS，听不见，但能保证音频图持续拉取 ScriptProcessor。
        micSink.gain.value = 0.0001;
        V.proc.connect(micSink);
        micSink.connect(V.ac.destination);
        V.micSink = micSink;
        V.playCtx = new AC();
        V.play = null;
        V.nextTime = 0;
        V.sources = [];
        setupPlaybackGraph();
        // 静音振荡器：即使暂时没有 AI 音频，也保持 AudioContext 处于 running，
        // 避免切后台/锁屏后播放上下文被系统 suspend，回来时听不到豆包。
        keepAlive(V.ac);
        keepAlive(V.playCtx);
        resumeAudio();
        startBgAnchor();
        startBgPulse();
    }

    function keepAlive(ctx) {
        if (!ctx || ctx.__dscKeep) return;
        try {
            var o = ctx.createOscillator(), g = ctx.createGain();
            g.gain.value = 0.0000001;
            o.connect(g); g.connect(ctx.destination); o.start();
            ctx.__dscKeep = o;
            ctx.onstatechange = function () {
                if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume(); } catch (e) {} }
            };
        } catch (e) {}
    }

    function resolveVideoPlayOut() {
        if (!V.playEl) return;
        try {
            var p = V.playEl.play();
            if (p && p.catch) p.catch(function () {});
        } catch (e) {}
        try {
            if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
        } catch (e) {}
    }

    function startBgPulse() {
        if (V.bgPulse) return;
        V.bgPulse = setInterval(function () {
            if (!V.active && !V.connecting) return;
            // 音视频通话切后台时，系统会挂起 AudioContext；周期性恢复音频
            // 焦点，配合已持续播放的媒体流，避免回来时完全没声音。
            resumeAudio();
            ensureMicAlive();
        }, 8000);
    }

    function stopBgPulse() {
        if (V.bgPulse) clearInterval(V.bgPulse);
        V.bgPulse = null;
    }

    function resumeAudio() {
        try { if (V.ac && V.ac.state === 'suspended' && V.ac.resume) V.ac.resume(); } catch (e) {}
        try { if (V.playCtx && V.playCtx.state === 'suspended' && V.playCtx.resume) V.playCtx.resume(); } catch (e) {}
        // 回环 <audio> 可能被 Android 单独 pause；AudioContext 正常不代表有声。
        try { if (V.voiceOut && V.voiceOut.resume) V.voiceOut.resume(); } catch (e) {}
        resolveVideoPlayOut();
        resumeBgAnchor();
    }

    // Android Chrome 会把后台标签页判定为“安静”后冻结。这里挂一个
    // 不再创建额外 <audio>：隐藏媒体元素会和通话回环抢音频焦点，
    // Android 可能把声音锁在听筒。这里只保留零增益振荡器，
    // 让 AudioContext 保持 running 即可。
    function startBgAnchor() {
        if (V.bgAnchor || !V.playCtx) return;
        try {
            // 同语音通话：隐藏 <audio> 负责让 Android WebView 保持真实
            // 媒体输出；只留零增益振荡器会在部分机型上整段静音。
            var ctx = V.playCtx;
            var dest = ctx.createMediaStreamDestination();
            var osc = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = 40;
            gain.gain.value = 0.0000001;
            osc.connect(gain);
            gain.connect(dest);
            osc.start();
            var a = document.createElement('audio');
            a.id = 'dscVcBgAnchor';
            a.autoplay = true;
            a.loop = true;
            a.setAttribute('playsinline', '');
            a.setAttribute('webkit-playsinline', '');
            a.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px';
            a.srcObject = dest.stream;
            document.body.appendChild(a);
            var pr = a.play();
            if (pr && pr.catch) pr.catch(function () {});
            V.bgAnchor = { ctx: ctx, dest: dest, osc: osc, gain: gain, audio: a };
        } catch (e) {}
    }

    function resumeBgAnchor() {
        if (!V.bgAnchor) return;
        try { if (V.bgAnchor.ctx && V.bgAnchor.ctx.state === 'suspended' && V.bgAnchor.ctx.resume) V.bgAnchor.ctx.resume(); } catch (e) {}
        try { var p = V.bgAnchor.audio.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }

    function stopBgAnchor() {
        if (!V.bgAnchor) return;
        try { V.bgAnchor.osc.stop(); } catch (e) {}
        try { V.bgAnchor.audio.pause(); } catch (e) {}
        try { V.bgAnchor.audio.srcObject = null; } catch (e) {}
        try { if (V.bgAnchor.audio.parentNode) V.bgAnchor.audio.parentNode.removeChild(V.bgAnchor.audio); } catch (e) {}
        V.bgAnchor = null;
    }

    function rmsOf(arr) {
        var n = arr ? arr.length : 0;
        if (!n) return 0;
        var s = 0;
        for (var i = 0; i < n; i++) s += arr[i] * arr[i];
        return Math.sqrt(s / n);
    }

    // 本地人声判定：只看麦克风能量，不依赖服务端 ASR。
    // 噪声底自适应跟随（静音时缓慢上升），门限取其 2.4 倍，避免空调/风噪
    // 被当成“用户还在说话”。说话中累加 holdVoicedMs 供观察窗判定。
    function noteMicLevel(rms) {
        var now = Date.now();
        // ★ 自己正在外放时，麦克风里听到的是回声：这段时间不参与判停，
        //   否则豆包会被自己的声音判成“用户还在说”，永远不敢开口。
        if (now < (V.playUntilWall || 0) + 180) return;
        if (!(V.micFloor > 0.0005)) V.micFloor = 0.004;
        if (rms < V.micFloor * 1.8) {
            V.micFloor = V.micFloor * 0.98 + rms * 0.02;
        }
        // 门限取 0.010（约 -40dBFS）：正常说话/唱歌远高于它，
        // 呼吸、空调、麦克风底噪低于它，避免把换气当成“还在说话”。
        var th = Math.max(0.010, V.micFloor * 2.8);
        if (rms >= th) {
            V.voiceAt = now;
            V.voiceRunMs = Math.min(6000, V.voiceRunMs + 43);
            if (V.holdTimer) V.holdVoicedMs += 43;
        } else {
            V.voiceRunMs = Math.max(0, V.voiceRunMs - 60);
        }
    }

    // 外放自激门控：AI 播报期间丢上行帧，本地能量明显超过回声门限时立刻开门
    // （详见 dsc-duplex.js 同名函数注释；语音通话与视频通话同策略）。
    function echoGate(now, rms) {
        if (now >= (V.playUntilWall || 0) + 160) { V.echoHits = 0; return false; }
        if (now < (V.echoGateUntil || 0)) return false;
        var th = Math.max(0.030, (V.micFloor || 0.004) * 8);
        if (rms >= th) V.echoHits = (V.echoHits || 0) + 1;
        else V.echoHits = 0;
        if (V.echoHits >= 2) {
            V.echoHits = 0;
            V.echoGateUntil = now + 1200;
            return false;
        }
        return true;
    }

    function onAudioProcess(ev) {
        if (!V.active || !V.micOn) return;
        V.micLastAt = Date.now();
        if (V.skipFrames > 0) { V.skipFrames--; return; }
        var input = ev.inputBuffer.getChannelData(0);
        var f32 = downsample(input, V.inRate, IN_RATE);
        var rms = rmsOf(f32);
        noteMicLevel(rms);
        if (echoGate(Date.now(), rms)) { V.pend.length = 0; return; }
        for (var i = 0; i < f32.length; i++) V.pend.push(f32[i]);
        while (V.pend.length >= FRAME) {
            var chunk = V.pend.slice(0, FRAME);
            V.pend = V.pend.slice(FRAME);
            sendPcm(chunk);
        }
    }

    function sendPcm(f32) {
        if (!V.ws || V.ws.readyState !== 1) return;
        if (V.ws.bufferedAmount > MAX_BUFFERED) return;
        var i16 = new Int16Array(f32.length);
        for (var i = 0; i < f32.length; i++) {
            var v = Math.max(-1, Math.min(1, f32[i]));
            i16[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
        }
        sendWs({
            type: 'input_audio_buffer.append',
            event_id: newId(),
            audio: b64FromBytes(new Uint8Array(i16.buffer))
        });
    }

    // 下行播放失败必须可见，且不能一处异常就永久哑掉。
    // 视频通话与语音通话共用 audio-pcm.js；语音侧已有失败重锚，视频侧
    // 之前没有，playPcm 一次抛错后面全部静音（表现就是“字幕在走、没声音”）。
    function noteVideoAudioFailure() {
        var now = Date.now();
        if (V.audioFail < 3 || now - (V.audioErrAt || 0) < 8000) return;
        V.audioErrAt = now;
        try { console.warn('[VIDEO] 音频播放失败 ' + V.audioFail + ' 块'); } catch (e) {}
        try { vcToast(audioFailText(), 'error'); } catch (e2) {}
    }

    function playPcm(b64, rate, bits) {
        if (!V.playCtx || V.playCtx.state === 'closed') {
            if (!ensurePlaybackContext()) return false;
        }
        setupPlaybackGraph();
        if (!V.play) return false;
        // 后台/画中画下 AudioContext 可能被系统挂起；每次下行都顺手拉回，
        // 不能只靠 8 秒一次的 bgPulse。
        try {
            if (V.playCtx.state === 'suspended' && V.playCtx.resume) V.playCtx.resume();
        } catch (e0) {}
        var ok = false;
        try {
            ok = window.KewePcm.push(V.play, b64, { rate: rate, bits: bits });
        } catch (e) {
            V.lastAudioErr = String((e && e.message) || e);
            ok = false;
        }
        if (!ok) {
            V.audioFail++;
            noteVideoAudioFailure();
            // 连续失败：把播放时间轴重新锚到当前时钟，避免一处异常永久卡死。
            if (V.audioFail >= 25 && window.KewePcm.reset) {
                try { window.KewePcm.reset(V.play); } catch (e2) {}
                V.audioFail = 0;
            }
            return false;
        }
        V.audioOk++;
        var sent = window.KewePcm.playUntil(V.play);
        if (sent > V.playUntilWall) V.playUntilWall = sent;
        return true;
    }

    // 停止播放：默认 30ms 淡出再硬停，避免打断/挂断瞬间的爆音。
    function stopPlayback(smooth) {
        V.lastTail = null;
        V.playHead = 0.06;
        V.playUntilWall = Date.now() + 120;
        if (!V.play || !window.KewePcm) return;
        window.KewePcm.stop(V.play, smooth === false ? 0 : 30);
        var until = window.KewePcm.playUntil(V.play);
        if (until > V.playUntilWall) V.playUntilWall = until;
    }

    function resetHold() {
        if (V.holdTimer) { clearTimeout(V.holdTimer); V.holdTimer = null; }
        V.holdUntil = 0;
        V.holdBuf = [];
        V.holdBytes = 0;
        V.holdVoicedMs = 0;
    }

    // 本轮回复作废：音频/文字残留全部丢弃，并向服务端发 response.cancel
    function dropCurrentResponse() {
        V.dropAll = true;
        V.speaking = false;
        V.curText = '';
        V.audioText = '';
        V.audioFinal = '';
        V.audioTextSeen = false;
        V.textFinal = '';
        if (V.liveAiTurn) closeLiveTurn('liveAiTurn');
        stopPlayback(false);
        sendWs({ type: 'response.cancel', event_id: newId() });
        setCallStatusUi('listening');
        setCenterStatus('');
    }

    function startHold() {
        resetHold();
        V.holdVoicedMs = 0;
        V.holdUntil = Date.now() + HOLD_MS;
        V.holdTimer = setTimeout(resolveHold, HOLD_MS);
        // 还没确认是不是抢答，先不宣布“豆包正在说话”
        V.speaking = false;
        setCallStatusUi('listening');
    }

    function resolveHold() {
        if (!V.holdTimer) return;
        clearTimeout(V.holdTimer);
        V.holdTimer = null;
        V.holdUntil = 0;
        // 观察窗结束时，只要用户最近 280ms 内还在出声、且窗内累计人声
        // 超过 110ms，就认定「话没说完」→ 取消这一轮。
        var still = V.micOn && (Date.now() - (V.voiceAt || 0)) <= 280 &&
            V.holdVoicedMs >= HOLD_VOICE_MS;
        var list = V.holdBuf;
        V.holdBuf = [];
        V.holdBytes = 0;
        V.holdVoicedMs = 0;
        if (still) {
            V.guardUntil = Date.now() + GUARD_COOLDOWN_MS;
            dropCurrentResponse();
            return;
        }
        V.speaking = true;
        setCallStatusUi('speaking');
        var shown = String(V.audioText || V.curText || '').trim();
        if (shown) showLiveAssistant(shown);
        for (var i = 0; i < list.length; i++) {
            playPcm(list[i].b64, list[i].rate, list[i].bits);
        }
    }

    function pushHold(b64, rate, bits) {
        V.holdBuf.push({ b64: b64, rate: rate, bits: bits });
        V.holdBytes += b64.length;
        // 最多压 0.55 秒；再压延迟会明显变差，宁可先放出来
        if (V.holdBytes > 34000) resolveHold();
    }

    function cleanupAudio() {
        stopBgPulse();
        stopBgAnchor();
        stopVideoPipPulse();
        V.pipOpening = false;
        try {
            if (V.playEl) {
                V.playEl.pause();
                V.playEl.srcObject = null;
                if (V.playEl.parentNode) V.playEl.parentNode.removeChild(V.playEl);
            }
        } catch (e) {}
        V.playEl = null;
        V.playDest = null;
        try { if (V.play && window.KewePcm) window.KewePcm.dispose(V.play, false); } catch (e) {}
        V.play = null;
        V.playGain = null;
        V.playComp = null;
        try { if (V.voiceOut) V.voiceOut.close(); } catch (e) {}
        V.voiceOut = null;
        V.voiceDest = null;
        try { if (V.proc) { V.proc.onaudioprocess = null; V.proc.disconnect(); } } catch (e) {}
        V.proc = null;
        try { if (V.micSink) V.micSink.disconnect(); } catch (e) {}
        V.micSink = null;
        try { if (V.src) V.src.disconnect(); } catch (e) {}
        V.src = null;
        try { if (V.ac && V.ac.close) V.ac.close(); } catch (e) {}
        V.ac = null;
        try { if (V.playCtx && V.playCtx.close) V.playCtx.close(); } catch (e) {}
        V.playCtx = null;
        try { if (V.micStream) V.micStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        V.micStream = null;
        V.pend = [];
        resetHold();
        stopPlayback(false);
    }

    // ------------------------------------------------------------
    // 摄像头：开关 / 前后切换 / 手电筒 / 2 FPS 上行
    // ------------------------------------------------------------
    async function tryCamera(facing, silent) {
        try {
            await openCamera(facing);
            return true;
        } catch (e) {
            if (!silent) vcToast(tr('camFail', e && e.message ? e.message : e), 'error');
            V.camOn = false;
            updateCameraUi();
            return false;
        }
    }

    function videoTrackOf(stream) {
        try {
            return stream && stream.getVideoTracks ? (stream.getVideoTracks()[0] || null) : null;
        } catch (e) { return null; }
    }

    /// 手电筒是 W3C Image Capture 能力：MediaStreamTrack.getCapabilities().torch。
    /// 桌面摄像头多数没有该能力，Android Chrome 的后置摄像头支持。
    function torchCapable(track) {
        if (!track || !track.getCapabilities) return false;
        try {
            var c = track.getCapabilities();
            return !!(c && c.torch);
        } catch (e) { return false; }
    }

    async function applyTorchTo(track, on) {
        if (!track || !track.applyConstraints) return;
        // torch 必须放在 advanced 里；直接传布尔值在部分实现会抛 OverconstrainedError。
        await track.applyConstraints({ advanced: [{ torch: !!on }] });
    }

    function stopTorchStream() {
        if (!V.torchStream) return;
        try { V.torchStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        V.torchStream = null;
    }

    async function openCamera(facing) {
        if (V.sharing) return false; // 屏幕共享期间不抢摄像头
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            throw new Error(tr('camUnsupported'));
        }
        var wantTorch = V.torchOn;
        stopCameraTracks();
        var token = ++V.camToken;
        var stream = null;
        try {
            // 先用 exact，确保前后摄像头真正切换；部分机型不支持 exact 时逐级回退。
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { exact: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: false
            });
        } catch (e1) {
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
                    audio: false
                });
            } catch (e2) {
                // 某些机型完全不支持 facingMode，回退到任意摄像头（此时切换可能无效）。
                stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            }
        }
        if (token !== V.camToken) {
            try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
            return;
        }
        // 摄像头已经取到，audio-only 时临时开的手电筒流可以释放。
        stopTorchStream();
        V.camStream = stream;
        V.camFacing = facing;
        V.camOn = true;
        V.lastFrameB64 = '';
        var track = videoTrackOf(stream);
        V.torchSupported = torchCapable(track);
        V.torchChecked = true;
        if (wantTorch && V.torchSupported) {
            try { await applyTorchTo(track, true); V.torchOn = true; }
            catch (e) { V.torchOn = false; }
        } else {
            V.torchOn = false;
        }
        var v = $('dscVcVideo');
        if (v) {
            try { v.pause(); } catch (e) {}
            v.srcObject = null;
            v.srcObject = stream;
            v.classList.toggle('mirror', facing === 'user');
            v.classList.remove('share');
            try { await v.play(); } catch (e) {}
        }
        stream.getVideoTracks().forEach(function (t) {
            t.addEventListener('ended', function () {
                if (V.camOn) { V.camOn = false; V.torchOn = false; stopCameraTracks(); updateCameraUi(); updateTorchUi(); }
            });
        });
        V.camErrCount = 0;
        updateCameraUi();
        updateTorchUi();
        if (V.active) startFrameTimer();
    }

    function stopCameraTracks() {
        V.camToken++;
        if (V.camTimer) { clearInterval(V.camTimer); V.camTimer = null; }
        try { if (V.camStream) V.camStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        V.camStream = null;
        var v = $('dscVcVideo');
        if (v) {
            try { v.pause(); } catch (e) {}
            v.srcObject = null;
        }
    }

    function stopCamera() {
        if (V.torchOn) setTorch(false);
        stopCameraTracks();
        V.camOn = false;
        V.lastFrameB64 = '';
        updateCameraUi();
        updateTorchUi();
    }

    function toggleCamera() {
        if (V.sharing) return;
        if (V.camOn) {
            stopCamera();
            return;
        }
        tryCamera(V.camFacing || 'environment', false);
    }

    function switchCamera() {
        if (V.sharing) return;
        var next = V.camFacing === 'user' ? 'environment' : 'user';
        if (!V.camOn) { tryCamera(next, false); return; }
        openCamera(next).catch(function (e) {
            V.camOn = false;
            updateCameraUi();
            vcToast(tr('camFail', e && e.message ? e.message : e), 'error');
        });
    }

    // ------------------------------------------------------------
    // 手电筒：视频通话直接复用摄像头轨；纯音频通话临时开一路不推流的摄像头轨
    // ------------------------------------------------------------
    async function toggleTorch() {
        if (V.sharing) { vcToast(tr('torchUnsupported'), 'error'); return; }
        if (V.torchOn) { await setTorch(false); return; }
        try {
            var track = videoTrackOf(V.camStream);
            if (!track) {
                if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                    throw new Error(tr('torchUnsupported'));
                }
                if (!V.torchStream) {
                    V.torchStream = await navigator.mediaDevices.getUserMedia({
                        video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } },
                        audio: false
                    });
                }
                track = videoTrackOf(V.torchStream);
                V.torchSupported = torchCapable(track);
                V.torchChecked = true;
            }
            if (!torchCapable(track)) {
                stopTorchStream();
                V.torchOn = false;
                updateTorchUi();
                throw new Error(tr('torchUnsupported'));
            }
            await applyTorchTo(track, true);
            V.torchOn = true;
            updateTorchUi();
        } catch (e) {
            V.torchOn = false;
            stopTorchStream();
            updateTorchUi();
            vcToast(tr('torchFail', e && e.message ? e.message : e), 'error');
        }
    }

    async function setTorch(on) {
        var track = videoTrackOf(V.camStream) || videoTrackOf(V.torchStream);
        if (on) {
            var ok = false;
            if (track && torchCapable(track)) {
                try { await applyTorchTo(track, true); ok = true; } catch (e) { ok = false; }
            }
            V.torchOn = ok;
        } else {
            V.torchOn = false;
            if (track) { try { await applyTorchTo(track, false); } catch (e) {} }
            stopTorchStream();
        }
        updateTorchUi();
    }

    // ------------------------------------------------------------
    // 屏幕共享：getDisplayMedia → 720p JPEG ≤2 FPS 上行
    // 官方依据：
    //   · 火山引擎《端到端实时语音》视频帧采集最佳实践：屏幕共享需裁剪主区域、
    //     缩放到 720p，JPEG 质量 70–80，帧率 ≤2 FPS；
    //   · 火山引擎《Web 端屏幕共享》：屏幕共享仅 PC 端浏览器支持。
    // 本模块走 Realtime WebSocket（非 RTC Web SDK），因此把屏幕帧编码成
    // input_image_buffer.append 的 JPEG 帧，与摄像头共用同一条上行链路。
    // ------------------------------------------------------------
    function browserScreenSupported() {
        return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
    }

    async function toggleScreenShare() {
        if (V.sharing) { stopScreenShare(true); return; }
        if (!V.active) { vcToast(pipT('请先开始通话'), 'info'); return; }
        if (V.shareBusy) return;
        V.shareBusy = true;
        // 关键：屏幕共享和画中画都要求“用户手势”，而
        // requestPictureInPicture() 会消耗掉一次 transient activation。
        // 所以不能在同一个 click 里先开 PiP 再 getDisplayMedia，否则
        // 屏幕选择器会拿不到手势。正确做法是：
        //   pointerdown → 开 PiP（消耗 pointerdown 的激活）
        //   click       → getDisplayMedia（click 会重新获得一次激活）
        var android = /Android/i.test(navigator.userAgent || '');
        try {
            // ★ 2026-12-06：不再把 Android 一刀切到 ADB。
            // OPPO 自带浏览器 / 部分厂商浏览器已经实现 getDisplayMedia，
            // 优先走浏览器原生屏幕共享；只有 API 不存在或明确不支持时才
            // 回退到 Termux ADB，避免用户换浏览器就完全用不了。
            if (browserScreenSupported()) {
                var r = await startBrowserScreenShare();
                if (r && r.ok) return;
                if (!r || r.code === 'cancelled' || r.code === 'inactive') {
                    closeAutoScreenPip();
                    return;
                }
                // NotAllowedError 多半是用户拒绝/系统权限拒绝，不能擅自
                // 再弹一次 ADB；其它错误（NotSupported/TypeError/NotReadable）
                // 在 Android 上回退到 ADB 仍然有意义。
                if (android && r.code !== 'NotAllowedError' && r.code !== 'AbortError') {
                    await startAdbScreenShare();
                    return;
                }
                closeAutoScreenPip();
                vcToast(tr('shareFail', r.message || r.code || ''), 'error');
                return;
            }
            if (android) {
                // 浏览器没有 getDisplayMedia：手机端走服务端 ADB。
                await startAdbScreenShare();
            } else {
                closeAutoScreenPip();
                vcToast(tr('shareUnsupported'), 'error');
            }
        } finally {
            V.shareBusy = false;
        }
    }

    async function startBrowserScreenShare() {
        if (!V.active) return { ok: false, code: 'inactive' };
        var stream;
        try {
            stream = await navigator.mediaDevices.getDisplayMedia({
                video: { frameRate: { ideal: 2, max: 2 } },
                audio: false
            });
        } catch (e) {
            // 部分手机浏览器不接受 frameRate 约束（TypeError /
            // OverconstrainedError），换成最简 video:true 再试一次；
            // 用户取消 / 权限拒绝不重试，避免连续弹两次选择器。
            var retryable = e && (e.name === 'TypeError' || e.name === 'OverconstrainedError');
            if (retryable) {
                try {
                    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
                } catch (e2) {
                    e = e2;
                }
            }
            if (!stream) {
                // 用户点“取消”不是错误，不弹红色提示。
                if (e && (e.name === 'NotAllowedError' || e.name === 'AbortError')) {
                    return { ok: false, code: 'cancelled', name: e.name };
                }
                return {
                    ok: false,
                    code: (e && e.name) ? e.name : 'error',
                    message: e && e.message ? e.message : String(e || '')
                };
            }
        }
        var track = videoTrackOf(stream);
        if (!track) {
            try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
            return { ok: false, code: 'no_video_track', message: 'no video track' };
        }
        try { track.contentHint = 'detail'; } catch (e) {}
        V.shareWasCam = !!V.camOn;
        V.sharing = true;
        if (V.torchOn) await setTorch(false);
        if (V.camOn) stopCamera();
        V.shareStream = stream;
        try {
            var ss = track.getSettings ? track.getSettings() : null;
            V.shareSurface = (ss && ss.displaySurface) ? String(ss.displaySurface) : '';
        } catch (eSurf) { V.shareSurface = ''; }
        V.lastFrameB64 = '';
        V.lastFrameAt = 0;
        var v = $('dscVcVideo');
        if (v) {
            try { v.pause(); } catch (e) {}
            v.srcObject = stream;
            v.classList.remove('mirror');
            v.classList.add('on', 'share');
            try { await v.play(); } catch (e) {}
        }
        track.addEventListener('ended', function () { stopScreenShare(true); });
        updateCameraUi();
        updateShareUi();
        startFrameTimer();
        // 共享流已经赋给 #dscVcVideo；窗口/标签页共享会切成真实画面，
        // 整屏共享保持状态卡，避免把 PiP 自己抓进去。
        try { if (window.KewePip) KewePip.refresh('video'); } catch (ePip) {}
        vcToast(tr('shareStarted'), 'info');
        // pointerdown 的预热成功/仍在进行时才接管；没有预热（例如键盘
        // 回车触发 click）不再补开，避免把 click 的激活消耗掉导致上面
        // getDisplayMedia 失败。用户仍可点顶部 PiP 按钮手动打开。
        if (V.pipAutoShare && window.KewePip) {
            KewePip.open('video', videoPipOpts()).then(function (r) {
                if (r && r.ok) {
                    if (!r.already) vcToast(pipT('画中画已开启，切到后台仍会保留媒体窗口'), 'info');
                }
                // 失败不弹红条：屏幕共享本身已经成功，PiP 是增强项。
            }).catch(function () {});
        }
        return { ok: true };
    }

    // 手机端没有 getDisplayMedia 时：改走 Termux 的 ADB screencap。
    // 正式链路在 Dart 服务端：抓屏 → ffmpeg 720p JPEG → 直接注入 Realtime；
    // 前端只发 start/stop 控制并接收预览帧，切后台也不会断。
    function adbShareErrorText(m) {
        var code = (m && m.code) ? m.code : '';
        var msg = (m && m.message) ? String(m.message) : '';
        if (code === 'adb_unavailable') return tr('shareAdbUnavailable');
        if (code === 'busy') return tr('shareAdbBusy');
        if (code === 'not_ready') return tr('shareAdbNotReady');
        // 只有后端明确给出 ffmpeg_missing 才提示安装。
        // 编码失败 / PNG 解码失败 / 超时 / 输出无效都显示真实错误；
        // 绝不再对整段错误文本做 /ffmpeg/i 匹配，否则“已安装”也会被误报。
        if (code === 'ffmpeg_missing') return tr('shareFfmpegMissing');
        // 兼容旧后端：只有完全没有 code 时，才用较窄的文本兜底。
        if (!code && /^未找到 ffmpeg|ffmpeg.*(not found|No such file or directory|ENOENT)/i.test(msg)) {
            return tr('shareFfmpegMissing');
        }
        return tr('shareAdbFail', msg ? callErr(msg) : code);
    }

    function startAdbScreenShare() {
        return new Promise(function (resolve) {
            if (!V.active || !V.ws || V.ws.readyState !== 1) { resolve(false); return; }
            var settled = false;
            function done(ok, message) {
                if (settled) return;
                settled = true;
                if (V.shareWait === done) V.shareWait = null;
                V.shareStarting = false;
                if (!ok) {
                    closeAutoScreenPip();
                    vcToast(message || tr('shareAdbFail'), 'error');
                }
                resolve(!!ok);
            }
            V.shareWait = done;
            V.shareStarting = true;
            setCenterStatus(tr('shareAdbConnecting'));
            if (!sendWs({ type: 'screen_share.start' })) {
                done(false, tr('shareAdbFail'));
                return;
            }
            // 服务端要先 ensureAdbChannel（最长约 16 秒），再抓第一帧；
            // 首次 adb pull 兜底可能再花一轮截图+传输，所以给 55 秒。
            // 仍然超时才取消，避免按钮永久卡在“连接中”。
            setTimeout(function () {
                if (settled) return;
                try { sendWs({ type: 'screen_share.stop' }); } catch (e) {}
                done(false, tr('shareAdbUnavailable'));
            }, 55000);
        });
    }

    function beginAdbShareMode() {
        if (!V.active) return;
        V.shareWasCam = !!V.camOn;
        V.sharing = true;
        V.adbSharing = true;
        V.serverSharing = true;
        V.adbFrames = 0;
        V.lastFrameB64 = '';
        V.lastFrameAt = 0;
        if (V.torchOn) setTorch(false);
        if (V.camOn) stopCamera();
        // ADB 抓的是整块手机屏幕；如果这里显示 canvas，会把 canvas 自己
        // 再抓进去，形成无限递归镜像。因此共享期间不显示任何预览帧。
        var c = $('dscVcShareCanvas');
        if (c) c.classList.remove('on');
        updateCameraUi();
        updateShareUi();
        try { if (window.KewePip) KewePip.refresh('video'); } catch (ePip) {}
        vcToast(tr('shareAdbStarted'), 'info');
    }

    function paintShareCanvas(img) {
        if (!V.adbSharing) return false;
        var canvas = $('dscVcShareCanvas');
        if (!canvas) return false;
        var iw = img.width || img.naturalWidth || 0;
        var ih = img.height || img.naturalHeight || 0;
        if (!iw || !ih) return false;
        // 手机竖屏是 720×1600 这类比例，不能硬塞进 1280×720 的横屏画布，
        // 否则预览只剩中间一条。画布直接跟随帧的原始像素，CSS 再等比 contain。
        if (canvas.width !== iw || canvas.height !== ih) {
            canvas.width = iw;
            canvas.height = ih;
        }
        var ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, iw, ih);
        ctx.drawImage(img, 0, 0, iw, ih);
        return true;
    }

    // 服务端注入链路的下行预览帧：只画到 canvas，绝不再回传，
    // 否则会把同一帧重复注入上游、浪费带宽。
    function drawServerFrame(b64) {
        if (!V.adbSharing || !b64) return;
        // 服务端帧只用于确认链路存活，绝不再画到页面：ADB 会抓到自己，
        // 页面上的预览会进入下一帧，形成递归镜像（真机截图已复现）。
        V.adbFrames++;
        if (V.adbFrames === 1) setCenterStatus('');
    }

    function stopAdbShare(sendStop) {
        if (V.serverSharing && sendStop && V.ws && V.ws.readyState === 1) {
            // 通知服务端停止采集；真正的采集循环会在当前 screencap 返回后退出。
            sendWs({ type: 'screen_share.stop' });
        }
        V.serverSharing = false;
        V.adbSharing = false;
        V.adbFrames = 0;
        var c = $('dscVcShareCanvas');
        if (c) c.classList.remove('on');
    }

    function stopScreenShare(notify) {
        if (!V.sharing && !V.shareStream && !V.adbSharing) return;
        V.sharing = false;
        if (V.camTimer) { clearInterval(V.camTimer); V.camTimer = null; }
        stopAdbShare(true);
        try { if (V.shareStream) V.shareStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        V.shareStream = null;
        V.shareSurface = '';
        V.lastFrameB64 = '';
        var v = $('dscVcVideo');
        if (v) {
            try { v.pause(); } catch (e) {}
            v.srcObject = null;
            v.classList.remove('on', 'share');
        }
        updateCameraUi();
        updateShareUi();
        // 共享前若摄像头是开着的，结束后恢复摄像头；纯音频通话则保持关闭。
        if (V.active && V.shareWasCam) tryCamera(V.camFacing || 'environment', true);
        V.shareWasCam = false;
        // 仅关闭本模块为屏幕共享自动拉起的 PiP；用户自己开的 PiP 保留。
        closeAutoScreenPip();
        if (notify) vcToast(tr('shareStopped'), 'info');
    }

    function startFrameTimer() {
        if (V.camTimer) clearInterval(V.camTimer);
        V.camTimer = setInterval(function () {
            sendCameraFrame().catch(function () {});
        }, V.sharing ? SCREEN_FPS_MS : VIDEO_FPS_MS);
        sendCameraFrame().catch(function () {});
    }

    function activeVideoStream() {
        if (V.sharing) return V.shareStream;
        if (V.camOn) return V.camStream;
        return null;
    }

    function encodeJpeg(canvas, quality) {
        try { return canvas.toDataURL('image/jpeg', quality).split(',')[1] || ''; } catch (e) { return ''; }
    }

    async function sendCameraFrame() {
        if (!V.active || !V.ws || V.ws.readyState !== 1) return;
        var stream = activeVideoStream();
        if (!stream) return;
        if (V.ws.bufferedAmount > MAX_BUFFERED) return;
        var v = $('dscVcVideo');
        if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return;
        var canvas = V.camCanvas;
        if (!canvas) { canvas = document.createElement('canvas'); V.camCanvas = canvas; }
        var W = V.sharing ? SCREEN_W : VIDEO_W;
        var H = V.sharing ? SCREEN_H : VIDEO_H;
        canvas.width = W;
        canvas.height = H;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        var vw = v.videoWidth, vh = v.videoHeight;
        // 共享屏幕时用 contain，保证文字/界面不被裁掉；摄像头仍用 cover 填满竖屏。
        var scale = V.sharing
            ? Math.min(W / vw, H / vh)
            : Math.max(W / vw, H / vh);
        var dw = vw * scale, dh = vh * scale;
        ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
        // 官方基线：JPEG 质量 70–80；单帧 ≤ 约 100 KB（Base64 后约 130 KB），
        // 超限时优先降质量而不是降分辨率。
        var b64 = encodeJpeg(canvas, 0.75);
        if (b64.length > 136000) b64 = encodeJpeg(canvas, 0.68);
        if (b64.length > 170000) b64 = encodeJpeg(canvas, 0.60);
        if (!b64) return;
        // 官方建议静止画面降到 0.5–1 FPS；这里对完全相同的帧直接跳过，
        // 但至少每 2 秒补一帧，避免服务端认为视频断流。
        var now = Date.now();
        if (b64 === V.lastFrameB64 && now - V.lastFrameAt < 2000) return;
        V.lastFrameB64 = b64;
        V.lastFrameAt = now;
        sendWs({
            type: 'input_image_buffer.append',
            event_id: newId(),
            image: b64,
            frame_id: 'frame_' + (++V.frameSeq)
        });
    }

    function updateCameraUi() {
        var v = $('dscVcVideo');
        var off = $('dscVcCamOff');
        var cb = $('dscVcCamBtn');
        var sb = $('dscVcSwitchBtn');
        var st = $('dscVcSwitchTop');
        var on = !!(V.camOn || V.sharing);
        var showVideo = !!(V.camOn || (V.sharing && V.shareStream));
        // 手机 ADB 共享时不显示 canvas（防递归镜像），改为静态占位提示。
        var adbOnly = !!(V.sharing && V.adbSharing);
        if (v) {
            v.classList.toggle('on', showVideo);
            v.classList.toggle('share', !!V.shareStream);
        }
        var cv = $('dscVcShareCanvas');
        if (cv) cv.classList.remove('on');
        if (off) {
            off.style.display = (on && !adbOnly) ? 'none' : 'flex';
            var offTxt = off.querySelector('.dsc-vc-camoff-text');
            if (offTxt) {
                offTxt.textContent = adbOnly ? tr('sharePreviewHidden') : tr('cameraOff');
                offTxt.setAttribute('data-vt', adbOnly ? 'sharePreviewHidden' : 'cameraOff');
            }
        }
        if (cb) {
            cb.classList.toggle('off', !V.camOn && !V.sharing);
            cb.classList.toggle('disabled', !!V.sharing);
            var lbl = cb.querySelector('.lbl');
            if (lbl) lbl.textContent = tr('camera');
            var ico = cb.querySelector('.ico');
            if (ico) ico.textContent = (V.camOn || V.sharing) ? '📷' : '🚫';
        }
        if (sb) sb.classList.toggle('disabled', !V.camOn || V.sharing);
        if (st) st.classList.toggle('disabled', !V.camOn || V.sharing);
    }

    function updateTorchUi() {
        var b = $('dscVcTorchBtn');
        if (!b) return;
        b.classList.toggle('on', !!V.torchOn);
        b.classList.toggle('dim', !V.torchOn && V.torchChecked && !V.torchSupported);
        b.classList.toggle('disabled', !!V.sharing);
        var lbl = b.querySelector('.lbl');
        if (lbl) lbl.textContent = V.torchOn ? tr('flashlightOff') : tr('flashlight');
        var ico = b.querySelector('.ico');
        if (ico) ico.textContent = V.torchOn ? '🔆' : '🔦';
    }

    function updateShareUi() {
        var b = $('dscVcShareBtn');
        if (b) {
            b.classList.toggle('on', !!V.sharing);
            var lbl = b.querySelector('.lbl');
            if (lbl) lbl.textContent = V.sharing ? tr('screenShareStop') : tr('screenShare');
            var ico = b.querySelector('.ico');
            if (ico) ico.textContent = V.sharing ? '⏹' : '🖥️';
        }
        var bar = $('dscVcShareBar');
        if (bar) bar.classList.toggle('show', !!V.sharing);
        var call = $('dscVcCall');
        if (call) call.classList.toggle('sharing', !!V.sharing);
        var txt = $('dscVcShareText');
        if (txt) txt.textContent = tr('sharingBar');
    }

    // ------------------------------------------------------------
    // 浏览器原生画中画（Picture-in-Picture）
    //   · 视频通话：画中画画布复制 #dscVcVideo 的实时画面（摄像头/屏幕共享）
    //   · 无摄像头：显示合成状态卡，而不是黑屏
    //   · 屏幕共享：点共享按钮时先开画中画，用户选完屏幕后自动呈现共享画面
    // ------------------------------------------------------------
    function pipT(s) {
        try {
            if (window.KewePip && typeof window.KewePip.t === 'function') {
                return window.KewePip.t.apply(null, arguments);
            }
        } catch (e) {}
        return s;
    }

    function videoPipStatus() {
        if (V.sharing) return V.adbSharing ? pipT('手机屏幕共享中') : pipT('屏幕共享中');
        if (V.shareBusy || V.shareStarting) return pipT('正在准备屏幕共享…');
        if (V.connecting) return tr('connecting');
        if (V.speaking) return tr('speaking');
        if (!V.micOn) return tr('muted');
        if (!V.camOn) return pipT('摄像头已关闭');
        return tr('listening');
    }

    function videoPipLines() {
        // 画中画必须覆盖「用户刚说了什么」和「豆包正在说什么」：
        // 用户文本来自 liveUserTurn / 最近一条 user turn；豆包文本优先读
        // liveAiTurn（流式 delta 实时写入），不能只读 lastAssistantText
        // —— 后者要等 finalizeLiveTurn 才更新，PiP 就会整轮结束后才出现。
        var uTurn = V.liveUserTurn;
        if (!uTurn) uTurn = lastUserTurn();
        var aTurn = V.liveAiTurn;
        var u = uTurn ? String(uTurn.text || '').trim()
            : String(V.curUserText || V.lastUserFinal || '').trim();
        var a = aTurn ? String(aTurn.text || '').trim()
            : String(V.lastAssistantText || V.curText || V.audioText || '').trim();
        var out = [];
        if (u) out.push((V.userName || tr('you')) + '：' + u);
        if (a) out.push(tr('doubao') + '：' + a);
        return out;
    }

    // PiP 期间页面是 hidden 状态，setInterval 会被节流；字幕/音频变化时
    // 主动刷新一次，保证流式文字不用等 260ms tick 或被后台降频。
    function refreshVideoPipSoon() {
        if (!window.KewePip || typeof window.KewePip.refresh !== 'function') return;
        // 不在这里用 isActive 二次判定：Android 原生 PiP 在过渡帧里
        // isPipVideo 可能短暂为 false，但 canvas 仍应继续更新。refresh
        // 在没有活动 PiP 时会直接返回，成本可忽略。
        var now = Date.now();
        if (now - (V.pipRefreshAt || 0) < 100) return;
        V.pipRefreshAt = now;
        try { window.KewePip.refresh('video'); } catch (e) {}
    }

    function startVideoPipPulse() {
        stopVideoPipPulse();
        // 画中画/后台下 AudioContext 与回环 <audio> 可能被系统挂起；
        // 1 秒一次轻量恢复，避免等 8 秒 bgPulse 才出声。
        V.pipPulse = setInterval(function () {
            if (!V.active) { stopVideoPipPulse(); return; }
            resumeAudio();
        }, 1000);
    }

    function stopVideoPipPulse() {
        if (V.pipPulse) {
            clearInterval(V.pipPulse);
            V.pipPulse = null;
        }
    }

    function videoPipOpts() {
        return {
            title: pipT('豆包实时视频通话'),
            badge: function () {
                return (V.sharing || V.shareBusy || V.shareStarting)
                    ? pipT('屏幕共享画中画') : pipT('视频通话画中画');
            },
            status: videoPipStatus,
            lines: videoPipLines,
            elapsed: function () {
                if (V.durationSec) return V.durationSec;
                if (V.startedAt) return Math.max(0, Math.floor((Date.now() - V.startedAt) / 1000));
                return 0;
            },
            mode: function () { return V.sharing ? 'screen' : (V.camOn ? 'camera' : 'audio'); },
            videoSource: function () {
                // 整屏共享时不要把屏幕画面再画进 PiP：Chrome 的整屏捕获
                // 会把 PiP 窗口本身也抓进去，形成无限递归镜像。整屏/未知
                // 画面用状态卡；窗口/标签页共享才显示真实画面。
                if (V.sharing && V.shareStream) {
                    return (V.shareSurface === 'window' || V.shareSurface === 'browser')
                        ? $('dscVcVideo') : null;
                }
                if (V.camOn && V.camStream) return $('dscVcVideo');
                return null;
            },
            accent: '#8b5cf6',
            onState: function (on) {
                updateVideoPipUi(on);
                // 先启动/停止保活，再标记 opening 结束，避免 PiP 刚开
                // 时 visibilitychange 抢先清空播放队列。
                if (on) startVideoPipPulse(); else stopVideoPipPulse();
                if (on) V.pipOpening = false;
            }
        };
    }

    function updateVideoPipUi(on) {
        var b = $('dscVcPipTop');
        if (!b) return;
        b.classList.toggle('on', !!on);
        b.title = on ? pipT('退出画中画') : pipT('画中画');
        b.setAttribute('aria-label', b.title);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        var ico = b.querySelector('.pip-ico');
        if (ico) ico.textContent = on ? '⤡' : '⧉';
    }

    function toggleVideoPip() {
        if (!window.KewePip) {
            vcToast(pipT('当前浏览器不支持画中画'), 'error');
            return;
        }
        if (!KewePip.supported()) {
            vcToast(pipT('画中画不可用：{0}', KewePip.reason()), 'error');
            return;
        }
        if (!V.active && !V.connecting) {
            vcToast(pipT('请先开始通话'), 'info');
            return;
        }
        if (KewePip.isActive('video')) {
            KewePip.close('video');
            return;
        }
        V.pipOpening = true;
        KewePip.open('video', videoPipOpts()).then(function (r) {
            V.pipOpening = false;
            if (r && r.ok) {
                if (r.already) startVideoPipPulse();
                if (!r.already) vcToast(pipT('画中画已开启，切到后台仍会保留媒体窗口'), 'info');
            } else {
                vcToast(pipT('画中画不可用：{0}', (r && r.error) || ''), 'error');
            }
        }).catch(function (e) {
            V.pipOpening = false;
            vcToast(pipT('画中画不可用：{0}', (e && e.message) || e), 'error');
        });
    }

    // 共享按钮的 pointerdown 手势里先建立 PiP；getDisplayMedia 返回后
    // 再呈现真实画面。绝不能改到 click 里，否则会抢走 getDisplayMedia 的激活。
    function prewarmScreenPip() {
        if (!window.KewePip || !KewePip.supported()) return Promise.resolve({ ok: false });
        if (KewePip.isActive('video')) {
            // 如果这张 PiP 是本次 pointerdown 自动开的，V.pipAutoShare
            // 必须保持 true，共享结束时才会自动收掉；只有共享前用户
            // 手动开的 PiP 才是 false，不能误关。
            return Promise.resolve({ ok: true, already: true });
        }
        if (V.pipPrewarm) return V.pipPrewarm;
        V.pipAutoShare = true;
        V.pipOpening = true;
        V.pipPrewarm = KewePip.open('video', videoPipOpts()).then(function (r) {
            V.pipOpening = false;
            if (!r || !r.ok) V.pipAutoShare = false;
            return r;
        }).catch(function (e) {
            V.pipOpening = false;
            V.pipAutoShare = false;
            return { ok: false, error: (e && e.message) || e };
        }).then(function (r) {
            V.pipPrewarm = null;
            return r;
        });
        return V.pipPrewarm;
    }

    // pointerdown 是独立的一次用户激活：用它开 PiP，把 click 的激活
    // 完整留给 getDisplayMedia。不要把这个函数挂到 click 上。
    function prewarmScreenPipOnPointerDown(ev) {
        if (!V.open || !V.active || V.sharing || V.shareBusy) return;
        if (ev && typeof ev.button === 'number' && ev.button !== 0) return;
        prewarmScreenPip();
    }

    function closeAutoScreenPip() {
        V.pipPrewarm = null;
        if (!V.pipAutoShare) return;
        V.pipAutoShare = false;
        try { if (window.KewePip) KewePip.close('video'); } catch (e) {}
    }

    // ------------------------------------------------------------
    // WebSocket 事件
    // ------------------------------------------------------------
    function sendWs(obj) {
        if (!V.ws || V.ws.readyState !== 1) return false;
        try { V.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
    }

    // 后台播放交接：页面隐藏时把 PCM 交给服务端 Termux 播放器，回前台收回
    function requestLocalPlayback(on, force) {
        // 通话固定前端播放：后端 Termux 播放器在后台会被系统杀死，
        // 不再请求 local，只允许 remote（幂等）。
        on = false;
        V.localAudioWant = !!on;
        if (!V.active || !V.ws || V.ws.readyState !== 1) return;
        if (!force && V.localAudioPending) return;   // 等回执后按最新意图补发
        if (!force && V.localAudioWant === V.localAudio) return;
        if (!sendWs({ type: 'kewe.playback', mode: V.localAudioWant ? 'local' : 'remote' })) return;
        V.localAudioPending = true;
        if (V.localAudioWant) {
            V.localAudio = true;   // 乐观置位：先停页面内播放，等回执修正
            try { if (V.play && window.KewePcm) window.KewePcm.stop(V.play, 0); } catch (e) {}
        } else {
            V.localAudio = false;
        }
    }

    function audioFailText() {
        try {
            if (window.I18N && typeof window.I18N.t === 'function') {
                return window.I18N.t('音声の再生に失敗しました');
            }
        } catch (e) {}
        return '音声の再生に失敗しました';
    }

    function onWsMessage(ev) {
        var m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        var t = m.type || '';

        // 手机屏幕共享：服务端 ADB 采集 → 直接注入 Realtime；
        // 下面这些是服务端自定义控制事件，必须在官方事件之前处理。
        if (t === 'screen_share.started') {
            if (!V.shareStarting) {
                // 前端已超时/取消，服务端才起来：立刻回收，避免后台空跑。
                sendWs({ type: 'screen_share.stop' });
                return;
            }
            var sw = V.shareWait;
            V.shareStarting = false;
            beginAdbShareMode();
            if (sw) sw(true);
            return;
        }
        if (t === 'screen_share.frame') {
            drawServerFrame(m.image);
            return;
        }
        if (t === 'screen_share.error') {
            var se = adbShareErrorText(m);
            var sew = V.shareWait;
            if (sew) sew(false, se);
            else vcToast(se, 'error');
            return;
        }
        if (t === 'screen_share.stopped') {
            var ssw = V.shareWait;
            if (ssw) { ssw(false, tr('shareAdbEnded')); return; }
            if (V.serverSharing) {
                stopScreenShare(false);
                vcToast(tr('shareAdbEnded'), 'info');
            }
            return;
        }

        if (t === 'kewe.playback') {
            // 服务端对本机播放交接的回执
            V.localAudioPending = false;
            if (m.mode === 'local') {
                V.localAudio = !!m.ok;
                if (!m.ok) {
                    // 起不来就放弃本次后台播放，避免反复重试；如实显示原因
                    V.localAudioWant = false;
                    vcToast(audioFailText() + (m.message ? '：' + m.message : ''), 'error');
                }
            } else {
                V.localAudio = false;
                if (m.ok === false) {
                    V.localAudioWant = false;
                    if (m.message) vcToast(audioFailText() + '：' + m.message, 'error');
                }
            }
            // 回执期间用户又切了前后台：按最新意图补发
            if (V.localAudioWant !== V.localAudio) requestLocalPlayback(V.localAudioWant);
            return;
        }

        if (t === 'session.created') {
            if (V.connectTimer) { clearTimeout(V.connectTimer); V.connectTimer = null; }
            V.connecting = false;
            V.active = true;
            V.finished = false;
            V.startedAt = Date.now();
            startTimer();
            // 通话音频固定由前端播放，不再切到 Termux 后端播放器。
            // 强制发一次 remote：后端若残留 local 播放器状态，会把
            // output_audio.delta 全吞到本机播放而不转发浏览器，表现为
            // 字幕正常、前端完全没声音。
            requestLocalPlayback(false, true);
            setCenterStatus(tr('connected'));
            setCallStatusUi('listening');
            if (V.camOn && !V.camTimer) startFrameTimer();
            setTimeout(function () { if (V.active) setCenterStatus(''); }, 1600);
            return;
        }
        if (t === 'session.closed') {
            if (V.active) finishCall('server', tr('endedRemote'));
            return;
        }
        if (t === 'response.created') {
            // 用户最终转写有可能比 response.created 更晚到，不能提前丢掉用户
            // 气泡引用；只把光标收掉，等 completed 到达后就地替换成最终文本。
            if (V.liveUserTurn) {
                V.liveUserTurn.live = false;
                renderSubs();
            }
            // 上一轮豆包若因网络/取消没有收到 done，先把残留的实时气泡收口。
            if (V.liveAiTurn) closeLiveTurn('liveAiTurn');
            V.audioText = '';
            V.audioFinal = '';
            V.audioTextSeen = false;
            V.textFinal = '';
            V.curText = '';
            V.respAt = Date.now();
            V.dropAll = false;
            resetHold();
            // ★ 防抢答：服务端只按静音时长判停，读到长句/唱歌的句中停顿时
            //   会提前开新一轮。这里用本地麦克风能量做二次确认：
            //   ① 触发瞬间用户还在说 → 压住音频观察 320ms，仍在说就取消；
            //   ② 刚取消过还在冷却期 → 直接取消，不用再观察。
            var freshVoice = V.micOn && (Date.now() - (V.voiceAt || 0)) <= VOICE_FRESH_MS;
            var again = (Date.now() < V.guardUntil) && freshVoice;
            if (again) {
                V.speaking = false;
                dropCurrentResponse();
                return;
            }
            if (freshVoice) {
                startHold();
                return;
            }
            V.speaking = true;
            setCallStatusUi('speaking');
            return;
        }
        // ★ 以「实际播报的音频字幕」为准：实时模型的文本流和语音内容可能
        //   有细微差异；优先用 response.output_audio_transcript，确保气泡
        //   与用户听到的语音一致。没有该事件时才回退 output_text。
        if (t === 'response.output_audio_transcript.delta' || t === 'response.audio_transcript.delta') {
            var atd = (typeof m.delta === 'string') ? m.delta : ((typeof m.text === 'string') ? m.text : '');
            if (atd) {
                V.audioTextSeen = true;
                // 语音字幕与用户转写一样，部分服务端会发累计全文而不是增量。
                V.audioText = mergeTranscript(V.audioText, atd);
                // 观察窗/作废期内先不上屏，避免“刚显示一句又消失”
                if (!V.dropAll && !V.holdTimer) showLiveAssistant(V.audioText);
            }
            return;
        }
        if (t === 'response.output_audio_transcript.done' || t === 'response.audio_transcript.done') {
            var atFinal = String(m.transcript || m.text || '');
            V.audioFinal = mergeTranscript(V.audioText, atFinal);
            V.audioText = '';
            if (V.audioFinal) {
                V.audioTextSeen = true;
                if (!V.dropAll && !V.holdTimer) showLiveAssistant(V.audioFinal);
            }
            return;
        }
        if (t === 'response.output_text.delta' || t === 'response.text.delta') {
            var dl = (typeof m.delta === 'string') ? m.delta : ((typeof m.text === 'string') ? m.text : '');
            if (dl) {
                V.curText = mergeTranscript(V.curText, dl);
                // 有真实语音字幕时以语音字幕为准，文本流仅作兜底保存；
                // 没有语音字幕时，文本流也必须实时上屏，不能等 done。
                if (!V.audioTextSeen && !V.dropAll && !V.holdTimer) showLiveAssistant(V.curText);
            }
            return;
        }
        if (t === 'response.output_text.done' || t === 'response.text.done') {
            V.textFinal = mergeTranscript(V.curText, String(m.text || ''));
            V.curText = '';
            if (!V.audioTextSeen && V.textFinal && !V.dropAll && !V.holdTimer) showLiveAssistant(V.textFinal);
            return;
        }
        if (t === 'response.output_audio.started' || t === 'response.audio.started') {
            if (V.dropAll) return;
            if (V.holdTimer) return;   // 观察窗内先不宣布播报
            V.speaking = true;
            setCallStatusUi('speaking');
            return;
        }
        if (t === 'response.output_audio.delta' || t === 'response.audio.delta') {
            var a = m.delta || m.audio || '';
            if (!a) return;
            if (V.dropAll) return;          // 已判抢答：本轮残留音频全部丢弃
            V.gotAudio = true;
            if (V.holdTimer) { pushHold(a, m.rate, m.bits); return; }  // 观察窗内先压住
            playPcm(a, m.rate, m.bits);
            return;
        }
        if (t === 'response.output_audio.done' || t === 'response.audio.done') {
            return;
        }
        if (t === 'response.done') {
            // 极短回复可能在观察窗内就结束了：先 resolve，再照常收口。
            if (V.holdTimer) resolveHold();
            V.speaking = false;
            var dropped = !!V.dropAll;
            // 优先实际播报的语音字幕；语音字幕为空时才回退文本流。
            var spoken = String(V.audioFinal || V.audioText || '').trim();
            if (!spoken) spoken = String(V.textFinal || V.curText || '').trim();
            if (!spoken && V.liveAiTurn) spoken = String(V.liveAiTurn.text || '').trim();
            if (!dropped) {
                if (spoken) {
                    if (V.liveAiTurn) finalizeLiveTurn('liveAiTurn', spoken);
                    else addTurn('assistant', spoken);
                } else {
                    closeLiveTurn('liveAiTurn');
                }
            } else {
                closeLiveTurn('liveAiTurn');
            }
            V.dropAll = false;
            V.audioText = '';
            V.audioFinal = '';
            V.audioTextSeen = false;
            V.textFinal = '';
            V.curText = '';
            setCallStatusUi('listening');
            setCenterStatus('');
            return;
        }
        if (t === 'response.canceled') {
            V.speaking = false;
            V.dropAll = false;
            resetHold();
            // 被打断时保留豆包已经说出口的部分；用户这边的转写仍在继续，
            // 不能在这里提前收口，否则下一段 delta 会新建出第二个用户气泡。
            if (V.liveAiTurn) {
                closeLiveTurn('liveAiTurn', V.liveAiTurn.text);
            }
            V.curText = '';
            V.audioText = '';
            V.audioFinal = '';
            V.audioTextSeen = false;
            V.textFinal = '';
            stopPlayback();
            setCallStatusUi('listening');
            setCenterStatus('');
            return;
        }
        if (t === 'conversation.item.input_audio_transcription.started') {
            // 新一句开始：上一句只撤掉流式光标，保留气泡引用，
            // 迟到的 completed 仍能就地更新上一句，而不是在末尾再追加一条。
            if (V.liveUserTurn) {
                V.liveUserTurn.live = false;
                renderSubs();
            }
            V.curUserText = '';
            V.lastUserFinal = '';
            V.lastUserDelta = '';
            V.userDeltaCumulative = false;
            V.userItemId = '';
            V.userStarted = true;
            V.userOpen = false;
            setCenterStatus('');
            return;
        }
        if (t === 'conversation.item.input_audio_transcription.delta') {
            // ★ 2026-11-24 终极修复：Seed-Realtime 的 delta 是「当前整句快照」，
            //   不是可以无限拼接的增量。官方 Web Demo 对 delta 也是直接覆盖
            //   （setQuestion(extractEventText(event))），从不累加。
            //   旧实现把快照当增量拼接，ASR 中途修正/回退时就会滚出
            //   “你就是就是语音就是语音识别…”这种巨型重复文本。
            //   这里改为始终采用服务端最新快照；最终以 completed 的整句为准。
            var ud = (typeof m.delta === 'string') ? m.delta : '';
            if (ud) {
                V.lastUserDelta = ud;
                V.curUserText = ud;
                V.userDeltaCumulative = true;
                // 用户还在说话时就把最新快照放进字幕气泡。
                showLiveUser(V.curUserText, m.item_id || m.itemId || '');
            }
            return;
        }
        if (t === 'conversation.item.input_audio_transcription.completed') {
            // 最终字幕优先取服务端 completed 的整句字段：
            //   · 官方 Web Demo 的取值顺序是 text → delta → transcript → content；
            //   · 不同网关/版本字段名不一致，这里全部兼容；
            //   · 绝不能拿本地拼接结果当最终文本，否则就会把重复快照落库。
            var ut = asrFinalText(m);
            if (!ut) ut = V.lastUserDelta || V.curUserText;
            V.curUserText = '';
            ut = collapseRepeatedTranscript(String(ut || '').replace(/\r/g, '').trim());
            if (ut) {
                var kFinal = transcriptKey(ut);
                var kLast = transcriptKey(V.lastUserFinal);
                var iid = m.item_id || m.itemId || '';
                var target = iid ? findUserTurnByItem(iid) : null;
                if (!target) target = V.liveUserTurn;
                if (target) {
                    // 就地把同一句的流式气泡替换成最终 transcript。
                    // 即使 completed 比 response.created / response.done 晚到，
                    // 也只更新原来那一条，绝不能在豆包回答后再追加一条。
                    target.text = ut.length > 2000 ? ut.slice(0, 2000) : ut;
                    target.at = Date.now();
                    target.live = false;
                    if (iid) target.itemId = iid;
                    renderSubs();
                } else {
                    var prevUser = lastUserTurn();
                    if (kLast && kFinal && kFinal.indexOf(kLast) >= 0 && prevUser) {
                        // 同一句话的多个 completed 事件兜底：更新最后一条用户气泡。
                        prevUser.text = ut.length > 2000 ? ut.slice(0, 2000) : ut;
                        prevUser.at = Date.now();
                        prevUser.live = false;
                        renderSubs();
                    } else {
                        addTurn('user', ut);
                    }
                }
                V.lastUserFinal = ut;
            }
            V.userStarted = false;
            V.userOpen = false;
            return;
        }
        if (t === 'conversation.item.input_audio_transcription.failed') {
            if (V.liveUserTurn) {
                V.liveUserTurn.live = false;
                renderSubs();
            }
            V.userStarted = false;
            V.userOpen = false;
            setCenterStatus('');
            return;
        }
        if (t === 'error') {
            var msg = m.message || (m.error && (m.error.message || m.error)) || tr('network');
            vcToast(callErr(msg), 'error');
            return;
        }
    }

    function setCenterStatus(txt) {
        var el = $('dscVcCenterStatus');
        if (!el) return;
        el.textContent = txt || '';
        el.classList.toggle('show', !!txt && !V.speaking);
    }

    function setCallStatusUi(state) {
        var el = $('dscVcCenterStatus');
        if (!el) return;
        if (state === 'speaking') {
            el.classList.add('show');
            el.textContent = tr('speaking');
        } else if (state === 'listening') {
            el.classList.remove('show');
            el.textContent = '';
        }
    }

    // 语音转写归一化：去掉空格/标点后再比较，用来识别「累计式转写」。
    // 只用于显示去重，不改动任何音频或计费逻辑。
    function transcriptKey(s) {
        return String(s || '').toLowerCase()
            .replace(/[\s，,。.？?！!、；;：:…·\-—~～'"“”‘’（）()\[\]【】]/g, '');
    }

    // 合并流式转写：服务端可能发增量，也可能发累计全文；两种都兼容。
    function mergeTranscript(prev, incoming) {
        prev = String(prev || '').replace(/\r/g, '');
        incoming = String(incoming || '').replace(/\r/g, '');
        if (!incoming) return prev;
        if (!prev) return incoming;
        var a = transcriptKey(prev);
        var b = transcriptKey(incoming);
        if (b && a && b.indexOf(a) >= 0) return incoming; // 累计全文
        if (b && a && b === a) return incoming.length > prev.length ? incoming : prev;
        return prev + incoming;
    }

    // completed 事件的整句字段兼容：优先 transcript（协议标准字段），
    // 再兼容 text / delta / content / item 嵌套；官方 Web Demo 在 transcript
    // 缺失时也是按 text→delta→content 取。
    function asrFinalText(m) {
        var vals = [
            m && m.transcript,
            m && m.text,
            m && m.delta,
            m && m.content
        ];
        var item = m && m.item;
        if (item) {
            vals.push(item.transcript, item.text, item.content);
        }
        for (var i = 0; i < vals.length; i++) {
            if (typeof vals[i] === 'string' && vals[i].trim()) return vals[i];
        }
        return '';
    }

    // 同一套标点归一化：只用于比较重复片段，不改写原始文本。
    function isTranscriptNoise(ch) {
        return /[\s，,。.？?！!、；;：:…·\-—~～'"“”‘’（）()\[\]【】]/.test(ch);
    }

    // ★ 兜底清洗：把「同一句被反复拼接」的转写收回成最后一遍完整句。
    //
    // 背景：Seed-Realtime 的 ASR 在修正中途结果时，completed 偶尔会把
    // 多个累计快照连成一整段，落库后就是截图里那种“你就是就是语音就是…”
    // 的巨型重复。这里在归一化（去空格/标点）后的字符串上找「最长且出现
    // 过至少两次的后缀」，只保留最后一遍。正常句子没有这种长后缀重复时
    // 原样返回，不做任何改写。
    function collapseRepeatedTranscript(text) {
        var s = String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim();
        if (s.length < 32) return s;

        var key = '';
        var map = [];
        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i);
            if (isTranscriptNoise(ch)) continue;
            key += ch.toLowerCase();
            map.push(i);
        }
        if (key.length < 32) return s;

        var maxLen = key.length - 8;
        for (var len = maxLen; len >= 18; len--) {
            var suffix = key.slice(key.length - len);
            var before = key.lastIndexOf(suffix, key.length - len - 1);
            if (before < 0) continue;
            // 只接受与最后一遍不重叠的早期出现，避免把句尾小循环误判。
            if (before + len > key.length - len) continue;
            var count = 0;
            var at = key.indexOf(suffix);
            while (at >= 0) { count++; at = key.indexOf(suffix, at + 1); }
            if (count < 2) continue;
            var rawStart = map[key.length - len];
            if (typeof rawStart !== 'number') return s;
            return s.slice(rawStart).trim();
        }
        return s;
    }

    function scheduleRenderSubs() {
        if (V.subsTimer) return;
        V.subsTimer = setTimeout(function () {
            V.subsTimer = null;
            renderSubs();
        }, 36);
    }

    function ensureLiveTurn(role, itemId) {
        var key = role === 'user' ? 'liveUserTurn' : 'liveAiTurn';
        var t = V[key];
        if (t && V.turns.indexOf(t) >= 0) return t;
        t = {
            at: Date.now(),
            role: role === 'user' ? 'user' : 'assistant',
            text: '',
            seq: ++V.seq,
            lang: curLang(),
            itemId: itemId || '',
            live: true
        };
        V.turns.push(t);
        V[key] = t;
        return t;
    }

    function findUserTurnByItem(itemId) {
        if (!itemId) return null;
        for (var i = V.turns.length - 1; i >= 0; i--) {
            var t = V.turns[i];
            if (t.role === 'user' && t.itemId === itemId) return t;
        }
        return null;
    }

    function lastUserTurn() {
        for (var i = V.turns.length - 1; i >= 0; i--) {
            if (V.turns[i].role === 'user') return V.turns[i];
        }
        return null;
    }

    function applyLiveText(t, text) {
        text = String(text || '').replace(/\r/g, '').trim();
        if (!t || !text) return;
        t.text = text.length > 2000 ? text.slice(0, 2000) : text;
        t.live = true;
        scheduleRenderSubs();
        // 字幕 DOM 渲染有 36ms 合并；PiP 是独立 canvas，必须同步跟上
        // 流式 delta，否则用户会看到豆包整轮说完才出现。
        refreshVideoPipSoon();
    }

    function showLiveUser(text, itemId) {
        var cur = V.liveUserTurn;
        var forceNew = false;
        if (cur) {
            if (itemId && cur.itemId && cur.itemId !== itemId) forceNew = true;
            if (V.userStarted) forceNew = true;
            else if (!V.userOpen && !cur.live) {
                // 没有 started 事件时，用文本包含关系兜底区分“新一句”和
                // “同一句迟到的累计 delta”。
                var a = transcriptKey(cur.text);
                var b = transcriptKey(text);
                if (a && b && !(b.indexOf(a) >= 0 || a.indexOf(b) >= 0)) forceNew = true;
            }
            if (forceNew) {
                cur.live = false;
                V.liveUserTurn = null;
            }
        }
        V.userStarted = false;
        V.userOpen = true;
        if (itemId) V.userItemId = itemId;
        var t = ensureLiveTurn('user', itemId || V.userItemId);
        applyLiveText(t, text);
    }

    function showLiveAssistant(text) {
        var t = ensureLiveTurn('assistant');
        applyLiveText(t, text);
    }

    function finalizeLiveTurn(key, text) {
        var t = V[key];
        if (!t) {
            if (text) addTurn(key === 'liveUserTurn' ? 'user' : 'assistant', text);
            return;
        }
        if (text) {
            text = String(text || '').replace(/\r/g, '').trim();
            if (text) t.text = text.length > 2000 ? text.slice(0, 2000) : text;
        }
        t.live = false;
        V[key] = null;
        if (t.role === 'assistant') V.lastAssistantText = t.text;
        if (!String(t.text || '').trim()) {
            var i = V.turns.indexOf(t);
            if (i >= 0) V.turns.splice(i, 1);
        }
        renderSubs();
    }

    function closeLiveTurn(key, text) {
        var t = V[key];
        if (!t) return;
        if (text) {
            text = String(text || '').replace(/\r/g, '').trim();
            if (text) t.text = text.length > 2000 ? text.slice(0, 2000) : text;
        }
        // 通话结束时 completed 可能还没到；这里对未收口的用户转写再洗一次，
        // 保证界面与落库都不会留下累计快照滚出来的重复文本。
        if (t.role === 'user') t.text = collapseRepeatedTranscript(t.text);
        t.live = false;
        V[key] = null;
        if (t.role === 'assistant' && t.text) V.lastAssistantText = t.text;
        if (t.role === 'user' && t.text) V.lastUserFinal = t.text;
        if (!String(t.text || '').trim()) {
            var i = V.turns.indexOf(t);
            if (i >= 0) V.turns.splice(i, 1);
        }
        renderSubs();
    }

    function flushLiveTurns() {
        closeLiveTurn('liveUserTurn');
        closeLiveTurn('liveAiTurn');
        if (V.subsTimer) { clearTimeout(V.subsTimer); V.subsTimer = null; }
    }

    function addTurn(role, text) {
        text = String(text || '').trim();
        if (!text) return;
        if (role === 'assistant' && text === V.lastAssistantText) return;
        var prev = V.turns.length ? V.turns[V.turns.length - 1] : null;
        if (prev && prev.role === (role === 'user' ? 'user' : 'assistant') && prev.text === text) return;
        if (role === 'assistant') V.lastAssistantText = text;
        V.turns.push({
            at: Date.now(),
            role: role === 'user' ? 'user' : 'assistant',
            text: text.length > 2000 ? text.slice(0, 2000) : text,
            seq: ++V.seq,
            lang: curLang()
        });
        renderSubs();
    }

    function subDisplayText(t) {
        var text = String((t && t.text) || '');
        // 豆包实时字幕经常是一整段没有换行；在句末标点后插入视觉分段，
        // 让“已分片”的句子一眼可读，同时不改变落库原文。
        if (t && t.role === 'assistant') {
            text = text.replace(/([。！？!?])(?=[^\n])/g, '$1\n');
        }
        return text;
    }

    function makeSubRow(t) {
        var row = document.createElement('div');
        row.className = 'dsc-vc-sub ' + (t.role === 'user' ? 'me' : 'ai') + (t.live ? ' live' : '');
        row.setAttribute('data-seq', String(t.seq));
        var who = document.createElement('span');
        who.className = 'who';
        who.textContent = t.role === 'user' ? (V.userName || tr('you')) : tr('doubao');
        var txt = document.createElement('span');
        txt.className = 'txt';
        // 豆包回复无论多长都直接完整渲染，不再折叠，也不创建“展开/收起”按钮。
        txt.textContent = subDisplayText(t);
        row.appendChild(who);
        row.appendChild(txt);
        return row;
    }

    function renderSubs() {
        var box = $('dscVcSubs');
        if (!box) return;
        // 只保留最近 3 条；长消息完整保留，由外层容器滚动，避免整屏被聊天记录占满。
        var recent = V.turns.slice(-3);
        var old = {};
        for (var i = 0; i < box.children.length; i++) {
            var r = box.children[i];
            old[r.getAttribute('data-seq')] = r;
        }
        var keep = [];
        recent.forEach(function (t) {
            var row = old[String(t.seq)];
            if (!row) row = makeSubRow(t);
            row.classList.toggle('me', t.role === 'user');
            row.classList.toggle('ai', t.role !== 'user');
            row.classList.toggle('live', !!t.live);
            var who = row.querySelector('.who');
            var whoText = t.role === 'user' ? (V.userName || tr('you')) : tr('doubao');
            if (who && who.textContent !== whoText) who.textContent = whoText;
            var txt = row.querySelector('.txt');
            // 不再截掉开头 180 字：那会让消息看起来从半句话开始。
            var shown = subDisplayText(t);
            if (txt) {
                if (txt.textContent !== shown) txt.textContent = shown;
                // 完整内容保留在气泡中，不再截断/省略；外层容器会自动滚到最新。
                if (t.live) txt.scrollTop = txt.scrollHeight;
            }
            keep.push(row);
        });
        // 删除过期行；复用节点可避免流式更新时整行反复销毁。
        for (var j = box.children.length - 1; j >= 0; j--) {
            var child = box.children[j];
            if (keep.indexOf(child) < 0) box.removeChild(child);
        }
        keep.forEach(function (row) { box.appendChild(row); });
        var hasLive = false;
        for (var k = 0; k < recent.length; k++) if (recent[k].live) { hasLive = true; break; }
        box.classList.toggle('has-live', hasLive);
        box.scrollTop = box.scrollHeight;
        refreshVideoPipSoon();
    }

    // ------------------------------------------------------------
    // 通话控制
    // ------------------------------------------------------------
    function setMic(on) {
        V.micOn = !!on;
        sendWs({
            type: on ? 'input_audio_unmute.commit' : 'input_audio_mute.commit',
            event_id: newId()
        });
        try {
            if (V.micStream) V.micStream.getAudioTracks().forEach(function (t) { t.enabled = V.micOn; });
        } catch (e) {}
        updateMicUi();
        if (!on) setCenterStatus(tr('muted'));
        else setCenterStatus('');
    }

    function updateMicUi() {
        var b = $('dscVcMuteBtn');
        if (!b) return;
        b.classList.toggle('off', !V.micOn);
        var lbl = b.querySelector('.lbl');
        if (lbl) lbl.textContent = V.micOn ? tr('mic') : tr('unmute');
        var ico = b.querySelector('.ico');
        if (ico) ico.textContent = V.micOn ? '🎙️' : '🔇';
    }

    function interrupt() {
        if (!V.active) return;
        V.speaking = false;
        V.curText = '';
        resetHold();
        V.dropAll = true;
        stopPlayback();
        V.pend = [];
        V.skipFrames = 10;
        sendWs({ type: 'response.cancel', event_id: newId() });
        setCallStatusUi('listening');
        setCenterStatus('');
    }

    function startTimer() {
        if (V.timer) clearInterval(V.timer);
        updateMeter();
        V.timer = setInterval(updateMeter, 1000);
    }

    function updateMeter() {
        if (!V.startedAt) return;
        var sec = Math.max(0, Math.floor((Date.now() - V.startedAt) / 1000));
        var prevSec = V.durationSec || 0;
        var delta = Math.max(0, sec - prevSec);
        // ★ 按当前实际媒体形态分段累计：屏幕共享 > 摄像头 > 纯音频。
        //   屏幕共享按业务定价 0.40 元/分钟；中途切换只影响之后的秒数，
        //   分段累计可避免中途开关摄像头/共享导致整段通话被反向重算。
        var rate = V.sharing ? RATE_SCREEN : (V.camOn ? RATE_VIDEO : RATE_VOICE);
        if (V.sharing) V.shareSec = (V.shareSec || 0) + delta;
        V.costYuan = (V.costYuan || 0) + delta * rate / 60;
        V.durationSec = sec;
        // 旧记录字段仍是整数分（不改余额/历史存储语义），展示用更精确的元。
        V.costFen = Math.round(V.costYuan * 100);
        var tm = $('dscVcTime');
        var cm = $('dscVcCost');
        if (tm) tm.textContent = fmtDuration(sec);
        if (cm) cm.textContent = '¥' + V.costYuan.toFixed(2);
    }

    function fmtDuration(sec) {
        var h = Math.floor(sec / 3600);
        var m = Math.floor((sec % 3600) / 60);
        var s = sec % 60;
        function p(n) { return n < 10 ? '0' + n : '' + n; }
        return (h > 0 ? p(h) + ':' : '') + p(m) + ':' + p(s);
    }

    // ------------------------------------------------------------
    // 结束 / 保存
    // ------------------------------------------------------------
    async function finishCall(reason, message) {
        if (V.finished) return;
        V.finished = true;
        if (V.connectTimer) { clearTimeout(V.connectTimer); V.connectTimer = null; }
        V.active = false;
        V.connecting = false;
        if (V.timer) { clearInterval(V.timer); V.timer = null; }
        updateMeter();

        try {
            if (V.ws && V.ws.readyState === 1) {
                sendWs({ type: 'session.close', event_id: newId() });
            }
        } catch (e) {}
        try { if (V.ws) V.ws.close(1000, 'client close'); } catch (e) {}
        V.ws = null;
        resetHold();
        stopPlayback(false);
        stopMicWatchdog();
        releaseWakeLock();
        cleanupAudio();
        stopScreenShare(false);
        setTorch(false);
        stopCamera();
        // 挂断时收口最后一个流式气泡，避免空行写入通话记录。
        flushLiveTurns();

        var payload = buildSavePayload();
        if (payload) {
            try { await savePayload(payload); } catch (e) { vcToast(tr('saveFail', e && e.message ? e.message : e), 'error'); }
        }
        closeOverlay();
        if (message) vcToast(message, reason === 'remote' || reason === 'server' ? 'error' : 'info');
        resetStateForCall();
    }

    function buildSavePayload() {
        if (!V.turns.length) return null;
        var lines = V.turns.map(function (t) {
            var text = String(t.text || '');
            // 落库前对用户转写做最后一道去重；豆包回复不走这个清洗。
            if (t.role === 'user') text = collapseRepeatedTranscript(text);
            text = text.replace(/\|/g, '｜').replace(/\r?\n/g, ' ').trim();
            return [t.at, t.role, text, t.seq, t.lang || curLang()].join('|') + '|';
        });
        return {
            lines: lines,
            durationSec: Math.max(1, V.durationSec),
            costFen: V.costFen,
            mode: 'video',
            voice: V.voice
        };
    }

    function savePayload(payload) {
        if (V.savePromise) return V.savePromise;
        V.savePromise = fetch('/api/doubao/realtime-video/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify(payload)
        }).then(function (r) {
            return r.json().then(function (d) {
                if (!r.ok || !d || !d.ok) throw new Error((d && (d.error || d.message)) || ('HTTP ' + r.status));
                return d;
            });
        }).then(function (d) {
            V.savePromise = null;
            vcToast(tr('saved'), 'success');
            return d;
        }).catch(function (e) {
            V.savePromise = null;
            throw e;
        });
        return V.savePromise;
    }

    function saveBeacon() {
        var payload = buildSavePayload();
        if (!payload) return;
        try {
            var blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
            navigator.sendBeacon('/api/doubao/realtime-video/save', blob);
        } catch (e) {}
    }

    // ------------------------------------------------------------
    // 历史记录（只读 + 单删/批量删/清空）
    // ------------------------------------------------------------
    function openHistory() {
        V.histDetail = null;
        V.histSelected = {};
        V.histOpen = true;
        var sheet = $('dscVcHistSheet');
        if (sheet) sheet.classList.add('show');
        loadHistory();
    }

    function closeHistory() {
        V.histOpen = false;
        var sheet = $('dscVcHistSheet');
        if (sheet) sheet.classList.remove('show');
    }

    function loadHistory() {
        var list = $('dscVcHistList');
        if (list) list.innerHTML = '<div class="dsc-vc-histempty">' + tr('loading') + '</div>';
        fetch('/api/doubao/realtime-video/list', { credentials: 'same-origin', cache: 'no-store' })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                V.histRecords = (d && d.records) || [];
                V.histSelected = {};
                renderHistory();
            })
            .catch(function (e) {
                if (list) list.innerHTML = '<div class="dsc-vc-histempty">' + tr('network') + '</div>';
            });
    }

    function renderHistory() {
        var list = $('dscVcHistList');
        if (!list) return;
        list.innerHTML = '';
        var title = $('dscVcHistTitle');
        if (title) title.textContent = V.histDetail ? tr('detail') : tr('history');
        var sub = $('dscVcHistSub');
        if (sub) sub.textContent = V.histDetail ? tr('readonly') : tr('historySub');
        var bar = $('dscVcHistBar');
        if (bar) bar.style.display = V.histDetail ? 'none' : '';
        var foot = $('dscVcHistCount');
        if (foot) foot.textContent = V.histDetail ? '' : (V.histRecords.length + ' · ' + tr('selected', Object.keys(V.histSelected).length));

        if (V.histDetail) {
            renderDetail(list, V.histDetail);
            return;
        }
        if (!V.histRecords.length) {
            var empty = document.createElement('div');
            empty.className = 'dsc-vc-histempty';
            empty.textContent = tr('noHistory');
            list.appendChild(empty);
            return;
        }
        V.histRecords.forEach(function (r) {
            var row = document.createElement('div');
            row.className = 'dsc-vc-histrow';
            var cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !!V.histSelected[r.name];
            cb.addEventListener('change', function () {
                if (cb.checked) V.histSelected[r.name] = true;
                else delete V.histSelected[r.name];
                if (foot) foot.textContent = V.histRecords.length + ' · ' + tr('selected', Object.keys(V.histSelected).length);
            });
            var main = document.createElement('button');
            main.type = 'button';
            main.className = 'dsc-vc-histmain';
            var pv = document.createElement('div');
            pv.className = 'pv';
            pv.textContent = r.preview || tr('noRecords');
            var meta = document.createElement('div');
            meta.className = 'meta';
            var date = r.mtime ? new Date(r.mtime).toLocaleString() : '';
            meta.textContent = date + ' · ' + fmtDuration(r.durationSec || 0) +
                ' · ¥' + ((r.costFen || 0) / 100).toFixed(2) + ' · ' + (r.lineCount || 0);
            main.appendChild(pv);
            main.appendChild(meta);
            main.addEventListener('click', function () {
                V.histDetail = r;
                renderHistory();
            });
            var del = document.createElement('button');
            del.type = 'button';
            del.className = 'dsc-vc-histdel';
            del.textContent = tr('delete');
            del.addEventListener('click', function (e) {
                e.stopPropagation();
                deleteOne(r.name);
            });
            row.appendChild(cb);
            row.appendChild(main);
            row.appendChild(del);
            list.appendChild(row);
        });
    }

    function renderDetail(list, r) {
        var wrap = document.createElement('div');
        wrap.className = 'dsc-vc-histdetail';
        var back = document.createElement('button');
        back.type = 'button';
        back.className = 'dsc-vc-detailback';
        back.textContent = '‹ ' + tr('back');
        back.addEventListener('click', function () {
            V.histDetail = null;
            renderHistory();
        });
        wrap.appendChild(back);
        var meta = document.createElement('div');
        meta.className = 'dsc-vc-detailmeta';
        meta.textContent = (r.mtime ? new Date(r.mtime).toLocaleString() : '') +
            ' · ' + fmtDuration(r.durationSec || 0) + ' · ¥' + ((r.costFen || 0) / 100).toFixed(2);
        wrap.appendChild(meta);
        var turns = r.turns || [];
        if (!turns.length) {
            var empty = document.createElement('div');
            empty.className = 'dsc-vc-histempty';
            empty.textContent = tr('noRecords');
            wrap.appendChild(empty);
        }
        turns.forEach(function (t) {
            var line = document.createElement('div');
            line.className = 'dsc-vc-detailline ' + (t.role === 'user' ? 'me' : 'ai');
            var who = document.createElement('span');
            who.className = 'who';
            who.textContent = t.role === 'user' ? (V.userName || tr('you')) : tr('doubao');
            var tx = document.createElement('span');
            tx.className = 'txt';
            tx.textContent = t.role === 'user'
                ? collapseRepeatedTranscript(t.text || '')
                : (t.text || '');
            line.appendChild(who);
            line.appendChild(tx);
            wrap.appendChild(line);
        });
        list.appendChild(wrap);
    }

    function deleteOne(name) {
        if (!name) return;
        if (!window.confirm(tr('confirmDelete', 1))) return;
        fetch('/api/doubao/realtime-video/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ names: [name] })
        }).then(function (r) { return r.json(); }).then(function (d) {
            vcToast(tr('deleted', (d && d.removed) || 0), 'success');
            loadHistory();
        }).catch(function () { vcToast(tr('network'), 'error'); });
    }

    function deleteSelected() {
        var names = Object.keys(V.histSelected);
        if (!names.length) return;
        if (!window.confirm(tr('confirmDelete', names.length))) return;
        fetch('/api/doubao/realtime-video/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ names: names })
        }).then(function (r) { return r.json(); }).then(function (d) {
            vcToast(tr('deleted', (d && d.removed) || 0), 'success');
            loadHistory();
        }).catch(function (e) { vcToast(tr('network'), 'error'); });
    }

    function clearAllHistory() {
        if (!V.histRecords.length) return;
        if (!window.confirm(tr('confirmClear'))) return;
        fetch('/api/doubao/realtime-video/clear', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: '{}'
        }).then(function (r) { return r.json(); }).then(function (d) {
            vcToast(tr('cleared', (d && d.removed) || 0), 'success');
            V.histSelected = {};
            loadHistory();
        }).catch(function (e) { vcToast(tr('network'), 'error'); });
    }

    function selectAllHistory() {
        var all = Object.keys(V.histSelected).length !== V.histRecords.length;
        V.histSelected = {};
        if (all) V.histRecords.forEach(function (r) { V.histSelected[r.name] = true; });
        renderHistory();
    }

    // ------------------------------------------------------------
    // Toast / 视口 / 事件
    // ------------------------------------------------------------
    function vcToast(msg, type) {
        var el = $('dscVcToast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'dscVcToast';
            el.className = 'dsc-vc-toast';
            document.body.appendChild(el);
        }
        var full = String(msg == null ? '' : msg).replace(/\s+/g, ' ').trim();
        if (type === 'error' && window.dscLocalizeError) full = window.dscLocalizeError(full);
        // Toast 只展示一行化解法：超长 ffmpeg stderr 不能铺满整屏。
        el.textContent = full.length > 360 ? full.slice(0, 360) + '…' : full;
        el.title = full;
        el.className = 'dsc-vc-toast show ' + (type || 'info');
        clearTimeout(el._t);
        el._t = setTimeout(function () { el.className = 'dsc-vc-toast'; }, 2600);
    }

    function adjustViewport() {
        var ov = $('dscVideoCallOverlay');
        if (!ov) return;
        var vv = window.visualViewport;
        if (vv && V.open) {
            ov.style.height = vv.height + 'px';
            ov.style.top = vv.offsetTop + 'px';
        } else {
            ov.style.height = '';
            ov.style.top = '';
        }
    }

    function bindViewport() {
        if (!window.visualViewport) return;
        window.visualViewport.addEventListener('resize', adjustViewport);
        window.visualViewport.addEventListener('scroll', adjustViewport);
        adjustViewport();
    }

    function unbindViewport() {
        if (!window.visualViewport) return;
        window.visualViewport.removeEventListener('resize', adjustViewport);
        window.visualViewport.removeEventListener('scroll', adjustViewport);
        var ov = $('dscVideoCallOverlay');
        if (ov) { ov.style.height = ''; ov.style.top = ''; }
    }

    function bindUi() {
        $('dscVcStartBtn').addEventListener('click', startCall);
        $('dscVcCloseBtn').addEventListener('click', function () {
            if (V.active) finishCall('user', '');
            else closeOverlay();
        });
        $('dscVcBack').addEventListener('click', function () {
            if (V.active) finishCall('user', '');
            else closeOverlay();
        });
        $('dscVcHangBtn').addEventListener('click', function () {
            if (V.active || V.connecting) finishCall('user', '');
            else closeOverlay();
        });
        $('dscVcCamBtn').addEventListener('click', toggleCamera);
        $('dscVcSwitchBtn').addEventListener('click', switchCamera);
        $('dscVcSwitchTop').addEventListener('click', switchCamera);
        $('dscVcMuteBtn').addEventListener('click', function () { setMic(!V.micOn); });
        $('dscVcIntBtn').addEventListener('click', interrupt);
        $('dscVcTorchBtn').addEventListener('click', function () { toggleTorch(); });
        $('dscVcShareBtn').addEventListener('pointerdown', prewarmScreenPipOnPointerDown);
        $('dscVcShareBtn').addEventListener('pointercancel', function () { closeAutoScreenPip(); });
        $('dscVcShareBtn').addEventListener('keydown', function (ev) {
            if (ev && !ev.repeat && (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar')) {
                prewarmScreenPipOnPointerDown(ev);
            }
        });
        $('dscVcShareBtn').addEventListener('click', function () { toggleScreenShare(); });
        $('dscVcHistBtn').addEventListener('click', openHistory);
        $('dscVcHistIcon').addEventListener('click', openHistory);
        $('dscVcPipTop').addEventListener('click', toggleVideoPip);
        $('dscVcHistClose').addEventListener('click', closeHistory);
        $('dscVcHistSheet').addEventListener('click', function (e) {
            if (e.target === $('dscVcHistSheet')) closeHistory();
        });
        $('dscVcSelAll').addEventListener('click', selectAllHistory);
        $('dscVcDelSel').addEventListener('click', deleteSelected);
        $('dscVcClearAll').addEventListener('click', clearAllHistory);

        window.addEventListener('pageshow', function () { resumeAudio(); ensureMicAlive(); });
        window.addEventListener('focus', function () { resumeAudio(); ensureMicAlive(); });
        document.addEventListener('resume', function () { resumeAudio(); ensureMicAlive(); });
        document.addEventListener('pointerdown', function () { resolveVideoPlayOut(); }, { once: true });
                document.addEventListener('dsc:langchange', function () {
            applyLang();
            if (V.histOpen) renderHistory();
        });

        document.addEventListener('visibilitychange', function () {
            if (!V.open) return;
            // 切到其他 App/桌面时不能停麦克风、WebSocket 或 AudioContext；
            // 先恢复被系统挂起的上下文，再重新申请 Wake Lock / 检查麦克风轨。
            resumeAudio();
            // 进入原生画中画也会触发 hidden；PiP 里的媒体要连续播放，
            // 此时清空下行队列会把正在说的话硬切掉，表现就是“一卡一卡”。
            // 只有真正离开页面且没有 PiP 时才丢弃积压。
            var pipOn = V.pipOpening || !!V.pipPulse || !!(window.KewePip && window.KewePip.isActive &&
                window.KewePip.isActive('video'));
            if (!pipOn) {
                try {
                    if (V.play && window.KewePcm && window.KewePcm.reset) window.KewePcm.reset(V.play);
                } catch (e1) {}
            }
            if (!document.hidden) {
                requestWakeLock();
            }
            // 后台同样检查麦克风轨：部分 Android WebView 切后台会结束
            // track 或置为 muted，等回前台再补就晚了。
            ensureMicAlive();
            // 通话音频固定由前端播放；切前后台都让后端保持 remote，
            // 避免 Termux 播放器被系统杀死后不断报错。
            requestLocalPlayback(false);
            // 手机屏幕共享由服务端采集并注入上游，切后台不会中断；
            // 这里只关掉下行的预览帧，避免浏览器在后台堆积几十 MB 的 JPEG。
            if (V.adbSharing) {
                if (V.serverSharing) {
                    sendWs({ type: 'screen_share.preview', on: !document.hidden });
                }
                return;
            }
            if (!activeVideoStream()) return;
            if (document.hidden) {
                if (V.camTimer) { clearInterval(V.camTimer); V.camTimer = null; }
            } else {
                var stream = activeVideoStream();
                var tracks = stream ? stream.getVideoTracks() : [];
                var alive = tracks.length > 0 && tracks.every(function (t) { return t.readyState === 'live'; });
                if (!alive) {
                    // 部分手机切后台会直接回收摄像头轨/屏幕轨，必须重新取流，
                    // 不能只重挂旧 srcObject。
                    if (V.sharing) stopScreenShare(true);
                    else tryCamera(V.camFacing || 'environment', true);
                    return;
                }
                var v = $('dscVcVideo');
                if (v && stream) {
                    v.srcObject = stream;
                    try { v.play(); } catch (e) {}
                }
                if (V.active && !V.camTimer) startFrameTimer();
            }
        });

        if (!V.pageHideBound) {
            V.pageHideBound = true;
            window.addEventListener('pagehide', function () {
                if (V.active) saveBeacon();
            });
        }
    }

    window.dscVideoCall = {
        open: open,
        close: function () {
            if (V.active || V.connecting) finishCall('user', '');
            else closeOverlay();
        },
        isActive: function () { return V.active; }
    };
})();
