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
