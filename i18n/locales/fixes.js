// ============================================================
// Kewe i18n — 精确覆盖层（最后加载）
//
// 这里只放两类词条：
//   1) 行格式无法安全表达的原文：含 | 的技术书式、含换行的多行示例；
//   2) 运行时动态拼出来、但此前没有精确词条的 UI 文案。
//
// 必须最后加载：I18N.add() 的对象形式会覆盖前面行格式里的同名 key。
// ============================================================

I18N.add('ja', {
    "用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id|原語|訳語|ソース言語|ターゲット言語）。":
        "用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id|原語|訳語|ソース言語|ターゲット言語）。",
    "A: 皆さん、こんにちは。\nB: 今日はAIについて話しましょう。":
        "A: 皆さん、こんにちは。\nB: 今日はAIについて話しましょう。",
    "✅ 生成成功": "✅ 生成成功",
    "追加先：": "追加先：",
    "中转站": "中継所",
    "中转站模块未初始化": "中継所モジュールが未初期化です",
    "多轮反思": "多重ラウンド反省",
    "自定义模型名": "カスタムモデル名",
    "レベルはサンプリング温度と出力上限だけに影響します。反省回数は別の「多輪反省」で設定します。":
        "レベルはサンプリング温度と出力上限だけに影響します。反省回数は別の「多重ラウンド反省」で設定します。",
    "500 · 三重ラウンド": "500 · 三重ラウンド",
    "999 · 四重ラウンド": "999 · 四重ラウンド",
    "自定义モデル名（追加先 = 現在のタブ）": "カスタムモデル名（追加先 = 現在のタブ）",
    "リアルタイムコンテキストを表示": "リアルタイムコンテキストを表示",
    "全モデルの最大出力を選択": "全モデルの最大出力を選択",
    "DeepSeek · ds 维度": "DeepSeek · ds 次元",
    "中转站 · st 维度": "中継所 · st 次元",
    "豆包 · db 维度": "豆包 · db 次元",
});

I18N.add('zh', {
    "用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id|原語|訳語|ソース言語|ターゲット言語）。":
        "术语表保存在服务端，格式为 .sts 文件，每行一条术语（id|原词|译词|源语言|目标语言）。",
    "A: 皆さん、こんにちは。\nB: 今日はAIについて話しましょう。":
        "A: 大家好。\nB: 今天来聊聊 AI 吧。",
    "✅ 生成成功": "✅ 生成成功",
    "追加先：": "添加到：",
    "中转站": "中转站",
    "中转站模块未初始化": "中转站模块未初始化",
    "多轮反思": "多轮反思",
    "自定义模型名": "自定义模型名",
    "レベルはサンプリング温度と出力上限だけに影響します。反省回数は別の「多輪反省」で設定します。":
        "等级只影响采样温度与输出上限，不决定反思轮数；反思轮数请在单独的「多轮反思」中设置。",
    "500 · 三重ラウンド": "500 · 三重反思",
    "999 · 四重ラウンド": "999 · 四重反思",
    "自定义モデル名（追加先 = 現在のタブ）": "自定义模型名（添加至当前标签页）",
    "リアルタイムコンテキストを表示": "查看实时上下文",
    "全モデルの最大出力を選択": "选择全模型最大输出",
    "DeepSeek · ds 维度": "DeepSeek · ds 维度",
    "中转站 · st 维度": "中转站 · st 维度",
    "豆包 · db 维度": "豆包 · db 维度",
});

