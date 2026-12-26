/// ⚠️ 3.0 起：本词表已降级为「离线兜底」，不再是主判定路径。
///   主路径见 lib/src/search/intent_router.dart（语义分流 + 确定性规则）。
///   词表只保留旧命中能力，禁止继续追加新词条：词表越长，误触发与漏触发越多。
///
/// 超级智能搜索显式触发表：六语共 660 条（按大小写/空白去重后 611 条）。
/// 保留六语各自的高频写法；跨语言同名的品牌词（如 12306）会重复出现，
/// 这是为了让每种语言单独看都完整，不影响命中结果。
///
/// 任意词条命中即进入搜索意图判断；不区分英文大小写。
/// 这里只负责“触发”，搜索类型与维度能力仍由 search_intent.dart 决定。
const List<String> superSearchKeywords = <String>[
  // 中文 110
  '搜索', '搜寻', '检索', '查询', '查一下', '查找', '查一下资料', '查资料',
  '搜一下', '搜一搜', '帮我搜', '帮我查', '帮我找', '找一下', '找找',
  '联网搜索', '全网搜索', '网上搜索', '在线查询', '深度检索',
  '最新', '最近', '实时', '当前', '今天', '今日', '刚刚', '突发', '新闻',
  '热点', '头条', '快讯', '动态', '进展', '现状',
  '来源', '出处', '证据', '依据', '引用', '参考文献', '官方消息', '官方公告',
  '权威来源', '数据', '报告', '原文', '链接', '网址', '资料',
  '价格', '股价', '汇率', '天气', '赛程', '比分', '排名', '榜单', '评测', '对比',

  '抖音百科', '抖音百科检索', '百科检索', '百科搜索', '墨迹天气', '天气查询', '天气预报', '空气质量', '头条图文',
  '今日头条',
  '头条新闻', '微博热搜', '知乎热榜', '小红书', '百度百科', '维基百科', '豆瓣', '猫眼', '淘票票', '携程',
  '美团', '大众点评', '高德地图', '百度地图', '12306', '航班动态', '高铁时刻', '火车票', '油价', '金价',
  '汇率查询', '股票行情', '基金净值', '财报', '招股书', '政策原文', '政府公告', '卫健委', '气象台', '台风路径',
  '地震', '疫情', '考试院', '招聘', '房价', '快递', '物流', '优惠券', '团购', '营业时间',

  // English 110
  'search', 'search for', 'lookup', 'look up', 'query', 'retrieve', 'find',
  'find out', 'research', 'investigate', 'browse', 'web search',
  'search online', 'search the web', 'internet search', 'google', 'bing',
  'verify', 'fact check', 'cross check',
  'latest', 'newest', 'recent', 'currently', 'real time', 'today', 'breaking',
  'news', 'headlines', 'updates', 'developments', 'trending', 'current status',
  'live score', 'this week',
  'source', 'citation', 'reference', 'evidence', 'proof', 'official',
  'official announcement', 'primary source', 'data', 'statistics', 'report',
  'documentation', 'original article', 'link', 'url',
  'price', 'stock price', 'exchange rate', 'weather', 'schedule', 'score',
  'ranking', 'review', 'compare', 'specification',

  'douyin wiki', 'moji weather', 'toutiao news', 'weibo trending', 'zhihu',
  'xiaohongshu', 'baidu baike', 'wikipedia', 'douban', 'maoyan',
  'ctrip', 'meituan', 'dianping', 'amap', 'baidu maps', '12306',
  'flight status', 'train schedule', 'railway ticket', 'oil price',
  'gold price',
  'exchange rate today',
  'stock quote',
  'fund nav',
  'earnings report',
  'prospectus',
  'policy text',
  'government notice',
  'cdc',
  'weather bureau',
  'typhoon track', 'earthquake', 'epidemic', 'exam schedule', 'recruitment',
  'housing price', 'tracking number', 'logistics', 'coupon', 'group buy',
  'store hours', 'official website', 'download link', 'release notes',
  'api docs', 'github repo', 'journal', 'impact factor', 'standard', 'case law',

  // 日本語 110
  '検索', '検索して', '調べる', '調べて', '照会', '問い合わせ', '探す', '探して',
  '見つけて', '確認して', 'オンライン検索', 'ウェブ検索', 'ネット検索',
  'インターネットで調べて', 'ググって', 'リサーチ', '調査して', '事実確認',
  '裏付け', '情報収集',
  '最新情報', '直近', '現在', 'リアルタイム', 'きょう', '本日', '速報', 'ニュース',
  '話題', 'トレンド', '動向', '進捗', '現状', '更新情報', '今週', '今年',
  '現在価格', '最新ニュース', '最新データ', '最終更新',
  '出典', 'ソース', '根拠', '証拠', '引用元', '参考資料', '公式発表', '公式情報',
  '一次情報', 'データ', '統計', 'レポート', '原本', 'リンク', '資料', '文書',
  'ガイド', '仕様', '価格', '株価',

  '抖音百科', '墨迹天气', '头条图文', 'weibo', 'zhihu', 'xiaohongshu', 'baidu', 'wikipedia',
  'douban', 'maoyan',
  'ctrip', 'meituan', 'dianping', 'amap', '12306', 'フライト状況', '新幹線', '鉄道',
  '石油価格', '金価格',
  '為替レート', '株価', '基準価額', '決算', '目論見書', '政策原文', '政府公告', '保健所', '気象庁', '台風進路',
  '地震', '感染症', '試験日程', '求人', '住宅価格', '追跡番号', '物流', 'クーポン', '共同購入', '営業時間',
  '公式サイト', 'ダウンロード', '更新履歴', 'APIドキュメント', 'GitHub', '論文', '査読', '影響因子', '標準',
  '判例',

  // 한국어 110
  '검색', '검색해', '검색해줘', '조회', '조회해줘', '찾아', '찾아줘', '찾기',
  '확인해줘', '알아봐', '온라인 검색', '웹 검색', '인터넷 검색', '네이버 검색',
  '구글 검색', '리서치', '조사해줘', '사실 확인', '교차 확인', '자료 수집',
  '최신', '최신 정보', '최근', '현재', '실시간', '오늘', '속보', '뉴스',
  '헤드라인', '화제', '트렌드', '동향', '진행 상황', '현황', '업데이트',
  '이번 주', '올해', '최신 뉴스', '최신 데이터', '현재 가격',
  '출처', '근거', '증거', '인용', '참고문헌', '공식 발표', '공식 정보',
  '1차 자료', '데이터', '통계', '보고서', '원문', '링크', '자료', '문서',
  '가이드', '사양', '가격', '주가', '날씨',

  '도우인 백과', '모지 날씨', '터우탸오', '웨이보', '즈후', '샤오홍슈', '바이두', '위키백과', '더우반', '마오옌',
  '씨트립', '메이투안', '따지디엔핑', '가오더', '12306', '항공편', '기차 시간표', '철도', '유가', '금값',
  '환율', '주가', '펀드', '실적', '증권신고서', '정책 원문', '정부 공고', '질병관리청', '기상청', '태풍 경로',
  '지진', '감염병', '시험 일정', '채용', '집값', '운송장', '물류', '쿠폰', '공동구매', '영업시간',
  '공식 사이트', '다운로드', '업데이트 내역', 'API 문서', 'GitHub', '논문', '동료 심사', '영향력 지수',
  '표준', '판례',

  // Русский 110
  'поиск', 'найди', 'найти', 'ищи', 'искать', 'запрос', 'справка', 'проверь',
  'уточни', 'выясни', 'поищи в интернете', 'онлайн поиск', 'поиск в сети',
  'веб поиск', 'загугли', 'исследование', 'исследуй', 'проверка фактов',
  'перекрестная проверка', 'собери информацию',
  'последние', 'последние новости', 'новейший', 'недавние', 'сейчас',
  'реальном времени', 'сегодня', 'срочно', 'новости', 'заголовки',
  'актуальное', 'тренды', 'развитие', 'текущий статус', 'обновления',
  'на этой неделе', 'в этом году', 'свежие новости', 'новейшие данные',
  'текущая цена',
  'источник', 'основание', 'доказательство', 'цитата', 'ссылка', 'ссылки',
  'официальное заявление', 'официальные данные', 'первоисточник', 'данные',
  'статистика', 'отчет', 'оригинал', 'документ', 'документация', 'руководство',
  'спецификация', 'цена', 'курс акций', 'погода',

  'доуинь байкэ', 'моджи погода', 'тоутиао', 'weibo', 'zhihu', 'xiaohongshu',
  'baidu', 'википедия', 'douban', 'maoyan',
  'ctrip', 'meituan', 'dianping', 'amap', '12306', 'статус рейса',
  'расписание поездов', 'жд билет', 'цена нефти', 'цена золота',
  'курс валют',
  'котировки акций',
  'стоимость пая',
  'финансовый отчет',
  'проспект эмиссии',
  'текст политики',
  'правительственное уведомление',
  'роспотребнадзор',
  'метеослужба',
  'траектория тайфуна',
  'землетрясение',
  'эпидемия',
  'расписание экзаменов',
  'вакансии',
  'цены на жилье',
  'трек-номер',
  'логистика',
  'купон',
  'совместная покупка',
  'часы работы',
  'официальный сайт',
  'скачать',
  'список изменений',
  'документация api',
  'github',
  'научная статья',
  'рецензирование',
  'импакт-фактор',
  'стандарт',
  'судебная практика',

  // Français 110
  'recherche', 'rechercher', 'cherche', 'chercher', 'trouve', 'trouver',
  'consulte', 'consulter', 'vérifie', 'vérifier', 'recherche en ligne',
  'recherche web', 'recherche internet', 'cherche sur le web', 'googler',
  'investigue', 'enquête', 'vérification des faits', 'recoupe les informations',
  'collecte des informations',
  'dernier', 'dernières', 'dernières nouvelles', 'récent', 'actuellement',
  'temps réel', "aujourd'hui", 'urgent', 'actualités', 'gros titres',
  'tendance', 'évolution', 'état actuel', 'mises à jour', 'cette semaine',
  'cette année', 'nouvelles récentes', 'données récentes', 'prix actuel',
  'dernière mise à jour',
  'source fiable', 'origine', 'preuve', 'citer', 'référence', 'références',
  'annonce officielle', 'informations officielles', 'source primaire',
  'données', 'statistiques', 'rapport', 'texte original', 'lien', 'document',
  'documentation officielle', 'guide', 'spécifications', 'prix', 'météo',
  'douyin wiki', 'météo moji', 'toutiao', 'weibo', 'zhihu', 'xiaohongshu',
  'baidu', 'wikipédia', 'douban', 'maoyan',
  'ctrip', 'meituan', 'dianping', 'amap', '12306', 'statut du vol',
  'horaire des trains', 'billet de train', 'prix du pétrole', 'prix de l\'or',
  'taux de change',
  'cours de bourse',
  'valeur liquidative',
  'rapport financier',
  'prospectus',
  'texte de politique',
  'avis gouvernemental',
  'agence de santé',
  'météo nationale',
  'trajectoire du typhon',
  'séisme',
  'épidémie',
  'calendrier des examens',
  'recrutement',
  'prix immobilier',
  'numéro de suivi',
  'logistique',
  'coupon',
  'achat groupé',
  'heures d\'ouverture',
  'site officiel',
  'téléchargement',
  'notes de version',
  'documentation api',
  'github',
  'article scientifique',
  'comité de lecture',
  'facteur d\'impact',
  'norme',
  'jurisprudence',
];

