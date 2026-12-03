// 实时语音/视频默认提示词回归：告别语在生成源头去重，而非事后改字幕。
import '../lib/src/doubao_realtime.dart';

var _passed = 0;
void check(bool ok, String name) {
  if (!ok) throw StateError('FAIL: $name');
  _passed++;
  print('ok $_passed $name');
}

void main() {
  const expected = 'Goodbye. See you next time.';
  for (final lang in <String>['zh', 'ja', 'en', 'ko', 'ru', 'fr', 'de']) {
    final voice = dbDuplexSystemPrompt(lang);
    final video = dbVideoSystemPrompt(lang);
    check(voice.contains(expected), '$lang voice prompt constrains the English farewell');
    check(video.contains(expected), '$lang video prompt constrains the English farewell');
    check(voice.contains('do not repeat words or phrases'),
        '$lang voice prompt forbids repeated farewell fragments');
    check(video.contains('do not repeat words or phrases'),
        '$lang video prompt forbids repeated farewell fragments');
  }
  print('REALTIME_PROMPT_TEST_PASS=$_passed');
}
