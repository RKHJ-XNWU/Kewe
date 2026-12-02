// ============================================================
// search_intent.dart —— 超级智能搜索：统一判定“什么时候搜、搜什么、怎么搜”。
//
// DeepSeek 维度与豆包维度共用同一套意图判定：明确查找 / 查询 / 为什么 /
// 凭什么 / 证据依据来源必须检索；新闻、价格、推荐等外部信息也需要检索；
// 问候、身份、纯创作、纯代码、普通翻译不浪费搜索额度。
// 能力边界：web 两个维度都有；image（文搜图）和 visual（图搜图）只属于
// 豆包维度，DeepSeek 不得越权调用豆包原生图片搜索。
// 判定全部走确定性规则，不额外调用模型、不增加一次模型 API 往返。
// ============================================================

import 'doubao_search.dart';
import 'super_search_keywords.dart';

/// 超级智能搜索总开关：启用统一意图判定，而不是无条件搜索每条消息。
const bool DS_SUPER_SEARCH = true;

/// 旧常量仅保留源码兼容；强制搜索策略已被意图触发式超级智能搜索取代。
@Deprecated(
    'Use DS_SUPER_SEARCH; searches are intent-triggered, not unconditional')
const bool DS_FORCE_WEB_SEARCH = false;

/// 强正信号：用户明确在要求“去外面找东西”（六语）。
///
/// 只收「动词 / 动词短语」，不裸收“找”“查”单字：
/// “我找不到方向”“我查过了”这类情绪或陈述不该触发检索。
final RegExp _searchVerbRe = RegExp(
  // —— 中文：找系 ——
  r'找一下|找一找|找找|帮我找|帮忙找|给我找|替我找|帮找|寻找|寻一下|'
  r'找一张|找几张|找张|找点|找份|找一份|找些|找几个|找一段|'
  r'找一些|找一点|找一个|找一款|找一种|找一本|找一部|找个|找下|'
  // —— 中文：搜系 ——
  r'搜一下|搜一搜|搜搜|搜搜看|搜索|搜个|搜点|'
  // —— 中文：查系 ——
  r'查一下|查一查|查查|查询|帮我查|帮忙查|检索|查资料|查下|'
  // —— 中文：有没有 / 在哪 ——
  r'有没有|哪里有|哪儿有|哪边有|哪有|什么地方有|在哪里买|哪里买|哪买|'
  r'在哪下载|哪里下载|哪个网站|什么网站|什么平台|哪个平台|'
  r'哪里可以买|哪里能买|哪里能买到|哪里可以买到|在哪儿买|在哪能买|哪里有的卖|'
  // —— 中文：求推荐 / 介绍 ——
  r'推荐一下|推荐几个|推荐个|推荐一些|求推荐|有什么推荐|求个推荐|'
  r'介绍一下|介绍下|介绍几个|盘点一下|盘点下|汇总一下|整理一下|整理一份|'
  // —— 中文：打听 ——
  r'打听一下|打听下|问一下|问问看|谁能告诉我|告诉我一下|帮我了解|了解一下|'
  // —— 中文：上网 ——
  r'网上找|上网找|网上搜|上网搜|网上查|上网查|上网看|'
  // —— 英文 ——
  r'\bfind\b|\blook\s+for\b|\bsearch\b|\blook\s*up\b|\bgoogle\b|'
  r'\bshow\s+me\b|\bget\s+me\b|\bwhere\s+(?:can|to)\s+(?:i\s+)?(?:find|buy|get)\b|'
  r'\bany\s+(?:good|recommend)|recommend|suggest|tell\s+me\s+about|'
  r"\bwhat(?:'s|\s+is)\s+the\s+latest\b|\bhow\s+much\s+(?:is|does)\b|"
  // —— 日文 ——
  r'探して|探す|検索して|検索|調べて|調べる|見つけて|教えて|'
  r'どこで買|どこに売|おすすめ|ありますか|どんな感じ|'
  // —— 韩文 ——
  r'찾아|찾아줘|검색해|검색|알려줘|어디서|추천해|추천|있나요|어떤|'
  // —— 俄文 ——
  r'найди|найти|поищи|поиск|ищи|подскажи|где\s+(?:купить|найти)|'
  // —— 法文 ——
  r'cherche|chercher|trouve|trouver|recherche|où\s+(?:acheter|trouver)|'
  r'recommande|suggère',
  caseSensitive: false,
);