I18N.add('en', {
    "用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id|原語|訳語|ソース言語|ターゲット言語）。":
        "Glossary is stored server-side as .sts, one term per line (id|source|translation|source lang|target lang).",
    "A: 皆さん、こんにちは。\nB: 今日はAIについて話しましょう。":
        "A: Hello, everyone.\nB: Let's talk about AI today.",
    "✅ 生成成功": "✅ Generated successfully",
    "追加先：": "Add to: ",
    "中转站": "Relay",
    "中转站模块未初始化": "Relay module is not initialized",
    "多轮反思": "Multi-round reflection",
    "自定义模型名": "Custom model name",
    "レベルはサンプリング温度と出力上限だけに影響します。反省回数は別の「多輪反省」で設定します。":
        "The level only affects sampling temperature and the output cap; it does not set reflection rounds. Set those separately in “Multi-round reflection.”",
    "500 · 三重ラウンド": "500 · Triple reflection",
    "999 · 四重ラウンド": "999 · Quadruple reflection",
    "自定义モデル名（追加先 = 現在のタブ）": "Custom model name (add to current tab)",
    "リアルタイムコンテキストを表示": "Show live context",
    "全モデルの最大出力を選択": "Select maximum output for all models",
    "DeepSeek · ds 维度": "DeepSeek · ds dimension",
    "中转站 · st 维度": "Relay · st dimension",
    "豆包 · db 维度": "Doubao · db dimension",
});

I18N.add('ko', {
    "用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id|原語|訳語|ソース言語|ターゲット言語）。":
        "용어집은 서버에 .sts 형식으로 저장되며 줄마다 하나의 용어(id|원어|번역어|소스 언어|대상 언어)입니다.",
    "A: 皆さん、こんにちは。\nB: 今日はAIについて話しましょう。":
        "A: 안녕하세요, 여러분.\nB: 오늘은 AI에 대해 이야기해 봅시다.",
    "✅ 生成成功": "✅ 생성 완료",
    "追加先：": "추가 대상: ",
    "中转站": "중계",
    "中转站模块未初始化": "중계 모듈이 초기화되지 않았습니다",
    "多轮反思": "다중 라운드 성찰",
    "自定义模型名": "사용자 지정 모델 이름",
    "レベルはサンプリング温度と出力上限だけに影響します。反省回数は別の「多輪反省」で設定します。":
        "레벨은 샘플링 온도와 출력 상한에만 영향을 주며, 성찰 횟수는 결정하지 않습니다. 성찰 횟수는 별도의 「다중 라운드 성찰」에서 설정합니다.",
    "500 · 三重ラウンド": "500 · 3회 성찰",
    "999 · 四重ラウンド": "999 · 4회 성찰",
    "自定义モデル名（追加先 = 現在のタブ）": "사용자 지정 모델 이름(현재 탭에 추가)",
    "リアルタイムコンテキストを表示": "실시간 컨텍스트 보기",
    "全モデルの最大出力を選択": "모든 모델의 최대 출력 선택",
    "DeepSeek · ds 维度": "DeepSeek · ds 차원",
    "中转站 · st 维度": "중계 · st 차원",
    "豆包 · db 维度": "두바오 · db 차원",
});

I18N.add('ru', {
    "用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id|原語|訳語|ソース言語|ターゲット言語）。":
        "Глоссарий хранится на сервере в формате .sts, по одному термину в строке (id|оригинал|перевод|язык оригинала|целевой язык).",
    "A: 皆さん、こんにちは。\nB: 今日はAIについて話しましょう。":
        "A: Здравствуйте!\nB: Сегодня поговорим об ИИ.",
    "✅ 生成成功": "✅ Успешно создано",
    "追加先：": "Добавить в: ",
    "中转站": "Ретранслятор",
    "中转站模块未初始化": "Модуль ретрансляции не инициализирован",
    "多轮反思": "Многораундовая рефлексия",
    "自定义模型名": "Пользовательское имя модели",
    "レベルはサンプリング温度と出力上限だけに影響します。反省回数は別の「多輪反省」で設定します。":
        "Уровень влияет только на температуру сэмплирования и верхний лимит вывода и не задаёт число раундов рефлексии. Число раундов задаётся отдельно в «Многораундовой рефлексии».",
    "500 · 三重ラウンド": "500 · Тройная рефлексия",
    "999 · 四重ラウンド": "999 · Четырёхкратная рефлексия",
    "自定义モデル名（追加先 = 現在のタブ）": "Пользовательское имя модели (добавить на текущую вкладку)",
    "リアルタイムコンテキストを表示": "Показать контекст в реальном времени",
    "全モデルの最大出力を選択": "Выбрать максимальный вывод для всех моделей",
    "DeepSeek · ds 维度": "DeepSeek · измерение ds",
    "中转站 · st 维度": "Ретранслятор · измерение st",
    "豆包 · db 维度": "Doubao · измерение db",
});