/// 单独出现时不足以证明“需要外部信息”的泛时间词。
///
/// “今天心情不好”“最近怎么样”不是检索请求；只有它们加上新闻/天气/
/// 价格等外部对象时才触发，避免超级搜索退化成每条都搜。
const Set<String> superSearchGenericTimeKeywords = <String>{
  '今天',
  '今日',
  '最近',
  '当前',
  '实时',
  '刚刚',
  'today',
  'currently',
  'recent',
  'real time',
  'this week',
  '現在',
  'リアルタイム',
  'きょう',
  '本日',
  '최근',
  '현재',
  '실시간',
  '오늘',
  'недавние',
  'сейчас',
  'сегодня',
  'реальном времени',
  'récent',
  'actuellement',
  'dernier',
};

bool hasSuperSearchKeyword(String raw, {bool includeGenericTime = true}) {
  final low = raw.toLowerCase();
  for (final keyword in superSearchKeywords) {
    final k = keyword.toLowerCase().trim();
    if (k.isEmpty) continue;
    if (!includeGenericTime && superSearchGenericTimeKeywords.contains(k)) {
      continue;
    }
    // 纯英文/数字关键词按词边界匹配，避免 data 命中 metadata、
    // find 命中 finding、news 命中 newspaper 之类的误触发。
    if (RegExp(r'^[a-z0-9 ]+$').hasMatch(k)) {
      final re = RegExp(
        '(^|[^a-z0-9])${RegExp.escape(k)}([^a-z0-9]|\$)',
        caseSensitive: false,
      );
      if (re.hasMatch(low)) return true;
    } else if (low.contains(k)) {
      return true;
    }
  }
  return false;
}
