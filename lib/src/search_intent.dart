// ============================================================
// search_intent.dart —— 超级智能搜索：统一判定“什么时候搜、搜什么、怎么搜”。
//
// DeepSeek 维度与豆包维度共用同一套意图判定：明确查找 / 查询 / 为什么 /
// 凭什么 / 证据依据来源必须检索；新闻、价格、推荐等外部信息也需要检索；
// 问候、身份、纯创作、纯代码、普通翻译不浪费搜索额度。
// 能力边界：web / image（文搜图）/ visual（图搜图）两个维度都支持：
// DeepSeek 走官方 Search API（text_to_image / image_to_image），
// 豆包走豆包搜索 Global 版（image / visual）。
// 判定全部走确定性规则，不额外调用模型、不增加一次模型 API 往返。
// ============================================================

import 'doubao_search.dart';
import 'super_search_keywords.dart';

/// 超级智能搜索总开关：启用统一意图判定，而不是无条件搜索每条消息。
const bool DS_SUPER_SEARCH = true;

/// 超级智能搜索：65 种可解释意图。
///
/// 每条意图都明确「要不要搜、搜什么类型、属于哪一组」。意图表不是装饰：
/// 意图判定结果会返回 intentId，日志、测试和前端进度都按它解释为什么搜/不搜。
class SuperSearchIntentDef {
  final String id;
  final String group;
  final bool need;
  final String mode;
  final String description;

  const SuperSearchIntentDef({
    required this.id,
    required this.group,
    required this.need,
    required this.mode,
    required this.description,
  });
}