I18N.add('fr', {
    "用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id|原語|訳語|ソース言語|ターゲット言語）。":
        "Le glossaire est stocké côté serveur au format .sts, un terme par ligne (id|source|traduction|langue source|langue cible).",
    "A: 皆さん、こんにちは。\nB: 今日はAIについて話しましょう。":
        "A : Bonjour à tous.\nB : Parlons aujourd’hui de l’IA.",
    "✅ 生成成功": "✅ Généré avec succès",
    "追加先：": "Ajouter à : ",
    "中转站": "Relais",
    "中转站模块未初始化": "Le module relais n'est pas initialisé",
    "多轮反思": "Réflexion multi-tours",
    "自定义模型名": "Nom de modèle personnalisé",
    "レベルはサンプリング温度と出力上限だけに影響します。反省回数は別の「多輪反省」で設定します。":
        "Le niveau influence uniquement la température d’échantillonnage et le plafond de sortie ; il ne définit pas le nombre de tours de réflexion. Celui-ci se règle séparément dans « Réflexion multi-tours ».",
    "500 · 三重ラウンド": "500 · Triple réflexion",
    "999 · 四重ラウンド": "999 · Quadruple réflexion",
    "自定义モデル名（追加先 = 現在のタブ）": "Nom de modèle personnalisé (ajouter à l’onglet actuel)",
    "リアルタイムコンテキストを表示": "Afficher le contexte en direct",
    "全モデルの最大出力を選択": "Choisir la sortie maximale pour tous les modèles",
    "DeepSeek · ds 维度": "DeepSeek · dimension ds",
    "中转站 · st 维度": "Relais · dimension st",
    "豆包 · db 维度": "Doubao · dimension db",
});


// ------------------------------------------------------------------
// 2026-12-02 补全：同传面板 / 文件重试 / 内置搜索提示 的缺失词条
// key 一律使用源码中的真实原文，避免「键与源文不一致 → 整句不命中 →
// 被部分匹配拆成半译半原文」的混排。
// ------------------------------------------------------------------

I18N.add("ja", {
    "再試行":
        "再試行",
    "同声传译 API Key（可留空回退豆包音声 Key）":
        "同時通訳 API Key（空欄可・豆包音声 Key にフォールバック）",
    "官方约束：输入 16kHz/16bit/单声道；S2S 源或目标必须包含中文或英语；S2T 支持 20 外语 + 2 方言。每月额度与计费以火山引擎控制台为准。":
        "公式制約：入力は 16kHz/16bit/モノラル；S2S はソースまたはターゲットに中国語か英語が必須；S2T は 20 の外国語＋2 の方言に対応。月間枠と課金は Volcengine コンソールに準拠。",
    "同传重连中…":
        "同時通訳を再接続中…",
    "连接火山引擎同声传译…":
        "Volcengine 同時通訳に接続中…",
    "同传会话结束，正在自动恢复…":
        "同時通訳セッション終了、自動復帰中…",
    "同传连接错误，正在自动重连…":
        "同時通訳の接続エラー、自動再接続中…",
    "同传连接断开，正在自动重连…":
        "同時通訳の接続が切れました、自動再接続中…",
    "麦克风已恢复，继续同传":
        "マイクが復帰しました。同時通訳を続行します",
    "麦克风恢复失败，继续重试：{0}":
        "マイクの復帰に失敗、再試行を続行：{0}",
    "中英反转互译需要源语言和目标语言都选择「中英互译」":
        "中英反転相互通訳は、ソースとターゲットの両方で「中英相互通訳」を選択してください",
    "请求麦克风…":
        "マイクを要求中…",
    "无法使用麦克风：{0}":
        "マイクを使用できません：{0}",
    "内蔵ウェブ検索を有効化した後、融合情報検索 API Key（volc_websearch_api_key）を設定してください":
        "内蔵ウェブ検索を有効化した後、融合情報検索 API Key（volc_websearch_api_key）を設定してください",
});