/// 原因质疑 / 来源依据 / 事实核验：必须拿外部证据，不能只凭模型记忆。
final RegExp _sourceRe = RegExp(
  r'为什么|为何|凭什么|有何依据|依据是什么|证据是什么|来源是什么|'
  r'拿出证据|给出依据|拿出依据|证明一下|怎么证明|拿什么证明|'
  r'事实核查|核实一下|查证|验证一下|真的假的|是真是假|'
  r'来源|依据|出处|引用|证据|原文|报道|参考(资料|文献)?|资料|文献|链接|'
  r'なぜ|どうして|根拠|出典|情報源|証拠|ソース|裏付け|検証|ファクトチェック|'
  r'왜|근거|증거|출처|원문|검증|팩트|'
  r'почему|источник|ссылк|доказательств|докаж|проверь|факт|'
  r'pourquoi|preuve|prouve|justifie|source|citation|reference|evidence|proof|'
  r'link|why|prove|fact[- ]?check|verify|substantiate|back\s+up',
  caseSensitive: false,
);

/// 时效性：必须有“今天/最新/现在 + 具体域”，避免“今天写篇作文”误搜。
final RegExp _timeSensitiveRe = RegExp(
  r'最新|实时|即时|快讯|刚刚发生|今天几号|今天星期|今日日期|现在几点|几点了|'
  r'当前时间|今天(的)?(天气|新闻|股价|汇率|比分|价格|政策|发布|上映|开售|情况)|'
  r'现在(的)?(天气|时间|汇率|股价|比分|情况)|当前(价格|汇率|股价|政策|版本|情况)|'
  r'目前(价格|汇率|股价|政策|版本|情况)|今年(的)?(政策|新闻|发布|版本|价格)|'
  r'近期(新闻|动态|消息|发布|版本|政策)|最近(的)?(新闻|动态|消息|发布|版本)|'
  r'截至(今天|目前)|'
  r"latest|breaking|real[- ]?time|today(?:'s)?\s+(?:news|weather|price|score)|"
  r'what\s+time|current\s+(?:price|version|policy|status)|'
  r'現在|リアルタイム|'
  r'최신|실시간|오늘\s*(뉴스|날씨|주가|환율)|'
  r'последн|сегодня|сейчас|'
  r"dernières|actualité|aujourd'hui",
  caseSensitive: false,
);

/// 纯定义 / 语言问题：内部知识足够，不搜。
final RegExp _definitionRe = RegExp(
  r'是什么意思|什么意思|是什么|什么是|定义|含义|怎么读|读音|发音|翻译|'
  r'语法|区别|解释一下|举个例子|'
  r'what\s+(?:is|does|means?)|meaning|definition|pronounce|translate|'
  r'とは|意味|読み方|'
  r'뜻|무슨\s*의미|'
  r'значение|перевод|'
  r'signifie|définition|traduction',
  caseSensitive: false,
);

/// 问候 / 寒暄 / 自我介绍：不搜。
final RegExp _smallTalkRe = RegExp(
  r'^(你好|您好|嗨|哈喽|在吗|在么|早上好|中午好|晚上好|晚安|谢谢|多谢|辛苦了|哈哈|'
  r'hi|hello|hey|good\s+(?:morning|evening)|thanks|thank\s+you|'
  r'こんにちは|おはよう|こんばんは|ありがとう|おやすみ|'
  r'안녕|안녕하세요|고마워|'
  r'привет|здравствуйте|спасибо|'
  r'bonjour|salut|merci)'
  r'[\s!！。,.，?？~～]*$',
  caseSensitive: false,
);

