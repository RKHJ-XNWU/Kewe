// 下载文件名回归测试（零第三方依赖，直接 `dart run` 即可）。
//
//   dart test/download_name_test.dart
//
// 覆盖本轮修复的真实缺陷：
//   字节系 CDN 的图片地址以 `.image` 这类**占位后缀**结尾，旧实现直接拿
//   URL 后缀当扩展名，下载下来是 `download.image`，手机相册/播放器都不认。
//   现在必须按上游 Content-Type 反推真实格式，并纠正错误后缀。
import 'package:kewe/src/media_proxy.dart';

int _pass = 0;
final List<String> _fail = <String>[];

void chk(bool cond, String name) {
  if (cond) {
    _pass++;
  } else {
    _fail.add(name);
  }
}

void eq(Object? actual, Object? expect, String name) {
  final ok = actual == expect;
  if (!ok) _fail.add('$name (got=$actual want=$expect)');
  if (ok) _pass++;
}

const String _imageUrlPath =
    '/tos-cn-i-xv4ileqgde/831930a0dc184ca597585d696112278b~tplv-xv4ileqgde-cpq:q30.image';

void main() {
  // ---------- 1. 核心：.image 占位后缀不能当格式 ----------
  var r = dscDownloadName(
    rawName: '',
    mime: 'image/jpeg',
    urlPath: _imageUrlPath,
  );
  eq(r.ext, 'jpg', 'placeholder-ext-of-mime');
  eq(r.name, 'download.jpg', 'placeholder-image-to-jpg');

  // 中文 alt（前端 mdImageHtml 传的是 alt 文本）
  r = dscDownloadName(rawName: '图片', mime: 'image/jpeg', urlPath: _imageUrlPath);
  eq(r.name, '图片.jpg', 'chinese-name-gets-jpg');

  // 前端兜底的 image.jpg 不会被重复追加
  r = dscDownloadName(
      rawName: 'image.jpg', mime: 'image/jpeg', urlPath: _imageUrlPath);
  eq(r.name, 'image.jpg', 'already-jpg-kept');

  // 错误后缀（声称 png 实际 jpeg）要被纠正，而不是叠加
  r = dscDownloadName(
      rawName: 'photo.png', mime: 'image/jpeg', urlPath: _imageUrlPath);
  eq(r.name, 'photo.jpg', 'wrong-ext-corrected');

  // 客户端显式给了占位名 download.image
  r = dscDownloadName(
      rawName: 'download.image', mime: 'image/jpeg', urlPath: _imageUrlPath);
  eq(r.name, 'download.jpg', 'client-placeholder-name-corrected');

  // ---------- 2. 各真实格式 ----------
  const fmt = <String, String>{
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/svg+xml': 'svg',
    'image/heic': 'heic',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/wav': 'wav',
    'audio/flac': 'flac',
    'application/pdf': 'pdf',
    'application/zip': 'zip',
    'application/json': 'json',
    'text/plain': 'txt',
  };
  fmt.forEach((mime, ext) {
    final out = dscDownloadName(rawName: 'f', mime: mime, urlPath: '/x/y.image');
    eq(out.name, 'f.$ext', 'fmt:$mime');
  });

  // 带 charset 的 Content-Type
  r = dscDownloadName(
      rawName: '', mime: 'text/plain; charset=utf-8', urlPath: '/a.image');
  eq(r.name, 'download.txt', 'mime-with-charset');

  // 未知 image/* 子类型走前缀兜底
  r = dscDownloadName(rawName: '', mime: 'image/x-custom', urlPath: '/a.image');
  eq(r.ext, 'custom', 'unknown-image-subtype');

  // ---------- 3. 占位后缀集合全部不当格式 ----------
  for (final bad in <String>[
    'image',
    'images',
    'img',
    'imgs',
    'photo',
    'media',
    'file',
    'download',
    'blob',
    'binary',
    'data',
    'raw',
    'tmp',
  ]) {
    final out = dscDownloadName(
      rawName: '',
      mime: 'application/octet-stream',
      urlPath: '/a/b.$bad',
    );
    eq(out.ext, '', 'placeholder-ext:$bad');
    eq(out.name, 'download', 'placeholder-name:$bad');
  }

  // 真后缀仍然认
  r = dscDownloadName(
      rawName: '', mime: 'application/octet-stream', urlPath: '/a/b.webp');
  eq(r.name, 'download.webp', 'real-url-ext-kept');

  // ---------- 4. 上游 content-disposition 兜底 ----------
  r = dscDownloadName(
    rawName: '',
    mime: 'application/octet-stream',
    urlPath: '/no/ext/here',
    upstreamCD: "attachment; filename=\"pic.png\"",
  );
  eq(r.name, 'pic.png', 'cd-plain-ascii');

  r = dscDownloadName(
    rawName: '',
    mime: 'application/octet-stream',
    urlPath: '/no/ext/here',
    upstreamCD: "inline; filename=\"x.image\"; filename*=UTF-8''%E5%9B%BE.jpg",
  );
  eq(r.name, '图.jpg', 'cd-rfc5987-wins');

  // mime 优先于 CD 名
  r = dscDownloadName(
    rawName: '',
    mime: 'image/webp',
    urlPath: '/no/ext',
    upstreamCD: "attachment; filename=\"pic.png\"",
  );
  eq(r.name, 'pic.webp', 'mime-beats-cd');

  // ---------- 5. 文件头嗅探结果（forceExt）优先级最高 ----------
  r = dscDownloadName(
    rawName: '',
    mime: 'application/octet-stream',
    urlPath: '/no/ext',
    forceExt: 'png',
  );
  eq(r.name, 'download.png', 'force-ext-wins');

  r = dscDownloadName(
    rawName: 'x',
    mime: 'application/octet-stream',
    urlPath: '/no/ext',
    forceExt: 'jpg',
  );
  eq(r.name, 'x.jpg', 'force-ext-with-name');

  // ---------- 6. 安全：非法字符与超长名 ----------
  r = dscDownloadName(
    rawName: '../../etc/passwd',
    mime: 'image/jpeg',
    urlPath: '/a.image',
  );
  chk(!r.name.contains('/') && !r.name.contains('..'), 'no-path-traversal');

  r = dscDownloadName(
    rawName: 'a' * 500,
    mime: 'image/jpeg',
    urlPath: '/a.image',
  );
  chk(r.name.length <= 200, 'long-name-truncated(${r.name.length})');

  // ---------- 7. 空输入不崩 ----------
  r = dscDownloadName(rawName: '', mime: '', urlPath: '');
  eq(r.name, 'download', 'all-empty');
  r = dscDownloadName(rawName: '   ', mime: '', urlPath: '');
  eq(r.name, 'download', 'blank-name');

  print('PASS $_pass / ${_pass + _fail.length}');
  if (_fail.isNotEmpty) {
    print('FAIL: ${_fail.join(', ')}');
    throw StateError('download name regression failed');
  }
}