I18N.add("zh", {
    "再試行":
        "重试",
    "同声传译 API Key（可留空回退豆包音声 Key）":
        "同声传译 API Key（可留空，回退豆包语音 Key）",
    "官方约束：输入 16kHz/16bit/单声道；S2S 源或目标必须包含中文或英语；S2T 支持 20 外语 + 2 方言。每月额度与计费以火山引擎控制台为准。":
        "官方约束：输入 16kHz/16bit/单声道；S2S 源或目标必须包含中文或英语；S2T 支持 20 种外语 + 2 种方言。每月额度与计费以火山引擎控制台为准。",
    "同传重连中…":
        "同传重连中…",
    "连接火山引擎同声传译…":
        "连接火山引擎同声传译…",
    "同传会话结束，正在自动恢复…":
        "同传会话结束，正在自动恢复…",
    "同传连接错误，正在自动重连…":
        "同传连接错误，正在自动重连…",
    "同传连接断开，正在自动重连…":
        "同传连接断开，正在自动重连…",
    "麦克风已恢复，继续同传":
        "麦克风已恢复，继续同传",
    "麦克风恢复失败，继续重试：{0}":
        "麦克风恢复失败，继续重试：{0}",
    "中英反转互译需要源语言和目标语言都选择「中英互译」":
        "中英反转互译需要源语言和目标语言都选择「中英互译」",
    "请求麦克风…":
        "请求麦克风…",
    "无法使用麦克风：{0}":
        "无法使用麦克风：{0}",
    "内蔵ウェブ検索を有効化した後、融合情報検索 API Key（volc_websearch_api_key）を設定してください":
        "启用内置网页搜索后，需要配置融合信息搜索 API Key（volc_websearch_api_key）",
});

I18N.add("en", {
    "再試行":
        "Retry",
    "同声传译 API Key（可留空回退豆包音声 Key）":
        "Interpretation API Key (optional; falls back to the Doubao voice key)",
    "官方约束：输入 16kHz/16bit/单声道；S2S 源或目标必须包含中文或英语；S2T 支持 20 外语 + 2 方言。每月额度与计费以火山引擎控制台为准。":
        "Official limits: 16 kHz/16-bit/mono input; S2S requires Chinese or English on the source or target side; S2T supports 20 foreign languages + 2 dialects. Monthly quota and billing follow the Volcengine console.",
    "同传重连中…":
        "Reconnecting interpretation…",
    "连接火山引擎同声传译…":
        "Connecting to Volcengine interpretation…",
    "同传会话结束，正在自动恢复…":
        "Interpretation session ended, recovering automatically…",
    "同传连接错误，正在自动重连…":
        "Interpretation connection error, reconnecting automatically…",
    "同传连接断开，正在自动重连…":
        "Interpretation connection lost, reconnecting automatically…",
    "麦克风已恢复，继续同传":
        "Microphone restored — continuing interpretation",
    "麦克风恢复失败，继续重试：{0}":
        "Microphone recovery failed, still retrying: {0}",
    "中英反转互译需要源语言和目标语言都选择「中英互译」":
        "Reverse ZH⇄EN interpretation requires “Chinese ⇄ English” for both source and target",
    "请求麦克风…":
        "Requesting microphone…",
    "无法使用麦克风：{0}":
        "Microphone unavailable: {0}",
    "内蔵ウェブ検索を有効化した後、融合情報検索 API Key（volc_websearch_api_key）を設定してください":
        "After enabling built-in web search, configure the Fusion Information Search API Key (volc_websearch_api_key)",
});

