// 同传音色/语速参数裁决回归。
import '../lib/src/doubao_ast.dart';

var _passed = 0;

void check(bool ok, String name) {
  if (!ok) throw StateError('FAIL: $name');
  _passed++;
  print('ok $_passed $name');
}

void main() {
  check(astEffectiveSpeaker('zh_female_vv_uranus_bigtts', true).isNotEmpty,
      'public female voice passthrough');
  check(astEffectiveSpeaker('zh_male_jingqiangkanye_emo_mars_bigtts', true).isNotEmpty,
      'public male voice passthrough');
  check(astEffectiveSpeaker('not_a_voice', true).isEmpty, 'unknown voice rejected');
  check(astEffectiveSpeaker('zh_female_vv_uranus_bigtts', false).isEmpty,
      'voice cleared when target does not allow public timbre');
  check(astEffectiveSpeaker('', true).isEmpty, 'empty voice stays empty');
  check(astClampRate(0) == 0, 'rate 0');
  check(astClampRate(20) == 20, 'rate 20');
  check(astClampRate(999) == 100, 'rate upper clamp');
  check(astClampRate(-999) == -50, 'rate lower clamp');
  print('AST_PARAMS_TESTS_PASS=$_passed');
}
