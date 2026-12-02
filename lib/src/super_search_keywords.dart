/// 超级智能搜索显式触发表：六语各 60 条，共 360 条唯一关键词。
///
/// 任意词条命中即进入搜索意图判断；不区分英文大小写。
/// 这里只负责“触发”，搜索类型与维度能力仍由 search_intent.dart 决定。
const List<String> superSearchKeywords = <String>[
  // 中文 60
  '搜索', '搜寻', '检索', '查询', '查一下', '查找', '查一下资料', '查资料',
  '搜一下', '搜一搜', '帮我搜', '帮我查', '帮我找', '找一下', '找找',
  '联网搜索', '全网搜索', '网上搜索', '在线查询', '深度检索',
  '最新', '最近', '实时', '当前', '今天', '今日', '刚刚', '突发', '新闻',
  '热点', '头条', '快讯', '动态', '进展', '现状',
  '来源', '出处', '证据', '依据', '引用', '参考文献', '官方消息', '官方公告',
  '权威来源', '数据', '报告', '原文', '链接', '网址', '资料',
  '价格', '股价', '汇率', '天气', '赛程', '比分', '排名', '榜单', '评测', '对比',

  // English 60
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

  // 日本語 60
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

  // 한국어 60
  '검색', '검색해', '검색해줘', '조회', '조회해줘', '찾아', '찾아줘', '찾기',
  '확인해줘', '알아봐', '온라인 검색', '웹 검색', '인터넷 검색', '네이버 검색',
  '구글 검색', '리서치', '조사해줘', '사실 확인', '교차 확인', '자료 수집',
  '최신', '최신 정보', '최근', '현재', '실시간', '오늘', '속보', '뉴스',
  '헤드라인', '화제', '트렌드', '동향', '진행 상황', '현황', '업데이트',
  '이번 주', '올해', '최신 뉴스', '최신 데이터', '현재 가격',
  '출처', '근거', '증거', '인용', '참고문헌', '공식 발표', '공식 정보',
  '1차 자료', '데이터', '통계', '보고서', '원문', '링크', '자료', '문서',
  '가이드', '사양', '가격', '주가', '날씨',

  // Русский 60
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

  // Français 60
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
];

bool hasSuperSearchKeyword(String raw) {
  final low = raw.toLowerCase();
  for (final keyword in superSearchKeywords) {
    if (low.contains(keyword.toLowerCase())) return true;
  }
  return false;
}