I18N.add("ko", {
    "再試行":
        "재시도",
    "同声传译 API Key（可留空回退豆包音声 Key）":
        "동시통역 API Key(비워 두면 Doubao 음성 Key로 대체)",
    "官方约束：输入 16kHz/16bit/单声道；S2S 源或目标必须包含中文或英语；S2T 支持 20 外语 + 2 方言。每月额度与计费以火山引擎控制台为准。":
        "공식 제약: 입력 16kHz/16bit/모노; S2S는 원본 또는 대상에 중국어나 영어가 반드시 포함되어야 함; S2T는 20개 외국어 + 2개 방언 지원. 월간 할당량과 요금은 Volcengine 콘솔 기준.",
    "同传重连中…":
        "동시통역 재연결 중…",
    "连接火山引擎同声传译…":
        "Volcengine 동시통역에 연결 중…",
    "同传会话结束，正在自动恢复…":
        "동시통역 세션 종료, 자동 복구 중…",
    "同传连接错误，正在自动重连…":
        "동시통역 연결 오류, 자동 재연결 중…",
    "同传连接断开，正在自动重连…":
        "동시통역 연결 끊김, 자동 재연결 중…",
    "麦克风已恢复，继续同传":
        "마이크가 복구되었습니다. 동시통역을 계속합니다",
    "麦克风恢复失败，继续重试：{0}":
        "마이크 복구 실패, 계속 재시도: {0}",
    "中英反转互译需要源语言和目标语言都选择「中英互译」":
        "중영 반전 상호 통역은 원본과 대상 모두 「중영 상호 통역」을 선택해야 합니다",
    "请求麦克风…":
        "마이크 요청 중…",
    "无法使用麦克风：{0}":
        "마이크를 사용할 수 없습니다: {0}",
    "内蔵ウェブ検索を有効化した後、融合情報検索 API Key（volc_websearch_api_key）を設定してください":
        "내장 웹 검색을 켠 후 Fusion Information Search API Key(volc_websearch_api_key)를 설정하세요",
});

I18N.add("ru", {
    "再試行":
        "Повторить",
    "同声传译 API Key（可留空回退豆包音声 Key）":
        "Ключ API синхронного перевода (можно пусто — используется ключ голоса Doubao)",
    "官方约束：输入 16kHz/16bit/单声道；S2S 源或目标必须包含中文或英语；S2T 支持 20 外语 + 2 方言。每月额度与计费以火山引擎控制台为准。":
        "Официальные ограничения: вход 16 кГц/16 бит/моно; в S2S источник или цель должны включать китайский или английский; S2T поддерживает 20 иностранных языков + 2 диалекта. Квота и оплата — по консоли Volcengine.",
    "同传重连中…":
        "Переподключение синхронного перевода…",
    "连接火山引擎同声传译…":
        "Подключение к синхронному переводу Volcengine…",
    "同传会话结束，正在自动恢复…":
        "Сеанс перевода завершён, автоматическое восстановление…",
    "同传连接错误，正在自动重连…":
        "Ошибка подключения перевода, автоматическое переподключение…",
    "同传连接断开，正在自动重连…":
        "Соединение перевода потеряно, автоматическое переподключение…",
    "麦克风已恢复，继续同传":
        "Микрофон восстановлен — продолжаем перевод",
    "麦克风恢复失败，继续重试：{0}":
        "Не удалось восстановить микрофон, продолжаем попытки: {0}",
    "中英反转互译需要源语言和目标语言都选择「中英互译」":
        "Для обратного перевода ZH⇄EN выберите «китайский ⇄ английский» и для источника, и для цели",
    "请求麦克风…":
        "Запрос доступа к микрофону…",
    "无法使用麦克风：{0}":
        "Микрофон недоступен: {0}",
    "内蔵ウェブ検索を有効化した後、融合情報検索 API Key（volc_websearch_api_key）を設定してください":
        "После включения встроенного веб-поиска настройте ключ Fusion Information Search API Key (volc_websearch_api_key)",
});