const List<SuperSearchIntentDef> superSearchIntents = <SuperSearchIntentDef>[
  SuperSearchIntentDef(
      id: 'explicit_search',
      group: 'explicit',
      need: true,
      mode: 'web',
      description: '用户明确要求搜索'),
  SuperSearchIntentDef(
      id: 'explicit_lookup',
      group: 'explicit',
      need: true,
      mode: 'web',
      description: '用户要求查找/查询具体对象'),
  SuperSearchIntentDef(
      id: 'explicit_verify',
      group: 'explicit',
      need: true,
      mode: 'web',
      description: '用户要求核实/验证事实'),
  SuperSearchIntentDef(
      id: 'url_fetch',
      group: 'explicit',
      need: true,
      mode: 'web',
      description: '消息包含 URL，需要读取页面'),
  SuperSearchIntentDef(
      id: 'source_evidence',
      group: 'evidence',
      need: true,
      mode: 'web',
      description: '要求来源、依据、证据或引用'),
  SuperSearchIntentDef(
      id: 'latest_news',
      group: 'time',
      need: true,
      mode: 'web',
      description: '最新新闻/动态'),
  SuperSearchIntentDef(
      id: 'breaking_news',
      group: 'time',
      need: true,
      mode: 'web',
      description: '突发/快讯/实时事件'),
  SuperSearchIntentDef(
      id: 'weather_now',
      group: 'weather',
      need: true,
      mode: 'web',
      description: '当前天气实况'),
  SuperSearchIntentDef(
      id: 'weather_forecast',
      group: 'weather',
      need: true,
      mode: 'web',
      description: '天气预报/趋势'),
  SuperSearchIntentDef(
      id: 'weather_alert',
      group: 'weather',
      need: true,
      mode: 'web',
      description: '气象预警/台风/暴雨'),
  SuperSearchIntentDef(
      id: 'stock_quote',
      group: 'finance',
      need: true,
      mode: 'web',
      description: '股票行情/股价'),
  SuperSearchIntentDef(
      id: 'crypto_quote',
      group: 'finance',
      need: true,
      mode: 'web',
      description: '加密货币行情'),
  SuperSearchIntentDef(
      id: 'forex_rate',
      group: 'finance',
      need: true,
      mode: 'web',
      description: '汇率'),
  SuperSearchIntentDef(
      id: 'commodities_price',
      group: 'finance',
      need: true,
      mode: 'web',
      description: '金价/油价/大宗商品'),
  SuperSearchIntentDef(
      id: 'market_index',
      group: 'finance',
      need: true,
      mode: 'web',
      description: '指数/大盘/行情'),
  SuperSearchIntentDef(
      id: 'company_finance',
      group: 'finance',
      need: true,
      mode: 'web',
      description: '财报/市值/招股书'),
  SuperSearchIntentDef(
      id: 'sports_score',
      group: 'sports',
      need: true,
      mode: 'web',
      description: '比分/赛果'),
  SuperSearchIntentDef(
      id: 'sports_schedule',
      group: 'sports',
      need: true,
      mode: 'web',
      description: '赛程/对阵'),
  SuperSearchIntentDef(
      id: 'sports_ranking',
      group: 'sports',
      need: true,
      mode: 'web',
      description: '排名/积分榜'),
  SuperSearchIntentDef(
      id: 'event_schedule',
      group: 'event',
      need: true,
      mode: 'web',
      description: '活动/发布会/上映/开售时间'),
  SuperSearchIntentDef(
      id: 'movie_release',
      group: 'media',
      need: true,
      mode: 'web',
      description: '电影/剧集上映与票房'),
  SuperSearchIntentDef(
      id: 'game_update',
      group: 'media',
      need: true,
      mode: 'web',
      description: '游戏版本/活动更新'),
  SuperSearchIntentDef(
      id: 'music_release',
      group: 'media',
      need: true,
      mode: 'web',
      description: '音乐/专辑发布'),
  SuperSearchIntentDef(
      id: 'tech_release',
      group: 'tech',
      need: true,
      mode: 'web',
      description: '数码/硬件新品发布'),
  SuperSearchIntentDef(
      id: 'software_version',
      group: 'tech',
      need: true,
      mode: 'web',
      description: '软件版本/更新日志'),
  SuperSearchIntentDef(
      id: 'api_docs',
      group: 'tech',
      need: true,
      mode: 'web',
      description: 'API/开发文档'),
  SuperSearchIntentDef(
      id: 'open_source',
      group: 'tech',
      need: true,
      mode: 'web',
      description: '开源仓库/项目'),
  SuperSearchIntentDef(
      id: 'product_price',
      group: 'commerce',
      need: true,
      mode: 'web',
      description: '商品价格/报价'),
  SuperSearchIntentDef(
      id: 'product_review',
      group: 'commerce',
      need: true,
      mode: 'web',
      description: '商品评测/口碑'),
  SuperSearchIntentDef(
      id: 'product_compare',
      group: 'commerce',
      need: true,
      mode: 'web',
      description: '商品对比/怎么选'),
  SuperSearchIntentDef(
      id: 'buying_guide',
      group: 'commerce',
      need: true,
      mode: 'web',
      description: '购买建议/避坑'),
  SuperSearchIntentDef(
      id: 'coupon_discount',
      group: 'commerce',
      need: true,
      mode: 'web',
      description: '优惠券/折扣/促销'),
  SuperSearchIntentDef(
      id: 'ecommerce',
      group: 'commerce',
      need: true,
      mode: 'web',
      description: '电商在售/购买渠道'),
  SuperSearchIntentDef(
      id: 'logistics',
      group: 'commerce',
      need: true,
      mode: 'web',
      description: '快递/物流/运单'),
  SuperSearchIntentDef(
      id: 'flight_status',
      group: 'travel',
      need: true,
      mode: 'web',
      description: '航班动态/机票'),
  SuperSearchIntentDef(
      id: 'train_schedule',
      group: 'travel',
      need: true,
      mode: 'web',
      description: '高铁/火车时刻'),
  SuperSearchIntentDef(
      id: 'traffic_route',
      group: 'travel',
      need: true,
      mode: 'web',
      description: '路况/拥堵/路线'),
  SuperSearchIntentDef(
      id: 'map_place',
      group: 'travel',
      need: true,
      mode: 'web',
      description: '地点/地址/地图'),
  SuperSearchIntentDef(
      id: 'local_food',
      group: 'local',
      need: true,
      mode: 'web',
      description: '附近餐厅/美食'),
  SuperSearchIntentDef(
      id: 'hotel',
      group: 'local',
      need: true,
      mode: 'web',
      description: '酒店/住宿'),
  SuperSearchIntentDef(
      id: 'attraction',
      group: 'local',
      need: true,
      mode: 'web',
      description: '景点/游玩'),
  SuperSearchIntentDef(
      id: 'ticket',
      group: 'local',
      need: true,
      mode: 'web',
      description: '门票/预约'),
  SuperSearchIntentDef(
      id: 'government_policy',
      group: 'public',
      need: true,
      mode: 'web',
      description: '政策/政府通知'),
  SuperSearchIntentDef(
      id: 'law_regulation',
      group: 'public',
      need: true,
      mode: 'web',
      description: '法律法规/条例'),
  SuperSearchIntentDef(
      id: 'standard_spec',
      group: 'public',
      need: true,
      mode: 'web',
      description: '标准/规范/参数'),
  SuperSearchIntentDef(
      id: 'official_announcement',
      group: 'public',
      need: true,
      mode: 'web',
      description: '官方公告/声明'),
  SuperSearchIntentDef(
      id: 'public_health',
      group: 'public',
      need: true,
      mode: 'web',
      description: '公共卫生/疾控'),
  SuperSearchIntentDef(
      id: 'medical_guideline',
      group: 'public',
      need: true,
      mode: 'web',
      description: '诊疗指南/药品说明'),
  SuperSearchIntentDef(
      id: 'disaster_alert',
      group: 'public',
      need: true,
      mode: 'web',
      description: '灾害/地震/台风预警'),
  SuperSearchIntentDef(
      id: 'epidemic_data',
      group: 'public',
      need: true,
      mode: 'web',
      description: '疫情数据'),
  SuperSearchIntentDef(
      id: 'education_exam',
      group: 'public',
      need: true,
      mode: 'web',
      description: '考试/招生/院校'),
  SuperSearchIntentDef(
      id: 'job_salary',
      group: 'public',
      need: true,
      mode: 'web',
      description: '招聘/薪资'),
  SuperSearchIntentDef(
      id: 'housing_price',
      group: 'public',
      need: true,
      mode: 'web',
      description: '房价/楼盘'),
  SuperSearchIntentDef(
      id: 'company_info',
      group: 'entity',
      need: true,
      mode: 'web',
      description: '公司/组织信息'),
  SuperSearchIntentDef(
      id: 'person_info',
      group: 'entity',
      need: true,
      mode: 'web',
      description: '人物/公开资料'),
  SuperSearchIntentDef(
      id: 'historical_fact',
      group: 'knowledge',
      need: true,
      mode: 'web',
      description: '历史事实/事件'),
  SuperSearchIntentDef(
      id: 'science_fact',
      group: 'knowledge',
      need: true,
      mode: 'web',
      description: '科学事实/共识'),
  SuperSearchIntentDef(
      id: 'academic_paper',
      group: 'knowledge',
      need: true,
      mode: 'web',
      description: '论文/期刊/学术'),
  SuperSearchIntentDef(
      id: 'statistics_data',
      group: 'knowledge',
      need: true,
      mode: 'web',
      description: '统计数据/数据集'),
  SuperSearchIntentDef(
      id: 'definition',
      group: 'negative',
      need: false,
      mode: '',
      description: '纯定义/语言问题'),
  SuperSearchIntentDef(
      id: 'translation',
      group: 'negative',
      need: false,
      mode: '',
      description: '翻译/改写'),
  SuperSearchIntentDef(
      id: 'creative_writing',
      group: 'negative',
      need: false,
      mode: '',
      description: '创作/文案/总结'),
  SuperSearchIntentDef(
      id: 'code_generation',
      group: 'negative',
      need: false,
      mode: '',
      description: '写代码/调试'),
  SuperSearchIntentDef(
      id: 'math_calculation',
      group: 'negative',
      need: false,
      mode: '',
      description: '纯数学计算'),
  SuperSearchIntentDef(
      id: 'small_talk',
      group: 'negative',
      need: false,
      mode: '',
      description: '问候/寒暄/身份'),
];

/// 一条可解释规则：id、意图、是否需要检索、检索类型、优先级、正则。
class SuperSearchRuleSpec {
  final String id;
  final String intent;
  final bool need;
  final String mode;
  final int priority;
  final String pattern;

  const SuperSearchRuleSpec({
    required this.id,
    required this.intent,
    required this.need,
    required this.mode,
    required this.priority,
    required this.pattern,
  });
}