final RegExp _identityRe = RegExp(
  r'你是谁|你叫什么|你叫什么名字|你能做什么|介绍一下你自己|'
  r'who\s+are\s+you|what\s+can\s+you\s+do|'
  r'あなたは誰|自己紹介|'
  r'너는\s*누구|'
  r'кто\s+ты|'
  r'qui\s+es-tu',
  caseSensitive: false,
);

/// 创作 / 代码 / 翻译 / 改写：默认内部完成。
final RegExp _creativeRe = RegExp(
  r'写一(篇|份|段|首|个|套)|帮我写|写个|写一段|生成一(篇|份|段|首|个|套)|'
  r'创作|作文|诗歌|小说|故事|文案|剧本|代码|函数|算法|'
  r'翻译|润色|改写|续写|扩写|总结一下|解释一下|'
  r'write|compose|create|story|poem|novel|essay|code|function|script|'
  r'translate|rewrite|summarize|'
  r'書いて|作成|小説|物語|コード|翻訳|要約|'
  r'작성|소설|코드|번역|요약|'
  r'напиши|создай|код|перевод|'
  r'écris|crée|code|traduction',
  caseSensitive: false,
);

/// 明确的外部事实域。
final RegExp _factualRe = RegExp(
  r'新闻|头条|时事|天气|气温|下雨|台风|预报|'
  r'股价|股票|汇率|金价|油价|币价|行情|市值|财报|'
  r'比分|赛果|赛程|冠军|排名|积分榜|'
  r'价格|多少钱|报价|售价|优惠|折扣|促销|免费吗|收费标准|'
  r'政策|法规|条例|通知|公告|发布会|上映|开售|预售|版本更新|'
  r'航班|机票|高铁|火车|公交|地铁|路况|堵车|'
  r'附近|营业时间|官网|门票|地址|电话|邮编|'
  r'news|weather|temperature|stock\s+price|exchange\s+rate|market\s+price|'
  r'score|ranking|price|cost|how\s+much|policy|regulation|release\s+date|'
  r'flight|train|traffic|nearby|opening\s+hours|official\s+site|address|phone|'
  r'ニュース|天気|株価|為替|値段|価格|政策|発表|'
  r'뉴스|날씨|주가|환율|가격|정책|발표|'
  r'новост|погод|курс|цен|политик|'
  r'actualité|météo|prix|politique',
  caseSensitive: false,
);

/// 推荐 / 评测 / 教程 / 对比 —— 这类问题必须知道“外面有什么”，内部知识会过时。
final RegExp _adviceRe = RegExp(
  r'推荐|测评|评测|开箱|口碑|排行|排行榜|榜单|哪个好|哪个更好|哪家好|'
  r'值得买|值不值|好用吗|怎么样|好不好|靠谱吗|安全吗|对比一下|怎么选|'
  r'教程|怎么用|怎么安装|如何安装|使用说明|入门指南|避坑|注意事项|'
  r'有什么好玩|有什么好吃|有什么景点|有什么特产|值得去|值得一看|值得玩|'
  r'去哪儿玩|去哪玩|玩什么|吃什么|好玩吗|好吃吗|必去|打卡地|旅游攻略|自由行|'
  r'review|comparison|which\s+is\s+better|worth\s+(?:buying|it)|tutorial|guide|'
  r'recommend|best\s+\w+|how\s+to\s+(?:use|install)|'
  r'おすすめ|レビュー|比較|どっち|使い方|'
  r'추천|리뷰|비교|어떤 게|사용법|'
  r'рекоменд|обзор|сравн|как\s+использовать|'
  r'recommand|avis|comparaison|comment\s+utiliser',
  caseSensitive: false,
);

