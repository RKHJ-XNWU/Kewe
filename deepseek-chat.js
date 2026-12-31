// deepseek-chat.js - DeepSeek チャットフロントエンド v8（高速タイピング / ポップアップ可視化 / 5万ラウンドのツールモード）
(function () {
    'use strict';
    // ★ 输出语言默认跟随 UI：由 i18n/ai-prompts.js 提供精确语言规则。
    //   未加载完成时按当前 UI 语言生成最小兜底，绝不把中文写死到其他语言界面。
    function __dscFallbackLangPrompt() {
        var code = 'zh';
        try {
            code = String((window.I18N && I18N.getLang && I18N.getLang()) || 'zh').slice(0, 2);
        } catch (e) { code = 'zh'; }
        var names = {
            ja: 'Japanese (日本語)', zh: 'Simplified Chinese (简体中文)', en: 'English',
            ko: 'Korean (한국어)', ru: 'Russian (русский)', fr: 'French (français)'
        };
        var name = names[code] || names.zh;
        return '【OUTPUT LANGUAGE LOCK · HIGHEST PRIORITY】\n'
            + 'Current UI language: ' + name + '.\n'
            + 'Your entire natural-language answer MUST be written in ' + name + '.\n'
            + 'Do not answer in Chinese unless the user explicitly requests Chinese in this turn.\n'
            + 'Keep code, commands, URLs, paths, API names and quoted tool output unchanged.\n';
    }
    // ★ i18n：優先使用当前 UI 语言的完整输出规则。
    function __dscLangPrompt() {
        try {
            if (window.I18N && typeof window.I18N.aiPrompt === 'function') {
                var p = window.I18N.aiPrompt();
                if (p) return p;
            }
        } catch (e) { }
        return __dscFallbackLangPrompt();
    }
    function __dscJaOnlyMerge(arr) {
        arr = Array.isArray(arr) ? arr.slice() : [];
        arr.unshift(__dscLangPrompt());
        return arr;
    }
    console.log('[DSC] スクリプト読み込み中 v8');

    // ★ 推理等级默认 Lv.999；高级模式下可在 1-999 之间真实拖动并持久化。
    //   推理等级只影响反思轮次 / temperature；最终 max_tokens = min(左上角档位, 模型上限)，
    //   后端 db_limits.dart 持久化并对聊天、续写和模型目录统一执行。
    var FORCED_LEVEL = 999;
    var LEVEL_MAX = 999;
    var DEFAULT_LEVEL = FORCED_LEVEL;
    var ADVANCED_DEFAULT_LEVEL = FORCED_LEVEL;
    // 全站 K = 1000：上下文固定 1024K=1,024,000；输出 64K/128K/256K/384K，默认 384K（十进制 384,000）。
    var DSC_LIMIT_EVOLVING_PREFIX = ['doubao-seed-evolving'];
    var DSC_LIMIT_PRO_ROOT = 'doubao-seed-2-1-pro';
    var DSC_LIMIT_PRO_VERSION = '260915';
    var DSC_LIMIT_LITE_PREFIX = ['doubao-seed-2-1-lite'];
    var DSC_OUTPUT_OPTIONS = [64000, 128000, 256000, 384000];
    var DSC_LIMIT_OUTPUT_TOKENS = 384000;
    var DSC_LIMIT_DOUBAO_21_OUTPUT_TOKENS = 256000;
    var DSC_LIMIT_CTX_TOKENS = 1024000;
    // 旧版本号 → 当前版本号（与后端 dbModelValueAliases 保持一致）
    var DSC_LIMIT_MODEL_ALIAS = {
        'doubao-seed-2-1-pro': 'doubao-seed-2-1-pro-260915',
        'doubao-seed-2-1-pro-260628': 'doubao-seed-2-1-pro-260915',
        'doubao-seed-2-1-lite': 'doubao-seed-2-1-lite-260915'
    };
    function dscCanonicalLimitModel(m) {
        m = String(m || '').trim().toLowerCase();
        return DSC_LIMIT_MODEL_ALIAS[m] || m;
    }
    // 2.1 Pro：只有 260915 版本命中（其它版本号一律不算）
    function dscIsPro260915(m) {
        m = dscCanonicalLimitModel(m);
        if (!m || m.indexOf(DSC_LIMIT_PRO_ROOT) !== 0) return false;
        var rest = m.slice(DSC_LIMIT_PRO_ROOT.length);
        if (!rest) return true;                    // 无版本号 = 当前版本
        if (rest.charAt(0) !== '-') return false;  // 形如 doubao-seed-2-1-proxxx
        rest = rest.slice(1);
        if (!rest) return false;
        return rest.split('-')[0] === DSC_LIMIT_PRO_VERSION;
    }

    function dscClampLevel(v) {
        var n = parseInt(v, 10);
        if (isNaN(n) || n < 1) n = 1;
        if (n > LEVEL_MAX) n = LEVEL_MAX;
        return n;
    }

    function dscTokenLabel(n) {
        n = Number(n) || 0;
        if (n >= 1000 && n % 1000 === 0) return (n / 1000) + 'K';
        return String(n);
    }

    // 全站 K 使用自定义十进制：1K=1000 tokens（输出与上下文一致）。
    function dscOutputTokenLabel(n) {
        n = Number(n) || 0;
        if (n >= 1000 && n % 1000 === 0) return (n / 1000) + 'K';
        return String(n);
    }

    function dscNormalizeOutputLimit(value) {
        var n = Number(value);
        var legacy = { 65536: 64000, 131072: 128000, 262144: 256000, 393216: 384000 };
        n = legacy[n] || n;
        return DSC_OUTPUT_OPTIONS.indexOf(n) >= 0 ? n : 384000;
    }

    // 模型上限（非强制固定值）：角色扮演固定 32K=32,000；
    // 2.0-lite / 2.0-mini 上限 128K=128,000；2.0-turbo / GLM-5.2 / 2.1 系列 / Doubao-Seed-2.2-turbo / Coze-2.2-turbo 上限 256K=256,000。
    // 实际发送 = min(全局档位, 模型上限)，允许低于上限。
    function dscModelOutputCap(m) {
        m = dscCanonicalLimitModel(m);
        if (!m) return DSC_LIMIT_OUTPUT_TOKENS;
        if (m.indexOf('doubao-seed-character') === 0 || m.indexOf('doubao-seed-charter') === 0 ||
            m.indexOf('doubao-charter') === 0 || m.indexOf('charter') >= 0) return 32000;
        if (m.indexOf('doubao-seed-2-0-lite') === 0 || m.indexOf('doubao-seed-2.0-lite') === 0 ||
            m.indexOf('doubao-2-0-lite') === 0 || m.indexOf('doubao-2.0-lite') === 0 ||
            m.indexOf('doubao-lite-2-0') === 0 || m.indexOf('doubao-lite-2.0') === 0) return 128000;
        // 豆包 2.0-mini：上限 128K（十进制 128,000）。
        if (m.indexOf('doubao-seed-2-0-mini') === 0 || m.indexOf('doubao-seed-2.0-mini') === 0 ||
            m.indexOf('doubao-2-0-mini') === 0 || m.indexOf('doubao-2.0-mini') === 0 ||
            m.indexOf('doubao-mini-2-0') === 0 || m.indexOf('doubao-mini-2.0') === 0) {
            return 128000;
        }
        // GLM-5.2：上限 256K（十进制 256,000）。
        if (m.indexOf('glm-5-2') === 0 || m.indexOf('glm-5.2') === 0) {
            return DSC_LIMIT_DOUBAO_21_OUTPUT_TOKENS;
        }
        // 豆包 2.0-turbo：上限 256K（十进制 256,000）。
        if (m.indexOf('doubao-seed-2-0-turbo') === 0 || m.indexOf('doubao-seed-2.0-turbo') === 0 ||
            m.indexOf('doubao-2-0-turbo') === 0 || m.indexOf('doubao-2.0-turbo') === 0) {
            return DSC_LIMIT_DOUBAO_21_OUTPUT_TOKENS;
        }
        // 豆包 2.1 lite / Pro / turbo 与 Evolving：固定 256K（十进制 256,000）。
        if (m.indexOf('doubao-seed-2-1-lite') === 0 || m.indexOf('doubao-seed-2.1-lite') === 0 ||
            m.indexOf('doubao-seed-2-1-pro') === 0 || m.indexOf('doubao-seed-2.1-pro') === 0 ||
            m.indexOf('doubao-seed-2-1-turbo') === 0 || m.indexOf('doubao-seed-2.1-turbo') === 0 ||
            m.indexOf('doubao-seed-evolving') === 0 || m.indexOf('doubao-seed-evo') === 0) {
            return DSC_LIMIT_DOUBAO_21_OUTPUT_TOKENS;
        }
        // Doubao-Seed-2.2-turbo：最大上限 256K（十进制 256,000），允许更低。
        if (m.indexOf('doubao-seed-2-2-turbo') === 0 || m.indexOf('doubao-seed-2.2-turbo') === 0) {
            return DSC_LIMIT_DOUBAO_21_OUTPUT_TOKENS;
        }
        // Coze-2.2-turbo：最大上限 256K（十进制 256,000），允许更低。
        if (m.indexOf('coze-2-2-turbo') === 0 || m.indexOf('coze-2.2-turbo') === 0) {
            return DSC_LIMIT_DOUBAO_21_OUTPUT_TOKENS;
        }
        return DSC_LIMIT_OUTPUT_TOKENS;
    }

    // 控制中心通过此接口同步档位；模型目录、推理弹窗会立即使用新值。
    window.dscSetOutputLimit = function (value) {
        DSC_LIMIT_OUTPUT_TOKENS = dscNormalizeOutputLimit(value);
        try {
            if (typeof state !== 'undefined' && state) updateLevelUI(state.reasoningLevel || FORCED_LEVEL);
        } catch (e) {}
        return DSC_LIMIT_OUTPUT_TOKENS;
    };
    window.dscGetOutputLimit = function () { return DSC_LIMIT_OUTPUT_TOKENS; };
    window.dscOutputOptions = DSC_OUTPUT_OPTIONS.slice();

    // 当前模型的强制上限（全模型共享同一输出档位）
    function dscForcedLimitOfCurrentModel() {
        var m = '';
        try {
            m = (typeof dscDimModel === 'function') ? String(dscDimModel() || '') : '';
        } catch (e0) { m = ''; }
        if (!m) {
            // 兜底：直接问两个维度各自的取值函数，避免维度判定函数尚未就绪
            try { if (window.dscDoubaoModeOn && window.dscDoubaoModeOn() && typeof window.dscDoubaoChatModel === 'function') m = String(window.dscDoubaoChatModel() || ''); } catch (e1) { }
            try { if (!m) m = String((window.dscGetChatModel && window.dscGetChatModel()) || ''); } catch (e2) { }
        }
        m = dscCanonicalLimitModel(m);
        return {
            kind: 'universal',
            model: m || dscUnnamedModel(),
            maxOutput: Math.min(dscModelOutputCap(m), DSC_LIMIT_OUTPUT_TOKENS),
            context: DSC_LIMIT_CTX_TOKENS,
            dynamic: false
        };
    }

    // 「未命名模型」的 6 语言写法（跟随 UI 语言，缺省中文），避免其他语言界面漏出中文
    function dscUnnamedModel() {
        var lang = 'zh';
        try { lang = String((window.I18N && I18N.getLang && I18N.getLang()) || 'zh').slice(0, 2); } catch (e) { lang = 'zh'; }
        var names = {
            zh: '未命名模型',
            ja: '無名モデル',
            en: 'unnamed model',
            ko: '이름 없는 모델',
            ru: 'безымянная модель',
            fr: 'modèle sans nom'
        };
        return names[lang] || names.zh;
    }

    // 推理等级弹窗里的强制声明（6 语言，跟随 UI 语言）
    function dscForcedLimitText(lim) {
        var lang = 'zh';
        try { lang = String((window.I18N && I18N.getLang && I18N.getLang()) || 'zh').slice(0, 2); } catch (e) { lang = 'zh'; }
        var out = dscOutputTokenLabel(lim && lim.maxOutput ? lim.maxOutput : DSC_LIMIT_OUTPUT_TOKENS);
        if (!lim) {
            var free = {
                zh: '尚未识别到当前模型；上限仍按全局档位执行：上下文窗口 1024K、最大输出 ' + out + '。',
                ja: '現在のモデルを識別できませんでしたが、グローバル上限（コンテキスト 1024K ／ 最大出力 ' + out + '）を適用します。',
                en: 'The current model could not be identified; the global caps still apply: context 1024K and maximum output ' + out + '.',
                ko: '현재 모델을 식별하지 못했지만 전역 상한(컨텍스트 1024K / 최대 출력 ' + out + ')이 그대로 적용됩니다.',
                ru: 'Текущая модель не определена, но глобальные ограничения действуют: контекст 1024K, максимальный вывод ' + out + '.',
                fr: "Le modèle courant n'a pas pu être identifié ; les plafonds globaux s'appliquent : contexte 1024K et sortie maximale " + out + '.'
            };
            return free[lang] || free.zh;
        }
        var ctx = dscTokenLabel(lim.context);
        var globalOut = dscOutputTokenLabel(DSC_LIMIT_OUTPUT_TOKENS);
        var map = {
            zh: '上下文窗口 ' + ctx + '（固定）；全局最大输出 ' + globalOut + '。当前模型实际上限 ' + out + '。角色扮演固定 32K；2.0-lite / 2.0-mini 上限 128K；2.0-turbo / GLM-5.2 / 2.1 lite・Pro・turbo・Evolving / Doubao-Seed-2.2-turbo / Coze-2.2-turbo 上限 256K（均为十进制）。特例模型取「所选档位」与「模型上限」的较小值，允许更低；推理等级内的输出设置已忽略。',
            ja: 'コンテキスト ' + ctx + '（固定）。グローバル最大出力 ' + globalOut + '。現在のモデル実際上限 ' + out + '。ロールプレイは 32K 固定、2.0-lite / 2.0-mini は上限 128K、2.0-turbo / GLM-5.2 / 2.1 lite・Pro・turbo・Evolving / Doubao-Seed-2.2-turbo / Coze-2.2-turbo は上限 256K（10進）。特例モデルは「選択した段階」と「モデル上限」の小さい方を採用し、より低い値も選択できます。推論レベル内の出力設定は無視されます。',
            en: 'Context window ' + ctx + ' (fixed); global maximum output ' + globalOut + '. Current model effective cap: ' + out + '. Roleplay is fixed at 32K; 2.0-lite / 2.0-mini cap at 128K; 2.0-turbo / GLM-5.2 / 2.1 lite·Pro·turbo·Evolving / Doubao-Seed-2.2-turbo / Coze-2.2-turbo cap at 256K (decimal). Special models use the smaller of the selected tier and the model cap, so lower values are allowed; output settings inside the reasoning level are ignored.',
            ko: '컨텍스트 ' + ctx + '(고정); 전역 최대 출력 ' + globalOut + '. 현재 모델 실제 상한 ' + out + '. 역할극은 32K 고정, 2.0-lite / 2.0-mini는 상한 128K, 2.0-turbo / GLM-5.2 / 2.1 lite·Pro·turbo·Evolving / Doubao-Seed-2.2-turbo / Coze-2.2-turbo는 상한 256K(10진수). 특례 모델은 선택한 단계와 모델 상한 중 작은 값을 쓰며 더 낮은 값도 허용됩니다. 추론 레벨의 출력 설정은 무시됩니다.',
            ru: 'Контекст ' + ctx + ' (фиксированный); глобальный максимум вывода ' + globalOut + '. Фактический лимит текущей модели: ' + out + '. Ролевые модели — ровно 32K, 2.0-lite / 2.0-mini — предел 128K, 2.0-turbo / GLM-5.2 / 2.1 lite·Pro·turbo·Evolving / Doubao-Seed-2.2-turbo / Coze-2.2-turbo — предел 256K (десятичные). Для особых моделей берётся меньшее из выбранного уровня и предела модели, поэтому допустимы меньшие значения; настройки вывода уровня рассуждений игнорируются.',
            fr: "Contexte " + ctx + " (fixe) ; sortie maximale globale " + globalOut + ". Plafond effectif du modèle courant : " + out + ". Roleplay fixé à 32K ; 2.0-lite / 2.0-mini plafonnés à 128K ; 2.0-turbo / GLM-5.2 / 2.1 lite·Pro·turbo·Evolving / Doubao-Seed-2.2-turbo / Coze-2.2-turbo plafonnés à 256K (décimal). Pour ces modèles, la plus petite valeur entre le palier choisi et le plafond du modèle est utilisée, donc des valeurs inférieures restent possibles ; le réglage de sortie du niveau de raisonnement est ignoré."
        };
        return map[lang] || map.zh;
    }
    var LONG_TEXT_DEFAULT_CHARS = 150000;
    var TTS_CHUNK_SIZE = 3000;
    // ★ 朗读打包参数（2026-11-14 修复「越读越慢、一卡一卡」）
    //   背景：分段朗读后每段都单独发一次 /api/ds-chat/tts，而后端每次请求都要
    //   重新建立 Edge TTS 的 WebSocket 连接（tts_edge.dart 里没有连接复用），
    //   串行等待下每段之间都会裸露一次「握手 + 合成」的时间差。
    //   对策：块做大 + 播放时预取后面的块，把合成时间藏进播放时间里。
    var TTS_PIECE_MAX = 2000;      // 单段上限（后端 chunk 2500 字，留余量避免超时）
    var TTS_PREFETCH_AHEAD = 1;    // 预取深度：当前块播放时，后面 1 块已在合成（并发 2 条连接，避免 Edge 限流）

    // ============================================================
    // ★ 多言語 TTS：テキストの言語に応じて音声を自動選択
    // 日本語の回答→日本語女性音声（ja-JP-NanamiNeural）、中国語→zh-CN-XiaoxiaoNeural
    // コンソールで dscSetTTSVoice('ja','ja-JP-xxxNeural') により一時的に上書き可能
    // ============================================================
    var TTS_VOICE_DEFAULT = {
        ja: 'ja-JP-NanamiNeural',
        zh: 'zh-CN-XiaoxiaoNeural',
        en: 'en-US-AriaNeural',
        // 追加：フランス語 / ロシア語 / 韓国語（Edge TTS の標準 Neural 音色）
        fr: 'fr-FR-DeniseNeural',
        ru: 'ru-RU-SvetlanaNeural',
        ko: 'ko-KR-SunHiNeural'
    };
    // 言語ごとの音色微調整。日本語だけアニメ寄りに上げ、他言語は母語話者の自然な抑揚に合わせて
    // ピッチ・話速を動かさない（不自然な高低は訛りに聞こえるため、本土化では触らないのが正解）
    var TTS_PROSODY = {
        ja: { pitch: '+12Hz', rate: '+4%' },
        zh: { pitch: '+0Hz', rate: '+0%' },
        en: { pitch: '+0Hz', rate: '+0%' },
        fr: { pitch: '+0Hz', rate: '+0%' },
        ru: { pitch: '+0Hz', rate: '+0%' },
        ko: { pitch: '+0Hz', rate: '+0%' }
    };
    // 句読点を残す言語（ラテン / キリル / ハングル）。
    // 日本語・中国語は従来どおり記号を落とす（TTS 側が自動で区切るため）。
    // 欧文は . , ! ? ; : を残さないと長文が一息で読まれ、間が不自然になる。
    var TTS_KEEP_PUNCT_LANGS = { en: 1, fr: 1, ru: 1, ko: 1 };
    // ★ bug2 修复：单段合成失败只重试 1 次太容易漏读，提高到 3 次尝试
    var TTS_MAX_RETRY = 2;
    // ★ 混在文の言語判定しきい値：かな / (かな + 漢字) がこれ未満なら
    //    「中文に日本語が点在するだけ」とみなし、中文音声で読む（全文日本語読みの対策）
    var TTS_KANA_RATIO_MIN = 0.25;

    function dscSetTTSVoice(lang, voice) {
        try {
            localStorage.setItem('dsc_tts_voice_' + lang, String(voice || ''));
            toast(dscT('設定済み {0} 音声：{1}', lang, voice), 'success');
        } catch (e) {}
    }
    window.dscSetTTSVoice = dscSetTTSVoice;
    // ★ 供 dsc-doubao.js 复用同一套语言判定与分段（禁止出现第二个判定来源）。
    //   deepseek-chat.js 在 index.html 中先于 dsc-doubao.js 加载，调用方仍会判空兜底。
    window.dscTtsLangApi = {
        detect: detectTTSLang,
        split: splitTTSLangSegments,
        defaultVoice: ttsVoiceFor
    };

    // スクリプト判定用の文字クラス
    var TTS_RE_HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/g;
    var TTS_RE_CYRILLIC = /[\u0400-\u04FF]/g;
    var TTS_RE_KANA = /[\u3040-\u309F\u30A0-\u30FF]/g;
    var TTS_RE_CJK = /[\u4E00-\u9FFF]/g;
    var TTS_RE_LATIN = /[A-Za-z]/g;
    // 中文固有の文法マーカー（日本語ではほとんど使われない漢字）。
    // 混在文で「中文の文に日本語が 1 語混ざった」ことを見分けるために使う。
    var TTS_RE_ZH_MARK = /[\u662f\u8fd9\u90a3\u4eec\u5417\u5462\u5427\u7740\u8fc7\u5f97\u4e48\u8bf7\u548b\u5565\u600e\u561b\u5f88\u6ca1\u8bf4\u8ba9\u7ed9\u4e86]/g;
    // フランス語の決め手：固有のアクセント字と、英語には出ない高頻度語
    var TTS_RE_FR_ACCENT = /[\u00E0\u00E2\u00E4\u00E7\u00E9\u00E8\u00EA\u00EB\u00EE\u00EF\u00F4\u00F9\u00FB\u00FC\u00FF\u0153\u00E6]/g;
    // 末尾原本重复了一个 'tout'，会让法语评分多算 1 分，这里去重，
    // 与后端 tts_lang.dart 的 _frWords 保持完全一致（同一套规则，禁止漂移）。
    var TTS_FR_WORDS = ['le', 'la', 'les', 'des', 'une', 'est', 'dans', 'pour', 'que', 'qui',
        'pas', 'sur', 'avec', 'aux', 'nous', 'vous', 'cette', 'mais', 'plus', 'tout', 'fait',
        'bien', 'comme', 'leur', 'sans', 'sous', 'entre'];
    var TTS_EN_WORDS = ['the', 'of', 'and', 'to', 'in', 'is', 'that', 'it', 'for', 'with',
        'as', 'you', 'this', 'be', 'are', 'was', 'on', 'not', 'but', 'have', 'from', 'they'];

    function _ttsCountWords(s, list) {
        var n = 0;
        var low = s.toLowerCase();
        for (var i = 0; i < list.length; i++) {
            var w = list[i];
            // 単語境界で数える（"les" が "unless" に誤ヒットしないように）
            if (new RegExp('(^|[^a-z\u00C0-\u00FF])' + w + '([^a-z\u00C0-\u00FF]|$)', 'i').test(low)) n++;
        }
        return n;
    }

    // 読み上げ対象テキストの言語を判定・分段する。
    // 旧実装は ja / en / zh の 3 択＋「整句で 1 言語」だったため、
    // フランス語→en、ロシア語・韓国語→zh、混在文→最初に当たった言語に誤判定されていた。
    // ============================================================
    // ★ 2026 修复：字符级脚本边界分段（bug1 / bug3 / bug2 的共同根因）
    //   旧实现是「按句切 → 整句只判一次语言 → 整句一个音色」，于是：
    //     "Hello world 今天天气很好。"  latin > cjk → 判 en
    //       → 后面的中文被英文音色吞掉（bug3）；
    //     "東京へ行きます" 这类句子假名比例不足时 → 判 zh
    //       → 日语被中文音色读（bug1）；
    //     某段合成失败被静默跳过 → 整段漏读（bug2）。
    //   现在改为：字符脚本分类 → 有序 run → 语言归属 → 合并同语言段，
    //   每段的语言只由该段自身内容与段边界决定。
    //   后端 lib/src/tts_lang.dart 是同一套规则的 Dart 版，两端口径一致。
    // ============================================================
    var TTS_SC_NEUTRAL = 0, TTS_SC_HAN = 1, TTS_SC_KANA = 2,
        TTS_SC_HANGUL = 3, TTS_SC_CYRILLIC = 4, TTS_SC_LATIN = 5;

    function ttsScriptOf(cp) {
        if (cp >= 0xFF01 && cp <= 0xFF5E) cp -= 0xFEE0;   // 全角 ASCII → 半角
        if (cp >= 0x3040 && cp <= 0x309F) return TTS_SC_KANA;
        if (cp >= 0x30A0 && cp <= 0x30FF) return TTS_SC_KANA;
        if (cp >= 0x31F0 && cp <= 0x31FF) return TTS_SC_KANA;
        if (cp >= 0xFF66 && cp <= 0xFF9D) return TTS_SC_KANA;
        if (cp >= 0x3400 && cp <= 0x4DBF) return TTS_SC_HAN;
        if (cp >= 0x4E00 && cp <= 0x9FFF) return TTS_SC_HAN;
        if (cp >= 0xF900 && cp <= 0xFAFF) return TTS_SC_HAN;
        if (cp >= 0x20000 && cp <= 0x2A6DF) return TTS_SC_HAN;
        if (cp >= 0xAC00 && cp <= 0xD7AF) return TTS_SC_HANGUL;
        if (cp >= 0x1100 && cp <= 0x11FF) return TTS_SC_HANGUL;
        if (cp >= 0x3130 && cp <= 0x318F) return TTS_SC_HANGUL;
        if (cp >= 0x0400 && cp <= 0x04FF) return TTS_SC_CYRILLIC;
        if (cp >= 0x0500 && cp <= 0x052F) return TTS_SC_CYRILLIC;
        if (cp >= 0x41 && cp <= 0x5A) return TTS_SC_LATIN;
        if (cp >= 0x61 && cp <= 0x7A) return TTS_SC_LATIN;
        if (cp >= 0x00C0 && cp <= 0x024F) return TTS_SC_LATIN;
        if (cp >= 0x1E00 && cp <= 0x1EFF) return TTS_SC_LATIN;
        return TTS_SC_NEUTRAL;
    }

    // 中文强标记：基本只出现在简体中文里（日语对应的是繁体/和字，不同形）。
    // 刻意避开 天/日/和/在/得/着 等日语里也常用的字，避免把日语误判成中文。
    var TTS_ZH_MARK = '是这那们吗呢吧过说得么请咋啥怎嘛很没让给了你他她它们'
        + '个些种样时实现问题东为应该我你的';
    // 日语标点 = 日语加权证据
    var TTS_JA_MARK_CHARS = '「」『』〜～';
    // 不含假名但明显是日语的词（東京株式市場 / 日本語能力試験 等）
    // ★ 绝不能收录「日本」「料理」「学校」「新聞」「無理」这类日中同形词：
    //   「去日本旅游」在简体中文里完全正常，命中就会被中文音色读成 nihon。
    var TTS_JA_MARK_WORDS = ['東京', '大阪', '京都', '北海道', '沖縄', '日本語',
        '会社', '株式', '電車', '新幹線', '駅', '様', '時間', '午前', '午後', '昨日', '明日',
        '案内', '確認', '電話', '番号', '無料', '有料', '割引', '販売', '購入', '商品',
        '注文', '予約', '受付', '営業', '定休', '説明', '準備', '連絡', '予定', '出発',
        '到着', '入口', '出口', '非常口', '化粧室', 'お手洗'];
    // 简体中文高频词：用来把「日语句中夹的中文片段」与「日语汉字词」分开。
    // 只收简体专用写法（日语对应的是繁体/和字，不同形），
    // 因此「资料 / 报告 / 问题 / 时间 / 会议」不会误伤「資料 / 報告 / 問題 / 時間 / 会議」。
    // 刻意排除「中文 / 工作 / 非常 / 需要」这类日中同形词。
    var TTS_ZH_WORDS = ['你好', '您好', '谢谢', '我们', '你们', '他们', '她们',
        '这个', '那个', '什么', '怎么', '为什么', '可以', '没有', '因为', '所以',
        '但是', '如果', '现在', '今天', '明天', '昨天', '时候', '问题', '资料',
        '报告', '会议', '时间', '学习', '朋友', '喜欢', '知道', '觉得', '应该',
        '开始', '结束', '测试', '英文', '日语', '是的', '不是', '好的', '一下',
        '一起', '真的', '还是', '就是', '请问', '对不起', '没关系'];
    // ★ 日文特有字形词（最强日语证据）：简体中文不会写这些字形。
    //   用于修复「日記 → 日记」「毎日 → 每天」「天気 → tiānqì」误读。
    //   必须与后端 lib/src/tts_lang.dart 的 _jaStrongWords 完全一致（禁止漂移）。
    var TTS_JA_STRONG_WORDS = ['日記', '毎日', '毎朝', '毎晩', '毎週', '毎月', '毎年',
        '大丈夫', '病院', '元気', '天気', '時計', '眼鏡', '飛行機', '自転車',
        '映画', '音楽', '言葉', '気持ち', '大切', '心配', '友達', '仕事', '勉強'];
    var TTS_FR_ACCENT = 'àâäçéèêëîïôùûüÿœæÀÂÄÇÉÈÊËÎÏÔÙÛÜŸŒÆ';

    function _ttsDocStatsOf(s) {
        var st = { kana: 0, han: 0, hangul: 0, cyrillic: 0, latin: 0,
                   zhMark: 0, zhWord: 0, jaMark: 0, jaWord: 0, jaStrong: 0, frAccent: 0,
                   // 连续假名块数：用来区分「日语正文」与「中文句里引用的一个日语词」
                   kanaRuns: _ttsCountKanaRuns(s) };
        var chars = Array.from(s);
        for (var i = 0; i < chars.length; i++) {
            var sc = ttsScriptOf(chars[i].codePointAt(0));
            if (sc === TTS_SC_KANA) st.kana++;
            else if (sc === TTS_SC_HAN) st.han++;
            else if (sc === TTS_SC_HANGUL) st.hangul++;
            else if (sc === TTS_SC_CYRILLIC) st.cyrillic++;
            else if (sc === TTS_SC_LATIN) st.latin++;
        }
        for (var j = 0; j < s.length; j++) {
            var ch = s.charAt(j);
            if (TTS_ZH_MARK.indexOf(ch) >= 0) st.zhMark++;
            if (TTS_JA_MARK_CHARS.indexOf(ch) >= 0) st.jaMark++;
            if (TTS_FR_ACCENT.indexOf(ch) >= 0) st.frAccent++;
        }
        for (var zw = 0; zw < TTS_ZH_WORDS.length; zw++) {
            var zword = TTS_ZH_WORDS[zw];
            var zfrom = 0;
            while (true) {
                var zidx = s.indexOf(zword, zfrom);
                if (zidx < 0) break;
                st.zhWord++;
                zfrom = zidx + zword.length;
            }
        }
        for (var sw = 0; sw < TTS_JA_STRONG_WORDS.length; sw++) {
            var swW = TTS_JA_STRONG_WORDS[sw];
            var swFrom = 0;
            while (true) {
                var swIdx = s.indexOf(swW, swFrom);
                if (swIdx < 0) break;
                st.jaStrong++;
                swFrom = swIdx + swW.length;
            }
        }
        for (var k = 0; k < TTS_JA_MARK_WORDS.length; k++) {
            var w = TTS_JA_MARK_WORDS[k];
            var from = 0;
            while (true) {
                var idx = s.indexOf(w, from);
                if (idx < 0) break;
                st.jaMark++;
                // ★ 独立计数：只有「日语词」才算无假名日语的证据。
                //   日语标点「」本身不能判语言 —— 中文同样大量使用「」，
                //   混用会让「报告在「资料」里。」被判成日语（反向误读）。
                st.jaWord++;
                from = idx + w.length;
            }
        }
        return st;
    }

    function _ttsLatinLangOf(text, st) {
        var low = String(text).toLowerCase();
        var fr = _ttsCountWords(low, TTS_FR_WORDS);
        var en = _ttsCountWords(low, TTS_EN_WORDS);
        var score = st.frAccent * 2 + fr - en;
        return score > 1 ? 'fr' : 'en';
    }

    // 汉字段的语言归属。ctxSt / ctxLang 是「局部上下文」（当前行 / 段落）的统计与主语言，
    // ★ 不再是整篇 —— 这是本轮修复的关键：
    //   日语日记、日语回答的末尾常附中文对照或翻译，整篇统计里的中文强标记会被抬高，
    //   旧逻辑据此把日语正文里的孤立汉字（日記 / 朝 / 月 / 日 / 金）判成中文，
    //   于是这些汉字改走中文音色 —— 就是「日语里的汉字被读成中文」。
    // 优先级（任一命中即返回）：
    //   1) 与假名「直接相邻」（中间没有任何空格/标点）→ 日语
    //   2) 片段自身含简体中文词 → 中文
    //   3) 片段自身含日语高频汉字词且无中文强标记 → 日语
    //   4) 片段自身的中文强标记 → 中文（局部上下文是日语时，和字不算中文证据）
    //   5) 局部上下文主语言是日语 → 日语（孤立汉字归日语）
    //   6) 局部上下文主语言是中文 → 中文
    //   7) 兜底 ctxLang
    function _ttsHanLangOf(runs, idx, ctxSt, ctxLang) {
        var prev = idx > 0 ? runs[idx - 1] : null;
        var next = idx + 1 < runs.length ? runs[idx + 1] : null;
        var own = _ttsDocStatsOf(runs[idx].text);
        var g = ctxSt || { kana: 0, kanaRuns: 0, han: 0, zhMark: 0, zhWord: 0, jaWord: 0 };

        // ① 与假名直接相邻 → 日语。「中文句里夹一个日语词」也直接相邻，
        //    这种情况该片段自带中文强标记、且上下文只有 1 个假名块，应判中文。
        if ((prev && prev.sc === TTS_SC_KANA) || (next && next.sc === TTS_SC_KANA)) {
            if (own.zhWord > 0) return 'zh';
            if (own.zhMark >= 1 && g.kanaRuns <= 1) return 'zh';
            return 'ja';
        }
        // ★ 日文特有字形（日記 / 毎日 / 天気…）→ 片段级最强证据，
        //   哪怕本行是中文上下文（「今天写了日記」）也应读日语。
        if (own.jaStrong > 0) return 'ja';
        // ② 片段自身的简体中文词 → 中文（最强中文证据）
        if (own.zhWord > 0) return 'zh';
        // ③ 片段自身的日语高频汉字词 → 日语（不含「」这类中日通用标点）
        if (own.jaWord > 0 && own.zhMark === 0) return 'ja';
        // ④ 片段自身的中文强标记
        if (own.zhMark > 0) {
            // 局部上下文明显是日语时，「我 / 了」这类日语也常用的和字
            // 不能把整段拉回中文音色
            if (ctxLang === 'ja' && g.kana > 0 && own.zhWord === 0 &&
                own.jaWord === 0 && own.zhMark <= 1) return 'ja';
            return 'zh';
        }
        // ⑤ 局部上下文主语言是日语 → 孤立汉字归日语（本次修复的核心）
        if (ctxLang === 'ja') return 'ja';
        // ⑥ 局部上下文主语言是中文 → 中文
        if (ctxLang === 'zh') return 'zh';
        // ⑦ 局部上下文有假名却没有中文标记 → 仍按日语处理汉字
        if (g.kana > 0 && g.zhMark === 0) return 'ja';
        if (g.zhWord > 0 || g.zhMark > 0) return 'zh';
        if (g.jaWord > 0) return 'ja';
        return ctxLang || 'zh';
    }

    // 局部上下文（一行 / 一段）的主语言。
    // 先看这一行自身的证据，完全没有证据时才回落到整篇主语言 ——
    // 这样「日语正文 + 末尾中文对照」的文档，两边各按各的语言朗读。
    function _ttsLineLangOf(s, fallbackLang) {
        var line = String(s == null ? '' : s);
        if (!/\S/.test(line)) return fallbackLang || 'zh';
        var st = _ttsDocStatsOf(line);
        if (st.hangul > 0) return 'ko';
        if (st.cyrillic > 0 && st.cyrillic >= st.latin) return 'ru';
        if (st.kana > 0) {
            var kanaRatio = st.han > 0 ? st.kana / (st.kana + st.han) : 1;
            // 中文行里只引用一个日语词（假名块 1 个 + 中文强标记 ≥2、假名占比低）→ 仍是中文行
            var quotedJa = st.kanaRuns <= 1 && st.zhMark >= 2 && kanaRatio < 0.6;
            return quotedJa ? 'zh' : 'ja';
        }
        if (st.han > 0) {
            // 日文特有字形（日記 / 毎日 / 天気…）：简体中文不会写，出现即日语
            if (st.jaStrong > 0 && st.zhWord === 0) return 'ja';
            if (st.zhWord > 0 && st.jaWord === 0) return 'zh';
            if (st.zhMark > 0 && st.jaWord === 0) return 'zh';
            if (st.jaWord > 0 && st.zhMark === 0) return 'ja';
            if (st.zhMark > 0 && st.jaWord > 0) return st.jaWord > st.zhMark ? 'ja' : 'zh';
            // 只有汉字、没有任何特征（中文或日语的短标题 / 日期）→ 只能靠整篇主语言
            return fallbackLang || 'zh';
        }
        if (st.latin > 0) return _ttsLatinLangOf(line, st);
        return fallbackLang || 'zh';
    }

    // 整篇文本的主语言。只用于「片段自身没有任何证据」时的上下文兜底，
    // 不用于「整篇只判一次」的朗读决策（每段仍独立判定）。
    // ★ bug1 修复（第二轮）：旧代码对片段兜底写死 'zh'，
    //   导致日语句中被引号/括号切出来的纯汉字词（資料 / 未定 / 確認事項）
    //   一律送进中文音色 —— 这就是「日语被读成中文」的直接来源。
    function _ttsDocLangOf(st) {
        if (!st) return 'zh';
        if (st.hangul > 0) return 'ko';
        if (st.cyrillic > 0 && st.cyrillic >= st.latin) return 'ru';
        if (st.kana > 0) {
            var kanaRatio = st.han > 0 ? st.kana / (st.kana + st.han) : 1;
            // 中文正文里只引用一个日语词 → 主语言仍是中文
            var quotedJa = (st.kanaRuns <= 1 && st.zhMark >= 2 && kanaRatio < 0.6);
            return quotedJa ? 'zh' : 'ja';
        }
        if (st.han > 0) {
            // 日文特有字形（日記 / 毎日 / 天気…）：简体中文不会写，出现即日语
            if (st.jaStrong > 0 && st.zhWord === 0) return 'ja';
            if (st.zhWord > 0 && st.jaWord === 0) return 'zh';
            if (st.zhMark > 0 && st.jaWord === 0) return 'zh';
            if (st.jaWord > 0 && st.zhMark === 0) return 'ja';
            if (st.zhMark > 0 && st.jaWord > 0) return st.jaWord > st.zhMark ? 'ja' : 'zh';
            return 'zh';
        }
        if (st.latin > 0) return _ttsLatinLangOf('', st);
        return 'zh';
    }

    // 一段文本 → 有序单语言段（字符级脚本边界切分，不吞字）
    // 第 2/3 个参数是「局部上下文」（当前行 / 段落）的统计与主语言：
    //   引用片段被切出来后仍然看得到上下文，但不会被整篇末尾的中文对照段污染。
    function _ttsSplitLangRuns(text, docSt, docLang) {
        var s = String(text == null ? '' : text);
        if (!s) return [];
        var st = docSt || _ttsDocStatsOf(s);
        if (!docLang) docLang = _ttsDocLangOf(st);
        var chars = Array.from(s);
        var runs = [];
        for (var i = 0; i < chars.length; i++) {
            var sc = ttsScriptOf(chars[i].codePointAt(0));
            var last = runs.length ? runs[runs.length - 1] : null;
            if (!last || last.sc !== sc) {
                last = { sc: sc, text: '', lang: '' };
                runs.push(last);
            }
            last.text += chars[i];
        }
        // 第一遍：非中性段的语言
        for (var r = 0; r < runs.length; r++) {
            var run = runs[r];
            if (run.sc === TTS_SC_KANA) run.lang = 'ja';
            else if (run.sc === TTS_SC_HANGUL) run.lang = 'ko';
            else if (run.sc === TTS_SC_CYRILLIC) run.lang = 'ru';
            else if (run.sc === TTS_SC_LATIN) run.lang = _ttsLatinLangOf(run.text, st);
            else if (run.sc === TTS_SC_HAN) run.lang = _ttsHanLangOf(runs, r, st, docLang);
        }
        // 第二遍：中性段（空格/数字/标点/emoji）并入相邻段，绝不单独成段。
        //   这样数字、URL、emoji 不会单独决定语言，也不会吞掉后面的文字。
        for (var m = 0; m < runs.length; m++) {
            if (runs[m].lang) continue;
            var lg = '';
            for (var p = m - 1; p >= 0; p--) {
                if (runs[p].lang) { lg = runs[p].lang; break; }
            }
            if (!lg) {
                for (var q = m + 1; q < runs.length; q++) {
                    if (runs[q].lang) { lg = runs[q].lang; break; }
                }
            }
            runs[m].lang = lg || docLang || 'zh';
        }
        // 第三遍：合并相邻同语言段
        var segs = [];
        for (var k = 0; k < runs.length; k++) {
            if (!runs[k].text) continue;
            var prevSeg = segs.length ? segs[segs.length - 1] : null;
            if (prevSeg && prevSeg.lang === runs[k].lang) prevSeg.text += runs[k].text;
            else segs.push({ lang: runs[k].lang, text: runs[k].text });
        }
        return segs;
    }

    // 判定一段文本的主语言（用于没有显式语言标注的兜底）
    function detectTTSLang(text) {
        var s = String(text == null ? '' : text);
        if (!/\S/.test(s)) return 'zh';
        var st = _ttsDocStatsOf(s);

        // 1) 谚文 / 西里尔：出现即基本确定
        if (st.hangul > 0) return 'ko';
        if (st.cyrillic > 0 && st.cyrillic >= st.latin) return 'ru';

        // 2) 假名：日语的强证据，用比例而不是「出现过」，
        //    避免中文里夹一句日语就把整篇判成日语。
        if (st.kana > 0) {
            var kanaRatio = st.kana / (st.kana + st.han);
            if (st.han === 0) return 'ja';
            // 中文句里只引用 1 个日语词（假名块 1 个）＋中文强标记 ≥2 且假名占比不高
            // → 这是「中文夹日语」，不是日语正文，继续往下按中文处理。
            var quotedJa = (st.kanaRuns <= 1 && st.zhMark >= 2 && kanaRatio < 0.6);
            if (!quotedJa) {
                if (kanaRatio >= TTS_KANA_RATIO_MIN) return 'ja';
                if (st.zhMark === 0 && st.kana >= 2) return 'ja';
            }
        }

        // 3) 纯拉丁 / 拉丁为主
        if (st.latin > 0 && st.han === 0 && st.kana === 0) {
            return _ttsLatinLangOf(s, st);
        }

        // 4) 汉字：先看中文强标记与日语特征词
        if (st.han > 0) {
            // 日文特有字形（日記 / 毎日 / 天気…）：简体中文不会写，出现即日语
            if (st.jaStrong > 0 && st.zhWord === 0) return 'ja';
            if (st.zhWord > 0 && st.jaWord === 0) return 'zh';
            // ★ bug1 修复（第二轮）：无假名时只能靠「日语词」判日语，
            //   日语标点「」在中文里同样常用，不能作为语言证据。
            if (st.zhMark > 0 && st.jaWord === 0) return 'zh';
            if (st.jaWord > 0 && st.zhMark === 0) return 'ja';
            if (st.zhMark > 0 && st.jaWord > 0) {
                return st.jaWord > st.zhMark ? 'ja' : 'zh';
            }
            if (st.latin > 0) return 'zh';
            return 'zh';
        }

        if (st.cyrillic > 0) return 'ru';
        return 'zh';
    }

    // 連続するかな（ひらがな・カタカナ）ブロックの数を数える。
    // 日本語の文は「漢字＋かな」が交互に現れるためブロック数が増える。
    // 中文に日本語の単語が 1 個だけ混ざる場合はブロック数 1 になる。
    function _ttsCountKanaRuns(s) {
        var runs = 0;
        var inRun = false;
        for (var i = 0; i < s.length; i++) {
            var c = s.charCodeAt(i);
            var isKana = (c >= 0x3040 && c <= 0x309F) || (c >= 0x30A0 && c <= 0x30FF);
            if (isKana) {
                if (!inRun) { runs++; inRun = true; }
            } else {
                inRun = false;
            }
        }
        return runs;
    }

    // 文単位に分割（。！？；!?; と改行で区切る）
    function _ttsSentenceSplit(s) {
        var out = [];
        var buf = '';
        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i);
            buf += ch;
            if (ch === '\n' || ch === '\u3002' || ch === '\uFF01' || ch === '\uFF1F' ||
                ch === '\uFF1B' || ch === '!' || ch === '?' || ch === ';') {
                out.push(buf);
                buf = '';
            }
        }
        if (buf) out.push(buf);
        return out;
    }

    // 引用符・括弧の対応表（開き, 閉じ）
    var TTS_QUOTE_PAIRS = [
        ['\u300C', '\u300D'],   // 「」
        ['\u300E', '\u300F'],   // 『』
        ['\u201C', '\u201D'],   // “”
        ['\u3010', '\u3011'],   // 【】
        ['\uFF08', '\uFF09'],   // （）
        ['(', ')'],
        ['"', '"']
    ];

    // 引用された断片を切り出す。引用符そのものは読み上げに不要なので落とす。
    // 目的：「中文の説明文＋引用された日本語」を分離し、中文部分の言語判定が
    //       引用内の日本語に引きずられないようにする。
    function _ttsSplitQuoted(s) {
        var out = [];
        var buf = '';
        var i = 0;
        var n = s.length;
        while (i < n) {
            var ch = s.charAt(i);
            var close = '';
            for (var q = 0; q < TTS_QUOTE_PAIRS.length; q++) {
                if (ch === TTS_QUOTE_PAIRS[q][0]) { close = TTS_QUOTE_PAIRS[q][1]; break; }
            }
            if (close) {
                var j = s.indexOf(close, i + 1);
                if (j > i) {
                    if (buf) { out.push(buf); buf = ''; }
                    out.push({ text: s.substring(i + 1, j), quoted: true });
                    i = j + 1;
                    continue;
                }
            }
            buf += ch;
            i++;
        }
        if (buf) out.push(buf);
        var res = [];
        for (var k = 0; k < out.length; k++) {
            var item = out[k];
            var t = typeof item === 'string' ? item : item.text;
            if (t && /\S/.test(t)) res.push(t);
        }
        return res;
    }

    // 読み上げ用セグメント分割：文 → 引用句 → 文字スクリプト境界、の3段階で細分化し、
    // 同一言語が連続するものを結合する。
    //
    // ★ bug1 / bug3 修复：旧实现「每个句子只判一次语言」，混排句只能选一个音色：
    //     "Hello world 今天天气很好。" → 整句判 en → 后面的中文被英文音色吞掉；
    //     "東京へ行きます" 假名比例偏低 → 整句判 zh → 日语被中文音色读。
    //   现在句子与引用句内部还要再按字符脚本边界切开（_ttsSplitLangRuns），
    //   每段语言只由该段自身内容决定，英文段遇到汉字/假名立即结束。
    //
    // ★ bug1 修复（第三轮，本轮）：局部上下文改按「行」建立。
    //   根因：日语日记 / 日语回答末尾常附中文对照或翻译，旧实现用整篇统计做上下文，
    //   整篇中文强标记被抬高后，日语正文里的孤立汉字（日記 / 朝 / 月 / 日 / 金）
    //   被第 ④ 条判成中文 → 这些汉字改用中文音色朗读，就是「日语里的汉字读成中文」。
    //   现在每行的语言只由该行自身证据决定，行内毫无证据时才回落到整篇主语言
    //   （用于纯汉字标题「日記」这类行）。
    function _ttsPushSeg(segs, lang, text) {
        if (!text) return;
        var last = segs.length > 0 ? segs[segs.length - 1] : null;
        if (last && last.lang === lang) {
            // 跨句 / 跨行拼接时补一个空格：不同段之间原本有换行，直接相接会让词粘连
            if (!/\s$/.test(last.text) && !/^\s/.test(text)) last.text += ' ';
            last.text += text;
        } else {
            segs.push({ lang: lang, text: text });
        }
    }

    function splitTTSLangSegments(text) {
        var s = String(text == null ? '' : text);
        if (!/\S/.test(s)) return [];
        // 整篇统计只作为「本行毫无语言证据」时的兜底，不再参与行内汉字归属。
        var docSt = _ttsDocStatsOf(s);
        var docLang = _ttsDocLangOf(docSt);
        var segs = [];
        var lines = s.split('\n');
        for (var li = 0; li < lines.length; li++) {
            var line = lines[li];
            if (!/\S/.test(line)) continue;
            var lineSt = _ttsDocStatsOf(line);
            var lineLang = _ttsLineLangOf(line, docLang);
            var sents = _ttsSentenceSplit(line);
            var pieces = [];
            for (var i = 0; i < sents.length; i++) {
                var parts = _ttsSplitQuoted(sents[i]);
                for (var j = 0; j < parts.length; j++) pieces.push(parts[j]);
            }
            for (var k = 0; k < pieces.length; k++) {
                // 引用片段（「資料」「未定」）被切出来后自身可能毫无证据，
                // 此时用「所在行」的统计与主语言兜底，绝不落回写死的中文。
                var sub = _ttsSplitLangRuns(pieces[k], lineSt, lineLang);
                for (var n = 0; n < sub.length; n++) {
                    _ttsPushSeg(segs, sub[n].lang, sub[n].text);
                }
            }
        }
        return segs;
    }

    // 把一段文本按「句末标点 > 逗号 > 空白 > 硬切」切成不超过 maxLen 的块。
    // ★ bug2 修复：旧的 splitTextIntoChunks 按长度硬切，会切在词或句子中间，
    //   长段落被切断后语调与语义都断裂（还可能把语言边界切坏）。
    //   这里只切不删，保证长文本拆分后不截断、不丢字。
    function splitTTSPiecesSafe(text, maxLen) {
        var max = maxLen > 0 ? maxLen : 2000;
        if (max < 80) max = 80;
        var chars = Array.from(String(text == null ? '' : text));
        var out = [];
        var start = 0;
        function prioAt(i) {
            var ch = chars[i];
            if ('。！？；\n.!?;'.indexOf(ch) >= 0) return 3;
            if ('，,、：:'.indexOf(ch) >= 0) return 2;
            if (ch === ' ' || ch === '\t' || ch === '\u3000') return 1;
            return 0;
        }
        while (start < chars.length) {
            if (chars.length - start <= max) {
                var tail = chars.slice(start).join('').trim();
                if (tail) out.push(tail);
                break;
            }
            var minIdx = start + Math.floor(max * 0.6);
            var maxIdx = start + max - 1;
            var best = -1, bestPrio = 0;
            for (var i = maxIdx; i >= minIdx; i--) {
                var p = prioAt(i);
                if (p > bestPrio) {
                    bestPrio = p;
                    best = i;
                    if (p === 3) break;
                }
            }
            if (best < 0) best = maxIdx;
            var piece = chars.slice(start, best + 1).join('').trim();
            if (piece) out.push(piece);
            start = best + 1;
        }
        return out;
    }

    function ttsVoiceFor(lang) {
        var v = '';
        try { v = localStorage.getItem('dsc_tts_voice_' + lang) || ''; } catch (e) {}
        if (v) return v;
        return TTS_VOICE_DEFAULT[lang] || TTS_VOICE_DEFAULT.zh;
    }

    function ttsProsodyFor(lang) {
        return TTS_PROSODY[lang] || TTS_PROSODY.zh;
    }

    // voice 名的主语言（ja-JP-NanamiNeural → 'ja'）
    function _ttsVoiceLangOf(voice) {
        var m = /^([a-z]{2,3})-/.exec(String(voice == null ? '' : voice).trim().toLowerCase());
        return m ? m[1] : '';
    }

    // voice 与语言是否匹配。用于「保留用户自定义音色，但绝不让它跨语言朗读」。
    function _ttsVoiceMatchesLang(voice, lang) {
        var vl = _ttsVoiceLangOf(voice);
        var l = String(lang == null ? '' : lang).toLowerCase().slice(0, 2);
        if (!vl || !l) return false;
        return vl === l || vl.indexOf(l) === 0 || l.indexOf(vl) === 0;
    }

    function buildTTSBody(text, langOverride) {
        var lang = langOverride || detectTTSLang(text);
        // ★ bug1 修复（第二轮）：voice / lang 必须同语言。
        //   localStorage 里的自定义音色若与本次语言不匹配（例如把 ja 配成了中文音色），
        //   旧实现会原样下发，Edge 就用中文音色读日语；这里强制回落到该语言默认音色。
        var voice = ttsVoiceFor(lang);
        if (!_ttsVoiceMatchesLang(voice, lang)) {
            voice = TTS_VOICE_DEFAULT[lang] || TTS_VOICE_DEFAULT.zh;
        }
        var body = { text: text, voice: voice, lang: lang };
        var pr = ttsProsodyFor(lang);
        if (pr && pr.pitch) body.pitch = pr.pitch;
        if (pr && pr.rate) body.rate = pr.rate;
        return body;
    }
    var NOVEL_DEFAULT_CHARS = 30000;
    var NOVEL_MAX_CHARS = 1000000;

    var MSG_RENDER_WINDOW = 10;
    var MSG_LOAD_STEP = 10;
    var MSG_PAGE_SIZE = 40;
    var SCROLL_TOP_THRESHOLD = 80;
    var NEAR_BOTTOM_THRESHOLD = 160;

    // ★ KI-001：渲染后的强制追底要可取消。
    //   用户自己开始读旧消息后，已排队的追底滚动必须作废。
    var dscScrollGen = 0;
    var dscBottomTimers = [];
    function dscSetBottomTimer(fn, ms) {
        var id = setTimeout(function () {
            var k = dscBottomTimers.indexOf(id);
            if (k >= 0) dscBottomTimers.splice(k, 1);
            fn();
        }, ms);
        dscBottomTimers.push(id);
        return id;
    }
    function dscCancelPendingScroll() {
        dscScrollGen++;
        for (var i = 0; i < dscBottomTimers.length; i++) clearTimeout(dscBottomTimers[i]);
        dscBottomTimers.length = 0;
    }

    var state = {
        sessions: [],
        currentSessionId: null,
        messages: [],
        isSending: false,
        abortCtrl: null,
        stopRequested: false,
        searchQuery: '',
        useRegex: false,
        confirmCb: null,
        renameSaveCb: null,
        webSearch: false,
        deepThink: false,
        reasoningLevel: DEFAULT_LEVEL,
        // 0=关闭多轮反思；1~10=反思次数（推理等级不再决定轮数）
        reflectionRounds: 0,
        tempLevel: DEFAULT_LEVEL,
        advancedMode: false,
        advancedLevel: ADVANCED_DEFAULT_LEVEL,
        selectMode: false,
        checkedIds: {},
        currentAudio: null,
        ttsAbort: null,
        // ★ bug2 修复：朗读代际号。每次开始/停止朗读都自增，
        //   旧队列看到代际号变化立刻失效，杜绝「旧任务污染新队列」。
        ttsGen: 0,
        currentSpeakBtn: null,
        ttsCancelled: false,
        longTextMode: false,
        longTextTargetChars: LONG_TEXT_DEFAULT_CHARS,
        // ★ 本次发送/续生成所属的维度。在请求发出的那一刻冻结，
        //   避免用户中途切模式后，abort-save 把消息存到错的维度。
        sendDim: 'ds',
        // ★ 翻訳ボタン（/api/ds-chat/translate）のチャンネル。
        //    'db' = 豆包大模型维度（deepseek-v4-1-flash-1214-261214）
        //    'ds' = DeepSeek 维度（deepseek-flash）
        translateDim: 'db',
        currentModel: 'deepseek-flash', // 安全な既定値。起動後は syncModelFromConfig() バックエンド設定で上書き
        enableTools: false,
        renderedStart: 0,
        hasMore: false,
        loadingOlder: false,
        keepScroll: false,
        // ★ 豆包モード：引用カードを最初から開いておくか（ヘッダで切替）
        srcOpenAll: true,
        pendingScrollTop: 0,
        pendingScrollHeight: 0,
        scrollTick: false,
        typer: {
            contentBuf: '',
            contentShown: '',
            reasoningBuf: '',
            reasoningShown: '',
            rafId: null,
            bubbleEl: null,
            thinkBodyEl: null,
            thinkPanelEl: null,
            thinkLabelEl: null,
            msgEl: null,
            done: false,
            lastRenderTs: 0,
            lastScrollTs: 0,
            // ★ 思考チェーン描画用：差分書き込みの進捗とスロットル時刻
            lastThinkTs: 0,
            thinkDomText: '',
            thinkDomNode: null,   // 再利用する単一テキストノード
            // ★ 思考链 DOM 窗口的起点（见 dscFlushThinkText）
            thinkDomBase: 0,
            thinkDomChunks: null,
            thinkFlushedLen: -1,
            lastThinkScrollTs: 0,
            lastThinkTickTs: 0,
            thinkCarry: 0,
            thinkRate: 0,
            // ★ 思考チェーン追従スクロールのユーザー意図フラグ
            //   旧実装は「最下部からの隙間 48px」で手動スクロールを推定していたが、
            //   大吞吐の思考ストリームでは隙間が常に 48px を超え、毎回
            //   「読んでいる最中」と誤判定されて一度も追従しなかった。
            thinkUserDetached: false,
            thinkTouchActive: false,
            thinkScrollSetTop: 0,
            thinkOuterSynced: false,
            // ★ 本文描画の自己調整間隔（renderMarkdown の実測コストから算出）
            renderGap: 0,
            // ★ 豆包モード限定：インタラクティブ引用カードのデータ
            srcItems: [],
            srcSeen: {},
            // ★ 本文の最終描画済み文字列（同じ内容を再描画しないため）
            lastContentDrawn: '',
        },
    };

    // 只读实时快照：供输出档位 / 上下文控制中心使用，不暴露修改入口。
    window.dscGetLiveContext = function () {
        var model = '', dim = 'ds';
        try { model = String(dscDimModel() || ''); } catch (e0) {}
        try { dim = String(dscDimKey() || 'ds'); } catch (e1) {}
        var input = $('dscInput');
        return {
            sessionId: state.currentSessionId || '',
            messages: state.messages || [],
            draft: input ? String(input.value || '') : '',
            liveContent: state.typer ? String(state.typer.contentBuf || '') : '',
            liveReasoning: state.typer ? String(state.typer.reasoningBuf || '') : '',
            sending: !!state.isSending,
            model: model,
            dimension: dim,
            hasMore: !!state.hasMore,
            renderedStart: state.renderedStart || 0
        };
    };

    var mathJaxPromise = null;

    function loadMathJax() {
        if (window.MathJax && window.MathJax.typesetPromise) {
            return Promise.resolve(window.MathJax);
        }
        if (mathJaxPromise) return mathJaxPromise;
        window.MathJax = {
            tex: {
                inlineMath: [['$', '$'], ['\\(', '\\)']],
                displayMath: [['$$', '$$'], ['\\[', '\\]']],
                processEscapes: true
            },
            options: {
                skipHtmlTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code']
            }
        };
        mathJaxPromise = new Promise(function (resolve, reject) {
            var script = document.createElement('script');
            script.src = '/tex-chtml-full-speech.js';
            script.async = true;
            script.onload = function () { resolve(window.MathJax); };
            script.onerror = function () {
                mathJaxPromise = null;
                reject(new Error('MathJax load failed'));
            };
            document.head.appendChild(script);
        });
        return mathJaxPromise;
    }

    function hasMathText(txt) {
        if (!txt) return false;
        if (txt.indexOf('\\(') !== -1 || txt.indexOf('\\[') !== -1) return true;
        if (/\$\$[\s\S]+?\$\$/.test(txt)) return true;
        return /\$[^\n$]+\$/.test(txt);
    }

    // ★ 逐条排版：MathJax typesetPromise 会把传入容器的全部文本扫一遍，
    //   之前传入整个消息容器，只要任意一条含 $ / \( / \[ 就整块全量排版，
    //   长会话打开时这是主线程卡顿的主因之一。改成只对「真正含公式的那几条」排版。
    function renderMathEach(root) {
        if (!root) return;
        var nodes = root.querySelectorAll ? root.querySelectorAll('.dsc-msg') : [];
        if (!nodes.length) { renderMath(root); return; }
        for (var i = 0; i < nodes.length; i++) {
            renderMath(nodes[i]);
        }
    }

    function renderMath(container) {
        if (!container) return;
        // ★ 只对「正文气泡」做公式检测与排版：整条 .dsc-msg 里还包含思考链
        //   （工具模式可达 50 万字）、翻译块等；思考内容里出现 $ 不算公式，
        //   把几十万字整块交给 MathJax.typesetPromise 会直接卡死主线程。
        var scope = container;
        if (container.classList && container.classList.contains('dsc-msg') &&
            container.querySelector) {
            var bub = container.querySelector('.dsc-msg-bubble');
            if (bub) scope = bub;
        }
        var txt = scope.textContent || '';
        if (!hasMathText(txt)) return;
        var typeset = function () {
            if (!window.MathJax || !window.MathJax.typesetPromise) return;
            window.MathJax.typesetPromise([scope]).catch(function (err) {
                console.warn('[DSC] MathJax 失敗:', err);
            });
        };
        if (window.MathJax && window.MathJax.typesetPromise) {
            typeset();
            return;
        }
        // 首页不再预加载 2.1MB MathJax；只有消息里真的出现公式时才按需加载。
        loadMathJax().then(typeset).catch(function (err) {
            console.warn('[DSC] MathJax 読み込み失敗:', err);
        });
    }

    function $(id) { return document.getElementById(id); }

    function escapeHtml(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
        });
    }

    // ── 吐司模式配置（两套互斥，由配置项决定，运行中不混用） ──
    //   unified 统一样式：状态不靠颜色区分，只靠文案
    //   status  状态色  ：成功绿 / 信息浅蓝 / 警告黄 / 错误红
    var DSC_TOAST_MODE_KEY = 'dsc_toast_mode';
    var DSC_TOAST_MODES = ['unified', 'status'];
    var DSC_TOAST_MODE_DEFAULT = 'status';

    function dscToastMode() {
        var v = '';
        try { v = String(localStorage.getItem(DSC_TOAST_MODE_KEY) || ''); } catch (e) {}
        return DSC_TOAST_MODES.indexOf(v) >= 0 ? v : DSC_TOAST_MODE_DEFAULT;
    }

    function dscToastModeApply(mode) {
        var root = document.documentElement;
        if (!root) return;
        root.classList.remove('dsc-toast-mode-unified', 'dsc-toast-mode-status');
        root.classList.add('dsc-toast-mode-' + mode);
    }

    function dscToastModeSet(mode) {
        if (DSC_TOAST_MODES.indexOf(mode) < 0) return dscToastMode();
        try { localStorage.setItem(DSC_TOAST_MODE_KEY, mode); } catch (e) {}
        dscToastModeApply(mode);
        return mode;
    }

    // 深色页判定：输出核心 / 上下文窗口打开时吐司贴在深色面上，
    // 必须在创建那一刻切到深色面样式，否则浅底在暗遮罩里发白、深底又会融进背景。
    function dscToastOnDark() {
        var ov = document.querySelector('.dsc-cc-overlay.open');
        if (!ov) return false;
        var cs = window.getComputedStyle(ov);
        if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
        if (!ov.getClientRects || ov.getClientRects().length === 0) return false;
        return !!ov.querySelector('.dsc-cc-dialog');
    }

    dscToastModeApply(dscToastMode());
    window.dscToastMode = dscToastMode;
    window.dscToastModeSet = dscToastModeSet;

    function toast(msg, type) {
        var wrap = $('dscToastWrap');
        if (!wrap) { console.log('[DSC]', msg); return; }
        var el = document.createElement('div');
        el.className = 'dsc-toast ' + (type || '') + (dscToastOnDark() ? ' on-dark' : '');
        el.textContent = type === 'error' ? dscLocalizeError(msg) : dscT(msg);
        wrap.appendChild(el);
        setTimeout(function () { el.remove(); }, 2600);
    }

    // ★ 常驻吐司：挂出不自动消失，由调用方 close() 触发退场动画后再移除。
    //   返回句柄 { el, setText, close }，close 幂等，重复调用不会残留节点。
    function toastPersist(msg, type) {
        var wrap = $('dscToastWrap');
        if (!wrap) { console.log('[DSC]', msg); return { el: null, setText: function () {}, close: function () {} }; }
        var el = document.createElement('div');
        el.className = 'dsc-toast persist ' + (type || '') + (dscToastOnDark() ? ' on-dark' : '');
        el.textContent = dscT(msg);
        wrap.appendChild(el);
        var closed = false;
        return {
            el: el,
            setText: function (t) { if (!closed && el) el.textContent = dscT(t); },
            close: function () {
                if (closed || !el) return;
                closed = true;
                el.classList.add('is-out');
                setTimeout(function () { if (el && el.parentNode) el.parentNode.removeChild(el); }, 320);
            }
        };
    }

    // 2026-11-26 · 吐司宿主移到 body 顶层：避免被豆包/快捷模型/单词本/论坛等 body 级浮层盖住
    // （此前 #dscToastWrap 在 #deepseekChatApp 内，z=100002 只在 app 的 100000 堆叠上下文里生效）
    (function () {
        var wrap = $('dscToastWrap');
        if (wrap && wrap.parentNode !== document.body) document.body.appendChild(wrap);
        // 确认框是全局对话框：移到 body 顶层，脱离 app 的 100000 堆叠上下文，
        // 否则 app 内再高的 z-index 也压不过 body 级浮层（公告 / 豆包页 / 搜索页等）。
        var confirmOverlay = $('dscConfirmOverlay');
        if (confirmOverlay && confirmOverlay.parentNode !== document.body) document.body.appendChild(confirmOverlay);
    })();

    // 中央エラー表示（opts 省略時は従来と同一挙動）
    // opts: { ms, closeable, action: { label, onClick } }
    function showCenterError(msg, opts) {
        opts = opts || {};
        var old = document.getElementById('dscCenterError');
        if (old) old.remove();
        var el = document.createElement('div');
        el.id = 'dscCenterError';
        el.style.cssText =
            'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);' +
            'background:#4a4a4a;color:#ffffff;padding:14px 22px;border-radius:12px;' +
            'font-size:0.95rem;font-weight:500;line-height:1.5;letter-spacing:0.02em;' +
            'z-index:200000;box-shadow:0 4px 16px rgba(0,0,0,0.2);pointer-events:none;' +
            'text-align:center;white-space:nowrap;max-width:86vw;';

        var body = document.createElement('div');
        body.textContent = dscLocalizeError(msg);
        body.style.cssText = 'white-space:pre-wrap;word-break:break-word;text-align:left;';
        el.appendChild(body);

        var act = opts.action;
        if (act && act.label) {
            el.style.pointerEvents = 'auto';
            var abtn = document.createElement('button');
            abtn.type = 'button';
            abtn.textContent = act.label;
            abtn.style.cssText = 'margin-top:10px;display:block;width:100%;padding:8px 12px;border:0;border-radius:8px;' +
                'background:#2563eb;color:#ffffff;font-size:0.85rem;font-weight:600;cursor:pointer;font-family:inherit;';
            abtn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                try { if (typeof act.onClick === 'function') act.onClick(); } catch (eAct) {}
            });
            el.appendChild(abtn);
        }
        if (opts.closeable) {
            el.style.pointerEvents = 'auto';
            var xh = document.createElement('div');
            xh.textContent = '\u2715';
            xh.style.cssText = 'position:absolute;top:6px;right:10px;font-size:0.8rem;opacity:0.7;';
            el.appendChild(xh);
            el.addEventListener('click', function () { if (el.parentNode) el.remove(); });
        }

        document.body.appendChild(el);
        var ms = (opts.ms == null ? 3000 : opts.ms);
        if (ms > 0) setTimeout(function () { if (el.parentNode) el.remove(); }, ms);
        return el;
    }

    // ============================================================
    // ★ API エラー本文を、原因ごとに現在言語で分かりやすく提示する
    //   （従来は原因を問わず「残高を確認」と表示しており、誤解を招いていた）
    // ============================================================
    var DSC_ARK_CONSOLE_URL = 'https://console.volcengine.com/ark/region:ark+cn-beijing/openManagement';
    function dscFormatApiError(raw) {
        var s = (raw == null ? '' : String(raw)).trim();
        var low = s.toLowerCase();
        var reqId = '';
        var mReq = s.match(/Request id:\s*([0-9A-Za-z]+)/i);
        if (mReq) reqId = mReq[1];
        var model = '';
        var mModel = s.match(/model\s+(?:or\s+endpoint\s+)?([A-Za-z0-9._\-]+)/i);
        if (mModel) model = mModel[1].replace(/[.,;:]+$/, '');

        var kind = 'other';
        var text = '';
        var needConsole = false;

        if (low.indexOf('has not activated the model') !== -1 || low.indexOf('activate the model service') !== -1) {
            kind = 'not_activated';
            needConsole = true;
            text = dscT('豆包モデルが未開通です：{0}', model || '-') + '\n' +
                   dscT('火山方舟コンソールの「開通管理」でこのモデルを開通してください。');
        } else if (low.indexOf('does not exist or you do not have access') !== -1 ||
                   low.indexOf('invalidendpointormodel') !== -1 ||
                   low.indexOf('modelnotopen') !== -1 ||
                   low.indexOf('model not found') !== -1) {
            kind = 'no_model';
            needConsole = true;
            text = dscT('豆包モデルが見つかりません：{0}', model || '-') + '\n' +
                   dscT('モデルIDが正しいか、コンソールで確認してください。');
        } else if (low.indexOf('api key format is incorrect') !== -1 ||
                   low.indexOf('invalid api key') !== -1 ||
                   low.indexOf('unauthorized') !== -1 ||
                   /\b401\b/.test(s)) {
            kind = 'auth';
            text = dscT('豆包 API Key が無効です') + '\n' + dscT('設定画面で豆包 API Key を確認してください。');
        } else if (low.indexOf('insufficientbalance') !== -1 ||
                   low.indexOf('insufficient balance') !== -1 ||
                   low.indexOf('account balance') !== -1 ||
                   low.indexOf('quota') !== -1 ||
                   s.indexOf('残高') !== -1 || s.indexOf('余额') !== -1) {
            kind = 'balance';
            text = dscT('豆包アカウントの残高またはクォータが不足しています');
        } else if (low.indexOf('ratelimit') !== -1 || low.indexOf('rate limit') !== -1 ||
                   low.indexOf('rate_limit') !== -1 || low.indexOf('too many requests') !== -1 ||
                   /(?:http|status|code|error|錯誤|错误|失敗|失败)[^\n]{0,24}\b429\b/i.test(s) ||
                   /\b429\b[^\n]{0,24}(?:too many|rate.?limit)/i.test(s)) {
            kind = 'rate';
            text = dscT('リクエストが多すぎます。しばらく待ってから再試行してください。');
        } else {
            text = dscT('API 呼び出しに失敗しました') + '\n' + s;
        }
        if (reqId) text += '\n' + dscT('詳細：{0}', 'Request id: ' + reqId);
        return { kind: kind, text: text, needConsole: needConsole, model: model, requestId: reqId };
    }

    function copyToClipboard(text) {
        if (text == null) { toast('内容が空です', 'info'); return; }
        var str = String(text);
        if (str.length === 0) { toast('内容が空です', 'info'); return; }
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(str).then(function () {
                toast('✅ コピーしました', 'success');
            }).catch(function () { fallbackCopy(str); });
        } else {
            fallbackCopy(str);
        }
    }

    function fallbackCopy(text) {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.setAttribute('readonly', '');
        document.body.appendChild(ta);
        try {
            ta.select();
            ta.setSelectionRange(0, ta.value.length);
            var ok = document.execCommand('copy');
            toast(ok ? '✅ コピーしました' : 'コピーに失敗', ok ? 'success' : 'error');
        } catch (e) {
            toast(dscErrText('コピーに失敗：', e.message), 'error');
        }
        document.body.removeChild(ta);
    }

    function simpleConfirm(title, msg) {
        return new Promise(function (resolve) {
            var overlay = $('dscConfirmOverlay');
            if (!overlay) { resolve(window.confirm(title + '\n' + msg)); return; }
            // 同一时间只允许一个确认框：已打开时直接取消第二次请求，避免多次点击把多个 onOk 挂到同一个按钮上
            if (overlay.classList.contains('open')) { resolve(false); return; }
            $('dscConfirmTitle').textContent = dscT(title);
            $('dscConfirmMsg').textContent = dscT(msg);
            $('dscConfirmOk').textContent = 'OK';
            overlay.classList.add('open');
            state.confirmCb = function (ok) {
                overlay.classList.remove('open');
                $('dscConfirmOk').textContent = 'OK';
                state.confirmCb = null;
                resolve(ok);
            };
        });
    }

    function formatTime(iso) {
        if (!iso) return '';
        try {
            var d = new Date(iso);
            var now = new Date();
            var sameDay = d.toDateString() === now.toDateString();
            var pad = function (n) { return String(n).padStart(2, '0'); };
            if (sameDay) return pad(d.getHours()) + ':' + pad(d.getMinutes());
            return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        } catch (e) { return ''; }
    }

    // ============================================================
    // ★ 1 件の返信の実際の token 消費（provider usage の課金基準、推定ではない）
    // ============================================================
    // ★ i18n ヘルパー：動的生成する UI 文言はここを通してから HTML に埋め込む
    //   （DOM 挿入後の MutationObserver 頼みにせず、生成時点で確定させる＝ちらつき・残留を防ぐ）
    function dscT(s) {
        try {
            if (!(window.I18N && window.I18N.t)) return s;
            var args = [s].concat(Array.prototype.slice.call(arguments, 1));
            return window.I18N.t.apply(null, args);
        } catch (e) { return s; }
    }

    // ============================================================
    // ★ エラー表示の日本語露出を防ぐ
    //   ・バックエンドは日本語の接頭辞（例「翻訳に失敗しました：」）を返すため、
    //     そのまま toast に流すと他言語 UI で日本語が残る。
    //   ・tCore の部分一致は 160 文字超で無効なので、長いエラー文は絶対に
    //     辞書置換されない。→ 接頭辞を明示的に剥がして辞書キーへ寄せる。
    // ============================================================
    var DSC_ERR_HEADS = [
        '翻訳に失敗しました：', '翻訳に失敗しました', '翻訳に失敗しました:',
        '翻訳に失敗：', '翻訳に失敗:', '翻訳に失敗',
        '翻訳結果が空でした',
        '読み上げに失敗：', '読み上げに失敗:', '読み上げに失敗',
        '保存に失敗しました：', '保存に失敗しました',
        '作成に失敗しました：', '作成に失敗しました',
        '削除に失敗しました：', '削除に失敗しました',
        '生成に失敗：', '生成に失敗:',
        'コピーに失敗：', 'コピーに失敗:',
        '切り替えに失敗：', '切り替えに失敗:',
        '消去に失敗: ', '消去に失敗：',
        '一括削除に失敗: '
    ];

    // 仮名を含む断片を落とす（英数字・記号＝技術情報だけ残す）
    function dscStripKana(s) {
        var t = String(s == null ? '' : s);
        if (!/[\u3040-\u309f\u30a0-\u30ff]/.test(t)) return t;
        var out = t.replace(/[^\s]*[\u3040-\u309f\u30a0-\u30ff][^\s]*/g, ' ');
        out = out.replace(/\s{2,}/g, ' ');
        out = out.replace(/^[\s:：、,，。|]+|[\s:：、,，。|]+$/g, '');
        return out;
    }

    // 非中文/非日语界面下，残留的汉字词块同样属于未翻译文案。
    // 只删除含汉字的整块，保留 HTTP 状态码、数字、URL 等技术信息。
    function dscStripHan(s) {
        var t = String(s == null ? '' : s);
        if (!/[\u3400-\u4dbf\u4e00-\u9fff]/.test(t)) return t;
        var out = t.replace(/[^\s]*[\u3400-\u4dbf\u4e00-\u9fff][^\s]*/g, ' ');
        out = out.replace(/\s{2,}/g, ' ');
        out = out.replace(/^[\s:：、,，。|]+|[\s:：、,，。|]+$/g, '');
        return out;
    }

    // エラー詳細（見出しを除いた本文）だけを現在言語へ整える。
    // dscErrText の後半と同じ処理を切り出し、複合メッセージの {0} にも使う。
    function dscErrDetail(raw) {
        var detail = raw == null ? '' : String(raw).trim();
        if (!detail) return '';
        var isJa = false;
        var lang = 'zh';
        try {
            lang = (window.I18N && window.I18N.getLang && window.I18N.getLang()) || 'zh';
            isJa = lang === 'ja';
        } catch (e0) {}
        if (detail.length <= 160) detail = dscT(detail);
        if (!isJa) {
            detail = dscStripKana(detail);
            if (lang !== 'zh') detail = dscStripHan(detail);
        }
        detail = detail.replace(/\s{2,}/g, ' ').trim();
        detail = detail.replace(/^[\s:：、,，。|]+/, '');
        return detail;
    }

    // エラー本文を現在言語へ。headKey は辞書に存在する日本語キー。
    function dscErrText(headKey, raw) {
        var s = raw == null ? '' : String(raw).trim();
        var head = headKey || '翻訳に失敗：';
        var isJa = false;
        var lang = 'zh';
        try {
            lang = (window.I18N && window.I18N.getLang && window.I18N.getLang()) || 'zh';
            isJa = lang === 'ja';
        } catch (e0) {}

        for (var i = 0; i < DSC_ERR_HEADS.length; i++) {
            var k = DSC_ERR_HEADS[i];
            if (s.indexOf(k) !== 0) continue;
            var base = k.replace(/[\s:：]+$/, '');
            s = s.slice(k.length).replace(/^[\s:：、,，。|]+/, '');
            if (isJa) {
                head = base + '：';
            } else {
                var cands = [base + '：', base + ':', base];
                var picked = '';
                for (var j = 0; j < cands.length; j++) {
                    if (dscT(cands[j]) !== cands[j]) { picked = cands[j]; break; }
                }
                // 辞書に無い接頭辞は汎用ヘッドへ寄せる（日本語残留を作らない）
                head = picked || '翻訳に失敗：';
            }
            break;
        }

        var detail = dscErrDetail(s);
        var h = dscT(head);
        if (!detail) return h;
        // 既に区切り（空白・コロン）で終わっていれば二重に空けない
        var glue = /[\s:：、,，。]$/.test(h) ? '' : ' ';
        return h + glue + detail;
    }

    // エラー本文の最終防波堤：辞書に無い日本語/中国語が UI に漏れても、
    // 非日本語・非中国語界面では漢字・仮名ブロックを除去し、汎用エラーへ落とす。
    function dscLocalizeError(raw) {
        var lang = 'zh';
        try { lang = (window.I18N && window.I18N.getLang && window.I18N.getLang()) || 'zh'; } catch (e0) {}
        var src = raw == null ? '' : String(raw).trim();
        var translated = dscT(src);
        // 简繁/日文汉字共用，不能只按「有汉字」判断。这里只拦简体专用字，
        // 避免日语界面把中文后端错误原样展示。
        var simpOnly = /[这请说门关时间开验语译设删确认选择复图视频录网页务员户据账码错误备份恢论坛词维转站启对谈简头迹联网实键标题为问]/;
        if (lang === 'ja') {
            return simpOnly.test(translated) ? dscT('⚠️ エラーが発生しました') : translated;
        }
        if (lang === 'zh') {
            return /[\u3040-\u309f\u30a0-\u30ff]/.test(translated) ? dscT('⚠️ エラーが発生しました') : translated;
        }
        var clean = dscStripKana(translated);
        clean = dscStripHan(clean);
        clean = clean.replace(/\s{2,}/g, ' ').replace(/^[\s:：、,，。|]+|[\s:：、,，。|]+$/g, '').trim();
        // 剥掉中日韩文字后若只剩数字/标点（例如「上游持续限流…12 秒…3 次」→「12 3」），
        // 说明整句没有可用的本地化文本，必须回退通用错误，不能把残渣丢给用户。
        var hasWord = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\uAC00-\uD7AF\u3040-\u30FF]/.test(clean);
        if (!clean || !hasWord || /[：:]\s*$/.test(clean) || /\b(to|failed)\s*$/i.test(clean)) {
            return dscT('⚠️ エラーが発生しました');
        }
        return clean;
    }
    window.dscLocalizeError = dscLocalizeError;

    function fmtTokNum(n) {
        n = Number(n) || 0;
        return n.toLocaleString('en-US');
    }

    // ============================================================
    // ★ usage の token 正規化（料金計算・表示の唯一の口径）
    //   請求対象は必ず 3 区分：キャッシュ命中(hit) / 未命中(miss) / 出力(out)
    //   不変条件：hit + miss == prompt
    //   ・miss が 0 や欠損で返る実装があるため、prompt から必ず補完する
    //     （未命中は単価が最も高く、取りこぼすと過少計上になる）
    //   ・completion に reasoning が含まれない実装があるため、大きい方を採る
    // ============================================================
    function dscNormalizeUsage(u) {
        if (!u) return null;
        var hit = Number(u.promptCacheHitTokens) || 0;
        if (!hit) hit = Number(u.cachedTokens) || 0;   // OpenAI 形式への回落
        var miss = Number(u.promptCacheMissTokens) || 0;
        var prompt = Number(u.promptTokens) || 0;
        if (!prompt) prompt = hit + miss;

        if (hit < 0) hit = 0;
        if (miss < 0) miss = 0;
        if (prompt < 0) prompt = 0;

        // 恒等式 hit + miss == prompt を強制（欠損は未命中として補う）
        if (hit > prompt) hit = prompt;
        if (prompt > 0) {
            miss = prompt - hit;
        } else if (miss > 0) {
            prompt = hit + miss;
        }

        var out = Number(u.completionTokens) || 0;
        var reasoning = Number(u.reasoningTokens) || 0;
        if (out < 0) out = 0;
        if (out < reasoning) out = reasoning;

        return { hit: hit, miss: miss, out: out, prompt: prompt, total: prompt + out };
    }

    // ★ 豆包（火山方舟）モデルでは token／料金を表示しない。
    //   豆包の課金単位・単価は DeepSeek と別系統で、当アプリ側では正確な金額を出せない。
    //   不正確な数字を出すより「出さない」方が誠実なので、豆包では一切表示しない。
    function dscIsDoubaoModelId(model) {
        var v = String(model || '').trim();
        if (!v) return false;
        try {
            if (typeof window.dscIsDoubaoModelId === 'function') return !!window.dscIsDoubaoModelId(v);
        } catch (e) {}
        return /^(doubao|glm|seed|volc|coze)/i.test(v);
    }

    // ★ 中转站（OpenAI 兼容）预置模型集合：与后端 relay.dart 的 relayPresetModels 一致。
    //   用于维度判定（仅模型名，绝不包含任何 Key）。
    var RELAY_MODEL_IDS = {
        '[次][抗截断]gemini-3.8-flash': 1,
        '[Kiro]claude-opus-4-8': 1,
        '[Kiro]claude-haiku-5-5': 1,
        '[ASP]gemini-3.8-flash': 1,
        '[抗截断]gemini-3.8-flash': 1
    };
    // ★ 中转站「用户自定义模型」运行时集合（从 /api/relay/config 同步）
    //   只要有这一层，自定义中转站模型才会被判定为 st 维度、走中转站通道；
    //   否则前端会把它当 DeepSeek 模型（dim=ds），与后端 isRelayModel 判定不一致。
    var RELAY_CUSTOM_IDS = {};
    window.__dscSetRelayCustomModels = function (arr) {
        RELAY_CUSTOM_IDS = {};
        if (arr && arr.length) {
            for (var _i = 0; _i < arr.length; _i++) {
                var _v = String(arr[_i] == null ? '' : arr[_i]).trim();
                if (_v) RELAY_CUSTOM_IDS[_v] = 1;
            }
        }
        return Object.keys(RELAY_CUSTOM_IDS);
    };
    window.__dscRelayCustomList = function () { return Object.keys(RELAY_CUSTOM_IDS); };
    window.__dscIsRelayModel = function (m) {
        m = String(m == null ? '' : m).trim();
        if (!m) return false;
        return !!RELAY_MODEL_IDS[m] || !!RELAY_CUSTOM_IDS[m];
    };

    // ★ 当前「维度」对应的模型标识：
    //   中转站模型 -> st 维度（独立于 DeepSeek 主世界，与豆包 db 也互斥）
    //   豆包模式开启 -> db 维度
    //   否则 -> 当前 DeepSeek 模型（ds 维度）
    //   三个维度的消息/上下文互不可见，切换时整体换消息流。
    function dscDimKey() {
        // ★ 维度唯一真相 = localStorage 维度标志（dscDimOn）。
        //   用户通过 ST / 豆包按钮或模型选择器切换维度时，标志会被同步更新；
        //   这里必须优先读标志，否则「当前模型仍是中转站模型」时，
        //   点豆包按钮进 db 维度会被错误的 'st' 判定压回去（跨维度串味 bug）。
        try {
            if (window.dscDimOn) {
                var d0 = window.dscDimOn();
                // 显式维度（st / db）直接生效；'ds' 表示没有显式标志，
                // 继续走模型判定 fallback（中转站模型 -> st）。
                if (d0 === 'st' || d0 === 'db') return d0;
            }
        } catch (e) {}
        // ★ 回退：按当前模型判定维度（中转站 -> st，豆包 -> db，否则 ds）
        try {
            var _cm = (typeof window.dscGetChatModel === 'function')
                ? window.dscGetChatModel()
                : state.currentModel;
            if (window.__dscIsRelayModel(_cm)) return 'st';
        } catch (e) {}
        try {
            if (window.dscDoubaoModeOn && window.dscDoubaoModeOn()) return 'db';
        } catch (e) {}
        return 'ds';
    }

    function dscDimModel() {
        try {
            if (window.dscDoubaoModeOn && window.dscDoubaoModeOn()) {
                if (typeof window.dscDoubaoChatModel === 'function') {
                    var m = String(window.dscDoubaoChatModel() || '').trim();
                    if (m) return m;
                }
                return 'doubao-seed';
            }
        } catch (e) {}
        return state.currentModel || 'deepseek-flash';
    }

    // ★【修复】发送用模型解析 —— 「豆包里切换模型不生效 / 被锁死 2.1-pro」的根因就在这里。
    //   旧实现：所有发送点都硬用 state.currentModel（DeepSeek 侧的模型），
    //   而豆包设置里保存的对话模型、聊天框快捷选择器写入的 override 只在 UI 上显示，
    //   从来不参与实际请求 → 后端 dbIsChatModel(model) 判定成非豆包或成默认 pro，
    //   于是「怎么改都还是 doubao-seed-2-1-pro-260628」。
    //   现在：豆包模式下一律用豆包生效模型（dbChatModel：override > 后端 chatModel > 默认）。
    window.dscSendModel = function () {
        try {
            if (window.dscDoubaoModeOn && window.dscDoubaoModeOn()) {
                if (typeof window.dscDoubaoChatModel === 'function') {
                    var m = String(window.dscDoubaoChatModel() || '').trim();
                    if (m) return m;
                }
            }
        } catch (e) {}
        // ★ 停用整改：当前模型若为中转站(st)模型，强制回落 DeepSeek，杜绝发出 st 请求。
        var cm = String(state.currentModel || '').trim();
        if (cm && window.dscDimForModel && window.dscDimForModel(cm) === 'st') {
            try { localStorage.setItem('dsc_st_dim', '0'); } catch (e2) {}
            var fb = 'deepseek-flash';
            try {
                var lastDs = String(localStorage.getItem('dsc_last_ds_model') || '').trim();
                if (lastDs && window.dscDimForModel(lastDs) === 'ds') fb = lastDs;
            } catch (e3) {}
            state.currentModel = fb;
            try { applyModelToSelects(fb); } catch (e4) {}
            return fb;
        }
        return state.currentModel || 'deepseek-flash';
    };

    function dscSendModelOf() {
        try {
            if (typeof window.dscSendModel === 'function') return window.dscSendModel();
        } catch (e) {}
        return state.currentModel || 'deepseek-flash';
    }

    // ★ 表示対象モデルの決定：
    //   usage 自身がモデル ID を持っている（バックエンドが焼き込む）ため、
    //   後からモデルを切り替えても過去メッセージの金額は変わらない。
    function dscUsageModel(model, usage) {
        var u = (usage && usage.model) ? String(usage.model).trim() : '';
        if (u) return u;
        var v = String(model || '').trim();
        if (v) return v;
        return state.currentModel || 'deepseek-flash';
    }

    function dscHideUsage(model, usage) {
        var mid = dscUsageModel(model, usage);
        // ① 単価表に明示登録があるモデルは必ず表示（豆包 2.1-lite を含む）
        if (dscPriceEntry(mid)) return false;
        // ② 単価不明の豆包系は金額を捏造しないため隠す（誠実さ優先）
        if (dscIsDoubaoModelId(mid)) return true;
        try {
            if (window.dscDoubaoModeOn && window.dscDoubaoModeOn()) return true;
        } catch (e) {}
        return false;
    }

    // 豆包へ自動ルーティングされた返信は、バックエンドが usage を返さない建前だが、
    // 旧ビルドのバックエンドが返してきた場合に備えてフロントでも落とす（二重の防御）
    function dscStripDoubaoUsage(payload) {
        try {
            var r = payload && payload.doubaoRoute;
            if (!r || !r.routed) return;
            var arr = (state && state.messages) ? state.messages : [];
            for (var i = arr.length - 1; i >= 0; i--) {
                if (arr[i] && arr[i].role !== 'user') {
                    if (arr[i].usage) arr[i].usage = null;
                    break;
                }
            }
            var boxes = document.querySelectorAll('#dscMessages .dsc-msg-usage');
            if (boxes && boxes.length) {
                var last = boxes[boxes.length - 1];
                if (last && last.parentNode) last.parentNode.removeChild(last);
            }
        } catch (e) {}
    }

    function dsUsageChipHtml(u, model) {
        if (!u) return '';
        if (dscHideUsage(model, u)) return '';
        var t = dscNormalizeUsage(u);
        if (!t) return '';
        var hit = t.hit;
        var miss = t.miss;
        var prompt = t.prompt;
        var outTok = t.out;
        var total = Number(u.totalTokens) || 0;
        if (total < t.total) total = t.total;
        if (!total && !prompt && !outTok) return '';
        var calls = Number(u.apiCalls) || 1;
        var audioTok = Number(u.audioInputTokens) || 0;

        var html = '<span class="dsc-usage-chip" title="' + dscT('この返信の実際の token 消費量：モデル API が返す usage（課金基準）による値であり、ローカル推定ではありません') + '">';
        html += '<span class="ic">⛁</span>';
        html += '<span>' + dscT('stat_input') + ' <b>' + fmtTokNum(prompt) + '</b></span>';
        html += '<span class="dsc-usage-sep">·</span>';
        html += '<span>' + dscT('stat_cache_hit') + ' <b class="dsc-usage-hit">' + fmtTokNum(hit) + '</b></span>';
        html += '<span class="dsc-usage-sep">·</span>';
        html += '<span>' + dscT('stat_miss') + ' <b class="dsc-usage-miss">' + fmtTokNum(miss) + '</b></span>';
        html += '<span class="dsc-usage-sep">·</span>';
        html += '<span>' + dscT('stat_output') + ' <b class="dsc-usage-out">' + fmtTokNum(outTok) + '</b></span>';
        if (audioTok > 0) {
            html += '<span class="dsc-usage-sep">·</span>';
            html += '<span>' + dscT('音声入力') + ' <b class="dsc-usage-audio">' + fmtTokNum(audioTok) + '</b></span>';
        }
        html += '<span class="dsc-usage-sep">·</span>';
        html += '<span>' + dscT('stat_total') + ' <b>' + fmtTokNum(total) + '</b></span>';
        if (calls > 1) {
            html += '<span class="dsc-usage-sep">·</span><span>' + calls + ' ' + dscT('stat_calls') + '</span>';
        }
        html += '</span>';
        return html;
    }

    // ============================================================
    // ★ 料金計算 v2（モデル単価 + ピーク／アイドル時間帯）
    // ピーク：北京時間 月〜金（法定祝日を除く）09:00-12:00、14:00-18:00
    // アイドル：それ以外のすべての時間帯（昼休み 12:00-14:00、夜間、週末、法定祝日の終日を含む）
    // アイドル単価 = ピーク単価の半分。したがってピーク factor=2、アイドル factor=1
    // 単価の単位：元 / 百万 tokens
    // ============================================================
    var DSC_PRICE = {
        'deepseek-flash': { hit: 0.02, miss: 1.0, out: 4.0 },
        'deepseek-v4-flash': { hit: 0.02, miss: 1.0, out: 4.0 },
        'deepseek-v4.1-flash': { hit: 0.02, miss: 1.0, out: 4.0 },
        'deepseek-v4.1-flash-1017': { hit: 0.02, miss: 1.0, out: 4.0 },
        // ★ 翻译按钮経由の火山方舟 deepseek-v4-1-flash-261017：DeepSeek 公式と同一単価
        'deepseek-v4-1-flash-261017': { hit: 0.02, miss: 1.0, out: 4.0 },
        // ★ DeepSeek-V4.1-Flash-1214（deepseek-v4-1-flash-1214-261214）：方舟刊例价与 1017 完全一致
        //   高峰 / 空闲时段计价（flat=false：高峰 ×2、空闲 ×1）
        //   输入（缓存命中）0.02 / 输入（缓存未命中）1.0 / 输出 4.0（元 / 百万 tokens）
        'deepseek-v4-1-flash-1214-261214': { hit: 0.02, miss: 1.0, out: 4.0 },
        'deepseek-v4.1-flash-1214': { hit: 0.02, miss: 1.0, out: 4.0 },
        'deepseek-v4-pro': { hit: 0.15, miss: 4.5, out: 13.5 },
        'deepseek-v4-pro-0813': { hit: 0.15, miss: 4.5, out: 13.5 },
        'deepseek-chat': { hit: 0.15, miss: 4.5, out: 13.5 },
        'deepseek-reasoner': { hit: 0.15, miss: 4.5, out: 13.5 },
        // ★ 豆包（火山方舟）Seed-2.1-lite：終日同一単価（ピーク／アイドルの区別なし）
        //   単位は元 / 100 万 tokens（火山方舟 公式価格ページ・通常オンライン推論）
        //     入力（非音声・キャッシュ未命中） 0.8
        //     入力（非音声・キャッシュ命中）   0.16  ← 入力の 20%
        //     出力                            2.7
        //     音声入力（キャッシュ未命中）     12
        //     音声入力（キャッシュ命中）       2.4   ← 音声入力の 20%
        //   hit を入力単価で計上するとキャッシュ命中分を 5 倍に過大計上するため、
        //   必ず専用の単価を引く。
        'doubao-seed-2-1-lite-260915': {
            hit: 0.16, miss: 0.8, out: 2.7,
            audio: 12, audioHit: 2.4, flat: true
        },
        // ★ 豆包 2.1-pro / 2.1-turbo：用户提供的单价（元 / 百万 tokens）。
        'doubao-seed-2-1-pro-260915': { hit: 1.2, miss: 6, out: 30, flat: true },
        'doubao-seed-2-1-pro-260628': { hit: 1.2, miss: 6, out: 30, flat: true },
        'doubao-seed-2-1-turbo-260628': { hit: 0.6, miss: 3, out: 15, flat: true },
        // ★ Doubao-Seed-Evolving 新版evo：终日均价（元 / 百万 tokens）
        //   非音频输入（缓存未命中）3 / 非音频缓存命中 0.15 / 输出 15；
        //   音频输入 45 / 音频缓存命中 2.25。
        'doubao-seed-evolving-latest-version': {
            hit: 0.15, miss: 3, out: 15,
            audio: 45, audioHit: 2.25, flat: true
        },
        // ★ Doubao-Seed-2.2-turbo（doubao-seed-2-2-turbo-261215）：终日均价（元 / 百万 tokens）
        //   非音频输入（缓存未命中）3 / 非音频缓存命中 0.15 / 输出 15；
        //   音频输入 45 / 音频缓存命中 2.25；
        //   缓存存储 0.017 元 / 百万 tokens / 小时（按存储 token × 时长另行结算，
        //   不并入单次对话 token 费用）。
        'doubao-seed-2-2-turbo-261215': {
            hit: 0.15, miss: 3, out: 15,
            audio: 45, audioHit: 2.25, flat: true,
            cacheStoragePerMTokenHour: 0.017
        },
        // ★ Coze-2.2-turbo（coze-2-2-turbo-261215）：终日均价（元 / 百万 tokens）
        //   输入（缓存未命中）3 / 输入（缓存命中）0.15 / 输出 15；
        //   上下文存储 0.017 元 / 千 tokens / 小时（按存储 token × 时长另行结算，
        //   不并入单次对话 token 费用）。
        'coze-2-2-turbo-261215': {
            hit: 0.15, miss: 3, out: 15, flat: true,
            cacheStoragePerKTokenHour: 0.017
        },
        // ★ 豆包（火山方舟）Seed-Character：入力 token 数（コンテキスト窓）による段階料金
        //   単位は元 / 100 万 tokens（火山方舟 公式価格ページ）
        //     入力 ≦ 32K  ：未命中 0.8 / 命中 0.16 / 出力 2.0
        //     32K 〜 128K ：未命中 1.2 / 命中 0.16 / 出力 6.0
        //   tier は max 昇順で並べ、入力 prompt <= max の最初の段階を採用する
        'doubao-seed-character-260628': {
            flat: true,
            tier: [
                { max: 32000,  hit: 0.16, miss: 0.8, out: 2.0, label: '≤32K' },
                { max: 128000, hit: 0.16, miss: 1.2, out: 6.0, label: '32K~128K' }
            ]
        },
        // ★ GLM-5.4（glm-5-4-261123）：用户指定的固定单价（元 / 100 万 tokens）
        //   输入（缓存未命中）8 / 输出 28 / 缓存命中 2
        //   flat=true：固定价，不随高峰／闲时倍率浮动
        'glm-5-4-261123': { hit: 2, miss: 8, out: 28, flat: true },
        // ★ GLM-5.3-Flash（glm-5-3-flash-260828）：方舟刊例价（元 / 100 万 tokens）
        //   输入（缓存未命中）0.8 / 输出 2.8 / 缓存命中 0.23
        //   flat=true：固定价，不随高峰／闲时倍率浮动
        'glm-5-3-flash-260828': { hit: 0.23, miss: 0.8, out: 2.8, flat: true },
        // ★ DeepSeek-V4-Flash 正式版（deepseek-v4-flash-ga-260731 / 0731）：方舟刊例价（元 / 100 万 tokens）
        //   输入（缓存未命中）3 / 输出 9 / 缓存命中 0.1
        //   flat=true：固定价，不随高峰／闲时倍率浮动
        'deepseek-v4-flash-ga-260731': { hit: 0.1, miss: 3.0, out: 9.0, flat: true },
        // ★ OpenAI 兼容中转站（sta1n.ai）模型：终日均价（无高峰/闲时倍率）
        //   单位：元 / 100 万 tokens；perRequest 为固定价（元/请求）
        '[次][抗截断]gemini-3.8-flash': { hit: 0, miss: 0, out: 0, flat: true, perRequest: 0.025 },
        '[kiro]claude-opus-4-8': { hit: 0.35, miss: 3.5, out: 17.5, flat: true },
        '[kiro]claude-haiku-5-5': { hit: 0.021, miss: 0.21, out: 1.05, flat: true },
        '[asp]gemini-3.8-flash': { hit: 0.03, miss: 0.3, out: 1.5, flat: true },
        '[抗截断]gemini-3.8-flash': { hit: 0.03, miss: 0.3, out: 1.5, flat: true }
    };

    // バージョン接尾辞（-260915 等）が変わっても同じ単価を引けるよう前方一致で解決する
    var DSC_PRICE_PREFIX = [
        // ハイフン形（方舟の正式 ID）と、ドット形（一部の集約サイト表記）の両方を受ける
        ['doubao-seed-2-1-lite', 'doubao-seed-2-1-lite-260915'],
        ['doubao-seed-2.1-lite', 'doubao-seed-2-1-lite-260915'],
        ['doubao-seed-character', 'doubao-seed-character-260628'],
        ['doubao-seed-2-1-pro', 'doubao-seed-2-1-pro-260915'],
        ['doubao-seed-2-1-turbo', 'doubao-seed-2-1-turbo-260628'],
        ['doubao-seed-2-2-turbo', 'doubao-seed-2-2-turbo-261215'],
        ['doubao-seed-2.2-turbo', 'doubao-seed-2-2-turbo-261215'],
        ['doubao-seed-evolving', 'doubao-seed-evolving-latest-version'],
        ['coze-2-2-turbo', 'coze-2-2-turbo-261215'],
        ['coze-2.2-turbo', 'coze-2-2-turbo-261215'],
        ['deepseek-v4-flash-ga', 'deepseek-v4-flash-ga-260731'],
        ['deepseek-v4-1-flash-1214', 'deepseek-v4-1-flash-1214-261214'],
        ['deepseek-v4.1-flash-1214', 'deepseek-v4-1-flash-1214-261214'],
        ['glm-5-3-flash', 'glm-5-3-flash-260828']
    ];

    function dscPriceEntry(model) {
        var m = String(model || '').toLowerCase().trim();
        if (!m) return null;
        if (DSC_PRICE[m]) return DSC_PRICE[m];
        for (var i = 0; i < DSC_PRICE_PREFIX.length; i++) {
            if (m.indexOf(DSC_PRICE_PREFIX[i][0]) === 0) return DSC_PRICE[DSC_PRICE_PREFIX[i][1]];
        }
        // DeepSeek 系だけは従来どおり pro / flash へ寄せる
        if (m.indexOf('deepseek') === 0) {
            if (m.indexOf('pro') >= 0) return DSC_PRICE['deepseek-v4-pro'];
            return DSC_PRICE['deepseek-flash'];
        }
        // 豆包の他モデル（pro / turbo / 2.0-lite 等）は単価未登録なので null。
        // 数字を捏造しないため、呼び出し側は金額を出さない。
        return null;
    }
    
    // 中国の法定祝日（振替休日を含む）——毎年メンテナンス。記載のない年は週末のみで判定
    var DSC_HOLIDAYS = {
        '2025-01-01': 1,
        '2025-01-28': 1, '2025-01-29': 1, '2025-01-30': 1, '2025-01-31': 1,
        '2025-02-01': 1, '2025-02-02': 1, '2025-02-03': 1, '2025-02-04': 1,
        '2025-04-04': 1, '2025-04-05': 1, '2025-04-06': 1,
        '2025-05-01': 1, '2025-05-02': 1, '2025-05-03': 1, '2025-05-04': 1, '2025-05-05': 1,
        '2025-05-31': 1, '2025-06-01': 1, '2025-06-02': 1,
        '2025-10-01': 1, '2025-10-02': 1, '2025-10-03': 1, '2025-10-04': 1,
        '2025-10-05': 1, '2025-10-06': 1, '2025-10-07': 1, '2025-10-08': 1,
        '2026-01-01': 1, '2026-01-02': 1, '2026-01-03': 1,
        '2026-02-15': 1, '2026-02-16': 1, '2026-02-17': 1, '2026-02-18': 1,
        '2026-02-19': 1, '2026-02-20': 1, '2026-02-21': 1, '2026-02-22': 1, '2026-02-23': 1,
        '2026-04-04': 1, '2026-04-05': 1, '2026-04-06': 1,
        '2026-05-01': 1, '2026-05-02': 1, '2026-05-03': 1, '2026-05-04': 1, '2026-05-05': 1,
        '2026-06-19': 1, '2026-06-20': 1, '2026-06-21': 1,
        '2026-09-25': 1, '2026-09-26': 1, '2026-09-27': 1,
        '2026-10-01': 1, '2026-10-02': 1, '2026-10-03': 1, '2026-10-04': 1,
        '2026-10-05': 1, '2026-10-06': 1, '2026-10-07': 1
    };
    
    function dscBjNow() {
        var now = new Date();
        // すべて北京時間（UTC+8）に換算
        return new Date(now.getTime() + (now.getTimezoneOffset() + 480) * 60000);
    }
    
    function dscYmd(d) {
        var p = function (n) { return n < 10 ? '0' + n : '' + n; };
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    }
    
    // ピーク時間帯かどうか：月〜金（法定祝日を除く）09:00-12:00、14:00-18:00
    function dscIsPeakHour() {
        try {
            var bj = dscBjNow();
            var day = bj.getDay();                 // 0=周日 6=周六
            if (day === 0 || day === 6) return false;      // 週末は終日アイドル
            if (DSC_HOLIDAYS[dscYmd(bj)]) return false;    // 法定休日は終日アイドル
    
            var mins = bj.getHours() * 60 + bj.getMinutes();
            var morning = (mins >= 9 * 60 && mins < 12 * 60);   // 09:00-12:00
            var afternoon = (mins >= 14 * 60 && mins < 18 * 60); // 14:00-18:00
            return morning || afternoon;
        } catch (e) {
            return false;
        }
    }
    
    function dscPriceForModel(model) {
        return dscPriceEntry(model);
    }
    
    function dscCalcCost(u, model) {
        var t = dscNormalizeUsage(u);
        if (!t) return null;
        var hit = t.hit, miss = t.miss, out = t.out;
        var audio = Number(u.audioInputTokens) || 0;

        // ★ 単価は必ずモデル ID から引く（usage.model を優先）。
        //   単価未登録のモデルは金額を出さない（推測値を表示しない）。
        var price = dscPriceForModel(dscUsageModel(model, u));
        if (!price) return null;

        // ★ 固定价模型（按请求计费）：perRequest > 0 时优先按请求次数计费，
        //   即使 token 全 0 也能正确返回金额。
        if (price.perRequest != null && price.perRequest > 0) {
            var calls = Number(u.apiCalls) || 1;
            return { cost: price.perRequest * calls, peak: false, flat: true,
                     perRequest: price.perRequest, calls: calls,
                     hit: hit, miss: miss, out: out, audio: 0,
                     audioMiss: 0, audioHit: 0, prompt: t.prompt, total: t.total,
                     rHit: 0, rMiss: 0, rOut: 0 };
        }

        if (!hit && !miss && !out && !audio) return null;

        // ★ 段階（階層）料金：入力 token 数（prompt）で単価を選択する
        //   （例：doubao-seed-character は 32K を境に単価が切り替わる）
        //   price.tier = [{ max, hit, miss, out, label }, ...] を max 昇順で並べる。
        var rate = price;
        var tiered = false;
        var tierLabel = '';
        if (price.tier && price.tier.length) {
            tiered = true;
            rate = price.tier[price.tier.length - 1];   // 既定＝最大段階
            for (var ti = 0; ti < price.tier.length; ti++) {
                if (t.prompt <= price.tier[ti].max) { rate = price.tier[ti]; break; }
            }
            tierLabel = String(rate.label || '');
        }
        var rHit  = (rate.hit  != null) ? rate.hit  : price.hit;
        var rMiss = (rate.miss != null) ? rate.miss : price.miss;
        var rOut  = (rate.out  != null) ? rate.out  : price.out;
        var rAudio    = (rate.audio    != null) ? rate.audio    : price.audio;
        var rAudioHit = (rate.audioHit != null) ? rate.audioHit : price.audioHit;
        var rFlat = tiered ? true : !!price.flat;

        // ★ 音声入力：prompt_tokens に含まれて返るため、そのまま入力単価で
        //   積むと二重計上になる。未命中 → 命中 の順に音声分を差し引いてから
        //   音声単価（未登録なら未命中単価）で計上する。
        if (audio < 0) audio = 0;
        if (audio > t.prompt) audio = t.prompt;
        var audioRate = (rAudio == null) ? rMiss : rAudio;
        var audioHitRate = (rAudioHit == null) ? rHit : rAudioHit;
        // 音声分は「未命中 → 命中」の順に差し引く（テキスト分の単価を食い潰さない）
        var audioMiss = Math.min(audio, miss);
        var audioHit = Math.min(audio - audioMiss, hit);
        var missText = miss - audioMiss;
        var hitText = hit - audioHit;

        // flat=真のモデル（豆包 2.1-lite / seed-character）は終日同一単価：倍率を掛けない
        var flat = rFlat;
        var peak = flat ? false : dscIsPeakHour();
        var factor = flat ? 1 : (peak ? 2 : 1);

        // 4 区分をそれぞれ単価で計算してから合算する（まとめ算すると取りこぼす）
        // 単価は「元 / 100 万 tokens」。ナノ元の整数で累積し、浮動小数の誤差を排除する
        var nano =
            Math.round(hitText  * rHit  * factor * 1000) +
            Math.round(missText * rMiss * factor * 1000) +
            Math.round(audioMiss * audioRate    * factor * 1000) +
            Math.round(audioHit  * audioHitRate * factor * 1000) +
            Math.round(out      * rOut  * factor * 1000);
        var cost = nano / 1e9;

        return { cost: cost, peak: peak, flat: flat, tiered: tiered,
                 tierLabel: tierLabel,
                 hit: hit, miss: miss, out: out,
                 audio: audio, audioMiss: audioMiss, audioHit: audioHit,
                 prompt: t.prompt, total: t.total,
                 rHit: rHit, rMiss: rMiss, rOut: rOut };
    }

    function dscFmtCost(cost) {
        if (cost == null || isNaN(cost)) return '';
        if (cost === 0) return '0 ' + dscT('cost_currency_yuan');
        // 単価は「元 / 100 万 tokens」のため 1 回の翻訳は 0.00x 元台。
        // 丸めで有効数字が落ちないよう、金額帯ごとに表示桁を広げる
        if (cost < 0.0001) return cost.toFixed(8) + ' ' + dscT('cost_currency_yuan');
        if (cost < 0.01) return cost.toFixed(6) + ' ' + dscT('cost_currency_yuan');
        if (cost < 1) return cost.toFixed(4) + ' ' + dscT('cost_currency_yuan');
        return cost.toFixed(2) + ' ' + dscT('cost_currency_yuan');
    }
    
    function dscCostChipHtml(u, model) {
        if (dscHideUsage(model, u)) return '';
        var r = dscCalcCost(u, model);
        if (!r) return '';
        var tagTxt = r.perRequest
            ? dscT('リクエストごとの課金')
            : (r.tiered
                ? (r.tierLabel || dscT('cost_flat_rate'))
                : (r.flat ? dscT('cost_flat_rate') : (r.peak ? dscT('ピーク') : dscT('アイドル'))));
        var tip;
        if (r.perRequest) {
            tip = dscT('固定価格（リクエストごとの課金）：') + r.perRequest + ' ' + dscT('元/リクエスト') +
                ' · ' + dscT('今回の呼び出し') + ' ' + r.calls + ' ' + dscT('次');
            if (r.prompt) tip += ' · ' + dscT('入力') + ' ' + fmtTokNum(r.prompt) +
                ' / ' + dscT('出力') + ' ' + fmtTokNum(r.out);
        } else if (r.tiered) {
            // 段階料金：実際に適用された単価と計算式を tooltip に明示する
            tip = dscT('入力') + ' ' + fmtTokNum(r.prompt) + ' tokens → ' +
                dscT('単価（元/百万tokens）：') +
                dscT('未命中') + ' ' + r.rMiss + ' / ' +
                dscT('キャッシュ命中') + ' ' + r.rHit + ' / ' +
                dscT('出力') + ' ' + r.rOut;
            tip += ' · ' + dscT('命中') + ' ' + fmtTokNum(r.hit) +
                ' / ' + dscT('未命中') + ' ' + fmtTokNum(r.miss) +
                ' / ' + dscT('出力') + ' ' + fmtTokNum(r.out);
        } else if (r.flat) {
            tip = dscT('統一単価（時間帯による変動なし）：') +
                dscT('入力') + ' ' + fmtTokNum(r.hit + r.miss) +
                ' / ' + dscT('出力') + ' ' + fmtTokNum(r.out);
            // ★ 単価そのものも title に出す（金額だけでは妥当性を検算できないため）
            var pr = dscPriceForModel(dscUsageModel(model, u));
            if (pr && pr.miss != null) {
                tip += ' · ' + dscT('単価（元/百万tokens）：') +
                    dscT('未命中') + ' ' + pr.miss +
                    ' / ' + dscT('キャッシュ命中') + ' ' + pr.hit +
                    ' / ' + dscT('出力') + ' ' + pr.out;
                if (pr.audio != null) {
                    tip += ' / ' + dscT('音声入力') + ' ' + pr.audio +
                        (pr.audioHit != null ? ' (' + dscT('キャッシュ命中') + ' ' + pr.audioHit + ')' : '');
                }
                if (pr.cacheStoragePerKTokenHour != null) {
                    tip += ' · ' + dscT('キャッシュ保存単価（元/千tokens/時間）：') +
                        pr.cacheStoragePerKTokenHour;
                }
                if (pr.cacheStoragePerMTokenHour != null) {
                    tip += ' · ' + dscT('キャッシュ保存単価（元/百万tokens/時間）：') +
                        pr.cacheStoragePerMTokenHour;
                }
            }
        } else {
            tip = (r.peak ? dscT('ピーク') : dscT('アイドル')) + dscT('時間帯単価の計算（アイドル＝ピークの半額）：') +
                dscT('命中') + ' ' + fmtTokNum(r.hit) + ' / ' + dscT('未命中') + ' ' + fmtTokNum(r.miss) +
                ' / ' + dscT('出力') + ' ' + fmtTokNum(r.out);
        }
        if (r.audio > 0) {
            tip += ' · ' + dscT('音声入力') + ' ' + fmtTokNum(r.audio);
        }
        var costTxt = r.tiered
            ? (r.cost.toFixed(6) + ' ' + dscT('cost_currency_yuan'))
            : dscFmtCost(r.cost);
        return '<span class="dsc-cost-chip" title="' + escapeHtml(tip) + '">' +
            '<span class="ic">💰</span>' +
            '<span>' + costTxt + '</span>' +
            '<span class="dsc-cost-tag">' + tagTxt + '</span>' +
            '</span>';
    }

    function dsUsageBlockHtml(u, model) {
        var chip = dsUsageChipHtml(u, model);
        if (!chip) return '';
        var costChip = dscCostChipHtml(u, model);
        return '<div class="dsc-msg-usage">' + chip + costChip + '</div>';
    }

    function b64EncodeUnicode(str) {
        try { return btoa(unescape(encodeURIComponent(str))); }
        catch (e) { return ''; }
    }
    function b64DecodeUnicode(str) {
        try { return decodeURIComponent(escape(atob(str))); }
        catch (e) { return ''; }
    }

    function isNearBottom(el, threshold) {
        if (!el) return true;
        var th = threshold || NEAR_BOTTOM_THRESHOLD;
        return (el.scrollHeight - el.scrollTop - el.clientHeight) < th;
    }

    function scrollToBottom(force) {
        var wrap = $('dscMessages');
        if (!wrap) return;
        if (!force && !isNearBottom(wrap, NEAR_BOTTOM_THRESHOLD)) return;

        // ★ KI-001：用户操作已取消的追底不许再执行
        var gen = dscScrollGen;

        function doScroll() {
            if (!wrap || gen !== dscScrollGen) return;
            var last = wrap.lastElementChild;
            if (last && last.classList && last.classList.contains('dsc-msg')) {
                var wr = wrap.getBoundingClientRect();
                var lr = last.getBoundingClientRect();
                wrap.scrollTop += (lr.bottom - wr.bottom);
            } else {
                wrap.scrollTop = wrap.scrollHeight;
            }
        }

        if (force) {
            doScroll();
            requestAnimationFrame(function () {
                doScroll();
                requestAnimationFrame(doScroll);
            });
            setTimeout(doScroll, 60);
            setTimeout(doScroll, 200);
        } else {
            requestAnimationFrame(function () {
                if (isNearBottom(wrap, NEAR_BOTTOM_THRESHOLD + 40)) {
                    doScroll();
                }
            });
        }
    }

    // ================= renderMarkdown =================
    // 方針：正規表現の置換連鎖で組み立てるのをやめ、2 段構成にする。
    //   ① ブロック層 … 行を走査して「フェンスコード / 見出し / 水平線 / 引用 / 表 / リスト / 段落」を切り出す
    //   ② インライン層 … 各ブロックの中身を左から 1 文字ずつ走査して「コードスパン / 強調 / 打消し /
    //                    リンク / 画像 / 自動リンク / 数式」を確定する
    // 置換の適用順に依存しないので、翻訳結果のように記号の入れ子が崩れたテキストでも構造が壊れない。
    // （旧実装は `<code>` の中の ** まで強調に変換する、表直後の > が効かない等の順序依存バグがあった）

    var MD_ESCAPABLE = '\\`*_{}[]()#+-.!>~|$';

    function mdIsBlank(line) { return /^[ \t]*$/.test(line); }

    // 行頭のタブのみ 4 スペースへ展開（本文中のタブはそのまま残す）
    function mdExpandTabs(line) {
        var head = line.match(/^[ \t]*/)[0];
        if (head.indexOf('\t') < 0) return line;
        return head.replace(/\t/g, '    ') + line.slice(head.length);
    }

    function mdIndentOf(line) {
        var m = /^ */.exec(mdExpandTabs(line));
        return m ? m[0].length : 0;
    }

    function mdRepeat(ch, n) {
        var s = '';
        for (var k = 0; k < n; k++) s += ch;
        return s;
    }

    // コードブロック（既存の .dsc-code-block / .dsc-code-copy 構造と data-raw は据え置き）
    //
    // ★ 本次修正（任务四：Markdown 代码展示）：
    //   1) 语言标识独立成角标，不再丢失 js / python 信息；
    //   2) 长代码（>14 行或 >1200 字符）默认折叠，点「コードを開く」才展开；
    //   3) 流式未闭合代码块带 is-streaming 中间态；展开状态记在 __dscCodeOpen，
    //      每帧重建 DOM 也不会把用户已经展开的代码折回去；
    //   4) 代码内容一律走 escapeHtml，< > & 不会被当成 HTML 解析。
    var MD_CODE_OPEN = window.__dscCodeOpen = window.__dscCodeOpen || {};

    function mdCodeHash(s) {
        var h = 5381;
        var t = String(s || '');
        for (var k = 0; k < t.length; k++) h = ((h * 33) ^ t.charCodeAt(k)) >>> 0;
        return h.toString(36);
    }

    // ---- 代码高亮（零依赖，逐字符扫描） ----
    // 目标：```js / ```python 等带语言标识的代码块按 token 上色；
    //       无语言标识 → 直接 escapeHtml，保持纯文本样式，绝不猜语言。
    var MD_HL_ALIAS = {
        js: 'js', javascript: 'js', jsx: 'js', mjs: 'js', ts: 'js', typescript: 'js', tsx: 'js',
        json: 'json', jsonc: 'json',
        py: 'py', python: 'py',
        sh: 'sh', bash: 'sh', shell: 'sh', zsh: 'sh', console: 'sh',
        dart: 'c', java: 'c', kotlin: 'c', kt: 'c', c: 'c', h: 'c', cc: 'c', cpp: 'c', hpp: 'c',
        cs: 'c', go: 'c', golang: 'c', rust: 'c', rs: 'c', swift: 'c', scala: 'c', php: 'c',
        sql: 'sql', yaml: 'yaml', yml: 'yaml', toml: 'sh', ini: 'sh',
        html: 'html', xml: 'html', svg: 'html', vue: 'html',
        css: 'css', scss: 'css', less: 'css'
    };

    var MD_HL_WORDS = {
        js: 'var let const function return if else for while do switch case break continue new delete typeof instanceof in of class extends super this try catch finally throw async await yield import export default from null undefined true false void static get set',
        json: 'true false null',
        py: 'def class return if elif else for while in not and or import from as try except finally raise with yield lambda pass break continue global nonlocal assert del async await True False None is self',
        sh: 'if then else elif fi for while do done case esac function return in local export readonly declare echo cd exit set unset trap source sudo',
        c: 'int long short char float double void bool boolean byte string var final const static public private protected class interface enum extends implements return if else for while do switch case break continue new delete this super null true false try catch finally throw throws import package using namespace struct union sizeof typedef async await func fn let mut impl trait pub match loop where yield',
        sql: 'select from where insert into update delete create table drop alter add index on join left right inner outer group by order having limit offset union all as and or not null is distinct count sum avg min max values set',
        yaml: 'true false null yes no on off',
        html: 'html head body div span a p ul ol li table tr td th img svg path script style link meta input button form section header footer nav',
        css: 'important px em rem vh vw flex grid block none absolute relative'
    };

    function mdHlWordSet(key) {
        var set = Object.create(null);
        var arr = (MD_HL_WORDS[key] || MD_HL_WORDS.c || '').split(' ');
        for (var i = 0; i < arr.length; i++) if (arr[i]) set[arr[i]] = 1;
        return set;
    }

    function mdHlIsId(ch) { return /[A-Za-z0-9_$\u00C0-\uFFFF]/.test(ch); }

    function mdHighlight(raw, lang) {
        var key = MD_HL_ALIAS[String(lang || '').toLowerCase()];
        if (!key) return escapeHtml(raw);
        var words = mdHlWordSet(key);
        var hash = (key === 'py' || key === 'sh' || key === 'yaml');
        var text = String(raw == null ? '' : raw);
        var n = text.length;
        var out = '';
        var i = 0;

        while (i < n) {
            var ch = text.charAt(i);
            var two = text.substr(i, 2);

            // 行コメント（# 系）
            if (hash && ch === '#') {
                var e1 = text.indexOf('\n', i);
                if (e1 < 0) e1 = n;
                out += '<span class="md-tk-c">' + escapeHtml(text.slice(i, e1)) + '</span>';
                i = e1;
                continue;
            }
            // 行コメント（//）
            if (!hash && two === '//') {
                var e2 = text.indexOf('\n', i);
                if (e2 < 0) e2 = n;
                out += '<span class="md-tk-c">' + escapeHtml(text.slice(i, e2)) + '</span>';
                i = e2;
                continue;
            }
            // ブロックコメント
            if (!hash && two === '/*') {
                var e3 = text.indexOf('*/', i + 2);
                e3 = e3 < 0 ? n : e3 + 2;
                out += '<span class="md-tk-c">' + escapeHtml(text.slice(i, e3)) + '</span>';
                i = e3;
                continue;
            }
            // 文字列
            if (ch === '"' || ch === "'" || ch === '`') {
                var j = i + 1;
                while (j < n) {
                    var cj = text.charAt(j);
                    if (cj === '\\') { j += 2; continue; }
                    if (cj === ch) { j++; break; }
                    if (cj === '\n' && ch !== '`') break;
                    j++;
                }
                out += '<span class="md-tk-s">' + escapeHtml(text.slice(i, j)) + '</span>';
                i = j;
                continue;
            }
            // 数値
            if (/[0-9]/.test(ch)) {
                var k = i;
                while (k < n && /[0-9a-fA-FxX._]/.test(text.charAt(k))) k++;
                out += '<span class="md-tk-n">' + escapeHtml(text.slice(i, k)) + '</span>';
                i = k;
                continue;
            }
            // 識別子 / キーワード
            if (mdHlIsId(ch)) {
                var m = i;
                while (m < n && mdHlIsId(text.charAt(m))) m++;
                var w = text.slice(i, m);
                out += words[w]
                    ? '<span class="md-tk-k">' + escapeHtml(w) + '</span>'
                    : escapeHtml(w);
                i = m;
                continue;
            }
            out += escapeHtml(ch);
            i++;
        }
        return out;
    }

    function mdCodeBlockHtml(code, info, opts) {
        var raw = String(code == null ? '' : code);
        var lang = String(info || '').trim().split(/[ \t]+/)[0] || '';
        var langSafe = lang.replace(/[^A-Za-z0-9_+#.-]/g, '');
        var cls = langSafe ? ' class="language-' + langSafe + '"' : '';
        var lineCount = raw.split('\n').length;
        var longCode = lineCount > 14 || raw.length > 1200;
        var key = 'c' + mdCodeHash(raw);
        var opened = !!MD_CODE_OPEN[key];
        var streaming = !!(opts && opts.closed === false);
        var collapsed = longCode && !opened;
        var foldBtn = longCode
            ? '<button class="dsc-code-fold" type="button" data-code-key="' + key + '">' +
              dscT(collapsed ? 'コードを開く' : 'コードを畳む') + '</button>'
            : '';
        var langTag = (langSafe || streaming)
            ? '<span class="dsc-code-lang">' + (langSafe ? escapeHtml(langSafe) : '') +
              (streaming ? '<i class="dsc-code-live">生成中</i>' : '') + '</span>'
            : '';
        return '<div class="dsc-code-block' + (collapsed ? ' is-collapsed' : '') +
            (streaming ? ' is-streaming' : '') + '">' +
            langTag +
            '<button class="dsc-code-copy" type="button" data-raw="' + b64EncodeUnicode(raw) + '">📋 ' + dscT('コピー') + '</button>' +
            '<pre><code' + cls + '>' + mdHighlight(raw, langSafe) + '</code></pre>' +
            foldBtn +
            '</div>';
    }

    // ---- 表 ----
    function mdSplitRow(line) {
        var s = mdExpandTabs(line).trim();
        if (s.charAt(0) === '|') s = s.slice(1);
        if (s.charAt(s.length - 1) === '|' && s.charAt(s.length - 2) !== '\\') s = s.slice(0, -1);
        var cells = [];
        var cur = '';
        var tick = 0; // 代码 span 内的竖线不切格：`ls | grep x` 必须留在一个格子里
        for (var k = 0; k < s.length; k++) {
            var c = s.charAt(k);
            if (c === '\\' && s.charAt(k + 1) === '|') { cur += '|'; k++; continue; }
            if (c === '`') {
                var run = 1;
                while (s.charAt(k + run) === '`') run++;
                if (tick === 0) tick = run;
                else if (tick === run) tick = 0;
                cur += mdRepeat('`', run);
                k += run - 1;
                continue;
            }
            if (c === '|' && tick === 0) { cells.push(cur.trim()); cur = ''; continue; }
            cur += c;
        }
        cells.push(cur.trim());
        return cells;
    }

    // 纯数字单元格（含千分位、小数、百分号）；有显式对齐时不干预
    var MD_NUM_CELL = /^[-+]?[0-9][0-9,]*(?:\.[0-9]+)?%?$/;
    // 公式单元格：无中文字符且含数学运算符/希腊字母/LaTeX 命令，命中后挂 is-math
    var MD_MATH_HINT = /[=≈≠≤≥±√∫∬∑∞πΔλμσθ]|\^|\\(?:frac|sqrt|sum|int|cdot|times|div|pm|le|ge|neq|pi)\b|\$[^$]+\$/;
    function mdCellClass(raw, align) {
        var t = String(raw == null ? '' : raw).trim();
        var cls = [];
        if (!align && t && t.length <= 24 && MD_NUM_CELL.test(t)) cls.push('is-num');
        if (t && t.length <= 160 && !/[\u4e00-\u9fff]/.test(t) && MD_MATH_HINT.test(t)) cls.push('is-math');
        return cls.length ? ' class="' + cls.join(' ') + '"' : '';
    }

    function mdIsDelimRow(line) {
        var s = mdExpandTabs(line).trim();
        if (s.indexOf('-') < 0) return false;
        return /^\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?$/.test(s);
    }

    function mdIsTableStart(lines, i) {
        if (i + 1 >= lines.length) return false;
        var head = mdExpandTabs(lines[i]);
        if (head.indexOf('|') < 0) return false;
        if (!mdIsDelimRow(lines[i + 1])) return false;
        // 列数以表头为准：分隔行列数写多写少都不再把整张表降级成裸文字
        return mdSplitRow(head).length >= 1;
    }

    function mdParseTable(lines, i) {
        var head = mdSplitRow(lines[i]);
        var rawAligns = mdSplitRow(lines[i + 1]);
        var aligns = [];
        for (var ac = 0; ac < head.length; ac++) {
            var acv = rawAligns[ac] || '';
            var al = acv.charAt(0) === ':';
            var ar = acv.charAt(acv.length - 1) === ':';
            aligns.push((al && ar) ? 'center' : ar ? 'right' : al ? 'left' : '');
        }
        var j = i + 2;
        var rows = [];
        while (j < lines.length) {
            var ln = mdExpandTabs(lines[j]);
            if (mdIsBlank(ln) || ln.indexOf('|') < 0) break;
            if (/^ {0,3}(`{3,}|~{3,}|#{1,6}[ \t])/.test(ln)) break;
            rows.push(mdSplitRow(ln));
            j++;
        }
        /* 列数类供 CSS 按列数分档字号：不横滑的前提下，列越多字越小，保证每列放得下字 */
        var colN = head.length;
        var colCls = ' dsc-tbl-c' + (colN > 7 ? 7 : colN);
        /* 一律保持原多列表格形态，不改列数、不换结构：
           窄屏由 CSS 给 zoom 系数 + JS 精确设宽，表内比例不变，
           每行字数只由「逻辑列宽 / 逻辑字号」决定。 */
        var html = '<div class="dsc-table-wrap' + colCls + '"><div class="dsc-table-scroll"><table><thead><tr>';
        for (var c = 0; c < head.length; c++) {
            html += '<th scope="col"' + (aligns[c] ? ' style="text-align:' + aligns[c] + '"' : '') + '>' +
                mdInline(head[c]) + '</th>';
        }
        html += '</tr></thead><tbody>';
        for (var r = 0; r < rows.length; r++) {
            html += '<tr>';
            for (var k = 0; k < head.length; k++) {
                var rawCell = rows[r][k] === undefined ? '' : rows[r][k];
                html += '<td' + mdCellClass(rawCell, aligns[k]) +
                    (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') +
                    '>' + mdInline(rawCell) + '</td>';
            }
            html += '</tr>';
        }
        html += '</tbody></table></div></div>';
        return { html: html, next: j };
    }

    // ---- リスト ----
    var MD_LIST_MARK = /^( *)([-*+]|\d{1,9}[.)])([ \t]+)([\s\S]*)$/;

    function mdStripSingleP(html) {
        var m = html.match(/^<p>([\s\S]*)<\/p>$/);
        if (!m) return html;
        return /<p>|<\/p>/.test(m[1]) ? html : m[1];
    }

    function mdParseList(lines, start) {
        var first = mdExpandTabs(lines[start]).match(MD_LIST_MARK);
        var baseIndent = first[1].length;
        var ordered = /\d/.test(first[2]);
        var startNum = ordered ? parseInt(first[2], 10) : 1;
        var markerWidth = first[1].length + first[2].length + first[3].length;
        var items = [];
        var i = start;
        var n = lines.length;
        var loose = false;

        while (i < n) {
            var raw = mdExpandTabs(lines[i]);

            if (mdIsBlank(raw)) {
                var j = i + 1;
                while (j < n && mdIsBlank(mdExpandTabs(lines[j]))) j++;
                if (j >= n) { i = j; break; }
                var nm = mdExpandTabs(lines[j]).match(MD_LIST_MARK);
                if (nm && nm[1].length === baseIndent && /\d/.test(nm[2]) === ordered) {
                    loose = true;
                    i = j;
                    continue;
                }
                if (mdIndentOf(lines[j]) > baseIndent) {
                    if (items.length) { items[items.length - 1].lines.push(''); loose = true; }
                    i = j;
                    continue;
                }
                break;
            }

            var m = raw.match(MD_LIST_MARK);
            if (m && m[1].length === baseIndent && /\d/.test(m[2]) === ordered) {
                items.push({ lines: [m[4]] });
                i++;
                continue;
            }
            if (m && m[1].length < baseIndent) break;

            if (mdIndentOf(lines[i]) > baseIndent) {
                if (!items.length) break;
                var strip = Math.min(mdIndentOf(lines[i]), markerWidth);
                items[items.length - 1].lines.push(raw.slice(strip));
                i++;
                continue;
            }
            // 同じ深さで別種の記号（ul ↔ ol）に切り替わったら別リストとして返す
            break;
        }

        var html = '';
        for (var it = 0; it < items.length; it++) {
            var content = items[it].lines.join('\n').replace(/\s+$/, '');
            var task = content.match(/^\[([ xX])\][ \t]+/);
            var check = '';
            if (task) {
                check = '<input type="checkbox" disabled' +
                    (task[1].toLowerCase() === 'x' ? ' checked' : '') +
                    ' style="margin-right:0.45em;vertical-align:middle">';
                content = content.slice(task[0].length);
            }
            // 項目内に別ブロック（ネストリスト・空行段落・フェンス・引用・表）があるかで描き分ける
            var hasBlock = /\n[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/.test(content) ||
                /\n[ \t]*\n/.test(content) ||
                /(^|\n)[ \t]*(?:`{3,}|~{3,}|>|\|)/.test(content);
            var body = hasBlock ? mdBlocks(content.split('\n'), { tight: !loose }) : mdInline(content);
            if (!loose) body = mdStripSingleP(body);
            html += '<li>' + check + body + '</li>';
        }

        var tag = ordered ? 'ol' : 'ul';
        var startAttr = (ordered && startNum !== 1) ? ' start="' + startNum + '"' : '';
        return { html: '<' + tag + startAttr + '>' + html + '</' + tag + '>', next: i };
    }

    // ---- ブロック層 ----
    function mdBlocks(lines, opts) {
        var tight = !!(opts && opts.tight);
        var out = [];
        var i = 0;
        var n = lines.length;

        while (i < n) {
            var line = mdExpandTabs(lines[i]);
            if (mdIsBlank(line)) { i++; continue; }

            // ---- HTML 折叠块 <details><summary>…</summary>正文</details> ----
            // 模型经常用 HTML 折叠语法包裹长代码 / 长表格 / 长清单；
            // 旧实现走到段落分支，把 <details> 与 <summary> 原样转义，
            // 用户看到的就是「折叠代码直接显示成代码」。这里识别为真正的折叠结构，
            // 内部再递归按 Markdown 渲染。
            var dOpen = line.match(/^\s*<details\b[^>]*>([\s\S]*)$/i);
            if (dOpen) {
                var dInner = [dOpen[1]];
                var dClosed = /<\/details>/i.test(dOpen[1]);
                i++;
                while (!dClosed && i < n) {
                    var dLine = lines[i];
                    var dCut = dLine.search(/<\/details>/i);
                    if (dCut >= 0) {
                        dInner.push(dLine.slice(0, dCut));
                        dClosed = true;
                    } else {
                        dInner.push(dLine);
                    }
                    i++;
                }
                var dText = dInner.join('\n').replace(/<\/details>[\s\S]*$/i, '');
                var dSm = dText.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i);
                var dTitle = dSm ? dSm[1].trim() : dscT('詳細を開く');
                var dBody = dSm ? dText.replace(dSm[0], '') : dText;
                out.push('<details class="dsc-md-details"' + (dClosed ? '' : ' open') + '>' +
                    '<summary>' + mdInline(dTitle) + '</summary>' +
                    '<div class="dsc-md-details-body">' +
                    mdBlocks(dBody.split('\n')) +
                    '</div></details>');
                continue;
            }

            // フェンスコードブロック（``` と ~~~、閉じ忘れは末尾まで）
            var f = line.match(/^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/);
            if (f && !(f[2].charAt(0) === '`' && f[3].indexOf('`') >= 0)) {
                var fch = f[2].charAt(0);
                var flen = f[2].length;
                var info = f[3].trim();
                var buf = [];
                i++;
                var closed = false;
                while (i < n) {
                    var cm = mdExpandTabs(lines[i]).match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
                    if (cm && cm[1].charAt(0) === fch && cm[1].length >= flen) { i++; closed = true; break; }
                    buf.push(lines[i]);
                    i++;
                }
                out.push(mdCodeBlockHtml(buf.join('\n'), info, { closed: closed }));
                continue;
            }

            // 見出し（# の後に半角/全角スペース、または行末）
            var h = line.match(/^ {0,3}(#{1,6})(?:[ \t\u3000]+(.*?))?[ \t\u3000]*$/);
            if (h) {
                var lv = h[1].length;
                var htxt = (h[2] || '').replace(/[ \t]+#+[ \t]*$/, '').trim();
                out.push('<h' + lv + '>' + mdInline(htxt) + '</h' + lv + '>');
                i++;
                continue;
            }

            // 水平線
            if (/^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line)) {
                out.push('<hr>');
                i++;
                continue;
            }

            // 引用（> 行 + CommonMark の lazy 継続）
            if (/^ {0,3}>/.test(line)) {
                var qbuf = [];
                while (i < n) {
                    var ql = mdExpandTabs(lines[i]);
                    var qm = ql.match(/^ {0,3}> ?([\s\S]*)$/);
                    if (qm) { qbuf.push(qm[1]); i++; continue; }
                    if (!mdIsBlank(ql) && qbuf.length &&
                        !/^ {0,3}(?:#{1,6}[ \t]|`{3,}|~{3,}|[-*+][ \t]|\d{1,9}[.)][ \t]|\|)/.test(ql)) {
                        qbuf.push(ql);
                        i++;
                        continue;
                    }
                    break;
                }
                out.push('<blockquote>' + mdBlocks(qbuf) + '</blockquote>');
                continue;
            }

            // 表
            if (mdIsTableStart(lines, i)) {
                var tb = mdParseTable(lines, i);
                out.push(tb.html);
                i = tb.next;
                continue;
            }

            // リスト
            if (MD_LIST_MARK.test(line)) {
                var ls = mdParseList(lines, i);
                out.push(ls.html);
                i = ls.next;
                continue;
            }

            // 段落
            var pbuf = [line];
            i++;
            while (i < n) {
                var pl = mdExpandTabs(lines[i]);
                if (mdIsBlank(pl)) break;
                if (/^ {0,3}(?:#{1,6})(?:[ \t\u3000]|$)/.test(pl)) break;
                if (/^ {0,3}(?:`{3,}|~{3,})/.test(pl)) break;
                if (/^ {0,3}>/.test(pl)) break;
                if (/^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(pl)) break;
                if (MD_LIST_MARK.test(pl)) break;
                if (mdIsTableStart(lines, i)) break;
                pbuf.push(pl);
                i++;
            }
            var phtml = mdInline(pbuf.join('\n'));
            out.push(tight ? phtml : '<p>' + phtml + '</p>');
        }

        return out.join('');
    }

    // ---- インライン層 ----
    function mdParseLinkAt(s, start) {
        // s.charAt(start) === '['
        var n = s.length;
        var depth = 0;
        var k = start;
        var textEnd = -1;
        while (k < n) {
            var c = s.charAt(k);
            if (c === '\\') { k += 2; continue; }
            if (c === '[') depth++;
            else if (c === ']') { depth--; if (depth === 0) { textEnd = k; break; } }
            k++;
        }
        if (textEnd < 0 || s.charAt(textEnd + 1) !== '(') return null;

        var d = 1;
        var m = textEnd + 2;
        while (m < n) {
            var cc = s.charAt(m);
            if (cc === '\\') { m += 2; continue; }
            if (cc === '(') d++;
            else if (cc === ')') { d--; if (d === 0) break; }
            m++;
        }
        if (d !== 0) return null;

        var inner = s.slice(textEnd + 2, m).trim();
        var url = inner;
        var title = '';
        var tq = inner.match(/^(.*?)[ \t]+["']([\s\S]*)["'][ \t]*$/);
        if (tq && tq[1]) { url = tq[1].trim(); title = tq[2]; }
        if (url.charAt(0) === '<' && url.charAt(url.length - 1) === '>') url = url.slice(1, -1);

        return { text: s.slice(start + 1, textEnd), url: url, title: title, end: m + 1 };
    }

    function mdParseEmphasis(s, i) {
        var ch = s.charAt(i);
        var n = s.length;
        var run = 1;
        while (i + run < n && s.charAt(i + run) === ch) run++;
        if (ch === '~' && run < 2) return null;

        var maxLen = Math.min(run, 3);
        for (var len = maxLen; len >= 1; len--) {
            if (ch === '~' && len < 2) continue;
            var after = s.charAt(i + len);
            if (after === '' || after === ' ' || after === '\t' || after === '\n') continue;
            if (ch === '_' && i > 0 && /[0-9A-Za-z]/.test(s.charAt(i - 1))) continue;

            var delim = mdRepeat(ch, len);
            var from = i + len;
            var close = -1;
            while (true) {
                var at = s.indexOf(delim, from);
                if (at < 0) break;
                var prev = s.charAt(at - 1);
                if (prev === ' ' || prev === '\t' || prev === '\n') { from = at + 1; continue; }
                if (ch === '_' && /[0-9A-Za-z]/.test(s.charAt(at + len) || '')) { from = at + 1; continue; }
                close = at;
                break;
            }
            if (close < 0) continue;

            var inner = s.slice(i + len, close);
            if (!inner) continue;
            var innerHtml = mdInline(inner);
            var html;
            if (ch === '~') html = '<del>' + innerHtml + '</del>';
            else if (len === 3) html = '<strong><em>' + innerHtml + '</em></strong>';
            else if (len === 2) html = '<strong>' + innerHtml + '</strong>';
            else html = '<em>' + innerHtml + '</em>';
            return { html: html, end: close + len };
        }
        return null;
    }

    // DeepSeek 官方图片搜索的临时直链（search-image.deepseeksvc.com/image/k1.…）
    // 没有图片扩展名：靠 host + /image/ 路径识别。模型只贴裸 URL 或写成
    // [文字](url) 时，下面两处判定靠它把外链直接渲染成 <img>，不退化成文字链接。
    function dscIsSearchImageUrl(u) {
        return /^https?:\/\/search-image\.deepseeksvc\.com\/image\//i.test(String(u || '').trim());
    }

    // 搜索结果里的外链图片统一走本机代理：很多 CDN 有防盗链，
    // 浏览器直接加载会显示破图；代理失败时先试一次直连，再失败显示占位。
    function dscImageProxyUrl(u) {
        u = String(u || '').trim();
        if (!u) return u;
        if (u.indexOf('/api/doubao/search/image') === 0) return u;
        if (!/^https?:\/\//i.test(u)) return u;
        try {
            if (new URL(u, location.href).origin === location.origin) return u;
        } catch (e) {}
        return '/api/doubao/search/image?u=' + encodeURIComponent(u);
    }
    // 占位图（tools/gen_img_placeholder.py 生成，六语 × 明暗共 12 张 SVG）：
    // 按当前界面语言 + 系统深浅色挑一张，失败时直接换 <img> 的 src。
    function dscImgPlaceholderSrc() {
        var lang = 'zh';
        try {
            if (window.I18N && typeof window.I18N.getLang === 'function') {
                lang = window.I18N.getLang() || 'zh';
            }
        } catch (e) {}
        if (['zh', 'en', 'ja', 'ko', 'ru', 'fr'].indexOf(lang) < 0) lang = 'zh';
        var dark = false;
        try {
            dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
        } catch (e) {}
        return '/img/img-placeholder-' + lang + (dark ? '-dark' : '') + '.svg';
    }
    window.dscImgFallback = function (img) {
        try {
            // 代理失败先试一次直连原始地址（有的站只对代理出口防盗链）；
            // 还是失败就换成占位图（旧版是一行「图片加载失败」灰字，太单调）。
            // 旧版在这里放「查看原图」链接 —— 图搜临时直链失效后点开只会看到
            // 一段 404 的 JSON（Image not found），对用户毫无意义，已移除。
            var orig = img.getAttribute('data-orig') || '';
            if (!img.getAttribute('data-retried') && /^https?:\/\//i.test(orig)
                && img.src && img.src.indexOf('/api/') >= 0) {
                img.setAttribute('data-retried', '1');
                img.src = orig;
                return;
            }
            var label = '图片加载失败';
            try {
                if (window.I18N && typeof window.I18N.t === 'function') {
                    label = window.I18N.t('图片加载失败');
                }
            } catch (e) {}
            // 占位图自己也加载不出来（文件缺失等）：退回纯文字，且不再换图，避免死循环
            if (img.getAttribute('data-ph') === '1') {
                img.style.display = 'none';
                var tip = document.createElement('span');
                tip.className = 'dsc-md-img-fail';
                tip.textContent = label;
                tip.style.cssText = 'display:inline-block;padding:2px 8px;border:1px dashed rgba(255,255,255,.22);border-radius:8px;color:#94a3b8;font-size:12px';
                if (img.parentNode) img.parentNode.insertBefore(tip, img.nextSibling);
                return;
            }
            img.setAttribute('data-ph', '1');
            // 占位图不当正文图：去掉 .dsc-md-img（点击开灯箱的钩子），并清掉
            // data-orig，免得灯箱去加载已经失效的原地址。
            img.removeAttribute('style');
            img.removeAttribute('data-orig');
            img.className = 'dsc-md-img-ph';
            img.alt = label;
            img.title = label;
            img.src = dscImgPlaceholderSrc();
        } catch (e) {}
    };

    // data:image/png;base64,... → png（jpeg 归一成 jpg，svg+xml 归一成 svg）
    function dscDataUriExt(u) {
        var m = /^data:image\/([a-z0-9.+-]+)/i.exec(String(u || ''));
        if (!m) return '';
        var e = m[1].toLowerCase();
        if (e === 'jpeg' || e === 'pjpeg') return 'jpg';
        if (e === 'svg+xml') return 'svg';
        if (e === 'x-icon' || e === 'vnd.microsoft.icon') return 'ico';
        return e;
    }

    // 图片 URL 指纹：判断两个地址是不是「同一张图的不同尺寸」。
    // 字节系 CDN 会把同一份资产挂不同的变换段
    //   .../a1b2c3~tplv-xv4ileqgde-cpq:q30.image        （压缩预览）
    //   .../a1b2c3~tplv-xv4ileqgde-resize:800:800.image  （大图）
    // 去掉变换段、尺寸后缀、查询串与图片扩展名后指纹相同。
    function dscImgFingerprint(u) {
        var s = String(u || '').trim();
        if (!s) return '';
        var pm = /^\/api\/doubao\/search\/image\?u=([^&]+)/i.exec(s);
        if (pm) { try { s = decodeURIComponent(pm[1]); } catch (e) { s = pm[1]; } }
        else {
            // ?h=<hash> 是本地稳定地址：hash 本身就是这张图的指纹。
            // 不能像 ?u= 那样把查询串裁掉，否则所有图会得到同一个指纹，
            // 同一条消息里的多张图会被误判成重复只剩第一张。
            var ph = /^\/api\/doubao\/search\/image\?h=([0-9a-f]+)/i.exec(s);
            if (ph) return 'imghash:' + ph[1].toLowerCase();
        }
        s = s.toLowerCase();
        var q = s.indexOf('?'); if (q >= 0) s = s.slice(0, q);
        var h = s.indexOf('#'); if (h >= 0) s = s.slice(0, h);
        s = s.replace(/~tplv-[^\/]*/g, '');
        s = s.replace(/[_\-@]\d{2,4}[x×]\d{2,4}/g, '');
        s = s.replace(/\.(image|img|jpe?g|png|webp|gif|avif|heic)$/g, '');
        return s;
    }

    // 同一条消息内的图片去重表（每次 renderMarkdown 全量重绘时重置）。
    var _mdImgSeen = null;

    function mdImageHtml(u, alt, title) {
        var fp = dscImgFingerprint(u);
        if (fp && _mdImgSeen) {
            if (_mdImgSeen[fp]) {
                // 同一张图在同一条消息里重复出现：模型把缩略图和原图都输出，
                // 或者写完 ![](url) 又贴了一遍裸 URL。只保留第一张。
                return '';
            }
            _mdImgSeen[fp] = 1;
        }
        var proxied = dscImageProxyUrl(u);
        // ★ 图片本体即交互入口：点一下开灯箱（全屏预览 + 下载 + 关闭）。
        //   不再在图下渲染「放大 / 下载」两个按钮：灯箱里能力完全覆盖，
        //   图下多一行按钮纯属重复，还每张图多占一行高度。
        return '<span class="dsc-md-fig">'
            + '<img class="dsc-md-img" src="' + escapeHtml(proxied) + '" data-orig="' + escapeHtml(u) + '" alt="' + escapeHtml(alt || '') + '"' +
            (title ? ' title="' + escapeHtml(title) + '"' : '') +
            ' style="max-width:100%;max-height:360px;border-radius:8px;display:block;margin:8px 0;object-fit:contain" decoding="async" referrerpolicy="no-referrer" onerror="dscImgFallback(this)">'
            + '</span>';
    }

    function mdInline(s) {
        s = String(s == null ? '' : s);
        var out = '';
        var i = 0;
        var n = s.length;

        while (i < n) {
            var ch = s.charAt(i);

            // 改行（チャット本文なので段落内の改行はそのまま <br> で見せる）
            if (ch === '\n') { out += '<br>'; i++; continue; }

            // バックスラッシュエスケープ
            if (ch === '\\' && i + 1 < n && MD_ESCAPABLE.indexOf(s.charAt(i + 1)) >= 0) {
                out += escapeHtml(s.charAt(i + 1));
                i += 2;
                continue;
            }

            // 数式（$...$ / $$...$$）：中身は書き換えず素通しする（強調に食われるのを防ぐ）
            if (ch === '$') {
                var dbl = s.charAt(i + 1) === '$';
                var q = dbl ? '$$' : '$';
                var cAt = s.indexOf(q, i + q.length);
                if (cAt > i + q.length - 1) {
                    out += escapeHtml(s.slice(i, cAt + q.length));
                    i = cAt + q.length;
                    continue;
                }
            }

            // コードスパン（` の連続数と同数で閉じる）
            if (ch === '`') {
                var crun = 1;
                while (i + crun < n && s.charAt(i + crun) === '`') crun++;
                var cfence = mdRepeat('`', crun);
                var cc2 = s.indexOf(cfence, i + crun);
                if (cc2 >= 0) {
                    var code = s.slice(i + crun, cc2);
                    if (code.length > 2 && code.charAt(0) === ' ' && code.charAt(code.length - 1) === ' ' && code.trim()) {
                        code = code.slice(1, -1);
                    }
                    out += '<code>' + escapeHtml(code) + '</code>';
                    i = cc2 + crun;
                    continue;
                }
                out += escapeHtml(cfence);
                i += crun;
                continue;
            }

            // 画像
            if (ch === '!' && s.charAt(i + 1) === '[') {
                var img = mdParseLinkAt(s, i + 1);
                if (img) {
                    out += mdImageHtml(img.url, img.text, img.title);
                    i = img.end;
                    continue;
                }
            }

            // リンク
            if (ch === '[') {
                var lnk = mdParseLinkAt(s, i);
                if (lnk) {
                    // 兼容模型旧输出：把“查看原图/代理图片”链接直接变成可见图片。
                    // 用户要的是打开就能看到图，不是再点一次链接。
                    var linkText = String(lnk.text || '').trim();
                    var mustInline = /^\/api\/doubao\/search\/image\?/i.test(lnk.url) ||
                        dscIsSearchImageUrl(lnk.url) ||
                        /\.(png|jpe?g|webp|gif|avif|image)(\?|#|$)/i.test(lnk.url) ||
                        /查看原图|view original|original image|元の画像|원본\s*보기|оригинал|voir l'original/i.test(linkText);
                    if (mustInline) {
                        out += mdImageHtml(lnk.url, linkText || '图片', lnk.title);
                        i = lnk.end;
                        continue;
                    }
                    out += '<a href="' + escapeHtml(lnk.url) + '" target="_blank" rel="noopener"' +
                        (lnk.title ? ' title="' + escapeHtml(lnk.title) + '"' : '') + '>' +
                        mdInline(lnk.text) + '</a>';
                    i = lnk.end;
                    continue;
                }
            }

            // 自動リンク <https://...>
            if (ch === '<') {
                var am = s.slice(i).match(/^<((?:https?|mailto):[^>\s]+)>/);
                if (am) {
                    out += '<a href="' + escapeHtml(am[1]) + '" target="_blank" rel="noopener">' +
                        escapeHtml(am[1].replace(/^mailto:/, '')) + '</a>';
                    i += am[0].length;
                    continue;
                }
            }

            // 強調 / 打消し
            if (ch === '*' || ch === '_' || ch === '~') {
                var em = mdParseEmphasis(s, i);
                if (em) { out += em.html; i = em.end; continue; }
                var erun = 1;
                while (i + erun < n && s.charAt(i + erun) === ch) erun++;
                out += escapeHtml(mdRepeat(ch, erun));
                i += erun;
                continue;
            }

            // 裸 URL
            if ((ch === 'h' || ch === 'H') && /^https?:\/\//i.test(s.slice(i, i + 8))) {
                var before = i === 0 ? ' ' : s.charAt(i - 1);
                // 日本語（ひらがな・カタカナ・漢字）の直後に URL が続くケースも拾う
                if (/[\s(（\[<"'、。，：:|\u3040-\u30FF\u4E00-\u9FFF]/.test(before)) {
                    var um = s.slice(i).match(/^https?:\/\/[^\s<>"'`]+/i);
                    if (um) {
                        var url = um[0].replace(/[.,;:!?、。，）)\]】」』]+$/, '');
                        // 模型偶尔会丢掉 Markdown 图片语法，只留裸图片 URL；
                        // 这里也直接渲染成图片，避免用户还要点链接。
                        var bareImg = /^\/api\/doubao\/search\/image\?/i.test(url) ||
                            dscIsSearchImageUrl(url) ||
                            /\.(png|jpe?g|webp|gif|avif|image)(\?|#|$)/i.test(url);
                        if (bareImg) out += mdImageHtml(url, '图片');
                        else out += '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener">' + escapeHtml(url) + '</a>';
                        i += url.length;
                        continue;
                    }
                }
            }

            out += escapeHtml(ch);
            i++;
        }
        return out;
    }

    // 直近 1 件だけ結果を保持する（同じ文字列の再描画＝スクロールや再レンダリング時に効く）
    var _mdCacheKey = null;
    var _mdCacheVal = '';

    // ============================================================
    // ★ 本文の増分追記（「抽搐・鬼畜」の根治）
    //   従来は毎回 t.bubbleEl.innerHTML = renderMarkdown(...) で
    //   バブル全体を作り直していた。テキストが長くなるほど
    //   毎フレーム全 DOM を破棄→再構築することになり、
    //   ① 文字が「伸びる」のではなく「全部描き直される」＝ちらつき
    //   ② 長文では 1 回の再構築が 100ms を超え、描画間隔が
    //      32ms↔150ms で振動する＝一卡一卡
    //   を同時に起こしていた。
    //   増分が「純粋な平文の後置き」である場合に限り、末尾の
    //   テキストノードへ appendData するだけで済ませる。
    //   Markdown 記号を含む場合は従来どおり全量再描画にフォールバック。
    var DSC_MD_SPECIAL = /[\n\r#*_`|>\[\]()!~&<>\\]/;

    function dscTryAppendText(el, prevText, nextText) {
        if (!el || !prevText || !nextText) return false;
        if (nextText.length <= prevText.length) return false;
        if (nextText.slice(0, prevText.length) !== prevText) return false;
        var delta = nextText.slice(prevText.length);
        // 增量に Markdown 記号が含まれると既存の描画結果の意味が変わる
        if (DSC_MD_SPECIAL.test(delta)) return false;
        // 末尾の「最後の子ノードを辿った先」がテキストノードであること。
        // 途中に要素（例: <span></span>）が挟まっている場合は追記できない。
        var last = el;
        while (last.lastChild) last = last.lastChild;
        if (!last || last.nodeType !== 3) return false;
        var parent = last.parentNode;
        if (!parent || parent === el) return false;
        var pn = (parent.nodeName || "").toUpperCase();
        if (pn !== "P" && pn !== "DIV" && pn !== "SPAN" && pn !== "LI") return false;
        try {
            last.appendData(delta);
            return true;
        } catch (_) {
            return false;
        }
    }

    function renderMarkdown(text) {
        if (!text) return '';
        var src = String(text)
            .replace(/\r\n?/g, '\n')
            .replace(/[\u200B\uFEFF]/g, '')
            .replace(/\u0000/g, '');
        if (!src.trim()) return '';
        if (src === _mdCacheKey) { _mdImgSeen = {}; return _mdCacheVal; }
        // 每次全量重绘重置去重表：同一条消息内同图只留一张，
        // 不同消息之间互不影响。
        _mdImgSeen = {};
        _mdCacheVal = mdBlocks(src.split('\n'));
        _mdCacheKey = src;
        return _mdCacheVal;
    }
    // 自测/调试入口：test/md_render_selftest.html 直接调用这一份，
    // 保证「普通对话 / 头条图文插件」走的是同一条渲染管线。
    window.dscRenderMarkdown = renderMarkdown;

    // ============================================================
    // ★ 正文流式增量渲染（抽搐感的根治）
    //   旧实现每 32ms 执行一次
    //     t.bubbleEl.innerHTML = renderMarkdown(t.contentShown)
    //   即整个气泡 DOM 销毁→重建。文字越长重建越慢，
    //   且字是“重画”而非“伸长”，就是用户看到的抽搐。
    //   dscTryAppendText 只在增量不含 Markdown 符号时生效，
    //   而正文必含换行与 ** 之类，所以几乎总是全量重建。
    //
    //   这里改成与豆包 APP 同类的做法：
    //     · 已完成段落（\n\n 分隔）各自渲染成独立节点，
    //       只在该段文字真正变化时重建那一个节点；
    //     · 未完成的尾部用一个纯文本节点承载，每帧只赋值 textContent。
    //   每帧开销从「全文 Markdown 解析 + DOM 重建」降到「比较段落数 + 写一个文本节点」。
    //   流结束时仍走一次全量 renderMarkdown 保证最终格式正确。
    // ============================================================
    var DSC_PARA_SEP = "\n\n";

    function dscRenderStream(el, text) {
        if (!el) return false;
        var s = String(text || "");
        var parts = s.split(DSC_PARA_SEP);
        var tailText = "";
        var blockParts;
        if (parts.length > 1) {
            blockParts = parts.slice(0, parts.length - 1);
            tailText = parts[parts.length - 1];
        } else {
            // 尚未出现空行：整段都不稳定，全部走尾部纯文本。
            // 但超长时（>600 字）避免一直不格式化，按单行再切一刀。
            if (s.length > 600) {
                var cut = s.lastIndexOf("\n");
                if (cut > 300) {
                    blockParts = [s.slice(0, cut)];
                    tailText = s.slice(cut);
                } else {
                    blockParts = [];
                    tailText = s;
                }
            } else {
                blockParts = [];
                tailText = s;
            }
        }

        var holder = el.__dscBlocks;
        var tailEl = el.__dscTail;
        if (!holder || !tailEl || holder.parentNode !== el || tailEl.parentNode !== el) {
            el.innerHTML = "";
            holder = document.createElement("div");
            holder.className = "dsc-md-blocks";
            tailEl = document.createElement("span");
            tailEl.className = "dsc-md-tail";
            el.appendChild(holder);
            el.appendChild(tailEl);
            el.__dscBlocks = holder;
            el.__dscTail = tailEl;
            el.__dscBlockTexts = [];
        }

        var texts = el.__dscBlockTexts || [];
        var __blocksChanged = false;
        for (var i = 0; i < blockParts.length; i++) {
            var pt = blockParts[i];
            if (texts[i] === pt) continue;
            var child = holder.children[i];
            if (!child) {
                child = document.createElement("div");
                child.className = "dsc-md-block";
                holder.appendChild(child);
            }
            child.innerHTML = renderMarkdown(pt);
            texts[i] = pt;
            __blocksChanged = true;
        }
        // 段数变少（极少见）时清理多余节点
        while (holder.children.length > blockParts.length) {
            holder.removeChild(holder.lastChild);
            texts.pop();
            __blocksChanged = true;
        }
        el.__dscBlockTexts = texts;

        if (tailEl.textContent !== tailText) tailEl.textContent = tailText;
        // ★ 只有块内容真的变了才重算表格尺寸：dscFitTables 读取 clientWidth 会
        //   强制同步布局，每帧无条件调用等于每帧强制 reflow 一次整条消息；
        //   流式期间正文大部分帧只有 tail 在长，块没变时不必重算。
        if (__blocksChanged) dscFitTables(el);
        return true;
    }

    /* 多列表格等比缩放：CSS 只给 zoom 系数，宽度必须用 px 精确设置。
       Chromium 里 zoom 元素用百分比宽度会被自补偿（视觉宽 = 百分比 × 父宽，
       zoom 被抵消），只有长度值才真正生效；故按容器实测宽除系数反推逻辑宽。
       效果：表内比例不变（逻辑列宽 111–138px / 字号 14px → 每行 8–10 个汉字，横排），
       缩放后视觉宽等于容器宽，不产生横向滚动。 */
    var DSC_TBL_ZOOM = { 3: 0.90, 4: 0.70, 5: 0.575, 6: 0.50, 7: 0.44 };
    function dscFitTables(root) {
        var scope = (root && root.querySelectorAll) ? root : document;
        var list = scope.querySelectorAll('.dsc-table-wrap[class*="dsc-tbl-c"]');
        for (var i = 0; i < list.length; i++) {
            var w = list[i];
            var m = /dsc-tbl-c(\d+)/.exec(w.className || '');
            if (!m) continue;
            var sc = w.querySelector('.dsc-table-scroll');
            if (!sc) continue;
            /* 桌面且容器足够宽才不缩放；窄桌面/平板下容器仍可能只有 350px，
               不缩放会让 5 列压到每列 70px（每行 3 个字），所以一并缩放 */
            var wide = window.innerWidth > 767 && w.clientWidth >= 520;
            var k = wide ? 0 : DSC_TBL_ZOOM[Math.min(7, parseInt(m[1], 10))];
            if (!k) { sc.style.zoom = ''; sc.style.width = ''; continue; }
            var avail = w.clientWidth;
            if (!avail) { sc.style.zoom = ''; sc.style.width = ''; continue; }
            sc.style.zoom = String(k);
            sc.style.width = Math.floor(avail / k) + 'px';
        }
    }
    window.dscFitTables = dscFitTables;
    (function () {
        var t = null;
        window.addEventListener('resize', function () {
            if (t) clearTimeout(t);
            t = setTimeout(function () { dscFitTables(document); }, 150);
        }, { passive: true });
    })();

    // 测试入口
    window.dscRenderStream = dscRenderStream;

    // 正文媒体（图片 / 音频 / 视频）交互：点图放大、下载按钮。
    // 用 document 级委托，历史消息与流式新消息都覆盖，不需要逐条绑定。
    (function () {
        if (window.__dscMdMediaBound) return;
        window.__dscMdMediaBound = true;
        document.addEventListener('click', function (ev) {
            var t = ev.target;
            if (!t || !t.closest) return;
            var img = t.closest('.dsc-md-img');
            if (img) {
                var o = img.getAttribute('data-orig') || img.src;
                dscOpenLightbox(o, img.getAttribute('alt') || 'image');
            }
        }, true);
    })();
    // ================= 初回表示スナップショット（ローカルキャッシュ → 開いた瞬間に内容表示） =================
    // 方針：前回のセッション一覧 / 直近 1 ページ分のメッセージを localStorage にスナップショットとして保存し、
    // パネルを開いた瞬間にまず同期的にスナップショットを描画（ネットワーク待ちゼロ）、その後サーバーで照合し、
    // データが変わらなければ再描画せず、変わった分だけ差分置換 —— セッションが増えても「白画面で読み込み待ち」にならない。
    var DSC_SNAP_SESSIONS = 'dsc_snap_sessions_v1';
    var DSC_SNAP_MSGS = 'dsc_snap_msgs_v1';
    var DSC_SNAP_LAST = 'dsc_snap_lastSession_v1';
    var DSC_SNAP_USER = 'dsc_snap_user_v1';
    var _snapTimer = null;

    // ★ 快照必须按账号隔离：Edge/OPPO 等浏览器切换账号后，旧账号的
    //   localStorage 快照曾经会被先画到屏幕上，看起来像“数据全部回来了”，
    //   随后后端返回新账号的空列表，又变成“数据全没了”。更严重的是，
    //   旧账号的聊天正文会短暂泄露给新账号。这里给 key 加 userId 后缀，
    //   并在没有确认账号时完全不读写快照。
    function dscSnapUserId() {
        try {
            if (window.KeweAuth && typeof window.KeweAuth.user === 'function') {
                var u = window.KeweAuth.user();
                if (u && u.id) return String(u.id);
            }
            return String(localStorage.getItem(DSC_SNAP_USER) || '');
        } catch (e) { return ''; }
    }
    function dscSnapKey(key) {
        var uid = dscSnapUserId();
        return uid ? key + ':' + uid : key;
    }
    function dscRemoveSnap(key) {
        try { localStorage.removeItem(dscSnapKey(key)); } catch (e) {}
    }
    function dscReadSnap(key) {
        var uid = dscSnapUserId();
        if (!uid) return null;
        try { var raw = localStorage.getItem(dscSnapKey(key)); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
    }
    function dscWriteSnap(key, val) {
        var uid = dscSnapUserId();
        if (!uid) return;
        try { localStorage.setItem(dscSnapKey(key), JSON.stringify(val)); } catch (e) {}
    }
    function dscSaveSessionsSnap() {
        dscWriteSnap(DSC_SNAP_SESSIONS, { t: Date.now(), sessions: state.sessions });
        if (state.currentSessionId) dscWriteSnap(DSC_SNAP_LAST, state.currentSessionId);
    }
    function dscSaveMsgsSnap() {
        if (!state.currentSessionId || !state.messages) return;
        dscWriteSnap(DSC_SNAP_MSGS, {
            t: Date.now(),
            sid: state.currentSessionId,
            // ★ 翻訳結果・翻訳の料金は永続化しない（localStorage スナップショットから除外）
            messages: state.messages.slice(-MSG_PAGE_SIZE).map(function (mm) {
                if (!mm || (mm._translation === undefined && mm._translationUsage === undefined && mm._translationModel === undefined)) return mm;
                var c = {};
                for (var k in mm) {
                    if (!Object.prototype.hasOwnProperty.call(mm, k)) continue;
                    if (k === '_translation' || k === '_translationUsage' || k === '_translationModel') continue;
                    c[k] = mm[k];
                }
                return c;
            }),
            hasMore: !!state.hasMore,
            // ★ 维度：避免切换豆包/DeepSeek 后误用另一维度的本地快照
            dim: dscDimKey()
        });
    }
    function dscScheduleMsgsSnap() {
        if (_snapTimer) return;
        _snapTimer = setTimeout(function () {
            _snapTimer = null;
            try { dscSaveMsgsSnap(); } catch (e) {}
        }, 1200);
    }
    // スナップショットで即座に画面表示。戻る true なら内容を描画済み
    function paintFromSnapshot() {
        if (!dscSnapUserId()) return false;
        var snap = dscReadSnap(DSC_SNAP_SESSIONS);
        if (!snap || !snap.sessions || !snap.sessions.length) return false;
        state.sessions = snap.sessions;
        if (!state.currentSessionId) {
            // 修正：開いたときは常に「最新セッション」(snap.sessions[0]) を復元し、
            // 前回の現在セッション(DSC_SNAP_LAST) で最古の古い会話に戻ることはしない。
            state.currentSessionId = snap.sessions[0].id;
        }
        try { renderSessions(); } catch (e) {}
        try { updateTitle(); } catch (e) {}
        var ms = dscReadSnap(DSC_SNAP_MSGS);
        // ★ 只有「同一会话 + 同一维度」的快照才能直接上屏，否则等后端按维度拉取
        if (ms && ms.sid === state.currentSessionId &&
            (ms.dim || 'ds') === dscDimKey() &&
            ms.messages && ms.messages.length) {
            state.messages = (ms.messages || []).map(function (m) { m._restored = true; return m; });
            state.hasMore = !!ms.hasMore;
            try { renderMessages(); } catch (e) {}
        }
        return true;
    }

    // ================= セッション一覧 =================
    async function loadSessions() {
        var cachedCount = (state.sessions || []).length;
        try {
            var res = await fetch('/api/ds-chat/sessions', { cache: 'no-store' });
            if (res.status === 304) return;
            if (!res.ok) throw new Error('HTTP ' + res.status);
            var data = await res.json();
            state.sessions = data.sessions || [];
            // 后端已经明确返回当前账号的会话列表。若当前打开的会话不在列表里，
            // 必须立刻清掉消息区和旧快照，不能把上一账号的聊天留在屏幕上。
            var currentExists = !!state.currentSessionId && state.sessions.some(function (x) {
                return x && x.id === state.currentSessionId;
            });
            if (state.currentSessionId && !currentExists) {
                state.currentSessionId = null;
                state.messages = [];
                state.hasMore = false;
                dscRemoveSnap(DSC_SNAP_MSGS);
                dscRemoveSnap(DSC_SNAP_LAST);
                try { renderMessages(); } catch (eClear) {}
            }
            if (!state.sessions.length) {
                state.currentSessionId = null;
                state.messages = [];
                state.hasMore = false;
                dscRemoveSnap(DSC_SNAP_MSGS);
                dscRemoveSnap(DSC_SNAP_LAST);
                try { renderMessages(); } catch (eClear2) {}
                if (cachedCount > 0) {
                    toast(dscT('現在のアカウントにセッションがありません。同じアカウントでログインしているか確認してください。ブラウザを変えた場合は「別のブラウザでログイン」を使ってください'), 'error');
                }
            }
            renderSessions();
            dscSaveSessionsSnap();
        } catch (e) { toast('セッションの読み込みに失敗', 'error'); }
    }

    function getFilteredSessions() {
        if (!state.searchQuery) return state.sessions;
        // 按「界面显示出来的标题」匹配：占位标题在界面上是本地化后的
        // 「新しい対話 / New chat」等，拿后端原始值「新对话」比对会搜不到。
        var shown = function (s) { return dscDisplaySessionTitle(s.title); };
        if (state.useRegex) {
            var re;
            try { re = new RegExp(state.searchQuery, 'i'); } catch (e) { return []; }
            return state.sessions.filter(function (s) { return re.test(shown(s)); });
        }
        var q = state.searchQuery.toLowerCase();
        return state.sessions.filter(function (s) { return shown(s).toLowerCase().indexOf(q) !== -1; });
    }

    // ================= セッション一覧の仮想スクロール =================
    // 可視領域 + バッファ分のセッション項目のみ描画。DOM ノード数は一定（≈ 可視行数 + 2×バッファ）、
    // セッションが増えても重くならない。構造は「スペーサーで高さを確保 + 絶対配置ウィンドウ」の標準的な仮想リスト方式。
    var sessionVS = {
        el: null, spacer: null, viewport: null,
        items: [],
        itemHeight: 54,
        rowGap: 4,
        buffer: 8,
        raf: null, measured: false,

        rowH: function () { return this.itemHeight + this.rowGap; },

        init: function (list) {
            if (this.el === list) return;
            this.el = list;
            this.spacer = document.createElement('div');
            this.spacer.className = 'dsc-session-spacer';
            this.viewport = document.createElement('div');
            this.viewport.className = 'dsc-session-viewport';
            this.el.appendChild(this.spacer);
            this.el.appendChild(this.viewport);
            this.el.addEventListener('scroll', this.onScroll.bind(this));
            var self = this;
            if (window.ResizeObserver) {
                this.ro = new ResizeObserver(function () { self.render(); });
                this.ro.observe(this.el);
            }
        },

        measure: function () {
            if (this.measured || !this.viewport) return;
            var probe = document.createElement('div');
            probe.className = 'dsc-session-item';
            probe.style.cssText = 'position:absolute;top:0;left:0;right:0;visibility:hidden;';
            probe.innerHTML =
                '<div class="dsc-s-checkbox"></div>' +
                '<div class="dsc-s-info">' +
                '<div class="dsc-s-title">測定</div>' +
                '<div class="dsc-s-time">測定</div>' +
                '</div>' +
                '<button class="dsc-s-edit" data-rename="1" title="' + escapeHtml(dscT('セッション名を変更')) + '">✏️</button>' +
                '<button class="dsc-s-ref" data-ref="1">🔗</button>' +
                '<button class="dsc-s-del" data-del="1">✕</button>';
            this.viewport.appendChild(probe);
            var h = probe.offsetHeight;
            probe.remove();
            if (h > 0) this.itemHeight = h;
            this.measured = true;
        },

        setItems: function (items) {
            this.items = items || [];
            this.measure();
            if (!this.items.length) {
                if (this.viewport) this.viewport.innerHTML = '';
                if (this.spacer) this.spacer.style.height = '0px';
                return;
            }
            var rh = this.rowH();
            var total = this.items.length * rh - this.rowGap;
            var maxScroll = Math.max(0, total - this.el.clientHeight);
            if (this.el.scrollTop > maxScroll) this.el.scrollTop = maxScroll;
            this.render();
        },

        onScroll: function () {
            var self = this;
            if (this.raf) return;
            this.raf = requestAnimationFrame(function () {
                self.raf = null;
                self.render();
            });
        },

        range: function () {
            var st = this.el.scrollTop;
            var vh = this.el.clientHeight;
            var rh = this.rowH() || 58;
            var first = Math.floor(st / rh);
            var visible = Math.ceil(vh / rh) + 1;
            var start = Math.max(0, first - this.buffer);
            var end = Math.min(this.items.length, first + visible + this.buffer);
            return { start: start, end: end };
        },

        buildItem: function (s, index) {
            var item = document.createElement('div');
            var isChecked = !!state.checkedIds[s.id];
            item.className = 'dsc-session-item' +
                (s.id === state.currentSessionId ? ' active' : '') +
                (isChecked ? ' checked' : '');
            item.dataset.id = s.id;
            item.style.cssText = 'position:absolute;top:' + (index * this.rowH()) + 'px;left:0;right:0;';
            item.innerHTML =
                '<div class="dsc-s-checkbox"></div>' +
                '<div class="dsc-s-info">' +
                '<div class="dsc-s-title">' + escapeHtml(dscDisplaySessionTitle(s.title)) + '</div>' +
                '<div class="dsc-s-time">' + formatTime(s.updatedAt || s.createdAt) + '</div>' +
                '</div>' +
                '<button class="dsc-s-edit" data-rename="1" title="' + escapeHtml(dscT('セッション名を変更')) + '">✏️</button>' +
                '<button class="dsc-s-ref" data-ref="1" title="引用をコピー">🔗</button>' +
                '<button class="dsc-s-del" data-del="1">✕</button>';
            return item;
        },

        render: function () {
            if (!this.viewport || !this.el) return;
            if (!this.items.length) return;
            var r = this.range();
            var frag = document.createDocumentFragment();
            for (var i = r.start; i < r.end; i++) {
                frag.appendChild(this.buildItem(this.items[i], i));
            }
            this.viewport.innerHTML = '';
            this.viewport.appendChild(frag);
            this.spacer.style.height = (this.items.length * this.rowH() - this.rowGap) + 'px';
        }
    };

    function renderSessions() {
        var list = $('dscSessionList');
        var empty = $('dscSessionEmpty');
        var sidebar = $('dscSidebar');
        if (!list) return;
        var filtered = getFilteredSessions();
        sessionVS.init(list);
        sessionVS.setItems(filtered);
        var emptyClear = $('dscSessionEmptyClear');
        var emptyAccount = $('dscSessionEmptyAccount');
        if (emptyAccount) {
            var authUser = (window.KeweAuth && typeof window.KeweAuth.user === 'function') ? window.KeweAuth.user() : null;
            if (authUser && authUser.username) {
                emptyAccount.textContent = '@' + authUser.username;
                emptyAccount.style.display = 'block';
            } else {
                emptyAccount.textContent = '';
                emptyAccount.style.display = 'none';
            }
        }
        if (filtered.length === 0) {
            if (empty) {
                empty.style.display = 'block';
                var p = empty.querySelector('p');
                if (p) p.textContent = dscT(state.searchQuery ? '一致するセッションがありません' : 'セッションがまだありません');
                if (emptyClear) {
                    emptyClear.textContent = dscT('検索をクリアしてすべて表示');
                    emptyClear.style.display = state.searchQuery ? 'inline-flex' : 'none';
                }
            }
        } else {
            if (empty) empty.style.display = 'none';
            if (emptyClear) emptyClear.style.display = 'none';
        }
        if (sidebar) sidebar.classList.toggle('select-mode', state.selectMode);
        updateBatchUI();
    }

    function clearSessionSearch() {
        var ss = $('dscSessionSearch');
        if (ss) ss.textContent = '';
        state.searchQuery = '';
        var sc = $('dscSessionSearchClear');
        if (sc) sc.classList.remove('visible');
        var rc = $('dscRegexCheckbox');
        if (rc) rc.checked = false;
        state.useRegex = false;
        var rt = $('dscRegexToggle');
        if (rt) rt.classList.remove('active');
        renderSessions();
    }

    function updateBatchUI() {
        var batchBar = $('dscSessionBatch');
        var countEl = $('dscBatchCount');
        var selectAll = $('dscBatchSelectAll');
        var selBtn = $('dscSelectModeBtn');
        if (batchBar) batchBar.classList.toggle('show', state.selectMode);
        if (selBtn) selBtn.textContent = dscT(state.selectMode ? '✕ 複数選択を終了' : '☑️ 複数選択');
        var count = Object.keys(state.checkedIds).length;
        if (countEl) countEl.textContent = dscT('選択 {0} 件', count);
        var filtered = getFilteredSessions();
        if (selectAll) {
            selectAll.checked = filtered.length > 0 && filtered.every(function (s) { return state.checkedIds[s.id]; });
        }
    }

    async function createSession() {
        try {
            var res = await fetch('/api/ds-chat/sessions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: (window.t ? window.t('新しい対話') : '新しい対話') })
            });
            var data = await res.json();
            state.sessions.unshift(data.session);
            state.currentSessionId = data.session.id;
            state.messages = [];
            state.hasMore = false;
            renderSessions();
            renderMessages();
            updateTitle();
            dscSaveSessionsSnap();
            closeSidebar();
        } catch (e) { toast(dscT('セッションの作成に失敗'), 'error'); }
    }

    async function selectSession(id) {
        if (state.selectMode) { toggleCheck(id); return; }
        if (id === state.currentSessionId) { closeSidebar(); return; }
        state.currentSessionId = id;
        renderSessions();
        await loadMessages();
        updateTitle();
        dscSaveSessionsSnap();
        closeSidebar();
    }

    function toggleCheck(id) {
        if (state.checkedIds[id]) delete state.checkedIds[id];
        else state.checkedIds[id] = true;
        renderSessions();
    }

    function openRenameDialog(initialTitle, onSave) {
        var overlay = $('dscRenameOverlay');
        var input = $('dscRenameInput');
        if (!overlay || !input) {
            var t = window.prompt('セッション名を変更', initialTitle || '');
            if (t !== null && onSave) onSave(t);
            return;
        }
        input.value = initialTitle || '';
        overlay.classList.add('open');
        state.renameSaveCb = onSave || null;
        setTimeout(function () { input.focus(); try { input.select(); } catch (e) {} }, 120);
    }

    function closeRenameDialog() {
        var overlay = $('dscRenameOverlay');
        if (overlay) overlay.classList.remove('open');
        state.renameSaveCb = null;
    }

    function saveRenameDialog() {
        var input = $('dscRenameInput');
        if (!input) return;
        var newTitle = input.value.trim();
        if (!newTitle) { toast('タイトルを入力してください', 'info'); input.focus(); return; }
        var cb = state.renameSaveCb;
        state.renameSaveCb = null;
        closeRenameDialog();
        if (cb) cb(newTitle);
    }

    async function renameSession(id) {
        var sess = state.sessions.find(function (s) { return s.id === id; });
        if (!sess) return;
        // 占位标题不回填：否则外语界面会把后端哨兵值「新对话」塞进输入框。
        openRenameDialog(dscIsDefaultSessionTitle(sess.title) ? '' : (sess.title || ''), async function (newTitle) {
            try {
                var res = await fetch('/api/ds-chat/sessions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: id, title: newTitle })
                });
                var data = await res.json();
                if (!res.ok) throw new Error(data.error || '名前の変更に失敗');
                sess.title = newTitle;
                sess.updatedAt = new Date().toISOString();
                renderSessions();
                updateTitle();
                toast('名前を変更しました', 'success');
            } catch (e) { toast(dscErrText('名前の変更に失敗：', e.message), 'error'); }
        });
    }

    async function deleteSession(id, e) {
        if (e) e.stopPropagation();
        var sess = state.sessions.find(function (s) { return s.id === id; });
        if (!sess) return;
        var ok = await simpleConfirm(dscT('セッションを削除'), dscT('「{0}」とそのすべてのメッセージを削除しますか？', dscDisplaySessionTitle(sess.title)));
        if (!ok) return;
        try {
            await fetch('/api/ds-chat/sessions?id=' + encodeURIComponent(id), { method: 'DELETE' });
            state.sessions = state.sessions.filter(function (s) { return s.id !== id; });
            delete state.checkedIds[id];
            if (state.currentSessionId === id) {
                state.currentSessionId = state.sessions.length > 0 ? state.sessions[0].id : null;
                if (state.currentSessionId) await loadMessages();
                else { state.messages = []; state.hasMore = false; renderMessages(); }
                updateTitle();
            }
            renderSessions();
            if (typeof window.dsLoadFiles === 'function') window.dsLoadFiles();
            toast('削除しました', 'success');
        } catch (e2) { toast('削除に失敗しました', 'error'); }
    }

    async function copySessionReference(id, btn, e) {
        if (e) e.stopPropagation();
        try {
            var res = await fetch('/api/ds-chat/session-mention?sessionId=' + encodeURIComponent(id));
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || '引用の取得に失敗');
            copyToClipboard(data.mention);
            if (btn) {
                var orig = btn.textContent;
                btn.textContent = '✓';
                btn.classList.add('copied');
                setTimeout(function () { btn.textContent = orig; btn.classList.remove('copied'); }, 1500);
            }
        } catch (err) {
            toast(dscErrText('引用のコピーに失敗：', err.message), 'error');
        }
    }

    async function batchDeleteSessions() {
        var ids = Object.keys(state.checkedIds);
        if (ids.length === 0) { toast('先にセッションを選択してください', 'info'); return; }
        var ok = await simpleConfirm('一括削除', '選択した ' + ids.length + ' 件のセッションを削除しますか？');
        if (!ok) return;
        try {
            var res = await fetch('/api/ds-chat/sessions/batch-delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: ids })
            });
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || '削除に失敗しました');
            state.sessions = state.sessions.filter(function (s) { return !state.checkedIds[s.id]; });
            if (state.checkedIds[state.currentSessionId]) {
                state.currentSessionId = state.sessions.length > 0 ? state.sessions[0].id : null;
                if (state.currentSessionId) await loadMessages();
                else { state.messages = []; state.hasMore = false; renderMessages(); }
                updateTitle();
            }
            state.checkedIds = {};
            state.selectMode = false;
            renderSessions();
            if (typeof window.dsLoadFiles === 'function') window.dsLoadFiles();
            toast('削除しました：' + data.deleted + ' 件のセッション', 'success');
        } catch (e) { toast(dscErrText('一括削除に失敗: ', e.message), 'error'); }
    }

    async function clearAllSessions() {
        if (state.sessions.length === 0) { toast('セッションがありません', 'info'); return; }
        var ok = await simpleConfirm('すべて消去', 'すべての ' + state.sessions.length + ' 件のセッションとメッセージを削除しますか？この操作は元に戻せません！');
        if (!ok) return;
        try {
            var res = await fetch('/api/ds-chat/sessions/batch-delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ all: true })
            });
            if (!res.ok) throw new Error('消去に失敗');
            state.sessions = [];
            state.currentSessionId = null;
            state.messages = [];
            state.hasMore = false;
            state.checkedIds = {};
            state.selectMode = false;
            renderSessions();
            renderMessages();
            updateTitle();
            if (typeof window.dsLoadFiles === 'function') window.dsLoadFiles();
            toast('すべてのセッションを消去しました', 'success');
        } catch (e) { toast(dscErrText('消去に失敗: ', e.message), 'error'); }
    }

    // 默认会话标题可能由旧语言创建并明文存进数据文件；渲染时统一回译为当前语言，
    // 但用户自定义标题保持原样，绝不改动历史数据。
    function dscIsDefaultSessionTitle(title) {
        var t = String(title == null ? '' : title).trim();
        if (!t) return true;
        // '新对话' 是后端 dsDefaultSessionTitle 的占位值（它同时用于标题比较，
        // 后端不能翻译它）。六语词典里已把它本身收录为键，所以这里直接走
        // dscT('新对话')；其余形态是历史数据里可能存过的旧占位值。
        var defaults = [
            '新对话', '新しい対話', '新しい会話', '新規セッション', '新会话',
            'New chat', 'New conversation', 'Nouvelle conversation',
            '새 대화', 'Новый чат', 'Новый диалог'
        ];
        return defaults.indexOf(t) >= 0;
    }

    function dscDisplaySessionTitle(title) {
        var t = String(title == null ? '' : title).trim();
        if (!t) return dscT('無題');
        if (dscIsDefaultSessionTitle(t)) return dscT('新对话');
        // 「小説創作」は小説モードが付ける既定タイトル。六語どれで保存されていても
        // 現在の UI 言語に寄せて表示する（新对话 と同じ扱い）。
        if (['小説創作', '小说创作', 'Novel writing', 'Écriture de roman', '소설 창작', 'Написание романа'].indexOf(t) >= 0) {
            return dscT('小説創作');
        }
        return t;
    }

    // 会話数は言語ごとに単複を補正する（例: 1 session / 2 sessions）。
    function dscSessionTotalText(count, model) {
        var n = Number(count) || 0;
        var lang = 'zh';
        try { lang = String((window.I18N && I18N.getLang && I18N.getLang()) || 'zh').slice(0, 2); } catch (e) { lang = 'zh'; }
        if (lang === 'en') return ' · ' + n + (n === 1 ? ' session' : ' sessions') + ' total · ' + model;
        if (lang === 'fr') return ' · ' + n + (n > 1 ? ' sessions' : ' session') + ' au total · ' + model;
        return dscT(' · 全 {0} 件のセッション · {1}', n, model);
    }

    function updateTitle() {
        var sess = state.sessions.find(function (s) { return s.id === state.currentSessionId; });
        var titleEl = $('dscChatTitle');
        var subEl = $('dscChatSub');
        // ★ 2026-12-07 ユーザー指示：上部「聚維 探索未至之境」文案を削除。
        //   ここで i18n 詞条を引かないため、zh/en/ja/ko/ru/fr 六言語すべてで非表示になる。
        if (titleEl) titleEl.textContent = '';
        if (sess) {
            if (subEl) subEl.textContent = dscDisplaySessionTitle(sess.title) + dscSessionTotalText(state.sessions.length, dscDimModel());
        } else {
            if (subEl) subEl.textContent = dscT('DeepSeek チャット · モデル: ') + dscDimModel();
        }
    }

    // ============================================================
    // ★ 后台生成任务（浏览器关掉 / 被清后台 也不影响服务端任务）
    //
    //   服务端的生成已经和 SSE 连接解耦：页面关掉后任务继续跑，跑完照常落库。
    //   页面重新打开时用 /api/ds-chat/job 查进度：
    //     · 有 running 任务 → 在消息列表底部画一个占位气泡并轮询刷新内容；
    //     · 任务结束 → 重新拉取消息，把落库的用户消息 + 回答显示出来。
    //   注意：这里只做「看进度」，任何情况下都不会取消服务端任务。
    // ============================================================
    var dscBgJobState = { timer: 0, sessionId: '', wasRunning: false, lastChars: -1, el: null, gen: 0 };

    function dscBgJobClearTimer() {
        if (dscBgJobState.timer) { clearTimeout(dscBgJobState.timer); dscBgJobState.timer = 0; }
    }

    function dscBgJobRemoveEl() {
        if (dscBgJobState.el && dscBgJobState.el.parentNode) {
            dscBgJobState.el.parentNode.removeChild(dscBgJobState.el);
        }
        dscBgJobState.el = null;
    }

    function dscBgJobEnsureEl() {
        if (dscBgJobState.el && dscBgJobState.el.parentNode) return dscBgJobState.el;
        var wrap = document.createElement('div');
        wrap.className = 'dsc-msg assistant';
        wrap.id = 'dscBgJobMsg';
        wrap.innerHTML =
            '<div class="dsc-msg-avatar">🤖</div>' +
            '<div class="dsc-msg-content">' +
                '<div class="dsc-msg-bubble" id="dscBgJobBubble"></div>' +
                '<div class="dsc-msg-meta"><span class="dsc-msg-time" id="dscBgJobMeta"></span></div>' +
            '</div>';
        var host = $('dscMessages');
        if (host) host.appendChild(wrap);
        dscBgJobState.el = wrap;
        return wrap;
    }

    // 进入某个会话 / 页面重新可见时调用：查一次有没有正在后台跑的生成任务
    function dscBgJobKick() {
        try {
            if (!state.currentSessionId) return;
            if (state.isSending) return;   // 本页正在发消息时不看后台任务
            if (dscBgJobState.sessionId !== state.currentSessionId) {
                dscBgJobClearTimer();
                dscBgJobState.sessionId = state.currentSessionId;
                dscBgJobState.wasRunning = false;
                dscBgJobState.lastChars = -1;
                dscBgJobRemoveEl();
            }
            dscBgJobState.gen = (dscBgJobState.gen || 0) + 1;
            dscBgJobPoll();
        } catch (e) {}
    }

    async function dscBgJobPoll() {
        var sid = state.currentSessionId;
        if (!sid) return;
        var myGen = dscBgJobState.gen || 0;
        var dim = (typeof dscDimKey === 'function') ? dscDimKey() : 'ds';
        var j = null;
        try {
            var r = await fetch('/api/ds-chat/job?sessionId=' + encodeURIComponent(sid) +
                '&dim=' + encodeURIComponent(dim) + '&full=1');
            j = await r.json();
        } catch (e) { j = null; }
        if (state.currentSessionId !== sid) return;
        // 有新的一次 kick 接管了轮询 → 旧的那条直接退出，避免双循环
        if ((dscBgJobState.gen || 0) !== myGen) return;
        if (!j) { dscBgJobClearTimer(); dscBgJobState.timer = setTimeout(dscBgJobPoll, 4000); return; }

        if (!j.running) {
            dscBgJobClearTimer();
            dscBgJobRemoveEl();
            if (dscBgJobState.wasRunning) {
                dscBgJobState.wasRunning = false;
                toast('✅ バックグラウンド生成が完了しました：' + (j.chars || 0) + ' 字', 'success');
                await loadMessages();
            }
            return;
        }

        // 仍在后台生成：占位气泡 + 轮询（不取消、不打断服务端任务）
        dscBgJobState.wasRunning = true;
        var el = dscBgJobEnsureEl();
        if (el && dscBgJobState.lastChars !== (j.chars || 0)) {
            dscBgJobState.lastChars = (j.chars || 0);
            var bubble = el.querySelector('#dscBgJobBubble');
            var meta = el.querySelector('#dscBgJobMeta');
            if (bubble) bubble.innerHTML = renderMarkdown(String(j.content || ''));
            if (meta) meta.textContent = dscT('🧵 バックグラウンド生成中… {0} 字（画面を閉じても続きます）', j.chars || 0);
            var host = $('dscMessages');
            if (host && typeof isNearBottom === 'function' && isNearBottom(host, NEAR_BOTTOM_THRESHOLD)) {
                host.scrollTop = host.scrollHeight;
            }
        }
        dscBgJobClearTimer();
        dscBgJobState.timer = setTimeout(dscBgJobPoll, 1500);
    }

    async function loadMessages() {
        if (!state.currentSessionId) { state.messages = []; state.hasMore = false; renderMessages(); return; }
        try {
            var res = await fetch('/api/ds-chat/messages?sessionId=' + encodeURIComponent(state.currentSessionId) + '&limit=' + MSG_PAGE_SIZE + '&model=' + encodeURIComponent(dscDimModel()) +
                '&dim=' + encodeURIComponent(dscDimKey()));
            var data = await res.json();
            state.messages = (data.messages || []).map(function (m) { m._restored = true; return m; });
            state.hasMore = !!data.hasMore;
            renderMessages();
            // ★ 交给已有的 1200ms 延迟调度：同步 JSON.stringify + localStorage
            //   写入会直接占住主线程，是打开会话那一下「顿住」的来源之一。
            dscScheduleMsgsSnap();
            // ★ 页面打开 / 切会话：看看这个会话是不是还有后台生成在跑
            dscBgJobKick();
        } catch (e) { toast('メッセージの読み込みに失敗', 'error'); }
    }

    // ★ 维度切换后重新拉取当前会话的消息（豆包 <-> DeepSeek）
    window.dscReloadMessagesForDim = function () {
        try {
            state.messages = [];
            state.hasMore = false;
            state.renderedStart = 0;
            state.loadingOlder = false;
            // ★ 立即清空旧维度消息，避免切换瞬间残留上一维度的聊天内容
            renderMessages();
        } catch (e) {}
        return loadMessages();
    };

    // ★ KI-001：位置还原用「可见首条消息节点 + 距容器上端的偏移」做反馈式校正。
    //   .dsc-msg 有 content-visibility:auto，屏幕外节点的高度只是
    //   contain-intrinsic-size(200px) 的估值，所以 scrollHeight 差值、offsetTop、
    //   数组下标都不能作为基准；只有「已真实布局的节点自身的 rect」可信。
    function dscScrollAnchor(wrap) {
        if (!wrap) return null;
        var wr = wrap.getBoundingClientRect();
        var kids = wrap.children;
        for (var i = 0; i < kids.length; i++) {
            var el = kids[i];
            if (!el.classList || !el.classList.contains('dsc-msg')) continue;
            var r = el.getBoundingClientRect();
            if (r.bottom > wr.top) return { el: el, top: r.top - wr.top };
        }
        return null;
    }
    function dscRestoreScrollAnchor(wrap, anchor) {
        if (!wrap || !anchor || !anchor.el || !anchor.el.isConnected) return false;
        var wr = wrap.getBoundingClientRect();
        var r = anchor.el.getBoundingClientRect();
        var diff = (r.top - wr.top) - anchor.top;
        if (diff) wrap.scrollTop += diff;
        return true;
    }
    // ★ KI-001：新插入的历史消息必须真实布局。否则它的高度只是 200px 估值，
    //   补偿量会被算成「条数×200」，视口就漂到底部那几条最新消息上。
    function dscForceLayout(el) {
        if (!el || !el.style) return;
        try { el.style.contentVisibility = 'visible'; } catch (e) {}
    }
    // ★ KI-001：数组前置 n 条之后，已渲染节点的 data-idx 必须同步后移，
    //   否则复制 / 翻译 / 朗读 / 继续生成会指向错误的 message。
    function dscShiftRenderedIdx(delta) {
        if (!delta) return;
        var wrap = $('dscMessages');
        if (!wrap) return;
        var nodes = wrap.querySelectorAll('.dsc-msg[data-idx]');
        for (var i = 0; i < nodes.length; i++) {
            var v = parseInt(nodes[i].dataset.idx, 10);
            if (!isNaN(v)) nodes[i].dataset.idx = String(v + delta);
            var inner = nodes[i].querySelectorAll('[data-idx]');
            for (var j = 0; j < inner.length; j++) {
                var w = parseInt(inner[j].dataset.idx, 10);
                if (!isNaN(w)) inner[j].dataset.idx = String(w + delta);
            }
        }
    }

    function renderMessages() {
        var wrap = $('dscMessages');
        if (!wrap) return;
        // ★ KI-001：重建 DOM 之前先记住可见锚点
        var scrollAnchor = state.keepScroll ? dscScrollAnchor(wrap) : null;
        wrap.innerHTML = '';

        if (state.messages.length === 0) {
            state.renderedStart = 0;
            state.keepScroll = false;
            var welcomeTexts = [
                "こんにちは、おしゃべりを始めましょう", "おかえりなさい、何かご用ですか？", "やあ、今日はどうでしたか？",
                "お久しぶりです、何か話しますか？", "また会えましたね、今日は何か新しいことは？", "今日は何を話しましょう？",
                "何かお手伝いできることはありますか？", "何かしましょうか？", "聞きたいことがあれば、何でもどうぞ",
                "どんな話題でも、私はここにいます", "ここにいます、いつでもお手伝いします", "大きなことでも小さなことでも、話してください",
                "聞いています、ゆっくりどうぞ", "慌てないで、ずっとここにいます", "悩みがあれば、聞かせてください",
                "今日も元気いっぱいの一日ですね", "一緒に面白いアイデアを考えませんか？", "さあ、面白い話をしましょう",
                "今日は何か楽しいことを共有しませんか？", "退屈なときは、私を頼ってください", "難しい問題も、一緒に考えましょう",
                "私がいるから、怖がらないで", "一緒に問題を解決しましょう", "自分を信じて、できますよ",
                "今日も頑張りましょう！", "小さなクジラは準備完了、指示を待っています 🐳", "あれ？来ましたね、待っていましたよ",
                "こっそり教えますが、私は何でも話せます", "遠慮しないで、ここは自分の家だと思ってください", "来たからには、少し話していきませんか",
                "夜も更けましたね、本音で話しますか？", "静かな夜は、ゆっくり話すのに向いています", "言いたくても言えないことを、ここで話せます",
                "眠れないなら、おしゃべりに付き合います", "どうぞ、聞いています", "ここにいます", "うん、それで？",
                "始めましょう", "始まりますよ", "あなたのことが好きです", "誠心誠意、ご質問にお答えします", "何を話しましょう？"
            ];
            var randomText = welcomeTexts[Math.floor(Math.random() * welcomeTexts.length)];
            wrap.innerHTML =
                '<div class="dsc-msg-empty">' +
                '<img src="/sw.png" class="dsc-big-icon" alt="小さなクジラ">' +
                '<h3>' + randomText + '</h3>' +
                '</div>';
            return;
        }

        dscScheduleMsgsSnap();
        var total = state.messages.length;
        // ★ KI-001：续接旧消息时保留已渲染窗口的起点。
        //   这里重算 start 会把刚取回的旧页整页移出 DOM，视口直接跳向更晚的消息。
        var start = state.keepScroll ? 0 : Math.max(0, total - MSG_RENDER_WINDOW);
        state.renderedStart = start;

        var frag = document.createDocumentFragment();

        if (start > 0 || state.hasMore) {
            frag.appendChild(createLoadMoreSentinel());
        }

        for (var i = start; i < total; i++) {
            var rEl = createMsgEl(state.messages[i], i);
            // ★ KI-001：渲染窗口内的消息也走真实布局。否则 scrollHeight 只是
            //   「条数×200px」的估值，回底那几次 scrollToBottom 会反复改位置，
            //   就是打开会话时看到的那几下跳动。
            dscForceLayout(rEl);
            frag.appendChild(rEl);
        }

        wrap.appendChild(frag);

        if (state.keepScroll) {
            state.keepScroll = false;
            // ★ KI-001：按可见消息节点还原；拿不到锚点就停在顶部。
            //   绝不能再用 pendingScrollTop + (新scrollHeight - 旧scrollHeight) 兜底：
            //   重建后新高度是按 200px 估的，这个和会把视口直接送到最后几条消息。
            if (!dscRestoreScrollAnchor(wrap, scrollAnchor)) {
                wrap.scrollTop = 0;
            }
            requestAnimationFrame(function () {
                renderMathEach(wrap);
                // 公式与图片继续改高度，再吸收一次
                dscRestoreScrollAnchor(wrap, scrollAnchor);
            });
        } else {
            void wrap.scrollHeight;
            var lastMsg = wrap.lastElementChild;
            if (lastMsg && lastMsg.classList && lastMsg.classList.contains('dsc-msg')) {
                var wr0 = wrap.getBoundingClientRect();
                var lr0 = lastMsg.getBoundingClientRect();
                wrap.scrollTop += (lr0.bottom - wr0.bottom);
            }
            wrap.scrollTop = wrap.scrollHeight;
            var followGen = dscScrollGen;
            scrollToBottom(true);
            requestAnimationFrame(function () {
                renderMathEach(wrap);
                if (followGen === dscScrollGen) scrollToBottom(true);
            });
            dscSetBottomTimer(function () { if (followGen === dscScrollGen) scrollToBottom(true); }, 120);
            dscSetBottomTimer(function () { if (followGen === dscScrollGen) scrollToBottom(true); }, 320);
            dscSetBottomTimer(function () { if (followGen === dscScrollGen) scrollToBottom(true); }, 650);
        }

        decorateContinueButton();
    }

    function createLoadMoreSentinel() {
        var sentinel = document.createElement('div');
        sentinel.id = 'dscLoadMoreSentinel';
        sentinel.className = 'dsc-load-more-sentinel';
        sentinel.textContent = state.loadingOlder ? dscT('読み込み中…') : dscT('↑ 以前のメッセージを読み込む');
        // ★ KI-001：这个 click 会继续冒泡到 #dscMessages 上的委托监听，
        //   那里也对 .dsc-load-more-sentinel 调 loadOlderMessages，一次点击会插两页。
        sentinel.addEventListener('click', function (e) {
            if (e && e.stopPropagation) e.stopPropagation();
            loadOlderMessages();
        });
        return sentinel;
    }

    function prependMsgs(fromIdx, toIdx) {
        var wrap = $('dscMessages');
        if (!wrap) return;
        // ★ KI-001：插入之前先记下可见锚点（节点引用 + 相对容器偏移）
        var anchor = dscScrollAnchor(wrap);
        var gen = dscScrollGen;
        var frag = document.createDocumentFragment();
        for (var i = fromIdx; i < toIdx; i++) {
            var el = createMsgEl(state.messages[i], i);
            // 必须是真实布局，补偿量才等于真正的插入高度
            dscForceLayout(el);
            frag.appendChild(el);
        }
        var sentinel = $('dscLoadMoreSentinel');
        if (sentinel) sentinel.remove();
        wrap.insertBefore(frag, wrap.firstChild);
        if (fromIdx > 0 || state.hasMore) {
            wrap.insertBefore(createLoadMoreSentinel(), wrap.firstChild);
        }
        // ★ KI-001：反馈式补偿。测的是插入后的真实位置：浏览器原生滚动锚定
        //   已经补偿过时 diff=0，不会二次叠加；没补偿时才补上。
        dscRestoreScrollAnchor(wrap, anchor);
        requestAnimationFrame(function () {
            renderMathEach(wrap);
            // 用户在这一帧内已经开始滚动（wheel/touchstart 会作废 gen）时不再纠正，
            // 否则会把用户刚上滑的画面拽回原位。
            if (gen === dscScrollGen) dscRestoreScrollAnchor(wrap, anchor);
        });
        // 公式 / 图片稍后才撑开高度，再吸收一次；用户若已手动滚动则放弃
        setTimeout(function () {
            if (gen === dscScrollGen) dscRestoreScrollAnchor(wrap, anchor);
        }, 160);
    }

    async function loadOlderMessages() {
        var wrap = $('dscMessages');
        if (!wrap) return;
        if (state.loadingOlder) return;
        // ★ KI-001：取消尚未执行的追底滚动
        dscCancelPendingScroll();

        var start = state.renderedStart;

        // 1) メモリ上に読み込み済みの古いメッセージがあれば、そのまま先頭に挿入して描画
        if (start > 0) {
            var newStart = Math.max(0, start - MSG_LOAD_STEP);
            prependMsgs(newStart, start);
            state.renderedStart = newStart;
            return;
        }

        // 2) バックエンドにさらに古いメッセージを要求
        if (!state.hasMore || !state.messages.length) return;
        state.loadingOlder = true;
        var s0 = $('dscLoadMoreSentinel');
        if (s0) s0.textContent = dscT('読み込み中…');
        try {
            var first = state.messages[0];
            var res = await fetch('/api/ds-chat/messages?sessionId=' + encodeURIComponent(state.currentSessionId) +
                '&beforeId=' + encodeURIComponent(first.id) + '&limit=' + MSG_PAGE_SIZE +
                '&model=' + encodeURIComponent(dscDimModel()) +
                '&dim=' + encodeURIComponent(dscDimKey()));
            var data = await res.json();
            var older = (data.messages || []).map(function (m) { m._restored = true; return m; });
            state.hasMore = !!data.hasMore;
            if (older.length) {
                // ★ KI-001：这里绝对不能再跑 renderMessages()。它会无条件重算
                //   start = total - MSG_RENDER_WINDOW，把刚取回的整页挤出 DOM，
                //   视口随即落到最后几条最新消息上 —— 就是「加载更早却跳到更晚」。
                //   改成把旧页直接前置插入现有 DOM：节点不重建，位置就能钉住。
                var n = older.length;
                state.pendingScrollTop = wrap.scrollTop;
                state.pendingScrollHeight = wrap.scrollHeight;
                dscShiftRenderedIdx(n);
                state.messages = older.concat(state.messages);
                prependMsgs(0, n);
                state.renderedStart = 0;
            }
        } catch (e) {
            toast('以前のメッセージの読み込みに失敗', 'error');
        } finally {
            state.loadingOlder = false;
            var s1 = $('dscLoadMoreSentinel');
            if (s1) s1.textContent = dscT('↑ 以前のメッセージを読み込む');
        }
    }

    async function loadFullReasoning(btn) {
        var body = btn.closest('.dsc-think-body');
        var panel = btn.closest('.dsc-think-panel');
        if (!body) return;
        var msgId = btn.getAttribute('data-msg-id');
        var sid = state.currentSessionId;
        if (!msgId || !sid) return;
        btn.textContent = dscT('読み込み中…');
        btn.disabled = true;
        try {
            // ★ 只读当前维度的 reasoning，避免跨维度读到另一边的思考内容
            var res = await fetch('/api/ds-chat/reasoning?sessionId=' + encodeURIComponent(sid) + '&id=' + encodeURIComponent(msgId) + '&dim=' + encodeURIComponent(dscDimKey()));
            var data = await res.json();
            var full = (data && data.reasoning) || '';
            if (full) {
                dscSetThinkContent(body, full);
                if (panel) panel.classList.add('open');
            } else {
                btn.textContent = dscT('（内容なし）');
            }
        } catch (err) {
            btn.textContent = dscT('読み込み失敗、タップで再試行');
            btn.disabled = false;
        }
    }

    // ============================================================
    // ★ 小説モード「摘要カード」の六語本地化
    //   ------------------------------------------------------------
    //   「📖 小説創作 / 分類： / テーマ： / タグ： / 目標文字数： / ストーリー設定：」
    //   はテンプレートが生成する固定フィールドで、ユーザーの自然言語ではない。
    //   しかし .dsc-msg-bubble（i18n の SKIP 区）に描画されるため DOM 自動翻訳は
    //   絶対に届かない。しかも保存データには旧フロントの日本語テンプレートと
    //   バックエンドの中国語テンプレートが混在 → 中国語 UI に日本語、他言語 UI に
    //   中国語が残る。ここで行単位にテンプレートを分解し、dscT で現在の UI 言語に
    //   組み直す。ユーザーが入力した値（分類 / テーマ / タグ / 設定）は一切改変しない。
    var DSC_NOVEL_SUM_LABELS = [
        '分類', '分类', 'Category', 'Catégorie', '분류', 'Категория',
        'テーマ', '主题', 'Theme', 'Thème', '테마', 'Тема',
        'タグ', '标签', 'Tags', 'Étiquettes', '태그', 'Теги',
        '目標文字数', '目标字数', 'Target characters', 'Target length',
        'Nombre de caractères cible', 'Longueur cible',
        'Целевое число символов', 'Целевой объём', '목표 글자 수',
        'ストーリー設定', '故事设定', 'Story setting', "Cadre de l'histoire",
        'Сюжет', '스토리 설정'
    ];

    // ラベルと値をくっつける：半角コロンで終わる訳語（en / ru）は値の前に空白を 1 つ
    function dscNovelLbl(key) {
        var lb = dscT(key);
        if (lb.charAt(lb.length - 1) === ':') lb += ' ';
        return lb;
    }

    function dscNovelSummaryLocalize(text) {
        var s = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
        if (s.slice(0, 2) !== '📖') return null;
        var lines = s.split('\n');
        if (lines.length < 4) return null;
        var vals = [];
        for (var i = 1; i < lines.length; i++) {
            var m = /^([^:：]{1,24})[:：]\s?([\s\S]*)$/.exec(lines[i]);
            if (!m) {
                if (!vals.length) return null;
                vals[vals.length - 1] += '\n' + lines[i];
                continue;
            }
            var lb = m[1].replace(/^\s+|\s+$/g, '');
            if (i === 1 && DSC_NOVEL_SUM_LABELS.indexOf(lb) < 0) return null;
            vals.push(m[2]);
        }
        if (vals.length < 4) return null;
        var out = [
            dscT('📖 小説創作'),
            dscNovelLbl('分類：') + vals[0],
            dscNovelLbl('テーマ：') + vals[1],
            dscNovelLbl('タグ：') + vals[2],
            dscNovelLbl('目標文字数：') + vals[3]
        ];
        if (vals.length > 4) out.push(dscNovelLbl('ストーリー設定：') + vals.slice(4).join('\n'));
        return out.join('\n');
    }

    // メッセージ気泡に出すテキスト：小説摘要カードだけ UI 言語へ組み直す
    function dscMsgBubbleText(m) {
        if (!m) return '';
        var c = m.content || '';
        if (m.role === 'user') {
            var loc = dscNovelSummaryLocalize(c);
            if (loc != null) return loc;
        }
        return c;
    }

    function createMsgEl(m, idx) {
        var wrap = document.createElement('div');
        wrap.className = 'dsc-msg ' + (m.role === 'user' ? 'user' : 'assistant');
        if (typeof idx === 'number') wrap.dataset.idx = idx;
        if (m && m.id != null && m.id !== '') wrap.dataset.mid = String(m.id);
        var isUser = m.role === 'user';

        var attachHtml = '';
        if (m.attachments) {
            var ids = m.attachments.split(',').filter(Boolean);
            ids.forEach(function (fid) {
                attachHtml += '<div class="dsc-msg-attach" data-fid="' + fid + '" onclick="window.open(\'/api/ds-files/download?id=' + fid + '\',\'_blank\')">' +
                    '<span class="ic">📎</span><span class="nm">' + dscT('添付') + '</span></div>';
            });
        }

        var thinkHtml = '';
        // ★ 超长思考链（工具模式可达 50 万字）不塞进 innerHTML：
        //   几十万字拼进 HTML 字符串会一次性触发巨型字符串构造 + 整段布局。
        //   先留空，wrap 建好后用分块渲染填充（dscSetThinkContent）。
        var thinkLongText = null;
        var thinkLongBtn = '';
        if (!isUser && m.reasoning && String(m.reasoning).trim()) {
            var loadFullBtn = '';
            if (m.reasoningTruncated) {
                loadFullBtn = '<button class="dsc-think-load-full" type="button" data-msg-id="' + escapeHtml(m.id) + '">' + dscT('思考チェーン全体を展開') + '</button>';
            }
            var thinkInner = escapeHtml(m.reasoning);
            if (String(m.reasoning).length > 8000) {
                thinkInner = '';
                thinkLongText = String(m.reasoning);
                thinkLongBtn = loadFullBtn;
                loadFullBtn = '';
            }
            thinkHtml =
                '<div class="dsc-think-panel">' +
                '<div class="dsc-think-header">' +
                '<span class="icon">🧠</span>' +
                '<span class="label">' + dscT('msg_reasoning_card_title') + '</span>' +
                '<span class="arrow">›</span>' +
                '</div>' +
                '<div class="dsc-think-body">' + thinkInner + loadFullBtn + '</div>' +
                '</div>';
        }

        var copyBtnHtml = '';
        if (typeof idx === 'number') {
            copyBtnHtml = '<button class="dsc-msg-copy-btn" data-idx="' + idx + '" title="' + dscT('このメッセージをコピー') + '">📋 ' + dscT('msg_action_copy') + '</button>';
        }
        // ★ 翻訳ボタン（AI の返信のみ／コピーボタンの直前）と翻訳結果ブロック
        var translateBtnHtml = '';
        var translationHtml = '';
        if (!isUser && typeof idx === 'number') {
            translateBtnHtml = '<button class="dsc-msg-translate-btn" data-idx="' + idx + '" title="' + dscT('この返信を中国語に翻訳') + '">🌐 ' + dscT('msg_action_translate') + '</button>';
            if (m._translation) {
                translationHtml = '<div class="dsc-msg-translation">' + dscTransBoxHtml(m) + '</div>';
            } else {
                translationHtml = '<div class="dsc-msg-translation" style="display:none"></div>';
            }
        }
        var speakBtnHtml = '';
        if (!isUser && typeof idx === 'number') {
            speakBtnHtml = '<button class="dsc-msg-speak-btn" data-idx="' + idx + '" title="' + dscT('このメッセージを読み上げ') + '">' + '🔊 ' + dscT('msg_action_speak') + '</button>';
        }

        var usageHtml = (!isUser && m.usage) ? dsUsageBlockHtml(m.usage, m.model || state.currentModel) : '';

        wrap.innerHTML =
            '<div class="dsc-msg-avatar">' + (isUser ? '🧑' : '🤖') + '</div>' +
            '<div class="dsc-msg-content">' +
            thinkHtml +
            '<div class="dsc-msg-bubble">' + renderMarkdown(dscMsgBubbleText(m)) + attachHtml + '</div>' +
            dscInlinePicsHtml(m) +
            usageHtml +
            translationHtml +
            '<div class="dsc-msg-meta">' +
            '<span class="dsc-msg-time">' + formatTime(m.createdAt) + '</span>' +
            translateBtnHtml + copyBtnHtml + speakBtnHtml +
            '</div>' +
            '</div>';

        if (thinkLongText) {
            var thinkBodyEl = wrap.querySelector('.dsc-think-body');
            if (thinkBodyEl) {
                dscSetThinkContent(thinkBodyEl, thinkLongText);
                if (thinkLongBtn) thinkBodyEl.insertAdjacentHTML('beforeend', thinkLongBtn);
            }
        }

        // ★ 交互卡片只在本会话内保留：切语言/重绘不丢，但刷新后不再从落库数据复活。
        //   落库消息在装载时打 _restored 标记，渲染时直接跳过卡片。
        if (!isUser && m.sources && m.sources.length && !m._restored) {
            var srcHost = dscSrcHost(wrap, true);
            if (srcHost) {
                var srcSnap = m.sources;
                var contentSnap = m.content || '';
                requestAnimationFrame(function () {
                    try { dscRenderSrcCards(srcHost, srcSnap, contentSnap); } catch (e) {}
                });
            }
        }
        return wrap;
    }

    function appendMessageEl(m) {
        var wrap = $('dscMessages');
        if (!wrap) return;
        var empty = wrap.querySelector('.dsc-msg-empty');
        if (empty) empty.remove();
        var idx = state.messages.length;
        var el = createMsgEl(m, idx);
        wrap.appendChild(el);
        scrollToBottom(true);
        requestAnimationFrame(function () { renderMath(el); });
    }

    function showTyping(label) {
        var wrap = $('dscMessages');
        if (!wrap) return;
        var el = document.createElement('div');
        el.className = 'dsc-msg assistant';
        el.id = 'dscTypingIndicator';
        el.innerHTML =
            '<div class="dsc-msg-avatar">🤖</div>' +
            '<div class="dsc-msg-content">' +
            '<div class="dsc-msg-bubble">' +
            '<div style="font-size:0.75rem;color:#9ca3af;margin-bottom:6px;">' + dscT(label || '生成中...') + '</div>' +
            '<div class="dsc-typing"><span></span><span></span><span></span></div>' +
            '</div>' +
            '</div>';
        wrap.appendChild(el);
        scrollToBottom(true);
    }

    function hideTyping() {
        var el = $('dscTypingIndicator');
        if (el) el.remove();
    }

    function createStreamingMsgEl() {
        var wrap = document.createElement('div');
        wrap.className = 'dsc-msg assistant';
        wrap.id = 'dscStreamingMsg';

        wrap.innerHTML =
            '<div class="dsc-msg-avatar">🤖</div>' +
            '<div class="dsc-msg-content">' +
                '<div class="dsc-think-panel open" id="dscStreamThinkPanel" style="display:none;">' +
                    '<div class="dsc-think-header">' +
                        '<span class="icon">🧠</span>' +
                        '<span class="label" id="dscStreamThinkLabel">考えています…</span>' +
                        '<span class="arrow">›</span>' +
                    '</div>' +
                    '<div class="dsc-think-body" id="dscStreamThinkBody" style="max-height:300px;overflow-y:auto;"></div>' +
                '</div>' +
                '<div class="dsc-msg-bubble" id="dscStreamBubble"></div>' +
                '<div class="dsc-msg-usage" id="dscStreamUsage" style="display:none;"></div>' +
                '<div class="dsc-msg-meta">' +
                    '<span class="dsc-msg-time"></span>' +
                '</div>' +
            '</div>';

        var wrapMsg = $('dscMessages');
        if (wrapMsg) {
            var empty = wrapMsg.querySelector('.dsc-msg-empty');
            if (empty) empty.remove();
            wrapMsg.appendChild(wrap);
        }
        return wrap;
    }

    // ============================================================
    // ★ 高速版タイプライター：最初の文字を素早く表示 + 大きなステップ幅
    // ============================================================
    // 豆包（方舟）通道判定：只用于打字机步长分支，DeepSeek 通道不受影响。
    function dscTyperIsDoubao() {
        try {
            if (dscDimKey() === 'db') return true;
            return dscIsDoubaoModelId(dscDimModel());
        } catch (e) { return false; }
    }

    // ============================================================
    // ★ 豆包モード専用：インタラクティブな引用カード
    //   SSE 'sources' で {items:[{title,url,snippet,source}]} が届く。
    //     ・ヘッダをタップ → カード群を折りたたみ / 展開
    //     ・カード本体をタップ → 摘要を展開
    //     ・タイトルをタップ → 新しいタブで元ページを開く
    //   DeepSeek 通道ではバックエンドが 'sources' を送らないので、
    //   この UI は豆包モードでのみ現れる（要件：豆包モード限定）。
    // ============================================================
    function dscPluginLabel(plugin) {
        plugin = String(plugin || '');
        if (plugin === 'moji') return '墨迹天气';
        if (plugin === 'toutiao') return '头条图文';
        if (plugin === 'douyin') return '抖音百科';
        return '联网来源';
    }

    function dscPluginIcon(plugin) {
        plugin = String(plugin || '');
        if (plugin === 'moji') return '🌤️';
        if (plugin === 'toutiao') return '📰';
        if (plugin === 'douyin') return '📚';
        return '🔗';
    }

    function dscPluginHome(plugin) {
        plugin = String(plugin || '');
        if (plugin === 'moji') return 'https://www.moji.com/';
        if (plugin === 'toutiao') return 'https://www.toutiao.com/';
        if (plugin === 'douyin') return 'https://www.douyin.com/';
        return '';
    }

    /* 没有真实缩略图时的内联 SVG 封面：保证三类插件卡片一定有图。
       不依赖外网、不会被 CORS 拦住，也不会出现破图。 */
    function dscPluginSvg(plugin) {
        var label = dscPluginLabel(plugin);
        var color = plugin === 'moji' ? '#0ea5e9'
            : (plugin === 'toutiao' ? '#ef4444' : (plugin === 'douyin' ? '#111827' : '#4f46e5'));
        var soft = plugin === 'moji' ? '#e0f2fe'
            : (plugin === 'toutiao' ? '#fee2e2' : (plugin === 'douyin' ? '#e5e7eb' : '#eef2ff'));
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">'
            + '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
            + '<stop offset="0" stop-color="' + soft + '"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs>'
            + '<rect width="120" height="120" rx="18" fill="url(#g)"/>'
            + '<circle cx="60" cy="48" r="24" fill="' + color + '" opacity=".13"/>'
            + '<text x="60" y="55" text-anchor="middle" font-size="24">' + dscPluginIcon(plugin) + '</text>'
            + '<text x="60" y="88" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="700" fill="' + color + '">'
            + label + '</text>'
            + '<text x="60" y="104" text-anchor="middle" font-family="sans-serif" font-size="8" fill="#94a3b8">KEWE PLUGIN</text>'
            + '</svg>';
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    function dscSrcThumb(item) {
        item = item || {};
        var raw = String(item.image || item.image_url || item.thumbnail || item.cover || '').trim();
        if (/^data:image\//i.test(raw)) return raw;
        // 后端已经代理过的相对路径（/api/...）必须原样使用：
        // 旧实现只认 http(s)，会把代理地址当成“没有图”而退回 SVG 占位。
        if (raw.charAt(0) === '/') return raw;
        if (/^https?:\/\//i.test(raw)) {
            return '/api/doubao/search/image?u=' + encodeURIComponent(raw);
        }
        return dscPluginSvg(item.plugin || '');
    }

    function dscSrcSafeUrl(u) {
        u = String(u || '').trim();
        return /^https?:\/\//i.test(u) ? u : '';
    }

    function dscBindSrcHost(host) {
        if (!host || host.dataset.srcBound === '1') return;
        host.dataset.srcBound = '1';
        host.addEventListener('error', function (ev) {
            var el = ev.target;
            if (el && el.tagName === 'IMG' && el.dataset.fallback && el.src !== el.dataset.fallback) {
                el.src = el.dataset.fallback;
                return;
            }
            // 视频 / 音频源不可用（防盗链、404、格式不支持）：不能留一个死黑框，
            // 降级为「打开原文」，用户仍可跳转观看。
            if (el && (el.tagName === 'VIDEO' || el.tagName === 'AUDIO')) {
                var box = el.closest ? el.closest('.dsc-src-media') : null;
                if (box) {
                    box.innerHTML = '<div class="dsc-src-mediaerr">'
                        + escapeHtml(dscT('媒体无法在此直接播放，请用下方「打开原文」查看')) + '</div>';
                }
            }
        }, true);
        host.addEventListener('click', function (ev) {
            var tn = ev.target;
            if (!tn || !tn.closest) return;
            if (tn.closest('.dsc-src-head')) {
                // ★ 只切换本卡的折叠态，绝不重绘列表。
                //   旧实现用全局 state.srcOpenAll + state.typer.srcItems 重绘：
                //   历史消息的 host 被灌进「当前这轮」的 items（甚至空数组），
                //   于是用户点一下折叠，整块来源卡就消失。
                var willCollapse = !host.classList.contains('collapsed');
                host.classList.toggle('collapsed', willCollapse);
                host.dataset.userCollapsed = willCollapse ? '1' : '0';
                var hdEl = host.querySelector('.dsc-src-head');
                if (hdEl) hdEl.setAttribute('aria-expanded', willCollapse ? 'false' : 'true');
                var arEl = host.querySelector('.dsc-src-arrow');
                if (arEl) arEl.textContent = willCollapse ? '▸' : '▾';
                return;
            }
            var card = tn.closest('.dsc-src-card');
            if (!card) return;
            if (tn.closest('[data-src-copy]')) {
                var snip = card.querySelector('.dsc-src-snip');
                var text = snip ? snip.textContent : '';
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(text);
                    } else {
                        var ta = document.createElement('textarea');
                        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
                        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
                    }
                    if (window.toast) toast('摘要已复制', 'success');
                } catch (e) { if (window.toast) toast('复制失败，请长按选择文本', 'info'); }
                return;
            }
            if (tn.closest('[data-src-toggle]')) {
                card.classList.toggle('open');
                var btn = card.querySelector('[data-src-toggle]');
                if (btn) {
                    btn.textContent = card.classList.contains('open') ? '收起摘要' : '查看摘要';
                    btn.setAttribute('aria-expanded', card.classList.contains('open') ? 'true' : 'false');
                }
                var oldExp = card.querySelector('.dsc-src-exp');
                if (oldExp) oldExp.textContent = card.classList.contains('open') ? '－' : '＋';
                return;
            }
            // 缩略图 / 放大按钮 → 灯箱
            if (tn.closest('[data-src-zoom]') || (tn.tagName === 'IMG' && tn.classList.contains('dsc-src-thumb'))) {
                var zi = card.querySelector('.dsc-src-thumb');
                var zu = zi ? (zi.getAttribute('data-orig') || '') : '';
                if (!zu) {
                    var tn0 = card.querySelector('.dsc-src-title');
                    zu = tn0 && tn0.href ? tn0.href : '';
                }
                var zn = card.querySelector('.dsc-src-title');
                dscOpenLightbox(zu, zn ? zn.textContent.trim() : 'image');
                return;
            }
            // 下载：走 /api/dl，跨域也能拿到真实文件名
            var dlA = tn.closest('[data-src-dl]');
            if (dlA) {
                if (window.toast) toast(dscT('开始下载'), 'success');
                return;
            }
            if (tn.tagName === 'A') return;
            card.classList.toggle('open');
            var oldExp2 = card.querySelector('.dsc-src-exp');
            if (oldExp2) oldExp2.textContent = card.classList.contains('open') ? '－' : '＋';
        });
    }

    // ============================================================
    // 媒体类型识别：卡片里的视频 / 音频 / 文档 / 图片
    //   —— 决定用 <video> / <audio> 内联播放，还是走灯箱 / 下载。
    // ============================================================
    function dscMediaKind(u) {
        var x = String(u || '').toLowerCase();
        if (!x) return '';
        if (/\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/.test(x)) return 'video';
        if (/\.(mp3|wav|m4a|aac|ogg|flac|opus)(\?|#|$)/.test(x)) return 'audio';
        if (/\.(pdf|docx?|xlsx?|pptx?|txt|md|csv|zip|rar|7z)(\?|#|$)/.test(x)) return 'doc';
        if (/\.(jpg|jpeg|png|gif|webp|avif|bmp|svg)(\?|#|$)/.test(x)) return 'image';
        return '';
    }

    // /api/dl 统一代理：inline=1 用于 <video>/<audio> 内联播放（支持 Range），
    // 不带 inline 就是下载（后端强制 Content-Disposition: attachment）。
    function dscDlUrl(u, name, inline) {
        var raw = String(u || '').trim();
        if (!/^https?:\/\//i.test(raw)) return '';
        return '/api/dl?u=' + encodeURIComponent(raw)
            + (name ? '&name=' + encodeURIComponent(name) : '')
            + (inline ? '&inline=1' : '');
    }

    // 正文里已经出现的图片（Markdown / <img>）：用来给没有封面的卡片补图，
    // 这样「抖音百科 / 头条图文」不会只剩一个灰底占位。
    function dscHarvestImages(text) {
        var out = [];
        var seen = {};
        var s = String(text || '');
        function push(u) {
            if (!u) return;
            var fp = dscImgFingerprint(u) || u;
            if (seen[fp]) return;      // 同一张图的不同尺寸只算一张
            seen[fp] = 1;
            out.push(u);
        }
        var re = /!\[[^\]]*\]\(\s*(https?:\/\/[^\s)]+|\/api\/[^\s)]+)\s*\)/g;
        var m;
        while ((m = re.exec(s)) !== null) {
            push(m[1]);
            if (out.length >= 24) break;
        }
        var re2 = /<img[^>]+src=["'](https?:\/\/[^"']+|\/api\/[^"']+)["']/gi;
        while ((m = re2.exec(s)) !== null) {
            push(m[1]);
            if (out.length >= 24) break;
        }
        return out;
    }

    // 灯箱：点卡片缩略图 / 正文图片即全屏预览，带下载与关闭。
    function dscOpenLightbox(url, name) {
        var raw = String(url || '').trim();
        if (!raw) return;
        var box = document.getElementById('dsc-lightbox');
        if (!box) {
            box = document.createElement('div');
            box.id = 'dsc-lightbox';
            box.className = 'dsc-lightbox';
            box.innerHTML = '<div class="dsc-lb-inner">'
                + '<img class="dsc-lb-img" alt="">'
                + '<div class="dsc-lb-bar">'
                + '<a class="dsc-lb-btn" data-lb-dl download target="_blank" rel="noopener noreferrer"></a>'
                + '<button type="button" class="dsc-lb-btn" data-lb-close></button>'
                + '</div></div>';
            document.body.appendChild(box);
            box.addEventListener('click', function (ev) {
                var t = ev.target;
                if (!t) return;
                // 点背景、点「关闭」、点图片本身都收起：手机上图片铺满屏幕，
                // 只允许点四角背景关闭会让人觉得「关不掉」。
                if (t === box || (t.closest && t.closest('[data-lb-close]'))
                    || (t.classList && t.classList.contains('dsc-lb-img'))) {
                    box.classList.remove('on');
                    document.body.classList.remove('dsc-lb-open');
                }
            });
            document.addEventListener('keydown', function (ev) {
                if (ev.key === 'Escape') {
                    box.classList.remove('on');
                    document.body.classList.remove('dsc-lb-open');
                }
            });
        }
        var img = box.querySelector('.dsc-lb-img');
        var dl = box.querySelector('[data-lb-dl]');
        var cls = box.querySelector('[data-lb-close]');
        if (dl) dl.textContent = dscT('下载');
        if (cls) cls.textContent = dscT('关闭');
        var show = /^\/api\//.test(raw) ? raw
            : (/^https?:\/\//i.test(raw) ? '/api/dl?u=' + encodeURIComponent(raw) + '&inline=1' : raw);
        img.src = show;
        if (dl) {
            if (/^https?:\/\//i.test(raw)) {
                // 远程图走后端 /api/dl：由服务端按 Content-Type 给出带后缀的文件名
                dl.href = dscDlUrl(raw, name || 'image.jpg', false);
                dl.setAttribute('download', '');
            } else if (/^data:image\//i.test(raw)) {
                // data URI 没有响应头可依，只能在前端按 MIME 拼文件名
                dl.href = raw;
                dl.setAttribute('download',
                    (name || 'image') + '.' + (dscDataUriExt(raw) || 'png'));
            } else {
                dl.href = raw;
                dl.setAttribute('download', '');
            }
        }
        box.classList.add('on');
        document.body.classList.add('dsc-lb-open');
    }

    // 调试与自动化测试入口（只读渲染，不改变业务状态）
    window.dscOpenLightbox = dscOpenLightbox;

    /* 正文末尾的配图条：插件配好的图不能只躺在折叠卡片里。
       用户滚到回答末尾就应该直接看见图，点一下能放大。
       正文本身已经画了图片时不再追加，避免同一张图出现两次。 */
    function dscInlinePicsHtml(m) {
        if (!m || !m.sources || !m.sources.length) return '';
        var content = String(m.content || '');
        if (/!\[[^\]]*\]\(/.test(content)) return '';
        var pics = [];
        var seen = {};
        for (var i = 0; i < m.sources.length; i++) {
            var s = m.sources[i] || {};
            // ★ 插件交互卡不配图：对应信源即使带图也不再抽到正文末尾。
            if (s.kind === 'plugin_result' || s.plugin === 'moji' || s.plugin === 'toutiao' || s.plugin === 'douyin') continue;
            var u = String(s.image || s.image_url || s.thumbnail || s.cover || '').trim();
            if (!u) continue;
            var fp = dscImgFingerprint(u);
            if (fp && seen[fp]) continue;
            if (fp) seen[fp] = 1;
            pics.push(u);
            if (pics.length >= 4) break;
        }
        if (!pics.length) return '';
        var html = '<div class="dsc-inline-pics">';
        for (var j = 0; j < pics.length; j++) {
            var raw = pics[j];
            var src = (raw.charAt(0) === '/' || /^data:image\//i.test(raw))
                ? raw
                : '/api/dl?u=' + encodeURIComponent(raw) + '&inline=1';
            html += '<img class="dsc-inline-pic" src="' + escapeHtml(src) + '"'
                + ' data-inline-src="' + escapeHtml(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">';
        }
        html += '</div>';
        return html;
    }
    window.__dscInlinePicsHtml = dscInlinePicsHtml;

    // 正文配图条的点击放大（事件委托，覆盖流式与历史重绘两条路径）
    document.addEventListener('click', function (ev) {
        var t = ev.target;
        if (!t || !t.closest) return;
        var pic = t.closest('.dsc-inline-pic');
        if (!pic) return;
        ev.preventDefault();
        ev.stopPropagation();
        dscOpenLightbox(pic.getAttribute('data-inline-src') || pic.getAttribute('src') || '', 'image');
    }, true);

    function dscRenderSrcCards(host, items, contentHint) {
        if (!host) return;
        items = items || [];
        if (!items.length) { host.style.display = 'none'; return; }
        var openAll = !!state.srcOpenAll;
        var plugin = String((items[0] && items[0].plugin) || host.dataset.plugin || '');
        host.dataset.plugin = plugin;
        var label = dscPluginLabel(plugin);
        var headLabel = plugin ? label + ' · 交互卡片' : dscT('ネット検索ソース');
        // ★ 不再从正文抓图当封面（用户要求：插件交互卡片不配图）。
        //   只使用信源自身携带的 image；没有就画插件图标占位。
        var pool = [];
        var poolUsed = 0;
        var html = '<div class="dsc-src-head" role="button" tabindex="0" aria-expanded="' + (openAll ? 'true' : 'false') + '">'
            + '<span class="dsc-src-ic">' + dscPluginIcon(plugin) + '</span>'
            + '<span class="dsc-src-tt">' + escapeHtml(headLabel) + ' · ' + items.length + '</span>'
            + '<span class="dsc-src-arrow">' + (openAll ? '▾' : '▸') + '</span>'
            + '</div><div class="dsc-src-list">';
        for (var i = 0; i < items.length; i++) {
            var s = items[i] || {};
            var dom = '';
            try { dom = new URL(s.url).hostname.replace(/^www\./, ''); }
            catch (e) { dom = s.source || label; }
            var snip = String(s.snippet || '');
            var safeUrl = dscSrcSafeUrl(s.url);
            var title = String(s.title || s.url || label);
            var open = openAll || s.kind === 'plugin_result' || !snip;

            // —— 封面：优先 item.image，其次正文里抓到的图，最后插件 SVG ——
            var coverRaw = String(s.image || s.image_url || s.thumbnail || s.cover || '').trim();
            var coverSrc = '';
            if (coverRaw) {
                if (coverRaw.charAt(0) === '/' || /^data:image\//i.test(coverRaw)) {
                    coverSrc = coverRaw;
                } else if (/^https?:\/\//i.test(coverRaw)) {
                    coverSrc = '/api/dl?u=' + encodeURIComponent(coverRaw) + '&inline=1';
                }
            } else if (poolUsed < pool.length) {
                var pu = pool[poolUsed++];
                coverSrc = (pu.charAt(0) === '/' || /^data:image\//i.test(pu))
                    ? pu
                    : '/api/dl?u=' + encodeURIComponent(pu) + '&inline=1';
                s.image = pu;
            }
            var thumb = coverSrc || dscSrcThumb(s);
            var fallback = dscPluginSvg(s.plugin || plugin);

            // —— 媒体：视频 / 音频内联播放，文档给预览+下载 ——
            var mKind = dscMediaKind(safeUrl);
            var mediaHtml = '';
            if (safeUrl && mKind === 'video') {
                mediaHtml = '<div class="dsc-src-media"><video class="dsc-src-video" controls preload="metadata"'
                    + ' playsinline webkit-playsinline src="' + escapeHtml(dscDlUrl(safeUrl, title, true)) + '"></video></div>';
            } else if (safeUrl && mKind === 'audio') {
                mediaHtml = '<div class="dsc-src-media"><audio class="dsc-src-audio" controls preload="metadata"'
                    + ' src="' + escapeHtml(dscDlUrl(safeUrl, title, true)) + '"></audio></div>';
            } else if (safeUrl && mKind === 'doc') {
                mediaHtml = '<div class="dsc-src-doc"><span class="dsc-src-docic">📄</span>'
                    + '<span class="dsc-src-docname">' + escapeHtml(title) + '</span>'
                    + '<a class="dsc-src-act dsc-src-view" href="' + escapeHtml(dscDlUrl(safeUrl, title, true))
                    + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(dscT('预览')) + '</a></div>';
            }

            var titleHtml = safeUrl
                ? '<a class="dsc-src-title" href="' + escapeHtml(safeUrl) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(title) + '</a>'
                : '<span class="dsc-src-title">' + escapeHtml(title) + '</span>';
            var dlHref = safeUrl ? dscDlUrl(safeUrl, title, false) : '';
            html += '<div class="dsc-src-card' + (open ? ' open' : '') + ' dsc-src-kind-' + escapeHtml(plugin) + '"'
                + ' data-plugin="' + escapeHtml(plugin) + '">'
                + '<div class="dsc-src-thumb-wrap' + (mKind === 'video' ? ' is-video' : '') + '">'
                + '<img class="dsc-src-thumb" src="' + escapeHtml(thumb) + '"'
                + ' data-orig="' + escapeHtml(coverSrc) + '"'
                + ' data-fallback="' + escapeHtml(fallback) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
                + (mKind === 'video' ? '<span class="dsc-src-play">▶</span>' : '')
                + '</div>'
                + '<div class="dsc-src-main">'
                + '<div class="dsc-src-topline"><span class="dsc-src-badge">' + escapeHtml(label) + '</span>'
                + '<span class="dsc-src-meta">' + escapeHtml(dom) + '</span></div>'
                + titleHtml
                + mediaHtml
                + (snip ? '<div class="dsc-src-snip">' + escapeHtml(snip) + '</div>' : '')
                + '<div class="dsc-src-actions">'
                + (snip ? '<button type="button" class="dsc-src-act" data-src-toggle aria-expanded="' + (open ? 'true' : 'false') + '">'
                    + (open ? dscT('收起摘要') : dscT('查看摘要')) + '</button>' : '')
                + (safeUrl ? '<a class="dsc-src-act dsc-src-open" href="' + escapeHtml(safeUrl) + '" target="_blank" rel="noopener noreferrer">' + (s.kind === 'plugin_result' ? dscT('打开官网') : dscT('打开原文')) + '</a>' : '')
                + (dlHref ? '<a class="dsc-src-act dsc-src-dl" href="' + escapeHtml(dlHref) + '" download rel="noopener noreferrer"'
                    + ' data-src-dl="1">' + escapeHtml(dscT('下载')) + '</a>' : '')
                + (coverSrc ? '<button type="button" class="dsc-src-act" data-src-zoom>' + escapeHtml(dscT('放大')) + '</button>' : '')
                + (snip ? '<button type="button" class="dsc-src-act" data-src-copy>' + escapeHtml(dscT('复制摘要')) + '</button>' : '')
                + '</div>'
                + '</div>'
                + (snip ? '<span class="dsc-src-exp">' + (open ? '－' : '＋') + '</span>' : '')
                + '</div>';
        }
        html += '</div>';
        host._dscSrcItems = items;
        host._dscSrcCount = items.length;
        host.innerHTML = html;
        host.style.display = '';
        // ★ 渲染后不要覆盖用户手动折叠/展开的结果，否则每次重绘都会「自己弹开」。
        if (host.dataset.userCollapsed === '1') {
            host.classList.add('collapsed');
            var hd2 = host.querySelector('.dsc-src-head');
            if (hd2) hd2.setAttribute('aria-expanded', 'false');
            var ar2 = host.querySelector('.dsc-src-arrow');
            if (ar2) ar2.textContent = '▸';
        } else if (host.dataset.userCollapsed === '0') {
            host.classList.remove('collapsed');
            var hd3 = host.querySelector('.dsc-src-head');
            if (hd3) hd3.setAttribute('aria-expanded', 'true');
            var ar3 = host.querySelector('.dsc-src-arrow');
            if (ar3) ar3.textContent = '▾';
        } else {
            host.classList.toggle('collapsed', !openAll);
        }
    }
    window.__dscRenderSrcCards = dscRenderSrcCards;
    // 供真机 DOM 回归使用（与上面的渲染函数同一闭包，绑定同一个事件委托）
    window.__dscBindSrcHost = dscBindSrcHost;

    /* 插件返回没有 citations 时，仍然给出一张可交互的结果卡：
       标题 + 摘要（模型刚生成的完整内容）+ 内联封面 + 复制/打开官网按钮。
       保证墨迹天气、头条图文、抖音百科都不会只剩一段裸文本。 */
    function dscEnsurePluginCard(aiMsgEl, t) {
        // ★ 放宽：以前 `if (!t.srcPlugin) return` 会让「默认全网检索
        //   (search_engine) / 其它信源」整个兜底链路失效，正文有引用也永远不出卡。
        if (!t) return;
        if (!t.srcPlugin && !(t.srcItems && t.srcItems.length) && !t.pluginUsed) return;
        if (t.srcItems && t.srcItems.length) {
            // ★ 不再把正文图片塞进卡片封面：插件卡片不配图。
            //   已画过且条数没变就不重绘，避免把用户的折叠状态/滚动位置打回默认。
            var oldHost = dscSrcHost(aiMsgEl, false);
            if (!oldHost || oldHost._dscSrcCount !== t.srcItems.length) {
                dscRenderSrcCards(dscSrcHost(aiMsgEl, true), t.srcItems);
            }
            return;
        }
        var text = String(t.contentBuf || '').trim();
        if (!text) return;
        var plugin = String(t.srcPlugin);
        var label = dscPluginLabel(plugin);
        if (!t.srcItems) t.srcItems = [];
        // ★ 插件卡片不配图：正文里的图仍留在正文，不再复制成卡片封面。
        t.srcItems.push({
            title: label + ' · 本次结果',
            url: dscPluginHome(plugin),
            snippet: text.length > 1800 ? text.slice(0, 1800) + '…' : text,
            source: label,
            plugin: plugin,
            kind: 'plugin_result',
            image: '',
            images: []
        });
        dscRenderSrcCards(dscSrcHost(aiMsgEl, true), t.srcItems);
    }

    function dscSrcHost(aiMsgEl, create) {
        if (!aiMsgEl) return null;
        var host = aiMsgEl.querySelector('.dsc-src-cards');
        if (!host && create) {
            host = document.createElement('div');
            host.className = 'dsc-src-cards';
            var bubble = aiMsgEl.querySelector('.dsc-msg-bubble');
            if (bubble && bubble.parentNode) {
                bubble.parentNode.insertBefore(host, bubble.nextSibling);
            } else {
                (aiMsgEl.querySelector('.dsc-msg-content') || aiMsgEl).appendChild(host);
            }
            dscBindSrcHost(host);
        }
        return host;
    }

    // ★ 思考チェーン本文の描画：単一のテキストノードを書き換える方式（O(1) ノード）
    //   旧実装は増えた分を毎回 appendChild していたため、長い思考では
    //   テキストノードが数千個に増え、1 フレームごとのレイアウト/描画コストが
    //   線形に膨らんで「一卡一卡」になっていた。
    //   ここでは常に 1 ノードの data を差し替えるだけにして、
    //   思考が何万字になっても 1 回の描画コストを一定に保つ。
    // ★ 思考链 DOM 窗口（2026-12-17 · 修复「前端卡死」）
    //   工具模式的多轮会话里，一条消息的思考链实测可达 54.9 万字。
    //   把整段写进同一个文本节点后，浏览器每次布局都要对这几十万字重新断行：
    //   手机上单次 reflow 可达数百毫秒，而流式期间每 16ms 追加一次、每 40ms 读
    //   一次 scrollHeight —— 主线程被永久占满，界面「不继续出字、不继续渲染」。
    //   这里只把尾部窗口写进 DOM（流式期间用户跟的就是尾部最新内容），
    //   窗口按块向前滑动（不是每帧都滑）；结束后的完整内容由分块渲染接管。
    var DSC_THINK_DOM_WINDOW = 24000;
    var DSC_THINK_DOM_KEEP = 16000;
    var DSC_THINK_CHUNK_CHARS = 4000;

    function dscFlushThinkText(t, forceScroll) {
        var el = t.thinkBodyEl;
        if (!el) return;
        var full = t.reasoningShown || '';
        var base = t.thinkDomBase || 0;
        if (base > full.length) base = 0;
        if (full.length - base > DSC_THINK_DOM_WINDOW) {
            base = Math.max(0, full.length - DSC_THINK_DOM_KEEP);
        }
        var baseChanged = base !== (t.thinkDomBase || 0);
        t.thinkDomBase = base;
        var txt = base > 0 ? full.slice(base) : full;

        // ★ 窗口内再按 DSC_THINK_CHUNK_CHARS 分块（每块一个 .dsc-think-chunk，
        //   CSS content-visibility:auto）。实测 2.4 万字单个文本节点每次
        //   追加 + 重新布局 13.5ms（手机上更高，帧预算 16ms 直接吃满），
        //   分块后只有最后一块在长，追加 + 布局 0.1ms。窗口滑动时整窗重建一次。
        var chunks = t.thinkDomChunks;
        var chunksOk = chunks && chunks.length && chunks[0].parentNode === el;
        if (baseChanged || !chunksOk) {
            el.textContent = '';
            chunks = [];
            for (var ci = 0; ci < txt.length; ci += DSC_THINK_CHUNK_CHARS) {
                var cd = document.createElement('div');
                cd.className = 'dsc-think-chunk';
                cd.textContent = txt.slice(ci, ci + DSC_THINK_CHUNK_CHARS);
                el.appendChild(cd);
                chunks.push(cd);
            }
            t.thinkDomChunks = chunks;
            t.thinkDomNode = null;
            t.thinkDomText = txt;
        } else if (t.thinkDomText !== txt) {
            var need = Math.ceil(txt.length / DSC_THINK_CHUNK_CHARS);
            if (need < 1) need = 1;
            while (chunks.length < need) {
                var nd = document.createElement('div');
                nd.className = 'dsc-think-chunk';
                el.appendChild(nd);
                chunks.push(nd);
            }
            while (chunks.length > need) {
                var od = chunks.pop();
                if (od.parentNode === el) el.removeChild(od);
            }
            // 只有最后一块在增长（前面的块都是 txt 里完整的 4000 字切片）
            var li = chunks.length - 1;
            var want = txt.slice(li * DSC_THINK_CHUNK_CHARS);
            if (chunks[li].textContent !== want) chunks[li].textContent = want;
            t.thinkDomText = txt;
        }
        if (t.thinkPanelEl && t.thinkPanelEl.classList.contains('open')) {
            var now = (window.performance && performance.now) ? performance.now() : Date.now();
            // ★ 90ms の間引きを廃止した。間引くと 5〜6 フレーム（数百〜数千 px）ぶんを
            //   置き去りにしてから一気に飛ぶ＝「滚一会儿停一下」に見える。
            //   dscFlushThinkText はもともと毎フレーム DOM を書き換えているので、
            //   その直後に scrollHeight を読んで貼り直すコストは同じレイアウト
            //   パスに相乗りするだけで、追加の強制レイアウトは発生しない。
            t.lastThinkScrollTs = now;
            dscThinkFollowBottom(t, el, forceScroll);
        }
        t.thinkFlushedLen = t.reasoningShown.length;
    }

    // ★ 把「完整」思考文本写入思考区（流结束 / 历史消息 / 展开全文）：
    //   短文本仍然一句 textContent；超长文本按块切开，配合 CSS
    //   `.dsc-think-chunk { content-visibility: auto; }`，屏幕外的块不参与布局，
    //   54 万字的面板打开也不再卡死。
    function dscSetThinkContent(el, text) {
        if (!el) return;
        var s = String(text || '');
        if (s.length <= DSC_THINK_CHUNK_CHARS * 2) {
            el.textContent = s;
            return;
        }
        el.textContent = '';
        var CH = DSC_THINK_CHUNK_CHARS;
        var i = 0;
        while (i < s.length) {
            var end = Math.min(s.length, i + CH);
            var body = null;
            if (end < s.length) {
                // ★ 块边界尽量落在换行符上：换行符被「吃掉」由块级 DIV 自带换行代替，
                //   这样分块不会在句子中间插入新的换行，视觉与整段渲染一致。
                var nl = s.lastIndexOf('\n', end);
                if (nl > i + Math.floor(CH / 2)) {
                    body = s.slice(i, nl);
                    i = nl + 1;
                }
            }
            if (body === null) {
                body = s.slice(i, end);
                i = end;
            }
            var d = document.createElement('div');
            d.className = 'dsc-think-chunk';
            d.textContent = body;
            el.appendChild(d);
        }
    }

    // ★ 思考チェーンの追従スクロール本体
    //   旧実装は「scrollHeight − scrollTop − clientHeight が 48px 未満か」で
    //   「ユーザーが上へスクロールして読んでいる」と推定していた。
    //   ところが Kewe の思考ストリームは 1 フレーム最大 900 字、実測で
    //   120ms あたり数千 px 伸びるため、隙間は常に 48px を超える。
    //   すると毎回「読んでいる最中だ」と誤判定され、一度も追従しない
    //   ＝自動スクロールしない、という症状になっていた。
    //   ここでは推定をやめ、ユーザーの実操作だけを検出して切り離し、
    //   それ以外は常に最下部へ貼り付ける。
    function dscThinkFollowBottom(t, el, force) {
        if (!el) return;

        // ★ 思考欄が現れた最初の 1 回だけ、メッセージ一覧側も底へ寄せる。
        //   思考欄が画面外に残ると「止まっている」ように見えるため。
        if (!t.thinkOuterSynced) {
            t.thinkOuterSynced = true;
            var wrap0 = $('dscMessages');
            if (wrap0 && isNearBottom(wrap0, NEAR_BOTTOM_THRESHOLD + 140)) scrollToBottom(false);
        }

        // 指で触れている間はスクロールを奪わない（読んでいる位置を保つ）
        if (!force && t.thinkTouchActive) return;

        var maxTop = el.scrollHeight - el.clientHeight;
        if (maxTop <= 0) {
            t.thinkScrollSetTop = 0;
            return;
        }
        if (!force && t.thinkUserDetached) return;

        el.scrollTop = maxTop;
        // ブラウザが丸めた実値を控える。scroll イベントでこの値と一致するものは
        // 「自分で起こしたスクロール」なのでユーザー操作とみなさない。
        t.thinkScrollSetTop = el.scrollTop;
        // 直後に届く scroll イベント（同一値）を自分のものとして無視する時間窓。
        // これが無いと、ユーザーが最下部へ戻した瞬間まで「プログラム起因」と
        // 誤判定して追従が永久に復帰しない。
        t.thinkScrollGuardUntil = Date.now() + 200;
    }

    // ★ ユーザーの実操作だけを拾う
    //   （上へ戻したら追従停止、最下部へ戻したら自動で再開）
    function dscBindThinkFollow(t, el) {
        if (!el) return;
        if (el.__dscThinkFollow === t) return;
        el.__dscThinkFollow = t;

        function gapNow() {
            return el.scrollHeight - el.scrollTop - el.clientHeight;
        }
        function markByUser() {
            var gap = gapNow();
            // すでに最下部（24px 以内）なら、誰が動かしたかにかかわらず追従再開。
            //   ユーザーが読み終えて戻した操作をここで拾う。
            if (gap <= 24) {
                t.thinkUserDetached = false;
                return;
            }
            // ★ 「scrollTop がプログラム設置値より下（小さい）」ときだけ
            //   ユーザーが上へ戻したと判定する。
            //   ／ 旧実装は 200ms の保護時間窓で判定していた。ところが追従を
            //   毎フレーム貼り直すようになると、その窓は常に「内側」になり、
            //   ユーザーの本物の上スクロールまで無視して追従で引き戻してしまう。
            //   ＼ 逆に、窓が切れた後の遅延 scroll イベントは「読んでいる最中」と
            //   誤判定され、以後 1 度も追従しなくなる（途中で止まる正体）。
            //   位置の大小だけで見れば両方起きない:
            //    ・プログラムの追従 / scroll anchoring（内容が伸びる側）
            //      → scrollTop は設置値以上（大きい方へ）動く → 追従継続
            //    ・ユーザーの上スクロール → scrollTop は設置値より小さくなる
            //      → 切り離す
            //   （scrollHeight が縮んで clamp された場合は gap<=24 側で先に
            //     追従再開になるので、ここには来ない）
            if (el.scrollTop >= (t.thinkScrollSetTop || 0) - 2) return;
            t.thinkUserDetached = true;
        }

        el.addEventListener('touchstart', function () { t.thinkTouchActive = true; }, { passive: true });
        el.addEventListener('touchmove', function () { t.thinkTouchActive = true; }, { passive: true });
        el.addEventListener('touchend', function () {
            t.thinkTouchActive = false;
            markByUser();
        }, { passive: true });
        el.addEventListener('touchcancel', function () {
            t.thinkTouchActive = false;
            markByUser();
        }, { passive: true });
        el.addEventListener('wheel', function (e) {
            // 上方向のホイールは「読み返したい」意図なので即切り離す
            if (e && e.deltaY < 0) t.thinkUserDetached = true;
        }, { passive: true });
        el.addEventListener('scroll', function () {
            if (t.thinkTouchActive) return;   // 指操作中は touchend で判定する
            markByUser();
        }, { passive: true });
    }

    function startTyper() {
        var t = state.typer;
        if (t.rafId) return;
        // ★ ループ世代番号：dscKickTyper が古いループを強制引退させるための印。
        //   rAF は后台で止まり、その間 t.rafId は「未実行コールバックの ID」のまま
        //   残る。旧実装はそれが非空なので「もう回っている」と誤認し、
        //   新データ到達時の `if (!t.rafId) startTyper()` も no-op になり、
        //   復帰後も永久に再開しなかった（＝思考チェーンが止まったまま）。
        var myLoop = (t.__loopSeq = (t.__loopSeq || 0) + 1);

        function tick(ts) {
            if (t.__loopSeq !== myLoop) return;   // 後継ループに引き継いだ
            t.rafId = null;
            t.__lastTickAt = Date.now();
            var __tickFinished = false;
            try {

            // ★ done 後も「残りを一括確定」はしない（429 バースト到着対策）
            //   旧実装は done と同時に contentShown = contentBuf で全量確定していた。
            //   429 で数十秒止まった後にバースト到着すると、done 時点の backlog が
            //   数千字になり、1 フレームで全部描画＝「瞬間に出る」＝流式に見えない。
            //   残りが小さいときだけ確定し、大きいときは下のステップ計算で
            //   加速追従させ、複数フレームに分散して描画する。
            if (t.done) {
                var cRemain = t.contentBuf.length - t.contentShown.length;
                if (cRemain > 0 && cRemain <= 24) t.contentShown = t.contentBuf;
                var rRemain = t.reasoningBuf.length - t.reasoningShown.length;
                if (rRemain > 0 && rRemain <= 24) t.reasoningShown = t.reasoningBuf;
                // ★ 积压过大（工具模式几十万字思考链）时，逐字追平要上百秒，
                //   而流结束后马上就会用完整内容重绘思考面板 —— 直接追平，
                //   不再空转到 8 秒兜底超时（表现为「流结束了又卡 8 秒」）。
                if (rRemain > 20000) t.reasoningShown = t.reasoningBuf;
                if (cRemain > 20000) t.contentShown = t.contentBuf;
            }

            // 本文：タイプライタ風に追従（チャネル別の歩幅）
            // ★ 本文タイプライタ：指数減衰モデル（断崖なし）
            //   旧実装は「backlog <= 400 なら 1 フレームで全量、400 を超えたら
            //   毎フレーム 51〜80 字」という二値切替だった。400 の前後で速度が
            //   7.8 倍飛ぶため、400 以下では「一大片がそのまま出る＝流式に見えない」、
            //   400 超では「一定速度でしか出ない＝一卡一卡」を交互に繰り返していた。
            //   指数減衰なら 1 フレームの推進量が backlog に連続比例し、境界が消える。
            //     adv = backlog * (1 - exp(-dt/tau))     tau = 180ms
            //   1 フレーム上限だけ設けて「1 描画で画面が飛ぶ」を防ぐ。
            if (t.contentShown.length < t.contentBuf.length) {
                var remain = t.contentBuf.length - t.contentShown.length;
                var cNow = (typeof ts === 'number' && ts > 0)
                    ? ts
                    : ((window.performance && performance.now) ? performance.now() : Date.now());
                if (!t.lastTypeTickTs) t.lastTypeTickTs = cNow;
                var cDt = cNow - t.lastTypeTickTs;
                if (cDt < 0) cDt = 0;
                if (cDt > 250) cDt = 250;   // タブ復帰時に一気に吐き出さない
                t.lastTypeTickTs = cNow;
                var cK = 1 - Math.exp(-cDt / 330);
                var step = Math.floor(remain * cK);
                if (step < 2 && remain > 0) step = Math.min(2, remain);   // 止まって見えない
                // 1 フレーム上限 110 字（60fps で約 6600 字/秒）。
                // これを超えると 1 描画で数画面ぶん飛び、「流式」に見えなくなる。
                if (step > 110) step = 110;
                if (step > remain) step = remain;
                if (step > 0) {
                    t.contentShown = t.contentBuf.slice(0, t.contentShown.length + step);
                }
            }

            // ★ 思考チェーン：時間駆動の平滑再生（「一卡一卡」の根治）
            //   実測：SSE の reasoning は 0.01〜1.0 秒のムラでまとめて届く。
            //   方舟（豆包）通道では 1 回で数百字まとめて来ることもある。
            //   旧実装は積圧が 1500 字を超えた瞬間に「全部出す」だったため、
            //     突然ドバッと飛ぶ → 次の塊が届くまで完全停止（一卡一卡）
            //   を交互に繰り返していた。ここでは
            //     rate = 積圧 / 0.45 秒（上限 6000 字/秒、毎フレーム 18% で慣性追従）
            //     adv  = 1 フレーム上限 900 字
            //   として、積圧がどれだけ大きくても「出続ける」ことを保証する。
            var nowTs = (typeof ts === 'number' && ts > 0)
                ? ts
                : ((window.performance && performance.now) ? performance.now() : Date.now());
            if (!t.lastThinkTickTs) t.lastThinkTickTs = nowTs;
            var dtT = nowTs - t.lastThinkTickTs;
            if (dtT < 0) dtT = 0;
            if (dtT > 250) dtT = 250;   // タブ復帰時に一気に吐き出さない
            t.lastThinkTickTs = nowTs;

            var backlogR = t.reasoningBuf.length - t.reasoningShown.length;
            // ★ 本文が届いたら思考チェーンは即座に追い付き、以後は更新しない。
            //   実測ログ: 首思考=86ms / 首正文=11549ms / reasons=4125字 / content=112字。
            //   思考 4125 字を 180 字/フレームで流し続けると約 23 フレーム（0.38 秒)
            //   思考パネルが毎回再レイアウトされ、その間 本文の描画がその後ろで待たされる。
            //   結果「本文が突然ドバッと出る」。本文が始まった時点で思考は打ち切る。
            if (backlogR > 0 && t.contentBuf.length > 0) {
                // ★ 正文已开始：思考链不再瞬间补齐（那就是用户看到的
                //   「攒满一次性发」），而是用最高档速率快速追平。
                //   3600 字/秒下 3000 字约 0.83 秒播完，看得出是流式，
                //   也不会拖着正文。
                var advFast = 60;
                if (advFast > backlogR) advFast = backlogR;
                t.reasoningShown = t.reasoningBuf.slice(0, t.reasoningShown.length + advFast);
                backlogR = t.reasoningBuf.length - t.reasoningShown.length;
            }
            if (backlogR > 0) {
                // ★ 思考チェーンも同じ指数減衰モデル。
                //   旧実装は「backlog <= 400 なら即全量、400 を超えたら慣性付き律速
                //   （1 フレーム上限 45 字）」だった。400 の前後で 28.6 倍飛び、
                //   しかも 45 字/60fps = 2700 字/秒 では塊で届く upstream に
                //   追いつけず積圧が減らないまま「遅い・一卡一卡」になっていた。
                //   指数減衰なら推進量が backlog に連続比例して自動的に加速し、
                //   境界が存在しない。上限だけ設けて 1 描画の飛びを防ぐ。
                // ★ 恒速推进（平滑感的根本）
                //   旧实现用指数衰减：动量 = backlog * (1-exp(-dt/τ))。
                //   后果是「刚收到一块时快、块内逐渐变慢、块间几乎停住」——
                //   SSE 的 reasoning 是 0.01–1.0 秒不均匀分块到达，每块都重现一次
                //   「猛走 → 减速 → 停住」，看起来就是一卡一卡。
                //   改为恒定速率：每帧 90 字（5400 字/秒），
                //   backlog 足够时每帧推进量完全相等 = 匀速流动；
                //   backlog 不足时直接追平，不留残尾。
                // 分档速率：积压多时快放（赶上上游），
                // 积压少时慢放（避免「一冲就停」），
                // 这正是「块间顿挫」的根治：慢放使每块内容拉长到下一块到达。
                var advR;
                if (backlogR > 600) advR = 60;
                else if (backlogR > 200) advR = 40;
                else advR = Math.max(2, Math.min(backlogR, 24));
                if (advR > backlogR) advR = backlogR;
                if (advR > 0) {
                    t.reasoningShown = t.reasoningBuf.slice(0, t.reasoningShown.length + advR);
                }
                t.thinkCarry = 0;
                t.thinkRate = 0;
            } else {
                t.thinkCarry = 0;
            }

            // ★ 本文の描画：固定間隔をやめ、直前の描画実測コストから次の間隔を決める。
            //   長文で renderMarkdown が 100ms を超えると 40ms 固定では
            //   メインスレッドが常に埋まり、思考チェーンまで巻き添えで停止する
            //   （これが「思考が一卡一卡」の主因）。実測コストの 2.2 倍まで空ける。
            var nowPerf = (window.performance && performance.now) ? performance.now() : Date.now();
            // ★ 重绘間隔の下限を 60ms → 32ms に短縮。
            //   60ms 間隔では「毎フレーム積み上げた分をまとめて 1 回描く」ことになり、
            //   上流が 1000 字/秒なら 1 回 60 字（1.5 行）ずつ飛ぶ＝流式に見えない。
            //   32ms（約 30fps）まで詰めると 1 回 32 字前後になり、連続して流れて見える。
            var minGap = dscTyperIsDoubao() ? 14 : 16;
            var renderGap = t.renderGap || minGap;
            var contentDirty = !!t.bubbleEl && t.lastContentDrawn !== t.contentShown;
            // ★ 本文の初回描画は思考チェーンの描画間隔に引きずらせない。
            //   思考が 32ms ごとに再描画している間、本文の初回が renderGap 待ちになると
            //   「本文がなかなか出ない → 最後にまとめて出る」に見える。
            var contentFirstPaint = contentDirty && !t.lastContentDrawn;
            if (contentDirty && (t.done || contentFirstPaint || !t.lastRenderTs ||
                    nowPerf - t.lastRenderTs >= renderGap)) {
                var rc0 = nowPerf;
                // ★ まず増分追記を試す。成功すれば DOM 再構築ゼロ＝ちらつき無し。
                var appended = false;
                if (!t.done && !contentFirstPaint && t.lastContentDrawn) {
                    appended = dscTryAppendText(t.bubbleEl, t.lastContentDrawn, t.contentShown);
                }
                if (!appended) {
                    // ★ 段落级增量：已完成段落各自独立节点，只重建变化的那一段
                    dscRenderStream(t.bubbleEl, t.contentShown);
                }
                t.lastContentDrawn = t.contentShown;
                var rc1 = (window.performance && performance.now) ? performance.now() : Date.now();
                var renderCost = rc1 - rc0;
                t.lastRenderTs = rc1;
                // ★ 間隔を指数平滑する。瞬時コストで 32↔150ms を往復すると
                //   まさに「一卡一卡」に見えるため、平滑化して揺れを潰す。
                // ★ 上限 60ms → 400ms：单次渲染贵（几千字 Markdown）时，60ms 的
                //   间隔根本拦不住 —— 渲染本身耗时早已超过 60ms，条件
                //   nowPerf-lastRenderTs>=renderGap 每帧都成立，于是每帧都重渲染，
                //   主线程被吃满、页面看起来「卡死」。放宽上限后按实测成本让出
                //   主线程，页面全程保持可交互。
                var targetGap = Math.max(minGap, Math.min(400, Math.round(renderCost * 2.2) + 12));
                if (!t.renderGapSmooth) t.renderGapSmooth = targetGap;
                else t.renderGapSmooth = Math.round(t.renderGapSmooth * 0.8 + targetGap * 0.2);
                t.renderGap = Math.max(minGap, Math.min(400, t.renderGapSmooth));
                // 増分追記できた回は再構築していないので、次回は最短間隔で進める
                if (appended) {
                    t.renderGap = minGap;
                    t.renderGapSmooth = minGap;
                }
            }

            // 思考チェーンの描画（32ms 間隔。50ms だと 1 回の飛びが大きく「一卡一卡」に見える）
            if (t.thinkBodyEl && t.reasoningShown.length !== t.thinkFlushedLen) {
                if (t.done || !t.lastThinkTs || nowPerf - t.lastThinkTs > 16) {
                    t.lastThinkTs = nowPerf;
                    dscFlushThinkText(t, false);
                }
            }

            // ★ 画面スクロール：閾値判定をやめ「ユーザーが自分で上へ戻したか」で決める
            //   旧実装は isNearBottom(160px) を条件にしていた。本文が 150ms で 160px 以上
            //   伸びると、その次の判定で「読んでいる最中」と誤判定され、以降 scrollTop が
            //   更新されないまま差が開き続ける＝二度と追従しない（「自動で下にスクロール
            //   しない」の正体）。距離ではなく実操作だけを見る。
            if ((contentDirty || t.done) && (!t.lastScrollTs || nowPerf - t.lastScrollTs > 100)) {
                t.lastScrollTs = nowPerf;
                var wrap = $('dscMessages');
                if (wrap && !state.dscUserUp) {
                    wrap.scrollTop = wrap.scrollHeight;
                }
            }

            // ★ 用长度比较代替全等比较：reasoningShown / contentShown / lastContentDrawn
            //   始终是各自缓冲区的前缀（所有赋值都来自 slice 或直接赋值），
            //   长度相等即内容相等。几十万字的全等比较每帧都要扫一遍，白白吃主线程。
            var stillWriting =
                t.contentShown.length < t.contentBuf.length ||
                t.reasoningShown.length !== t.reasoningBuf.length ||
                (!!t.bubbleEl && t.lastContentDrawn.length !== t.contentShown.length);

            if (t.__tickErr) t.__tickErr = 0;

            if (stillWriting || !t.done) {
                // 下一帧由函数末尾统一续订
            } else {
                if (t.bubbleEl) {
                    t.bubbleEl.innerHTML = renderMarkdown(t.contentBuf);
                    t.lastContentDrawn = t.contentBuf;
                }
                dscFlushThinkText(t, true);
                if (t.msgEl) requestAnimationFrame(function () { renderMath(t.msgEl); });
                __tickFinished = true;
            }

            } catch (eTickDraw) {
                // ★ 渲染帧里抛错不能让循环死掉：
                //   旧实现里 tick 一旦抛异常，requestAnimationFrame 不再续订，
                //   contentShown 永远追不上 contentBuf —— 界面上就是
                //   「文本 / 思考链停止渲染，后端却还在输出」，done 之后的
                //   30ms 轮询还会永远等不到追平，直接卡死。
                //   这里兜住异常并照常续订下一帧，恢复后继续渲染。
                t.__tickErr = (t.__tickErr || 0) + 1;
                if (window.console && console.warn && t.__tickErr <= 5) {
                    console.warn('[DSC] render tick error', eTickDraw && eTickDraw.message);
                }
                // ★ 连续异常也不再永久停掉渲染循环（旧实现在 600 次后
                //   __tickFinished=true，tick 再也不会续订，界面就此永久冻结）。
                //   改成缩频重试：异常多时用 120ms 定时器重试，恢复后自动回到 rAF。
            }
            if (!__tickFinished) {
                if (t.__loopSeq !== myLoop) return;   // 引退済み
                if (t.__tickErr > 60) {
                    t.__tickKind = 'timeout';
                    t.rafId = setTimeout(function () {
                        if (t.__loopSeq !== myLoop) return;
                        t.rafId = null;
                        tick();
                    }, 120);
                } else {
                    t.__tickKind = 'raf';
                    t.rafId = requestAnimationFrame(tick);
                }
            }
        }
        t.__tickKind = 'raf';
        t.rafId = requestAnimationFrame(tick);
    }

    // ★ レンダーループ強制復帰（可視性回復 / フレーム停止からの復帰）
    //   后台では rAF が配信されず、t.rafId だけが「予約済み」のまま残る。
    //   cancelAnimationFrame でその予約を破棄し、世代番号を進めて古い tick を
    //   引退させてから新しいループを張り直す。
    //   （旧実装は visibilitychange の聴取が 1 箇所も無く、復帰しても
    //     t.rafId が非空なせいで startTyper がすべて no-op になっていた）
    function dscKickTyper() {
        var t = state.typer;
        if (!t) return;
        if (t.rafId) {
            try {
                if (t.__tickKind === 'timeout') clearTimeout(t.rafId);
                else cancelAnimationFrame(t.rafId);
            } catch (eKick0) {}
            t.rafId = null;
        }
        t.__loopSeq = (t.__loopSeq || 0) + 1;
        t.lastTypeTickTs = 0;
        t.lastThinkTickTs = 0;
        t.lastRenderTs = 0;
        t.lastThinkTs = 0;
        t.lastThinkScrollTs = 0;
        t.lastScrollTs = 0;
        if (state.isSending) startTyper();
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) {
                dscKickTyper();
                // ★ 回到前台时再看一眼：离开期间是不是有后台生成跑完了
                try { dscBgJobKick(); } catch (e) {}
            }
        });
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('pageshow', function () { dscKickTyper(); });
        window.addEventListener('focus', function () { dscKickTyper(); });
    }
    // 見張り番：可視性イベントが来ない環境（WebView の hidden 判定が張り付く等）
    // でも 1 秒以内に必ず回し直す。tick が進んでいれば何もしない。
    // 后台では毎秒 kick しても no-op（rAF は配信されないだけ）なので害はない。
    setInterval(function () {
        var t = state.typer;
        if (!t || !state.isSending) return;
        if (t.rafId && Date.now() - (t.__lastTickAt || 0) > 1000) dscKickTyper();
    }, 1000);

    // ============================================================
    // ★ ツール可視化の補助
    // ============================================================
    var TOOL_ICONS = {
        // ポップアップ系
        'dismiss_popup': '🚫',
        'auto_dismiss_dialogs': '🧹',
        'is_popup_present': '🔍',
        'wait_for_element': '⏳',
        // Shizuku
        'shizuku_status': '🔷',
        'shizuku_start': '🔷',
        'shizuku_exec': '⚡',
        'shizuku_install_rish': '🔷',
        // アプリ制御
        'start_app': '🚀',
        'current_app': '📱',
        'is_app_running': '📱',
        'force_stop_app': '⛔',
        // ファイル
        'append_file': '📝',
        'create_file': '📄',
        'read_file': '📖',
        'get_file_size': '📊',
        'list_dir': '📁',
        'download_file': '⬇️',
        // コマンド
        'execute_command': '💻',
        'run_background': '🔧',
        'list_processes': '📋',
        'kill_process': '🔪',
        'wait_seconds': '⏱️',
        'http_request': '🌐',
        // UI
        'tap': '👆',
        'long_press': '👇',
        'swipe': '👉',
        'input_text': '⌨️',
        'key_event': '⌨️',
        'find_element': '🔍',
        'screenshot': '📸',
        'ui_dump': '📋',
    };

    function toolIcon(name) {
        return TOOL_ICONS[name] || '🔧';
    }

    // 動画アップロード進捗用のバイト整形（2GB 級は GB 表示）
    function dscFmtBytes(v) {
        v = Number(v) || 0;
        if (v >= 1073741824) return (v / 1073741824).toFixed(2) + ' GB';
        if (v >= 1048576) return (v / 1048576).toFixed(1) + ' MB';
        if (v >= 1024) return (v / 1024).toFixed(0) + ' KB';
        return v + ' B';
    }

    // ============================================================
    // 汎用 SSE ストリーミングリクエスト
    // ============================================================
    async function sendMessageStream(payload, aiMsgEl, opts) {
        opts = opts || {};
        var onEvent = opts.onEvent || null;
        // ★ 冻结维度：消息属于哪个维度，在请求发出的这一刻就定下来
        state.sendDim = dscDimKey();
        // ★ 维度随请求上报（ds / db / st）：后端据此写入独立消息流并隔离上下文
        if (payload && typeof payload === 'object' && !payload.dim) payload.dim = state.sendDim;

        var t = state.typer;
        // 冻结本次请求的思考展示权限：只看深度思考开关。
        // 关闭时即使上游（工具模式/兼容接口）意外回了 reasoning，
        // 也一律不写入、不显示思考链；开启时必须展示真实思考链。
        t.allowReasoning = !!state.deepThink;
        t.contentBuf = '';
        t.contentShown = '';
        // 记住本次请求命中的插件：即使没有任何 citations，也能在完成后
        // 生成一张带图的可交互结果卡（墨迹天气 / 头条图文 / 抖音百科）。
        t.srcPlugin = String((payload && payload.explicitPlugin) || '');
        var __headText = String((payload && payload.content) || '');
        if (!t.srcPlugin && /^(抖音百科(?:搜索)?|百科)[:：]/.test(__headText)) {
            t.srcPlugin = 'douyin';
        }
        if (!t.srcPlugin && /^(墨迹天气|天气)[:：]/.test(__headText)) {
            t.srcPlugin = 'moji';
        }
        if (!t.srcPlugin && /^(头条图文|头条)[:：]/.test(__headText)) {
            t.srcPlugin = 'toutiao';
        }
        // ★ 不再用「抖音百科总开关」当插件命中依据。
        //   旧实现只要总开关是开的，就给每一条普通聊天都挂一张
        //   「抖音百科 · 本次结果」假卡片 —— 用户没写前缀、没调用插件也会出现，
        //   这正好是「前缀没触发却显示百科」的镜像误判。
        //   现在只认三个真实信号：显式插件按钮、正文前缀、后端 sources 事件。
        t.reasoningBuf = '';
        t.reasoningShown = '';
        t.done = false;
        t.lastRenderTs = 0;
        t.lastScrollTs = 0;
        t.lastThinkTs = 0;
        t.lastThinkScrollTs = 0;
        t.lastThinkTickTs = 0;
        t.thinkCarry = 0;
        t.thinkRate = 0;
        t.thinkDomText = '';
        t.thinkDomNode = null;
        t.thinkDomBase = 0;
        t.thinkDomChunks = null;
        t.thinkFlushedLen = -1;
        t.renderGap = 0;
        t.lastContentDrawn = '';
        t.srcItems = [];
        t.srcSeen = {};
        t.__tickErr = 0;

        var ctrl = new AbortController();
        state.abortCtrl = ctrl;

        // ★ 搜索是同步等待：/api/ds-chat/send 会先把搜索跑完才开 SSE。
        //   旧实现这十几秒里连思考面板都不出现，看起来就是卡死。
        //   这里在 fetch 之前先把面板立起来，但只显示“正在思考”：
        //   payload.webSearch 只是用户的联网开关，不代表模型真的会搜；
        //   真正的“正在搜索「xxx」”由 search_progress 事件到达后再显示，
        //   避免没搜索却写着“正在联网搜索”造成误解。
        t.searchCountShown = false;

        // ★ 首包等待监测（从发出请求那一刻开始计时，覆盖 fetch 建连阶段）
        //   · 只在「本轮还没有收到任何 data 帧」时才会显示；
        //   · 一旦收到过 reasoning / content / tool_call / sources 等 data 帧，
        //     说明链路已通、模型正在产出，就不再弹「等待响应」提示；
        //     旧实现按「2.6 秒收不到任何字节」触发，正常思考的帧间隔就误报
        //     「正在等待服务器响应」，且 15 秒心跳会把提示反复清掉再冒出；
        //   · SSE 心跳（: ping）不是数据帧，不能重置计时；
        //   · 本轮请求结束（ctrl 被换掉 / 已 done）后计时器自停。
        var dscWaitGotData = false;
        var dscWaitLastTs = Date.now();
        var waitToast = null;
        var waitShown = false;
        function dscWaitHintClear() {
            if (waitToast) { waitToast.close(); waitToast = null; }
            waitShown = false;
        }
        function dscWaitHintShow() {
            if (t.done || waitShown) return;
            waitShown = true;
            waitToast = toastPersist('⏳ サーバーの応答を待っています…', 'info');
        }
        var waitTicks = 0;
        var waitTimer = setTimeout(function dscWaitTick() {
            try {
                if (t.done || state.abortCtrl !== ctrl || waitTicks++ > 4000) {
                    dscWaitHintClear();
                    return;
                }
                if (dscWaitGotData) {
                    dscWaitHintClear();
                } else if (Date.now() - dscWaitLastTs > 8000) {
                    dscWaitHintShow();
                }
            } catch (eTick) {
                if (window.console && console.warn) console.warn('[DSC] wait tick error', eTick && eTick.message);
            }
            waitTimer = setTimeout(dscWaitTick, 400);
        }, 400);

        if (aiMsgEl) {
            var phPanel = aiMsgEl.querySelector('#dscStreamThinkPanel');
            var phLabel = aiMsgEl.querySelector('#dscStreamThinkLabel');
            var phBody = aiMsgEl.querySelector('#dscStreamThinkBody');
            if (phPanel) {
                phPanel.style.display = '';
                if (phLabel) phLabel.textContent = dscT('🧠 正在思考…');
                var phLine = dscT('🧠 正在思考…');
                t.reasoningBuf = phLine;
                t.reasoningShown = phLine;
                if (phBody) phBody.textContent = phLine;
            }
        }

        var response;
        try {
            response = await fetch('/api/ds-chat/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: ctrl.signal,
            });
        } catch (eFetch) {
            if (isStopAbort(eFetch) || state.stopRequested) throw makeStopError();
            throw eFetch;
        }

        if (!response.ok || !response.body) {
            var data0 = await response.json().catch(function () { return {}; });
            throw new Error(data0.error || ('HTTP ' + response.status));
        }

        var ct = response.headers.get('content-type') || '';
        if (ct.indexOf('text/event-stream') === -1) {
            var dataJ = await response.json().catch(function () { return {}; });
            if (dataJ.error) throw new Error(dataJ.error);
            return dataJ;
        }

        var reader = response.body.getReader();
        var decoder = new TextDecoder('utf-8');
        var buffer = '';
        var currentEvent = '';
        var donePayload = null;

        var thinkPanel = aiMsgEl ? aiMsgEl.querySelector('#dscStreamThinkPanel') : null;
        var thinkBody = aiMsgEl ? aiMsgEl.querySelector('#dscStreamThinkBody') : null;
        var thinkLabel = aiMsgEl ? aiMsgEl.querySelector('#dscStreamThinkLabel') : null;
        t.bubbleEl = aiMsgEl ? aiMsgEl.querySelector('#dscStreamBubble') : null;
        t.thinkBodyEl = thinkBody;
        t.thinkPanelEl = thinkPanel;
        t.thinkLabelEl = thinkLabel;
        // ★ 追従スクロールの状態を毎ストリームで初期化する。
        //   旧実装は lastThinkScrollTs だけを他所で消しており、
        //   ユーザー切り離しフラグを持っていなかったため復帰できなかった。
        // ★ 応答ごとに追従を新品に戻す（前ターンで上へ戻した状態を持ち越さない）
        state.dscUserUp = false;
        state.dscTouchY = null;
        t.thinkUserDetached = false;
        t.thinkTouchActive = false;
        t.thinkScrollSetTop = 0;
        t.thinkOuterSynced = false;
        t.lastThinkScrollTs = 0;
        dscBindThinkFollow(t, thinkBody);
        t.msgEl = aiMsgEl;
        // ★ 新しい思考欄 DOM に合わせて差分書き込みの基準をリセット
        t.thinkDomText = thinkBody ? (thinkBody.textContent || '') : '';
        t.thinkDomNode = null;   // 新しい DOM なのでノード参照を捨てる
        t.renderGap = 0;
        t.lastContentDrawn = '';
        t.lastThinkTickTs = 0;
        t.thinkCarry = 0;
        t.lastThinkTs = 0;

        hideTyping();
        if (aiMsgEl) startTyper();

        // ツールラウンドのカウント
        var toolRound = 0;
        var toolModeActive = false;

        while (true) {
            if (state.stopRequested) throw makeStopError();
            var r;
            try {
                r = await reader.read();
            } catch (eRead) {
                if (isStopAbort(eRead) || state.stopRequested) throw makeStopError();
                throw eRead;
            }
            if (r.done) break;
            if (state.stopRequested) throw makeStopError();
            buffer += decoder.decode(r.value, { stream: true });

            var lines = buffer.split('\n');
            buffer = lines.pop();

            for (var i = 0; i < lines.length; i++) {
                var line = lines[i];
                if (line.startsWith('event: ')) {
                    currentEvent = line.slice(7).trim();
                } else if (line.startsWith('data: ')) {
                    // ★ 收到真实 data 帧：本轮已开始产出，清掉首包等待提示
                    dscWaitGotData = true;
                    dscWaitLastTs = Date.now();
                    dscWaitHintClear();
                    var raw = line.slice(6);
                    if (!raw) continue;
                    var obj;
                    try { obj = JSON.parse(raw); } catch (e) { continue; }

                    if (onEvent) {
                        try { onEvent(currentEvent, obj); } catch (e) {}
                    }

                    // ★ 每收到一帧 data 都确认渲染循环在跑：万一 tick 因异常或其它
                    //   原因停掉，新数据到达时立刻重新点火。startTyper 在运行中是
                    //   no-op（t.rafId 非空直接 return），开销只有一次属性判断。
                    if (aiMsgEl && !t.rafId) startTyper();

                    // ★ デスクトップペットの状態認識（dsh-pet 移植：SSE の段階をペットのアニメーションにマッピング）
                    if (typeof window.DscPetSetPhase === 'function') {
                        if (currentEvent === 'reasoning') window.DscPetSetPhase('thinking');
                        else if (currentEvent === 'tool_mode_start' || currentEvent === 'tool_call') window.DscPetSetPhase('tool');
                        else if (currentEvent === 'content') window.DscPetSetPhase('review');
                        else if (currentEvent === 'done') window.DscPetSetPhase('done');
                        else if (currentEvent === 'error') window.DscPetSetPhase('failed');
                    }

                    if (currentEvent === 'reasoning') {
                        // 关闭深度思考后不写入、不展示模型思考链。
                        if (t.allowReasoning) t.reasoningBuf += obj.delta || '';
                        if (t.allowReasoning && thinkPanel && thinkPanel.style.display === 'none') {
                            thinkPanel.style.display = '';
                        }

                    } else if (currentEvent === 'notice') {
                        // 后端提示（例：当前输入含音频/视频，未启用百科检索）。
                        // 走思考面板而不是弹窗，避免打断正在进行的工具轮次。
                        if (thinkPanel && thinkPanel.style.display === 'none') thinkPanel.style.display = '';
                        if (thinkLabel) thinkLabel.textContent = '\u2139\ufe0f ' + (obj.message || '');

                    } else if (currentEvent === 'search_progress') {
                        // ★ 联网搜索是同步等待：旧实现这段没有任何事件，
                        //   界面看起来像卡死。这里把阶段实时写进思考面板，
                        //   并同步 reasoningShown，保证打字循环不会把它擦掉。
                        if (thinkPanel) thinkPanel.style.display = '';
                        if (thinkLabel) thinkLabel.textContent = dscT('🔎 联网搜索');
                        var spStage = obj.stage || '';
                        var spType = obj.type || 'web';
                        var spLine = '';
                        if (spStage === 'start') {
                            if (spType === 'image') spLine = dscT('🔍 正在搜索图片…');
                            else if (spType === 'visual') spLine = dscT('🔍 正在按图搜索…');
                            else spLine = dscT('🔍 正在搜索「{0}」…', String(obj.query || '').slice(0, 60));
                        } else if (spStage === 'done') {
                            spLine = (typeof obj.docs === 'number' && obj.docs > 0)
                                ? dscT('✅ 已检索 {0} 个网页，正在阅读…', obj.docs)
                                : dscT('✅ 检索完成，正在整理…');
                        } else if (spStage === 'error') {
                            spLine = dscT('⚠️ 搜索失败：{0}', obj.message || '');
                        }
                        if (spLine) {
                            t.reasoningBuf += (t.reasoningBuf ? '\n' : '') + spLine;
                            t.reasoningShown = t.reasoningBuf;
                            // ★ 直接 textContent を書くと差分基準（thinkDomText）と
                            //   ノード参照がずれ、次フレームで作り直しになる。
                            //   共通経路に流して追従スクロールも同時に効かせる。
                            dscFlushThinkText(t, true);
                        }

                    } else if (currentEvent === 'media_progress') {
                        // 豆包大视频通道（Files API）の進捗：2GB のアップロードでも
                        // 画面に段階と割合を出し、固まったように見せない。
                        if (thinkPanel && thinkPanel.style.display === 'none') thinkPanel.style.display = '';
                        if (thinkLabel) {
                            var mpStage = obj.stage || '';
                            // ★ 数値を含む進捗行は {0} プレースホルダ方式で翻訳する。
                            //   旧版は「日本語断片 + 数値 + 日本語断片」を連結していたため、
                            //   数字に単位（1.2 GB）が付く箇所で辞書の # 正規化が効かず、
                            //   「…（原始 1.2 GB）…時間がかかります」のように日本語が半端に残った。
                            var mpLine = dscT('🎬 動画を準備中…');
                            if (mpStage === 'begin') {
                                mpLine = dscT('🎬 動画 {0} 件を準備します', (obj.count || 1));
                            } else if (mpStage === 'cache_hit') {
                                mpLine = dscT('♻️ アップロード済みの動画を再利用します');
                            } else if (mpStage === 'fallback_split') {
                                // 方舟単一ファイルの前処理上限を超えた場合の自動降級
                                // （無劣化スライス → 区間ごと理解）。数字入りなので
                                // {0} プレースホルダで渡す。
                                mpLine = dscT('🎬 方舟の単一ファイル前処理上限を超えたため、無劣化で分割して理解します（{0}）', dscFmtBytes(obj.size));
                            } else if (mpStage === 'split_start') {
                                mpLine = dscT('✂️ 無劣化で分割中…');
                            } else if (mpStage === 'split_done') {
                                mpLine = dscT('✂️ 分割完了、区間ごとに理解します…');
                            } else if (mpStage === 'segment_start' || mpStage === 'segment_done') {
                                var mpSeg = Number(obj.segment), mpAll = Number(obj.segments);
                                mpLine = dscT('🎬 第 {0}/{1} 区間を理解中…',
                                    (isFinite(mpSeg) ? mpSeg : 0),
                                    (isFinite(mpAll) && mpAll > 0 ? mpAll : 0));
                            } else if (mpStage === 'compact_start') {
                                mpLine = dscT('🎞️ 動画が方舟の上限を超えているため、アップロード用に最適化します（元 {0}）…', dscFmtBytes(obj.size));
                            } else if (mpStage === 'compact') {
                                var cpct = Number(obj.percent);
                                mpLine = (isFinite(cpct) && cpct > 0)
                                    ? dscT('🎞️ アップロード用に最適化中… {0}%（元 {1}）', Math.min(99, cpct), dscFmtBytes(obj.size))
                                    : dscT('🎞️ アップロード用に最適化中…（元 {0}）', dscFmtBytes(obj.size));
                            } else if (mpStage === 'compact_done') {
                                mpLine = dscT('🎞️ 圧縮完了。アップロードを準備中…');
                            } else if (mpStage === 'upload_start' || mpStage === 'tos_upload_start') {
                                mpLine = dscT('☁️ 方舟へアップロード開始（{0}）', dscFmtBytes(obj.size));
                            } else if (mpStage === 'upload' || mpStage === 'tos_upload') {
                                mpLine = dscT('☁️ 方舟へアップロード中 {0}%（{1} / {2}）',
                                    (obj.percent || 0), dscFmtBytes(obj.sent), dscFmtBytes(obj.total));
                            } else if (mpStage === 'upload_retry') {
                                mpLine = dscT('🔁 前処理モデルを切り替えて再試行中…');
                            } else if (mpStage === 'tos_reference' || mpStage === 'tos_upload_done') {
                                mpLine = dscT('☁️ TOS 上の動画を参照登録中（{0}）', dscFmtBytes(obj.size));
                            } else if (mpStage === 'preprocess_wait' || mpStage === 'preprocess') {
                                // ★「0 秒のまま固定」表示バグ修正：
                                //   旧版は (obj.waited || 0) で、waited 未定義でも 0 を出していた。
                                //   バックエンド旧版は preprocess_wait に waited を付けず、
                                //   待機中もティックを送っていなかったため、完了まで「0 秒」で固まって見えた。
                                //   ここでは有効な秒数があるときだけ数字を出し、無いときは省略する。
                                var mpSec = Number(obj.waited);
                                mpLine = (isFinite(mpSec) && mpSec > 0)
                                    ? dscT('⏳ 方舟が動画を前処理中（抽帧）… {0} 秒', mpSec)
                                    : dscT('⏳ 方舟が動画を前処理中（抽帧）…');
                            } else if (mpStage === 'seg_split') {
                                // 長尺動画の等分切り出し：ffmpeg の 1 段コピーに
                                // 数十秒かかることがあり、無進捗だと固まって見える。
                                var ssSeg = Number(obj.segment), ssAll = Number(obj.segments);
                                var ssSec = Number(obj.elapsed);
                                if (isFinite(ssSeg) && ssSeg > 0 && isFinite(ssAll) && ssAll > 0) {
                                    mpLine = (isFinite(ssSec) && ssSec > 0)
                                        ? dscT('✂️ 第 {0}/{1} 段を切り出し中… {2} 秒', ssSeg, ssAll, ssSec)
                                        : dscT('✂️ 第 {0}/{1} 段を切り出し中…', ssSeg, ssAll);
                                } else {
                                    mpLine = dscT('✂️ 無劣化で分割中…');
                                }
                            } else if (mpStage === 'describe') {
                                // 区間ごとの書き起こし（非ストリーミング）は数分かかる。
                                // 経過秒数／既に書けた字数を出すことで「固まった」と
                                // 見える状態をなくす。
                                var dsSeg = Number(obj.segment), dsAll = Number(obj.segments);
                                var dsChars = Number(obj.chars);
                                var dsSec = Number(obj.elapsed);
                                if (isFinite(dsSeg) && dsSeg > 0 && isFinite(dsAll) && dsAll > 0) {
                                    if (isFinite(dsChars) && dsChars > 0) {
                                        mpLine = dscT('🧠 第 {0}/{1} 段を書き起こし中… すでに {2} 字', dsSeg, dsAll, dsChars);
                                    } else if (isFinite(dsSec) && dsSec > 0) {
                                        mpLine = dscT('🧠 第 {0}/{1} 段を書き起こし中… {2} 秒', dsSeg, dsAll, dsSec);
                                    } else {
                                        mpLine = dscT('🧠 第 {0}/{1} 段を書き起こし中…', dsSeg, dsAll);
                                    }
                                } else {
                                    mpLine = dscT('🎬 動画を準備中…');
                                }
                            } else if (mpStage === 'segment_failed') {
                                var ffSeg = Number(obj.segment), ffAll = Number(obj.segments);
                                mpLine = (isFinite(ffSeg) && ffSeg > 0 && isFinite(ffAll) && ffAll > 0)
                                    ? dscT('⚠️ 第 {0}/{1} 段の理解に失敗、スキップして続行…', ffSeg, ffAll)
                                    : dscT('⚠️ 一部の区間の理解に失敗、スキップして続行…');
                            } else if (mpStage === 'ready') {
                                mpLine = dscT('✅ 動画の準備完了。回答を生成します…');
                            }
                            thinkLabel.textContent = mpLine;
                        }

                    } else if (currentEvent === 'content') {
                        t.contentBuf += obj.delta || '';

                    } else if (currentEvent === 'new_round') {
                        t.contentBuf = '';
                        t.contentShown = '';
                        t.lastContentDrawn = '';
                        if (t.bubbleEl) t.bubbleEl.innerHTML = '';

                    } else if (currentEvent === 'round') {
                        if (thinkLabel && obj.stage) {
                            thinkLabel.textContent = '🧠 ' + obj.stage;
                        }

                    } else if (currentEvent === 'tool_mode_start') {
                        toolModeActive = true;
                        if (thinkPanel && thinkPanel.style.display === 'none') {
                            thinkPanel.style.display = '';
                        }
                        if (thinkLabel) {
                            thinkLabel.textContent = dscT('🤖 自律エージェント起動（最大 50 億ラウンド）');
                        }

                    } else if (currentEvent === 'tool_call') {
                        if (thinkPanel && thinkPanel.style.display === 'none') {
                            thinkPanel.style.display = '';
                        }
                        var phase = obj.phase || '';
                        var name = obj.name || '';
                        var args = obj.args || '';
                        var result = obj.result || '';
                        var icon = toolIcon(name);

                        if (phase === 'start') {
                            toolRound++;
                            if (thinkLabel) {
                                thinkLabel.textContent = dscT('🤖 第 {0} ラウンド · ', toolRound) + icon + ' ' + name;
                            }
                            var argsPreview = args.length > 300 ? args.slice(0, 300) + '…' : args;
                            t.reasoningBuf += '\n' + icon + ' [' + toolRound + '] ' + name + '\n';
                            if (argsPreview) {
                                t.reasoningBuf += '   ▸ ' + argsPreview + '\n';
                            }
                        } else if (phase === 'end') {
                            t.reasoningBuf += '   ✓ 完了\n';
                            if (result) {
                                var resultPreview = result.length > 400 ? result.slice(0, 400) + '…' : result;
                                t.reasoningBuf += '   ' + resultPreview.replace(/\n/g, '\n   ') + '\n';
                            }
                        }

                    } else if (currentEvent === 'plugin_used') {
                        // 后端确认「本次真的调用了插件」：只有这种消息才允许
                        // 在流结束后补一张插件结果卡（正文无图时也至少有封面）。
                        var pu = String((obj && obj.plugin) || '');
                        if (pu) t.srcPlugin = pu;
                        t.pluginUsed = true;

                    } else if (currentEvent === 'sources') {
                        // ★ 豆包モード限定：引用カード（重複 URL は捨てる）
                        var srcList = (obj && obj.items) || [];
                        var srcPlugin = String((obj && obj.plugin) || t.srcPlugin || '');
                        if (srcPlugin) t.srcPlugin = srcPlugin;
                        if (srcList.length) {
                            // 真实结果数一到，就把“正在搜索”升级成“已检索 N 个网页”。
                            if (!t.searchCountShown) {
                                t.searchCountShown = true;
                                var cntLine = dscT('✅ 已检索 {0} 个网页，正在阅读…', srcList.length);
                                t.reasoningBuf = (t.reasoningBuf ? t.reasoningBuf + '\n' : '') + cntLine;
                                t.reasoningShown = t.reasoningBuf;
                                if (thinkPanel) thinkPanel.style.display = '';
                                dscFlushThinkText(t, true);
                            }
                            if (!t.srcItems) t.srcItems = [];
                            if (!t.srcSeen) t.srcSeen = {};
                            var isPatch = !!(obj && obj.patch);
                            for (var si = 0; si < srcList.length; si++) {
                                var oneSrc = srcList[si];
                                if (!oneSrc) continue;
                                // ★ 不能因为缺 url 就丢卡：插件引用有时只有标题+摘要。
                                //   旧实现 `if (!oneSrc.url) continue` 会让整张卡消失。
                                var sKey = String(oneSrc.url || ('t:' + (oneSrc.title || si)));
                                if (isPatch) {
                                    // 补图补丁：同 key 覆盖字段（主要是 image），不新增
                                    var hit = null;
                                    for (var ei = 0; ei < t.srcItems.length; ei++) {
                                        var ex = t.srcItems[ei] || {};
                                        if (String(ex.url || ('t:' + (ex.title || ei))) === sKey) { hit = ex; break; }
                                    }
                                    if (hit) {
                                        if (oneSrc.image) hit.image = oneSrc.image;
                                        if (oneSrc.images && oneSrc.images.length) hit.images = oneSrc.images;
                                        if (oneSrc.snippet) hit.snippet = oneSrc.snippet;
                                        continue;
                                    }
                                } else if (t.srcSeen[sKey]) {
                                    continue;
                                }
                                t.srcSeen[sKey] = 1;
                                oneSrc.plugin = oneSrc.plugin || srcPlugin;
                                t.srcItems.push(oneSrc);
                            }
                            dscRenderSrcCards(dscSrcHost(aiMsgEl, true), t.srcItems);
                        }

                    } else if (currentEvent === 'error') {
                        throw new Error(obj.message || 'ストリームエラー');

                    } else if (currentEvent === 'done') {
                        donePayload = obj;
                    }
                }
            }
        }

        clearTimeout(waitTimer);
        dscWaitHintClear();
        t.done = true;
        await new Promise(function (resolve) {
            var waitDeadline = Date.now() + 8000;
            function wait() {
                if (t.contentShown.length >= t.contentBuf.length &&
                    t.reasoningShown.length >= t.reasoningBuf.length) {
                    resolve();
                } else if (Date.now() >= waitDeadline) {
                    // ★ 兜底：渲染帧如果已经停摆（rAF 被挂起 / tick 抛错），
                    //   这里永远等不到追平；旧实现会无限 30ms 轮询，界面就是「卡死」。
                    //   超时后直接把显示游标推到全文，并同步补一次绘制。
                    t.contentShown = t.contentBuf;
                    t.reasoningShown = t.reasoningBuf;
                    try { if (t.bubbleEl) dscRenderStream(t.bubbleEl, t.contentBuf); } catch (eW1) {}
                    try { dscFlushThinkText(t, true); } catch (eW2) {}
                    resolve();
                } else {
                    setTimeout(wait, 30);
                }
            }
            wait();
        });

        // 三类插件：没有引用也必须有一张带图的可交互卡片。
        dscEnsurePluginCard(aiMsgEl, t);

        if (thinkPanel && t.reasoningBuf.trim() !== '') {
            if (thinkLabel) {
                if (toolModeActive) {
                    thinkLabel.textContent = dscT('🤖 思考チェーンとツール呼び出しの記録（全 {0} ラウンド）', toolRound);
                } else {
                    thinkLabel.textContent = dscT('msg_reasoning_card_title');
                }
            }
            // ★ ツールモード：終了後も思考チェーンを展開したまま表示。通常モードでは折りたたむ
            if (!toolModeActive) {
                thinkPanel.classList.remove('open');
            }
        }

        return donePayload;
    }

    function finalizeStreamingMsg(aiMsgEl, aiMessage, idx, thinkingTimeMs) {
        if (!aiMsgEl || !aiMessage) return;
        aiMsgEl.removeAttribute('id');

        // ★ 引用卡片持久化：流式期间收集到的 sources 必须挂到消息对象上，
        //   否则下一次 renderMessages() 重建 DOM 时卡片就没了。
        //   后端 done 里给了权威快照（含配图）时以它为准。
        var typer = state.typer;
        if (!(aiMessage.sources && aiMessage.sources.length) &&
            typer && typer.srcItems && typer.srcItems.length) {
            aiMessage.sources = typer.srcItems;
        }

        var bubble = aiMsgEl.querySelector('.dsc-msg-bubble');
        if (bubble) {
            bubble.removeAttribute('id');
            bubble.innerHTML = renderMarkdown(aiMessage.content || '') + dscInlinePicsHtml(aiMessage);
        }

        var thinkPanel = aiMsgEl.querySelector('.dsc-think-panel');
        var thinkBody = aiMsgEl.querySelector('.dsc-think-body');
        if (thinkPanel && thinkBody) {
            thinkPanel.removeAttribute('id');
            thinkBody.removeAttribute('id');
            thinkBody.style.maxHeight = '';
            thinkBody.style.overflowY = '';
            // ★ 流式時の内联 max-height（300px）を外して CSS の 420px に戻す際、
            //   高さが変わるので最新行が見えなくなる。展開状態なら貼り直す。
            if (thinkPanel.classList.contains('open')) {
                requestAnimationFrame(function () {
                    thinkBody.scrollTop = thinkBody.scrollHeight;
                });
            }
            // ★ 关闭深度思考时也要保留“正在搜索/已检索 N 个网页”的轨迹，
            //   否则用户只看到答案，完全不知道中间有没有联网。
            var finalReasoning = (state.typer && state.typer.allowReasoning)
                ? ((aiMessage.reasoning && aiMessage.reasoning.trim())
                    ? aiMessage.reasoning
                    : (state.typer.reasoningBuf && state.typer.reasoningBuf.trim() ? state.typer.reasoningBuf : ''))
                : ((state.typer && state.typer.reasoningBuf && state.typer.reasoningBuf.trim())
                    ? state.typer.reasoningBuf
                    : '');
            if (finalReasoning) {
                dscSetThinkContent(thinkBody, finalReasoning);
                aiMessage.reasoning = finalReasoning;
            } else {
                aiMessage.reasoning = '';
                thinkPanel.remove();
            }
        }

        // ★ バックエンドが返す実際の usage を吹き出しの下に描画（メッセージから 0.2em）
        var usageBox = aiMsgEl.querySelector('.dsc-msg-usage');
        if (usageBox) {
            var usageChip = dsUsageChipHtml(aiMessage.usage, aiMessage.model || state.currentModel);
            if (usageChip) {
                usageBox.innerHTML = usageChip + dscCostChipHtml(aiMessage.usage, aiMessage.model || state.currentModel);
                usageBox.style.display = '';
            } else {
                usageBox.remove();
            }
        }

        var meta = aiMsgEl.querySelector('.dsc-msg-meta');
        if (meta && typeof idx === 'number' && idx >= 0) {
            var thinkTimeHtml = '';
            if (thinkingTimeMs != null && thinkingTimeMs >= 0) {
                thinkTimeHtml = '<span class="dsc-think-time" title="モデル思考(reasoning)の総所要時間（複数ラウンドは全ラウンド累積、ツールモードは初回本文前の所要時間）">⏱ 思考 ' + (thinkingTimeMs / 1000).toFixed(1) + 's</span>';
            }
            var streamTranslateHtml = '<button class="dsc-msg-translate-btn" data-idx="' + idx + '" title="' + dscT('この返信を中国語に翻訳') + '">🌐 ' + dscT('翻訳') + '</button>';
            if (aiMessage._translation) {
                streamTranslateHtml = '<button class="dsc-msg-translate-btn translated" data-idx="' + idx + '" title="翻訳を隠す">🌐 原文</button>';
            }
            if (!aiMsgEl.querySelector('.dsc-msg-translation')) {
                var trBox = document.createElement('div');
                trBox.className = 'dsc-msg-translation';
                if (aiMessage._translation) {
                    trBox.innerHTML = dscTransBoxHtml(aiMessage);
                } else {
                    trBox.style.display = 'none';
                }
                meta.parentNode.insertBefore(trBox, meta);
            }
            meta.innerHTML =
                '<span class="dsc-msg-time">' + formatTime(aiMessage.createdAt) + '</span>' +
                thinkTimeHtml +
                streamTranslateHtml +
                '<button class="dsc-msg-copy-btn" data-idx="' + idx + '" title="' + dscT('このメッセージをコピー') + '">📋 ' + dscT('msg_action_copy') + '</button>' +
                '<button class="dsc-msg-speak-btn" data-idx="' + idx + '" title="' + dscT('このメッセージを読み上げ') + '">' + '🔊 ' + dscT('msg_action_speak') + '</button>';
        }

        aiMsgEl.dataset.idx = String(idx);
        requestAnimationFrame(function () { renderMath(aiMsgEl); });

        // ★ 確定済み DOM から typer を切り離す。
        //   后台で rAF が止まったままストリームが終わると、tick は「未実行」のまま
        //   残っており、復帰後に 1 度だけ走る。そのとき t.thinkBodyEl が新しい
        //   （dscSetThinkContent が作り直した）DOM を指したままだと、
        //   dscFlushThinkText が 24,000 字の DOM 窗口で丸ごと上書きし、
        //   確定済みの思考链が末尾 16,000 字だけになる。
        //   ここで参照を落としておけば、遅れて走った tick は何も描けない。
        var tEnd = state.typer;
        if (tEnd) {
            tEnd.done = true;
            tEnd.bubbleEl = null;
            tEnd.thinkBodyEl = null;
            tEnd.thinkPanelEl = null;
            tEnd.thinkLabelEl = null;
            tEnd.msgEl = null;
            tEnd.thinkDomChunks = null;
            tEnd.thinkDomText = '';
            tEnd.thinkDomBase = 0;
            tEnd.thinkFlushedLen = -1;
        }
    }

    // ============================================================
    // ★ 生成の停止 / 生成の継続（DeepSeek 公式の操作：円形ボタン + 四角）
    // 1) 生成中は送信ボタンを無効化せず、「停止」の形（円形内に四角）に変更する
    // 2) そのボタンをもう一度押す = このラウンドの生成を即座に中止し、以降の内容を受け取らない
    // 3) 中止後、生成済みの部分を保存する（バックエンドのストリームが中断されると自動保存されないため）
    // 4) 最新の回答の下に「生成を続ける」を用意し、同じメッセージをその場で書き継ぐ
    // ============================================================
    var SEND_ICON_ARROW = '<svg class="dsc-send-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M12 19V5M12 5L5 12M12 5L19 12" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var SEND_ICON_STOP = '<svg class="dsc-send-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
        '<rect x="7.2" y="7.2" width="9.6" height="9.6" rx="2.2" fill="#ffffff"/></svg>';

    function makeStopError() {
        var err = new Error('STOPPED');
        err.name = 'StopAbort';
        return err;
    }

    function isStopAbort(e) {
        if (!e) return false;
        if (e.name === 'StopAbort' || e.name === 'AbortError') return true;
        return e.message === 'STOPPED';
    }

    // 送信ボタンの形を切替：idle=上向き矢印で送信；sending=円形内の四角（停止）
    function setSendBtnMode(mode) {
        var btn = $('dscSendBtn');
        if (!btn) return;
        var stopping = (mode === 'sending');
        btn.innerHTML = stopping ? SEND_ICON_STOP : SEND_ICON_ARROW;
        if (stopping) btn.classList.add('is-stopping');
        else btn.classList.remove('is-stopping');
        btn.setAttribute('title', stopping ? '生成を停止' : '送信');
        btn.setAttribute('aria-label', stopping ? '生成を停止' : '送信');
        // ★ 重要：生成中は disabled にしてはならない。そうしないと再クリックで中止を発火できない
        btn.disabled = false;
    }

    // 中止要求：直ちにストリーム取得を中断し、以降のイベント処理をロックする
    function requestStop() {
        if (!state.isSending) return;
        if (state.stopRequested) return;
        state.stopRequested = true;
        if (state.abortCtrl) {
            try { state.abortCtrl.abort(); } catch (e) {}
        }
        if (typeof window.DscPetSetPhase === 'function') window.DscPetSetPhase('idle');
        var btn = $('dscSendBtn');
        if (btn) btn.setAttribute('title', '停止中…');
        hideTyping();
    }

    // 送信ボタンの唯一の入口：生成中=中止、アイドル=送信
    function onSendBtnClick() {
        if (state.isSending) { requestStop(); return; }
        sendMessage();
    }

    // 中断されたこのラウンドを保存する（user + 生成済みの部分内容）、または書き継ぎ済みのメッセージを更新する
    async function saveStoppedTurn(ctx) {
        // ★ 必ず新しい AbortController を作ること。abort 済みの signal を絶対に再利用しない
        var ctrl = new AbortController();
        try {
            var res = await fetch('/api/ds-chat/abort-save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    sessionId: ctx.sessionId || '',
                    content: ctx.content || '',
                    fileIds: ctx.fileIds || [],
                    aiContent: ctx.aiContent || '',
                    reasoning: ctx.reasoning || '',
                    messageId: ctx.messageId || '',
                    // ★ 用发送时冻结的维度，而不是请求时才取当前模式
                    dim: ctx.dim || state.sendDim || dscDimKey()
                }),
                signal: ctrl.signal
            });
            if (!res.ok) return null;
            return await res.json();
        } catch (e) {
            return null;
        }
    }

    // 中止後の後処理：生成済み内容を保持 + 保存 + 「生成を続ける」の描画
    async function finalizeStoppedStream(aiMsgEl, ctx) {
        var t = state.typer;
        t.done = true;
        t.contentShown = t.contentBuf || t.contentShown;
        t.reasoningShown = t.reasoningBuf || t.reasoningShown;
        if (t.rafId) { try { cancelAnimationFrame(t.rafId); } catch (e) {} t.rafId = null; }
        hideTyping();

        var partial = t.contentBuf || '';
        var partialReasoning = t.reasoningBuf || '';

        // このラウンドの一時メッセージを削除（一時 id は未保存のため、次ラウンドでの重複を防ぐ）
        for (var k = state.messages.length - 1; k >= 0; k--) {
            var tm = state.messages[k];
            if (tm && tm.id && String(tm.id).indexOf('tmp_') === 0) state.messages.splice(k, 1);
        }

        var saved = await saveStoppedTurn({
            sessionId: ctx.sessionId || state.currentSessionId,
            content: ctx.content || '',
            fileIds: ctx.fileIds || [],
            aiContent: partial,
            reasoning: partialReasoning,
            messageId: ctx.messageId || ''
        });

        if (saved && saved.userMessage) {
            var uIdx = state.messages.findIndex(function (m) { return m.id === saved.userMessage.id; });
            if (uIdx === -1) state.messages.push(saved.userMessage);
            else state.messages[uIdx] = saved.userMessage;
        }
        if (saved && saved.aiMessage) {
            var aiMessage = saved.aiMessage;
            var aIdx = state.messages.findIndex(function (m) { return m.id === aiMessage.id; });
            if (aIdx === -1) state.messages.push(aiMessage);
            else state.messages[aIdx] = aiMessage;
            toast('生成を停止しました。保持：' + (partial ? String(partial.length) : '0') + ' 字', 'info');
        } else if (partial.trim() !== '') {
            // 保存失敗：画面の内容は保持するが、履歴に書き込まれていないことを正直に伝える
            state.messages.push({
                id: 'local_stop_' + Date.now(),
                sessionId: ctx.sessionId || state.currentSessionId,
                role: 'assistant',
                content: partial,
                createdAt: new Date().toISOString(),
                reasoning: partialReasoning
            });
            toast('生成を停止しました（ローカルのみ保持、履歴未保存）', 'info');
        } else {
            toast(dscT('生成を停止しました'), 'info');
        }

        // 統一再描画：state.messages と DOM の data-idx を一致させる（コピー/読み上げが誤った対象を指さないように）
        if (aiMsgEl && aiMsgEl.parentNode) aiMsgEl.remove();
        renderMessages();
        decorateContinueButton();
    }

    // 「最新の回答」の下にのみ「生成を続ける」ボタンを付ける（DeepSeek と同様）
    function decorateContinueButton() {
        var wrap = $('dscMessages');
        if (!wrap) return;
        var olds = wrap.querySelectorAll('.dsc-msg-continue-btn');
        for (var i = 0; i < olds.length; i++) {
            if (olds[i].parentNode) olds[i].parentNode.removeChild(olds[i]);
        }
        var lastAi = -1;
        for (var j = state.messages.length - 1; j >= 0; j--) {
            var mm = state.messages[j];
            if (!mm || !mm.id) continue;
            if (String(mm.id).indexOf('tmp_') === 0) continue;
            if (mm.role === 'user') return;          // 最後がユーザーメッセージなら続きは不要
            if (mm.role === 'assistant') { lastAi = j; break; }
        }
        if (lastAi < 0) return;
        var el = wrap.querySelector('.dsc-msg.assistant[data-idx="' + lastAi + '"]');
        if (!el) return;
        var meta = el.querySelector('.dsc-msg-meta');
        if (!meta) return;
        var btn = document.createElement('button');
        btn.className = 'dsc-msg-continue-btn';
        btn.setAttribute('data-idx', String(lastAi));
        btn.setAttribute('title', dscT('msg_continue_generation'));
        btn.textContent = '▶ ' + dscT('msg_continue_generation');
        meta.appendChild(btn);
    }

    // 生成の継続：同じ回答をその場で書き継ぐ
    async function continueGeneration(idx) {
        if (state.isSending) { toast(dscT('生成中です、少々お待ちください'), 'info'); return; }
        var m = state.messages[idx];
        if (!m || m.role !== 'assistant') return;

        // ★ 冻结维度：续生成属于当前维度
        state.sendDim = dscDimKey();
        state.isSending = true;
        state.stopRequested = false;
        setSendBtnMode('sending');

        var wrapEl = $('dscMessages');
        var msgEl = wrapEl ? wrapEl.querySelector('.dsc-msg.assistant[data-idx="' + idx + '"]') : null;
        var bubble = msgEl ? msgEl.querySelector('.dsc-msg-bubble') : null;
        var baseContent = m.content || '';
        var addBuf = '';
        var reasoningAdd = '';
        var lastRender = 0;
        var ctrl = new AbortController();
        state.abortCtrl = ctrl;
        // 冻结续写请求的思考展示权限，避免请求途中切换开关导致显示不一致。
        var continueAllowReasoning = !!state.deepThink;
        if (typeof window.DscPetSetPhase === 'function') window.DscPetSetPhase('review', '生成を継続中…');

        try {
            var res = await fetch('/api/ds-chat/continue', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    sessionId: state.currentSessionId,
                    messageId: m.id,
                    baseContent: baseContent,
                    model: dscSendModelOf(),
                    deepThink: state.deepThink,
                    reasoningLevel: state.reasoningLevel,
                    // ★ 续写属于当前维度，后端按此只取同维度历史
                    dim: state.sendDim || dscDimKey()
                }),
                signal: ctrl.signal
            });

            if (!res.ok || !res.body) {
                var e0 = await res.json().catch(function () { return {}; });
                throw new Error(e0.error || ('HTTP ' + res.status));
            }

            var ct2 = res.headers.get('content-type') || '';
            if (ct2.indexOf('text/event-stream') === -1) {
                var dj = await res.json().catch(function () { return {}; });
                if (dj && dj.aiMessage) {
                    m.content = dj.aiMessage.content || m.content;
                    m.reasoning = continueAllowReasoning ? (dj.aiMessage.reasoning || m.reasoning) : '';
                }
                renderMessages();
                decorateContinueButton();
                return;
            }

            var reader = res.body.getReader();
            var decoder = new TextDecoder('utf-8');
            var buf = '';
            var ev = '';
            var doneObj = null;

            while (true) {
                if (state.stopRequested) throw makeStopError();
                var r;
                try {
                    r = await reader.read();
                } catch (eRead) {
                    if (isStopAbort(eRead) || state.stopRequested) throw makeStopError();
                    throw eRead;
                }
                if (r.done) break;
                if (state.stopRequested) throw makeStopError();
                buf += decoder.decode(r.value, { stream: true });

                var lines = buf.split('\n');
                buf = lines.pop();
                for (var i = 0; i < lines.length; i++) {
                    var line = lines[i];
                    if (line.indexOf('event: ') === 0) {
                        ev = line.slice(7).trim();
                    } else if (line.indexOf('data: ') === 0) {
                        var raw = line.slice(6);
                        if (!raw) continue;
                        var obj;
                        try { obj = JSON.parse(raw); } catch (e2) { continue; }
                        if (ev === 'content') {
                            addBuf += obj.delta || '';
                            var nowTs = Date.now();
                            if (bubble && nowTs - lastRender > 60) {
                                lastRender = nowTs;
                                bubble.innerHTML = renderMarkdown(baseContent + addBuf);
                                var wrapS = $('dscMessages');
                                if (wrapS && isNearBottom(wrapS, NEAR_BOTTOM_THRESHOLD)) wrapS.scrollTop = wrapS.scrollHeight;
                            }
                        } else if (ev === 'reasoning') {
                            if (continueAllowReasoning) reasoningAdd += obj.delta || '';
                        } else if (ev === 'error') {
                            throw new Error(obj.message || '続きの生成に失敗');
                        } else if (ev === 'done') {
                            doneObj = obj;
                        }
                    }
                }
            }

            if (bubble) bubble.innerHTML = renderMarkdown(baseContent + addBuf);

            if (doneObj && doneObj.aiMessage) {
                m.content = doneObj.aiMessage.content || (baseContent + addBuf);
                m.reasoning = continueAllowReasoning ? (doneObj.aiMessage.reasoning || (m.reasoning || '')) : '';
                if (doneObj.aiMessage.usage) m.usage = doneObj.aiMessage.usage;
            } else {
                m.content = baseContent + addBuf;
            }
            renderMessages();
            decorateContinueButton();
            toast('✅ 生成を継続しました：' + addBuf.length + ' 字', 'success');

        } catch (err) {
            if (state.stopRequested || isStopAbort(err)) {
                var merged = baseContent + addBuf;
                var rs = await saveStoppedTurn({
                    sessionId: state.currentSessionId,
                    content: '',
                    fileIds: [],
                    aiContent: merged,
                    reasoning: continueAllowReasoning ? ((m.reasoning || '') + reasoningAdd) : '',
                    messageId: m.id
                });
                m.content = (rs && rs.aiMessage && rs.aiMessage.content) ? rs.aiMessage.content : merged;
                renderMessages();
                decorateContinueButton();
                toast(dscT('生成を停止しました'), 'info');
            } else {
                toast(dscErrText('生成の継続に失敗：', err.message), 'error');
                renderMessages();
                decorateContinueButton();
            }
        } finally {
            if (state.abortCtrl === ctrl) state.abortCtrl = null;
            state.isSending = false;
            state.stopRequested = false;
            setSendBtnMode('idle');
            if (typeof window.DscPetSetPhase === 'function') window.DscPetSetPhase('idle');
        }
    }

    // ============================================================
    // 外部機能（豆包の録音ファイル認識など）から、文字起こし結果を
    // 「ユーザーメッセージ」として現在の対話へ差し込むための入口。
    //   ★ モデル API は一切呼び出さない → DeepSeek の用量は消費しない。
    //   /api/ds-chat/abort-save は「ユーザーメッセージの保存のみ」を行う既存端点で、
    //   aiContent / messageId を送らなければモデル呼び出しは発生しない。
    // ============================================================
    async function dscInjectUserMessage(content) {
        var text = String(content == null ? '' : content).trim();
        if (!text) return { ok: false, error: '内容が空です' };
        try {
            // 対話が未作成なら作る（メッセージ API には sessionId が必須のため）
            if (!state.currentSessionId) {
                var res0 = await fetch('/api/ds-chat/sessions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title: (window.t ? window.t('新しい対話') : '新しい対話') })
                });
                var data0 = await res0.json();
                if (!data0 || !data0.session) throw new Error('セッションの作成に失敗');
                state.sessions.unshift(data0.session);
                state.currentSessionId = data0.session.id;
                state.messages = [];
                state.hasMore = false;
                state.renderedStart = 0;
                renderMessages();
                renderSessions();
                updateTitle();
            }

            var now = new Date();
            var msg = {
                id: 'tmp_u_' + now.getTime(),
                sessionId: state.currentSessionId,
                role: 'user',
                content: text,
                createdAt: now.toISOString(),
                attachments: ''
            };
            state.messages.push(msg);
            appendMessageEl(msg);
            dscSaveMsgsSnap();

            // 保存のみ（AI 応答は生成しない＝モデル課金なし）
            var savedMsg = null;
            try {
                var r = await fetch('/api/ds-chat/abort-save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        sessionId: state.currentSessionId,
                        content: text,
                        fileIds: []
                    })
                });
                var raw = {};
                try { raw = await r.json(); } catch (e) { raw = {}; }
                if (!r.ok) throw new Error((raw && (raw.error || raw.message)) || ('HTTP ' + r.status));
                savedMsg = raw && raw.userMessage;
            } catch (eSave) {
                toast(dscErrText('対話への保存に失敗: ', eSave.message), 'error');
                return { ok: false, error: eSave.message, sessionId: state.currentSessionId };
            }

            // 仮 ID をサーバ発行の実 ID に置き換える（以後の再送・削除で必要）
            if (savedMsg && savedMsg.id) {
                for (var i = state.messages.length - 1; i >= 0; i--) {
                    if (state.messages[i].id === msg.id) { state.messages[i].id = savedMsg.id; break; }
                }
            }
            loadSessions();
            updateTitle();
            dscSaveMsgsSnap();
            return { ok: true, sessionId: state.currentSessionId };
        } catch (e) {
            return { ok: false, error: e.message };
        }
    }
    window.dscInjectUserMessage = dscInjectUserMessage;

    // ============================================================
    // 显式插件入口（墨迹天气 / 头条图文按钮）—— 【已硬关闭】
    //
    // 【严重 Bug 修复】
    //   旧实现：点击按钮 → 直接 sendMessage() → 未经允许就发出了一条消息。
    //   用户只点了一个图标按钮，却产生「发送消息」这种不可撤销的副作用。
    //   现在：本函数只「关工具模式 + 填输入框 + 设一次性标记」，绝不调用 sendMessage()；
    //   前端按钮（dsc-doubao-plugins.js）同样只准备内容，是否发送由用户自己点发送键决定。
    //   任何工具执行只取决于「工具模式开关」+ 服务端 DsToolGate 闸门。
    // ============================================================
    window.dscSendPluginQuery = function (kind) {
        kind = String(kind || '');
        if (kind !== 'moji' && kind !== 'toutiao') {
            return { ok: false, error: 'bad-plugin', plugin: kind };
        }

        // ★★★ 用户明确要求（2026 v5）★★★
        //   点按钮 = 只切换开关，什么都不发：
        //     · 不填输入框、不改输入框内容、不 focus；
        //     · 不调用发送函数、不点发送键；
        //     · 只把「启用哪个信源」记到 localStorage，按钮常亮。
        //   同一个 kind 再调一次 = 关闭。

        // 【v9 修复】由单选改为多选集合：墨迹天气与头条图文可同时开启。
        //   旧实现把 SWITCH_KEY 当单值，后点的会覆盖先点的，只能二选一。
        //   现在存逗号分隔集合（如 'moji,toutiao'），只取反当前 kind，互不影响。
        var SWITCH_KEY = 'dsc_db_plugin_switch';
        var __set = { moji: false, toutiao: false };
        try {
            String(localStorage.getItem(SWITCH_KEY) || '').split(',').forEach(function (p) {
                p = p.trim();
                if (p === 'moji' || p === 'toutiao') __set[p] = true;
            });
        } catch (e) {}
        __set[kind] = !__set[kind];
        var next = ['moji', 'toutiao'].filter(function (k) { return __set[k]; }).join(',');
        try { localStorage.setItem(SWITCH_KEY, next); } catch (e) {}

        // 【v6 修复】开启插件不再关闭工具模式。
        //   旧实现在这里强行 dscSetToolMode(false)，导致用户刚开的工具模式
        //   被插件开关吃掉，表现为「开启头条图文 / 墨迹天气后工具模式自动关闭」。
        //   现在插件与工具模式解耦，可同时开启。

        // 通知按钮刷新状态
        try {
            window.dispatchEvent(new CustomEvent('dsc:plugin-switch', { detail: { kind: next } }));
        } catch (e) {}

        return { ok: true, plugin: next || null, on: !!next, sent: false, filled: false };
    };

    async function sendMessage() {
        if (state.isSending) { requestStop(); return; }
        // ★ 后台生成仍在跑（页面关掉期间的任务还没结束）：不要再发一条，
        //   否则同一会话会并发写两轮消息。等它结束或看进度即可。
        if (dscBgJobState.wasRunning) {
            toast('🧵 バックグラウンド生成がまだ実行中です。完了をお待ちください', 'info');
            return;
        }
        // ★★★ 停用整改：发送前最后一道硬拦截，任何 st 维度请求都不允许发出 ★★★
        try {
            var __blockDim = (window.dscDimKey ? window.dscDimKey() : '');
            var __blockModel = (typeof dscSendModelOf === 'function') ? dscSendModelOf()
                : (state.currentModel || '');
            if (__blockDim === 'st' ||
                (window.dscDimForModel && window.dscDimForModel(__blockModel) === 'st') ||
                (window.dscIsBlockedRelayModel && window.dscIsBlockedRelayModel(__blockModel))) {
                try { localStorage.setItem('dsc_st_dim', '0'); } catch (e) {}
                window.dscRelayBlockedAlert && window.dscRelayBlockedAlert();
                return;
            }
        } catch (eBlk) {}
        var inputEl = $('dscInput');
        var sendBtn = $('dscSendBtn');
        if (!inputEl) return;
        var content = inputEl.value.trim();
        var fileIds = (typeof window.dsGetAttachedFileIds === 'function') ? window.dsGetAttachedFileIds() : [];
        if (!content && fileIds.length === 0) { toast('メッセージを入力するかファイルを添付してください', 'info'); return; }

        if (window.__dsDevToolsReady) await window.__dsDevToolsReady;
        if (window.__dsDevToolsWaitForPersistence) {
            await window.__dsDevToolsWaitForPersistence();
        }

        if (!state.currentSessionId) {
            try {
                var res0 = await fetch('/api/ds-chat/sessions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title: (window.t ? window.t('新しい対話') : '新しい対話') })
                });
                var data0 = await res0.json();
                state.sessions.unshift(data0.session);
                state.currentSessionId = data0.session.id;
                renderSessions();
                updateTitle();
            } catch (e) { toast(dscT('セッションの作成に失敗'), 'error'); return; }
        }

        state.isSending = true;
        state.stopRequested = false;
        setSendBtnMode('sending');
        if (typeof window.DscPetSetPhase === 'function') window.DscPetSetPhase('waiting', '考えています…');
        // ★ 显式插件按钮（墨迹天气 / 头条图文）触发的是一次性请求：取出后立即清空，
        //   防止下一次普通对话误带插件强制信源。
        // ★ 修复：上一次改动把这个标记整体废弃，导致「点按钮后插件永远不被调用」。
        //   现在恢复为「一次性」语义：只在本次发送生效，发送后立刻清空。
        var __pluginOnce = state.__explicitPlugin || window.__dscPluginOnce || null;
        state.__explicitPlugin = null;
        try { window.__dscPluginOnce = null; } catch (e) {}
        // ★ 开关（墨迹天气 / 头条图文 按钮）是持久状态，禁止清空：
        //   开关开着时，用户自己发的每条消息都走对应信源；用户关掉即恢复普通模式。
        if (!__pluginOnce) {
            try {
                // 【v9】集合存储后需解析：两个插件同时开启时取第一个作为本消息信源，
                //   旧写法 __sw === 'moji' 在多选下恒为 false，会导致信源整体失效。
                var __sw = localStorage.getItem('dsc_db_plugin_switch') || '';
                var __swArr = String(__sw).split(',').map(function (p) { return p.trim(); })
                    .filter(function (p) { return p === 'moji' || p === 'toutiao'; });
                if (__swArr.length) {
                    __pluginOnce = __swArr[0];
                    try { window.__dscPluginKinds = __swArr.slice(); } catch (e2) {}
                }
            } catch (e) {}
        }
        if (__pluginOnce && ['moji', 'toutiao'].indexOf(String(__pluginOnce)) < 0) {
            __pluginOnce = null;
        }
        var originalInput = inputEl.value;
        inputEl.value = '';
        autoResize();
        closePlusMenu();

        var nowIso = new Date().toISOString();
        var userMsg = {
            id: 'tmp_u_' + Date.now(),
            sessionId: state.currentSessionId,
            role: 'user',
            content: content || '[アップロード済みファイル]',
            createdAt: nowIso,
            attachments: fileIds.join(',')
        };
        appendMessageEl(userMsg);

        var effectiveLevel = state.reasoningLevel;
        if (!state.advancedMode) {
            effectiveLevel = state.deepThink ? FORCED_LEVEL : DEFAULT_LEVEL;
        }

        var tipMsg = dscT('次で思考中: {0} ...', state.currentModel);
        if (state.enableTools) tipMsg = dscT('🤖 自律エージェント起動（最大 50 億ラウンド）');
        showTyping(tipMsg);

        var aiMsgElRef = null;

        try {
            var canStream = true;

            if (canStream) {
                var aiMsgEl = createStreamingMsgEl();
                aiMsgElRef = aiMsgEl;
                var dataStream;
                try {
                    dataStream = await sendMessageStream({
                        sessionId: state.currentSessionId,
                        content: content,
                        model: dscSendModelOf(),
                        fileIds: fileIds,
                        webSearch: state.webSearch,
                        deepThink: state.deepThink,
                        reasoningLevel: effectiveLevel,
                        reflectionRounds: state.reflectionRounds || 0,
                        longTextMode: state.longTextMode,
                        targetChars: state.longTextTargetChars,
                        // ★ 修复严重 Bug：旧实现写的是 state.enableTools || __dscDeviceIntent(content)，
                        //   消息里一旦有「打开应用 / 点击 / adb」等词，开关关着也会发 tools 定义。
                        //   现在只认 UI 状态，服务端 DsToolGate 还会在执行层再拦一次。
                        // ★ 工具模式与联网搜索/百科可以同时开启：
                        //   直接上报 UI 真实状态，不再因为百科开启而强制关闭工具。
                        enableTools: state.enableTools,
                        // ★ 双保险：UI 真实状态一并上报；服务端 enableTools 与 toolModeUI
                        //   必须同时为真才下发 tools 定义，否则执行层直接拒绝。
                        toolModeUI: state.enableTools,
                        explicitPlugin: __pluginOnce,
                        stream: true,
                        injectedPrompts: __dscJaOnlyMerge((typeof window.__dsDevToolsGetInjectedContents === 'function')
                            ? window.__dsDevToolsGetInjectedContents()
                            : [])
                    }, aiMsgEl);
                } catch (errStream) {
                    // ★ 能動的に停止したときは要素を保持し、finalizeStoppedStream に内容の確定を委ねる
                    if (state.stopRequested || isStopAbort(errStream)) throw errStream;
                    if (aiMsgEl && aiMsgEl.parentNode) aiMsgEl.remove();
                    throw errStream;
                }

                var idxTmp = state.messages.findIndex(function (m) { return m.id === userMsg.id; });
                if (idxTmp !== -1) state.messages.splice(idxTmp, 1);

                if (dataStream && dataStream.userMessage) state.messages.push(dataStream.userMessage);

                var newIdx = -1;
                if (dataStream && dataStream.aiMessage) {
                    state.messages.push(dataStream.aiMessage);
                    newIdx = state.messages.length - 1;
                }

                var dscStreamOk = !!(dataStream && dataStream.aiMessage);
                if (aiMsgEl && dscStreamOk) {
                    finalizeStreamingMsg(aiMsgEl, dataStream.aiMessage, newIdx,
                        dataStream && dataStream.thinkingTimeMs != null ? dataStream.thinkingTimeMs : null);
                } else if (aiMsgEl && aiMsgEl.parentNode) {
                    // ★ 流が done を受け取る前に切れた（回線断・サーバー側 SSE の切断）。
                    //   旧実装は aiMsgEl.remove() で描画済みの内容ごと消し、その直後に
                    //   「✅ 生成しました：0 字」と出していた ＝ 画面は空・異常表示なし・
                    //   サーバーのログだけが進む、という「不出字了」の正体の一つ。
                    //   届いている分は捨てずに保存・表示し、中断を明示する。
                    var tBrk = state.typer;
                    var keptTxt = tBrk ? String(tBrk.contentBuf || '') : '';
                    var keptRea = tBrk ? String(tBrk.reasoningBuf || '') : '';
                    if (keptTxt.trim() !== '' || keptRea.trim() !== '') {
                        try {
                            await finalizeStoppedStream(aiMsgEl, {
                                sessionId: state.currentSessionId,
                                content: content,
                                fileIds: fileIds,
                                messageId: ''
                            });
                        } catch (eBrk) {}
                        toast(dscT('⚠️ ストリームが途中で切れました（通信断）。{0} 字を保持しました。', keptTxt.length), 'error');
                    } else {
                        aiMsgEl.remove();
                        toast(dscT('⚠️ ストリームが途中で切れました（通信断）。内容は届きませんでした。'), 'error');
                    }
                }

                var sessS = state.sessions.find(function (s) { return s.id === state.currentSessionId; });
                if (sessS && dataStream && dataStream.title) {
                    sessS.title = dataStream.title;
                    sessS.updatedAt = new Date().toISOString();
                    renderSessions();
                    updateTitle();
                    dscSaveSessionsSnap();
                }

                if (typeof window.dsClearAttach === 'function') window.dsClearAttach();
                decorateContinueButton();
                if (typeof window.dscModelRouteToast === 'function') window.dscModelRouteToast(dataStream);
                if (typeof window.dscDoubaoRouteToast === 'function') window.dscDoubaoRouteToast(dataStream);
                // ★ 旧実装はここで豆包の usage を捨てていたが、現在はバックエンドが
                //   豆包 2.1-lite の実 usage を返すため、捨てると計費が消える。呼ばない。
                if (dscStreamOk) {
                    toast(dscT('✅ 生成しました：{0} 字（{1}）', ((dataStream && dataStream.charCount) || 0).toLocaleString(), ((dataStream && dataStream.model) || state.currentModel)), 'success');
                }
            } else {
                var response = await fetch('/api/ds-chat/send', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        sessionId: state.currentSessionId,
                        content: content,
                        model: dscSendModelOf(),
                        fileIds: fileIds,
                        webSearch: state.webSearch,
                        deepThink: state.deepThink,
                        reasoningLevel: effectiveLevel,
                        reflectionRounds: state.reflectionRounds || 0,
                        longTextMode: state.longTextMode,
                        targetChars: state.longTextTargetChars,
                        // ★ 修复严重 Bug：旧实现写的是 state.enableTools || __dscDeviceIntent(content)，
                        //   消息里一旦有「打开应用 / 点击 / adb」等词，开关关着也会发 tools 定义。
                        //   现在只认 UI 状态，服务端 DsToolGate 还会在执行层再拦一次。
                        // ★ 工具模式与联网搜索/百科可以同时开启：
                        //   直接上报 UI 真实状态，不再因为百科开启而强制关闭工具。
                        enableTools: state.enableTools,
                        // ★ 双保险：UI 真实状态一并上报；服务端 enableTools 与 toolModeUI
                        //   必须同时为真才下发 tools 定义，否则执行层直接拒绝。
                        toolModeUI: state.enableTools,
                        explicitPlugin: __pluginOnce,
                        // ★ 非流式同样上报维度：豆包维度 + DeepSeek 模型时，
                        //   后端不能把前缀吞掉，必须按 db 维度落库并强制检索。
                        dim: dscDimKey(),
                        stream: false,
                        injectedPrompts: __dscJaOnlyMerge((typeof window.__dsDevToolsGetInjectedContents === 'function')
                            ? window.__dsDevToolsGetInjectedContents() : [])
                    })
                });
                var data = await response.json();
                if (!response.ok) throw new Error(data.error || 'API 呼び出しに失敗');
                hideTyping();
                var idx = state.messages.findIndex(function (m) { return m.id === userMsg.id; });
                if (idx !== -1) state.messages.splice(idx, 1);
                if (data.userMessage) state.messages.push(data.userMessage);
                if (data.aiMessage) state.messages.push(data.aiMessage);
                renderMessages();
                var sess = state.sessions.find(function (s) { return s.id === state.currentSessionId; });
                if (sess && data.title) {
                    sess.title = data.title;
                    sess.updatedAt = new Date().toISOString();
                    renderSessions();
                    updateTitle();
                    dscSaveSessionsSnap();
                }
                if (typeof window.dsClearAttach === 'function') window.dsClearAttach();
                if (typeof window.dscModelRouteToast === 'function') window.dscModelRouteToast(data);
                if (typeof window.dscDoubaoRouteToast === 'function') window.dscDoubaoRouteToast(data);
                // ★ 同上：豆包 usage を保持する（計費表示のため）
                toast('✅ 生成しました：' + (data.charCount || 0).toLocaleString() + ' 字', 'success');
            }
        } catch (e) {
            if (state.stopRequested || isStopAbort(e)) {
                // ★ ユーザーによる能動的中止：エラーではない。エラー表示を出さず、生成済み内容も破棄しない
                await finalizeStoppedStream(aiMsgElRef, {
                    sessionId: state.currentSessionId,
                    content: content,
                    fileIds: fileIds,
                    messageId: ''
                });
            } else {
                hideTyping();
                if (typeof window.DscPetSetPhase === 'function') window.DscPetSetPhase('failed');
                var dscErrRaw = (e && e.message) ? e.message : String(e || '');
                var dscErrInfo = dscFormatApiError(dscErrRaw);
                var dscErrOpts = { ms: 12000, closeable: true };
                if (dscErrInfo.needConsole) {
                    dscErrOpts.action = {
                        label: dscT('コンソールのアドレスをコピー'),
                        onClick: function () { copyToClipboard(DSC_ARK_CONSOLE_URL); }
                    };
                }
                showCenterError(dscErrInfo.text, dscErrOpts);
                var idx2 = state.messages.findIndex(function (m) { return m.id === userMsg.id; });
                if (idx2 !== -1) state.messages.splice(idx2, 1);
                renderMessages();
                inputEl.value = originalInput;
                autoResize();
            }
        } finally {
            state.isSending = false;
            state.stopRequested = false;
            state.abortCtrl = null;
            setSendBtnMode('idle');
            if (typeof window.DscPetSetPhase === 'function') window.DscPetSetPhase('idle');
            // ★ 本轮结束（含「连接中途断掉」的情况）：看看服务端是不是还在后台生成。
            //   是的话立刻画占位气泡跟进，不让用户以为任务没了。
            try { dscBgJobKick(); } catch (eKick) {}
        }
    }

    // ============================================================
    // 小説モード：ストリーミング
    // ============================================================
    async function startNovelGeneration() {
        if (state.isSending) { toast(dscT('生成中です、少々お待ちください'), 'info'); return; }

        var theme = $('dscNovelTheme') ? $('dscNovelTheme').value.trim() : '';
        var tags = $('dscNovelTags') ? $('dscNovelTags').value.trim() : '';
        var story = $('dscNovelStory') ? $('dscNovelStory').value.trim() : '';
        var chars = parseInt($('dscNovelChars') ? $('dscNovelChars').value : '30000', 10) || NOVEL_DEFAULT_CHARS;
        if (chars < 5000) chars = 5000;
        if (chars > NOVEL_MAX_CHARS) chars = NOVEL_MAX_CHARS;

        var genre = '都市';
        var genreLabelEl = $('dscNovelGenreLabel');
        if (genreLabelEl && genreLabelEl.textContent.trim()) genre = genreLabelEl.textContent.trim();

        if (!theme && !story) { toast(dscT('テーマか物語設定を最低1つ入力してください'), 'info'); return; }

        var overlay = $('dscNovelOverlay');
        if (overlay) overlay.classList.remove('open');

        if (!state.currentSessionId) {
            try {
                var res0 = await fetch('/api/ds-chat/sessions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title: dscT('小説創作') })
                });
                var data0 = await res0.json();
                state.sessions.unshift(data0.session);
                state.currentSessionId = data0.session.id;
                renderSessions();
                updateTitle();
            } catch (e) { toast(dscT('セッションの作成に失敗'), 'error'); return; }
        }

        state.isSending = true;
        state.stopRequested = false;
        setSendBtnMode('sending');

        var nowIso = new Date().toISOString();
        // ★ 六语同步：这段摘要会作为「用户消息」落库并显示在 .dsc-msg-bubble（i18n 的
        //   SKIP 区，DOM 自动翻译永远进不去），必须生成时就按当前 UI 语言拼好，
        //   否则中文界面会残留「📖 小説創作 / 分類： / テーマ： / タグ： / 目標文字数：」。
        var content = dscT('📖 小説創作') + '\n' +
            dscNovelLbl('分類：') + genre + '\n' +
            dscNovelLbl('テーマ：') + (theme || dscT('自由に')) + '\n' +
            dscNovelLbl('タグ：') + (tags || dscT('なし')) + '\n' +
            dscNovelLbl('目標文字数：') + chars;
        if (story) content += '\n' + dscNovelLbl('ストーリー設定：') + story;
        var userMsg = {
            id: 'tmp_novel_' + Date.now(),
            sessionId: state.currentSessionId,
            role: 'user',
            content: content,
            createdAt: nowIso
        };
        appendMessageEl(userMsg);

        hideTyping();
        var aiMsgEl = createStreamingMsgEl();
        var thinkPanel = aiMsgEl.querySelector('#dscStreamThinkPanel');
        if (thinkPanel) thinkPanel.style.display = 'none';

        var tipEl = document.createElement('div');
        tipEl.style.cssText = 'font-size:0.75rem;color:#9ca3af;margin-bottom:6px;';
        tipEl.textContent = dscT('📖 小説を執筆中です。数分かかる見込みです...');
        var bubble = aiMsgEl.querySelector('#dscStreamBubble');
        if (bubble && bubble.parentNode) bubble.parentNode.insertBefore(tipEl, bubble);

        try {
            var dataStream = await sendMessageStream({
                sessionId: state.currentSessionId,
                content: content,
                model: dscSendModelOf(),
                novelMode: true,
                novelTheme: theme,
                novelTags: tags,
                novelGenre: genre,
                novelStory: story,
                novelChars: chars,
                stream: true
            }, aiMsgEl, {
                onEvent: function (ev, obj) {
                    if (ev === 'novel_progress') {
                        tipEl.textContent = dscT('📖 執筆済み {0} / {1} 字', obj.done.toLocaleString(), obj.target.toLocaleString());
                    } else if (ev === 'novel_segment') {
                        tipEl.textContent = dscT('📖 執筆中：第 {0} 段落...', obj.index);
                    }
                }
            });

            if (tipEl && tipEl.parentNode) tipEl.remove();

            var idxTmp = state.messages.findIndex(function (m) { return m.id === userMsg.id; });
            if (idxTmp !== -1) state.messages.splice(idxTmp, 1);
            if (dataStream && dataStream.userMessage) state.messages.push(dataStream.userMessage);

            var newIdx = -1;
            if (dataStream && dataStream.aiMessage) {
                state.messages.push(dataStream.aiMessage);
                newIdx = state.messages.length - 1;
            }

            if (aiMsgEl && dataStream && dataStream.aiMessage) {
                finalizeStreamingMsg(aiMsgEl, dataStream.aiMessage, newIdx, null);
            }

            var sess = state.sessions.find(function (s) { return s.id === state.currentSessionId; });
            if (sess && dataStream && dataStream.title) {
                sess.title = dataStream.title;
                sess.updatedAt = new Date().toISOString();
                renderSessions();
                updateTitle();
            }
            toast(dscT('✅ 小説を生成しました：{0} 字', ((dataStream && dataStream.charCount) || 0).toLocaleString()), 'success');
        } catch (e) {
            if (tipEl && tipEl.parentNode) tipEl.remove();
            if (state.stopRequested || isStopAbort(e)) {
                toast(dscT('生成を停止しました'), 'info');
            } else {
                toast(dscErrText('生成に失敗: ', e.message), 'error');
                var idx2 = state.messages.findIndex(function (m) { return m.id === userMsg.id; });
                if (idx2 !== -1) state.messages.splice(idx2, 1);
                if (aiMsgEl && aiMsgEl.parentNode) aiMsgEl.remove();
                renderMessages();
            }
        } finally {
            state.isSending = false;
            state.stopRequested = false;
            state.abortCtrl = null;
            setSendBtnMode('idle');
        }
    }

    function openSidebar() {
        var s = $('dscSidebar'), o = $('dscSidebarOverlay');
        if (s) s.classList.add('open');
        if (o) o.classList.add('open');
        // Edge 移动端在侧栏从 translateX(-100%) 进入时偶发不触发
        // ResizeObserver；过渡结束后强制再算一次可视区，避免列表空白。
        setTimeout(function () {
            try { renderSessions(); } catch (e) {}
        }, 320);
    }
    function closeSidebar() {
        var s = $('dscSidebar'), o = $('dscSidebarOverlay');
        if (s) s.classList.remove('open');
        if (o) o.classList.remove('open');
    }
    function toggleSidebar() {
        var s = $('dscSidebar');
        if (!s) return;
        if (s.classList.contains('open')) closeSidebar();
        else openSidebar();
    }

    function openPlusMenu() {
        var m = $('dscPlusMenu'), b = $('dscPlusBtn');
        if (!m) return;
        m.classList.add('open');
        if (b) b.classList.add('active');
    }
    function closePlusMenu() {
        var m = $('dscPlusMenu'), b = $('dscPlusBtn');
        if (m) m.classList.remove('open');
        if (b) b.classList.remove('active');
    }
    function togglePlusMenu() {
        var m = $('dscPlusMenu');
        if (!m) return;
        if (m.classList.contains('open')) closePlusMenu();
        else openPlusMenu();
    }

    function triggerFileInput(type) {
        closePlusMenu();
        var inputId = 'dscFileInputAny';
        if (type === 'image') inputId = 'dscFileInputImage';
        else if (type === 'document') inputId = 'dscFileInputDoc';
        else if (type === 'video') inputId = 'dscFileInputVideo';
        var input = $(inputId);
        if (input) input.click();
    }

    function ensureAdvancedBtn() {
        if ($('dscAdvancedBtn')) return;
        var panel = $('dscToolsExtra');
        var levelBtn = $('dscLevelBtn');
        var btn = document.createElement('button');
        btn.id = 'dscAdvancedBtn';
        btn.type = 'button';
        btn.className = 'dsc-advanced-btn';
        btn.title = '上級モード';
        btn.innerHTML = '<span class="ic">🔒</span>';
        if (panel) panel.appendChild(btn);
        else if (levelBtn && levelBtn.parentNode) levelBtn.parentNode.insertBefore(btn, levelBtn.nextSibling);
    }

    // ============================================================
    // 📞 deepseek 通話（音声・動画通話 · ローカル whisper 認識）
    // 太った魚の AI イメージ（ユーザー写真の切り抜き）· リアルタイム字幕（接頭辞なし・簡体字中国語）· ローカル STT · TTS
    // ============================================================
    var CALL_STYLE_PROMPT = '【リアルタイム通話モード】あなたは今、リアルタイム音声通話中です。あなたの名前は deepseek。ぷくぷくで可愛い大肥魚です。厳守してください：1. 口語的で自然な短い中国語で、本物の通話のように答えること；2. 語気詞を多用すること。例：うん、あー、ね、よ、は、わ、えへへ、わあ、あらら、だよ、の、でしょ、おっと；3. 各返信は 1〜3 文に収めること。長々と語らないこと；4. Markdown の見出し・リスト・コードブロック・表は絶対に使わず、わかりやすく話すこと；5. 感情や表情を自然に表現してよい。例：嬉しい、好奇心、驚き；6. 各文はできるだけ短く、句点・感嘆符・疑問符で終えること。リアルタイム音声で一文ずつ読み上げるため、カンマで文を長く引っ張らない；7. 回答は生き生きと、親しみやすく、映像が浮かぶように；8. すべての文字と字幕は簡体字中国語を使い、繁体字中国語は絶対に使用禁止。';

    var T2S_MAP = {"說":"说","話":"话","這":"这","個":"个","麼":"么","會":"会","時":"时","來":"来","聽":"听","見":"见","覺":"觉","還":"还","嗎":"吗","體":"体","樣":"样","讓":"让","點":"点","對":"对","現":"现","實":"实","愛":"爱","們":"们","沒":"没","無":"无","過":"过","開":"开","關":"关","問":"问","幾":"几","學":"学","認":"认","識":"识","講":"讲","語":"语","誰":"谁","為":"为","從":"从","裡":"里","裏":"里","後":"后","東":"东","車":"车","馬":"马","魚":"鱼","鳥":"鸟","龍":"龙","風":"风","雲":"云","電":"电","腦":"脑","機":"机","臉":"脸","頭":"头","發":"发","髮":"发","聲":"声","樂":"乐","圖":"图","書":"书","寫":"写","讀":"读","當":"当","鐘":"钟","週":"周","禮":"礼","謝":"谢","請":"请","氣":"气","係":"系","歡":"欢","難":"难","傷":"伤","餓":"饿","飽":"饱","熱":"热","閒":"闲","煩":"烦","悶":"闷","視":"视","頻":"频","師":"师","爺":"爷","應":"应","該":"该","須":"须","壞":"坏","錯":"错","雖":"虽","較":"较","幹":"干","囉":"啰","喲":"哟","唄":"呗","吶":"呐","嘍":"喽","國":"国","經":"经","離":"离","邊":"边","進":"进","遠":"远","連":"连","萬":"万","塊":"块","錢":"钱","買":"买","賣":"卖","貴":"贵","價":"价","處":"处","號":"号","記":"记","紀":"纪","約":"约","結":"结","給":"给","統":"统","網":"网","線":"线","總":"总","組":"组","細":"细","終":"终","紅":"红","綠":"绿","藍":"蓝","黃":"黄","長":"长","張":"张","將":"将","強":"强","導":"导","層":"层","屬":"属","歲":"岁","島":"岛","帶":"带","幫":"帮","幣":"币","戲":"戏","戶":"户","掃":"扫","掛":"挂","擋":"挡","擇":"择","擁":"拥","據":"据","擔":"担","換":"换","搶":"抢","搖":"摇","擺":"摆","數":"数","敵":"敌","斷":"断","於":"于","舊":"旧","曬":"晒","條":"条","業":"业","樓":"楼","樹":"树","檢":"检","櫃":"柜","檔":"档","歸":"归","殺":"杀","決":"决","況":"况","準":"准","測":"测","滿":"满","滅":"灭","濃":"浓","溫":"温","遊":"游","漢":"汉","燈":"灯","營":"营","爭":"争","獨":"独","獲":"获","環":"环","產":"产","畫":"画","異":"异","監":"监","盤":"盘","確":"确","種":"种","稱":"称","競":"竞","節":"节","簡":"简","類":"类","粉":"粉","級":"级","紙":"纸","紋":"纹","純":"纯","納":"纳","紛":"纷","絕":"绝","絡":"络","絲":"丝","緊":"紧","練":"练","紹":"绍","罪":"罪","置":"置","義":"义","習":"习","翻":"翻","聖":"圣","聯":"联","肅":"肃","腳":"脚","臺":"台","與":"与","興":"兴","舉":"举","舍":"舍","著":"着","菜":"菜","華":"华","虛":"虚","蟲":"虫","裝":"装","補":"补","觀":"观","規":"规","計":"计","訂":"订","討":"讨","訓":"训","訊":"讯","設":"设","訪":"访","評":"评","詞":"词","誤":"误","課":"课","論":"论","談":"谈","諾":"诺","證":"证","議":"议","變":"变","讚":"赞","貝":"贝","財":"财","責":"责","貨":"货","費":"费","貸":"贷","貿":"贸","賀":"贺","資":"资","賓":"宾","賞":"赏","賢":"贤","賬":"账","賠":"赔","賴":"赖","購":"购","贈":"赠","贏":"赢","越":"越","趣":"趣","軍":"军","軌":"轨","軟":"软","載":"载","輕":"轻","輪":"轮","轉":"转","辦":"办","農":"农","運":"运","達":"达","違":"违","適":"适","選":"选","邏":"逻","醫":"医","釋":"释","鐵":"铁","銀":"银","鍵":"键","門":"门","閉":"闭","間":"间","聞":"闻","隊":"队","陣":"阵","陰":"阴","陽":"阳","階":"阶","際":"际","隨":"随","險":"险","隱":"隐","靜":"静","頂":"顶","順":"顺","預":"预","領":"领","題":"题","額":"额","願":"愿","飛":"飞","飯":"饭","養":"养","餘":"余","駕":"驾","驗":"验","驚":"惊","鬥":"斗","鹼":"碱","鹽":"盐","麥":"麦","齊":"齐","龜":"龟"};
    function t2s(s) {
        if (!s) return s;
        for (var k in T2S_MAP) {
            if (s.indexOf(k) >= 0) s = s.split(k).join(T2S_MAP[k]);
        }
        return s;
    }

    var callState = {
        active: false,
        micOn: true,
        camOn: false,
        speaking: false,
        thinking: false,
        listening: false,
        stream: null,
        videoStream: null,
        mediaRecorder: null,
        audioChunks: [],
        audioCtx: null,
        analyser: null,
        sessionId: null,
        silenceTimer: null,
        voiceFrames: 0,
        liveSubtitleEl: null,
        srBroken: false,
        recording: false,
        hasSpoken: false,
        abortCtrl: null,
        ttsAudio: null,
        ttsQueue: [],
        ttsPlaying: false,
        ttsPending: ''
    };

    var CALL_SILENCE_MS = 3000;
    var CALL_VOLUME_THRESHOLD = 0.05;
    var CALL_VOICE_FRAMES = 2;
    var CALL_MIN_SENTENCE = 3;
    var CALL_MAX_SENTENCE = 30;

    function ensureCallBtn() {
        // 📞 電話ボタンは要望どおり削除済み（再作成しない）
        return;
    }

    function toggleCall() {
        if (callState.active) stopCall();
        else startCall();
    }

    function bigFishImg() {
        return '<div class="dsc-call-fish-blinkwrap">' +
            '<img class="dsc-fish-img" src="/imgs/9/2/fwyu_fish.png" alt="太った魚の deepseek" draggable="false">' +
            '</div>';
    }

    function buildCallOverlay() {
        if ($('dscCallOverlay')) return;
        var overlay = document.createElement('div');
        overlay.id = 'dscCallOverlay';
        overlay.className = 'dsc-call-overlay';
        overlay.innerHTML =
            '<div class="dsc-call-stage">' +
                '<div id="dscCallFishWrap" class="dsc-call-fish-wrap">' + bigFishImg() + '</div>' +
                '<div id="dscCallStatus" class="dsc-call-status">📶 接続中…</div>' +
                '<div class="dsc-call-name">🐟 deepseek</div>' +
            '</div>' +
            '<div id="dscCallSubtitles" class="dsc-call-subtitles"></div>' +
            '<div id="dscCallInputBar" class="dsc-call-inputbar" style="display:none">' +
                '<input id="dscCallTextInput" class="dsc-call-textinput" type="text" placeholder="' + dscT('音声が使えない？直接入力して送信…') + '" autocomplete="off">' +
                '<button id="dscCallSendBtn" class="dsc-call-sendbtn" type="button">送信</button>' +
            '</div>' +
            '<div class="dsc-call-controls">' +
                '<button id="dscCallMicBtn" class="dsc-call-ctl" type="button" title="マイクのオン／オフ">🎙️</button>' +
                '<button id="dscCallEndBtn" class="dsc-call-ctl dsc-call-end" type="button">📵 通話終了</button>' +
            '</div>';
        document.body.appendChild(overlay);

        $('dscCallEndBtn').addEventListener('click', stopCall);
        $('dscCallMicBtn').addEventListener('click', toggleCallMic);
        $('dscCallSendBtn').addEventListener('click', function () { callSendTextInput(); });
        $('dscCallTextInput').addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); callSendTextInput(); }
        });
    }

    function updateFishMood(mood) {
        var wrap = $('dscCallFishWrap');
        if (wrap) {
            wrap.innerHTML = bigFishImg();
            wrap.className = 'dsc-call-fish-wrap mood-' + mood;
        }
    }

    function updateCallStatus(s) {
        var el = $('dscCallStatus');
        if (!el) return;
        var map = {
            listening: '🔊 聞き取り中…',
            thinking: '🐟 deepseek が考えています…',
            speaking: '🐟 deepseek が話しています…',
            muted: '🔇 ミュート中',
            error: '⚠️ エラーが発生しました',
            connecting: '📶 接続中…'
        };
        el.textContent = map[s] || s;
    }

    function appendCallSubtitle(type, text) {
        var box = $('dscCallSubtitles');
        if (!box) return;
        var item = document.createElement('div');
        item.className = 'dsc-call-sub ' + type;
        var avatar = type === 'user' ? '🧑' : '🐟';
        item.innerHTML = '<span class="dsc-call-sub-avatar">' + avatar + '</span><span class="dsc-call-sub-text"></span>';
        var txt = item.querySelector('.dsc-call-sub-text');
        txt.textContent = text;
        box.appendChild(item);
        box.scrollTop = box.scrollHeight;
        return txt;
    }

    function updateCallSubtitleLive(text) {
        var box = $('dscCallSubtitles');
        if (!box) return;
        if (!callState.liveSubtitleEl || !callState.liveSubtitleEl.parentNode) {
            var item = document.createElement('div');
            item.className = 'dsc-call-sub user live';
            item.innerHTML = '<span class="dsc-call-sub-avatar">🧑</span><span class="dsc-call-sub-text"></span>';
            box.appendChild(item);
            callState.liveSubtitleEl = item.querySelector('.dsc-call-sub-text');
        }
        callState.liveSubtitleEl.textContent = text;
        box.scrollTop = box.scrollHeight;
    }

    function commitLiveSubtitle() {
        if (callState.liveSubtitleEl && callState.liveSubtitleEl.parentNode) {
            callState.liveSubtitleEl.parentNode.classList.remove('live');
        }
        callState.liveSubtitleEl = null;
    }

    async function ensureCallSession() {
        if (callState.sessionId) return;
        if (state.currentSessionId) {
            callState.sessionId = state.currentSessionId;
            return;
        }
        try {
            var res = await fetch('/api/ds-chat/sessions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: '📞 通話' })
            });
            var data = await res.json();
            if (data && data.session && data.session.id) {
                state.sessions.unshift(data.session);
                state.currentSessionId = data.session.id;
                callState.sessionId = data.session.id;
                renderSessions();
            }
        } catch (e) {
            /* 会話の作成に失敗しても通話は妨げない */
        }
    }

    function enterCallFullscreen() {
        var overlay = $('dscCallOverlay');
        if (!overlay) return;
        try {
            if (overlay.requestFullscreen) {
                overlay.requestFullscreen().catch(function () {});
            } else if (overlay.webkitRequestFullscreen) {
                overlay.webkitRequestFullscreen();
            }
        } catch (e) {}
        lockPortrait();
    }

    function lockPortrait() {
        try {
            if (screen.orientation && screen.orientation.lock) {
                screen.orientation.lock('portrait').catch(function () {});
            }
        } catch (e) {}
    }

    function unlockOrientation() {
        try {
            if (screen.orientation && screen.orientation.unlock) {
                screen.orientation.unlock();
            }
        } catch (e) {}
    }

    async function startCall() {
        if (callState.active) return;
        buildCallOverlay();
        var overlay = $('dscCallOverlay');
        overlay.classList.add('show');
        overlay.classList.add('voice-only');
        callState.active = true;
        callState.micOn = true;
        callState.camOn = false;
        callState.thinking = false;
        callState.speaking = false;
        callState.recording = false;
        callState.hasSpoken = false;
        callState.voiceFrames = 0;
        callState.srBroken = false;
        callState.sessionId = null;
        callState.abortCtrl = null;
        callState.ttsAudio = null;
        callState.ttsQueue = [];
        callState.ttsPlaying = false;
        callState.ttsPending = '';
        $('dscCallSubtitles').innerHTML = '';
        var inputBar = $('dscCallInputBar');
        if (inputBar) inputBar.style.display = 'none';
        $('dscCallMicBtn').classList.remove('off');
        updateCallStatus('connecting');

        enterCallFullscreen();

        if (!window.isSecureContext) {
            appendCallSubtitle('ai', '現在のアドレスは安全な環境ではないため、マイクがブラウザに無効化されます。http://localhost:9999 からアクセスしてください～');
        }

        await ensureCallSession();

        // 1) 音声のみの通話（カメラを呼び出さず、太った魚のメイン画面が完全に見える）
        callState.camOn = false;
        callState.videoStream = null;
        overlay.classList.add('voice-only');

        // 2) マイク（ローカル whisper 認識）
        var gotMic = false;
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
            try {
                callState.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
                gotMic = true;
            } catch (e) {
                callState.stream = null;
            }
        }

        if (!gotMic) {
            callState.srBroken = true;
            appendCallSubtitle('ai', 'マイクが開けませんでした。入力欄を開きますので、文字でも話せますよ～');
            showCallInput();
        } else {
            initCallRecorder();
        }

        appendCallSubtitle('ai', '音声通話中です。太った魚の deepseek が参上しました～');

        updateCallStatus('listening');
        updateFishMood('listen');
        toast('📞 通話がつながりました（太った魚の deepseek 参上）', 'success');
    }

    function initCallRecorder() {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!callState.stream || typeof MediaRecorder === 'undefined') {
            callState.srBroken = true;
            appendCallSubtitle('ai', 'このブラウザは録音に対応していません。入力欄を開きますので、文字でも話せますよ～');
            showCallInput();
            return;
        }
        try {
            callState.audioCtx = new AudioCtx();
            var source = callState.audioCtx.createMediaStreamSource(callState.stream);
            callState.analyser = callState.audioCtx.createAnalyser();
            callState.analyser.fftSize = 1024;
            source.connect(callState.analyser);
            var dataArray = new Uint8Array(callState.analyser.fftSize);

            var silenceStart = null;
            var checkTimer = setInterval(function () {
                if (!callState.active) { clearInterval(checkTimer); return; }
                if (callState.thinking || callState.speaking) return; // AI 話すときは録音しない
                callState.analyser.getByteTimeDomainData(dataArray);
                var sum = 0;
                for (var i = 0; i < dataArray.length; i++) {
                    var v = (dataArray[i] - 128) / 128;
                    sum += v * v;
                }
                var rms = Math.sqrt(sum / dataArray.length);
                var isVoice = rms > CALL_VOLUME_THRESHOLD;
                if (isVoice) {
                    callState.voiceFrames = (callState.voiceFrames || 0) + 1;
                    silenceStart = null;
                    if (!callState.recording && callState.voiceFrames >= CALL_VOICE_FRAMES) {
                        callState.hasSpoken = true;
                        startRecording();
                    }
                } else {
                    callState.voiceFrames = 0;
                    if (callState.recording) {
                        if (silenceStart === null) silenceStart = Date.now();
                        if (Date.now() - silenceStart >= CALL_SILENCE_MS) {
                            stopRecording();
                            silenceStart = null;
                        }
                    }
                }
            }, 140);
            callState.silenceTimer = checkTimer;
        } catch (e) {
            callState.srBroken = true;
            appendCallSubtitle('ai', dscT('録音の初期化に失敗：{0}。入力欄を開きます～', (e && e.message ? e.message : e)));
            showCallInput();
        }
    }

    function startRecording() {
        if (!callState.stream || callState.recording) return;
        var options = {};
        if (typeof MediaRecorder !== 'undefined') {
            var mimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
            for (var i = 0; i < mimes.length; i++) {
                try {
                    if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(mimes[i])) {
                        options.mimeType = mimes[i];
                        break;
                    }
                } catch (e) {}
            }
        }
        try {
            callState.mediaRecorder = new MediaRecorder(callState.stream, options);
        } catch (e) {
            callState.mediaRecorder = new MediaRecorder(callState.stream);
        }
        callState.audioChunks = [];
        callState.mediaRecorder.ondataavailable = function (e) {
            if (e.data && e.data.size > 0) callState.audioChunks.push(e.data);
        };
        callState.mediaRecorder.onstop = function () {
            var mime = (callState.mediaRecorder && callState.mediaRecorder.mimeType) || 'audio/webm';
            var blob = new Blob(callState.audioChunks, { type: mime });
            callState.audioChunks = [];
            callState.recording = false;
            if (blob.size > 1000 && callState.hasSpoken && callState.active) {
                callSendAudio(blob);
            }
        };
        callState.mediaRecorder.start(200);
        callState.recording = true;
    }

    function stopRecording() {
        if (callState.mediaRecorder && callState.recording) {
            try { callState.mediaRecorder.stop(); } catch (e) {}
        }
    }

    function callSendAudio(blob) {
        if (!blob || blob.size < 1000) return;
        updateCallStatus('thinking');
        updateFishMood('listen');
        var form = new FormData();
        form.append('audio', blob, 'audio.webm');
        fetch('/api/ds-chat/stt', {
            method: 'POST',
            body: form
        }).then(function (res) {
            if (!res.ok) throw new Error('STT ' + res.status);
            return res.json();
        }).then(function (data) {
            var text = cleanCallText(data && data.text ? data.text : '');
            if (!text) { updateCallStatus('listening'); return; }
            text = t2s(text);
            callHandleFinalText(text);
        }).catch(function (e) {
            console.warn('[CALL] STT 失敗', e);
            appendCallSubtitle('ai', 'おっと、音声認識で少し問題が起きました。文字で送ってもらっても大丈夫ですよ～');
            updateCallStatus('listening');
            showCallInput();
        });
    }

    function cleanCallText(s) {
        if (!s) return '';
        s = String(s).replace(/\[[^\]]*\]/g, '').replace(/\([^)]*\)/g, '').replace(/（[^）]*）/g, '');
        s = s.replace(/output_[a-z_]*:[^\n]*/gi, '');
        s = s.replace(/\s+/g, ' ').trim();
        return s;
    }

    function showCallInput() {
        var bar = $('dscCallInputBar');
        if (bar) bar.style.display = 'flex';
    }

    function callSendTextInput() {
        var input = $('dscCallTextInput');
        if (!input) return;
        var text = t2s((input.value || '').trim());
        if (!text) return;
        input.value = '';
        callHandleFinalText(text);
    }

    function toggleCallMic() {
        callState.micOn = !callState.micOn;
        var btn = $('dscCallMicBtn');
        if (btn) btn.classList.toggle('off', !callState.micOn);
        if (callState.stream) {
            callState.stream.getAudioTracks().forEach(function (t) { t.enabled = callState.micOn; });
        }
        if (callState.micOn) {
            updateCallStatus('listening');
        } else {
            if (callState.recording) stopRecording();
            updateCallStatus('muted');
        }
        toast(callState.micOn ? '🎙️ マイクをオンにしました' : '🔇 マイクをミュートしました', 'info');
    }

    async function callHandleFinalText(text) {
        appendCallSubtitle('user', text);
        callState.thinking = true;
        callState.speaking = false;
        updateCallStatus('thinking');
        updateFishMood('listen');
        var full = '';
        try {
            full = await callSendAI(text);
        } catch (e) {
            if (!callState.active) return;
            appendCallSubtitle('ai', 'おっと、通話で少し問題が起きました：' + (e && e.message ? e.message : 'ネットワークエラー') + '。もう一度試してみてください～');
            updateCallStatus('listening');
            callState.thinking = false;
            return;
        }
        callState.thinking = false;
        if (!callState.active) return; // 通話終了後は読み上げません
        var nothingToSpeak = !full && callState.ttsQueue.length === 0 && !callState.ttsPlaying;
        if (nothingToSpeak) {
            updateCallStatus('listening');
            return;
        }
        // 生成しながら読み上げ：文ごとの TTS キューの再生完了を待つ
        try {
            await callWaitTTSQueue();
        } catch (e) {}
        callState.speaking = false;
        if (callState.active) {
            updateCallStatus('listening');
            updateFishMood('listen');
        }
    }

    function callSendAI(text) {
        return new Promise(function (resolve, reject) {
            callState.abortCtrl = new AbortController();
            callState.ttsPending = '';
            var payload = {
                sessionId: callState.sessionId,
                content: text,
                model: dscSendModelOf(),
                reasoningLevel: 8,
                reflectionRounds: 0,
                deepThink: false,
                webSearch: false,
                longTextMode: false,
                enableTools: false,
                stream: true,
                injectedPrompts: __dscJaOnlyMerge([CALL_STYLE_PROMPT])
            };
            fetch('/api/ds-chat/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: callState.abortCtrl.signal
            }).then(function (res) {
                if (!res.ok || !res.body) {
                    return res.json().catch(function () { return {}; }).then(function (d) {
                        reject(new Error(d.error || ('HTTP ' + res.status)));
                    });
                }
                var reader = res.body.getReader();
                var decoder = new TextDecoder('utf-8');
                var buffer = '';
                var currentEvent = '';
                var full = '';
                var aiTextEl = appendCallSubtitle('ai', '');

                function pump() {
                    if (!callState.active) {
                        try { reader.cancel(); } catch (e) {}
                        callFlushTTS(full);
                        resolve(full);
                        return;
                    }
                    reader.read().then(function (r) {
                        if (r.done) {
                            callFlushTTS(full);
                            resolve(full);
                            return;
                        }
                        buffer += decoder.decode(r.value, { stream: true });
                        var lines = buffer.split('\n');
                        buffer = lines.pop();
                        for (var i = 0; i < lines.length; i++) {
                            var line = lines[i];
                            if (line.startsWith('event: ')) {
                                currentEvent = line.slice(7).trim();
                            } else if (line.startsWith('data: ')) {
                                var raw = line.slice(6);
                                if (!raw) continue;
                                var obj;
                                try { obj = JSON.parse(raw); } catch (e) { continue; }
                                if (currentEvent === 'content') {
                                    var delta = obj.delta || '';
                                    full += delta;
                                    if (aiTextEl) aiTextEl.textContent = full;
                                    var box = $('dscCallSubtitles');
                                    if (box) box.scrollTop = box.scrollHeight;
                                } else if (currentEvent === 'error') {
                                    reject(new Error(obj.message || 'ストリームエラー'));
                                    return;
                                }
                            }
                        }
                        pump();
                    }).catch(function (e) { reject(e); });
                }
                pump();
            }).catch(function (e) {
                if (e && e.name === 'AbortError') { resolve(''); return; }
                reject(e);
            });
        });
    }

    // ★ bug3 修复：旧实现把整句交给 buildTTSBody 判一次语言，混排句只能用一个音色
    //   （"OK，我们开始吧" 里的中文会被英文音色读；"Hello 今天天气很好" 同理）。
    //   现在先按字符脚本边界切成有序语言段，逐段合成、逐段串行播放，
    //   段与段之间不重叠、不丢句、顺序不变。
    function callTTS(text) {
        var segs = splitTTSLangSegments(text);
        if (!segs.length) {
            segs = [{ lang: detectTTSLang(text), text: String(text == null ? '' : text) }];
        }
        var i = 0;
        function step() {
            if (!callState.active || i >= segs.length) return Promise.resolve();
            var seg = segs[i++];
            if (!seg || !/\S/.test(seg.text || '')) return step();
            return callTTSSegment(seg.text, seg.lang).then(step);
        }
        return step();
    }

    function callTTSSegment(text, lang) {
        return new Promise(function (resolve, reject) {
            fetch('/api/ds-chat/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(buildTTSBody(text, lang))
            }).then(function (res) {
                if (!res.ok) throw new Error('TTS 戻る ' + res.status);
                return res.blob();
            }).then(function (blob) {
                var url = URL.createObjectURL(blob);
                var audio = new Audio(url);
                callState.ttsAudio = audio;
                var done = false;
                function cleanup() {
                    if (done) return;
                    done = true;
                    try { URL.revokeObjectURL(url); } catch (e) {}
                    if (callState.ttsAudio === audio) callState.ttsAudio = null;
                }
                audio.onended = function () { cleanup(); resolve(); };
                audio.onpause = function () { cleanup(); resolve(); };
                audio.onerror = function () { cleanup(); reject(new Error('音声の再生に失敗')); };
                audio.play().catch(function (e) { cleanup(); reject(e); });
            }).catch(reject);
        });
    }

    // ★ リアルタイム通話の中核：AI のストリーミング出力を文単位で分割し、生成しながら合成・再生（パイプライン化で初文の遅延を大幅に削減）
    function callFeedTTS(delta) {
        if (!delta) return;
        callState.ttsPending += delta;
        var pend = callState.ttsPending;
        var out = [];
        var idx = 0;
        var segStart = 0;
        while (idx < pend.length) {
            var ch = pend.charAt(idx);
            if (ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?' || ch === '；' || ch === ';' || ch === '\n') {
                var seg = pend.slice(segStart, idx + 1);
                if (seg.length >= CALL_MIN_SENTENCE) {
                    out.push(seg.trim());
                    segStart = idx + 1;
                }
            }
            idx++;
        }
        callState.ttsPending = pend.slice(segStart);
        // フォールバック：AI が長く文末記号を書かない場合、読点／空白で強制的に分割し、初文の待ち時間が長くなるのを防ぐ
        if (callState.ttsPending.length >= CALL_MAX_SENTENCE) {
            var cut = -1;
            for (var k = CALL_MIN_SENTENCE; k < callState.ttsPending.length; k++) {
                var c2 = callState.ttsPending.charAt(k);
                if (c2 === '，' || c2 === ',' || c2 === '、' || c2 === ' ') {
                    cut = k;
                    break;
                }
            }
            if (cut > 0) {
                var head = callState.ttsPending.slice(0, cut + 1);
                callState.ttsPending = callState.ttsPending.slice(cut + 1);
                out.push(head.trim());
            }
        }
        for (var j = 0; j < out.length; j++) {
            callEnqueueTTS(out[j]);
        }
    }

    function callEnqueueTTS(text) {
        text = (text || '').trim();
        if (!text || !callState.active) return;
        callState.ttsQueue.push(text);
        callState.speaking = true;
        updateCallStatus('speaking');
        updateFishMood('talk');
        callDrainTTSQueue();
    }

    function callDrainTTSQueue() {
        if (callState.ttsPlaying) return;
        if (!callState.active) { callState.ttsQueue = []; return; }
        if (callState.ttsQueue.length === 0) return;
        callState.ttsPlaying = true;
        var text = callState.ttsQueue.shift();
        callTTS(text).then(function () {
            callState.ttsPlaying = false;
            callDrainTTSQueue();
        }).catch(function (e) {
            callState.ttsPlaying = false;
            console.warn('[CALL] TTS チャンク失敗', e);
            callDrainTTSQueue();
        });
    }

    function callFlushTTS(text) {
        text = (text || '').trim();
        if (text && callState.active) {
            callEnqueueTTS(text);
        }
        callState.ttsPending = '';
    }

    function callWaitTTSQueue() {
        return new Promise(function (resolve) {
            function check() {
                if (callState.active && (callState.ttsPlaying || callState.ttsQueue.length > 0)) {
                    setTimeout(check, 100);
                } else {
                    resolve();
                }
            }
            check();
        });
    }

    function stopCall() {
        if (!callState.active) return;
        callState.active = false;
        callState.listening = false;
        if (callState.abortCtrl) { try { callState.abortCtrl.abort(); } catch (e) {} callState.abortCtrl = null; }
        if (callState.silenceTimer) { clearInterval(callState.silenceTimer); callState.silenceTimer = null; }
        if (callState.recording) stopRecording();
        callState.mediaRecorder = null;
        if (callState.stream) {
            callState.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
            callState.stream = null;
        }
        if (callState.audioCtx) { try { callState.audioCtx.close(); } catch (e) {} callState.audioCtx = null; }
        callState.ttsQueue = [];
        callState.ttsPlaying = false;
        callState.ttsPending = '';
        if (callState.ttsAudio) { try { callState.ttsAudio.pause(); } catch (e) {} callState.ttsAudio = null; }
        var overlay = $('dscCallOverlay');
        if (overlay) overlay.classList.remove('show');
        callState.thinking = false;
        callState.speaking = false;
        callState.srBroken = false;
        unlockOrientation();
        try { if (document.fullscreenElement) { document.exitFullscreen().catch(function () {}); } } catch (e) {}
        toast('📵 通話を終了しました', 'info');
    }
    function applyAdvancedMode(enabled) {
        state.advancedMode = enabled;
        if (enabled) {
            state.reasoningLevel = state.advancedLevel || ADVANCED_DEFAULT_LEVEL;
        } else {
            state.reasoningLevel = state.deepThink ? FORCED_LEVEL : DEFAULT_LEVEL;
            state.tempLevel = state.reasoningLevel;
        }
        try { localStorage.setItem('dsc_advancedMode', enabled ? '1' : '0'); } catch (e) {}
        updateAdvancedUI();
        updateLevelUI(state.reasoningLevel);
    }

    function toggleAdvancedMode() {
        if (state.advancedMode) {
            simpleConfirm('上級モードをオフ',
                dscT('オフにすると推論レベルはデフォルト Lv.') + ' ' + (state.deepThink ? FORCED_LEVEL : DEFAULT_LEVEL)
            ).then(function (ok) {
                if (!ok) return;
                applyAdvancedMode(false);
                toast('🔒 ' + dscT('上級モードをオフ') + ' · ' + dscT('推論レベル Lv.') + ' ' + state.reasoningLevel, 'info');
            });
        } else {
            simpleConfirm('⚠️ 上級モードをオン',
                '上級モードでは推論レベル（Lv.1-999）を自由に設定できます。レベルは max_tokens と temperature に影響し、すべての対話はストリーミングのタイプライター出力になります。'
            ).then(function (ok) {
                if (!ok) return;
                applyAdvancedMode(true);
                toast('🔒 上級モードをオン · 推論レベル Lv.' + state.reasoningLevel, 'success');
            });
        }
    }

    function updateAdvancedUI() {
        var btn = $('dscAdvancedBtn');
        if (btn) {
            btn.classList.toggle('active', state.advancedMode);
            var ic = btn.querySelector('.ic');
            if (ic) ic.textContent = state.advancedMode ? '🔓' : '🔒';
        }
        var levelBtn = $('dscLevelBtn');
        if (levelBtn) levelBtn.style.display = state.advancedMode ? '' : 'none';
    }

    function ensureLongTextBtn() { return; }

    function toggleLongTextMode() {
        state.longTextMode = !state.longTextMode;
        try { localStorage.setItem('dsc_longTextMode', state.longTextMode ? '1' : '0'); } catch (e) {}
        updateLongTextUI();
        toast(state.longTextMode
            ? ('📚 超長文をオン（目標 ' + (state.longTextTargetChars / 10000).toFixed(0) + ' 万字）')
            : '📚 超長文をオフ', state.longTextMode ? 'success' : 'info');
    }

    function updateLongTextUI() {
        var btn = $('dscLongTextBtn');
        if (!btn) return;
        btn.classList.toggle('active', state.longTextMode);
        var ic = btn.querySelector('.ic');
        if (ic) ic.textContent = state.longTextMode ? '📖' : '📚';
    }

    function ensureNovelBtn() {
        if ($('dscNovelModeBtn')) return;
        var panel = $('dscToolsExtra');
        var refNode = $('dscLongTextBtn') || $('dscLevelBtn');
        var btn = document.createElement('button');
        btn.id = 'dscNovelModeBtn';
        btn.type = 'button';
        btn.className = 'dsc-novel-btn';
        btn.title = dscT('小説モード（最大 100 万字の小説を一括生成）');
        btn.innerHTML = '<span class="ic">📖</span>';
        if (panel) panel.appendChild(btn);
        else if (refNode && refNode.parentNode) refNode.parentNode.insertBefore(btn, refNode.nextSibling);
    }

    function openNovelDialog() {
        var overlay = $('dscNovelOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'dscNovelOverlay';
            overlay.className = 'dsc-novel-popup-overlay';
            overlay.innerHTML =
                '<div class="dsc-modal">' +
                '<div class="dsc-modal-title">' + dscT('📖 小説モード') + '</div>' +
                '<div class="dsc-modal-sub">' + dscT('完全な小説を一括生成 · 最大 100 万字/篇 · ストリーミング出力') + '</div>' +
                '<div class="dsc-novel-grid">' +
                '<div class="dsc-field"><label>' + dscT('テーマ') + '</label><input id="dscNovelTheme" placeholder="' + dscT('例：恋愛小説') + '"></div>' +
                '<div class="dsc-field"><label>' + dscT('タグ') + '</label><input id="dscNovelTags" placeholder="' + dscT('例：恋愛') + '"></div>' +
                '<div class="dsc-field"><label>' + dscT('分類') + '</label>' +
                '<div class="dsc-custom-select">' +
                '<button type="button" class="dsc-custom-select-btn" id="dscNovelGenreBtn">' +
                '<span class="dsc-custom-select-label" id="dscNovelGenreLabel">' + dscT('都市') + '</span>' +
                '<span class="dsc-custom-select-arrow">▾</span>' +
                '</button>' +
                '<div class="dsc-custom-select-menu" id="dscNovelGenreMenu">' +
                ['玄幻','仙侠','都市','歴史','SF','ミステリー','言情','恋愛','百合','少女','短編','微ホラー','グロ','成人向け','激情恋愛','その他','爽文','女子同士','二人称','愛の言葉','テック','コーパス','学園','チュートリアル','教育','美女','生活','大学','単独','異世界','アニメ','ホラー','ダーク','軍事','ゲーム','その他']
                    .map(function (v) {
                        return '<div class="dsc-custom-select-item' + (v === '都市' ? ' selected' : '') + '" data-value="' + v + '">' + dscT(v) + '</div>';
                    }).join('') +
                '</div></div></div>' +
                '<div class="dsc-field"><label>' + dscT('目標文字数') + '</label><input id="dscNovelChars" type="number" value="30000" min="5000" max="1000000" step="1000"></div>' +
                '<div class="dsc-field full"><label>' + dscT('ストーリー設定') + '</label><textarea id="dscNovelStory" rows="3" placeholder="' + dscT('物語の背景、主要人物、中心となる対立、望む結末などを詳しく記述') + '"></textarea></div>' +
                '</div>' +
                '<div class="dsc-modal-footer">' +
                '<button class="dsc-btn ghost" id="dscNovelCancel">' + dscT('キャンセル') + '</button>' +
                '<button class="dsc-btn primary" id="dscNovelStart">' + dscT('🚀 執筆を開始') + '</button>' +
                '</div></div>';
            document.body.appendChild(overlay);

            overlay.addEventListener('click', function (e) {
                if (e.target === overlay) overlay.classList.remove('open');
            });
            var cancelBtn = overlay.querySelector('#dscNovelCancel');
            if (cancelBtn) cancelBtn.addEventListener('click', function () { overlay.classList.remove('open'); });
            var startBtn = overlay.querySelector('#dscNovelStart');
            if (startBtn) startBtn.addEventListener('click', startNovelGeneration);

            var genreBtn = overlay.querySelector('#dscNovelGenreBtn');
            var genreMenu = overlay.querySelector('#dscNovelGenreMenu');
            var genreLabel = overlay.querySelector('#dscNovelGenreLabel');

            if (genreBtn && genreMenu && genreLabel) {
                genreBtn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    genreMenu.classList.toggle('open');
                });
                genreMenu.addEventListener('click', function (e) {
                    var item = e.target.closest('.dsc-custom-select-item');
                    if (!item) return;
                    e.stopPropagation();
                    genreMenu.querySelectorAll('.dsc-custom-select-item').forEach(function (el) { el.classList.remove('selected'); });
                    item.classList.add('selected');
                    genreLabel.textContent = dscT(item.dataset.value);
                    genreMenu.classList.remove('open');
                });
                document.addEventListener('click', function (e) {
                    if (!genreMenu.classList.contains('open')) return;
                    if (genreMenu.contains(e.target) || genreBtn.contains(e.target)) return;
                    genreMenu.classList.remove('open');
                });
            }
        }
        overlay.classList.add('open');
    }

    function ensureToolModeBtn() {
        if ($('dscToolModeBtn')) return;
        var panel = $('dscToolsExtra');
        var refNode = $('dscNovelModeBtn') || $('dscLongTextBtn') || $('dscLevelBtn');
        var btn = document.createElement('button');
        btn.id = 'dscToolModeBtn';
        btn.type = 'button';
        btn.className = 'dsc-switch-btn';
        btn.title = 'ツールモード：AI が自律的にツールを呼び出して複雑なタスクを遂行（最大 50 億ラウンド）';
        btn.innerHTML = '<span class="ic">🔧</span>';
        if (panel) panel.appendChild(btn);
        else if (refNode && refNode.parentNode) refNode.parentNode.insertBefore(btn, refNode.nextSibling);
    }

    // ★ 推理等级弹窗内「温度 / 最大输出 / 上下文窗口」明细的语言表
    //   每种语言只含本语言的措辞：技术参数名（max_tokens 等）按语言转写，
    //   数字单位 K 与 emoji 为通用符号；跟随 UI 语言，缺省中文。
    //   等级不再决定反思轮数：这里只描述采样温度与输出上限。
    var DSC_LEVEL_COPY = {
        zh: {
            title: '推理等级',
            sub: '等级只影响采样温度与输出上限，不决定反思轮数；温度范围 0.0–1.5，Lv.900–999 固定 0.0。',
            headForced: '🧠 Lv.{0} · 最大输出 = {1}（当前模型强制）',
            headFree: '🧠 Lv.{0} · 最大输出 ≈ {1}',
            ctxDynamic: '📚 上下文窗口 = {0}（动态：随用量按 32K 步进扩展，上限 {0}）',
            ctxStatic: '📚 上下文窗口 = {0}（强制固定）',
            stream: '流式输出',
            name1: '高温 · 发散', name2: '中高温', name3: '中低温', name4: '低温 · 稳定（Lv.900+ 零温度）',
            desc1: '采样温度 1.5–1.1，回答最发散', desc2: '采样温度约 1.1–0.7，兼顾发散与稳定',
            desc3: '采样温度约 0.7–0.2，输出更稳定', desc4: '采样温度约 0.2–0.0（Lv.900–999 固定 0.0）',
            noReflect: '🔁 反思轮数请在底部「多轮反思」按钮中单独设置',
            btnTitle: '推理等级'
        },
        ja: {
            title: '推論レベル',
            sub: 'レベルはサンプリング温度と出力上限だけに影響し、反省回数は決めません。温度範囲は 0.0–1.5、Lv.900–999 は 0.0 固定です。',
            headForced: '🧠 Lv.{0} · 最大出力 = {1}（現在のモデルで強制）',
            headFree: '🧠 Lv.{0} · 最大出力 ≈ {1}',
            ctxDynamic: '📚 コンテキストウィンドウ = {0}（動的：使用量に応じて 32K 刻みで拡張、上限 {0}）',
            ctxStatic: '📚 コンテキストウィンドウ = {0}（強制固定）',
            stream: 'ストリーミング出力',
            name1: '高温 · 発散', name2: 'やや高温', name3: 'やや低温', name4: '低温 · 安定（Lv.900+ ゼロ温度）',
            desc1: 'サンプリング温度 1.5–1.1、最も発散的', desc2: 'サンプリング温度 約1.1–0.7、発散と安定のバランス',
            desc3: 'サンプリング温度 約0.7–0.2、より安定', desc4: 'サンプリング温度 約0.2–0.0（Lv.900–999 は 0.0 固定）',
            noReflect: '🔁 反省回数は下部の「多重ラウンド反省」ボタンで別途設定します',
            btnTitle: '推論レベル'
        },
        en: {
            title: 'Reasoning level',
            sub: 'The level only affects sampling temperature and output cap; it never decides reflection rounds. Temperature range 0.0–1.5; Lv.900–999 is fixed at 0.0.',
            headForced: '🧠 Lv.{0} · max output = {1} (forced for the current model)',
            headFree: '🧠 Lv.{0} · max output ≈ {1}',
            ctxDynamic: '📚 Context window = {0} (dynamic: grows in 32K steps with usage, cap {0})',
            ctxStatic: '📚 Context window = {0} (forced and fixed)',
            stream: 'streaming output',
            name1: 'Hot · divergent', name2: 'Warm', name3: 'Cool', name4: 'Cold · stable (Lv.900+ zero temperature)',
            desc1: 'Sampling temperature 1.5–1.1, most divergent', desc2: 'Sampling temperature ≈ 1.1–0.7, balanced',
            desc3: 'Sampling temperature ≈ 0.7–0.2, more stable', desc4: 'Sampling temperature ≈ 0.2–0.0 (Lv.900–999 fixed at 0.0)',
            noReflect: '🔁 Set reflection rounds separately with the “Multi-round reflection” button below',
            btnTitle: 'Reasoning level'
        },
        ko: {
            title: '추론 레벨',
            sub: '레벨은 샘플링 온도와 출력 상한에만 영향을 주며, 성찰 횟수를 결정하지 않습니다. 온도 범위 0.0–1.5, Lv.900–999는 0.0 고정입니다.',
            headForced: '🧠 Lv.{0} · 최대 출력 = {1} (현재 모델 강제)',
            headFree: '🧠 Lv.{0} · 최대 출력 ≈ {1}',
            ctxDynamic: '📚 컨텍스트 윈도우 = {0} (동적: 사용량에 따라 32K 단위로 확장, 상한 {0})',
            ctxStatic: '📚 컨텍스트 윈도우 = {0} (강제 고정)',
            stream: '스트리밍 출력',
            name1: '고온 · 발산', name2: '약간 고온', name3: '약간 저온', name4: '저온 · 안정 (Lv.900+ 제로 온도)',
            desc1: '샘플링 온도 1.5–1.1, 가장 발산적', desc2: '샘플링 온도 약 1.1–0.7, 균형',
            desc3: '샘플링 온도 약 0.7–0.2, 더 안정적', desc4: '샘플링 온도 약 0.2–0.0 (Lv.900–999는 0.0 고정)',
            noReflect: '🔁 성찰 횟수는 아래 「다중 라운드 성찰」 버튼에서 따로 설정하세요',
            btnTitle: '추론 레벨'
        },
        ru: {
            title: 'Уровень рассуждений',
            sub: 'Уровень влияет только на температуру сэмплинга и лимит вывода, но не определяет число раундов рефлексии. Диапазон 0.0–1.5; Lv.900–999 фиксируется на 0.0.',
            headForced: '🧠 Lv.{0} · максимум вывода = {1} (принудительно для текущей модели)',
            headFree: '🧠 Lv.{0} · максимум вывода ≈ {1}',
            ctxDynamic: '📚 Контекстное окно = {0} (динамическое: растёт шагами по 32K, предел {0})',
            ctxStatic: '📚 Контекстное окно = {0} (принудительно зафиксировано)',
            stream: 'потоковый вывод',
            name1: 'Высокая температура · вариативность', name2: 'Теплее', name3: 'Прохладнее', name4: 'Низкая температура · стабильность (Lv.900+ нулевая температура)',
            desc1: 'Температура 1.5–1.1, максимальная вариативность', desc2: 'Температура ≈ 1.1–0.7, баланс',
            desc3: 'Температура ≈ 0.7–0.2, стабильнее', desc4: 'Температура ≈ 0.2–0.0 (Lv.900–999 фиксировано 0.0)',
            noReflect: '🔁 Число раундов рефлексии задаётся отдельно кнопкой «Многораундовая рефлексия» ниже',
            btnTitle: 'Уровень рассуждений'
        },
        fr: {
            title: 'Niveau de raisonnement',
            sub: 'Le niveau n’affecte que la température d’échantillonnage et la limite de sortie ; il ne détermine jamais le nombre de réflexions. Plage 0.0–1.5 ; Lv.900–999 fixé à 0.0.',
            headForced: '🧠 Lv.{0} · sortie maximale = {1} (forcée pour le modèle courant)',
            headFree: '🧠 Lv.{0} · sortie maximale ≈ {1}',
            ctxDynamic: '📚 Fenêtre de contexte = {0} (dynamique : +32K par paliers selon l’usage, plafond {0})',
            ctxStatic: '📚 Fenêtre de contexte = {0} (forcée et fixe)',
            stream: 'sortie en flux',
            name1: 'Chaud · divergent', name2: 'Assez chaud', name3: 'Assez froid', name4: 'Froid · stable (Lv.900+ température nulle)',
            desc1: 'Température 1.5–1.1, la plus divergente', desc2: 'Température ≈ 1.1–0.7, équilibré',
            desc3: 'Température ≈ 0.7–0.2, plus stable', desc4: 'Température ≈ 0.2–0.0 (Lv.900–999 fixé à 0.0)',
            noReflect: '🔁 Le nombre de réflexions se règle séparément via le bouton « Réflexion multi-tours » ci-dessous',
            btnTitle: 'Niveau de raisonnement'
        }
    };
    function dscLevelCopy() {
        var lang = 'zh';
        try { lang = String((window.I18N && I18N.getLang && I18N.getLang()) || 'zh').slice(0, 2); } catch (e) { lang = 'zh'; }
        return DSC_LEVEL_COPY[lang] || DSC_LEVEL_COPY.zh;
    }
    // 极简 {n} 占位替换（同一占位可在模板中重复出现）
    function dscLevelFmt(tpl) {
        var args = Array.prototype.slice.call(arguments, 1);
        return String(tpl == null ? '' : tpl).replace(/\{(\d+)\}/g, function (m, i) {
            return args[i] == null ? m : args[i];
        });
    }

    function levelDetail(level) {
        var c = dscLevelCopy();
        if (level <= 250) return { name: c.name1, desc: c.desc1 };
        if (level <= 500) return { name: c.name2, desc: c.desc2 };
        if (level <= 750) return { name: c.name3, desc: c.desc3 };
        return { name: c.name4, desc: c.desc4 };
    }
    function levelTokens(level) {
        // ★ 模型上限优先：命中特例模型时，最终 max_tokens 取「档位」与「模型上限」的较小值
        var lim = dscForcedLimitOfCurrentModel();
        if (lim && lim.maxOutput > 0) return lim.maxOutput;
        var l = dscClampLevel(level);
        var maxTok = 8192 + (l - 1) * (120000 - 8192) / (LEVEL_MAX - 1);
        return Math.round(maxTok);
    }

    function updateLevelUI(level) {
        var num = $('dscLevelNum');
        var tag = $('dscLevelTag');
        var info = $('dscLevelInfo');
        var d = levelDetail(level);
        var c = dscLevelCopy();
        if (num) num.textContent = level;
        if (tag) tag.textContent = String(level);
        // 标题/副标题跟随 UI 语言，明确「等级不决定反思轮数」。
        var titleEl = $('dscLevelTitle');
        if (titleEl) titleEl.textContent = '🧩 ' + c.title;
        var subEl = $('dscLevelSub');
        if (subEl) subEl.textContent = c.sub;
        var labelMin = $('dscLevelLabelMin');
        var labelMid = $('dscLevelLabelMid');
        var labelMax = $('dscLevelLabelMax');
        if (labelMin) labelMin.textContent = '1 · ' + c.name1;
        if (labelMid) labelMid.textContent = '500 · ' + levelDetail(500).name;
        if (labelMax) labelMax.textContent = LEVEL_MAX + ' · ' + c.name4;
        if (info) {
            var tok = levelTokens(level);
            var lim = dscForcedLimitOfCurrentModel();
            var tokHtml = '<span class="hl">' + tok.toLocaleString() + '</span>';
            var head = '<div style="margin-bottom:4px;">' +
                dscLevelFmt(lim ? c.headForced : c.headFree, level, tokHtml) + '</div>';
            var ctxLine = '';
            if (lim) {
                var ctxHtml = '<span class="hl">' + dscTokenLabel(lim.context) + '</span>';
                ctxLine = '<div style="margin-bottom:4px;">' +
                    dscLevelFmt(c.ctxStatic, ctxHtml) + '</div>';
            }
            info.innerHTML = head + ctxLine +
                '<div style="font-size:0.7rem;opacity:0.75;">' + d.desc + ' · ' + c.stream + '</div>' +
                '<div style="margin-top:4px;font-size:0.7rem;opacity:0.8;color:#0f766e;">' + c.noReflect + '</div>';
        }
        var btn = $('dscLevelBtn');
        if (btn) {
            btn.classList.toggle('active', level > 1);
            btn.title = c.btnTitle + ' Lv.' + level;
            var ic = btn.querySelector('.ic');
            if (ic) ic.style.display = 'none';
            var txtSpan = btn.querySelector('.lvl-num');
            if (!txtSpan) {
                txtSpan = document.createElement('span');
                txtSpan.className = 'lvl-num';
                btn.appendChild(txtSpan);
            }
            txtSpan.textContent = String(level);
        }
        // 等级与反思完全解耦：刷新等级时同步刷新反思按钮的轮数/状态。
        if (typeof updateReflectUI === 'function') updateReflectUI();
    }

    function openLevelDialog() {
        var overlay = $('dscLevelOverlay'), range = $('dscLevelRange');
        if (!overlay) return;
        // ★ 推理等级默认 Lv.999，允许在 1-999 之间真实拖动并持久化；与反思轮数无关。
        var current = dscClampLevel(state.reasoningLevel || DEFAULT_LEVEL);
        state.tempLevel = current;
        if (range) {
            try { range.max = String(LEVEL_MAX); } catch (eMax) {}
            try { range.disabled = false; } catch (eDis) {}
            range.value = String(current);
        }
        var notice = $('dscLevelNotice');
        if (notice) {
            var lim = dscForcedLimitOfCurrentModel();
            notice.textContent = dscForcedLimitText(lim);
            notice.style.display = '';
        }
        updateLevelUI(current);
        overlay.classList.add('open');
    }
    function closeLevelDialog() {
        var overlay = $('dscLevelOverlay');
        if (overlay) overlay.classList.remove('open');
    }
    function saveLevelDialog() {
        // ★ 拖动后的等级真实保存：只影响采样温度与初始输出上限，绝不改变反思轮数。
        var lv = dscClampLevel(state.tempLevel || state.reasoningLevel || DEFAULT_LEVEL);
        state.reasoningLevel = lv;
        state.advancedLevel = lv;
        state.tempLevel = lv;
        if (!state.advancedMode) {
            state.advancedMode = true;
            try { localStorage.setItem('dsc_advancedMode', '1'); } catch (e) {}
        }
        try { localStorage.setItem('dsc_reasoningLevel', String(lv)); } catch (e) {}
        try { localStorage.setItem('dsc_advancedLevel', String(lv)); } catch (e) {}
        updateAdvancedUI();
        updateLevelUI(lv);
        closeLevelDialog();
        toast('✅ ' + dscT('推論レベル Lv.') + ' ' + lv, 'success');
    }

    // ================= 多轮反思（独立开关，1–10 轮，与推理等级完全解耦） =================
    var DSC_REFLECT_COPY = {
        zh: {
            title: '多轮反思', sub: '关闭时，推理等级 1–999 都直接回答；开启后才会执行多轮自我反思。',
            stateOn: '已开启', stateOff: '已关闭', tagOn: '{0} 轮', tagOff: '关闭',
            roundsLabel: '反思轮数（1–10）', rangeMin: '1 · 1 轮', rangeMax: '10 · 10 轮',
            infoOff: '当前：关闭 · 模型只直接回答一次',
            infoOn: '当前：开启 {0} 轮反思 · 共 {1} 次模型请求',
            note: '1 轮反思 = 初稿 + 1 次复查；10 轮反思 = 共 11 次请求。耗时与费用会成倍增加。',
            save: '保存', cancel: '取消',
            toastOff: '已关闭多轮反思：推理等级不再影响回答轮数',
            toastOn: '⚠️ 已开启多轮反思：{0} 轮（共 {1} 次模型请求）',
            warnTitle: '⚠️ 强提醒：多轮反思即将开启',
            warnBody: '开启后，模型会先给出初稿，再执行 {0} 轮自我反思，共 {1} 次模型请求。耗时和费用会显著增加，请确认确实需要。',
            warnOk: '我已知晓，开启', warnCancel: '取消',
            toolNote: '工具模式开启时不会执行多轮反思。',
            btnOff: '多轮反思：已关闭', btnOn: '多轮反思：已开启 {0} 轮'
        },
        ja: {
            title: '多重ラウンド反省', sub: 'オフのとき、推論レベル 1〜999 はすべて直接回答します。オンにした場合のみ多重反省を実行します。',
            stateOn: 'オン', stateOff: 'オフ', tagOn: '{0} 回', tagOff: 'オフ',
            roundsLabel: '反省回数（1〜10）', rangeMin: '1 · 1 回', rangeMax: '10 · 10 回',
            infoOff: '現在：オフ · モデルは一度だけ直接回答します',
            infoOn: '現在：オン · {0} 回の反省 · 合計 {1} 回のモデルリクエスト',
            note: '1 回の反省 = 初稿 + 1 回の見直し。10 回 = 合計 11 回のリクエスト。時間と費用は大幅に増えます。',
            save: '保存', cancel: 'キャンセル',
            toastOff: '多重反省をオフにしました：推論レベルは回答の回数に影響しません',
            toastOn: '⚠️ 多重反省をオンにしました：{0} 回（合計 {1} 回のリクエスト）',
            warnTitle: '⚠️ 強い警告：多重反省をオンにします',
            warnBody: 'オンにすると、モデルは初稿を出した後に {0} 回の自己反省を実行し、合計 {1} 回のリクエストになります。時間と費用が大幅に増えるため、本当に必要か確認してください。',
            warnOk: '理解しました。オンにする', warnCancel: 'キャンセル',
            toolNote: 'ツールモード中は多重反省を実行しません。',
            btnOff: '多重反省：オフ', btnOn: '多重反省：オン（{0} 回）'
        },
        en: {
            title: 'Multi-round reflection', sub: 'When off, reasoning levels 1–999 all answer directly. Only when on does the model run multiple reflection rounds.',
            stateOn: 'On', stateOff: 'Off', tagOn: '{0} rounds', tagOff: 'Off',
            roundsLabel: 'Reflection rounds (1–10)', rangeMin: '1 · 1 round', rangeMax: '10 · 10 rounds',
            infoOff: 'Current: off · the model answers directly once',
            infoOn: 'Current: on · {0} reflection rounds · {1} model requests in total',
            note: '1 reflection = draft + 1 review; 10 rounds = 11 requests in total. Time and cost grow sharply.',
            save: 'Save', cancel: 'Cancel',
            toastOff: 'Multi-round reflection off: reasoning level no longer affects answer rounds',
            toastOn: '⚠️ Multi-round reflection on: {0} rounds ({1} model requests)',
            warnTitle: '⚠️ Strong warning: multi-round reflection',
            warnBody: 'The model will produce a draft, then run {0} self-reflection rounds — {1} model requests in total. Time and cost will increase significantly. Please confirm you really need this.',
            warnOk: 'I understand, enable it', warnCancel: 'Cancel',
            toolNote: 'Tool mode never runs multi-round reflection.',
            btnOff: 'Reflection: off', btnOn: 'Reflection: on ({0} rounds)'
        },
        ko: {
            title: '다중 라운드 성찰', sub: '끄면 추론 레벨 1–999는 모두 바로 답변합니다. 켤 때만 여러 차례 자기 성찰을 수행합니다.',
            stateOn: '켜짐', stateOff: '꺼짐', tagOn: '{0}회', tagOff: '꺼짐',
            roundsLabel: '성찰 횟수(1–10)', rangeMin: '1 · 1회', rangeMax: '10 · 10회',
            infoOff: '현재: 꺼짐 · 모델이 한 번만 직접 답변합니다',
            infoOn: '현재: 켜짐 · {0}회 성찰 · 총 {1}회 모델 요청',
            note: '1회 성찰 = 초안 + 1회 검토, 10회 = 총 11회 요청. 시간과 비용이 크게 늘어납니다.',
            save: '저장', cancel: '취소',
            toastOff: '다중 라운드 성찰을 껐습니다: 추론 레벨은 답변 횟수에 영향을 주지 않습니다',
            toastOn: '⚠️ 다중 라운드 성찰을 켰습니다: {0}회(총 {1}회 요청)',
            warnTitle: '⚠️ 강한 경고: 다중 라운드 성찰',
            warnBody: '켜면 모델이 초안을 만든 뒤 {0}회의 자기 성찰을 수행하여 총 {1}회 요청합니다. 시간과 비용이 크게 증가하니 정말 필요한지 확인하세요.',
            warnOk: '이해했습니다, 켜기', warnCancel: '취소',
            toolNote: '도구 모드에서는 다중 라운드 성찰을 실행하지 않습니다.',
            btnOff: '다중 성찰: 꺼짐', btnOn: '다중 성찰: 켜짐({0}회)'
        },
        ru: {
            title: 'Многораундовая рефлексия', sub: 'Когда выключено, уровни рассуждений 1–999 отвечают сразу. Многораундовая рефлексия включается только вручную.',
            stateOn: 'Вкл', stateOff: 'Выкл', tagOn: '{0} раунд(ов)', tagOff: 'Выкл',
            roundsLabel: 'Раунды рефлексии (1–10)', rangeMin: '1 · 1 раунд', rangeMax: '10 · 10 раундов',
            infoOff: 'Сейчас: выкл · модель отвечает сразу один раз',
            infoOn: 'Сейчас: вкл · {0} раундов рефлексии · всего {1} запросов к модели',
            note: '1 раунд = черновик + 1 проверка; 10 раундов = 11 запросов. Время и стоимость растут.',
            save: 'Сохранить', cancel: 'Отмена',
            toastOff: 'Многораундовая рефлексия выключена: уровень больше не влияет на число ответов',
            toastOn: '⚠️ Многораундовая рефлексия включена: {0} раундов ({1} запросов)',
            warnTitle: '⚠️ Важное предупреждение',
            warnBody: 'Модель сначала создаст черновик, затем выполнит {0} раундов саморефлексии — всего {1} запросов. Время и стоимость заметно возрастут. Подтвердите необходимость.',
            warnOk: 'Понятно, включить', warnCancel: 'Отмена',
            toolNote: 'В режиме инструментов многораундовая рефлексия не выполняется.',
            btnOff: 'Рефлексия: выкл', btnOn: 'Рефлексия: вкл ({0} раундов)'
        },
        fr: {
            title: 'Réflexion multi-tours', sub: 'Désactivée, les niveaux de raisonnement 1–999 répondent directement. Activée, le modèle exécute plusieurs tours de réflexion.',
            stateOn: 'Activée', stateOff: 'Désactivée', tagOn: '{0} tours', tagOff: 'Désactivée',
            roundsLabel: 'Tours de réflexion (1–10)', rangeMin: '1 · 1 tour', rangeMax: '10 · 10 tours',
            infoOff: 'Actuel : désactivée · le modèle répond directement une fois',
            infoOn: 'Actuel : activée · {0} tours de réflexion · {1} requêtes au total',
            note: '1 tour = brouillon + 1 relecture ; 10 tours = 11 requêtes. Temps et coût augmentent fortement.',
            save: 'Enregistrer', cancel: 'Annuler',
            toastOff: 'Réflexion multi-tours désactivée : le niveau ne détermine plus le nombre de réponses',
            toastOn: '⚠️ Réflexion multi-tours activée : {0} tours ({1} requêtes)',
            warnTitle: '⚠️ Avertissement important',
            warnBody: 'Le modèle produira un brouillon puis {0} tours d’auto-réflexion — {1} requêtes au total. Le temps et le coût augmenteront nettement. Confirmez le besoin.',
            warnOk: 'J’ai compris, activer', warnCancel: 'Annuler',
            toolNote: 'Le mode outil n’exécute jamais de réflexion multi-tours.',
            btnOff: 'Réflexion : désactivée', btnOn: 'Réflexion : activée ({0} tours)'
        }
    };
    function dscReflectCopy() {
        var lang = 'zh';
        try { lang = String((window.I18N && I18N.getLang && I18N.getLang()) || 'zh').slice(0, 2); } catch (e) { lang = 'zh'; }
        return DSC_REFLECT_COPY[lang] || DSC_REFLECT_COPY.zh;
    }
    function reflectionRoundsValue() {
        var n = parseInt(state.reflectionRounds, 10);
        if (isNaN(n) || n < 0) n = 0;
        if (n > 10) n = 10;
        return n;
    }
    function updateReflectUI() {
        var n = reflectionRoundsValue();
        var c = dscReflectCopy();
        var btn = $('dscReflectBtn');
        var num = $('dscReflectBtnNum');
        if (num) num.textContent = n > 0 ? String(n) : '↻';
        if (btn) {
            btn.classList.toggle('active', n > 0);
            btn.title = n > 0 ? dscLevelFmt(c.btnOn, n) : c.btnOff;
            btn.setAttribute('aria-label', btn.title);
            btn.setAttribute('data-rounds', String(n));
        }
    }
    function persistReflection(n) {
        var v = parseInt(n, 10);
        if (isNaN(v) || v < 0) v = 0;
        if (v > 10) v = 10;
        state.reflectionRounds = v;
        try { localStorage.setItem('dsc_reflection_rounds', String(v)); } catch (e) {}
        updateReflectUI();
    }
    function closeReflectDialog() {
        var ov = $('dscReflectOverlay');
        if (ov) ov.remove();
    }
    function showReflectWarning(n, onOk) {
        var c = dscReflectCopy();
        var ov = document.createElement('div');
        ov.className = 'dsc-modal-overlay dsc-warn-overlay';
        ov.id = 'dscReflectWarn';
        ov.innerHTML = '<div class="dsc-modal dsc-reflect-warn" role="alertdialog" aria-modal="true">' +
            '<div class="dsc-modal-title">' + c.warnTitle + '</div>' +
            '<div class="dsc-modal-sub" style="line-height:1.6;">' + dscLevelFmt(c.warnBody, n, n + 1) + '</div>' +
            '<div class="dsc-modal-footer">' +
            '<button type="button" class="dsc-btn ghost" id="dscReflectWarnCancel"></button>' +
            '<button type="button" class="dsc-btn primary" id="dscReflectWarnOk"></button>' +
            '</div></div>';
        document.body.appendChild(ov);
        $('dscReflectWarnCancel').textContent = c.warnCancel;
        $('dscReflectWarnOk').textContent = c.warnOk;
        function done() { ov.remove(); }
        $('dscReflectWarnCancel').onclick = done;
        $('dscReflectWarnOk').onclick = function () { done(); if (typeof onOk === 'function') onOk(); };
        ov.addEventListener('click', function (e) { if (e.target === ov) done(); });
        requestAnimationFrame(function () { ov.classList.add('open'); });
    }
    function openReflectDialog() {
        var c = dscReflectCopy();
        closeReflectDialog();
        var enabled = reflectionRoundsValue() > 0;
        var tempOn = enabled;
        var tempRounds = enabled ? reflectionRoundsValue() : 1;
        var ov = document.createElement('div');
        ov.className = 'dsc-modal-overlay';
        ov.id = 'dscReflectOverlay';
        ov.innerHTML = '<div class="dsc-modal dsc-reflect-modal" role="dialog" aria-modal="true">' +
            '<div class="dsc-modal-title">🔁 ' + c.title + '</div>' +
            '<div class="dsc-modal-sub" style="line-height:1.6;">' + c.sub + '</div>' +
            '<div class="dsc-reflect-row">' +
            '<div class="dsc-reflect-row-label"><strong>' + c.title + '</strong><span id="dscReflectState"></span></div>' +
            '<button type="button" class="dsc-reflect-switch" id="dscReflectToggle" aria-label="' + c.title + '"></button>' +
            '</div>' +
            '<div class="dsc-level-display"><div class="dsc-level-num" id="dscReflectNum">0</div><div class="dsc-level-tag" id="dscReflectTag"></div></div>' +
            '<div class="dsc-level-slider-block"><div class="dsc-level-slider-head"><span>' + c.roundsLabel + '</span><span id="dscReflectRangeVal"></span></div>' +
            '<input class="dsc-level-range" id="dscReflectRange" type="range" min="1" max="10" step="1" value="1">' +
            '<div class="dsc-level-labels"><span>' + c.rangeMin + '</span><span>' + c.rangeMax + '</span></div></div>' +
            '<div class="dsc-level-info" id="dscReflectInfo"></div>' +
            '<div class="dsc-modal-footer">' +
            '<button type="button" class="dsc-btn ghost" id="dscReflectCancel"></button>' +
            '<button type="button" class="dsc-btn primary" id="dscReflectSave"></button>' +
            '</div></div>';
        document.body.appendChild(ov);
        $('dscReflectCancel').textContent = c.cancel;
        $('dscReflectSave').textContent = c.save;
        var toggle = $('dscReflectToggle');
        var range = $('dscReflectRange');
        var num = $('dscReflectNum');
        var tag = $('dscReflectTag');
        var stateEl = $('dscReflectState');
        var rangeVal = $('dscReflectRangeVal');
        var info = $('dscReflectInfo');
        function render() {
            if (range) {
                range.disabled = !tempOn;
                range.value = String(tempRounds);
            }
            if (toggle) {
                toggle.classList.toggle('on', tempOn);
                toggle.setAttribute('aria-checked', tempOn ? 'true' : 'false');
                toggle.textContent = tempOn ? c.stateOn : c.stateOff;
            }
            if (stateEl) stateEl.textContent = tempOn ? c.stateOn : c.stateOff;
            if (num) num.textContent = tempOn ? String(tempRounds) : '0';
            if (tag) tag.textContent = tempOn ? dscLevelFmt(c.tagOn, tempRounds) : c.tagOff;
            if (rangeVal) rangeVal.textContent = tempOn ? dscLevelFmt(c.tagOn, tempRounds) : c.tagOff;
            if (info) {
                info.textContent = '';
                var main = document.createElement('div');
                main.textContent = tempOn ? dscLevelFmt(c.infoOn, tempRounds, tempRounds + 1) : c.infoOff;
                var note = document.createElement('div');
                note.style.cssText = 'margin-top:4px;font-size:0.7rem;opacity:0.78;line-height:1.5;';
                note.textContent = c.note + (state.enableTools ? ' ' + c.toolNote : '');
                info.appendChild(main);
                info.appendChild(note);
            }
        }
        toggle.onclick = function () { tempOn = !tempOn; render(); };
        range.oninput = function () { tempRounds = parseInt(range.value, 10) || 1; render(); };
        $('dscReflectCancel').onclick = closeReflectDialog;
        $('dscReflectSave').onclick = function () {
            if (!tempOn) {
                persistReflection(0);
                closeReflectDialog();
                toast(c.toastOff);
                return;
            }
            showReflectWarning(tempRounds, function () {
                persistReflection(tempRounds);
                closeReflectDialog();
                toast(dscLevelFmt(c.toastOn, tempRounds, tempRounds + 1), 'success');
            });
        };
        ov.addEventListener('click', function (e) { if (e.target === ov) closeReflectDialog(); });
        render();
        requestAnimationFrame(function () { ov.classList.add('open'); });
    }

    async function openSettings() {
        try {
            var res = await fetch('/api/ds-chat/config');
            var data = await res.json();
            var ak = $('dscApiKeyInput'), ms = $('dscModelSelect'),
                ik = $('dscImgKeyInput'), st = $('dscApiStatus');
            if (ak) { ak.value = ''; ak.placeholder = data.hasKey ? dscT('保存済み。空欄なら変更しません') : 'sk-...'; }
            if (ms || $('dscRelayModelSelect')) {
                var wantModel = data.model || 'deepseek-flash';
                applyModelToSelects(wantModel);
                // ★【修复】打开设置只回显后端保存的 DeepSeek 配置，绝不覆盖当前维度的模型。
                //   原实现无条件执行 state.currentModel = wantModel：在豆包（db）/
                //   中转站（st）维度下打开设置也会把当前模型改成 DeepSeek 模型，
                //   随后保存时就被判定成「跨维度」→ 播放维度切换动画并拉回 ds 维度。
                var __openDim = 'ds';
                try { __openDim = (window.dscDimOn ? window.dscDimOn() : 'ds'); } catch (eDim) { __openDim = 'ds'; }
                var __wantDim = 'ds';
                try { __wantDim = (window.dscDimForModel ? window.dscDimForModel(wantModel) : 'ds'); } catch (eDim2) { __wantDim = 'ds'; }
                // ★【修复 v3】只有「配置模型所属维度 == 当前维度」才同步当前模型。
                //   旧条件里的 `__openDim === 'ds'` 会让 ds 维度下打开设置就被写入一个中转站（st）模型，
                //   随后保存时被判定为跨维度 → 播全屏动画并切进 st 维度。
                if (__wantDim === __openDim) state.currentModel = wantModel;
            }
            if (ik) { ik.value = ''; ik.placeholder = data.hasImgKey ? dscT('保存済み。空欄なら変更しません') : dscT('（任意）'); }
            if (st) {
                // ★ 渠道必须写明：状态条常驻在弹窗顶部，不随标签切换，
                //   旧文案「当前模型：xxx」在「豆包」标签页下会被误读成豆包模型。
                st.textContent = data.hasKey
                    ? dscLevelFmt(dscT('✅ DeepSeek API Key 設定済み · DeepSeek モデル：{0}'),
                                  data.model || 'deepseek-flash')
                    : dscT('⚠️ DeepSeek API Key 未設定');
                st.setAttribute('data-ds-only', '1');
                st.className = 'dsc-status ' + (data.hasKey ? 'ok' : '');
            }
            // ★ 停用整改：relay 配置接口已停用，不再请求；中转站相关控件一律禁用并提示。
            try {
                var __relayIds = ['dscRelayApiKeyInput', 'dscRelayBaseUrlInput',
                    'dscRelayStreamInput', 'dscRelayModelSelect', 'dscModelAddBtn',
                    'dscModelNewInput', 'dscModelNewOk', 'dscModelNewCancel'];
                for (var __ri = 0; __ri < __relayIds.length; __ri++) {
                    var __rel = $(__relayIds[__ri]);
                    if (__rel) {
                        try { __rel.disabled = true; } catch (eD) {}
                        try { __rel.setAttribute('aria-disabled', 'true'); } catch (eA) {}
                    }
                }
                var __rbu0 = $('dscRelayBaseUrlInput');
                if (__rbu0) { __rbu0.value = ''; __rbu0.placeholder = dscT('⛔ このチャネルは停止しました'); }
                // ★ 完整停用原因不能塞进 placeholder：单行输入框不换行，长文案必被截断。
                //   改为写入输入框下方的说明行，可自动换行、完整显示。
                var __rdn0 = $('dscRelayDisabledNote');
                if (__rdn0) { __rdn0.textContent = window.dscRelayDisabledText ? window.dscRelayDisabledText() : (window.DSC_RELAY_DISABLED_MSG || ''); }
                var __rak0 = $('dscRelayApiKeyInput');
                if (__rak0) { __rak0.value = ''; __rak0.placeholder = dscT('⛔ このチャネルは停止しました'); }
            } catch (e2) {}
        } catch (e) {
            var st2 = $('dscApiStatus');
            if (st2) { st2.textContent = dscT('設定の読み込みに失敗'); st2.className = 'dsc-status err'; }
        }
        var overlay = $('dscSettingsOverlay');
        if (overlay) overlay.classList.add('open');
    }
    function closeSettings() {
        var o = $('dscSettingsOverlay');
        if (o) o.classList.remove('open');
    }
    async function saveSettings() {
        // ★ 保存按钮即时反馈 + 防重复提交：
        //   旧实现点击后没有任何反馈，网络稍慢就像“卡死”；
        //   Android 上遮罩 blur 还会在关闭时整屏重绘一次。
        //   这里先锁定按钮并给出“保存中…”，真正请求完成后再恢复。
        var __saveBtn = $('dscSettingsSave');
        if (__saveBtn && __saveBtn.getAttribute('data-saving') === '1') return;
        function __restoreSaveBtn() {
            if (!__saveBtn) return;
            __saveBtn.removeAttribute('data-saving');
            __saveBtn.disabled = false;
            __saveBtn.textContent = dscT('設定を保存');
        }
        if (__saveBtn) {
            __saveBtn.setAttribute('data-saving', '1');
            __saveBtn.disabled = true;
            __saveBtn.textContent = dscT('保存中…');
        }
        var apiKey = $('dscApiKeyInput') ? $('dscApiKeyInput').value.trim() : '';
        // ★【修复 v3 · 根因】保存设置绝不允许改变维度。
        //   旧实现无条件优先取 dscRelayModelSelect 的值：设置面板一旦回显了中转站模型，
        //   用户在 DeepSeek 维度点「保存设置」就把中转站模型当作当前模型写下去，
        //   随后被判定为跨维度 → 播放全屏维度切换动画 + 被拽进 st 维度。
        //   现在：先确定当前维度，只从候选里挑「属于当前维度」的模型。
        var __saveDim = 'ds';
        try { __saveDim = (window.dscDimOn ? window.dscDimOn() : 'ds'); } catch (eDim0) { __saveDim = 'ds'; }
        var __dimOf = function (m) {
            try { return window.dscDimForModel ? window.dscDimForModel(m) : 'ds'; } catch (eDim1) { return 'ds'; }
        };
        var __selDs = $('dscModelSelect'), __selRelay = $('dscRelayModelSelect');
        var __cand = [];
        if (__selRelay && __selRelay.value) __cand.push(__selRelay.value);
        if (__selDs && __selDs.value) __cand.push(__selDs.value);
        if (state.currentModel) __cand.push(String(state.currentModel));
        try { if (localStorage.getItem('dsc_currentModel')) __cand.push(String(localStorage.getItem('dsc_currentModel'))); } catch (eDim2) {}
        var model = '';
        for (var __ci = 0; __ci < __cand.length; __ci++) {
            var __cm = String(__cand[__ci] || '').trim();
            if (__cm && __dimOf(__cm) === __saveDim) { model = __cm; break; }
        }
        // 面板里各维度的模型选择只作为「该维度的最近使用模型」记录，不影响当前维度
        try { if (__selRelay && __selRelay.value && __dimOf(__selRelay.value) === 'st') localStorage.setItem('dsc_last_st_model', __selRelay.value); } catch (eDim3) {}
        try { if (__selDs && __selDs.value && __dimOf(__selDs.value) === 'ds') localStorage.setItem('dsc_last_ds_model', __selDs.value); } catch (eDim4) {}
        if (!model) {
            if (__saveDim === 'st') { try { model = String(localStorage.getItem('dsc_last_st_model') || '').trim(); } catch (eDim5) {} }
            else if (__saveDim === 'db') { try { model = String(localStorage.getItem('dsc_doubao_chat_model') || '').trim(); } catch (eDim7) {} }
            else { try { model = String(localStorage.getItem('dsc_last_ds_model') || '').trim(); } catch (eDim6) {} }
        }
        if (!model && __saveDim === 'ds') model = 'deepseek-flash';
        if (!model) model = String(state.currentModel || '').trim();
        if (!model) model = 'deepseek-flash';
        var imgKey = $('dscImgKeyInput') ? $('dscImgKeyInput').value.trim() : '';
        var relayApiKey = $('dscRelayApiKeyInput') ? $('dscRelayApiKeyInput').value.trim() : '';
        var relayBaseUrl = $('dscRelayBaseUrlInput') ? $('dscRelayBaseUrlInput').value.trim() : '';
        var relayStream = $('dscRelayStreamInput') ? !!$('dscRelayStreamInput').checked : true;
        try {
            var res = await fetch('/api/ds-chat/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ apiKey: apiKey, model: model, imgKey: imgKey })
            });
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || '保存に失敗しました');
            // ★ 停用整改：中转站配置接口已全面停用，前端不再发起任何 relay 配置写入。
            try {
                if ($('dscRelayApiKeyInput') || $('dscRelayBaseUrlInput') || $('dscRelayStreamInput')) {
                    window.dscRelayBlockedAlert && window.dscRelayBlockedAlert();
                }
            } catch (e2) { /* 停用拦截，不影响 DeepSeek/豆包配置保存 */ }
            // ★【修复 v3】model 已在函数开头被限定为「与当前维度一致」，这里只做同维度静默同步：
            //   silent=true + crossDim=false ⇒ 不写维度标志、不重载消息、绝不播放全屏维度切换动画。
            //   这是「点保存设置后触发维度切换动画 / 被切到 st 维度」的最终封堵点。
            //   最后再加一道维度断言：即便兜底路径取到别的维度模型，也绝不动当前维度的模型与标志。
            if (__dimOf(model) === __saveDim) {
                try { if (window.dscSyncDimForModel) window.dscSyncDimForModel(model, true); } catch (e0c) {}
                state.currentModel = model;
                try { localStorage.setItem('dsc_currentModel', model); } catch (e0d) {}
            }
            toast(dscT('設定を保存しました · モデル:') + ' ' + model, 'success');
            updateTitle();
            closeSettings();
        } catch (e) {
            toast(dscErrText('保存に失敗: ', e.message), 'error');
        } finally {
            __restoreSaveBtn();
        }
    }

    function autoResize() {
        var inputEl = $('dscInput');
        if (!inputEl) return;
        inputEl.style.height = 'auto';
        inputEl.style.height = Math.min(inputEl.scrollHeight, 140) + 'px';
    }

    function loadToolState() {
        try {
            state.webSearch = localStorage.getItem('dsc_webSearch') === '1';
            state.deepThink = localStorage.getItem('dsc_deepThink') === '1';
            state.advancedMode = localStorage.getItem('dsc_advancedMode') === '1';
            state.longTextMode = localStorage.getItem('dsc_longTextMode') === '1';
            var savedTools = localStorage.getItem('dsc_enableTools');
            // 2026-11-23：一句话行动模式默认开启一次；用户之后手动关闭仍会记住。
            if (localStorage.getItem('dsc_toolDefaultOnV2') !== '1') {
                state.enableTools = true;
                localStorage.setItem('dsc_toolDefaultOnV2', '1');
                localStorage.setItem('dsc_enableTools', '1');
            } else {
                state.enableTools = savedTools === '1';
            }
            var savedModel = localStorage.getItem('dsc_currentModel');
            if (savedModel) state.currentModel = savedModel;
            // 推理等级持久化：高级模式下读取上次保存的 Lv.1-999；
            // 旧账号若仍是历史 999 值，也照常回显，不再强制重置。
            var savedLv = parseInt(localStorage.getItem('dsc_reasoningLevel') || '', 10);
            if (isNaN(savedLv)) savedLv = parseInt(localStorage.getItem('dsc_advancedLevel') || '', 10);
            if (isNaN(savedLv)) savedLv = ADVANCED_DEFAULT_LEVEL;
            savedLv = dscClampLevel(savedLv);
            state.advancedLevel = savedLv;
            var lt = parseInt(localStorage.getItem('dsc_longTextTargetChars') || String(LONG_TEXT_DEFAULT_CHARS), 10);
            if (isNaN(lt) || lt < 1000) lt = LONG_TEXT_DEFAULT_CHARS;
            if (lt > 500000) lt = 500000;
            state.longTextTargetChars = lt;
            if (state.advancedMode) state.reasoningLevel = savedLv;
            else state.reasoningLevel = state.deepThink ? FORCED_LEVEL : DEFAULT_LEVEL;
            state.tempLevel = state.reasoningLevel;
            var savedReflect = parseInt(localStorage.getItem('dsc_reflection_rounds') || '0', 10);
            if (isNaN(savedReflect) || savedReflect < 0) savedReflect = 0;
            if (savedReflect > 10) savedReflect = 10;
            state.reflectionRounds = savedReflect;
        } catch (e) {
            state.advancedMode = false;
            state.advancedLevel = ADVANCED_DEFAULT_LEVEL;
            state.deepThink = false;
            state.reasoningLevel = DEFAULT_LEVEL;
            state.reflectionRounds = 0;
            state.tempLevel = DEFAULT_LEVEL;
            state.longTextMode = false;
            state.longTextTargetChars = LONG_TEXT_DEFAULT_CHARS;
        }
        updateToolUI();
        updateLevelUI(state.reasoningLevel);
        updateAdvancedUI();
        updateLongTextUI();
    }
    // ★ 修正：起動時は「バックエンドの設定ファイル」を唯一の正としてモデルを同期
    // 旧ロジックは localStorage からだけモデルを読み（既定 deepseek-v4-pro）、設定ファイルと一度も突き合わせなかったため、
    // 設定に deepseek-flash と書いても実際のリクエストは deepseek-v4-pro で送られていた。
    var _modelSynced = false;
    async function syncModelFromConfig() {
        try {
            var res = await fetch('/api/ds-chat/config', { cache: 'no-cache' });
            if (!res.ok) return;
            var data = await res.json();
            var cfgModel = (data && data.model ? String(data.model) : '').trim();
            if (!cfgModel) return;
            var before = state.currentModel;
            var cfgDim = 'ds';
            try { cfgDim = window.dscDimForModel ? window.dscDimForModel(cfgModel) : 'ds'; } catch (e) { cfgDim = 'ds'; }
            var curDim = 'ds';
            try { curDim = window.dscDimOn ? window.dscDimOn() : 'ds'; } catch (e) { curDim = 'ds'; }
            if (cfgDim === curDim) {
                state.currentModel = cfgModel;
                _modelSynced = true;
                try { localStorage.setItem('dsc_currentModel', cfgModel); } catch (e) {}
                applyModelToSelects(cfgModel);
            } else {
                // ★【修复 v3】配置里的模型属于其它维度时，绝不切换维度。
                //   旧实现会在「配置=中转站模型 且 当前=ds」时调用 dscSetDimForModel('st',...,true)，
                //   而该函数会无条件写入 dsc_st_dim=1 —— 用户刷新页面就被拽进 st 维度。
                //   现在只把它记成该维度的「最近使用模型」，维度与当前模型一律保持原样。
                try {
                    if (cfgDim === 'st') localStorage.setItem('dsc_last_st_model', cfgModel);
                    else if (cfgDim === 'ds') localStorage.setItem('dsc_last_ds_model', cfgModel);
                } catch (e3) {}
                console.log('[DSC] 設定のモデルは別ディメンションのため、ディメンションは変更しません: ' + cfgModel + ' (' + cfgDim + ')');
            }
            updateTitle();
            if (cfgDim === curDim && before !== cfgModel) {
                console.log('[DSC] モデルを設定に合わせました: ' + before + ' -> ' + cfgModel);
            }
        } catch (e) { console.log('[DSC] モデルの設定同期に失敗:', e); }
    }

    // ============================================================
    // カスタムモデル管理
    // 永続化：バックエンド kewe/data/displaymodels/<モデル名>.sts（1 モデル 1 ファイル）
    // ブラウザの localStorage はミラーキャッシュ専用 / バックエンド不通時のオフライン代替
    // ============================================================
    var CUSTOM_MODELS_KEY = 'dsc_custom_models';
    var customModelsCache = null;      // null = まだ初期化されていません
    var customModelsFromServer = false; // バックエンドの同期が成功したか

    function readCustomModelsLocal() {
        try {
            var raw = localStorage.getItem(CUSTOM_MODELS_KEY);
            if (!raw) return [];
            var arr = JSON.parse(raw);
            if (!Array.isArray(arr)) return [];
            var out = [];
            for (var i = 0; i < arr.length; i++) {
                if (typeof arr[i] === 'string' && arr[i].trim()) out.push(arr[i].trim());
            }
            return out;
        } catch (e) { return []; }
    }
    function writeCustomModelsLocal(arr) {
        try { localStorage.setItem(CUSTOM_MODELS_KEY, JSON.stringify(arr)); } catch (e) {}
    }
    function getCustomModels() {
        if (customModelsCache === null) customModelsCache = readCustomModelsLocal();
        return customModelsCache.slice();
    }
    function setCustomModels(arr) {
        customModelsCache = arr.slice();
        writeCustomModelsLocal(customModelsCache);
    }
    // ============================================================
    // ★ 模型下拉双轨：DeepSeek 官方模型 / 中转站·自定义模型
    //   #dscModelSelect      → 只放 DeepSeek 官方模型
    //   #dscRelayModelSelect → 只放中转站与自定义模型
    //   两者永不混排；选中一侧时另一侧自动清空。
    // ============================================================
    function allModelSelects() {
        var out = [];
        var a = $('dscModelSelect');
        var b = $('dscRelayModelSelect');
        if (a) out.push(a);
        if (b) out.push(b);
        return out;
    }
    function modelSelectFor(name) {
        var m = String(name == null ? '' : name);
        if (/^deepseek/i.test(m)) return $('dscModelSelect') || $('dscRelayModelSelect');
        // ★ DeepSeek 侧用户自定义模型（displaymodels）：即使名字不带 deepseek 前缀，
        //   也必须留在 DeepSeek 下拉，绝不能掉进中转站下拉（两侧列表严格分离）。
        try {
            if (getCustomModels().indexOf(m) >= 0) return $('dscModelSelect') || $('dscRelayModelSelect');
        } catch (e) {}
        return $('dscRelayModelSelect') || $('dscModelSelect');
    }
    function applyModelToSelects(name) {
        var m = String(name == null ? '' : name).trim();
        if (!m) return;
        var target = modelSelectFor(m);
        var sels = allModelSelects();
        for (var s = 0; s < sels.length; s++) {
            var sel = sels[s];
            if (!target || sel !== target) { sel.value = ''; continue; }
            var hit = false;
            for (var j = 0; j < sel.options.length; j++) {
                if (sel.options[j].value === m) { hit = true; break; }
            }
            if (!hit) {
                var o = document.createElement('option');
                o.value = m;
                o.textContent = m + dscT('（カスタム）');
                sel.appendChild(o);
            }
            sel.value = m;
        }
    }
    function hasModelOption(name) {
        var sels = allModelSelects();
        for (var s = 0; s < sels.length; s++) {
            for (var i = 0; i < sels[s].options.length; i++) {
                if (sels[s].options[i].value === name) return true;
            }
        }
        return false;
    }
    function addModelOption(name, isCustom) {
        var ms = modelSelectFor(name);
        if (!ms || !name || hasModelOption(name)) return false;
        var opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name + (isCustom ? dscT('（カスタム）') : dscT('（設定ファイル由来）'));
        ms.appendChild(opt);
        return true;
    }
    function clearCustomOptions() {
        var sels = allModelSelects();
        for (var s = 0; s < sels.length; s++) {
            var ms = sels[s];
            for (var i = ms.options.length - 1; i >= 0; i--) {
                if (ms.options[i].textContent.indexOf('（カスタム）') >= 0) ms.remove(i);
            }
        }
    }
    function renderModelHint() {
        var h = $('dscModelHint');
        if (!h) return;
        var arr = getCustomModels();
        if (!arr.length) { h.textContent = ''; h.style.display = 'none'; return; }
        h.style.display = 'flex';
        h.innerHTML = '';
        var label = document.createElement('span');
        label.className = 'dsc-model-hint-label';
        label.textContent = dscT('追加済み {0} 件：', arr.length);
        h.appendChild(label);
        for (var i = 0; i < arr.length; i++) {
            (function (name) {
                var chip = document.createElement('span');
                chip.className = 'dsc-model-chip';
                chip.appendChild(document.createTextNode(name));
                var x = document.createElement('b');
                x.textContent = '\u00d7';
                x.title = '削除 ' + name;
                x.onclick = function (ev) { if (ev) { ev.preventDefault(); ev.stopPropagation(); } removeCustomModel(name); };
                chip.appendChild(x);
                h.appendChild(chip);
            })(arr[i]);
        }
        var tip = document.createElement('span');
        tip.className = 'dsc-model-hint-label';
        tip.style.opacity = '0.6';
        tip.title = customModelsFromServer ? dscT('データディレクトリ：kewe/data/displaymodels') : dscT('バックエンド未同期、現在はローカルキャッシュのみ');
        tip.textContent = customModelsFromServer ? dscT('（data/displaymodels/*.sts に保存済み）') : dscT('（ローカルキャッシュ、バックエンド未同期）');
        h.appendChild(tip);
    }
    function injectCustomModels() {
        var arr = getCustomModels();
        for (var i = 0; i < arr.length; i++) addModelOption(arr[i], true);
        renderModelHint();
    }
    function refreshCustomModelsUI() {
        clearCustomOptions();
        injectCustomModels();
    }
    // バックエンドから正式な一覧を取得（kewe/data/displaymodels/*.sts）
    function loadCustomModelsFromServer() {
        return fetch('/api/displaymodels', { method: 'GET', cache: 'no-cache' })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                if (!d || !d.success || !Array.isArray(d.models)) {
                    customModelsFromServer = false;
                    renderModelHint();
                    return getCustomModels();
                }
                var arr = [];
                for (var i = 0; i < d.models.length; i++) {
                    var m = d.models[i];
                    if (m && typeof m.id === 'string' && m.id.trim()) arr.push(m.id.trim());
                }
                setCustomModels(arr);
                customModelsFromServer = true;
                console.log('[DSC] カスタムモデルをバックエンドから同期: ' + arr.length + ' 件 @ ' + (d.dir || 'data/displaymodels'));
                refreshCustomModelsUI();
                return arr;
            })
            .catch(function (e) {
                customModelsFromServer = false;
                console.log('[DSC] カスタムモデルのバックエンド同期に失敗、ローカルキャッシュを使用:', e);
                renderModelHint();
                return getCustomModels();
            });
    }
    // ★ 中转站自定义模型（st 维度）：
    //   后端唯一真相 = /api/relay/config 的 customModels（存 data/relay/relay_config.sts）。
    //   与 DeepSeek 自定义模型（data/displaymodels/*.sts）严格分离，互不混存。
    function loadRelayModelsFromServer() {
        // ★ 停用整改：relay 接口已停用，直接返回空清单，绝不发起请求。
        try { window.__dscSetRelayCustomModels && window.__dscSetRelayCustomModels([]); } catch (e) {}
        return Promise.resolve([]);
        // eslint-disable-next-line no-unreachable
        return fetch('/api/relay/config', { method: 'GET', cache: 'no-cache' })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                var list = (d && d.customModels) ? d.customModels : [];
                window.__dscSetRelayCustomModels(list);
                var sel = $('dscRelayModelSelect');
                if (sel) {
                    for (var i = 0; i < list.length; i++) {
                        var v = String(list[i] == null ? '' : list[i]).trim();
                        if (!v) continue;
                        var has = false;
                        for (var j = 0; j < sel.options.length; j++) {
                            if (sel.options[j].value === v) { has = true; break; }
                        }
                        if (!has) {
                            var o = document.createElement('option');
                            o.value = v;
                            o.textContent = v + dscT('（カスタム）');
                            sel.appendChild(o);
                        }
                    }
                }
                return list;
            })
            .catch(function () { return []; });
    }
    window.dscLoadRelayModels = loadRelayModelsFromServer;

    function removeCustomModel(name) {
        var arr = getCustomModels().filter(function (x) { return x !== name; });
        setCustomModels(arr);
        var sels = allModelSelects();
        for (var s = 0; s < sels.length; s++) {
            var ms = sels[s];
            for (var i = ms.options.length - 1; i >= 0; i--) {
                if (ms.options[i].value === name && ms.options[i].textContent.indexOf('（カスタム）') >= 0) ms.remove(i);
            }
        }
        renderModelHint();
        toast('カスタムモデルを削除しました: ' + name, 'success');
        fetch('/api/displaymodels?id=' + encodeURIComponent(name), { method: 'DELETE' })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                if (d && d.success) console.log('[DSC] モデルファイルを削除しました: ' + name);
                else toast('画面からは削除しましたが、.sts ファイルの削除に失敗', 'error');
            })
            .catch(function (e) { console.log('[DSC] モデルファイルの削除に失敗:', e); });
    }
    function openModelAdd() {
        var row = $('dscModelAddRow'), inp = $('dscModelNewInput');
        if (!row) return;
        row.classList.add('open');
        if (inp) { inp.value = ''; inp.focus(); }
    }
    function closeModelAdd() {
        var row = $('dscModelAddRow');
        if (row) row.classList.remove('open');
    }
    // ★ 中转站字段的「＋」：只写中转站维度（data/relay/relay_config.sts）
    //   绝不会掉进 DeepSeek 的 displaymodels 里。
    function confirmModelAdd() {
        // ★ 停用整改：中转站(st)自定义模型新增入口直接拦截（纵深防御，底层 dscAddRelayModel 也已封）。
        try { window.dscRelayBlockedAlert && window.dscRelayBlockedAlert(); } catch (e) {}
        try { closeModelAdd(); } catch (e2) {}
        return;
        // eslint-disable-next-line no-unreachable
        var inp = $('dscModelNewInput');
        if (!inp) return;
        var name = inp.value.trim();
        if (!name) { toast('モデル名を入力してください', 'error'); return; }
        if (name.length > 120) { toast('モデル名が長すぎます（最大 120 字）', 'error'); return; }
        if (/\s/.test(name)) { toast('モデル名に空白は使用できません', 'error'); return; }
        if (getCustomModels().indexOf(name) >= 0 || hasModelOption(name)) {
            toast(dscT('そのモデル名は既に別のディメンションに存在します：') + name, 'error');
            return;
        }
        inp.value = '';
        closeModelAdd();
        window.dscAddRelayModel(name).then(function (ok) {
            if (ok) {
                if (hasModelOption(name)) applyModelToSelects(name);
                toast(dscT('保存しました（中转站 · st 维度）：') + name, 'success');
            } else {
                toast(dscT('中转站モデルの保存に失敗しました：') + name, 'error');
            }
        });
    }

    // ★ DeepSeek 字段的「＋」：只写 DeepSeek 维度（data/displaymodels/*.sts）
    function confirmDsModelAdd() {
        var inp = $('dscDsModelNewInput');
        if (!inp) return;
        var name = inp.value.trim();
        if (!name) { toast('モデル名を入力してください', 'error'); return; }
        if (name.length > 120) { toast('モデル名が長すぎます（最大 120 字）', 'error'); return; }
        if (/\s/.test(name)) { toast('モデル名に空白は使用できません', 'error'); return; }
        if (getCustomModels().indexOf(name) >= 0) { toast('既に追加されています：' + name, 'info'); inp.value = ''; return; }
        if (window.__dscIsRelayModel && window.__dscIsRelayModel(name)) {
            toast(dscT('そのモデル名は既にリレー（st ディメンション）に存在します：') + name, 'error');
            return;
        }
        inp.value = '';
        var row = $('dscDsModelAddRow');
        if (row) row.classList.remove('open');
        window.dscAddChatModel(name).then(function (ok) {
            renderModelHint();
            if (ok) {
                applyModelToSelects(name);
                toast(dscT('保存しました（DeepSeek · ds 维度）：') + name, 'success');
            } else {
                toast(dscErrText('DeepSeek モデルの保存に失敗：', name), 'error');
            }
        });
    }

    function openDsModelAdd() {
        var row = $('dscDsModelAddRow'), inp = $('dscDsModelNewInput');
        if (!row) return;
        row.classList.add('open');
        if (inp) { inp.value = ''; try { inp.focus(); } catch (e) {} }
    }
    function closeDsModelAdd() {
        var row = $('dscDsModelAddRow');
        if (row) row.classList.remove('open');
    }
    function bindModelAddUI() {
        var btn = $('dscModelAddBtn');
        if (btn) btn.onclick = function (ev) { if (ev) { ev.preventDefault(); ev.stopPropagation(); } openModelAdd(); };
        var okb = $('dscModelNewOk');
        if (okb) okb.onclick = function (ev) { if (ev) ev.preventDefault(); confirmModelAdd(); };
        var cb = $('dscModelNewCancel');
        if (cb) cb.onclick = function (ev) { if (ev) ev.preventDefault(); closeModelAdd(); };
        var inp = $('dscModelNewInput');
        if (inp) inp.onkeydown = function (ev) {
            if (ev.key === 'Enter') { ev.preventDefault(); confirmModelAdd(); }
            else if (ev.key === 'Escape') { ev.preventDefault(); closeModelAdd(); }
        };
        // ★ DeepSeek 侧的自定义模型入口（写入 data/displaymodels，ds 维度）
        var dsBtn = $('dscDsModelAddBtn');
        if (dsBtn) dsBtn.onclick = function (ev) { if (ev) { ev.preventDefault(); ev.stopPropagation(); } openDsModelAdd(); };
        var dsOk = $('dscDsModelNewOk');
        if (dsOk) dsOk.onclick = function (ev) { if (ev) ev.preventDefault(); confirmDsModelAdd(); };
        var dsCancel = $('dscDsModelNewCancel');
        if (dsCancel) dsCancel.onclick = function (ev) { if (ev) ev.preventDefault(); closeDsModelAdd(); };
        var dsInp = $('dscDsModelNewInput');
        if (dsInp) dsInp.onkeydown = function (ev) {
            if (ev.key === 'Enter') { ev.preventDefault(); confirmDsModelAdd(); }
            else if (ev.key === 'Escape') { ev.preventDefault(); closeDsModelAdd(); }
        };
    }

    function saveToolState() {
        try {
            localStorage.setItem('dsc_webSearch', state.webSearch ? '1' : '0');
            localStorage.setItem('dsc_deepThink', state.deepThink ? '1' : '0');
            localStorage.setItem('dsc_enableTools', state.enableTools ? '1' : '0');
            localStorage.setItem('dsc_currentModel', state.currentModel);
        } catch (e) {}
    }
    function updateSwitchBtn(btn, isOn) { if (btn) btn.classList.toggle('active', isOn); }
    function updateToolUI() {
        var sb = $('dscWebSearchBtn');
        if (sb) {
            var isDbDim = (typeof dscDimKey === 'function' && dscDimKey() === 'db');
            var lbl = sb.querySelector('.lbl');
            if (lbl) lbl.textContent = isDbDim ? dscT('豆包搜索') : dscT('ウェブ');
            sb.title = isDbDim ? dscT('豆包搜索 Global 版') : dscT('ウェブ検索');
        }
        updateSwitchBtn($('dscWebSearchBtn'), state.webSearch);
        updateSwitchBtn($('dscDeepThinkBtn'), state.deepThink);
        updateSwitchBtn($('dscToolModeBtn'), state.enableTools);
    }

    // 兼容旧调用：显式插件/特殊按钮仍可通过该入口关闭工具模式。
    // 普通「联网搜索 / 抖音百科」与工具模式已经支持并存，不再自动关闭。
    window.dscSetToolMode = function (on) {
        var want = !!on;
        /* v6 修复：旧实现 `if (state.enableTools === want) return;` 会在
           「内存状态已是 A，但按钮 UI 已被别的脚本改成 B」时直接返回，
           点击既不纠正 UI 也不落盘 —— 用户侧表现就是「点了没反应」。
           现在无条件把 状态 / UI / 存储 三者对齐。 */
        state.enableTools = want;
        updateToolUI();
        var __dbBtn = $('dscDbToolModeBtn');
        if (__dbBtn) __dbBtn.classList.toggle('active', want);
        if (typeof updateLevelUI === 'function') updateLevelUI(state.reasoningLevel);
        saveToolState();
        return want;
    };
    window.dscGetToolMode = function () { return !!state.enableTools; };

    /* ---------- 対話モデル クイック選択インターフェース ----------
       dsc-doubao.js の入力欄モデル選択器から呼ばれる。
       ・公开するのは「対話（chat）モデル」だけ：内蔵 DeepSeek モデル + ユーザー定義モデル
       ・豆包系モデルは豆包側が自前で列挙するので、ここには出さない（相互汚染防止）
       ・画像 / 動画 / 音声などの非対話モデルは絶対に混ぜない（選ぶと 400 になる） */
    window.dscListChatModels = function () {
        var out = [], seen = {};
        var custom = getCustomModels();
        function push(v, label, isCustom) {
            var val = String(v == null ? '' : v).trim();
            if (!val || seen[val]) return;
            if (typeof window.dscIsDoubaoModelId === 'function' && window.dscIsDoubaoModelId(val)) return;
            seen[val] = 1;
            // ★ relay 标记：让调用方能把「中转站（OpenAI 兼容 · sta1n.ai）」模型
            //   与 DeepSeek 原生模型分到不同的列表里，不再混成一张大杂烩。
            var __isRelay = false;
            try { __isRelay = !!(window.__dscIsRelayModel && window.__dscIsRelayModel(val)); } catch (e) { __isRelay = false; }
            out.push({ value: val, label: label || val, custom: !!isCustom, relay: __isRelay });
        }
        var sels = allModelSelects();
        for (var s = 0; s < sels.length; s++) {
            var ms = sels[s];
            for (var i = 0; i < ms.options.length; i++) {
                var o = ms.options[i];
                if (!o.value) continue;
                var txt = String(o.textContent || o.value).replace(/（カスタム）|（自定义）|（設定ファイル由来）|（配置来源）/g, '').trim();
                push(o.value, txt || o.value, custom.indexOf(o.value) >= 0);
            }
        }
        for (var j = 0; j < custom.length; j++) push(custom[j], custom[j] + dscT('（カスタム）'), true);
        return out;
    };

    window.dscGetChatModel = function () {
        return state.currentModel || 'deepseek-flash';
    };

    // ★ 模型 ⇄ 维度 绑定表（与后端 dsDimOf 判定顺序完全一致）
    //   ① 中转站模型（预置 + 用户自定义）→ st
    //   ② 豆包（方舟）模型                → db
    //   ③ 其余（DeepSeek 官方 / 自定义）  → ds
    window.dscDimForModel = function (model) {
        var m = String(model == null ? '' : model).trim();
        if (!m) return 'ds';
        try { if (window.__dscIsRelayModel && window.__dscIsRelayModel(m)) return 'st'; } catch (e) {}
        try { if (window.dscIsDoubaoModelId && window.dscIsDoubaoModelId(m)) return 'db'; } catch (e) {}
        return 'ds';
    };
    // 切换模型后立即把 UI 切进对应维度（dsc-doubao.js 提供 dscSetDimForModel）
    window.dscSyncDimForModel = function (model, silent) {
        var dim = window.dscDimForModel(model);
        try {
            if (window.dscSetDimForModel) window.dscSetDimForModel(dim, model, silent);
        } catch (e) {}
        return dim;
    };

    // ★ 离开 ST / 豆包维度时调用：若当前模型仍是中转站或豆包模型，切回最近使用的 DeepSeek 模型。
    //   否则模型名仍显示中转站模型，发送与历史加载也会沿用它，导致 DeepSeek 维度显示成 ST。
    window.dscEnsureDsModel = function () {
        var cur = String(state.currentModel || '').trim();
        if (cur && window.dscDimForModel(cur) === 'ds') return cur;
        var next = '';
        try { next = String(localStorage.getItem('dsc_last_ds_model') || '').trim(); } catch (e) {}
        if (!next || window.dscDimForModel(next) !== 'ds') next = 'deepseek-flash';
        state.currentModel = next;
        try { localStorage.setItem('dsc_currentModel', next); } catch (e) {}
        try { applyModelToSelects(next); } catch (e) {}
        try { updateTitle(); } catch (e) {}
        fetch('/api/ds-chat/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: next })
        }).catch(function () {});
        return next;
    };

    // ★ 进入 ST 维度时：若当前模型不是中转站模型，切到最近使用的中转站模型（无则用第一个预置中转站模型）。
    //   否则 UI / 发送仍沿用 DeepSeek 模型，出现「ST 维度下却是 DeepSeek 模型」的串维度 bug。
    window.dscEnsureStModel = function () {
        // ★ 停用整改：st 维度已下线，确保当前模型为 DeepSeek，绝不切换到中转站模型。
        try { return window.dscEnsureDsModel ? window.dscEnsureDsModel() : 'deepseek-flash'; } catch (e) {}
        return 'deepseek-flash';
        // eslint-disable-next-line no-unreachable
        var cur = String(state.currentModel || '').trim();
        if (cur && window.dscDimForModel(cur) === 'st') return cur;
        var next = '';
        try { next = String(localStorage.getItem('dsc_last_st_model') || '').trim(); } catch (e) {}
        if (!next || window.dscDimForModel(next) !== 'st') {
            var pool = [];
            try { pool = Object.keys(RELAY_MODEL_IDS).concat(window.__dscRelayCustomList ? window.__dscRelayCustomList() : []); } catch (e) {}
            next = pool.length ? String(pool[0]) : '';
        }
        if (!next) return cur;
        state.currentModel = next;
        try { localStorage.setItem('dsc_currentModel', next); } catch (e) {}
        try { applyModelToSelects(next); } catch (e) {}
        try { updateTitle(); } catch (e) {}
        fetch('/api/ds-chat/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: next })
        }).catch(function () {});
        return next;
    };

    window.dscSetChatModel = function (model, persist) {
        var m = String(model == null ? '' : model).trim();
        if (!m) return '';
        // ★ 停用整改：任何中转站(st)模型都不允许被设为当前模型。
        if (window.dscDimForModel && window.dscDimForModel(m) === 'st') {
            try { window.dscRelayBlockedAlert && window.dscRelayBlockedAlert(); } catch (e) {}
            try { localStorage.setItem('dsc_st_dim', '0'); } catch (e2) {}
            var dsFallback = 'deepseek-flash';
            try {
                var lastDs = String(localStorage.getItem('dsc_last_ds_model') || '').trim();
                if (lastDs && window.dscDimForModel(lastDs) === 'ds') dsFallback = lastDs;
            } catch (e3) {}
            m = dsFallback;
        }
        state.currentModel = m;
        applyModelToSelects(m);
        try { if (window.dscDimForModel(m) === 'ds') localStorage.setItem('dsc_last_ds_model', m); } catch (e) {}
        try { if (window.dscDimForModel(m) === 'st') localStorage.setItem('dsc_last_st_model', m); } catch (e) {}
        // ★ 切换对话模型的同时切换维度（内部会播放全屏动画 + 跨维度重载消息）
        try { window.dscSyncDimForModel(m, false); } catch (e) {}
        try { localStorage.setItem('dsc_currentModel', m); } catch (e) {}
        try { updateTitle(); } catch (e) {}
        if (persist !== false) {
            fetch('/api/ds-chat/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ model: m })
            }).then(function (r) { return r.json(); })
              .then(function (d) {
                  if (!d || d.success === false) {
                      toast(dscErrText('モデルの保存に失敗: ', (d && d.error) || ''), 'error');
                  }
              })
              .catch(function (e) { toast(dscErrText('モデルの保存に失敗: ', e.message), 'error'); });
        }
        return m;
    };

    window.dscAddChatModel = function (name) {
        var v = String(name == null ? '' : name).trim();
        if (!v) return Promise.resolve(false);
        if (/\s/.test(v)) { toast('モデル名に空白は使用できません', 'error'); return Promise.resolve(false); }
        if (v.length > 120) { toast('モデル名が長すぎます（最大 120 字）', 'error'); return Promise.resolve(false); }
        var arr = getCustomModels();
        if (arr.indexOf(v) < 0) { arr.push(v); setCustomModels(arr); }
        addModelOption(v, true);
        renderModelHint();
        return fetch('/api/displaymodels', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: v })
        }).then(function (r) { return r.json(); })
          .then(function (d) { return !!(d && d.success); })
          .catch(function () { return false; });
    };

    // ★ 中转站自定义模型：增 / 删（唯一真相在后端 data/relay/relay_config.sts）
    window.dscAddRelayModel = function (name) {
        // ★ 停用整改：中转站模型新增入口彻底封堵。
        try { window.dscRelayBlockedAlert && window.dscRelayBlockedAlert(); } catch (e) {}
        return Promise.resolve(false);
        // eslint-disable-next-line no-unreachable
        var v = String(name == null ? '' : name).trim();
        if (!v) return Promise.resolve(false);
        if (/\s/.test(v)) { toast('モデル名に空白は使用できません', 'error'); return Promise.resolve(false); }
        if (v.length > 120) { toast('モデル名が長すぎます（最大 120 字）', 'error'); return Promise.resolve(false); }
        var arr = window.__dscRelayCustomList();
        if (arr.indexOf(v) < 0) arr.push(v);
        return fetch('/api/relay/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ customModels: arr })
        }).then(function (r) { return r.json(); })
          .then(function (d) {
              if (!d || d.success === false) {
                  toast(dscErrText('中转站モデルの保存に失敗：', (d && d.error) || ''), 'error');
                  return false;
              }
              window.__dscSetRelayCustomModels(d.customModels || arr);
              var sel = $('dscRelayModelSelect');
              if (sel) {
                  var has = false;
                  for (var j = 0; j < sel.options.length; j++) if (sel.options[j].value === v) { has = true; break; }
                  if (!has) {
                      var o = document.createElement('option');
                      o.value = v;
                      o.textContent = v + dscT('（カスタム）');
                      sel.appendChild(o);
                  }
              }
              return true;
          })
          .catch(function () { return false; });
    };
    window.dscRemoveRelayModel = function (name) {
        // ★ 停用整改：relay 配置接口已停用，删除操作直接拒绝。
        try { window.dscRelayBlockedAlert && window.dscRelayBlockedAlert(); } catch (e) {}
        return Promise.resolve(false);
        // eslint-disable-next-line no-unreachable
        var v = String(name == null ? '' : name).trim();
        if (!v) return Promise.resolve(false);
        var arr = window.__dscRelayCustomList().filter(function (x) { return x !== v; });
        return fetch('/api/relay/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ customModels: arr })
        }).then(function (r) { return r.json(); })
          .then(function (d) {
              if (!d || d.success === false) return false;
              window.__dscSetRelayCustomModels(d.customModels || arr);
              var sel = $('dscRelayModelSelect');
              if (sel) {
                  for (var i = sel.options.length - 1; i >= 0; i--) {
                      if (sel.options[i].value === v) sel.remove(i);
                  }
              }
              return true;
          })
          .catch(function () { return false; });
    };

    // ★ 对外统一入口：三个维度各自独立的模型清单 + 增删 + 切换（含维度同步）
    // ============================================================
    // ★ 模型切换动画（在聊天消息区域切换对话模型时的视觉过渡）
    //   触发入口：
    //     dscSetChatModel()      → DeepSeek / 中转站
    //     dscApplyDoubaoModel()  → 豆包
    //     dscSetDimForModel()    → 仅维度切换
    //   380ms 去抖，避免一次点击触发多段动画。
    // ============================================================
    var __dscModelFxAt = 0;

    function dscInjectModelFxStyles() {
        if (document.getElementById('dscModelFxStyle')) return;
        var st = document.createElement('style');
        st.id = 'dscModelFxStyle';
        st.textContent = [
            '@keyframes dscMsgFxOut{0%{opacity:1;filter:blur(0);transform:scale(1)}100%{opacity:.22;filter:blur(1.6px);transform:scale(.986) translateY(8px)}}',
            '@keyframes dscMsgFxIn{0%{opacity:.22;filter:blur(1.6px);transform:scale(.986) translateY(-8px)}100%{opacity:1;filter:blur(0);transform:scale(1) translateY(0)}}',
            '@keyframes dscBadgeIn{0%{opacity:0;transform:translate(-50%,20px) scale(.88)}60%{opacity:1;transform:translate(-50%,-5px) scale(1.04)}100%{opacity:1;transform:translate(-50%,0) scale(1)}}',
            '@keyframes dscBadgeOut{0%{opacity:1;transform:translate(-50%,0) scale(1)}100%{opacity:0;transform:translate(-50%,-16px) scale(.94)}}',
            '@keyframes dscBadgeRing{0%{opacity:.55;transform:scale(.55)}100%{opacity:0;transform:scale(2.4)}}',
            '@keyframes dscQmPulse{0%{box-shadow:0 0 0 0 rgba(99,102,241,.55)}70%{box-shadow:0 0 0 12px rgba(99,102,241,0)}100%{box-shadow:0 0 0 0 rgba(99,102,241,0)}}',
            '@keyframes dscPickPop{0%{transform:scale(1)}45%{transform:scale(.94)}100%{transform:scale(1)}}',
            '#dscMessages.dsc-fx-msg-out{animation:dscMsgFxOut .22s ease forwards}',
            '#dscMessages.dsc-fx-msg-in{animation:dscMsgFxIn .3s cubic-bezier(.22,.8,.3,1) forwards}',
            '#dscModelFxLayer{position:fixed;left:0;top:0;right:0;bottom:0;pointer-events:none;z-index:100200;overflow:hidden}',
            '.dsc-model-fx-badge{position:absolute;left:50%;top:42%;transform:translate(-50%,0);display:flex;align-items:center;gap:9px;padding:10px 16px;border-radius:999px;background:rgba(255,255,255,.97);border:1px solid #c7d2fe;box-shadow:0 12px 34px rgba(79,70,229,.22);animation:dscBadgeIn .3s cubic-bezier(.2,.9,.3,1.1) both;max-width:82vw}',
            '.dsc-model-fx-badge.out{animation:dscBadgeOut .26s ease forwards}',
            '.dsc-model-fx-badge .ring{position:absolute;left:16px;top:50%;width:26px;height:26px;margin-top:-13px;border-radius:50%;background:rgba(99,102,241,.35);animation:dscBadgeRing .9s ease-out both}',
            '.dsc-model-fx-badge .ic{font-size:1.05rem;line-height:1;position:relative;z-index:1}',
            '.dsc-model-fx-badge .tx{display:flex;flex-direction:column;line-height:1.2;min-width:0}',
            '.dsc-model-fx-badge .tx b{font-size:.82rem;font-weight:800;color:#312e81;max-width:56vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.dsc-model-fx-badge .tx i{font-style:normal;font-size:.66rem;font-weight:700;color:#6366f1;margin-top:2px}',
            '.dsc-model-fx-badge.db{border-color:#e9d5ff;box-shadow:0 12px 34px rgba(147,51,234,.22)}',
            '.dsc-model-fx-badge.db .tx b{color:#5b21b6}',
            '.dsc-model-fx-badge.db .tx i{color:#9333ea}',
            '.dsc-model-fx-badge.st{border-color:#bfdbfe;box-shadow:0 12px 34px rgba(37,99,235,.2)}',
            '.dsc-model-fx-badge.st .tx b{color:#1e3a8a}',
            '.dsc-model-fx-badge.st .tx i{color:#2563eb}',
            '.dsc-quick-model-btn.dsc-qm-fx-pulse{animation:dscQmPulse .66s ease-out}',
            '.dsc-qm-item.picked,.dsc-model-picker-item.picked{animation:dscPickPop .18s ease}',
            '@keyframes dscPickIn{0%{opacity:0;transform:translateY(9px) scale(.985)}100%{opacity:1;transform:translateY(0) scale(1)}}',
            '#dscModelPickerList .dsc-model-picker-item{animation:dscPickIn .22s cubic-bezier(.22,.8,.3,1) both}',
            '#dscModelPickerList .dsc-model-picker-item:nth-child(1){animation-delay:0ms}',
            '#dscModelPickerList .dsc-model-picker-item:nth-child(2){animation-delay:24ms}',
            '#dscModelPickerList .dsc-model-picker-item:nth-child(3){animation-delay:48ms}',
            '#dscModelPickerList .dsc-model-picker-item:nth-child(4){animation-delay:72ms}',
            '#dscModelPickerList .dsc-model-picker-item:nth-child(5){animation-delay:96ms}',
            '#dscModelPickerList .dsc-model-picker-item:nth-child(n+6){animation-delay:120ms}',
            '#dscQmList .dsc-qm-item{animation:dscPickIn .2s ease both}',
            '.dsc-model-tab{transition:background .18s ease,color .18s ease,box-shadow .18s ease}',
            '.dsc-qm-overlay .dsc-qm-box{animation:dscPickIn .24s cubic-bezier(.22,.8,.3,1) both}',
            '@keyframes dscModalPop{0%{opacity:0;transform:translateY(20px) scale(.94)}100%{opacity:1;transform:translateY(0) scale(1)}}',
            '#dscModelOverlay.open .dsc-model-picker-modal{animation:dscModalPop .26s cubic-bezier(.22,.9,.3,1.05) both}',
            '.dsc-model-tab.active{transform:translateY(0)}'
        ].join('\n');
        document.head.appendChild(st);
    }

    window.dscPlayModelSwitchFx = function (model, dim) {
        try {
            var now = Date.now();
            if (now - __dscModelFxAt < 380) return false;
            __dscModelFxAt = now;
            var m = String(model == null ? '' : model).trim();
            var d = (dim === 'db' || dim === 'st' || dim === 'ds') ? dim
                : ((window.dscDimForModel ? window.dscDimForModel(m) : 'ds'));
            // ★ 修复（同维度切模型误播维度动画）：
            //   只有目标维度与当前维度不同（真正跨维度）时，才复用全屏维度切换动画。
            //   同维度内 A 模型 -> B 模型只播下面的轻量徽标 / 消息淡入淡出，
            //   不再触发整套「穿越维度」全屏 warp。
            var __curDim = 'ds';
            try { __curDim = (window.dscDimOn ? window.dscDimOn() : 'ds'); } catch (e) { __curDim = 'ds'; }
            if (__curDim !== d && window.dscPlayDimWarp) {
                try {
                    window.dscPlayDimWarp(d, function () { return Promise.resolve(); });
                    return true;
                } catch (e) {}
            }
            dscInjectModelFxStyles();
            // ① 聊天消息流过渡（先淡出，再淡入）
            var wrap = $('dscMessages');
            if (wrap) {
                wrap.classList.remove('dsc-fx-msg-out');
                wrap.classList.remove('dsc-fx-msg-in');
                void wrap.offsetWidth;
                wrap.classList.add('dsc-fx-msg-out');
                setTimeout(function () {
                    wrap.classList.remove('dsc-fx-msg-out');
                    wrap.classList.add('dsc-fx-msg-in');
                }, 215);
                setTimeout(function () { wrap.classList.remove('dsc-fx-msg-in'); }, 560);
            }
            // ② 聊天框下方的模型按钮脉冲
            var qb = $('dscQuickModelBtn');
            if (qb) {
                qb.classList.remove('dsc-qm-fx-pulse');
                void qb.offsetWidth;
                qb.classList.add('dsc-qm-fx-pulse');
                setTimeout(function () { qb.classList.remove('dsc-qm-fx-pulse'); }, 700);
            }
            // ③ 居中徽标：显示新模型 + 所属维度
            var layer = $('dscModelFxLayer');
            if (!layer) {
                layer = document.createElement('div');
                layer.id = 'dscModelFxLayer';
                document.body.appendChild(layer);
            }
            var old = layer.querySelector('.dsc-model-fx-badge');
            if (old && old.parentNode) old.parentNode.removeChild(old);
            var badge = document.createElement('div');
            badge.className = 'dsc-model-fx-badge ' + d;
            badge.innerHTML = '<span class="ring"></span><span class="ic"></span>' +
                '<span class="tx"><b></b><i></i></span>';
            badge.querySelector('.ic').textContent = d === 'db' ? '🧩' : (d === 'st' ? '🔀' : '🚀');
            badge.querySelector('b').textContent = m || '—';
            badge.querySelector('i').textContent = d === 'db' ? dscT('豆包 · db ディメンション')
                : (d === 'st' ? dscT('リレー · st ディメンション') : dscT('DeepSeek · ds ディメンション'));
            layer.appendChild(badge);
            setTimeout(function () {
                if (!badge.parentNode) return;
                badge.classList.add('out');
                setTimeout(function () { if (badge.parentNode) badge.parentNode.removeChild(badge); }, 280);
            }, 760);
        } catch (e) {
            console.log('[DSC] model switch fx error: ' + (e && e.message));
        }
        return true;
    };

    window.dscModelHub = {
        dimForModel: function (m) { return window.dscDimForModel(m); },
        isRelayModel: function (m) { return window.__dscIsRelayModel(m); },
        dsOfficial: function () {
            return ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'];
        },
        dsCustom: function () { return getCustomModels(); },
        relayPreset: function () { return Object.keys(RELAY_MODEL_IDS); },
        relayCustom: function () { return window.__dscRelayCustomList(); },
        addDs: function (n) { return window.dscAddChatModel(n); },
        removeDs: function (n) { removeCustomModel(n); return true; },
        addRelay: function (n) { return window.dscAddRelayModel(n); },
        removeRelay: function (n) { return window.dscRemoveRelayModel(n); },
        reloadRelay: function () { return loadRelayModelsFromServer(); },
        applyModel: function (model, dim) {
            var v = String(model == null ? '' : model).trim();
            if (!v) return '';
            var d = dim || window.dscDimForModel(v);
            // ★ 停用整改：st 维度模型应用一律拦截。
            if (d === 'st' || (window.dscDimForModel && window.dscDimForModel(v) === 'st')) {
                try { window.dscRelayBlockedAlert && window.dscRelayBlockedAlert(); } catch (e) {}
                try { localStorage.setItem('dsc_st_dim', '0'); } catch (e2) {}
                return '';
            }
            if (d === 'db') {
                if (window.dscApplyDoubaoModel) return window.dscApplyDoubaoModel(v);
                return v;
            }
            window.dscSetChatModel(v, true); // 内部已调用 dscSyncDimForModel
            return v;
        }
    };

    function cleanTextForTTS(text, lang) {
        if (!text) return '';
        lang = lang || detectTTSLang(text);
        text = text.replace(/```[\s\S]*?```/g, ' ');
        text = text.replace(/`[^`\n]*`/g, ' ');
        text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
        text = text.replace(/https?:\/\/[^\s<>"]+/g, ' ');
        text = text.replace(/^#{1,6}\s+/gm, '');
        text = text.replace(/[*_~]{1,3}/g, '');
        text = text.replace(/^>\s*/gm, '');
        text = text.replace(/^[\-\+]\s+/gm, '');
        text = text.replace(/^\d+\.\s+/gm, '');
        text = text.replace(/^[-*=]{3,}\s*$/gm, ' ');
        text = text.replace(/^\|.*\|$/gm, ' ');
        if (TTS_KEEP_PUNCT_LANGS[lang]) {
            // 仏 / 露 / 韓 / 英：句読点と語中のアポストロフィ・ハイフンを残す。
            // ここを潰すと l'homme→"l homme"、aujourd'hui→"aujourd hui"、
            // peut-être→"peut être"、кто-то→"кто то" となり、発音と語の区切りが壊れる。
            text = text.replace(/["\u201C\u201D\u00AB\u00BB\u300C\u300D\u300E\u300F\uFF08\uFF09()\[\]{}<>\u300A\u300B\u3010\u3011\u3008\u3009\u3014\u3015\u3016\u3017]/g, ' ');
            text = text.replace(/[#@&+=\\|^$%\/]/g, ' ');
            // 語頭・語尾に孤立した ' ’ - は落とし、語中のものだけ残す
            text = text.replace(/\S+/g, function (w) {
                return w.replace(/^['\u2019\-]+/, '').replace(/['\u2019\-]+$/, '');
            });
            // ダッシュ・中黒・省略記号は「間」として使う
            text = text.replace(/[\u2013\u2014\u2015\u2026\u00B7\u2022]/g, ' ');
            // ハングル音声にかなが混ざると発音が混線するので落とす
            if (lang === 'ko') text = text.replace(/[\u3040-\u309F\u30A0-\u30FF]/g, ' ');
            // キリル音声に漢字が混ざる場合も落とす（声調が混入するのを防ぐ）
            if (lang === 'ru') text = text.replace(/[\u4E00-\u9FFF]/g, ' ');
        } else if (lang === 'ja') {
            // 日本語：句読点の 。、！？… は保持し、TTS の間が自然になるようにする（以前は記号としてすべて除去していた）
            text = text.replace(/[\uFF3B\uFF3D\uFF5B\uFF5D\uFF5E\uFF3C\uFF0F\uFF3F]/g, ' ');
            text = text.replace(/[!-\/:-@\[-`{-~]/g, ' ');
        } else {
            // 中国語（および判定不能時のフォールバック）：従来どおり全角記号を落とす
            text = text.replace(/[\u3000-\u303F\u2018\u2019\u201C\u201D\u2014\u2013\u2026\u00B7]/g, ' ');
            text = text.replace(/[\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65]/g, ' ');
            text = text.replace(/[!-\/:-@\[-`{-~]/g, ' ');
        }
        return text.replace(/\s+/g, ' ').trim();
    }

    function splitTextIntoChunks(text, maxLen) {
        var chunks = [];
        var chars = Array.from(text);
        for (var i = 0; i < chars.length; i += maxLen) {
            chunks.push(chars.slice(i, i + maxLen).join(''));
        }
        return chunks;
    }

    // ★ 按语言段打包成合成请求（先整段下载，再无缝拼接播放）
    //   - 每个语言段整段清洗后按 TTS_PIECE_MAX 硬切
    //   - 跨语言绝不合并（不同音色必须分开请求，否则又回到整段误读）
    // 把相邻、同语言、合计不超过 maxLen 的句子合并成一个合成块。
    // splitTTSLangSegments 是逐句输出的；如果直接逐句发后端，长文会有
    // 几十段，既慢又可能触发后端队列上限。先合并再按长度切块。
    function mergeTTSSameLang(list, maxLen) {
        var out = [];
        var cur = null;
        for (var i = 0; i < list.length; i++) {
            var seg = list[i];
            if (!seg || !seg.text) continue;
            var lg = seg.lang || 'zh';
            var t = String(seg.text);
            if (cur && cur.lang === lg && (cur.text.length + t.length) <= maxLen) {
                var latin = (lg === 'en' || lg === 'fr' || lg === 'ru' || lg === 'ko');
                var sep = '';
                if (latin && cur.text && t &&
                    !/\s$/.test(cur.text) && !/^\s/.test(t)) sep = ' ';
                cur.text += sep + t;
            } else {
                cur = { lang: lg, text: t };
                out.push(cur);
            }
        }
        return out;
    }

    function planTTSPieces(list) {
        // 按语言段整段合并（同一语言的相邻句子合成一次请求）。
        // 每个语言段先按该段自己的语言清洗，再按 TTS_PIECE_MAX 安全切块：
        //   ★ bug2 / bug3 修复：旧实现用 splitTextIntoChunks 硬切，
        //     既会切在词中间，也会把刚切出来的语言边界再次切坏；
        //     现在按句末标点 > 逗号 > 空白 > 硬切的顺序切，只切不删字。
        var out = [];
        for (var i = 0; i < list.length; i++) {
            var seg = list[i];
            if (!seg || !seg.text) continue;
            var lg = seg.lang || 'zh';
            var cleaned = cleanTextForTTS(String(seg.text), lg);
            if (!cleaned) continue;
            var parts = splitTTSPiecesSafe(cleaned, TTS_PIECE_MAX);
            for (var k = 0; k < parts.length; k++) {
                if (parts[k] && /\S/.test(parts[k])) out.push({ lang: lg, text: parts[k] });
            }
        }
        return out;
    }

    async function fetchTTSBlob(text, lang, signal) {
        var lastErr = null;
        for (var attempt = 0; attempt <= TTS_MAX_RETRY; attempt++) {
            var opts = {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                // ★ 缓存修复：请求体含 text/lang/voice/rate/pitch，且显式 no-store。
                //   同一句话换语言换音色时必须重新合成，不能复用旧音频。
                cache: 'no-store',
                body: JSON.stringify(buildTTSBody(text, lang))
            };
            if (signal) opts.signal = signal;
            var res = await fetch('/api/ds-chat/tts', opts);
            if (!res.ok) {
                var errData = await res.json().catch(function () { return {}; });
                lastErr = new Error(errData.error || 'TTS サービス応答: ' + res.status);
                continue;
            }
            var blob = await res.blob();
            if (blob && blob.size > 0) return blob;
            lastErr = new Error(dscT('音声合成が空です（{0}）', ttsVoiceFor(lang)));
        }
        throw lastErr || new Error('TTS 失敗');
    }

    // 読み上げキューを再生する（流水線：再生しながら次を合成する）。
    // input は文字列（従来互換＝単一言語）または [{ lang, text }, ...] の配列。
    // 旧実装は「合成 → 再生 → 合成 → 再生」の完全直列で、各段の間に
    // Edge TTS のハンドシェイク待ちがそのまま無音として出ていた（体感：遅い／一卡一卡）。
    // 現在は再生開始前に次のブロックの合成を仕込み、待ち時間を再生時間で覆う。
    function _ttsWaitOrCancel(promise) {
        return new Promise(function (resolve, reject) {
            var settled = false;
            var timer = setInterval(function () {
                if (state.ttsCancelled && !settled) {
                    settled = true;
                    clearInterval(timer);
                    reject(new Error('__tts_cancelled__'));
                }
            }, 60);
            promise.then(function (v) {
                if (settled) return;
                settled = true; clearInterval(timer); resolve(v);
            }, function (e) {
                if (settled) return;
                settled = true; clearInterval(timer); reject(e);
            });
        });
    }

    // ★ bug2 修复：取消 / 重开的代际判断。
    //   旧实现只用一个全局布尔 state.ttsCancelled，新一轮朗读开始时会把它
    //   重置为 false，于是上一轮还在跑的 worker 会「复活」继续请求和播放，
    //   表现为重复朗读、顺序错乱、段落被吞。现在每轮朗读持有自增代际号，
    //   号一变旧队列立即失效。
    function _ttsAborted(gen) {
        if (state.ttsCancelled) return true;
        return typeof gen === 'number' && gen !== state.ttsGen;
    }

    // ============================================================
    // ★ 朗读轮次状态（2026-12-06：后端交接已停用）
    //   页面只用一个 HTMLAudioElement 播放整条连续音频；_bgTts 仅保留
    //   轮次文本/进度等兼容字段，不再向 Termux 发送任何朗读请求。
    // ============================================================
    var _bgTts = { text: '', lang: '', gen: -1, active: false, progress: null };
    // 显式停用标记：旧版本从这里决定是否把正文交给 Termux；当前恒为 false。
    var BACKEND_TTS_FIRST = false;
    function _bgTtsStop() {
        // 前端播放：只清本轮状态，绝不调用 Termux 后端停止接口。
        _bgTts.active = false;
        _bgTts.text = '';
        _bgTts.lang = '';
        _bgTts.gen = -1;
        _bgTts.progress = null;
    }
    // 当前这轮朗读已经真正播完（或已失败/被取消）时清掉轮次状态，
    // 防止下一轮复用旧的文本/进度。
    function _bgTtsClear(gen) {
        if (typeof gen === 'number' && gen !== state.ttsGen) return;
        _bgTts.active = false;
        _bgTts.text = '';
        _bgTts.lang = '';
        _bgTts.gen = -1;
        _bgTts.progress = null;
    }
    // 历史断点函数：按音频播放比例估算正文位置。
    // 当前只保留给回归测试，播放链路不再把剩余正文交给后端。
    function _ttsRemainingAt(text, ratio) {
        var s = String(text == null ? '' : text);
        if (!s) return '';
        var r = Number(ratio);
        if (!isFinite(r)) return s;
        if (r <= 0) return s.trim();
        if (r >= 1) return '';
        var pos = Math.min(Math.floor(s.length * r), s.length - 1);
        // 优先从 pos 之前最近的句末之后开始：最多重读当前这一句，
        // 但不会跳过还没读的下一句，也不会把前面的整段重新念。
        var start = -1;
        for (var i = pos; i >= 0; i--) {
            if (/[。！？!?\.\n]/.test(s.charAt(i))) {
                start = i + 1;
                break;
            }
        }
        if (start < 0) {
            // pos 还在第一句里：整段还有后续句子时，从第一句开头重读这一句，
            // 避免从字中间切开；整段只有一句或没有句末标点时，从 pos 续读。
            var next = s.slice(pos).search(/[。！？!?\.\n]/);
            if (next >= 0 && s.slice(pos + next + 1).trim()) {
                start = 0;
            } else {
                start = pos;
            }
        }
        return s.slice(start).trim();
    }
    // 历史辅助函数：曾用于后台交接的剩余队列计算；当前不再调用。
    function _bgTtsSetRemaining(queue, playList, from, gen) {
        if (typeof gen === 'number' && gen !== state.ttsGen) return;
        if (_bgTts.gen !== gen) return;   // 已经交给后端/已停止，不能再回填
        var parts = [];
        for (var i = from; i < playList.length; i++) {
            var q = queue[playList[i].idx];
            if (q && q.text) parts.push(q.text);
        }
        _bgTts.text = parts.join('\n').trim();
        _bgTts.active = !!_bgTts.text;
    }
    // 切后台不再把剩余正文交给 Termux：朗读固定由浏览器继续播放。

    async function playTTSChunks(input, btnElement, lang, gen) {
        var list;
        if (typeof input === 'string') {
            list = [{ lang: lang || detectTTSLang(input), text: input }];
        } else if (Object.prototype.toString.call(input) === '[object Array]') {
            list = input;
        } else {
            list = [];
        }
        var queue = planTTSPieces(list);
        var total = queue.length;
        if (total === 0) { toast(dscT('読み上げる内容がありません'), 'info'); return; }

        // ★ 2026-12-06：按翻译朗读同款播放模型重做。
        //   根因：旧实现用 AudioContext（Web Audio）把整条消息排程到音频时间轴。
        //   Android WebView 一切后台就会挂起 AudioContext，表现就是「读到一半突然没声」；
        //   翻译朗读用的是单个 HTMLAudioElement，属于媒体元素，后台不会被挂起。
        //   现在仍然逐块合成（保留多语言音色、失败补试），但先把所有块合并成
        //   一份连续 MP3，只创建一个 <audio> 播放，不再用 AudioContext。
        _bgTts.text = queue.map(function (x) {
            return x && x.text ? String(x.text) : '';
        }).join('\n').trim();
        _bgTts.lang = lang || (list[0] && list[0].lang) || 'zh';
        _bgTts.gen = gen;
        _bgTts.active = !!_bgTts.text;
        if (!_bgTts.text) { toast(dscT('読み上げる内容がありません'), 'info'); return; }

        var ac = (typeof AbortController === 'function') ? new AbortController() : null;
        state.ttsAbort = ac;
        var blobs = new Array(total);
        var doneCount = 0;
        var next = 0;

        // 先全部下载合成好（并行，限并发 3 条，避免 Edge 按 IP 限流）。
        async function worker() {
            while (next < total) {
                var idx = next++;
                if (_ttsAborted(gen)) break;
                try {
                    var b = await fetchTTSBlob(queue[idx].text, queue[idx].lang, ac ? ac.signal : null);
                    blobs[idx] = b;
                } catch (e) {
                    if (e && e.name === 'AbortError') break;
                    // 先记缺口，稍后串行补试；补不上必须让用户看见。
                    blobs[idx] = null;
                    console.error('[TTS] 第 ' + (idx + 1) + '/' + total + ' 段合成失败（稍后补试）：', e);
                }
                doneCount++;
                if (btnElement && total > 1) {
                    btnElement.textContent = '⏳ ' + dscT('読み込み中...') + ' ' + doneCount + '/' + total;
                }
            }
        }
        var ws = [];
        for (var w = 0; w < Math.min(3, total); w++) ws.push(worker());
        await Promise.all(ws);
        if (_ttsAborted(gen)) { if (ac) { try { ac.abort(); } catch (e) {} } return; }

        // 第一轮失败的段串行再试，补上的段放回原下标，顺序不变。
        var missing = [];
        for (var mi = 0; mi < total; mi++) {
            if (!blobs[mi] || blobs[mi].size === 0) missing.push(mi);
        }
        if (missing.length > 0) {
            for (var mj = 0; mj < missing.length; mj++) {
                if (_ttsAborted(gen)) break;
                var k2 = missing[mj];
                try {
                    var b2 = await fetchTTSBlob(queue[k2].text, queue[k2].lang, ac ? ac.signal : null);
                    if (b2 && b2.size > 0) {
                        blobs[k2] = b2;
                        doneCount++;
                    }
                } catch (e2) {
                    if (e2 && e2.name === 'AbortError') break;
                    console.error('[TTS] 第 ' + (k2 + 1) + '/' + total + ' 段补试仍失败：', e2);
                }
                if (btnElement && total > 1) {
                    btnElement.textContent = '⏳ ' + dscT('読み込み中...') + ' ' + doneCount + '/' + total;
                }
            }
        }
        if (_ttsAborted(gen)) { if (ac) { try { ac.abort(); } catch (e) {} } return; }
        // 所有合成/补试都结束，前端不再需要中止网络请求。
        if (state.ttsAbort === ac) state.ttsAbort = null;

        var playList = [];
        var lostCount = 0;
        for (var bi = 0; bi < total; bi++) {
            if (blobs[bi] && blobs[bi].size > 0) playList.push({ idx: bi, blob: blobs[bi] });
            else lostCount++;
        }
        if (playList.length === 0) {
            throw new Error(dscT('音声合成に失敗しました'));
        }
        if (lostCount > 0) {
            console.error('[TTS] 仍有 ' + lostCount + '/' + total + ' 段合成失败');
            try {
                toast(dscT('一部の段落を読み上げできませんでした')
                    + ' (' + lostCount + '/' + total + ')', 'error');
            } catch (e) {}
        }

        // ★ 单 audio 的前提：把各块 mp3 合并成一个连续文件。
        //   mergeMp3Blobs 会剥掉每块的 ID3v2 / Xing/Info 头，避免播放器只信
        //   第一块的时长元数据而把后续块当成填充数据。
        var merged = await mergeMp3Blobs(playList.map(function (x) { return x.blob; }));
        if (_ttsAborted(gen)) return;
        if (!merged || merged.size === 0) {
            throw new Error(dscT('音声合成に失敗しました'));
        }

        var url = URL.createObjectURL(merged);
        var audio = new Audio(url);
        audio.preload = 'auto';
        try { audio.setAttribute('playsinline', ''); } catch (e0) {}
        state.currentAudio = audio;
        // 保留进度跟踪，仅用于旧的断点函数/测试，不再有后端交接。
        _bgTts.progress = function () {
            try {
                var d = audio.duration;
                if (!(d > 0)) return 0;
                return Math.max(0, Math.min(1, audio.currentTime / d));
            } catch (eP) {
                return 0;
            }
        };
        if (btnElement) btnElement.textContent = '▶ ' + dscT('msg_speak_playing');

        try {
            await new Promise(function (resolve, reject) {
                var settled = false;
                var poll = null;
                function finish(err) {
                    if (settled) return;
                    settled = true;
                    if (poll) clearInterval(poll);
                    audio.onplaying = null;
                    audio.onended = null;
                    audio.onerror = null;
                    audio.onpause = null;
                    if (state.currentAudio === audio) state.currentAudio = null;
                    if (err) reject(err); else resolve();
                }
                audio.onplaying = function () {
                    if (_ttsAborted(gen)) {
                        try { audio.pause(); } catch (e) {}
                        finish(null);
                        return;
                    }
                    if (btnElement) btnElement.textContent = '▶ ' + dscT('msg_speak_playing');
                };
                audio.onended = function () { finish(null); };
                audio.onerror = function () {
                    if (_ttsAborted(gen)) finish(null);
                    else finish(new Error('音声の再生に失敗'));
                };
                audio.onpause = function () {
                    // 用户停止/切换朗读会推进代际号；只有取消才结束等待。
                    // 普通切后台不会 pause 这个媒体元素，而是继续原生播放。
                    if (_ttsAborted(gen)) finish(null);
                };
                // 停止朗读时 <audio> 可能已经处于 paused，onpause 不会再触发；
                // 用轻量轮询兜底，保证等待中的 Promise 一定结束，不泄漏状态。
                poll = setInterval(function () {
                    if (_ttsAborted(gen)) finish(null);
                }, 200);
                audio.play().catch(function (e) {
                    // 用户主动停止时 play() 可能以 AbortError 拒绝，不能弹失败提示。
                    if (_ttsAborted(gen)) finish(null);
                    else finish(e);
                });
            });
        } finally {
            try { audio.pause(); } catch (e) {}
            try { audio.removeAttribute('src'); } catch (e) {}
            try { audio.load(); } catch (e) {}
            try { URL.revokeObjectURL(url); } catch (e) {}
            _bgTtsClear(gen);
        }
    }

    // Edge TTS 输出固定 24kHz / 48kbps / 单声道 MP3。
    // 每块都带自己的 ID3v2，部分还带 Xing/Info 时长索引；直接首尾相接时，
    // 播放器可能只相信第一块的时长元数据，把后面的块当填充数据丢弃。
    // 这里按 MP3 帧头逐块剥掉 ID3v2 + Xing/Info/VBRI 帧，再拼成一份连续音频。
    var _MP3_BITRATES = {
        3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
        2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
        0: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
    };
    var _MP3_RATES = {
        3: [44100, 48000, 32000],
        2: [22050, 24000, 16000],
        0: [11025, 12000, 8000]
    };

    function _mp3FrameInfo(bytes, off) {
        if (!bytes || off < 0 || off + 4 > bytes.length) return null;
        if (bytes[off] !== 0xFF || (bytes[off + 1] & 0xE0) !== 0xE0) return null;
        var version = (bytes[off + 1] >> 3) & 0x03;   // 3=MPEG1, 2=MPEG2, 0=MPEG2.5
        var layer = (bytes[off + 1] >> 1) & 0x03;     // 1=Layer III
        if (version === 1 || layer !== 1) return null;
        var brIdx = (bytes[off + 2] >> 4) & 0x0F;
        var srIdx = (bytes[off + 2] >> 2) & 0x03;
        if (brIdx === 0 || brIdx === 15 || srIdx === 3) return null;
        var rates = _MP3_RATES[version];
        var bitrates = _MP3_BITRATES[version];
        if (!rates || !bitrates) return null;
        var sampleRate = rates[srIdx];
        var bitrate = bitrates[brIdx] * 1000;
        if (!sampleRate || !bitrate) return null;
        var padding = (bytes[off + 2] >> 1) & 0x01;
        // Layer III：MPEG1 每帧 144 * bitrate / sampleRate，MPEG2/2.5 为 72。
        var frameLen = Math.floor((version === 3 ? 144 : 72) * bitrate / sampleRate) + padding;
        if (frameLen < 4) return null;
        return {
            len: frameLen,
            version: version,
            mono: ((bytes[off + 3] >> 6) & 0x03) === 3
        };
    }

    function _mp3HasTag(bytes, off, tag) {
        if (!bytes || off < 0 || off + tag.length > bytes.length) return false;
        for (var i = 0; i < tag.length; i++) {
            if (bytes[off + i] !== tag.charCodeAt(i)) return false;
        }
        return true;
    }

    // 返回去掉 ID3v2 / 首帧 Xing(Info) / VBRI / ID3v1 后的 MP3 字节。
    function _mp3StripMeta(bytes) {
        if (!bytes || bytes.length === 0) return bytes;
        var b = bytes;
        // ID3v1 尾巴：128 字节，以 TAG 开头。
        if (b.length >= 128 && _mp3HasTag(b, b.length - 128, 'TAG')) {
            b = b.subarray(0, b.length - 128);
        }
        var off = 0;
        // 可能连续多个 ID3v2（部分代理会叠两层）。
        for (var guard = 0; guard < 3; guard++) {
            if (b.length - off < 10 ||
                b[off] !== 0x49 || b[off + 1] !== 0x44 || b[off + 2] !== 0x33) break;
            var size = ((b[off + 6] & 0x7f) << 21) | ((b[off + 7] & 0x7f) << 14) |
                       ((b[off + 8] & 0x7f) << 7) | (b[off + 9] & 0x7f);
            var flags = b[off + 5];
            var tagLen = 10 + size + ((flags & 0x10) ? 10 : 0);
            if (tagLen <= 0 || off + tagLen >= b.length) break;
            off += tagLen;
        }
        // 最多跳 3 个元数据帧，防止异常文件死循环。
        for (var fg = 0; fg < 3; fg++) {
            var info = _mp3FrameInfo(b, off);
            if (!info) break;
            // Xing/Info 的偏移由 MPEG 版本与声道模式决定。
            var side = info.version === 3
                ? (info.mono ? 17 : 32)
                : (info.mono ? 9 : 17);
            var xing = off + 4 + side;
            var meta = _mp3HasTag(b, xing, 'Xing') || _mp3HasTag(b, xing, 'Info') ||
                       _mp3HasTag(b, off + 4 + 32, 'VBRI');
            if (!meta) break;
            off += info.len;
        }
        if (off <= 0) return b;
        if (off >= b.length) return new Uint8Array(0);
        return b.subarray(off);
    }

    // 把多个 mp3 blob 二进制拼成一个连续 mp3。
    async function mergeMp3Blobs(blobs) {
        var parts = [];
        for (var i = 0; i < blobs.length; i++) {
            var bytes = new Uint8Array(await blobs[i].arrayBuffer());
            var clean = _mp3StripMeta(bytes);
            if (clean && clean.length > 0) parts.push(clean);
        }
        var totalLen = 0;
        for (var j = 0; j < parts.length; j++) totalLen += parts[j].length;
        var out = new Uint8Array(totalLen);
        var off = 0;
        for (var k = 0; k < parts.length; k++) {
            out.set(parts[k], off);
            off += parts[k].length;
        }
        return new Blob([out], { type: 'audio/mpeg' });
    }


    // ============================================================
    // ★ 翻訳まわり：Markdown を正しく描画し、その下に「今回の翻訳の料金」を出す
    //    ・翻訳結果はメモリ上（m._translation）のみ。どこにも永続化しない
    //    ・料金は API が返す usage から算出（推定値ではなく課金基準）
    // ============================================================

    // モデル出力に紛れやすい「包みフェンス」「訳文ラベル」を剥がす二重の保険
    function dscCleanTranslatedMarkdown(raw) {
        var s = String(raw == null ? '' : raw);
        if (!s) return '';
        s = s.replace(/\r\n?/g, '\n').replace(/[\u200B\uFEFF]/g, '').trim();
        s = s.replace(/^(?:翻訳|翻譯|訳文|译文|譯文|中文翻译|中文翻譯|翻訳結果|译文如下)\s*[:：]\s*/, '').trim();
        var m = s.match(/^```[a-zA-Z0-9_+\-]*[ \t]*\n([\s\S]*?)\n?```$/);
        if (m) {
            var inner = (m[1] || '').trim();
            if (inner && inner.indexOf('```') < 0 && /(^#{1,6}\s)|(^\s*[-*+]\s)|(^\s*\d+\.\s)|(^\s*\|)|(^>)/m.test(inner)) {
                s = inner;
            }
        }
        // コードフェンスが奇数個なら閉じる（閉じ忘れでレンダリングが崩れるのを防ぐ）
        // コードブロック内のバッククォートを数えないよう「行頭のフェンス」だけを数える
        var fences = (s.match(/^ {0,3}(?:`{3,}|~{3,})/gm) || []).length;
        if (fences % 2 === 1) s = s + '\n```';
        return s.trim();
    }

    // 「今回の翻訳 ◯◯ 元」の 1 行（翻訳本文の直下＝ボックス内の最下部に置く）
    function dscTransCostHtml(u, model) {
        // ★ 請求対象の 3 区分（キャッシュ命中 / 未命中 / 出力）を必ず並べて出す
        //   未命中は単価が最も高いため、ここが欠けると安く見えてしまう
        var t = dscNormalizeUsage(u);
        var tok = '';
        var audioTok = (u && Number(u.audioInputTokens)) || 0;
        if (t && (t.prompt || t.out)) {
            tok = '<span class="dsc-trans-tok">' +
                dscT('命中') + ' ' + fmtTokNum(t.hit) + ' · ' +
                dscT('未命中') + ' ' + fmtTokNum(t.miss) + ' · ' +
                dscT('出力') + ' ' + fmtTokNum(t.out) +
                (audioTok > 0 ? ' · ' + dscT('音声入力') + ' ' + fmtTokNum(audioTok) : '') +
                ' tokens</span>';
        }
        var r = t ? dscCalcCost(u, model) : null;
        if (!r) {
            if (!tok) return '';
            return '<div class="dsc-trans-cost-row"><span class="dsc-trans-cost-unknown">' + dscT('💰 今回の翻訳：料金を取得できませんでした') + '</span>' + tok + '</div>';
        }
        return '<div class="dsc-trans-cost-row" title="' + dscT('この翻訳 1 回分だけの実費（API が返す usage に単価を掛けた値）。保存はしません') + '">' +
            '<span class="dsc-trans-cost-amt">' + dscT('💰 今回の翻訳') + ' ' + dscFmtCost(r.cost) + '</span>' +
            '<span class="dsc-trans-cost-tag">' + (r.flat ? dscT('統一単価') : (r.peak ? dscT('ピーク') : dscT('アイドル'))) + '</span>' +
            tok +
            '</div>';
    }

    // ============================================================
    // ★ 翻訳チャンネル（2 つから選択）
    //     db = 豆包大模型维度（火山方舟）: deepseek-v4-1-flash-1214-261214
    //     ds = DeepSeek 维度（公式 API） : deepseek-flash
    //   選択は localStorage に保存し、以降の翻訳ボタンにも引き継ぐ。
    // ============================================================
    // ★ 保存先は v2。旧キー dsc_translate_dim は「回退後に ds へ上書きする」実装が
    //   書いた値が残っていて、豆包優先という既定を壊すため読まない。
    var DSC_TRANS_DIM_KEY = 'dsc_translate_dim_v2';
    var DSC_TRANS_DIM_MODELS = {
        db: 'deepseek-v4-1-flash-1214-261214',
        ds: 'deepseek-flash'
    };
    function dscNormTransDim(v) {
        var d = String(v == null ? '' : v).trim().toLowerCase();
        if (d === 'db' || d === 'doubao' || d === 'ark') return 'db';
        if (d === 'ds' || d === 'deepseek' || d === 'official') return 'ds';
        // モデル名からも逆引き（dim を返さない旧バックエンドでも実体と表示がズレない）
        if (d.indexOf('deepseek-v4-1-flash') === 0 || d.indexOf('deepseek-v4-flash') === 0) return 'db';
        if (d.indexOf('deepseek-flash') === 0) return 'ds';
        return '';
    }
    function dscTransDim() {
        var d = '';
        try { d = localStorage.getItem(DSC_TRANS_DIM_KEY) || ''; } catch (e) {}
        d = dscNormTransDim(d) || dscNormTransDim(state.translateDim) || 'db';
        state.translateDim = d;
        return d;
    }
    function dscSetTransDim(v) {
        var d = dscNormTransDim(v) || 'db';
        state.translateDim = d;
        try { localStorage.setItem(DSC_TRANS_DIM_KEY, d); } catch (e) {}
        return d;
    }

    // 翻訳ブロックの中身（Markdown 本文 + 最下部の料金行）
    function dscTransBoxHtml(m) {
        if (!m || !m._translation) return '';
        var body = renderMarkdown(dscCleanTranslatedMarkdown(m._translation));
        var meta = dscTransCostHtml(m._translationUsage, m._translationModel || state.currentModel);
        // ★ 見出し行：左にラベル、右にワンクリックコピー
        //    ・このブロックは SKIP_SEL に入っていて i18n の自動翻訳対象外。
        //      だからラベルは生成時に dscT() で決める（CSS の content だと日本語が残る）
        //    ・コピー対象は Markdown 原文。過去メッセージ挿入で idx がずれるので data-raw に持たせる
        // ★ 読み上げとコピーは同じ原文を使う。
        //    b64 は 1 回だけエンコードして両ボタンで共有する（二重エンコードは無駄）
        var rawB64 = b64EncodeUnicode(String(m._translation));
        // ★ 翻訳チャンネルの選択（切替は msgsWrap の change ハンドラが受けて翻訳し直す）
        var dimNow = dscNormTransDim(m._translationDim) || dscTransDim();
        var dimSel = '<select class="dsc-trans-dim" title="' + dscT('翻訳チャンネル') + '">' +
            '<option value="db"' + (dimNow === 'db' ? ' selected' : '') + '>' +
            dscT('豆包 · {0}', DSC_TRANS_DIM_MODELS.db) + '</option>' +
            '<option value="ds"' + (dimNow === 'ds' ? ' selected' : '') + '>DeepSeek · ' +
            DSC_TRANS_DIM_MODELS.ds + '</option>' +
            '</select>';
        var head = '<div class="dsc-trans-head">' +
            '<span class="dsc-trans-label">' + dscT('翻訳見出し') + '</span>' +
            '<span class="dsc-trans-actions">' + dimSel +
            '<button class="dsc-trans-speak-btn" type="button" title="' + dscT('翻訳を読み上げ') + '"' +
            ' data-raw="' + rawB64 + '">' + dscT('🔊 読み上げ') + '</button>' +
            '<button class="dsc-trans-copy-btn" type="button" title="' + dscT('翻訳をコピー') + '"' +
            ' data-raw="' + rawB64 + '">📋 ' + dscT('コピー') + '</button>' +
            '</span></div>';
        return head + '<div class="dsc-trans-body">' + body + '</div>' + meta;
    }

    // ★ 翻訳 API への POST。チャンネル切替の再試行でも同じ経路を使う。
    async function dscPostTranslate(text, dim) {
        var res = await fetch('/api/ds-chat/translate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                text: text,
                target: '簡体字中国語（简体中文）',
                dim: dim,
                provider: dim === 'db' ? 'doubao' : 'deepseek',
                model: DSC_TRANS_DIM_MODELS[dim]
            })
        });
        var data = await res.json().catch(function () { return {}; });
        return { res: res, data: data };
    }

    // ★ 失敗レスポンスから表示用の文言を取り出す（detail → error → HTTP コード）
    function dscTransErrMsg(status, data) {
        if (data && data.error === 'translate_empty') return '翻訳結果が空でした';
        if (data && data.detail) return String(data.detail);
        if (data && data.error) return String(data.error);
        return 'HTTP ' + status;
    }

    // ★ 豆包（方舟）通道が「使えない」状態か。
    //   残高不足 403（AccountOverdueError）・キー未設定・上限 などは DeepSeek 通道で再試行する。
    function dscTransChannelDown(status, msg) {
        var s = String(msg || '');
        if (status === 401 || status === 402 || status === 403) return true;
        if (/\bHTTP\s*(400|401|402|403|404|429)\b/i.test(s)) return true;
        if (/AccountOverdue|overdue/i.test(s)) return true;
        if (/火山方舟 API Key/.test(s)) return true;
        return false;
    }

    // ★ AI の返信を中国語（簡体字）へ翻訳する。結果はメッセージ直下のブロックに表示する。
    async function translateMessage(idx, btnElement, dimOverride, force) {
        var m = state.messages[idx];
        if (!m || !m.content || !m.content.trim()) { toast('翻訳する内容がありません', 'info'); return false; }
        var host = btnElement ? btnElement.closest('.dsc-msg-content') : null;
        if (!host) {
            // チャンネル切替などボタン経由でない呼び出しの保険：idx から要素を引く
            var hostMsg = document.querySelector('.dsc-msg[data-idx="' + idx + '"]');
            host = hostMsg ? hostMsg.querySelector('.dsc-msg-content') : null;
        }
        var box = host ? host.querySelector('.dsc-msg-translation') : null;
        if (!box || !btnElement) { toast('翻訳欄が見つかりません', 'error'); return false; }

        // 既に翻訳済みなら表示／非表示を切り替える（force=true は再翻訳）
        if (m._translation && !force) {
            var visible = box.style.display !== 'none' && box.innerHTML !== '';
            if (visible) {
                box.style.display = 'none';
                btnElement.textContent = '🌐 翻訳';
                btnElement.title = dscT('この返信を中国語に翻訳');
                btnElement.classList.remove('translated');
            } else {
                box.style.display = '';
                btnElement.textContent = '🌐 原文';
                btnElement.title = '翻訳を隠す';
                btnElement.classList.add('translated');
                if (typeof renderMath === 'function') requestAnimationFrame(function () { renderMath(box); });
            }
            return true;
        }

        // ★ 翻訳チャンネル：db=豆包大模型维度 / ds=DeepSeek 维度（どちらも API 側で確定）
        var tDim = dscNormTransDim(dimOverride) || dscTransDim();
        btnElement.disabled = true;
        btnElement.textContent = '⏳ 翻訳中…';
        try {
            var r1 = await dscPostTranslate(m.content, tDim);
            var res = r1.res, data = r1.data;
            var fellBack = false;
            if (!res.ok) {
                // detail があれば技術情報だけ、無ければ error 本文（接頭辞は dscErrText が剥がす）
                var emsg = dscTransErrMsg(res.status, data);
                // ★ 豆包通道が使えない（403 残高不足 など）→ DeepSeek 通道で自動再試行
                if (tDim === 'db' && dscTransChannelDown(res.status, emsg)) {
                    var r2 = await dscPostTranslate(m.content, 'ds');
                    var tr2 = r2.data ? String(r2.data.translation || '').trim() : '';
                    if (r2.res.ok && tr2) {
                        res = r2.res; data = r2.data; fellBack = true;
                    } else {
                        // ★ 豆包も DeepSeek も失敗 → 両通道が駄目だったことを六語で明示する
                        var emsg2 = r2.res.ok ? '翻訳結果が空でした' : dscTransErrMsg(r2.res.status, r2.data);
                        var bothDetail = dscErrDetail(emsg2);
                        var bothErr = new Error(bothDetail
                            ? dscT('豆包チャネルと DeepSeek チャネルの両方で翻訳に失敗しました：{0}', bothDetail)
                            : dscT('豆包チャネルと DeepSeek チャネルの両方で翻訳に失敗しました'));
                        bothErr.dscLocalized = true;
                        throw bothErr;
                    }
                } else {
                    throw new Error(emsg);
                }
            }
            var tr = (data.translation || '').trim();
            if (!tr) throw new Error('翻訳結果が空でした');
            m._translation = tr;
            m._translationDim = dscNormTransDim(data.dim) || dscNormTransDim(data.model) || (fellBack ? 'ds' : tDim);
            // ★ 料金表示用：この翻訳 1 回分の実測 usage（保存はしない）
            m._translationUsage = data.usage || null;
            m._translationModel = data.model || DSC_TRANS_DIM_MODELS[m._translationDim];
            // ★ 豆包通道不可用 → DeepSeek 通道で翻訳できた場合：
            //   ・事実をトーストで知らせる（残高不足など、ユーザーが直せる原因がある）
            //   ・★ 保存値（localStorage）は書き換えない。回退は「今回だけ」の話で、
            //     書き換えると次の翻訳が豆包を試さなくなり「既定は豆包・駄目なら DeepSeek」が壊れる。
            //     このメッセージの実体は m._translationDim が持つ（ブロックの下拉はそれを見る）。
            var switched = fellBack || data.fallback === true ||
                (dscNormTransDim(data.dim) && dscNormTransDim(data.dim) !== tDim);
            if (switched) {
                // 残高不足（AccountOverdue）だけは理由を明示する（ユーザーが直せる原因）
                var fbReason = String(data.fallbackReason || '');
                if (!fbReason && /overdue/i.test(String(emsg || ''))) fbReason = 'account_overdue';
                var fbKey = fbReason === 'account_overdue'
                    ? '豆包チャネルは残高不足のため利用できません。DeepSeek チャネルで翻訳しました'
                    : '豆包チャネルが利用できないため、DeepSeek チャネルに自動で切り替えて翻訳しました';
                toast(dscT(fbKey), 'info');
            }
            box.innerHTML = dscTransBoxHtml(m);
            box.style.display = '';
            btnElement.textContent = '🌐 原文';
            btnElement.title = '翻訳を隠す';
            btnElement.classList.add('translated');
            if (typeof renderMath === 'function') requestAnimationFrame(function () { renderMath(box); });
            return true;
        } catch (err) {
            console.error('[DSC] 翻訳失敗:', err);
            toast(err && err.dscLocalized ? err.message : dscErrText('翻訳に失敗：', err.message), 'error');
            btnElement.textContent = '🌐 翻訳';
            return false;
        } finally {
            btnElement.disabled = false;
        }
    }

    async function speakMessage(text, btnElement) {
        if (state.currentSpeakBtn === btnElement) {
            // ★ bug2：停止也要推进代际号，否则旧队列的 worker 会在下一轮
            //   把 state.ttsCancelled 重置为 false 之后「复活」继续播放。
            state.ttsGen++;
            state.ttsCancelled = true;
            if (state.ttsAbort) { try { state.ttsAbort.abort(); } catch (eA) {} state.ttsAbort = null; }
            _bgTtsStop();
            if (state.currentAudio) { try { state.currentAudio.pause(); } catch (e) {} state.currentAudio = null; }
            if (btnElement) { btnElement.textContent = dscT('🔊 読み上げ'); btnElement.classList.remove('speaking'); }
            state.currentSpeakBtn = null;
            return;
        }
        if (state.currentSpeakBtn) {
            state.ttsGen++;
            state.ttsCancelled = true;
            if (state.ttsAbort) { try { state.ttsAbort.abort(); } catch (eA) {} state.ttsAbort = null; }
            _bgTtsStop();
            if (state.currentAudio) { try { state.currentAudio.pause(); } catch (e) {} state.currentAudio = null; }
            state.currentSpeakBtn.textContent = dscT('🔊 読み上げ');
            state.currentSpeakBtn.classList.remove('speaking');
            state.currentSpeakBtn = null;
        }
        // ★ bug1 / bug3 修复：先按「句子 → 引用句 → 字符脚本边界」切成有序语言段，
        //   每段的语言只由该段自身内容决定，混排句不会再被一个音色整句读掉。
        var ttsSegments = splitTTSLangSegments(text);
        // 注意：这里不先清洗。cleanTextForTTS 会把中文句号换成空格，
        // 清洗后 planTTSPieces 就切不出句子边界，首块会变成整段、出声变慢。
        // 清洗放到 planTTSPieces 里——先切段，再逐段按该段语言清洗。
        var ttsPlayList = [];
        for (var sgi = 0; sgi < ttsSegments.length; sgi++) {
            if (ttsSegments[sgi].text && /\S/.test(ttsSegments[sgi].text)) {
                ttsPlayList.push({ lang: ttsSegments[sgi].lang, text: ttsSegments[sgi].text });
            }
        }
        if (!ttsPlayList.length) { toast(dscT('読み上げる内容がありません'), 'info'); return; }
        state.ttsCancelled = false;
        var gen = ++state.ttsGen;     // ★ bug2：本轮朗读的代际号
        state.currentSpeakBtn = btnElement;
        var btnText = btnElement ? (btnElement.textContent || '🔊 読み上げ') : '🔊 読み上げ';
        if (btnElement) { btnElement.textContent = dscT('⏳ 読み込み中...'); btnElement.classList.add('speaking'); }
        try {
            // 固定走浏览器前端朗读：Termux 后端播放器在后台会被系统
            // 杀死，无法保证完整读完；不再在运行期调用后端播放。
            await playTTSChunks(ttsPlayList, btnElement, null, gen);
        } catch (err) {
            console.error('[DSC] TTS 失敗:', err);
            var ttsErrMsg = String((err && err.message) || '');
            if (ttsErrMsg === '__tts_backend_failed__') {
                toast(dscT('読み上げに失敗'), 'error');
            } else {
                toast(dscErrText('読み上げに失敗: ', ttsErrMsg), 'error');
            }
        } finally {
            // ★ bug2：只有「本轮仍然是最新一代」时才恢复按钮，
            //   否则会把用户刚点开的新一轮朗读的按钮状态覆盖掉。
            if (gen === state.ttsGen) {
                _bgTtsClear(gen);
                if (btnElement) {
                    btnElement.textContent = btnText;
                    btnElement.classList.remove('speaking');
                }
                state.ttsAbort = null;
                state.currentAudio = null;
                state.currentSpeakBtn = null;
                state.ttsCancelled = false;
            }
        }
    }

    async function openApp() {
        var app = $('deepseekChatApp');
        if (!app) return;
        app.classList.add('open');
        document.body.style.overflow = 'hidden';
        updateAdvancedUI();
        updateLevelUI(state.reasoningLevel);
        updateLongTextUI();
        // ① まずスナップショットを画面表示：前回のセッション一覧 + 直近 1 ページのメッセージを同期描画（ネットワークを待たない）
        paintFromSnapshot();
        try {
            // ② バックグラウンドで照合：実際のセッション一覧を取得（バックエンドが updatedAt 降順で並べ、最新が先頭）
            await loadSessions();
            // ③ 修正：開いたときは常に「最新セッション」へ切り替え、古い／最古の現在セッションに留まらない
            if (state.sessions.length > 0) {
                state.currentSessionId = state.sessions[0].id;
                await loadMessages();
            } else {
                await createSession();
            }
            renderSessions();
            updateTitle();
            if (typeof window.dsLoadFiles === 'function') window.dsLoadFiles();
        } catch (e) { console.error('[DSC] openApp エラー:', e); }
        /* 自動フォーカスを廃止し、未タップで入力メソッドが開くのを防ぐ */
    }

    function closeApp() {
        var app = $('deepseekChatApp');
        if (app) app.classList.remove('open');
        document.body.style.overflow = '';
        state.ttsCancelled = true;
        _bgTtsStop();
        if (state.currentAudio) { try { state.currentAudio.pause(); } catch (e) {} state.currentAudio = null; }
        if (state.currentSpeakBtn) {
            state.currentSpeakBtn.textContent = dscT('🔊 読み上げ');
            state.currentSpeakBtn.classList.remove('speaking');
            state.currentSpeakBtn = null;
        }
        closeSidebar();
        closeSettings();
        closePlusMenu();
        closeRenameDialog();
        closeLevelDialog();
        closeGlobalSearch();
        var novelOverlay = $('dscNovelOverlay');
        if (novelOverlay) novelOverlay.classList.remove('open');
        var fp = $('dscFilesPanel');
        if (fp) fp.classList.remove('open');
    }

    // ★ 折叠代码块时保持视口位置
    //   代码块展开时可达数千 px，点「收起代码」后整块高度骤降，
    //   浏览器会把被撑大的 scrollTop 夹到新的最大值（等于直接甩到底部），
    //   用户眼睛所在的位置就飞出屏幕外。这里以被点的按钮为锚点，
    //   切换后按位移补偿滚动容器，使按钮在视口中的位置保持不变。
    function dscFoldScrollParent(el) {
        for (var p = el && el.parentNode; p && p.nodeType === 1; p = p.parentNode) {
            var oy = '';
            try { oy = window.getComputedStyle(p).overflowY; } catch (e) { oy = ''; }
            if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
                p.scrollHeight > p.clientHeight + 1) return p;
        }
        return null;
    }

    function dscToggleCodeFold(foldBtn) {
        if (!foldBtn) return;
        var block = foldBtn.closest('.dsc-code-block');
        var key = foldBtn.getAttribute('data-code-key') || '';
        var wasCollapsed = !!(block && block.classList.contains('is-collapsed'));
        var scroller = dscFoldScrollParent(foldBtn);
        var anchorY = scroller ? foldBtn.getBoundingClientRect().top : 0;

        if (block) block.classList.toggle('is-collapsed', !wasCollapsed);
        if (key) {
            if (wasCollapsed) window.__dscCodeOpen[key] = 1;
            else delete window.__dscCodeOpen[key];
        }
        foldBtn.textContent = wasCollapsed ? dscT('コードを畳む') : dscT('コードを開く');

        if (!scroller) return;
        var dy = foldBtn.getBoundingClientRect().top - anchorY;
        if (dy) scroller.scrollTop = scroller.scrollTop + dy;

        // 兜底：若滚动已被夹到极限、折叠块仍在视口外，就把它拉回视口内
        var sr = scroller.getBoundingClientRect();
        var br = block ? block.getBoundingClientRect() : null;
        if (br && (br.bottom < sr.top + 8 || br.top > sr.bottom - 8)) {
            scroller.scrollTop = scroller.scrollTop + (br.bottom - sr.bottom) + 8;
        }
    }

    function bindMessagesScroll() {
        var wrap = $('dscMessages');
        if (!wrap) return;
        // ★ KI-001：用户一动滚动区，就丢掉排队中的追底
        wrap.addEventListener('wheel', dscCancelPendingScroll, { passive: true });
        wrap.addEventListener('touchstart', dscCancelPendingScroll, { passive: true });

        // ★ 流式追従の可否は「距離」ではなく「実操作の向き」で決める。
        //   上方向の操作＝読み返したい、下方向／最下部到達＝追従に戻す。
        wrap.addEventListener('wheel', function (e) {
            if (!e) return;
            if (e.deltaY < 0) state.dscUserUp = true;
            else if (isNearBottom(wrap, NEAR_BOTTOM_THRESHOLD)) state.dscUserUp = false;
        }, { passive: true });
        wrap.addEventListener('touchstart', function (e) {
            var y = (e && e.touches && e.touches[0]) ? e.touches[0].clientY : null;
            state.dscTouchY = y;
        }, { passive: true });
        wrap.addEventListener('touchmove', function (e) {
            var y = (e && e.touches && e.touches[0]) ? e.touches[0].clientY : null;
            if (y == null || state.dscTouchY == null) return;
            // 指を下へ動かす＝上方向スクロール（コンテンツは上へ流れる）
            if (y - state.dscTouchY > 6) state.dscUserUp = true;
            state.dscTouchY = y;
        }, { passive: true });
        wrap.addEventListener('touchend', function () {
            state.dscTouchY = null;
            // 復帰は「ほぼ最下部」まで戻したときだけ（160px だと軽く上へ触れただけで
            // 追従に戻ってしまい、読み返しが成立しない）
            if (isNearBottom(wrap, 60)) state.dscUserUp = false;
        }, { passive: true });
        wrap.addEventListener('scroll', function () {
            if (isNearBottom(wrap, 60)) state.dscUserUp = false;
        }, { passive: true });
        wrap.addEventListener('scroll', function () {
            if (state.scrollTick) return;
            state.scrollTick = true;
            requestAnimationFrame(function () {
                state.scrollTick = false;
                if (wrap.scrollTop < SCROLL_TOP_THRESHOLD && state.renderedStart > 0) {
                    loadOlderMessages();
                }
            });
        }, { passive: true });
    }

    function bindEvents() {
        function bind(id, event, fn) {
            var el = $(id);
            if (el) el.addEventListener(event, fn);
            else console.warn('[DSC] 見つかりません #' + id);
        }

        ensureAdvancedBtn();
        ensureLongTextBtn();
        ensureNovelBtn();
        ensureToolModeBtn();

        // 上部バー「その他」メニュー（二次機能ボタンの集約）
        var moreBtn = $('dscMoreBtn');
        var moreMenu = $('dscMoreMenu');
        if (moreBtn && moreMenu) {
            moreBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                var open = moreMenu.classList.toggle('open');
                moreBtn.classList.toggle('more-active', open);
            });
            moreMenu.addEventListener('click', function (e) {
                if (e.target.closest('.dsc-more-item')) {
                    moreMenu.classList.remove('open');
                    moreBtn.classList.remove('more-active');
                }
            });
            document.addEventListener('click', function (e) {
                if (!moreMenu.classList.contains('open')) return;
                if (moreMenu.contains(e.target) || moreBtn.contains(e.target)) return;
                moreMenu.classList.remove('open');
                moreBtn.classList.remove('more-active');
            });
        }

        bind('dscAdvancedBtn', 'click', toggleAdvancedMode);

        var ltBtn = $('dscLongTextBtn');
        var ltDialogOpening = false;
        if (ltBtn) {
            ltBtn.addEventListener('click', function (e) {
                e.preventDefault(); e.stopPropagation();
                if (ltDialogOpening) return;
                ltDialogOpening = true;
                simpleConfirm('📚 長文モードは提供終了しました', 'サービス提供元の制限により、長文モードは終了しました。ご了承ください。「📖 小説モード」で約 3 万字の長編を生成できます。').then(function () {
                    ltDialogOpening = false;
                });
            });
        }

        bind('dscNovelModeBtn', 'click', function (e) {
            e.preventDefault(); e.stopPropagation(); openNovelDialog();
        });

        bind('dscToolModeBtn', 'click', function () {
            // 工具模式与联网搜索/百科可以同时开启，不再互相强制关闭。
            state.enableTools = !state.enableTools;
            updateToolUI();
            updateLevelUI(state.reasoningLevel);
            saveToolState();
            toast(dscT(state.enableTools ? '🤖 自律エージェントをオンにしました（最大 50 億ラウンド）' : '🤖 自律エージェントをオフにしました'), 'info');
        });

        bind('dscCloseBtn', 'click', closeApp);
        bind('dscNewBtn', 'click', createSession);
        bind('dscSettingsBtn', 'click', openSettings);
        bindCosplayEvents();

    // ================= 数据备份：备份整个 Kewe data 目录 =================
    var DSC_BACKUP_COPY = {
        zh: { title: '数据备份', sub: '备份整个 Kewe data 目录：包含所有账号、登录用户表、会话令牌、知识库与文件，恢复后不会因缺少用户表而登录失败。',
            accountLabel: '当前登录账号', scopeLabel: '备份范围',
            scopeData: '整个 data/ 目录（data/auth、data/users、ds_files、knowledge 等全量数据）',
            note: '备份包保留 data/ 顶层结构；恢复时整体替换 data/，不再只覆盖单个账号。',
            running: '正在打包整个 data 目录，请稍候…', started: '备份已开始，请查看下载目录',
            cancel: '取消', start: '开始备份', noAccount: '未获取到登录账号，请重新登录后再备份',
            unknown: '未知账号', scoped: '整库备份' },
        ja: { title: 'データバックアップ', sub: 'Kewe の data ディレクトリ全体をバックアップします。全アカウント、ログインユーザー表、セッショントークン、ナレッジとファイルを含み、ユーザー表不足によるログイン失敗を防ぎます。',
            accountLabel: '現在のログインアカウント', scopeLabel: 'バックアップ範囲',
            scopeData: 'data/ 全体（data/auth、data/users、ds_files、knowledge など）',
            note: 'バックアップは data/ の階層を保持し、復元時は data/ 全体を置換します。単一アカウントだけを上書きしません。',
            running: 'data ディレクトリ全体をまとめています。しばらくお待ちください…', started: 'バックアップを開始しました。ダウンロード先を確認してください',
            cancel: 'キャンセル', start: 'バックアップ開始', noAccount: 'ログインアカウントを取得できません。再ログインしてから実行してください',
            unknown: '不明なアカウント', scoped: '全体バックアップ' },
        en: { title: 'Data backup', sub: 'Backs up the entire Kewe data directory: all accounts, the login user table, session tokens, knowledge, and files. Restoring will not leave you unable to log in due to a missing user table.',
            accountLabel: 'Signed-in account', scopeLabel: 'Backup scope',
            scopeData: 'The entire data/ directory (data/auth, data/users, ds_files, knowledge, etc.)',
            note: 'The archive keeps the data/ top-level layout; restore replaces the whole data/ directory instead of only one account.',
            running: 'Packaging the entire data directory, please wait…', started: 'Backup started. Check your downloads folder',
            cancel: 'Cancel', start: 'Start backup', noAccount: 'No signed-in account found. Please sign in again before backing up',
            unknown: 'Unknown account', scoped: 'Full data backup' },
        ko: { title: '데이터 백업', sub: 'Kewe data 디렉터리 전체를 백업합니다. 모든 계정, 로그인 사용자 테이블, 세션 토큰, 지식과 파일을 포함하며 사용자 테이블 누락으로 인한 로그인 실패를 방지합니다.',
            accountLabel: '현재 로그인 계정', scopeLabel: '백업 범위',
            scopeData: 'data/ 전체(data/auth, data/users, ds_files, knowledge 등)',
            note: '백업은 data/ 최상위 구조를 유지하며, 복원 시 data/ 전체를 교체합니다. 단일 계정만 덮어쓰지 않습니다.',
            running: 'data 디렉터리 전체를 패키징하는 중입니다. 잠시 기다려 주세요…', started: '백업이 시작되었습니다. 다운로드 폴더를 확인하세요',
            cancel: '취소', start: '백업 시작', noAccount: '로그인 계정을 확인할 수 없습니다. 다시 로그인한 후 백업하세요',
            unknown: '알 수 없는 계정', scoped: '전체 백업' },
        ru: { title: 'Резервная копия данных', sub: 'Копируется весь каталог Kewe data: все учётные записи, таблица пользователей, токены сессий, знания и файлы. После восстановления вход не сломается из-за отсутствия таблицы пользователей.',
            accountLabel: 'Текущая учётная запись', scopeLabel: 'Объём копии',
            scopeData: 'Весь каталог data/ (data/auth, data/users, ds_files, knowledge и т.д.)',
            note: 'Архив сохраняет структуру data/; восстановление заменяет весь data/, а не только одну учётную запись.',
            running: 'Упаковываем весь каталог data, подождите…', started: 'Копирование началось. Проверьте папку загрузок',
            cancel: 'Отмена', start: 'Начать копирование', noAccount: 'Учётная запись не найдена. Войдите снова и повторите попытку',
            unknown: 'Неизвестная учётная запись', scoped: 'Полная копия данных' },
        fr: { title: 'Sauvegarde des données', sub: 'Sauvegarde tout le répertoire Kewe data : tous les comptes, la table des utilisateurs, les jetons de session, les connaissances et les fichiers. La restauration ne provoquera pas d’échec de connexion dû à une table utilisateurs manquante.',
            accountLabel: 'Compte connecté', scopeLabel: 'Périmètre de sauvegarde',
            scopeData: 'Tout le répertoire data/ (data/auth, data/users, ds_files, knowledge, etc.)',
            note: 'L’archive conserve la structure data/ ; la restauration remplace tout data/, pas seulement un compte.',
            running: 'Compression de tout le répertoire data, veuillez patienter…', started: 'Sauvegarde lancée. Consultez votre dossier de téléchargements',
            cancel: 'Annuler', start: 'Démarrer la sauvegarde', noAccount: 'Aucun compte connecté. Reconnectez-vous avant de sauvegarder',
            unknown: 'Compte inconnu', scoped: 'Sauvegarde complète' }
    };
    function dscBackupCopy() {
        var lang = 'zh';
        try { lang = String((window.I18N && I18N.getLang && I18N.getLang()) || 'zh').slice(0, 2); } catch (e) { lang = 'zh'; }
        return DSC_BACKUP_COPY[lang] || DSC_BACKUP_COPY.zh;
    }
    function currentKeweAccount() {
        try {
            if (window.KeweAuth && typeof KeweAuth.user === 'function') return KeweAuth.user();
        } catch (e) {}
        return null;
    }
    function closeBackupDialog() {
        var ov = $('dscBackupOverlay');
        if (ov) ov.remove();
    }
    function startAccountBackup(accountId, accountName) {
        var c = dscBackupCopy();
        if (!accountId) { toast(c.noAccount); return; }
        if (state.backupRunning) { toast(c.running, 'info'); return; }
        state.backupRunning = true;
        closeBackupDialog();
        toast(c.running, 'info');
        var url = '/api/backup?type=data&account=' + encodeURIComponent(accountId) + '&_t=' + Date.now();
        var a = document.createElement('a');
        a.href = url;
        a.download = 'kewe-backup-' + String(accountName || accountId).replace(/[^\w.-]+/g, '_') + '.tar.gz';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
            if (a.parentNode) { a.parentNode.removeChild(a); }
            state.backupRunning = false;
            toast('✅ ' + c.started, 'success');
        }, 1500);
    }
    function openBackupDialog() {
        var c = dscBackupCopy();
        closeBackupDialog();
        var u = currentKeweAccount();
        var name = '';
        var id = '';
        if (u) {
            name = String(u.username || u.name || u.email || '').trim();
            id = String(u.id || '').trim();
        }
        if (!name || !id) { toast(c.noAccount); return; }
        var ov = document.createElement('div');
        ov.className = 'dsc-modal-overlay';
        ov.id = 'dscBackupOverlay';
        ov.innerHTML = '<div class="dsc-modal dsc-backup-modal" role="dialog" aria-modal="true">' +
            '<div class="dsc-modal-title">📦 ' + c.title + '</div>' +
            '<div class="dsc-modal-sub" style="line-height:1.6;">' + c.sub + '</div>' +
            '<div class="dsc-backup-account"><div class="dsc-backup-label">' + c.accountLabel + '</div>' +
            '<div class="dsc-backup-name" id="dscBackupAccountName"></div><div class="dsc-backup-badge">' + c.scoped + '</div></div>' +
            '<div class="dsc-backup-scope"><div class="dsc-backup-label">' + c.scopeLabel + '</div><div id="dscBackupScopeText"></div></div>' +
            '<div class="dsc-backup-note" id="dscBackupNote"></div>' +
            '<div class="dsc-modal-footer">' +
            '<button type="button" class="dsc-btn ghost" id="dscBackupCancel"></button>' +
            '<button type="button" class="dsc-btn primary" id="dscBackupStart"></button>' +
            '</div></div>';
        document.body.appendChild(ov);
        $('dscBackupAccountName').textContent = '@' + name;
        $('dscBackupScopeText').textContent = c.scopeData;
        $('dscBackupNote').textContent = c.note;
        $('dscBackupCancel').textContent = c.cancel;
        $('dscBackupStart').textContent = c.start;
        $('dscBackupCancel').onclick = closeBackupDialog;
        $('dscBackupStart').onclick = function () { startAccountBackup(id, name); };
        ov.addEventListener('click', function (e) { if (e.target === ov) closeBackupDialog(); });
        requestAnimationFrame(function () { ov.classList.add('open'); });
    }

    // ================= 検索画像キャッシュ：ワンクリック消去 =================
    function dscCloseImgCacheDialog() {
        var ov = $('dscImgCacheClearOverlay');
        if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
    }
    function dscImgCacheStatus(text, cls) {
        var el = $('dscImgCacheStatus');
        if (!el) return;
        el.textContent = text || '';
        el.className = 'dsc-cache-status' + (cls ? ' ' + cls : '');
    }
    // 検索画像「短链登记表」の割合消去：10 / 20 / 50 / 75 / 100 % のワンタップ
    // と、1〜100 の任意割合（custom）。消えるのは `?h=<hash>` の「期限切れ」
    // （7 日以上アクセスがない）登記条目だけで、期限内の条目はどの割合を選んでも
    // 消えない。画像バイトはローカルに落とさない。
    // ★ 割合ボタンは 5 個を 1 行の等幅グリッドに並べる（100% だけが 2 行目に
    //   落ちて孤立するのを防ぐ）。ボタンは枠＋塗りで「押せるボタン」に見せ、
    //   中の塗りは --fill の割合ぶんだけ左から伸びる（10% はうっすら →
    //   100% は赤）。数字だけの素っ気ない文字列にしない。
    function dscOpenImgCacheDialog() {
        if ($('dscImgCacheClearOverlay')) return;
        var pcts = [10, 20, 50, 75, 100];
        var pctClearLbl = dscT('割合で消去');
        var btns = '';
        for (var i = 0; i < pcts.length; i++) {
            var pv = pcts[i];
            btns += '<button type="button" class="dsc-btn dsc-imgcache-pct' + (pv >= 100 ? ' is-all' : '') + '"' +
                ' data-pct="' + pv + '" style="--fill:' + pv + '%"' +
                ' title="' + pv + '% · ' + pctClearLbl + '"' +
                ' aria-label="' + pv + '% · ' + pctClearLbl + '">' + pv + '%</button>';
        }
        var ov = document.createElement('div');
        ov.className = 'dsc-modal-overlay open';
        ov.id = 'dscImgCacheClearOverlay';
        ov.innerHTML = '<div class="dsc-modal" role="dialog" aria-modal="true" style="max-width:460px;">' +
            '<div class="dsc-modal-title">🧹 ' + dscT('画像キャッシュを消去') + '</div>' +
            '<div class="dsc-modal-sub" style="line-height:1.6;">' + dscT('期限切れ（7 日以上アクセスがない）の画像リンクだけを割合で消去します。期限内の画像は消えません。消した短縮リンクは無効になり、画像は再読み込みできなくなります。画像そのものはローカルに保存されません。') + '</div>' +
            '<div class="dsc-imgcache-pcts" role="group" aria-label="' + pctClearLbl + '">' + btns + '</div>' +
            '<div class="dsc-imgcache-custom">' +
            '<input type="number" min="1" max="100" step="1" class="dsc-imgcache-input" id="dscImgCachePctInput" placeholder="' + dscT('割合（1〜100）') + '">' +
            '<button type="button" class="dsc-btn primary" id="dscImgCacheCustomOk">' + dscT('割合で消去') + '</button>' +
            '</div>' +
            '<div class="dsc-modal-footer">' +
            '<button type="button" class="dsc-btn ghost" id="dscImgCacheClearCancel">' + dscT('キャンセル') + '</button>' +
            '</div></div>';
        document.body.appendChild(ov);
        $('dscImgCacheClearCancel').onclick = dscCloseImgCacheDialog;
        var pctBtns = ov.querySelectorAll('.dsc-imgcache-pct');
        for (var j = 0; j < pctBtns.length; j++) {
            (function (btn) {
                btn.onclick = function () { dscRunImgCacheClear(Number(btn.getAttribute('data-pct')) || 100); };
            })(pctBtns[j]);
        }
        $('dscImgCacheCustomOk').onclick = function () {
            var el = $('dscImgCachePctInput');
            var raw = el ? String(el.value || '').trim() : '';
            var v = Number(raw);
            if (!/^\d+$/.test(raw) || v < 1 || v > 100) {
                toast(dscT('割合は 1〜100 の整数で入力してください'), 'error');
                return;
            }
            dscRunImgCacheClear(v);
        };
        ov.addEventListener('click', function (e) { if (e.target === ov) dscCloseImgCacheDialog(); });
    }
    // 清空缓存后，页面上已渲染的搜索图片还握着浏览器的旧副本（DOM 已存在，
    // 浏览器不会再发请求）。给它们换个带时间戳的地址重新请求一遍：服务端
    // `.url` 已被删掉，新请求会 400 → onerror → 「图片加载失败」，用户马上
    // 看到清空的结果，而不是等浏览器缓存自己过期。
    function dscReloadRenderedSearchImages() {
        try {
            var imgs = document.querySelectorAll('img.dsc-md-img');
            for (var i = 0; i < imgs.length; i++) {
                var s = imgs[i].getAttribute('src') || '';
                if (s.indexOf('/api/doubao/search/image') !== 0) continue;
                var sep = s.indexOf('?') >= 0 ? '&' : '?';
                imgs[i].src = s + sep + 'v=' + Date.now();
            }
        } catch (e) {}
    }
    function dscRunImgCacheClear(percent) {
        percent = Math.floor(Number(percent) || 100);
        if (percent < 1) percent = 1;
        if (percent > 100) percent = 100;
        var ov = $('dscImgCacheClearOverlay');
        if (ov && ov.getAttribute('data-running') === '1') return;
        if (ov) ov.setAttribute('data-running', '1');
        dscImgCacheStatus(dscT('消去中…') + ' ' + percent + '%', '');
        fetch('/api/doubao/search/image/clear', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ percent: percent })
        })
            .then(function (res) {
                return res.text().then(function (txt) {
                    var data = null;
                    try { data = JSON.parse(txt); } catch (e) {}
                    return { status: res.status, data: data || {} };
                });
            })
            .then(function (r) {
                var d = r.data || {};
                if (r.status !== 200 || d.ok !== true) {
                    var failed = Number(d.failed) || 0;
                    var msg = failed > 0
                        ? dscT('⚠️ 一部のファイルを削除できませんでした（{0} 件）', failed)
                        : dscT('⚠️ 画像キャッシュを消去できませんでした（HTTP {0}）', r.status);
                    toast(msg, 'error');
                    dscImgCacheStatus(msg, 'err');
                    dscCloseImgCacheDialog();
                    return;
                }
                var rm = d.removed || {};
                var removed = Number(rm.entries != null ? rm.entries : rm.total) || 0;
                var expiredTotal = Number(d.expiredTotal);
                if (!isFinite(expiredTotal)) expiredTotal = removed;
                if (d.nothingToClear === true || removed === 0) {
                    // 过期（7 天没被访问）的登记一条都没有：不删任何东西，只提示。
                    var none = dscT('消去できる画像はありません');
                    toast(none, 'info');
                    dscImgCacheStatus(none, '');
                    dscCloseImgCacheDialog();
                    return;
                }
                var okMsg = dscT('✅ 期限切れの画像キャッシュを消去しました：{0}% → 期限切れ登録 {1}/{2} 件を削除', Number(d.percent) || percent, removed, expiredTotal);
                toast(okMsg, 'success');
                dscImgCacheStatus(okMsg, 'ok');
                dscReloadRenderedSearchImages();
                dscCloseImgCacheDialog();
            })
            .catch(function () {
                var errMsg = dscT('⚠️ 画像キャッシュを消去できませんでした（HTTP {0}）', 0);
                toast(errMsg, 'error');
                dscImgCacheStatus(errMsg, 'err');
                dscCloseImgCacheDialog();
            });
    }

        bind('dscBackupBtn', 'click', openBackupDialog);
        bind('dscImgCacheClearBtn', 'click', dscOpenImgCacheDialog);
        bind('dscSidebarToggle', 'click', toggleSidebar);
        bind('dscSidebarOverlay', 'click', closeSidebar);

        bind('dscWebSearchBtn', 'click', function () {
            state.webSearch = !state.webSearch;
            updateToolUI();
            saveToolState();
            toast(dscT(state.webSearch ? '🌐 スーパー検索をオンにしました' : '🌐 スーパー検索をオフにしました'), 'info');
        });

        bind('dscDeepThinkBtn', 'click', function () {
            state.deepThink = !state.deepThink;
            if (!state.advancedMode) {
                state.reasoningLevel = state.deepThink ? FORCED_LEVEL : DEFAULT_LEVEL;
                state.tempLevel = state.reasoningLevel;
                updateLevelUI(state.reasoningLevel);
            }
            updateToolUI();
            saveToolState();
            toast(dscT(state.deepThink ? '🧠 深い思考をオンにしました' : '🧠 深い思考をオフにしました'), 'info');
        });

        bind('dscLevelBtn', 'click', openLevelDialog);
        bind('dscReflectBtn', 'click', openReflectDialog);
        bind('dscLevelCancel', 'click', closeLevelDialog);
        bind('dscLevelSave', 'click', saveLevelDialog);
        var lvRange = $('dscLevelRange');
        if (lvRange) {
            var syncTempLevel = function (e) {
                var v = dscClampLevel(e.target.value);
                state.tempLevel = v;
                updateLevelUI(v);
            };
            lvRange.addEventListener('input', syncTempLevel);
            // 移动端部分 WebView 只在松手时派发 change；一并同步，避免松手回弹。
            lvRange.addEventListener('change', syncTempLevel);
        }
        var lvOverlay = $('dscLevelOverlay');
        if (lvOverlay) {
            lvOverlay.addEventListener('click', function (e) {
                if (e.target === lvOverlay) closeLevelDialog();
            });
        }

        bind('dscNewlineBtn', 'click', function () {
            var ta = $('dscInput');
            if (!ta) return;
            var start = ta.selectionStart, end = ta.selectionEnd, val = ta.value;
            ta.value = val.substring(0, start) + '\n' + val.substring(end);
            ta.selectionStart = ta.selectionEnd = start + 1;
            ta.focus(); autoResize();
        });

        bind('dscRenameCancel', 'click', closeRenameDialog);
        bind('dscRenameSave', 'click', saveRenameDialog);
        var ro = $('dscRenameOverlay');
        if (ro) ro.addEventListener('click', function (e) { if (e.target === ro) closeRenameDialog(); });
        var ri = $('dscRenameInput');
        if (ri) {
            ri.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveRenameDialog(); }
                else if (e.key === 'Escape') closeRenameDialog();
            });
        }

        bind('dscPlusBtn', 'click', function (e) { e.stopPropagation(); togglePlusMenu(); });
        var pm = $('dscPlusMenu');
        if (pm) {
            pm.addEventListener('click', function (e) {
                var item = e.target.closest('.dsc-menu-item');
                if (!item) return;
                e.stopPropagation();
                triggerFileInput(item.dataset.type);
            });
        }
        document.addEventListener('click', function (e) {
            var pm2 = $('dscPlusMenu'), pb = $('dscPlusBtn');
            if (!pm2 || !pm2.classList.contains('open')) return;
            if (pm2.contains(e.target) || (pb && pb.contains(e.target))) return;
            closePlusMenu();
        });

        var msgsWrap = $('dscMessages');
        if (msgsWrap) {
            // ★ 翻訳ブロックのチャンネル切替：選択を保存し、そのメッセージを翻訳し直す
            msgsWrap.addEventListener('change', function (e) {
                var selEl = e.target && e.target.closest ? e.target.closest('.dsc-trans-dim') : null;
                if (!selEl) return;
                var hostEl = selEl.closest('.dsc-msg');
                var cIdx = parseInt(hostEl && hostEl.dataset.idx, 10);
                if (isNaN(cIdx)) return;
                var cMsg = state.messages[cIdx];
                if (!cMsg) return;
                var prevDim = dscNormTransDim(cMsg._translationDim) || 'db';
                var nextDim = dscSetTransDim(selEl.value);
                var cBtn = hostEl.querySelector('.dsc-msg-translate-btn');
                translateMessage(cIdx, cBtn, nextDim, true).then(function (ok) {
                    // 失敗時は選択を元のチャンネルへ戻す（表示と実体の不一致を防ぐ）
                    if (ok) return;
                    try { selEl.value = prevDim; dscSetTransDim(prevDim); } catch (e) {}
                });
            });
            msgsWrap.addEventListener('click', function (e) {
                var sentinel = e.target.closest('.dsc-load-more-sentinel');
                if (sentinel) { e.stopPropagation(); loadOlderMessages(); return; }

                // コードブロックの折りたたみ（任务四：折叠交互）
                var foldBtn = e.target.closest('.dsc-code-fold');
                if (foldBtn) {
                    e.stopPropagation();
                    dscToggleCodeFold(foldBtn);
                    return;
                }
                var codeBtn = e.target.closest('.dsc-code-copy');
                if (codeBtn) {
                    e.stopPropagation();
                    var b64 = codeBtn.getAttribute('data-raw') || '';
                    var rawCode = b64 ? b64DecodeUnicode(b64) : '';
                    if (!rawCode) {
                        var block0 = codeBtn.closest('.dsc-code-block');
                        var codeEl0 = block0 ? block0.querySelector('code') : null;
                        rawCode = codeEl0 ? codeEl0.textContent : '';
                    }
                    copyToClipboard(rawCode);
                    var orig = codeBtn.textContent;
                    codeBtn.textContent = '✅ ' + dscT('コピーしました');
                    codeBtn.classList.add('copied');
                    setTimeout(function () { codeBtn.textContent = orig; codeBtn.classList.remove('copied'); }, 1600);
                    return;
                }
                var transSpeakBtn = e.target.closest('.dsc-trans-speak-btn');
                if (transSpeakBtn) {
                    e.stopPropagation();
                    var trSpeakB64 = transSpeakBtn.getAttribute('data-raw') || '';
                    var trSpeakRaw = trSpeakB64 ? b64DecodeUnicode(trSpeakB64) : '';
                    if (!trSpeakRaw) {
                        var trSpeakBox = transSpeakBtn.closest('.dsc-msg-translation');
                        var trSpeakBody = trSpeakBox ? trSpeakBox.querySelector('.dsc-trans-body') : null;
                        trSpeakRaw = trSpeakBody ? trSpeakBody.textContent : '';
                    }
                    if (!trSpeakRaw) { toast(dscT('読み上げる内容がありません'), 'info'); return; }
                    speakMessage(trSpeakRaw, transSpeakBtn);
                    return;
                }
                var transCopyBtn = e.target.closest('.dsc-trans-copy-btn');
                if (transCopyBtn) {
                    e.stopPropagation();
                    var trB64 = transCopyBtn.getAttribute('data-raw') || '';
                    var trRaw = trB64 ? b64DecodeUnicode(trB64) : '';
                    if (!trRaw) {
                        var trBoxEl = transCopyBtn.closest('.dsc-msg-translation');
                        var trBodyEl = trBoxEl ? trBoxEl.querySelector('.dsc-trans-body') : null;
                        trRaw = trBodyEl ? trBodyEl.textContent : '';
                    }
                    copyToClipboard(trRaw);
                    var trOrigHtml = transCopyBtn.innerHTML;
                    transCopyBtn.innerHTML = '✅ ' + dscT('コピーしました');
                    transCopyBtn.classList.add('copied');
                    setTimeout(function () { transCopyBtn.innerHTML = trOrigHtml; transCopyBtn.classList.remove('copied'); }, 1600);
                    return;
                }
                var continueBtn = e.target.closest('.dsc-msg-continue-btn');
                if (continueBtn) {
                    e.stopPropagation();
                    var cIdx = parseInt(continueBtn.dataset.idx, 10);
                    if (!isNaN(cIdx)) continueGeneration(cIdx);
                    return;
                }
                var trBtn = e.target.closest('.dsc-msg-translate-btn');
                if (trBtn) {
                    e.stopPropagation();
                    var tIdx = parseInt(trBtn.dataset.idx, 10);
                    if (!isNaN(tIdx)) translateMessage(tIdx, trBtn);
                    return;
                }
                var copyBtn = e.target.closest('.dsc-msg-copy-btn');
                if (copyBtn) {
                    e.stopPropagation();
                    var idx = parseInt(copyBtn.dataset.idx, 10);
                    var m = state.messages[idx];
                    if (m) {
                        copyToClipboard(dscMsgBubbleText(m));
                        var orig2 = copyBtn.textContent;
                        copyBtn.textContent = dscT('✅ コピーしました');
                        copyBtn.classList.add('copied');
                        setTimeout(function () { copyBtn.textContent = orig2; copyBtn.classList.remove('copied'); }, 1600);
                    }
                    return;
                }
                var speakBtn = e.target.closest('.dsc-msg-speak-btn');
                if (speakBtn) {
                    e.stopPropagation();
                    var sIdx = parseInt(speakBtn.dataset.idx, 10);
                    var sMsg = state.messages[sIdx];
                    if (sMsg && sMsg.content) speakMessage(sMsg.content, speakBtn);
                    return;
                }
                var loadFull = e.target.closest('.dsc-think-load-full');
                if (loadFull) {
                    e.stopPropagation();
                    loadFullReasoning(loadFull);
                    return;
                }
                var header = e.target.closest('.dsc-think-header');
                if (header) {
                    var panel = header.closest('.dsc-think-panel');
                    if (panel) {
                        var willOpen = !panel.classList.contains('open');
                        panel.classList.toggle('open');
                        // ★ 展開したら最新の思考が見えるよう最下部へ寄せる
                        //   （DeepSeek / 豆包 の思考欄と同じ挙動）
                        if (willOpen) {
                            var tb = panel.querySelector('.dsc-think-body');
                            if (tb) {
                                tb.scrollTop = tb.scrollHeight;
                                setTimeout(function () { tb.scrollTop = tb.scrollHeight; }, 340);
                            }
                        }
                    }
                    return;
                }
            });
            bindMessagesScroll();
        }

        var sl = $('dscSessionList');
        if (sl) {
            sl.addEventListener('click', function (e) {
                var renameBtn = e.target.closest('[data-rename]');
                var refBtn = e.target.closest('[data-ref]');
                var del = e.target.closest('[data-del]');
                var item = e.target.closest('.dsc-session-item');
                if (!item) return;
                var id = item.dataset.id;
                if (renameBtn && !state.selectMode) { e.stopPropagation(); renameSession(id); return; }
                if (refBtn && !state.selectMode) { copySessionReference(id, refBtn, e); return; }
                if (del && !state.selectMode) deleteSession(id, e);
                else selectSession(id);
            });
            sl.addEventListener('dblclick', function (e) {
                if (state.selectMode) return;
                if (e.target.closest('[data-del]') || e.target.closest('[data-rename]')) return;
                var item = e.target.closest('.dsc-session-item');
                if (!item) return;
                renameSession(item.dataset.id);
            });
        }

        bind('dscSelectModeBtn', 'click', function () {
            state.selectMode = !state.selectMode;
            if (!state.selectMode) state.checkedIds = {};
            renderSessions();
        });
        bind('dscBatchSelectAll', 'change', function (e) {
            var filtered = getFilteredSessions();
            if (e.target.checked) filtered.forEach(function (s) { state.checkedIds[s.id] = true; });
            else filtered.forEach(function (s) { delete state.checkedIds[s.id]; });
            renderSessions();
        });
        bind('dscBatchCancelBtn', 'click', function () {
            state.selectMode = false; state.checkedIds = {}; renderSessions();
        });
        bind('dscBatchDeleteBtn', 'click', batchDeleteSessions);
        bind('dscClearAllSessionsBtn', 'click', clearAllSessions);

        var ss = $('dscSessionSearch');
        if (ss) {
            // contenteditable 不参与表单填充，浏览器密码管理器不会把账号名写进来。
            ss.addEventListener('input', function () {
                state.searchQuery = (ss.textContent || '').replace(/\s+/g, ' ').trim();
                var rc = $('dscRegexCheckbox');
                state.useRegex = rc ? rc.checked : false;
                var rt = $('dscRegexToggle');
                if (rt) rt.classList.toggle('active', state.useRegex);
                var sc = $('dscSessionSearchClear');
                if (sc) sc.classList.toggle('visible', state.searchQuery.length > 0);
                renderSessions();
            });
            ss.addEventListener('paste', function (e) {
                e.preventDefault();
                var text = '';
                try { text = (e.clipboardData || window.clipboardData).getData('text/plain') || ''; } catch (e2) {}
                text = text.replace(/\s+/g, ' ').trim();
                if (text) {
                    var okPaste = false;
                    try { okPaste = document.execCommand('insertText', false, text); } catch (e3) {}
                    if (!okPaste) {
                        ss.textContent = (ss.textContent || '') + text;
                        try { ss.dispatchEvent(new Event('input', { bubbles: true })); } catch (e4) {}
                    }
                }
            });
            ss.addEventListener('keydown', function (e) {
                if (e.key === 'Enter') e.preventDefault();
                if (e.key === 'Escape') { clearSessionSearch(); ss.blur(); }
            });
            try {
                ss.setAttribute('data-placeholder', dscT('セッションを検索...'));
                ss.setAttribute('aria-label', dscT('セッションを検索...'));
            } catch (ePh) {}
        }
        bind('dscSessionSearchClear', 'click', clearSessionSearch);
        bind('dscSessionEmptyClear', 'click', clearSessionSearch);
        var rc2 = $('dscRegexCheckbox');
        if (rc2) {
            rc2.addEventListener('change', function () {
                state.useRegex = rc2.checked;
                var rt = $('dscRegexToggle');
                if (rt) rt.classList.toggle('active', state.useRegex);
                renderSessions();
            });
        }

        bind('dscSendBtn', 'click', onSendBtnClick);
        var inputEl = $('dscInput');
        if (inputEl) {
            inputEl.addEventListener('input', autoResize);
            inputEl.addEventListener('focus', function () { inputEl.placeholder = dscT('メッセージを送信'); });
            inputEl.addEventListener('blur', function () {
                if (inputEl.value.trim() === '') inputEl.placeholder = dscT('メッセージを送信、または長押しで話す');
            });
            inputEl.addEventListener('keydown', function (e) {
                // 2026-12-11：裸回车不再发送。输入法上标着「换行」的键派发的就是裸回车，
                // 一旦在这里 preventDefault，触屏键盘的换行键会被吃掉，用户只能去点界面上的换行按钮。
                // 桌面端保留 Ctrl / Cmd + Enter 发送，不占用裸回车。
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
                    e.preventDefault();
                    if (state.isSending) return;   // 生成中は Enter でも再送信しない。停止はボタンをタップ
                    sendMessage();
                }
            });
        }

        bind('dscSettingsClose', 'click', closeSettings);
        bind('dscSettingsCancel', 'click', closeSettings);
        bind('dscSettingsSave', 'click', saveSettings);
        var so = $('dscSettingsOverlay');
        if (so) so.addEventListener('click', function (e) { if (e.target === so) closeSettings(); });

        bind('dscConfirmOk', 'click', function () { if (state.confirmCb) state.confirmCb(true); });
        bind('dscConfirmCancel', 'click', function () { if (state.confirmCb) state.confirmCb(false); });
        var co = $('dscConfirmOverlay');
        if (co) co.addEventListener('click', function (e) {
            if (e.target === co && state.confirmCb) state.confirmCb(false);
        });

        document.addEventListener('keydown', function (e) {
            var app = $('deepseekChatApp');
            if (!app || !app.classList.contains('open')) return;
            if (e.key === 'Escape') {
                var novOverlay = $('dscNovelOverlay');
                if (novOverlay && novOverlay.classList.contains('open')) { novOverlay.classList.remove('open'); return; }
                var so2 = $('dscSettingsOverlay'), co2 = $('dscConfirmOverlay'),
                    ro2 = $('dscRenameOverlay'), lo2 = $('dscLevelOverlay'),
                    sb = $('dscSidebar'), pm2 = $('dscPlusMenu');
                if (so2 && so2.classList.contains('open')) closeSettings();
                else if (ro2 && ro2.classList.contains('open')) closeRenameDialog();
                else if (lo2 && lo2.classList.contains('open')) closeLevelDialog();
                else if (co2 && co2.classList.contains('open')) { if (state.confirmCb) state.confirmCb(false); }
                else if (pm2 && pm2.classList.contains('open')) closePlusMenu();
                else if (sb && sb.classList.contains('open')) closeSidebar();
            }
        });
    }
    
// ============================================================
// 全セッション全文検索（メモリキャッシュ + カーソルページング + スクロール読み込み）
// ============================================================

var searchState = {
    overlay: null,
    input: null,
    body: null,
    party: 'all',
    query: '',
    timer: null,
    offset: 0,
    limit: 50,
    total: 0,
    hasMore: false,
    loading: false,
    groupsOrder: [],
    groupsMap: {},   // sessionId -> { title, sessionId, hits, listEl }
};

function buildSearchOverlay() {
    if (searchState.overlay) return;
    var ov = document.createElement('div');
    ov.id = 'dscSearchOverlay';
    ov.className = 'dsc-search-overlay';
    ov.innerHTML =
        '<div class="dsc-search-card">' +
            '<div class="dsc-search-head">' +
                '<div class="dsc-search-input-wrap">' +
                    '<input type="text" id="dscGlobalSearchInput" placeholder="' + dscT('すべてのセッションのメッセージを検索…') + '" autocomplete="off">' +
                    '<button class="dsc-search-clear" id="dscGlobalSearchClear" type="button">✕</button>' +
                '</div>' +
                '<button class="dsc-search-close" id="dscGlobalSearchClose" type="button" title="閉じる">✕</button>' +
            '</div>' +
            '<div class="dsc-search-party">' +
                '<button class="dsc-search-party-btn active" data-party="all">すべて</button>' +
                '<button class="dsc-search-party-btn" data-party="user">User</button>' +
                '<button class="dsc-search-party-btn" data-party="assistant">DeepSeek</button>' +
            '</div>' +
            '<div class="dsc-search-body" id="dscGlobalSearchBody">' +
                '<div class="dsc-search-hint">' + dscT('キーワードを入力して、すべての履歴セッションを検索') + '</div>' +
            '</div>' +
        '</div>';
    document.body.appendChild(ov);
    searchState.overlay = ov;
    searchState.input = ov.querySelector('#dscGlobalSearchInput');
    searchState.body = ov.querySelector('#dscGlobalSearchBody');

    ov.addEventListener('click', function (e) {
        if (e.target === ov) closeGlobalSearch();
    });
    ov.querySelector('#dscGlobalSearchClose').addEventListener('click', closeGlobalSearch);

    ov.querySelector('#dscGlobalSearchClear').addEventListener('click', function () {
        searchState.input.value = '';
        searchState.query = '';
        resetSearchState();
        searchState.body.innerHTML = '<div class="dsc-search-hint">' + dscT('キーワードを入力して、すべての履歴セッションを検索') + '</div>';
        searchState.input.focus();
    });

    ov.querySelectorAll('.dsc-search-party-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            ov.querySelectorAll('.dsc-search-party-btn').forEach(function (b) { b.classList.remove('active'); });
            btn.classList.add('active');
            searchState.party = btn.dataset.party;
            if (searchState.query) {
                resetSearchState();
                doGlobalSearch(searchState.query, false);
            }
        });
    });

    searchState.input.addEventListener('input', function () {
        var v = searchState.input.value.trim();
        searchState.query = v;
        clearTimeout(searchState.timer);
        if (!v) {
            resetSearchState();
            searchState.body.innerHTML = '<div class="dsc-search-hint">' + dscT('キーワードを入力して、すべての履歴セッションを検索') + '</div>';
            return;
        }
        searchState.timer = setTimeout(function () {
            resetSearchState();
            doGlobalSearch(v, false);
        }, 280);
    });

    searchState.input.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') closeGlobalSearch();
    });

    // 最下部までスクロールすると次ページを自動読み込み
    searchState.body.addEventListener('scroll', function () {
        if (!searchState.hasMore || searchState.loading) return;
        var b = searchState.body;
        if (b.scrollTop + b.clientHeight >= b.scrollHeight - 80) {
            doGlobalSearch(searchState.query, true);
        }
    });
}

function resetSearchState() {
    searchState.offset = 0;
    searchState.total = 0;
    searchState.hasMore = false;
    searchState.loading = false;
    searchState.groupsOrder = [];
    searchState.groupsMap = {};
}

function ensureGlobalSearchBtn() {
    var btn = document.getElementById('dscGlobalSearchBtn');
    if (!btn) return;
    if (btn.__bound) return;
    btn.__bound = true;
    btn.addEventListener('click', openGlobalSearch);
}

function openGlobalSearch() {
    buildSearchOverlay();
    searchState.overlay.classList.add('open');
    setTimeout(function () { searchState.input.focus(); }, 80);
}

function closeGlobalSearch() {
    if (searchState.overlay) searchState.overlay.classList.remove('open');
}

async function doGlobalSearch(q, append) {
    if (searchState.loading) return;
    searchState.loading = true;

    if (!append) {
        searchState.body.innerHTML = '<div class="dsc-search-hint">検索中…</div>';
    } else {
        var more = document.getElementById('dscSearchMore');
        if (more) more.textContent = dscT('読み込み中…');
    }

    try {
        var url = '/api/ds-chat/search?q=' + encodeURIComponent(q) +
                  '&party=' + encodeURIComponent(searchState.party) +
                  '&offset=' + searchState.offset +
                  '&limit=' + searchState.limit;
        var res = await fetch(url, { cache: 'no-store' });
        var data = await res.json();
        if (!data.ok) throw new Error(data.error || '検索に失敗');

        searchState.total = data.total || 0;
        searchState.hasMore = !!data.hasMore;
        searchState.offset += (data.hits || []).length;

        renderSearchHits(data, q, append);
    } catch (e) {
        if (!append) {
            searchState.body.innerHTML =
                '<div class="dsc-search-hint" style="color:#ef4444;">検索に失敗：' +
                escapeHtml(e.message || String(e)) + '</div>';
        } else {
            var more = document.getElementById('dscSearchMore');
            if (more) more.textContent = dscT('読み込み失敗。スクロールで再試行できます');
        }
    } finally {
        searchState.loading = false;
    }
}

function renderSearchHits(data, q, append) {
    var hits = data.hits || [];

    if (!append) {
        searchState.groupsOrder = [];
        searchState.groupsMap = {};
        searchState.body.innerHTML = '';

        if (searchState.total === 0) {
            searchState.body.innerHTML = '<div class="dsc-search-hint">' + dscT('一致するメッセージが見つかりません') + '</div>';
            return;
        }

        var totalEl = document.createElement('div');
        totalEl.className = 'dsc-search-total';
        totalEl.textContent = dscT('全 {0} 件ヒット{1}', searchState.total,
            (searchState.total > searchState.limit ? dscT('（スクロールでさらに読み込み）') : ''));
        searchState.body.appendChild(totalEl);
    }

    hits.forEach(function (h) {
        var g = searchState.groupsMap[h.sessionId];
        if (!g) {
            var gEl = document.createElement('div');
            gEl.className = 'dsc-search-group';

            var titleEl = document.createElement('div');
            titleEl.className = 'dsc-search-group-title';
            titleEl.textContent = h.title ? dscDisplaySessionTitle(h.title) : (h.sessionId || dscT('無題のセッション'));
            gEl.appendChild(titleEl);

            var listEl = document.createElement('div');
            listEl.className = 'dsc-search-group-list';
            gEl.appendChild(listEl);

            searchState.body.appendChild(gEl);

            g = {
                title: h.title,
                sessionId: h.sessionId,
                hits: [],
                listEl: listEl,
            };
            searchState.groupsMap[h.sessionId] = g;
            searchState.groupsOrder.push(h.sessionId);
        }

        g.hits.push(h);

        var hitEl = document.createElement('a');
        hitEl.className = 'dsc-search-hit';
        hitEl.href = '#';

        var roleLabel = h.role === 'user' ? 'User' : 'DeepSeek';
        var roleClass = h.role === 'user' ? 'user' : 'ds';
        var timeStr = formatSearchTime(h.time);

        var roleEl = document.createElement('span');
        roleEl.className = 'dsc-search-role ' + roleClass;
        roleEl.textContent = roleLabel;
        hitEl.appendChild(roleEl);

        if (timeStr) {
            var timeEl = document.createElement('span');
            timeEl.className = 'dsc-search-time';
            timeEl.textContent = timeStr;
            hitEl.appendChild(timeEl);
        }

        var snippetEl = document.createElement('div');
        snippetEl.className = 'dsc-search-snippet';
        snippetEl.innerHTML = highlightSnippet(h.snippet || '', q);
        hitEl.appendChild(snippetEl);

        (function (sessionId, messageId) {
            hitEl.addEventListener('click', function (e) {
                e.preventDefault();
                closeGlobalSearch();
                locateMessage(sessionId, messageId, q);
            });
        })(h.sessionId, h.messageId);

        g.listEl.appendChild(hitEl);
    });

    updateSearchMoreIndicator();
}

function updateSearchMoreIndicator() {
    var old = document.getElementById('dscSearchMore');
    if (old) old.remove();
    var oldEnd = document.getElementById('dscSearchEnd');
    if (oldEnd) oldEnd.remove();

    if (searchState.hasMore) {
        var more = document.createElement('div');
        more.id = 'dscSearchMore';
        more.className = 'dsc-search-more';
        more.textContent = searchState.loading ? dscT('読み込み中…') : dscT('スクロールでさらに読み込み…');
        searchState.body.appendChild(more);
    } else if (searchState.total > 0) {
        var endEl = document.createElement('div');
        endEl.id = 'dscSearchEnd';
        endEl.className = 'dsc-search-end';
        endEl.textContent = dscT('— ここが最後です —');
        searchState.body.appendChild(endEl);
    }
}

function formatSearchTime(iso) {
    if (!iso) return '';
    try {
        var d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        var pad = function (n) { return String(n).padStart(2, '0'); };
        return (d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
               pad(d.getHours()) + ':' + pad(d.getMinutes());
    } catch (e) { return ''; }
}

function highlightSnippet(snippet, q) {
    var escaped = escapeHtml(snippet);
    if (!q) return escaped;
    var escapedQ = escapeHtml(q);
    try {
        var re = new RegExp('(' + escapedQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
        return escaped.replace(re, '<mark class="dsc-search-mark">$1</mark>');
    } catch (e) {
        return escaped;
    }
}

// ヒットをタップ → セッションを開く → 対象メッセージへスクロール → ハイライト
async function locateMessage(sessionId, messageId, keyword) {
    try {
        if (state.currentSessionId !== sessionId) {
            await selectSession(sessionId);
        }

        var idx = -1;
        for (var i = 0; i < state.messages.length; i++) {
            if (state.messages[i].id === messageId) { idx = i; break; }
        }
        if (idx === -1) {
            showCenterError('このセッション内で該当メッセージが見つかりません');
            return;
        }

        if (idx < state.renderedStart) {
            state.renderedStart = Math.max(0, idx - 3);
            renderMessages();
        }

        await new Promise(function (r) {
            requestAnimationFrame(function () { requestAnimationFrame(r); });
        });

        var el = document.querySelector('.dsc-msg[data-idx="' + idx + '"]');
        if (!el) {
            showCenterError('ジャンプ失敗：対象メッセージが未描画です');
            return;
        }

        // 前回のハイライトを解除
        document.querySelectorAll('.dsc-msg-highlight').forEach(function (n) {
            n.classList.remove('dsc-msg-highlight');
        });
        document.querySelectorAll('.dsc-kw-mark').forEach(function (m) {
            var p = m.parentNode;
            if (p) {
                p.replaceChild(document.createTextNode(m.textContent || ''), m);
                p.normalize();
            }
        });

        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('dsc-msg-highlight');
        setTimeout(function () { el.classList.remove('dsc-msg-highlight'); }, 3200);
        if (keyword) highlightInElement(el, keyword);
    } catch (e) {
        console.error('[DSC] locateMessage 失敗:', e);
        showCenterError('ジャンプエラー：' + (e.message || e));
    }
}

function highlightInElement(root, keyword) {
    if (!keyword) return;
    var ql = keyword.toLowerCase();
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var targets = [];
    var node;
    while ((node = walker.nextNode())) {
        if (node.nodeValue && node.nodeValue.toLowerCase().indexOf(ql) !== -1) {
            targets.push(node);
        }
    }
    for (var i = 0; i < targets.length; i++) {
        var tn = targets[i];
        var text = tn.nodeValue;
        var lower = text.toLowerCase();
        var frag = document.createDocumentFragment();
        var cursor = 0;
        var p = lower.indexOf(ql);
        while (p >= 0) {
            if (p > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, p)));
            var mark = document.createElement('span');
            mark.className = 'dsc-kw-mark';
            mark.textContent = text.slice(p, p + ql.length);
            frag.appendChild(mark);
            cursor = p + ql.length;
            p = lower.indexOf(ql, cursor);
        }
        if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
        if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
    }
}


    // ==================== ロールプレイ（Cosplay）====================
    var cosplayState = { enabled: false, thinkingStyle: 'neutral', activeRole: '', roles: [] };
    var cosplayEditingId = '';

    function cosplayVal(id) {
        var el = $(id);
        return el && typeof el.value === 'string' ? el.value.trim() : '';
    }
    function cosplaySetVal(id, v) {
        var el = $(id);
        if (el) el.value = v == null ? '' : String(v);
    }

    function cosplayApplyState(st) {
        if (!st) return;
        cosplayState = {
            enabled: !!st.enabled,
            thinkingStyle: st.thinkingStyle === 'role' ? 'role' : 'neutral',
            activeRole: st.activeRole || '',
            roles: Array.isArray(st.roles) ? st.roles : []
        };
        var en = $('dscCosplayEnabled');
        if (en) en.checked = cosplayState.enabled;
        var sty = $('dscCosplayStyle');
        if (sty) sty.value = cosplayState.thinkingStyle;
        renderCosplayList();
        updateCosplayStatus();
    }

    function cosplayFindRole(id) {
        for (var i = 0; i < cosplayState.roles.length; i++) {
            if (cosplayState.roles[i].id === id) return cosplayState.roles[i];
        }
        return null;
    }

    function updateCosplayStatus() {
        var el = $('dscCosplayStatus');
        if (!el) return;
        var role = cosplayFindRole(cosplayState.activeRole);
        if (!role) {
            el.textContent = dscT('キャラクター未選択');
            el.className = 'dsc-cosplay-status';
            return;
        }
        el.textContent = dscT(cosplayState.enabled ? '✅ 演じています：' : '⏸ 停止中（未使用）：') +
            (role.emoji || '🎭') + ' ' + role.name;
        el.className = 'dsc-cosplay-status' + (cosplayState.enabled ? ' on' : '');
    }

    function renderCosplayList() {
        var box = $('dscCosplayList');
        if (!box) return;
        box.innerHTML = '';
        if (!cosplayState.roles.length) {
            var empty = document.createElement('div');
            empty.className = 'dsc-cosplay-empty';
            empty.textContent = dscT('キャラクターが登録されていません。「＋ キャラクターを新規作成」から作成してください');
            box.appendChild(empty);
            return;
        }
        cosplayState.roles.forEach(function (r) {
            var row = document.createElement('div');
            row.className = 'dsc-cosplay-role' + (r.id === cosplayState.activeRole ? ' active' : '');

            var main = document.createElement('div');
            main.className = 'dsc-cosplay-role-main';
            var nameEl = document.createElement('div');
            nameEl.className = 'dsc-cosplay-role-name';
            nameEl.textContent = (r.emoji || '🎭') + ' ' + r.name;
            if (r.id === cosplayState.activeRole) {
                var badge = document.createElement('span');
                badge.className = 'dsc-cosplay-badge';
                badge.textContent = '現在';
                nameEl.appendChild(badge);
            }
            var descEl = document.createElement('div');
            descEl.className = 'dsc-cosplay-role-desc';
            var desc = r.description || r.personality || '';
            descEl.textContent = desc.length > 90 ? desc.slice(0, 90) + '…' : desc;
            main.appendChild(nameEl);
            main.appendChild(descEl);

            var acts = document.createElement('div');
            acts.className = 'dsc-cosplay-role-actions';

            var bUse = document.createElement('button');
            bUse.className = 'dsc-btn ghost dsc-cosplay-mini';
            bUse.textContent = dscT(r.id === cosplayState.activeRole ? '✓ 選択済み' : '選択');
            bUse.disabled = (r.id === cosplayState.activeRole);
            bUse.onclick = function () { cosplaySetActive(r.id); };

            var bEdit = document.createElement('button');
            bEdit.className = 'dsc-btn ghost dsc-cosplay-mini';
            bEdit.textContent = '編集';
            bEdit.onclick = function () { cosplayOpenEditor(r.id); };

            var bDel = document.createElement('button');
            bDel.className = 'dsc-btn ghost dsc-cosplay-mini danger';
            bDel.textContent = '削除';
            bDel.onclick = function () { cosplayRemove(r.id, r.name); };

            acts.appendChild(bUse);
            acts.appendChild(bEdit);
            acts.appendChild(bDel);
            row.appendChild(main);
            row.appendChild(acts);
            box.appendChild(row);
        });
    }

    async function cosplayRequest(action, extra) {
        var payload = { action: action };
        if (extra) {
            for (var k in extra) {
                if (Object.prototype.hasOwnProperty.call(extra, k)) payload[k] = extra[k];
            }
        }
        var res = await fetch('/api/ds-cosplay', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        var data = {};
        try { data = await res.json(); } catch (e) { data = {}; }
        if (!res.ok) throw new Error(data.error || ('リクエスト失敗 ' + res.status));
        if (data.state) cosplayApplyState(data.state);
        return data;
    }

    async function openCosplayDialog() {
        var overlay = $('dscCosplayOverlay');
        if (!overlay) { toast('ロールプレイパネルが未読み込み', 'error'); return; }
        closeCosplayEditor();
        overlay.classList.add('open');
        var st = $('dscCosplayStatus');
        if (st) { st.textContent = dscT('読み込み中…'); st.className = 'dsc-cosplay-status'; }
        try {
            var res = await fetch('/api/ds-cosplay?_t=' + Date.now());
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
            cosplayApplyState(data.state);
        } catch (e) {
            if (st) {
                st.textContent = dscT('⚠️ キャラクターの読み込みに失敗：') + dscLocalizeError(e.message);
                st.className = 'dsc-cosplay-status err';
            }
            toast(dscErrText('キャラクターの読み込みに失敗：', e.message), 'error');
        }
    }

    function closeCosplayDialog() {
        var o = $('dscCosplayOverlay');
        if (o) o.classList.remove('open');
        closeCosplayEditor();
    }

    function cosplayOpenEditor(id) {
        var r = id ? cosplayFindRole(id) : null;
        cosplayEditingId = id || '';
        cosplaySetVal('dscCosplayName', r ? r.name : '');
        cosplaySetVal('dscCosplayEmoji', r ? (r.emoji || '') : '');
        cosplaySetVal('dscCosplayDesc', r ? (r.description || '') : '');
        cosplaySetVal('dscCosplayPersonality', r ? (r.personality || '') : '');
        cosplaySetVal('dscCosplayStyleText', r ? (r.style || '') : '');
        cosplaySetVal('dscCosplayRules', r ? (r.rules || '') : '');
        cosplaySetVal('dscCosplayScenario', r ? (r.scenario || '') : '');
        cosplaySetVal('dscCosplayFirstMes', r ? (r.first_mes || '') : '');
        var ed = $('dscCosplayEditor');
        if (ed) ed.classList.add('open');
        var nm = $('dscCosplayName');
        if (nm) { try { nm.focus(); } catch (e) {} }
    }

    function closeCosplayEditor() {
        var ed = $('dscCosplayEditor');
        if (ed) ed.classList.remove('open');
        cosplayEditingId = '';
    }

    async function cosplaySetActive(id) {
        try {
            await cosplayRequest('setActiveRole', { id: id });
            var r = cosplayFindRole(id);
            toast('🎭 キャラクターを選択しました：' + (r ? r.name : id), 'success');
        } catch (e) {
            toast(dscErrText('キャラクターの切替に失敗：', e.message), 'error');
        }
    }

    async function cosplayToggleEnabled(on) {
        try {
            await cosplayRequest('setEnabled', { enabled: !!on });
            toast(on ? '🎭 ロールプレイをオンにしました' : '⏸ ロールプレイをオフにしました', on ? 'success' : 'info');
        } catch (e) {
            toast(dscErrText('切り替えに失敗：', e.message), 'error');
            var en = $('dscCosplayEnabled');
            if (en) en.checked = !on;
        }
    }

    async function cosplaySetStyle(style) {
        try {
            await cosplayRequest('setThinkingStyle', { style: style === 'role' ? 'role' : 'neutral' });
            toast(style === 'role' ? '🎭 思考スタイル：キャラ没入' : '🧠 思考スタイル：ニュートラル', 'info');
        } catch (e) {
            toast(dscErrText('思考スタイルの保存に失敗：', e.message), 'error');
        }
    }

    async function cosplaySaveRole() {
        var name = cosplayVal('dscCosplayName');
        if (!name) { toast('先にキャラクター名を入力してください', 'error'); return; }
        var card = {
            name: name,
            emoji: cosplayVal('dscCosplayEmoji'),
            description: cosplayVal('dscCosplayDesc'),
            personality: cosplayVal('dscCosplayPersonality'),
            style: cosplayVal('dscCosplayStyleText'),
            rules: cosplayVal('dscCosplayRules'),
            scenario: cosplayVal('dscCosplayScenario'),
            first_mes: cosplayVal('dscCosplayFirstMes')
        };
        if (cosplayEditingId) card.id = cosplayEditingId;
        try {
            await cosplayRequest('upsertRole', { card: card });
            toast(dscT('✅ キャラクターを保存しました'), 'success');
            closeCosplayEditor();
        } catch (e) {
            toast(dscErrText('キャラクターの保存に失敗：', e.message), 'error');
        }
    }

    async function cosplayRemove(id, name) {
        var ok = await simpleConfirm(dscT('キャラクターを削除'), dscT('「{0}」を削除しますか？この操作は元に戻せません。', (name || id)));
        if (!ok) return;
        try {
            await cosplayRequest('removeRole', { id: id });
            toast('🗑 キャラクターを削除しました', 'success');
        } catch (e) {
            toast(dscErrText('削除に失敗しました：', e.message), 'error');
        }
    }

    function bindCosplayEvents() {
        function on(id, ev, fn) {
            var el = $(id);
            if (el) el.addEventListener(ev, fn);
            else console.warn('[DSC] 見つかりません #' + id);
        }
        on('dscCosplayBtn', 'click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            openCosplayDialog();
        });
        on('dscCosplayDone', 'click', closeCosplayDialog);
        on('dscCosplayAddBtn', 'click', function () { cosplayOpenEditor(''); });
        on('dscCosplayEditCancel', 'click', closeCosplayEditor);
        on('dscCosplaySaveRole', 'click', cosplaySaveRole);
        var en = $('dscCosplayEnabled');
        if (en) {
            en.addEventListener('change', function () { cosplayToggleEnabled(en.checked); });
        }
        var sty = $('dscCosplayStyle');
        if (sty) {
            sty.addEventListener('change', function () { cosplaySetStyle(sty.value); });
        }
        var overlay = $('dscCosplayOverlay');
        if (overlay) {
            overlay.addEventListener('click', function (e) {
                if (e.target === overlay) closeCosplayDialog();
            });
        }
    }
    // ==================== ロールプレイ（Cosplay）ここまで ====================

    function init() {
        var app = $('deepseekChatApp');
        if (!app) { console.error('[DSC] コンテナが見つかりません'); return; }
        try {
            ensureAdvancedBtn();
            ensureCallBtn();
            ensureLongTextBtn();
            ensureNovelBtn();
            ensureToolModeBtn();
            ensureGlobalSearchBtn();
            bindEvents();
            loadToolState();
            bindModelAddUI();
            injectCustomModels(); // まずローカルキャッシュで即時注入（ちらつき防止）
            try { loadRelayModelsFromServer(); } catch (e) {}
            loadCustomModelsFromServer().then(function () {
                // バックエンドの data/displaymodels/*.sts が正式な出典。取得後にドロップダウンとヒントを更新
                syncModelFromConfig();
            });
            window.openDeepSeekChat = openApp;
            window.closeDeepSeekChat = closeApp;
            // アイドル時の予熱：事前にサーバー側のセッションキャッシュとブラウザキャッシュを温め、開いたときの初回パケットを小さく速くする
            var warm = function () {
                try { fetch('/api/ds-chat/sessions', { cache: 'no-cache' }).catch(function () {}); } catch (e) {}
            };
            if (window.requestIdleCallback) { requestIdleCallback(warm, { timeout: 2000 }); }
            else { setTimeout(warm, 800); }
            console.log('[DSC] ✅ v8 初期化完了（スナップショット即表示 / 高速タイピング / ポップアップ可視化 / 5万ラウンドのツールモード）');
        } catch (e) { console.error('[DSC] 初期化に失敗:', e); }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
/* dsc-speak-state-l10n: 朗读按钮「再生中」状态文案本地化
   该区域位于 i18n.js 的 SKIP_SEL（.dsc-think-body / .dsc-msg-bubble / .dsc-msg-translation）内，
   DOM 兜底翻译永远覆盖不到，因此在生成/变更时直接本地化。 */
;(function () {
  if (window.__dscSpeakStateL10n) return;
  window.__dscSpeakStateL10n = true;

  function target() {
    try {
      if (window.I18N && typeof window.I18N.t === 'function') {
        var v = window.I18N.t('msg_speak_playing');
        if (v && v !== 'msg_speak_playing') return v;
      }
    } catch (e) {}
    return '播放中';
  }

  var SEL = '.dsc-trans-speak-btn,.dsc-speak-btn,.dsc-msg-speak-btn';

  function fix(el) {
    if (!el || el.nodeType !== 1) return;
    var p = target();
    var t = el.textContent || '';
    if (t.indexOf('再生中') >= 0) el.textContent = t.replace(/\u518d\u751f\u4e2d/g, p);
    var ti = el.getAttribute('title');
    if (ti && ti.indexOf('再生中') >= 0) el.setAttribute('title', ti.replace(/\u518d\u751f\u4e2d/g, p));
    var al = el.getAttribute('aria-label');
    if (al && al.indexOf('再生中') >= 0) el.setAttribute('aria-label', al.replace(/\u518d\u751f\u4e2d/g, p));
  }

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    var list = root.querySelectorAll(SEL);
    for (var i = 0; i < list.length; i++) fix(list[i]);
  }

  function start() {
    scan(document);
    var mo = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        var tgt = m.target;
        if (tgt && tgt.nodeType === 1 && tgt.matches && tgt.matches(SEL)) fix(tgt);
        if (m.type === 'characterData') {
          var pnode = tgt && tgt.parentNode;
          if (pnode && pnode.nodeType === 1 && pnode.matches && pnode.matches(SEL)) fix(pnode);
        }
        if (m.addedNodes && m.addedNodes.length) {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            if (n && n.nodeType === 1) {
              if (n.matches && n.matches(SEL)) fix(n);
              scan(n);
            }
          }
        }
      }
    });
    mo.observe(document.body || document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['title', 'aria-label']
    });
    window.__dscSpeakStateMO = mo;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();

// ============================================================
//  设备操作意图检测：命中则强制开启工具模式（拒绝修复）
//  工具模式关闭时不发送 tools 定义，模型无手段可用，
//  只能回复「我无法打开应用，请手动操作」。此处请求层兜底。
// ============================================================
window.__dscDeviceIntent = window.__dscDeviceIntent || function (text) {
    try {
        var s = String(text == null ? '' : text).trim();
        if (!s) return false;
        var low = s.toLowerCase();
        var strong = [
            '\u6253\u5f00\u5e94\u7528', '\u6253\u5f00\u8f6f\u4ef6',
            '\u542f\u52a8\u5e94\u7528', '\u542f\u52a8\u8f6f\u4ef6',
            '\u5378\u8f7d\u5e94\u7528', '\u5378\u8f7d\u8f6f\u4ef6',
            '\u5b89\u88c5\u5e94\u7528', '\u5b89\u88c5apk',
            '\u70b9\u51fb', '\u6ed1\u52a8', '\u957f\u6309',
            '\u8f93\u5165\u6587\u5b57', '\u622a\u56fe', '\u622a\u5c4f', '\u5f55\u5c4f',
            '\u81ea\u52a8\u5316', '\u5305\u540d', '\u8fdb\u7a0b',
            '\u526a\u8d34\u677f', '\u901a\u77e5\u680f', '\u98de\u884c\u6a21\u5f0f',
            '\u5f00\u53d1\u8005\u9009\u9879', '\u65e0\u969c\u788d',
            '\u6388\u4e88\u6743\u9650', '\u7533\u8bf7\u6743\u9650',
            '\u6253\u5f00\u6743\u9650', '\u8c03\u7528\u6743\u9650',
            '\u6743\u9650\u8bbe\u7f6e', '\u5f3a\u5236\u505c\u6b62',
            'adb', 'termux', 'rish', 'auto.py', 'adb_up', 'shell',
            '\u6267\u884c\u547d\u4ee4'
        ];
        for (var i = 0; i < strong.length; i++) {
            if (low.indexOf(strong[i].toLowerCase()) >= 0) return true;
        }
        if (/(\u6388\u4e88|\u7533\u8bf7|\u6253\u5f00|\u8c03\u7528|\u83b7\u53d6|\u7ed9\u4e88|\u5141\u8bb8|\u67e5\u8be2)[\u4e00-\u9fa5]{0,6}\u6743\u9650/.test(s)) return true;
        if (s.length <= 40 &&
            /(\u6253\u5f00|\u542f\u52a8|\u5524\u8d77|\u8c03\u8d77|\u5173\u95ed|\u9000\u51fa|\u5378\u8f7d|\u5b89\u88c5)/.test(s) &&
            /(\u54d4\u54e9|B\u7ad9|b\u7ad9|\u5fae\u4fe1|\u6296\u97f3|\u6dd8\u5b9d|\u4eac\u4e1c|\u652f\u4ed8\u5b9d|QQ|qq|\u7f51\u6613|\u7f8e\u56e2|\u9ad8\u5fb7|\u5730\u56fe|\u76f8\u673a|\u8bbe\u7f6e|\u6d4f\u89c8\u5668|\u97f3\u4e50|\u89c6\u9891|\u6e38\u620f|\u5e94\u7528|\u8f6f\u4ef6|app|APP|apk)/.test(s)) {
            return true;
        }
        return false;
    } catch (e) { return false; }
};

// ============================================================
// 模型切换弹窗（DeepSeek / 中转站 / 豆包 三套列表严格分离）
// 入口按钮：聊天框下方的模型选择器（#dscQuickModelBtn）
// 依赖：window.dscModelHub / window.dscListDoubaoModels / window.dscDimForModel
// ★ 三个分区各自独立：
//     DeepSeek（ds）→ 官方 + data/displaymodels 自定义
//     中转站（st）  → 预置 + data/relay 自定义
//     豆包（db）    → 方舟目录 + 豆包 customModels
// ============================================================
(function () {
    'use strict';
    function $(id) { return document.getElementById(id); }
    function T(x) {
        try { if (typeof dscT === 'function') return dscT(x); } catch (e) {}
        return x;
    }

    var TAB_DS = 'deepseek';
    var TAB_ST = 'relay';
    var TAB_DB = 'doubao';
    var activeTab = TAB_DS;

    function hub() { return window.dscModelHub || {}; }

    function currentModel() {
        try { if (typeof window.dscGetChatModel === 'function') return window.dscGetChatModel(); } catch (e) {}
        return '';
    }
    function currentDim() {
        try { if (window.dscDimForModel) return window.dscDimForModel(currentModel()); } catch (e) {}
        return 'ds';
    }

    function groupList(tab) {
        var out = [], seen = {};
        function push(v, custom) {
            var val = String(v == null ? '' : v).trim();
            if (!val || seen[val]) return;
            seen[val] = 1;
            out.push({ value: val, custom: !!custom });
        }
        var h = hub();
        if (tab === TAB_DS) {
            (h.dsOfficial ? h.dsOfficial() : []).forEach(function (v) { push(v, false); });
            (h.dsCustom ? h.dsCustom() : []).forEach(function (v) { push(v, true); });
        } else if (tab === TAB_ST) {
            (h.relayPreset ? h.relayPreset() : []).forEach(function (v) { push(v, false); });
            (h.relayCustom ? h.relayCustom() : []).forEach(function (v) { push(v, true); });
        } else {
            var arr = (window.dscListDoubaoModels ? window.dscListDoubaoModels() : []) || [];
            for (var i = 0; i < arr.length; i++) push(arr[i].value, !!arr[i].custom);
        }
        return out;
    }

    function dimOfTab(tab) {
        return tab === TAB_ST ? 'st' : (tab === TAB_DB ? 'db' : 'ds');
    }

    function syncTabs() {
        var tabs = document.querySelectorAll('.dsc-model-tab');
        for (var i = 0; i < tabs.length; i++) {
            var on = tabs[i].getAttribute('data-tab') === activeTab;
            tabs[i].classList.toggle('active', on);
            tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
        }
    }

    function addItem(list, m, cur, dim) {
        var it = document.createElement('button');
        it.type = 'button';
        it.className = 'dsc-model-picker-item' + (m.value === cur && currentDim() === dim ? ' active' : '');
        it.innerHTML =
            '<span class="ic"></span>' +
            '<span class="tx"><span class="nm"></span><span class="ds"></span></span>' +
            '<span class="ck">✓</span>';
        it.querySelector('.ic').textContent = dim === 'st' ? '🔀' : (dim === 'db' ? '🧩' : '🤖');
        it.querySelector('.nm').textContent = m.value;
        it.querySelector('.ds').textContent =
            (dim === 'st' ? T('中转站 · st 维度') : (dim === 'db' ? T('豆包 · db 维度') : T('DeepSeek · ds 维度')))
            + (m.custom ? ' · ' + T('カスタム') : '');
        it.addEventListener('click', function () {
            // ★ 停用整改：任何 st 维度模型项点击一律拦截。
            if (dim === 'st') {
                try { window.dscRelayBlockedAlert && window.dscRelayBlockedAlert(); } catch (e) {}
                return;
            }
            if (it.getAttribute('data-busy') === '1') return;
            it.setAttribute('data-busy', '1');
            it.classList.add('picked');
            setTimeout(function () {
                try {
                    if (window.dscModelHub && window.dscModelHub.applyModel) {
                        window.dscModelHub.applyModel(m.value, dim);
                    } else if (typeof window.dscSetChatModel === 'function') {
                        window.dscSetChatModel(m.value, true);
                    }
                } catch (e) {}
                var ms = $('dscModelSelect');
                if (ms && dim === 'ds') { try { ms.value = m.value; } catch (e) {} }
                close();
            }, 90);
        });
        list.appendChild(it);
    }

    function render() {
        var list = $('dscModelPickerList');
        if (!list) return;
        list.innerHTML = '';
        syncTabs();
        var dim = dimOfTab(activeTab);
        var items = groupList(activeTab);
        if (!items.length) {
            var empty = document.createElement('div');
            empty.className = 'dsc-model-empty';
            empty.textContent = dim === 'st'
                ? T('中转站モデルがありません（＋ で追加）')
                : (dim === 'db' ? T('豆包の対話モデルがありません（＋ で追加）') : T('DeepSeek モデルがありません'));
            list.appendChild(empty);
            return;
        }
        var cur = currentModel();
        for (var i = 0; i < items.length; i++) addItem(list, items[i], cur, dim);
    }

    function switchTab(tab) {
        if (tab !== TAB_DS && tab !== TAB_ST && tab !== TAB_DB) return;
        // ★ 停用整改：中转站(relay/st) tab 禁止进入，点击即弹窗并强制回到 DeepSeek。
        if (tab === TAB_ST) {
            try { window.dscRelayBlockedAlert && window.dscRelayBlockedAlert(); } catch (e) {}
            tab = TAB_DS;
        }
        activeTab = tab;
        var row = $('dscPickerAddRow');
        if (row) row.classList.remove('open');
        render();
    }

    function openAdd() {
        var row = $('dscPickerAddRow');
        var inp = $('dscPickerAddInput');
        if (!row) return;
        row.classList.add('open');
        var dim = dimOfTab(activeTab);
        if (inp) {
            inp.value = '';
            inp.placeholder = dim === 'st'
                ? T('中转站カスタムモデル名（例：gpt-4o）')
                : (dim === 'db' ? T('豆包カスタムモデル名（例：doubao-seed-2-2-pro）') : T('DeepSeek カスタムモデル名（例：my-model）'));
            try { inp.focus(); } catch (e) {}
        }
    }

    function closeAdd() {
        var row = $('dscPickerAddRow');
        if (row) row.classList.remove('open');
    }

    function confirmAdd() {
        var inp = $('dscPickerAddInput');
        if (!inp) return;
        var v = String(inp.value || '').trim();
        if (!v) { if (window.toast) window.toast(T('モデル名を入力してください'), 'error'); return; }
        if (/\s/.test(v)) { if (window.toast) window.toast(T('モデル名に空白は使用できません'), 'error'); return; }
        if (v.length > 120) { if (window.toast) window.toast(T('モデル名が長すぎます（最大 120 字）'), 'error'); return; }
        var dim = dimOfTab(activeTab);
        var h = hub();
        inp.value = '';
        closeAdd();
        // ★ 停用整改：禁止新增任何中转站(st)自定义模型。
        if (dim === 'st') {
            try { window.dscRelayBlockedAlert && window.dscRelayBlockedAlert(); } catch (e) {}
            return;
        }
        var p;
        if (dim === 'st') {
            p = h.addRelay ? h.addRelay(v) : Promise.resolve(false);
        } else if (dim === 'db') {
            p = (window.dscDbAddCustomModel ? window.dscDbAddCustomModel(v) : Promise.resolve(false));
        } else {
            p = h.addDs ? h.addDs(v) : Promise.resolve(false);
        }
        Promise.resolve(p).then(function (ok) {
            render();
            if (ok) {
                try {
                    if (window.dscModelHub && window.dscModelHub.applyModel) {
                        window.dscModelHub.applyModel(v, dim);
                    }
                } catch (e) {}
                if (window.toast) {
                    window.toast((dim === 'st' ? T('✅ 中转站カスタムモデルを追加しました：')
                        : (dim === 'db' ? T('✅ 豆包カスタムモデルを追加しました：') : T('✅ DeepSeek カスタムモデルを追加しました：'))) + v, 'success');
                }
            } else if (window.toast) {
                window.toast(T('追加に失敗しました：') + v, 'error');
            }
        });
    }

    function open() {
        var overlay = $('dscModelOverlay');
        var list = $('dscModelPickerList');
        if (!overlay || !list) return;
        var d = currentDim();
        // ★ 停用整改：st 已下线，打开选择器时绝不允许落在 relay tab。
        activeTab = (d === 'db') ? TAB_DB : TAB_DS;
        var row = $('dscPickerAddRow');
        if (row) row.classList.remove('open');
        render();
        overlay.classList.add('open');
    }

    function close() {
        var overlay = $('dscModelOverlay');
        if (overlay) overlay.classList.remove('open');
    }

    function bind() {
        var overlay = $('dscModelOverlay');
        if (!overlay) return;
        var list = $('dscModelPickerList');
        var addRow = $('dscPickerAddRow');
        if (list && addRow && !$('dscPickerAddBtn')) {
            var ab = document.createElement('button');
            ab.id = 'dscPickerAddBtn';
            ab.type = 'button';
            ab.className = 'dsc-btn';
            ab.style.marginTop = '8px';
            ab.textContent = '＋ ' + T('カスタムモデルを追加（現在の分区）');
            addRow.parentNode.insertBefore(ab, addRow);
            ab.addEventListener('click', function (e) {
                if (e) { e.preventDefault(); e.stopPropagation(); }
                openAdd();
            });
        }
        var ok = $('dscPickerAddOk');
        if (ok) ok.addEventListener('click', function (e) { if (e) { e.preventDefault(); e.stopPropagation(); } confirmAdd(); });
        var cancel = $('dscPickerAddCancel');
        if (cancel) cancel.addEventListener('click', function (e) { if (e) { e.preventDefault(); e.stopPropagation(); } closeAdd(); });
        var inp = $('dscPickerAddInput');
        if (inp) inp.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); confirmAdd(); }
            else if (e.key === 'Escape') { e.preventDefault(); closeAdd(); }
        });

        var closeBtn = $('dscModelPickerClose');
        if (closeBtn) closeBtn.addEventListener('click', close);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });

        var tabs = overlay.querySelectorAll('.dsc-model-tab');
        for (var i = 0; i < tabs.length; i++) {
            // ★ 停用整改：物理隐藏“中转站”tab，用户无法点击。
            if (tabs[i].getAttribute('data-tab') === 'relay') {
                tabs[i].style.display = 'none';
                tabs[i].setAttribute('aria-disabled', 'true');
            }
            tabs[i].addEventListener('click', function (e) {
                e.stopPropagation();
                var t = this.getAttribute('data-tab');
                if (t === 'relay') {
                    try { window.dscRelayBlockedAlert && window.dscRelayBlockedAlert(); } catch (e2) {}
                    switchTab(TAB_DS);
                    return;
                }
                switchTab(t);
            });
        }
        // ★ 对外：聊天框模型选择器需要复用同一个弹窗时可直接调用
        window.dscOpenModelPicker = open;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind);
    } else {
        bind();
    }
})();