/// 70 条六语搜索规则。优先级从高到低决定诊断命中的第一条。
const List<SuperSearchRuleSpec> superSearchRuleSpecs = <SuperSearchRuleSpec>[
  SuperSearchRuleSpec(
      id: 'url',
      intent: 'url_fetch',
      need: true,
      mode: 'web',
      priority: 100,
      pattern: r'https?://|www\.'),
  SuperSearchRuleSpec(
      id: 'explicit_search_zh',
      intent: 'explicit_search',
      need: true,
      mode: 'web',
      priority: 90,
      pattern: r'搜索|搜寻|检索|查询|查一下|查找|帮我查|帮我搜|帮我找|找一下|找找|联网|网上查|网上搜|上网查|查资料'),
  SuperSearchRuleSpec(
      id: 'explicit_search_en',
      intent: 'explicit_search',
      need: true,
      mode: 'web',
      priority: 90,
      pattern:
          r'\b(search|look\s*up|find|google|browse|research|verify|fact[- ]?check)\b'),
  SuperSearchRuleSpec(
      id: 'explicit_search_ja',
      intent: 'explicit_search',
      need: true,
      mode: 'web',
      priority: 90,
      pattern: r'検索|調べ|探して|教えて|ググ'),
  SuperSearchRuleSpec(
      id: 'explicit_search_ko',
      intent: 'explicit_search',
      need: true,
      mode: 'web',
      priority: 90,
      pattern: r'검색|찾아|조회|알아봐'),
  SuperSearchRuleSpec(
      id: 'explicit_search_ru',
      intent: 'explicit_search',
      need: true,
      mode: 'web',
      priority: 90,
      pattern: r'поиск|найди|найти|ищи|проверь|загугли'),
  SuperSearchRuleSpec(
      id: 'explicit_search_fr',
      intent: 'explicit_search',
      need: true,
      mode: 'web',
      priority: 90,
      pattern: r'recherche|cherche|trouve|vérifie|googler'),
  SuperSearchRuleSpec(
      id: 'source_zh',
      intent: 'source_evidence',
      need: true,
      mode: 'web',
      priority: 86,
      pattern: r'来源|出处|证据|依据|引用|原文|报道|参考资料|文献|链接|凭什么|怎么证明'),
  SuperSearchRuleSpec(
      id: 'source_en',
      intent: 'source_evidence',
      need: true,
      mode: 'web',
      priority: 86,
      pattern:
          r'\b(source|citation|reference|evidence|proof|fact[- ]?check|verify|why|prove)\b'),
  SuperSearchRuleSpec(
      id: 'source_ja',
      intent: 'source_evidence',
      need: true,
      mode: 'web',
      priority: 86,
      pattern: r'根拠|出典|情報源|証拠|ソース|裏付け|検証'),
  SuperSearchRuleSpec(
      id: 'source_ko',
      intent: 'source_evidence',
      need: true,
      mode: 'web',
      priority: 86,
      pattern: r'근거|증거|출처|원문|검증|팩트'),
  SuperSearchRuleSpec(
      id: 'source_ru',
      intent: 'source_evidence',
      need: true,
      mode: 'web',
      priority: 86,
      pattern: r'почему|источник|ссылк|доказательств|докаж|проверь|факт'),
  SuperSearchRuleSpec(
      id: 'source_fr',
      intent: 'source_evidence',
      need: true,
      mode: 'web',
      priority: 86,
      pattern: r'pourquoi|preuve|prouve|justifie|source|citation|référence'),
  SuperSearchRuleSpec(
      id: 'latest_zh',
      intent: 'latest_news',
      need: true,
      mode: 'web',
      priority: 80,
      pattern:
          r'最新|实时|即时|快讯|刚刚发生|突发|今日|今天(的)?(新闻|天气|股价|汇率|比分|价格|政策|发布)|最近(的)?(新闻|动态|消息)'),
  SuperSearchRuleSpec(
      id: 'latest_en',
      intent: 'latest_news',
      need: true,
      mode: 'web',
      priority: 80,
      pattern:
          r"\blatest\b|\bbreaking\b|real[- ]?time|today(?:'s)?\s+(?:news|weather|price|score)|current\s+(?:price|version|policy|status)"),
  SuperSearchRuleSpec(
      id: 'latest_ja',
      intent: 'latest_news',
      need: true,
      mode: 'web',
      priority: 80,
      pattern: r'最新|リアルタイム|速報|今日の(ニュース|天気|株価)'),
  SuperSearchRuleSpec(
      id: 'latest_ko',
      intent: 'latest_news',
      need: true,
      mode: 'web',
      priority: 80,
      pattern: r'최신|실시간|속보|오늘\s*(뉴스|날씨|주가|환율)'),
  SuperSearchRuleSpec(
      id: 'latest_ru',
      intent: 'latest_news',
      need: true,
      mode: 'web',
      priority: 80,
      pattern: r'последн|сегодня|сейчас|срочно'),
  SuperSearchRuleSpec(
      id: 'latest_fr',
      intent: 'latest_news',
      need: true,
      mode: 'web',
      priority: 80,
      pattern: r"dernières|actualité|aujourd'hui|urgent"),
  SuperSearchRuleSpec(
      id: 'weather_zh',
      intent: 'weather_now',
      need: true,
      mode: 'web',
      priority: 78,
      pattern: r'天气|气温|下雨|台风|暴雨|气象|预报|空气质量|雾霾'),
  SuperSearchRuleSpec(
      id: 'weather_en',
      intent: 'weather_now',
      need: true,
      mode: 'web',
      priority: 78,
      pattern: r'\bweather\b|temperature|forecast|rain|typhoon|air quality'),
  SuperSearchRuleSpec(
      id: 'weather_ja',
      intent: 'weather_now',
      need: true,
      mode: 'web',
      priority: 78,
      pattern: r'天気|気温|台風|雨|予報|気象'),
  SuperSearchRuleSpec(
      id: 'weather_ko',
      intent: 'weather_now',
      need: true,
      mode: 'web',
      priority: 78,
      pattern: r'날씨|기온|태풍|비|예보|기상'),
  SuperSearchRuleSpec(
      id: 'weather_ru',
      intent: 'weather_now',
      need: true,
      mode: 'web',
      priority: 78,
      pattern: r'погод|температур|дожд|тайфун|прогноз'),
  SuperSearchRuleSpec(
      id: 'weather_fr',
      intent: 'weather_now',
      need: true,
      mode: 'web',
      priority: 78,
      pattern: r'météo|température|pluie|typhon|prévisions'),
  SuperSearchRuleSpec(
      id: 'finance_zh',
      intent: 'stock_quote',
      need: true,
      mode: 'web',
      priority: 76,
      pattern: r'股价|股票|汇率|金价|油价|币价|行情|市值|财报|基金净值|大盘|指数'),
  SuperSearchRuleSpec(
      id: 'finance_en',
      intent: 'stock_quote',
      need: true,
      mode: 'web',
      priority: 76,
      pattern:
          r'stock\s+price|exchange\s+rate|market\s+price|gold\s+price|oil\s+price|crypto|market\s+cap|earnings'),
  SuperSearchRuleSpec(
      id: 'sports_zh',
      intent: 'sports_score',
      need: true,
      mode: 'web',
      priority: 74,
      pattern: r'比分|赛果|赛程|冠军|排名|积分榜|世界杯|NBA|中超|英超'),
  SuperSearchRuleSpec(
      id: 'sports_en',
      intent: 'sports_score',
      need: true,
      mode: 'web',
      priority: 74,
      pattern:
          r'\bscore\b|fixture|standings|championship|world\s+cup|nba|premier\s+league'),
  SuperSearchRuleSpec(
      id: 'price_zh',
      intent: 'product_price',
      need: true,
      mode: 'web',
      priority: 72,
      pattern: r'价格|多少钱|报价|售价|优惠|折扣|促销|免费吗|收费标准'),
  SuperSearchRuleSpec(
      id: 'price_en',
      intent: 'product_price',
      need: true,
      mode: 'web',
      priority: 72,
      pattern: r'\bprice\b|\bcost\b|how\s+much|discount|coupon|deal'),
  SuperSearchRuleSpec(
      id: 'policy_zh',
      intent: 'government_policy',
      need: true,
      mode: 'web',
      priority: 70,
      pattern: r'政策|法规|条例|通知|公告|发布会|政府|卫健委|教育部|工信部'),
  SuperSearchRuleSpec(
      id: 'policy_en',
      intent: 'government_policy',
      need: true,
      mode: 'web',
      priority: 70,
      pattern:
          r'policy|regulation|official\s+announcement|government|ministry'),
  SuperSearchRuleSpec(
      id: 'travel_zh',
      intent: 'attraction',
      need: true,
      mode: 'web',
      priority: 68,
      pattern: r'旅游|景点|攻略|自由行|门票|酒店|民宿|机票|航班|高铁|火车|公交|地铁|路况|堵车'),
  SuperSearchRuleSpec(
      id: 'travel_en',
      intent: 'attraction',
      need: true,
      mode: 'web',
      priority: 68,
      pattern: r'travel|attraction|ticket|hotel|flight|train|traffic|route'),
  SuperSearchRuleSpec(
      id: 'flight_train_zh',
      intent: 'flight_status',
      need: true,
      mode: 'web',
      priority: 67,
      pattern: r'航班动态|航班号|机票|高铁|火车票|12306|正晚点|时刻表'),
  SuperSearchRuleSpec(
      id: 'flight_train_en',
      intent: 'flight_status',
      need: true,
      mode: 'web',
      priority: 67,
      pattern:
          r'flight\s+status|flight\s+number|train\s+schedule|railway|ticket'),
  SuperSearchRuleSpec(
      id: 'local_zh',
      intent: 'local_food',
      need: true,
      mode: 'web',
      priority: 66,
      pattern: r'附近|周边|好吃的|餐厅|饭店|美食|营业时间|门店|点评'),
  SuperSearchRuleSpec(
      id: 'local_en',
      intent: 'local_food',
      need: true,
      mode: 'web',
      priority: 66,
      pattern: r'nearby|restaurant|opening\s+hours|review|local\s+food'),
  SuperSearchRuleSpec(
      id: 'tech_zh',
      intent: 'tech_release',
      need: true,
      mode: 'web',
      priority: 64,
      pattern: r'发布会|新品|版本更新|更新日志|API|SDK|文档|开源|GitHub|型号|参数|配置'),
  SuperSearchRuleSpec(
      id: 'tech_en',
      intent: 'tech_release',
      need: true,
      mode: 'web',
      priority: 64,
      pattern:
          r'release\s+notes|changelog|api\s+documentation|github|open\s+source|sdk|specification'),
  SuperSearchRuleSpec(
      id: 'academic_zh',
      intent: 'academic_paper',
      need: true,
      mode: 'web',
      priority: 62,
      pattern: r'论文|期刊|文献|学术|影响因子|DOI|知网|万方'),
  SuperSearchRuleSpec(
      id: 'academic_en',
      intent: 'academic_paper',
      need: true,
      mode: 'web',
      priority: 62,
      pattern: r'paper|journal|academic|doi|peer[- ]reviewed|citation'),
  SuperSearchRuleSpec(
      id: 'legal_zh',
      intent: 'law_regulation',
      need: true,
      mode: 'web',
      priority: 61,
      pattern: r'法律|法规|条例|判例|司法解释|民法典|刑法|劳动法'),
  SuperSearchRuleSpec(
      id: 'legal_en',
      intent: 'law_regulation',
      need: true,
      mode: 'web',
      priority: 61,
      pattern: r'law|legal|regulation|statute|case\s+law|court'),
  SuperSearchRuleSpec(
      id: 'review_zh',
      intent: 'product_review',
      need: true,
      mode: 'web',
      priority: 60,
      pattern: r'测评|评测|开箱|口碑|值得买|值不值|好用吗|怎么样|靠谱吗|避坑'),
  SuperSearchRuleSpec(
      id: 'review_en',
      intent: 'product_review',
      need: true,
      mode: 'web',
      priority: 60,
      pattern:
          r'review|worth\s+(?:buying|it)|is\s+it\s+good|pros\s+and\s+cons'),
  SuperSearchRuleSpec(
      id: 'tutorial_zh',
      intent: 'buying_guide',
      need: true,
      mode: 'web',
      priority: 59,
      pattern: r'教程|怎么用|怎么安装|如何安装|使用说明|入门指南|注意事项'),
  SuperSearchRuleSpec(
      id: 'tutorial_en',
      intent: 'buying_guide',
      need: true,
      mode: 'web',
      priority: 59,
      pattern: r'tutorial|how\s+to\s+(?:use|install)|guide|getting\s+started'),
  SuperSearchRuleSpec(
      id: 'compare_zh',
      intent: 'product_compare',
      need: true,
      mode: 'web',
      priority: 58,
      pattern: r'对比|比较|哪个好|哪个更好|哪家好|怎么选|区别'),
  SuperSearchRuleSpec(
      id: 'compare_en',
      intent: 'product_compare',
      need: true,
      mode: 'web',
      priority: 58,
      pattern: r'comparison|compare|which\s+is\s+better|versus|\bvs\b'),
  SuperSearchRuleSpec(
      id: 'image_request',
      intent: 'explicit_search',
      need: true,
      mode: 'image',
      priority: 57,
      pattern: r'图片|照片|图像|壁纸|头像|海报|插画|找图|搜图|配图|素材|高清图'),
  SuperSearchRuleSpec(
      id: 'visual_request',
      intent: 'explicit_search',
      need: true,
      mode: 'visual',
      priority: 57,
      pattern: r'相似|同款|类似|这是哪|什么地方|什么植物|什么动物|什么型号|识别一下|这是什么'),
  SuperSearchRuleSpec(
      id: 'negative_smalltalk',
      intent: 'small_talk',
      need: false,
      mode: '',
      priority: 55,
      pattern:
          r'^(你好|您好|嗨|哈喽|在吗|早上好|晚上好|晚安|谢谢|多谢|辛苦了|哈哈|hi|hello|hey|thanks|こんにちは|ありがとう|안녕|привет|спасибо|bonjour|salut|merci)[\s!！。,.，?？~～]*$'),
  SuperSearchRuleSpec(
      id: 'negative_identity',
      intent: 'small_talk',
      need: false,
      mode: '',
      priority: 55,
      pattern: r'你是谁|你叫什么|你能做什么|介绍一下你自己|who\s+are\s+you|what\s+can\s+you\s+do'),
  SuperSearchRuleSpec(
      id: 'negative_definition',
      intent: 'definition',
      need: false,
      mode: '',
      priority: 54,
      pattern:
          r'是什么意思|什么意思|是什么|什么是|定义|含义|怎么读|读音|发音|语法|区别|解释一下|what\s+is|meaning|definition'),
  SuperSearchRuleSpec(
      id: 'negative_translation',
      intent: 'translation',
      need: false,
      mode: '',
      priority: 54,
      pattern: r'翻译|translate|翻訳|번역|перевод|traduction'),
  SuperSearchRuleSpec(
      id: 'negative_creative',
      intent: 'creative_writing',
      need: false,
      mode: '',
      priority: 54,
      pattern: r'写一(篇|份|段|首|个|套)|帮我写|写个|作文|诗歌|小说|故事|文案|剧本|创作|润色|改写|续写|扩写|总结一下'),
  SuperSearchRuleSpec(
      id: 'negative_code',
      intent: 'code_generation',
      need: false,
      mode: '',
      priority: 54,
      pattern: r'代码|函数|算法|编程|脚本|debug|bug|编译|write\s+code|function|script'),
  SuperSearchRuleSpec(
      id: 'negative_math',
      intent: 'math_calculation',
      need: false,
      mode: '',
      priority: 54,
      pattern: r'计算|算一下|解方程|求导|积分|概率|统计一下|^[\d\s\+\-\*/\^\(\)\.=]+$'),
  SuperSearchRuleSpec(
      id: 'official_zh',
      intent: 'official_announcement',
      need: true,
      mode: 'web',
      priority: 52,
      pattern: r'官方公告|官方声明|官网|权威发布|白皮书|蓝皮书'),
  SuperSearchRuleSpec(
      id: 'official_en',
      intent: 'official_announcement',
      need: true,
      mode: 'web',
      priority: 52,
      pattern: r'official\s+(?:announcement|statement|site)|white\s+paper'),
  SuperSearchRuleSpec(
      id: 'health_zh',
      intent: 'public_health',
      need: true,
      mode: 'web',
      priority: 51,
      pattern: r'卫健委|疾控|传染病|疫苗|药品说明|诊疗指南|医院'),
  SuperSearchRuleSpec(
      id: 'health_en',
      intent: 'public_health',
      need: true,
      mode: 'web',
      priority: 51,
      pattern: r'public\s+health|cdc|vaccine|clinical\s+guideline|hospital'),
  SuperSearchRuleSpec(
      id: 'disaster_zh',
      intent: 'disaster_alert',
      need: true,
      mode: 'web',
      priority: 50,
      pattern: r'地震|台风|洪水|暴雨|山火|灾害|预警|应急'),
  SuperSearchRuleSpec(
      id: 'disaster_en',
      intent: 'disaster_alert',
      need: true,
      mode: 'web',
      priority: 50,
      pattern: r'earthquake|typhoon|flood|wildfire|disaster|emergency'),
  SuperSearchRuleSpec(
      id: 'app_game_zh',
      intent: 'game_update',
      need: true,
      mode: 'web',
      priority: 49,
      pattern: r'游戏|版本|活动|开服|卡池|攻略|皮肤|赛季'),
  SuperSearchRuleSpec(
      id: 'app_game_en',
      intent: 'game_update',
      need: true,
      mode: 'web',
      priority: 49,
      pattern: r'game|patch|season|event|banner|update'),
  SuperSearchRuleSpec(
      id: 'download_zh',
      intent: 'software_version',
      need: true,
      mode: 'web',
      priority: 48,
      pattern: r'下载|安装包|最新版|版本号|官网下载|更新地址'),
  SuperSearchRuleSpec(
      id: 'download_en',
      intent: 'software_version',
      need: true,
      mode: 'web',
      priority: 48,
      pattern: r'download|installer|latest\s+version|release|changelog'),
];