/// 图片 / 照片：文搜图。
const List<String> _imageWords = <String>[
  // 中文
  '图片', '照片', '图像', '壁纸', '头像', '海报', '插画', '插圖', '插图',
  '找图', '搜图', '搜图片', '图搜', '配图', '素材', '截图', '长什么样',
  '来点图', '给我图', '看图', '找几张', '相似图', '同款图', '高清图',
  '这张图', '这个图', '这幅图', '图里是什么', '图中是什么',
  '相似图片', '类似图片', '相似的图', '类似的图', '差不多的图', '像这样的图',
  '这种图', '那种图', '找张图', '来张图', '发张图', '给我张图', '高清大图',
  '无版权图', '免版权', '素材图', '参考图', '示意图', '实物图', '细节图',
  // 英文
  'image', 'photo', 'picture', 'wallpaper', 'poster', 'illustration',
  'look like', 'show me', 'thumbnail', 'avatar', 'similar image',
  // 日文
  '画像', '写真', '壁紙', 'アイコン', 'イラスト', 'ポスター', '似ている画像',
  // 韩文
  '이미지', '사진', '배경화면', '아이콘', '일러스트',
  // 俄文
  'картинк', 'изображени', 'фото', 'обои',
  // 法文
  'fond d’écran', "fond d'ecran",
];

/// 带图时的“识别 / 找相似”信号 —— 决定走 visual（图搜图）。
final RegExp _visualRe = RegExp(
  r'相似|同款|类似|同类型|差不多的|像这个|像这张|一样的|'
  r'这是哪|这是哪里|什么地方|哪个地方|什么地点|哪座城市|哪国|'
  r'什么植物|什么动物|什么花|什么鸟|什么虫|什么品种|什么型号|什么牌子|什么品牌|'
  r'什么东西|这是什么|这叫什么|认一下|识别一下|识别下|看看这是什么|'
  r'similar|same\s+as|where\s+is\s+this|what\s+is\s+this|identify|'
  r'似ている|どこ|何の|同じ|'
  r'비슷한|같은|어디|무엇|'
  r'похож|такой\s+же|где\s+это|что\s+это|'
  r"similaire|même|où\s+est|qu'est-ce",
  caseSensitive: false,
);

/// 带图时对“当前这张图”的指代。
final RegExp _thisImageRe = RegExp(
  r'这张图|这个图|这幅图|这张照片|这个照片|图里|图中|上图|下图|'
  r'this\s+(?:image|photo|picture)|in\s+the\s+(?:image|photo)|'
  r'この(?:画像|写真)|'
  r'이\s*(?:이미지|사진)|'
  r'эт(?:а|о|у)\s+(?:картинк|фото)|'
  r'cette\s+(?:image|photo)',
  caseSensitive: false,
);

final RegExp _urlRe = RegExp(r'https?://|www\.', caseSensitive: false);

