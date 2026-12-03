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
  check(astTtsResourceFor('zh_female_vv_uranus_bigtts') == 'seed-tts-2.0',
      'Vivi 2.0 maps to seed-tts-2.0');
  check(astTtsResourceFor('zh_male_jingqiangkanye_emo_mars_bigtts') ==
      'seed-tts-1.0', 'Kanye 1.0 maps to seed-tts-1.0');
  check(astTtsResourceFor('') == '', 'clone mode sends no tts resource');
  check(astTtsResourceFor('not_a_voice') == '', 'unknown voice sends no resource');

  final vivi = astReqParamsWireForTest(
    speaker: 'zh_female_vv_uranus_bigtts',
    ttsResourceId: astTtsResourceFor('zh_female_vv_uranus_bigtts'),
    speechRate: 20,
  );
  check(vivi['speaker'] == 'zh_female_vv_uranus_bigtts', 'wire keeps Vivi speaker');
  check(vivi['ttsResourceId'] == 'seed-tts-2.0', 'wire carries seed-tts-2.0');
  check(vivi['speechRate'] == 20, 'wire carries positive speech rate');

  final kanye = astReqParamsWireForTest(
    speaker: 'zh_male_jingqiangkanye_emo_mars_bigtts',
    ttsResourceId: astTtsResourceFor('zh_male_jingqiangkanye_emo_mars_bigtts'),
    speechRate: -20,
  );
  check(kanye['ttsResourceId'] == 'seed-tts-1.0', 'wire carries seed-tts-1.0');
  check(kanye['speechRate'] == -20, 'wire carries negative speech rate');

  final plain = astReqParamsWireForTest();
  check(plain['ttsResourceId'] == '', 'wire omits resource when empty');
  check(plain['speechRate'] == 0, 'wire omits zero rate');
  check(plain['isCustomSpeaker'] == 0,
      'clone mode never sets is_custom_speaker without a cloned speaker');

  final ja = astReqParamsWireForTest(
    target: 'ja',
    customSpeaker: true,
  );
  check(ja['source'] == 'zh', 'wire keeps Chinese source');
  check(ja['target'] == 'ja', 'wire keeps Japanese target');
  check(ja['speaker'] == '', 'Japanese target carries no public speaker');
  check(ja['isCustomSpeaker'] == 0,
      'Japanese realtime clone omits is_custom_speaker');
  print('AST_PARAMS_TESTS_PASS=$_passed');
}