class SuperSearchRule {
  final String id;
  final String intent;
  final bool need;
  final String mode;
  final int priority;
  final RegExp pattern;

  const SuperSearchRule({
    required this.id,
    required this.intent,
    required this.need,
    required this.mode,
    required this.priority,
    required this.pattern,
  });
}

final List<SuperSearchRule> superSearchRules = () {
  final list = superSearchRuleSpecs
      .map((s) => SuperSearchRule(
            id: s.id,
            intent: s.intent,
            need: s.need,
            mode: s.mode,
            priority: s.priority,
            pattern: RegExp(s.pattern, caseSensitive: false),
          ))
      .toList();
  list.sort((a, b) => b.priority.compareTo(a.priority));
  return list;
}();

/// 返回第一条命中的规则，用于日志/诊断/意图解释。
SuperSearchRule? dbMatchSuperSearchRule(String raw) {
  final text = raw.trim();
  if (text.isEmpty) return null;
  for (final rule in superSearchRules) {
    if (rule.pattern.hasMatch(text)) return rule;
  }
  return null;
}

/// 上一轮上下文：用于“还有呢 / 多少钱 / 在哪”等省略式追问。
class SearchContext {
  final String previousUserText;
  final String previousSearchQuery;
  final bool previousSearched;
  final String previousIntentId;