I18N.add("fr", {
    "再試行":
        "Réessayer",
    "同声传译 API Key（可留空回退豆包音声 Key）":
        "Clé API d’interprétation (facultatif ; repli sur la clé vocale Doubao)",
    "官方约束：输入 16kHz/16bit/单声道；S2S 源或目标必须包含中文或英语；S2T 支持 20 外语 + 2 方言。每月额度与计费以火山引擎控制台为准。":
        "Contraintes officielles : entrée 16 kHz/16 bits/mono ; en S2S, la source ou la cible doit inclure le chinois ou l’anglais ; S2T prend en charge 20 langues étrangères + 2 dialectes. Quota mensuel et facturation selon la console Volcengine.",
    "同传重连中…":
        "Reconnexion de l’interprétation…",
    "连接火山引擎同声传译…":
        "Connexion à l’interprétation Volcengine…",
    "同传会话结束，正在自动恢复…":
        "Session d’interprétation terminée, reprise automatique…",
    "同传连接错误，正在自动重连…":
        "Erreur de connexion d’interprétation, reconnexion automatique…",
    "同传连接断开，正在自动重连…":
        "Connexion d’interprétation perdue, reconnexion automatique…",
    "麦克风已恢复，继续同传":
        "Microphone rétabli — interprétation reprise",
    "麦克风恢复失败，继续重试：{0}":
        "Échec de la récupération du micro, nouvelle tentative : {0}",
    "中英反转互译需要源语言和目标语言都选择「中英互译」":
        "L’interprétation inversée ZH⇄EN exige « chinois ⇄ anglais » pour la source et la cible",
    "请求麦克风…":
        "Demande d’accès au micro…",
    "无法使用麦克风：{0}":
        "Microphone indisponible : {0}",
    "内蔵ウェブ検索を有効化した後、融合情報検索 API Key（volc_websearch_api_key）を設定してください":
        "Après avoir activé la recherche web intégrée, configurez la clé API Fusion Information Search (volc_websearch_api_key)",
});


// ------------------------------------------------------------------
// 2026-12-02 补全：模型下拉列表的展示名（Dart 后端 DbModelSpec.label）
// 模型 ID 保持原样，仅本地化括号内的中文说明。
// ------------------------------------------------------------------

I18N.add("ja", {
    "豆包实时语音对话（Doubao-实时语音对话）":
        "Doubao リアルタイム音声対話（Doubao-实时语音对话）",
    "Doubao-流式语音识别（流式识别）":
        "Doubao ストリーミング音声認識（ストリーミング認識）",
    "Doubao-语音播客（语音播客）":
        "Doubao 音声ポッドキャスト（音声ポッドキャスト）",
    "豆包录音文件识别（Doubao-录音文件识别2.0）":
        "Doubao 録音ファイル認識（Doubao-録音ファイル認識2.0）",
    "Doubao-音声生成-1.0（音声生成）":
        "Doubao 音声生成-1.0（音声生成）",
    "Doubao-Seedream-4.5（图像生成模型4K）":
        "Doubao-Seedream-4.5（画像生成モデル4K）",
    "Doubao-Seedance-2.0（動画生成）":
        "Doubao-Seedance-2.0（動画生成）",
    "GLM-5.2（编程模型）":
        "GLM-5.2（コーディングモデル）",
    "生图5.5升级版":
        "画像生成5.5強化版",
    "豆包 SeedEdit 3.0（图像编辑・修图模型）":
        "Doubao SeedEdit 3.0（画像編集・レタッチ）",
    "Doubao-Seedance-2.5（新一代视频生成・4-30秒・支持 4K）":
        "Doubao-Seedance-2.5（次世代動画生成・4-30秒・4K対応）",
    "DeepSeek-V4.1-Flash（方舟短视频理解）":
        "DeepSeek-V4.1-Flash（Ark ショート動画理解）",
});

