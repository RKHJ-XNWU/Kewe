import '../lib/src/doubao_intent.dart';
import '../lib/src/doubao_wiki.dart';
import '../lib/src/search_intent.dart';
import '../lib/src/super_search_keywords.dart';

var _passed = 0;

void check(bool ok, String name) {
  if (!ok) throw StateError('FAIL: $name');
  _passed++;
}

void main() {
  final normalized = superSearchKeywords
      .map((k) => k.trim().toLowerCase())
      .where((k) => k.isNotEmpty)
      .toSet();
  final counts = <String, int>{};
  for (final keyword in superSearchKeywords) {
    final key = keyword.trim().toLowerCase();
    counts[key] = (counts[key] ?? 0) + 1;
  }
  final duplicates = counts.entries.where((e) => e.value > 1).toList();
  print('KEYWORDS=${superSearchKeywords.length};UNIQUE=${normalized.length}');
  if (duplicates.isNotEmpty) print('DUPLICATES=$duplicates');
  check(superSearchKeywords.length >= 600,
      'keyword table has at least 600 entries');
  check(normalized.length >= 600,
      'at least 600 unique keywords after normalization');
  for (final keyword in superSearchKeywords) {
    check(hasSuperSearchKeyword(keyword), 'keyword self-match: $keyword');
    final key = keyword.trim().toLowerCase();
    final intent = dbSearchModeIntent(keyword);
    if (superSearchGenericTimeKeywords.contains(key)) {
      check(!intent.need, 'generic time word alone does not search: $keyword');
      continue;
    }
    check(intent.need, 'keyword forces intent: $keyword');
  }
  for (final follow in <String>[
    '今天天气怎么样',
    '最新消息',
    '最近的热点新闻',
    'today\'s weather',
  ]) {
    check(dbSearchModeIntent(follow).need,
        'generic time + object searches: $follow');
  }
  check(hasSuperSearchKeyword('PLEASE SEARCH THE DOCUMENTATION'),
      'English matching ignores case');
  check(dbSearchModeIntent('最新').need, 'single 最新 forces search');
  check(dbSearchModeIntent('查询').need, 'single 查询 forces search');
  check(dbSearchModeIntent('检索').need, 'single 检索 forces search');
  check(dbSearchModeIntent('latest').need, 'single latest forces search');

  final pluginCases = <String, List<String>>{
    '抖音百科：周杰伦': <String>['douyin'],
    '墨迹天气：九江': <String>['moji'],
    '天气:九江': <String>['moji'],
    '头条图文：人工智能': <String>['toutiao'],
    '头条搜索:人工智能': <String>['toutiao'],
    '墨迹天气：九江；头条图文：九江新闻': <String>['moji', 'toutiao'],
    '抖音百科：九江；墨迹天气：九江；头条图文：九江': <String>['douyin', 'moji', 'toutiao'],
  };
  pluginCases.forEach((text, expected) {
    final intent = dbParseIntent(text);
    check(intent.forced, 'plugin prefix forced: $text');
    check(intent.sources.join(',') == expected.join(','),
        'plugin sources ${intent.sources} expected $expected: $text');
    check(
        dbWikiNormalizeSources(intent.sources).join(',') == expected.join(','),
        'all forced sources pass the real plugin whitelist: $text');
    check(!intent.cleaned.contains('：') && !intent.cleaned.contains(':'),
        'plugin prefix stripped: $text');
    check(
        dbResolveSources(
                forcedSources: intent.sources,
                configSources: const <String>[]).join(',') ==
            expected.join(','),
        'forced source wins: $text');
    check(dbIntentSystemRule(intent, 'zh').isNotEmpty,
        'forced plugin system rule exists: $text');
    check(dbIntentFallbackSearchRule(intent, 'zh').isNotEmpty,
        'fallback web-search rule exists: $text');
  });

  // 只扩充明确触发，不退回“每条消息无差别强搜”。
  for (final text in const <String>['你好', '写个 Dart 函数', '我心情不错']) {
    check(
        !dbSearchModeIntent(text).need, 'ordinary chat still no search: $text');
  }
  check(
      superSearchTypeForDimension(doubaoDimension: true, mode: 'image') ==
          'image',
      'Doubao image search retained');
  check(
      superSearchTypeForDimension(doubaoDimension: true, mode: 'visual') ==
          'visual',
      'Doubao visual search retained');
  check(
      superSearchTypeForDimension(doubaoDimension: false, mode: 'image') ==
          'web',
      'DeepSeek image intent remains web-only');
  check(
      superSearchTypeForDimension(doubaoDimension: false, mode: 'visual') ==
          'web',
      'DeepSeek visual intent remains web-only');

  check(superSearchIntents.length >= 65, 'at least 65 search intents');
  check(superSearchRuleSpecs.length >= 60, 'at least 60 search rules');
  check(superSearchRules.length == superSearchRuleSpecs.length,
      'all rules compile');

  // 短前缀：不能要求用户写成“抖音百科检索：”，三种品牌名都必须直接触发。
  final shortPrefixes = <String, List<String>>{
    '抖音百科：苹果': <String>['douyin'],
    '抖音百科:苹果': <String>['douyin'],
    '抖音百科检索：苹果': <String>['douyin'],
    '抖音百科 苹果': <String>['douyin'],
    '墨迹天气': <String>['moji'],
    '墨迹天气 九江': <String>['moji'],
    '头条图文': <String>['toutiao'],
    '头条图文：人工智能': <String>['toutiao'],
  };
  shortPrefixes.forEach((text, expected) {
    final intent = dbParseIntent(text);
    check(intent.forced, 'short prefix forced: $text');
    check(intent.sources.join(',') == expected.join(','),
        'short prefix source ${intent.sources} expected $expected: $text');
  });
  check(
      dbChooseForcedSources(dbParseIntent('抖音百科：苹果'), <String>['moji'])
              .join(',') ==
          'douyin',
      'hand-written prefix wins over one-shot plugin button');
  check(!dbParseIntent('写个函数来查询天气').forced,
      'generic 天气 at sentence end is not a source prefix');
  check(
      !dbParseIntent('写个函数来查询天气').forced &&
          !dbSearchModeIntent('写个函数来查询天气').need,
      'code request stays offline end to end');
  check(!dbParseIntent('解释一下头条').forced,
      'generic 头条 at sentence end is not a source prefix');
  check(dbParseIntent('天气:九江').forced,
      'generic 天气 with colon still forces weather');
  check(
      dbParseIntent('百科：苹果').forced, 'generic 百科 with colon still forces wiki');
  check(
      dbIntentSystemRule(dbParseIntent('墨迹天气：九江'), 'zh').contains('禁止说用户没写前缀'),
      'weather prefix rule forbids denying the prefix');
  check(
      dbIntentSystemRule(dbParseIntent('头条图文：九江'), 'zh').contains('禁止说用户没写前缀'),
      'toutiao prefix rule forbids denying the prefix');
  check(!dbParseIntent('抖音百科是什么').forced,
      'definition-like sentence is not mistaken for a prefix');

  // 负向门控：带“最新/天气/新闻”等关键词的作文、代码、翻译、计算不得误搜。
  for (final text in const <String>[
    '写一篇关于最新天气的作文',
    '写个 Dart 函数来查询天气',
    '翻译一下今天的新闻',
    '计算 123 * 456',
  ]) {
    check(
        !dbSearchModeIntent(text).need, 'internal task never searches: $text');
  }
  check(dbSearchModeIntent('搜索一下最新天气').need, 'explicit search still wins');

  // 上下文追问：上一轮检索过才继承；普通“继续”不搜。
  final ctx = SearchContext(
    previousUserText: 'iPhone 17 现在多少钱',
    previousSearchQuery: 'iPhone 17 价格',
    previousSearched: true,
    previousIntentId: 'product_price',
  );
  check(dbSearchModeIntent('还有呢', context: ctx).need,
      'context follow-up inherits search');
  check(!dbSearchModeIntent('还有呢').need,
      'follow-up without context does not search');
  check(dbBuildSearchQuery('多少钱', ctx).contains('iPhone 17'),
      'context search query carries previous topic');

  print('SUPER_SEARCH_RULES_PASS=$_passed');
  print('KEYWORDS=${superSearchKeywords.length};UNIQUE=${normalized.length}');
  print('PLUGIN_PREFIX_CASES=${pluginCases.length}');
}