  /// 上一轮的检索类型：web / image（文搜图）/ visual（图搜图）/ ''。
  /// 用来做「上下文中提到图」的推断：上一轮在搜图，本轮「再找一下」继续搜图。
  final String previousSearchMode;

  /// 上一轮用户消息是否上传过图片（attachments 里有图片文件）。
  final bool previousHadImage;

  const SearchContext({
    this.previousUserText = '',
    this.previousSearchQuery = '',
    this.previousSearched = false,
    this.previousIntentId = '',
    this.previousSearchMode = '',
    this.previousHadImage = false,
  });
}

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
  r'值得买|值不值|好用吗|好不好|靠谱吗|安全吗|对比一下|怎么选|'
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

// 旧实现里「相似 / 同款 / 这是哪 / 这张图」这类信号正则（_visualRe、_thisImageRe）
// 已被下面的硬规则取代：只要本轮带图就无条件 visual，不再靠这些词判门槛。

/// 相似 / 同款 这类词：只在「上一轮确实在搜图 / 上传过图」的上下文里才作数。
final RegExp _imageSimilarRe = RegExp(
  r'相似|同款|类似|同类型|差不多的|像这个|像这张|一样的|'
  r'similar|same\s+as|同じ|似ている|비슷한|похож|similaire',
  caseSensitive: false,
);

