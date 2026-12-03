// 同传上行帧解析回归：二进制帧不能被静默吞掉。
import 'dart:typed_data';

import '../lib/src/doubao_ast.dart';

var _passed = 0;

void check(bool ok, String name) {
  if (!ok) throw StateError('FAIL: $name');
  _passed++;
  print('ok $_passed $name');
}

void main() {
  final pcm = astPcmFrame(Uint8List.fromList(<int>[1, 0, 2, 0]));
  check(pcm != null && pcm.length == 4, 'even-length Uint8List accepted');
  check(astPcmFrame(<int>[0, 0, 0, 0])?.length == 4, 'plain List<int> accepted');
  check(astPcmFrame(Uint8List.fromList(<int>[1, 2, 3])) == null,
      'odd length rejected');
  check(astPcmFrame(Uint8List(0)) == null, 'empty rejected');
  check(astPcmFrame(Uint8List(32770)) == null, 'oversize rejected');
  check(astPcmFrame('{"type":"audio"}') == null, 'text frame not treated as pcm');
  check(astPcmFrame(null) == null, 'null ignored');
  print('AST_FRAME_TESTS_PASS=$_passed');
}
