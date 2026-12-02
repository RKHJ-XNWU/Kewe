// 搜索结果图片去重回归测试（零第三方依赖，直接 `dart run` 即可）。
//
//   dart test/image_dup_test.dart
//
// 覆盖真实缺陷：豆包搜索对同一张图同时返回「缩略图」和「原图」（同一份
// 资产的不同尺寸 URL）。旧实现把两个地址都塞进给模型的上下文，模型被
// 「图片必须原样保留」的硬性要求逼着全部输出，用户就看到两张几乎一样
// 的图——也就是反馈里的「图片重复」。
import 'package:kewe/src/doubao_search.dart';

int _pass = 0;
final List<String> _fail = <String>[];

void eq(Object? actual, Object? expect, String name) {
  if (actual == expect) {
    _pass++;
  } else {
    _fail.add('$name (got=$actual want=$expect)');
  }
}

void chk(bool cond, String name) {
  if (cond) {
    _pass++;
  } else {
    _fail.add(name);
  }
}

const String _asset = '831930a0dc184ca597585d696112278b';
const String _cdn = 'https://p3-sdbk2-media.byteimg.com/tos-cn-i-xv4ileqgde';
const String _thumb =
    '$_cdn/$_asset~tplv-xv4ileqgde-cpq:q30.image';
const String _big =
    '$_cdn/$_asset~tplv-xv4ileqgde-resize:800:800.image';
const String _otherAsset =
    '$_cdn/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa~tplv-xv4ileqgde-cpq:q30.image';

void main() {
  // ---------- 1. 指纹：同图不同尺寸 ----------
  eq(dbImageFingerprint(_thumb), dbImageFingerprint(_big),
      'same-asset-same-fingerprint');
  chk(dbImageFingerprint(_thumb) != dbImageFingerprint(_otherAsset),
      'different-asset-different-fingerprint');

  // 查询串 / 锚点不参与指纹
  eq(dbImageFingerprint('$_thumb?x=1'), dbImageFingerprint('$_thumb'),
      'query-stripped');
  eq(dbImageFingerprint('$_thumb#frag'), dbImageFingerprint(_thumb),
      'hash-stripped');

  // 代理路径里的真实地址要被解出来
  final proxied = dbSearchImageProxyPath(_thumb);
  eq(dbImageFingerprint(proxied), dbImageFingerprint(_thumb),
      'proxy-path-decoded');

  // 尺寸后缀（_800x800 / -300x300 / @2x）与协议大小写
  eq(
    dbImageFingerprint('https://a.com/p/img_800x800.jpg'),
    dbImageFingerprint('https://a.com/p/img.jpg'),
    'size-suffix-stripped',
  );
  eq(
    dbImageFingerprint('https://a.com/p/img-300x300.png'),
    dbImageFingerprint('https://a.com/p/img.png'),
    'dash-size-stripped',
  );
  eq(
    dbImageFingerprint('HTTPS://A.COM/P/IMG.JPG'),
    dbImageFingerprint('https://a.com/p/img.jpg'),
    'case-insensitive',
  );

  // 空值
  eq(dbImageFingerprint(''), '', 'empty-fingerprint');

  // ---------- 2. DbSearchDoc.images：每个 snippet 只出一个地址 ----------
  final doc1 = DbSearchDoc(
    rank: 1,
    title: '佛跳墙',
    url: 'https://example.com/a',
    host: 'example.com',
    snippets: <DbSearchSnippet>[
      DbSearchSnippet(type: 'image', thumbnailUrl: _thumb, imageUrl: _big),
    ],
  );
  eq(doc1.images.length, 1, 'one-address-per-snippet');
  chk(doc1.images.first.contains(Uri.encodeComponent(_thumb)),
      'thumbnail-preferred');

  // ---------- 3. 跨 snippet 同图去重 ----------
  final doc2 = DbSearchDoc(
    rank: 2,
    title: '佛跳墙 2',
    snippets: <DbSearchSnippet>[
      DbSearchSnippet(type: 'image', thumbnailUrl: _thumb, imageUrl: _big),
      DbSearchSnippet(type: 'image', thumbnailUrl: _big, imageUrl: _thumb),
    ],
  );
  eq(doc2.images.length, 1, 'cross-snippet-dedup');

  // ---------- 4. 不同图都要保留 ----------
  final doc3 = DbSearchDoc(
    rank: 3,
    snippets: <DbSearchSnippet>[
      DbSearchSnippet(type: 'image', thumbnailUrl: _thumb),
      DbSearchSnippet(type: 'image', thumbnailUrl: _otherAsset),
    ],
  );
  eq(doc3.images.length, 2, 'different-images-kept');

  // ---------- 5. 非图片 snippet 不参与 ----------
  final doc4 = DbSearchDoc(
    rank: 4,
    snippets: <DbSearchSnippet>[
      DbSearchSnippet(type: 'text', text: '一段摘要'),
      DbSearchSnippet(type: 'image', thumbnailUrl: _thumb),
    ],
  );
  eq(doc4.images.length, 1, 'text-snippet-ignored');

  // ---------- 6. 空 / 非法地址 ----------
  final doc5 = DbSearchDoc(
    rank: 5,
    snippets: <DbSearchSnippet>[
      DbSearchSnippet(type: 'image', thumbnailUrl: '', imageUrl: ''),
      DbSearchSnippet(type: 'image', thumbnailUrl: 'ftp://x/y.png'),
      DbSearchSnippet(type: 'image', thumbnailUrl: '/relative/a.png'),
    ],
  );
  eq(doc5.images.length, 0, 'invalid-urls-dropped');

  // ---------- 7. 缩略图不可用时退回原图 ----------
  final doc6 = DbSearchDoc(
    rank: 6,
    snippets: <DbSearchSnippet>[
      DbSearchSnippet(type: 'image', thumbnailUrl: '', imageUrl: _big),
    ],
  );
  eq(doc6.images.length, 1, 'fallback-to-image-url');
  chk(doc6.images.first.contains(Uri.encodeComponent(_big)), 'fallback-uses-big');

  print('PASS $_pass / ${_pass + _fail.length}');
  if (_fail.isNotEmpty) {
    print('FAIL: ${_fail.join(', ')}');
    throw StateError('image dedup regression failed');
  }
}