/// 续查图片：上一轮在搜图（或上一轮上传过图片）时，本轮这句继续找图。
final RegExp _continueImageRe = RegExp(
  r'再找|再搜|再给|再要|再发|再来|再来几张|再找几张|多找|多来|多给|'
  r'还有吗|还有没有|还有呢|还有其他的吗|接着找|继续找|继续搜|换一批|换几张|换一张|换一波|'
  r'more\s+(?:images?|photos?|pictures?)|another\s+(?:one|image|photo|picture)|'
  r'keep\s+(?:going|searching)|again|more\s+like\s+(?:this|that)|'
  r'もっと|別の(?:画像|写真)|他の(?:画像|写真)|他にも|'
  r'더\s*보여|다른\s*(?:사진|이미지)|더\s*있',
  caseSensitive: false,
);

final RegExp _urlRe = RegExp(r'https?://|www\.', caseSensitive: false);

/// 强搜索命令：只有这类词才允许压过“写代码/写作文”等内部任务。
final RegExp _explicitSearchRe = RegExp(
  r'搜索|搜一下|搜一搜|检索|查询|查一下|查查|查找|帮我查|帮我搜|帮我找|找一下|找找|寻找|联网|网上查|网上搜|上网查|'
  r'\b(search|look\s*up|find|google|browse|research)\b|'
  r'検索|調べ|探して|ググ|'
  r'검색|찾아|조회|알아봐|'
  r'поиск|найди|найти|ищи|загугли|'
  r'recherche|cherche|trouve|vérifie|googler',
  caseSensitive: false,
);

/// 只有“开头就是搜索命令”才算强命令，避免“写个函数来查询天气”
/// 里的“查询”把代码任务误判成联网搜索。
final RegExp _leadingSearchRe = RegExp(
  r'^\s*(请|麻烦|帮我|帮忙|给我|替我)?\s*'
  r'(搜索一下|搜一下|搜一搜|搜索|搜寻|检索|查询|查一下|查查|查找|帮我查|帮我搜|帮我找|找一下|找找|寻找|联网|网上查|网上搜|上网查|'
  r'search|look\s*up|find|google|browse|research|'
  r'検索|調べ|探して|ググ|검색|찾아|조회|알아봐|поиск|найди|найти|ищи|загугли|recherche|cherche|trouve|vérifie|googler)',
  caseSensitive: false,
);

/// 纯内部任务：除非用户同时明确说“搜索/查一下”，否则绝不联网。
final RegExp _codeRe = RegExp(
  r'代码|函数|算法|编程|脚本|debug|bug|编译|重构|写个\s*(?:dart|python|js|java|go|c\+\+)?\s*(?:函数|脚本|程序)|'
  r'write\s+(?:code|a\s+function|a\s+script)|function|code|debug|compile',
  caseSensitive: false,
);
final RegExp _translationRe = RegExp(
  r'翻译|translate|翻訳|번역|перевод|traduction',
  caseSensitive: false,
);
final RegExp _mathRe = RegExp(
  r'计算|算一下|解方程|求导|积分|概率|统计一下|'
  r'^[\d\s\.]+[\+\-\*/\^=][\d\s\.\+\-\*/\^=]*$',
  caseSensitive: false,
);

/// 省略式追问：必须结合上一轮话题判断，不能单看本轮几个字。
final RegExp _followUpRe = RegExp(
  r'^(还有|然后|接着|继续|再|那|这个|那个|它|他|她|多少|为什么|怎么|在哪|哪儿|什么时候|真的吗|详细|展开|具体|举个例子|搜一下|查一下)',
  caseSensitive: false,
);
final RegExp _pronounRe = RegExp(
  r'它|他|她|这个|那个|该|上述|前面|刚才|刚刚',
  caseSensitive: false,
);
final RegExp _pureFollowRe = RegExp(
  r'^(继续|还有呢|然后呢|接着呢|详细说说|展开说说|具体呢|再多说点|真的吗)[\s!！。,.，?？~～]*$',
  caseSensitive: false,
);

/// 只有泛时间词时，仍需要这些“外部对象”才允许搜索。
final RegExp _externalObjectRe = RegExp(
  r'新闻|消息|动态|进展|热点|头条|资讯|公告|政策|版本|活动|发布|开售|上映|'
  r'天气|气温|股价|汇率|金价|油价|比分|赛程|排名|价格|航班|高铁|路况|'
  r'news|headline|update|weather|price|stock|score|schedule|version|release',
  caseSensitive: false,
);

