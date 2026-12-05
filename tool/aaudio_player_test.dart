// AAudio 进程内播放器 FFI 接线回归（Linux 用 libaaudio.so 桩）：
//   LD_LIBRARY_PATH=/tmp/aaudio-stub KEWE_AAUDIO_TEST=1 dart run tool/aaudio_player_test.dart
import 'dart:io';
import 'dart:typed_data';

import '../lib/src/android_aaudio.dart';
import '../lib/src/duplex_player.dart';

var passed = 0;
void check(bool ok, String name) {
  if (!ok) throw StateError('FAIL: $name');
  passed++;
  print('ok $passed $name');
}

Future<void> main() async {
  if ((Platform.environment['KEWE_AAUDIO_TEST'] ?? '') != '1') {
    print('AAUDIO_STUB_SKIP=1');
    return;
  }
  check(AaudioPlayer.supported, '测试桩环境下 AAudio 可用');
  final p = AaudioPlayer(tag: 'test');
  final err = await p.start();
  check(err == null, 'AAudio 建流成功：$err');
  check(p.ready, '启动后就绪');
  check(p.note == 'aaudio-48k', '固定 48k 输出');
  final pcm = Uint8List.fromList(List<int>.generate(960 * 2, (i) => i % 256));
  check(p.feed(pcm), '写入一帧 24k PCM');
  check(p.bytes == 1920, '按输入字节统计');
  await p.stop();
  check(!p.ready, '停止后不再就绪');

  // 通话侧接线：enable 自动选 AAudio，feed 直达进程内播放器
  final r = await DuplexLocalAudio.enable('aaudio-tag');
  check(r.ok, '通话后台播放启用成功：${r.code} ${r.message}');
  check(r.message == 'aaudio-48k', '启用的是 AAudio 而不是 sox/ffplay');
  check(DuplexLocalAudio.feed('aaudio-tag', pcm), '通话 PCM 写入 AAudio');
  check(DuplexLocalAudio.isActiveFor('aaudio-tag'), 'AAudio 处于占用状态');
  await DuplexLocalAudio.disable('aaudio-tag');
  check(!DuplexLocalAudio.isActiveFor('aaudio-tag'), '停用后释放播放器');
  print('AAUDIO_PLAYER_TEST_PASS=$passed');
}
