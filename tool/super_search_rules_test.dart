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
  check(superSearchKeywords.length == 360,
      'keyword table has exactly 360 entries');
  check(normalized.length == superSearchKeywords.length,
      'keywords are unique after trim/lowercase normalization');
  for (final keyword in superSearchKeywords) {
    check(hasSuperSearchKeyword(keyword), 'keyword self-match: $keyword');
    final intent = dbSearchModeIntent(keyword);
    check(intent.need, 'keyword forces intent: $keyword');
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

  print('SUPER_SEARCH_RULES_PASS=$_passed');
  print('KEYWORDS=${superSearchKeywords.length};UNIQUE=${normalized.length}');
  print('PLUGIN_PREFIX_CASES=${pluginCases.length}');
}