/// 判定本轮该走哪种检索；[mode] 为空表示不检索。
///
/// [context] 传入上一轮用户文本、上一轮检索词、上一轮是否真的检索过，
/// 用于处理“还有呢 / 多少钱 / 在哪 / 为什么”等省略式追问。
/// 负向门控优先于关键词：写代码、写作文、纯翻译、纯定义、纯计算绝不搜，
/// 除非用户本轮明确说了“搜索/查一下/找一下”这类强命令。
({bool need, String mode, String reason, String intent}) dbSearchModeIntent(
  String raw, {
  bool forced = false,
  bool hasImage = false,
  SearchContext? context,
}) {
  final text = raw.trim();
  if (forced) {
    final m = _imageModeOf(text, hasImage: hasImage);
    return (
      need: true,
      mode: m.isEmpty ? 'web' : m,
      reason: '用户显式指定信源/插件，必须检索',
      intent: 'explicit_search',
    );
  }
  // ★★ 用户硬规则（2026-12-28）：本轮只要上传了图片（任何格式 / 大小 / 类型，
  //    上传中与上传完成都算），一律无条件走图搜图 visual。
  //    这条判定排在「负向门控」之前：翻译 / 代码 / 数学 / 写作等内部任务
  //    也不能把它挡回去 —— 上传即图搜图，不再看文字里有没有“相似/同款”。
  if (hasImage) {
    return (
      need: true,
      mode: 'visual',
      reason: '本轮上传了图片，无条件触发图搜图',
      intent: 'visual_request',
    );
  }
  if (text.isEmpty) {
    return (need: false, mode: '', reason: '空消息', intent: 'small_talk');
  }
  final low = text.toLowerCase();
  final strongSearch = _leadingSearchRe.hasMatch(low) || _urlRe.hasMatch(low);

  // 0) 纯内部任务门控：先于所有关键词，避免“最新/天气”等词把作文、
  //    代码、翻译、数学题误判成联网搜索。
  final negative = _negativeIntentFor(low, strongSearch: strongSearch);
  if (negative != null) {
    return (
      need: false,
      mode: '',
      reason: _negativeReason(negative),
      intent: negative,
    );
  }

  // 1) 链接：用户给了 URL，默认需要抓取/核对。
  if (_urlRe.hasMatch(low)) {
    return (
      need: true,
      mode: 'web',
      reason: '包含 URL，需要读取外部页面',
      intent: 'url_fetch',
    );
  }

  // 2) 用户明确要来源 / 依据 / 引用：比普通关键词更精确。
  if (_sourceRe.hasMatch(low)) {
    return (
      need: true,
      mode: 'web',
      reason: '用户要求来源/依据/引用',
      intent: 'source_evidence',
    );
  }

  // 2.5) 上下文续查图片（优先于关键词表与“去找”判定）：
  //      上一轮是图搜图 / 文搜图，或上一轮上传过图片，本轮说
  //      「再找一下 / 还有吗 / 再来几张 / 换一批」→ 继续文搜图。
  //      必须排在下面「关键词表」「明确要求去找」之前 ——
  //      “帮我再找一下”会先命中关键词表里的「找一下」被判成 web 搜索。
  if (context != null &&
      (_continueImageRe.hasMatch(low) || _imageSimilarRe.hasMatch(low)) &&
      (context.previousHadImage ||
          context.previousSearchMode == 'image' ||
          context.previousSearchMode == 'visual')) {
    return (
      need: true,
      mode: 'image',
      reason: '上下文推断：上一轮在搜图 / 上传过图片，本轮继续文搜图',
      intent: 'explicit_search',
    );
  }

  // 3) 显式关键词表：六语 660 条，命中即触发。
  //    但“今天/最近/实时/today”这类泛时间词单独出现不算检索请求，
  //    必须同时出现新闻/天气/价格等外部对象，避免每句闲聊都烧搜索额度。
  if (hasSuperSearchKeyword(low)) {
    final specific = hasSuperSearchKeyword(low, includeGenericTime: false);
    if (!strongSearch && !specific && !_externalObjectRe.hasMatch(low)) {
      return (
        need: false,
        mode: '',
        reason: '只有泛时间词，没有具体外部对象，跳过联网',
        intent: 'small_talk',
      );
    }
    final mode = _imageModeOf(text, hasImage: hasImage);
    final rule = dbMatchSuperSearchRule(low);
    return (
      need: true,
      mode: mode.isEmpty ? 'web' : mode,
      reason: '命中超级智能搜索显式关键词表',
      intent: rule != null && rule.need ? rule.intent : 'explicit_search',
    );
  }

  // 4) 用户明确要求“去找”：这是本轮重写的重点。
  if (_explicitSearchRe.hasMatch(low) || _searchVerbRe.hasMatch(low)) {
    final mode = _imageModeOf(text, hasImage: hasImage);
    return (
      need: true,
      mode: mode.isEmpty ? 'web' : mode,
      reason: mode == 'image'
          ? '用户明确要求查找图片'
          : (mode == 'visual' ? '用户明确要求图搜图' : '用户明确要求搜索/查询'),
      intent: mode == 'image'
          ? 'explicit_search'
          : (mode == 'visual' ? 'explicit_lookup' : 'explicit_search'),
    );
  }

  // 5) 图片 / 视觉意图（即使没说“搜”，要图就是要外部图）。
  final imgMode = _imageModeOf(text, hasImage: hasImage);
  if (imgMode == 'visual') {
    return (
      need: true,
      mode: 'visual',
      reason: '带图并要求找相似/识别图中内容',
      intent: 'explicit_lookup',
    );
  }
  if (imgMode == 'image') {
    return (
      need: true,
      mode: 'image',
      reason: '用户要图片/照片/相似图',
      intent: 'explicit_search',
    );
  }

  // 6) 明确时效性。
  if (_timeSensitiveRe.hasMatch(low)) {
    final rule = dbMatchSuperSearchRule(low);
    return (
      need: true,
      mode: 'web',
      reason: '问题具有时效性，需要实时信息',
      intent: rule != null && rule.need ? rule.intent : 'latest_news',
    );
  }

  // 7) 外部实时事实。
  if (_factualRe.hasMatch(low)) {
    final rule = dbMatchSuperSearchRule(low);
    return (
      need: true,
      mode: 'web',
      reason: '问题涉及外部实时事实，需要联网核对',
      intent: rule != null && rule.need ? rule.intent : 'statistics_data',
    );
  }

  // 8) 推荐 / 评测 / 教程 / 对比。
  if (_adviceRe.hasMatch(low)) {
    final rule = dbMatchSuperSearchRule(low);
    return (
      need: true,
      mode: 'web',
      reason: '推荐/评价/教程类问题，需要外部信息',
      intent: rule != null && rule.need ? rule.intent : 'buying_guide',
    );
  }

  // 9) 上下文追问：只有上一轮确实聊过外部事实/检索过，才继承搜索意图。
  //    “继续”“多少钱”“在哪”单独看没有信息量，必须靠上下文。
  if (context != null && _followUpRe.hasMatch(low)) {
    final prev = context.previousUserText.toLowerCase();
    final prevExternal = context.previousSearched ||
        _factualRe.hasMatch(prev) ||
        _timeSensitiveRe.hasMatch(prev) ||
        _adviceRe.hasMatch(prev) ||
        _sourceRe.hasMatch(prev);
    if (prevExternal) {
      return (
        need: true,
        mode: 'web',
        reason: '结合上一轮话题判断为省略式追问，需要检索',
        intent: 'explicit_lookup',
      );
    }
  }

  return (
    need: false,
    mode: '',
    reason: '内部知识可回答，跳过联网以节省额度',
    intent: 'small_talk',
  );
}

