import '../lib/src/search_intent.dart';

var _passed = 0;

void check(bool ok, String name) {
  if (!ok) throw StateError('FAIL: $name');
  _passed++;
  print('ok $_passed $name');
}

void expectIntent(
  String text, {
  required bool need,
  String mode = '',
  bool hasImage = false,
}) {
  final r = dbSearchModeIntent(text, hasImage: hasImage);
  check(r.need == need && (r.need ? r.mode == mode : r.mode.isEmpty),
      '$text → need=${r.need}, mode=${r.mode}, expected=$need/$mode');
}

void main() {
  check(DS_SUPER_SEARCH, 'super search enabled');
  check(!DS_FORCE_WEB_SEARCH, 'legacy unconditional search disabled');

  expectIntent('你好', need: false);
  expectIntent('今天心情不好', need: false);
  expectIntent('最近怎么样', need: false);
  expectIntent('今天天气怎么样', need: true, mode: 'web');
  expectIntent('最新消息', need: true, mode: 'web');
  expectIntent('today I feel sad', need: false);
  expectIntent('什么是 CDN', need: false);
  expectIntent('写个 Dart 函数', need: false);
  expectIntent('我查过了', need: false);

  expectIntent('帮我找一下火山引擎文档', need: true, mode: 'web');
  expectIntent('帮我找找附近的餐厅', need: true, mode: 'web');
  expectIntent('请查询这个政策的原文', need: true, mode: 'web');
  expectIntent('凭什么说这个结论成立？', need: true, mode: 'web');
  expectIntent('请拿出证据证明这个数据', need: true, mode: 'web');
  expectIntent('这个判断的依据是什么？', need: true, mode: 'web');
  expectIntent('为什么这个版本会更耗电？', need: true, mode: 'web');
  expectIntent('https://example.com', need: true, mode: 'web');

  expectIntent('帮我找几张猫咪图片', need: true, mode: 'image');
  expectIntent('帮我找一些东西', need: true, mode: 'web');
  expectIntent('文字找图片：京都动画风格樱花', need: true, mode: 'image');
  expectIntent('图片搜索图片', need: true, mode: 'visual', hasImage: true);
  expectIntent('找图片：雪山风景', need: true, mode: 'image');
  expectIntent('文字搜索图片：京都动画风格樱花', need: true, mode: 'image');
  expectIntent('找和这只猫相似的图片', need: true, mode: 'visual', hasImage: true);
  expectIntent('帮我找找', need: true, mode: 'visual', hasImage: true);
  expectIntent('画一张猫', need: false);

  // 负向门控：关键词里的“最新/天气/新闻”不能把作文、代码、翻译、计算带进搜索。
  expectIntent('写一篇关于最新天气的作文', need: false);
  expectIntent('写个 Dart 函数来查询天气', need: false);
  expectIntent('翻译一下今天的新闻', need: false);
  expectIntent('计算 123 * 456', need: false);
  expectIntent('搜索一下最新天气', need: true, mode: 'web');
  // 明说“搜索”时，定义句也不能被纯定义门控误杀；纯问候仍然不搜。
  expectIntent('搜索一下什么是量子计算', need: true, mode: 'web');
  expectIntent('你是谁', need: false);
  expectIntent('你好', need: false);
  expectIntent('今天心情不好', need: false);
  expectIntent('最近怎么样', need: false);
  expectIntent('今天天气怎么样', need: true, mode: 'web');
  expectIntent('最新消息', need: true, mode: 'web');
  expectIntent('today I feel sad', need: false);

  // 上下文追问：只有上一轮检索过/聊过外部事实才继承。
  final ctx = SearchContext(
    previousUserText: 'iPhone 17 现在多少钱',
    previousSearchQuery: 'iPhone 17 价格',
    previousSearched: true,
  );
  check(dbSearchModeIntent('还有呢', context: ctx).need,
      'context follow-up inherits search');
  check(!dbSearchModeIntent('还有呢').need,
      'follow-up without context does not search');
  check(dbBuildSearchQuery('多少钱', ctx).contains('iPhone 17'),
      'context query carries previous topic');
  check(superSearchIntents.length >= 65, '65+ intent catalog');
  check(superSearchRuleSpecs.length >= 60, '60+ rule catalog');

  expectIntent('find pictures of Mount Fuji', need: true, mode: 'image');
  expectIntent('桜の画像を探して', need: true, mode: 'image');
  expectIntent('고양이 이미지 찾아줘', need: true, mode: 'image');
  expectIntent('найди картинку горы', need: true, mode: 'image');
  expectIntent('cherche une image de chat', need: true, mode: 'image');

  check(
      superSearchTypeForDimension(doubaoDimension: true, mode: 'image') ==
          'image',
      'Doubao owns text-to-image search');
  check(
      superSearchTypeForDimension(doubaoDimension: true, mode: 'visual') ==
          'visual',
      'Doubao owns image-to-image search');
  check(
      superSearchTypeForDimension(doubaoDimension: false, mode: 'image') ==
          'web',
      'DeepSeek image intent stays on DeepSeek web search');
  check(
      superSearchTypeForDimension(doubaoDimension: false, mode: 'visual') ==
          'web',
      'DeepSeek visual intent never calls Doubao visual search');

  print('SEARCH_INTENT_TESTS_PASS=$_passed');
}