/// 判定本轮该走哪种检索；[mode] 为空表示不检索。
///
/// [hasImage] 表示本轮是否带了图片附件 —— 带图时“找相似 / 这是哪 /
/// 这是什么”直接走 visual 图搜图，而不是让模型凭记忆猜。
({bool need, String mode, String reason}) dbSearchModeIntent(
  String raw, {
  bool forced = false,
  bool hasImage = false,
}) {
  final text = raw.trim();
  if (forced) {
    final m = _imageModeOf(text, hasImage: hasImage);
    return (
      need: true,
      mode: m.isEmpty ? 'web' : m,
      reason: '用户显式指定信源/插件，必须检索',
    );
  }
  if (text.isEmpty) {
    return (need: false, mode: '', reason: '空消息');
  }
  final low = text.toLowerCase();

  // 0) 超级智能搜索只决定“是否搜、搜什么”，不无条件检索每条消息。
  //    DS_FORCE_WEB_SEARCH 已废弃并固定为 false，保留仅为旧源码兼容。

  // 1) 链接：用户给了 URL，默认需要抓取/核对。
  if (_urlRe.hasMatch(low)) {
    return (need: true, mode: 'web', reason: '包含 URL，需要读取外部页面');
  }

  // 2) 300+ 显式关键词：任意命中即检索，“最新/查询/检索”不再要求额外语境。
  if (hasSuperSearchKeyword(low)) {
    final mode = _imageModeOf(text, hasImage: hasImage);
    return (
      need: true,
      mode: mode.isEmpty ? 'web' : mode,
      reason: '命中超级智能搜索显式关键词表（300+）',
    );
  }

  // 3) 用户明确要来源 / 依据 / 引用。
  if (_sourceRe.hasMatch(low)) {
    return (need: true, mode: 'web', reason: '用户要求来源/依据/引用');
  }

  // 3) 用户明确要求“去找”：这是本轮重写的重点。
  if (_searchVerbRe.hasMatch(low)) {
    final mode = _imageModeOf(text, hasImage: hasImage);
    return (
      need: true,
      mode: mode.isEmpty ? 'web' : mode,
      reason: mode == 'image'
          ? '用户明确要求查找图片'
          : (mode == 'visual' ? '用户明确要求图搜图' : '用户明确要求搜索/查询'),
    );
  }

  // 4) 图片 / 视觉意图（即使没说“搜”，要图就是要外部图）。
  final imgMode = _imageModeOf(text, hasImage: hasImage);
  if (imgMode == 'visual') {
    return (need: true, mode: 'visual', reason: '带图并要求找相似/识别图中内容');
  }
  if (imgMode == 'image') {
    return (need: true, mode: 'image', reason: '用户要图片/照片/相似图');
  }

  // 5) 明确时效性。
  if (_timeSensitiveRe.hasMatch(low)) {
    return (need: true, mode: 'web', reason: '问题具有时效性，需要实时信息');
  }

  // 6) 纯定义 / 语言问题：内部知识足够，不搜。
  if (_definitionRe.hasMatch(low)) {
    return (need: false, mode: '', reason: '定义/语言类问题，内部知识可答');
  }

  // 7) 问候、寒暄、自我介绍：不搜。
  if (_smallTalkRe.hasMatch(low) || _identityRe.hasMatch(low)) {
    return (need: false, mode: '', reason: '问候/寒暄/自我介绍，不需要联网');
  }

  // 8) 创作、代码、翻译、总结：默认内部完成。
  if (_creativeRe.hasMatch(low)) {
    return (need: false, mode: '', reason: '创作/代码/翻译类任务，内部知识可完成');
  }

  // 9) 外部实时事实。
  if (_factualRe.hasMatch(low)) {
    return (need: true, mode: 'web', reason: '问题涉及外部实时事实，需要联网核对');
  }

  // 10) 推荐 / 评测 / 教程 / 对比。
  if (_adviceRe.hasMatch(low)) {
    return (need: true, mode: 'web', reason: '推荐/评价/教程类问题，需要外部信息');
  }

  return (need: false, mode: '', reason: '内部知识可回答，跳过联网以节省额度');
}

/// 兼容旧签名：只要“是否联网”的调用方继续可用。
({bool need, String reason}) dbWebSearchIntent(String raw,
    {bool forced = false, bool hasImage = false}) {
  final r = dbSearchModeIntent(raw, forced: forced, hasImage: hasImage);
  return (need: r.need, reason: r.reason);
}

/// 本轮检索类型：visual（图搜图）/ image（文搜图）/ ''（不检索图片）。
String _imageModeOf(String text, {required bool hasImage}) {
  // “画一张猫”是生成，不是检索。
  if (dbIsImageGenIntent(text)) return '';
  final low = text.toLowerCase();
  if (hasImage && _visualRe.hasMatch(low)) return 'visual';
  // 带图 + 明确查找（“帮我找找/找一下”）也是图搜图，不再漏回 web。
  if (hasImage && _searchVerbRe.hasMatch(low)) return 'visual';
  // 带图 + “这张图 / 图里 / 图中” → 用户在问这张图本身，走图搜图。
  if (hasImage && _thisImageRe.hasMatch(low)) return 'visual';
  for (final w in _imageWords) {
    if (low.contains(w)) return 'image';
  }
  return '';
}

/// 维度能力隔离：原生文搜图/图搜图只属于豆包维度。
/// DeepSeek 维度复用相同意图判定，但最终只走自己的网页搜索。
String superSearchTypeForDimension({
  required bool doubaoDimension,
  required String mode,
}) {
  if (doubaoDimension && (mode == 'image' || mode == 'visual')) return mode;
  return 'web';
}