/// 负向门控：返回 null 表示不拦截。
String? _negativeIntentFor(String low, {required bool strongSearch}) {
  if (_smallTalkRe.hasMatch(low)) {
    return 'small_talk';
  }
  // 只有自我介绍本身才拦；带明确搜索命令的“介绍一下你自己然后搜…”
  // 仍应联网，不能把整条请求误判成寒暄。
  if (_identityRe.hasMatch(low) && !strongSearch) {
    return 'small_talk';
  }
  if (!strongSearch) {
    if (_translationRe.hasMatch(low)) return 'translation';
    if (_mathRe.hasMatch(low)) return 'math_calculation';
    if (_codeRe.hasMatch(low)) return 'code_generation';
    if (_creativeRe.hasMatch(low)) return 'creative_writing';
  }
  // 纯定义：如果同时出现新闻/天气/价格等外部事实域，则交给后面的规则，
  // 不能把“今天的新闻是什么”误杀成纯定义。
  if (!strongSearch &&
      _definitionRe.hasMatch(low) &&
      !_sourceRe.hasMatch(low) &&
      !_factualRe.hasMatch(low) &&
      !_timeSensitiveRe.hasMatch(low) &&
      !_adviceRe.hasMatch(low)) {
    return 'definition';
  }
  return null;
}

String _negativeReason(String intent) {
  switch (intent) {
    case 'small_talk':
      return '问候/寒暄/自我介绍，不需要联网';
    case 'translation':
      return '翻译类任务，内部知识可完成';
    case 'math_calculation':
      return '纯数学计算，不需要联网';
    case 'code_generation':
      return '代码/函数类任务，内部知识可完成';
    case 'creative_writing':
      return '创作/文案/总结类任务，内部知识可完成';
    case 'definition':
      return '定义/语言类问题，内部知识可答';
    default:
      return '内部知识可回答，跳过联网以节省额度';
  }
}

/// 从上一轮用户文本提取检索主题，作为追问时的查询基底。
String dbExtractSearchTopic(String raw) {
  var text = raw.trim();
  if (text.isEmpty) return text;
  text = text.replaceFirst(
    RegExp(
      r'^(请|帮我|帮忙|麻烦)?\s*(搜索一下|搜一下|搜一搜|搜索|检索|查一下|查询|查找|找一下|找找|寻找|'
      r'search|look\s*up|find|google|recherche|cherche|поиск|найди|検索|調べ|검색|찾아)\s*',
      caseSensitive: false,
    ),
    '',
  );
  text = text.replaceAll(RegExp(r'^[，。；;,.!?！？、\s]+'), '').trim();
  return text.isEmpty ? raw.trim() : text;
}

/// 结合上下文构造真正的检索 query，避免追问只拿“多少钱”去搜。
String dbBuildSearchQuery(String raw, SearchContext? context) {
  final text = raw.trim();
  if (context == null || context.previousSearchQuery.trim().isEmpty) {
    return text;
  }
  final low = text.toLowerCase();
  if (!_followUpRe.hasMatch(low) && !_pronounRe.hasMatch(low)) return text;
  final base = context.previousSearchQuery.trim();
  if (_pureFollowRe.hasMatch(low)) return base;
  final tail = text
      .replaceFirst(
        RegExp(
            r'^(还有|然后|接着|继续|再|那|这个|那个|它|他|她|多少(?:钱)?|为什么|怎么|在哪|哪儿|什么时候|真的吗|详细|展开|具体|举个例子)\s*',
            caseSensitive: false),
        '',
      )
      .trim();
  if (tail.isEmpty) return base;
  return '$base $tail';
}

/// 兼容旧签名：只要“是否联网”的调用方继续可用。
({bool need, String reason}) dbWebSearchIntent(String raw,
    {bool forced = false, bool hasImage = false}) {
  final r = dbSearchModeIntent(raw, forced: forced, hasImage: hasImage);
  return (need: r.need, reason: r.reason);
}

/// 本轮检索类型：visual（图搜图）/ image（文搜图）/ ''（不检索图片）。
///
/// ★ 用户硬规则（2026-12-28）：
///   1) 本轮上传了图片（任何格式 / 大小 / 类型）→ 无条件 visual（图搜图），
///      不再看文字里有没有“相似 / 同款 / 这是哪”，也不再被“画一张”挡回去；
///   2) 没上传图片，但话里提到图 / 图片（含单字「图」）→ image（文搜图）。
String _imageModeOf(String text, {required bool hasImage}) {
  if (hasImage) return 'visual';
  // “画一张猫”是生成，不是检索。
  if (dbIsImageGenIntent(text)) return '';
  final low = text.toLowerCase();
  for (final w in _imageWords) {
    if (low.contains(w)) return 'image';
  }
  // 单字「图」也算提到图片（删掉 试图 / 意图 / 地图 / 构图 这类非图片词再判）。
  if (_mentionsImageChar(low)) return 'image';
  return '';
}

/// 单字「图」的误判词：这些词里的「图」不是“要图片”。
final RegExp _imageCharNoiseRe = RegExp(
  r'试图|意图|贪图|妄图|地图|蓝图|版图|构图|图书|图表|图谱|图解|绘图|制图|图谋|'
  r'\bmap\b|\bchart\b|\bdiagram\b',
  caseSensitive: false,
);

/// 文本里是否真的提到了「图」（排除上面那批非图片词后仍有「图」）。
bool _mentionsImageChar(String low) {
  if (!low.contains('图')) return false;
  return low.replaceAll(_imageCharNoiseRe, '').contains('图');
}

/// 维度能力判定：web 两个维度共用；image（文搜图）/ visual（图搜图）
/// 两个维度都原生支持 —— 豆包走豆包搜索 Global 版（image / visual），
/// DeepSeek 走官方 Search API（text_to_image / image_to_image）。
/// 任何维度都不再把图片意图静默降级成网页搜索。
String superSearchTypeForDimension({
  required bool doubaoDimension,
  required String mode,
}) {
  if (mode == 'image' || mode == 'visual') return mode;
  return 'web';
}
