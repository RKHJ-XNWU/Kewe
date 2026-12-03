// 手机屏幕采集 PNG→JPEG 回归：完整 PNG 必须能编码，截断 PNG 必须被拒绝。
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:kewe/src/realtime_screen.dart';

Future<void> main() async {
  // 1×1 透明 PNG，避免测试依赖手机截图或外部文件。
  final png = base64Decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
  final jpg = await pngToJpeg720(png);
  if (jpg == null || jpg.length < 4 || jpg[0] != 0xFF || jpg[1] != 0xD8) {
    stderr.writeln('encode failed: ${screenEncodeError()}');
    exit(1);
  }
  // adb/shell 可能在 PNG 末尾补一个换行；应被当作完整 PNG 接受。
  final padded = Uint8List.fromList([...png, 0x0A]);
  final paddedJpg = await pngToJpeg720(padded);
  if (paddedJpg == null || paddedJpg.length < 4) {
    stderr.writeln('trailing newline PNG was rejected: ${screenEncodeError()}');
    exit(1);
  }
  final cut = Uint8List.fromList(png.sublist(0, png.length - 12));
  final bad = await pngToJpeg720(cut);
  if (bad != null) {
    stderr.writeln('truncated PNG was accepted');
    exit(1);
  }
  print('SCREEN_PNG_TEST_PASS=1;JPEG=${jpg.length};ERR=${screenEncodeError()}');
}