I18N.add("zh", {
    "豆包实时语音对话（Doubao-实时语音对话）":
        "豆包实时语音对话（Doubao-实时语音对话）",
    "Doubao-流式语音识别（流式识别）":
        "Doubao-流式语音识别（流式识别）",
    "Doubao-语音播客（语音播客）":
        "Doubao-语音播客（语音播客）",
    "豆包录音文件识别（Doubao-录音文件识别2.0）":
        "豆包录音文件识别（Doubao-录音文件识别2.0）",
    "Doubao-音声生成-1.0（音声生成）":
        "Doubao-语音生成-1.0（语音生成）",
    "Doubao-Seedream-4.5（图像生成模型4K）":
        "Doubao-Seedream-4.5（图像生成模型4K）",
    "Doubao-Seedance-2.0（動画生成）":
        "Doubao-Seedance-2.0（视频生成）",
    "GLM-5.2（编程模型）":
        "GLM-5.2（编程模型）",
    "生图5.5升级版":
        "生图5.5升级版",
    "豆包 SeedEdit 3.0（图像编辑・修图模型）":
        "豆包 SeedEdit 3.0（图像编辑・修图模型）",
    "Doubao-Seedance-2.5（新一代视频生成・4-30秒・支持 4K）":
        "Doubao-Seedance-2.5（新一代视频生成・4-30秒・支持 4K）",
    "DeepSeek-V4.1-Flash（方舟短视频理解）":
        "DeepSeek-V4.1-Flash（方舟短视频理解）",
});

I18N.add("en", {
    "豆包实时语音对话（Doubao-实时语音对话）":
        "Doubao Realtime Voice Chat (Doubao-Realtime-Voice)",
    "Doubao-流式语音识别（流式识别）":
        "Doubao Streaming ASR (streaming)",
    "Doubao-语音播客（语音播客）":
        "Doubao Audio Podcast (podcast)",
    "豆包录音文件识别（Doubao-录音文件识别2.0）":
        "Doubao Audio File ASR (Doubao-ASR 2.0)",
    "Doubao-音声生成-1.0（音声生成）":
        "Doubao TTS 1.0 (speech synthesis)",
    "Doubao-Seedream-4.5（图像生成模型4K）":
        "Doubao-Seedream-4.5 (image model 4K)",
    "Doubao-Seedance-2.0（動画生成）":
        "Doubao-Seedance-2.0 (video generation)",
    "GLM-5.2（编程模型）":
        "GLM-5.2 (coding model)",
    "生图5.5升级版":
        "Image Gen 5.5 Enhanced",
    "豆包 SeedEdit 3.0（图像编辑・修图模型）":
        "Doubao SeedEdit 3.0 (image edit / retouch)",
    "Doubao-Seedance-2.5（新一代视频生成・4-30秒・支持 4K）":
        "Doubao-Seedance-2.5 (next-gen video, 4-30s, 4K)",
    "DeepSeek-V4.1-Flash（方舟短视频理解）":
        "DeepSeek-V4.1-Flash (Ark short-video understanding)",
});

I18N.add("ko", {
    "豆包实时语音对话（Doubao-实时语音对话）":
        "Doubao 실시간 음성 대화(Doubao-실시간 음성 대화)",
    "Doubao-流式语音识别（流式识别）":
        "Doubao 스트리밍 음성 인식(스트리밍)",
    "Doubao-语音播客（语音播客）":
        "Doubao 오디오 팟캐스트(팟캐스트)",
    "豆包录音文件识别（Doubao-录音文件识别2.0）":
        "Doubao 녹음 파일 인식(Doubao-녹음 파일 인식 2.0)",
    "Doubao-音声生成-1.0（音声生成）":
        "Doubao 음성 생성-1.0(음성 생성)",
    "Doubao-Seedream-4.5（图像生成模型4K）":
        "Doubao-Seedream-4.5(이미지 생성 모델 4K)",
    "Doubao-Seedance-2.0（動画生成）":
        "Doubao-Seedance-2.0(동영상 생성)",
    "GLM-5.2（编程模型）":
        "GLM-5.2(코딩 모델)",
    "生图5.5升级版":
        "이미지 생성5.5 업그레이드",
    "豆包 SeedEdit 3.0（图像编辑・修图模型）":
        "Doubao SeedEdit 3.0(이미지 편집·보정)",
    "Doubao-Seedance-2.5（新一代视频生成・4-30秒・支持 4K）":
        "Doubao-Seedance-2.5(차세대 동영상 생성·4-30초·4K 지원)",
    "DeepSeek-V4.1-Flash（方舟短视频理解）":
        "DeepSeek-V4.1-Flash(Ark 숏폼 영상 이해)",
});

