// 通话/同传协议层回归测试（零第三方依赖，直接 `dart run` 即可）。
//
//   dart test/voice_lang_test.dart
//
// 覆盖本轮修复的两个真实缺陷：
//   1) 端到端实时语音在非中英目标语言下仍硬塞中文精品音色，
//      被服务端以「当前音色不支持回复该语言」拒绝；
//   2) 同声传译在非中英目标语言下仍传 speaker_id，导致会话被取消。
import 'dart:convert';

import 'package:kewe/src/doubao.dart';
import 'package:kewe/src/doubao_realtime.dart';

int _pass = 0;
final List<String> _fail = <String>[];

void chk(bool cond, String name) {
  if (cond) {
    _pass++;
  } else {
    _fail.add(name);
  }
}

Map<String, dynamic> _decodeSession(String raw) =>
    jsonDecode(raw) as Map<String, dynamic>;

void main() {
  // ---------- 1. 语言白名单判定 ----------
  const okLangs = <String>[
    '',
    'auto',
    'zh',
    'zh-CN',
    'zh_cn',
    'en',
    'en-US',
    'zhen',
    'cmn',
  ];
  for (final l in okLangs) {
    chk(dbDuplexVoiceLangOk(l), 'voice-lang-ok:$l');
  }
  const badLangs = <String>[
    'ja',
    'ja-JP',
    'ko',
    'fr',
    'de',
    'es',
    'pt',
    'id',
    'ru',
  ];
  for (final l in badLangs) {
    chk(!dbDuplexVoiceLangOk(l), 'voice-lang-bad:$l');
  }

  // ---------- 2. 音频通话：非中英必须不带 voice ----------
  final cfg = DbConfig();
  final raw = jsonEncode(<String, dynamic>{
    'type': 'session.create',
    'session': <String, dynamic>{
      'audio': <String, dynamic>{
        'output': <String, dynamic>{'voice': 'zh_female_vv_uranus_bigtts'},
      },
    },
  });

  for (final l in badLangs) {
    final out = _decodeSession(
        dbPrepareUpstream(raw, cfg, lang: l, voice: ''));
    final audio = out['session']['audio'] as Map<String, dynamic>;
    final output = audio['output'] as Map<String, dynamic>;
    chk(!output.containsKey('voice'), 'duplex-drop-voice:$l');
  }

  for (final l in <String>['zh', 'en', 'zh-CN', 'en-US']) {
    final out = _decodeSession(
        dbPrepareUpstream(raw, cfg, lang: l, voice: ''));
    final audio = out['session']['audio'] as Map<String, dynamic>;
    final output = audio['output'] as Map<String, dynamic>;
    chk(output['voice'] == 'zh_female_vv_uranus_bigtts',
        'duplex-keep-voice:$l');
  }

  // 旧版 jupiter 音色必须被归一化成多语种 uranus
  final jup = _decodeSession(dbPrepareUpstream(
    jsonEncode(<String, dynamic>{
      'type': 'session.create',
      'session': <String, dynamic>{
        'audio': <String, dynamic>{
          'output': <String, dynamic>{'voice': 'zh_female_vv_jupiter_bigtts'},
        },
      },
    }),
    cfg,
    lang: 'zh',
    voice: '',
  ));
  chk(
      (jup['session']['audio']['output'] as Map)['voice'] ==
          'zh_female_vv_uranus_bigtts',
      'jupiter-normalized');

  // ---------- 3. 视频通话：非中英必须不带 voice ----------
  for (final l in badLangs) {
    final out = _decodeSession(
        dbPrepareVideoUpstream(raw, cfg, lang: l, voice: ''));
    final output = out['session']['audio']['output'] as Map<String, dynamic>;
    chk(!output.containsKey('voice'), 'video-drop-voice:$l');
  }

  for (final l in <String>['zh', 'en']) {
    final out = _decodeSession(
        dbPrepareVideoUpstream(raw, cfg, lang: l, voice: ''));
    final output = out['session']['audio']['output'] as Map<String, dynamic>;
    chk(output['voice'] == 'zh_female_vv_uranus_bigtts',
        'video-keep-voice:$l');
  }

  // 模型与音频格式仍是官方固定值（防止顺手改坏）
  final v = _decodeSession(dbPrepareVideoUpstream(raw, cfg, lang: 'ja'));
  chk(v['session']['model'] == dbRealtimeVideoModel, 'video-model');
  chk(v['session']['audio']['input']['format']['type'] == 'pcm', 'video-in-pcm');
  chk(v['session']['audio']['input']['format']['rate'] == 16000, 'video-in-rate');
  chk(v['session']['audio']['output']['format']['rate'] == 24000,
      'video-out-rate');

  print('PASS $_pass / ${_pass + _fail.length}');
  if (_fail.isNotEmpty) {
    print('FAIL: ${_fail.join(', ')}');
    throw StateError('voice/lang regression failed');
  }
}