I18N.add("ru", {
    "豆包实时语音对话（Doubao-实时语音对话）":
        "Doubao: голосовой чат в реальном времени",
    "Doubao-流式语音识别（流式识别）":
        "Doubao: потоковое распознавание речи",
    "Doubao-语音播客（语音播客）":
        "Doubao: аудиоподкаст",
    "豆包录音文件识别（Doubao-录音文件识别2.0）":
        "Doubao: распознавание аудиофайлов 2.0",
    "Doubao-音声生成-1.0（音声生成）":
        "Doubao TTS 1.0 (синтез речи)",
    "Doubao-Seedream-4.5（图像生成模型4K）":
        "Doubao-Seedream-4.5 (модель изображений 4K)",
    "Doubao-Seedance-2.0（動画生成）":
        "Doubao-Seedance-2.0 (генерация видео)",
    "GLM-5.2（编程模型）":
        "GLM-5.2 (модель для кода)",
    "生图5.5升级版":
        "Генерация изображений5.5 Pro",
    "豆包 SeedEdit 3.0（图像编辑・修图模型）":
        "Doubao SeedEdit 3.0 (редактирование изображений)",
    "Doubao-Seedance-2.5（新一代视频生成・4-30秒・支持 4K）":
        "Doubao-Seedance-2.5 (видео нового поколения, 4-30с, 4K)",
    "DeepSeek-V4.1-Flash（方舟短视频理解）":
        "DeepSeek-V4.1-Flash (понимание коротких видео Ark)",
});

I18N.add("fr", {
    "豆包实时语音对话（Doubao-实时语音对话）":
        "Doubao : dialogue vocal en temps réel",
    "Doubao-流式语音识别（流式识别）":
        "Doubao : reconnaissance vocale en flux",
    "Doubao-语音播客（语音播客）":
        "Doubao : podcast audio",
    "豆包录音文件识别（Doubao-录音文件识别2.0）":
        "Doubao : transcription de fichiers audio 2.0",
    "Doubao-音声生成-1.0（音声生成）":
        "Doubao TTS 1.0 (synthèse vocale)",
    "Doubao-Seedream-4.5（图像生成模型4K）":
        "Doubao-Seedream-4.5 (modèle d’images 4K)",
    "Doubao-Seedance-2.0（動画生成）":
        "Doubao-Seedance-2.0 (génération vidéo)",
    "GLM-5.2（编程模型）":
        "GLM-5.2 (modèle de code)",
    "生图5.5升级版":
        "Génération d’images5.5 améliorée",
    "豆包 SeedEdit 3.0（图像编辑・修图模型）":
        "Doubao SeedEdit 3.0 (édition d’images)",
    "Doubao-Seedance-2.5（新一代视频生成・4-30秒・支持 4K）":
        "Doubao-Seedance-2.5 (vidéo nouvelle génération, 4-30s, 4K)",
    "DeepSeek-V4.1-Flash（方舟短视频理解）":
        "DeepSeek-V4.1-Flash (compréhension de vidéos courtes Ark)",
});

// 模板字符串在 JS 解析阶段会先吃掉一层反斜杠，旧的
// 「id|原語|…」「A: …→B: …」行因此留下了截断 key。
// 精确覆盖已补上正确词条，这里把截断 key 删除，避免 partial 匹配再次命中。
['ja', 'zh', 'en', 'ko', 'ru', 'fr'].forEach(function (code) {
    I18N.remove(code, [
        "用語集はサーバーに保存され、.sts 形式で 1 行 1 用語（id",
        "B: 今日はAIについて話しましょう。",
    ]);
});
