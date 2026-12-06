// 后台本地播放（方案 A）回归：
//   · 播放器探测顺序（环境变量 → ffplay → sox）
//   · 下行音频帧解析 / 播放交接指令解析
//   · 播放器进程真实启停与灌数据（cat 代替音频设备，不依赖声卡）
//   · 通话代理确实把后台 PCM 分流给本地播放器，且不重复下发浏览器
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import '../lib/src/android_aaudio.dart';
import '../lib/src/duplex_player.dart';

var _passed = 0;
void check(bool ok, String name) {
  if (!ok) throw StateError('FAIL: $name');
  _passed++;
  print('ok $_passed $name');
}

Future<String?> Function(String) fakeWhich(Map<String, String> table) {
  return (String bin) async => table[bin];
}

Future<void> main() async {
  // ---------- 播放器探测 ----------
  final ff = await resolveDuplexPlayer(
    which: fakeWhich(<String, String>{'ffplay': '/usr/bin/ffplay'}),
    override: '',
  );
  check(ff != null && ff.note == 'ffplay', '优先选 ffplay');
  check(ff!.args.contains('-f') && ff.args[ff.args.indexOf('-f') + 1] == 'wav',
      'ffplay 按 WAV 解，采样率/声道写进头里');
  check(!ff.args.contains('-ac') && !ff.args.contains('-ar'),
      'ffplay 不再传 Termux 不支持的 -ac/-ar');
  check(ff.args.contains('-nodisp') && ff.args.contains('-autoexit'),
      'ffplay 无窗口、EOF 自动退出');
  check(ff.args.last == 'pipe:0', 'ffplay 用显式 pipe:0 读 stdin，避免 fd: 错误');
  final wav = duplexWavHeader24kMono();
  check(wav.length == 44, 'WAV 头固定 44 字节');
  check(
      utf8.decode(wav.sublist(0, 4)) == 'RIFF' &&
          utf8.decode(wav.sublist(8, 12)) == 'WAVE' &&
          utf8.decode(wav.sublist(36, 40)) == 'data',
      'WAV 头含 RIFF/WAVE/data 标记');
  final wavData = ByteData.sublistView(wav);
  check(
      wavData.getUint16(22, Endian.little) == 1 &&
          wavData.getUint32(24, Endian.little) == 24000 &&
          wavData.getUint16(34, Endian.little) == 16,
      'WAV 头声明 24k/16bit/单声道');

  final sox = await resolveDuplexPlayer(
    which: fakeWhich(<String, String>{'play': '/usr/bin/play'}),
    override: '',
  );
  check(sox != null && sox.note == 'sox-play', '没有 ffplay 时回退 sox play');
  check(sox!.args.contains('signed-integer'), 'sox 显式 16bit 有符号');

  final none = await resolveDuplexPlayer(
    which: fakeWhich(<String, String>{}),
    override: '',
  );
  check(none == null, '三种播放器都没有时返回 null（前端显示安装提示）');

  final custom = await resolveDuplexPlayer(
    which: fakeWhich(<String, String>{'ffplay': '/usr/bin/ffplay'}),
    override: 'mpv --rate=@RATE@ -',
  );
  check(custom != null && custom.exe == 'mpv', '环境变量覆盖优先');
  check(custom!.args.contains('--rate=24000'), '@RATE@ 被替换成 24000');

  // ---------- 下行音频帧解析 ----------
  final b64 = base64Encode(Uint8List.fromList(<int>[1, 2, 3, 4]));
  final audioMsg = jsonEncode(
      <String, dynamic>{'type': 'response.output_audio.delta', 'delta': b64});
  check(duplexAudioDeltaB64(audioMsg) == b64, '解析 output_audio.delta.delta');
  final audioMsg2 = jsonEncode(
      <String, dynamic>{'type': 'response.output_audio.delta', 'audio': b64});
  check(duplexAudioDeltaB64(audioMsg2) == b64, '兼容 audio 字段');
  final videoMsg = jsonEncode(
      <String, dynamic>{'type': 'response.audio.delta', 'delta': b64});
  check(duplexAudioDeltaB64(videoMsg) == b64, '兼容视频通话的 response.audio.delta');
  check(
      duplexAudioDeltaB64(jsonEncode(<String, dynamic>{
            'type': 'response.output_text.delta',
            'delta': 'hi'
          })) ==
          null,
      '文本帧不当作音频');
  check(duplexAudioDeltaB64('not json') == null, '非 JSON 不抛异常');
  check(
      duplexAudioDeltaB64(
              '{"type":"response.output_audio.delta","delta":""}') ==
          null,
      '空音频帧返回 null');

  // ---------- 播放交接指令 ----------
  final ctrl = duplexPlaybackControl(
      jsonEncode(<String, dynamic>{'type': 'kewe.playback', 'mode': 'local'}));
  check(ctrl != null && ctrl['mode'] == 'local', '解析后台播放指令');
  check(duplexPlaybackControl('{"type":"session.update"}') == null, '其它消息不拦截');

  final tts = duplexTtsControl(jsonEncode(<String, dynamic>{
    'type': 'kewe.tts',
    'id': 'tts1',
    'text': 'hello',
    'voice': 'zh-CN-XiaoxiaoNeural',
  }));
  check(tts != null && tts['text'] == 'hello', '解析后台朗读指令');
  check(
      duplexTtsControl(jsonEncode(
              <String, dynamic>{'type': 'kewe.tts', 'stop': true})) !=
          null,
      '解析后台朗读停止指令');
  check(duplexTtsControl('{"type":"kewe.playback","mode":"local"}') == null,
      '播放交接不被当成朗读');

  // ---------- 播放器进程：真实启停 + 灌数据 ----------
  // cat 只把 stdin 原样写到 stdout（测试里被丢弃），不需要声卡。
  final player = DuplexLocalPlayer(
    tag: 'test',
    spec: const DuplexPlayerSpec('cat', <String>[], 'test-cat'),
  );
  final err = await player.start();
  check(err == null, '播放器进程启动成功');
  check(player.ready, '启动后处于就绪状态');
  final pcm = Uint8List.fromList(List<int>.generate(960, (i) => i % 256));
  check(player.feed(pcm), '写入一帧 PCM 成功');
  check(player.bytes == 960, '写入字节数被如实统计');
  await Future<void>.delayed(const Duration(milliseconds: 30));
  check(player.feed(pcm), '连续写入不报错');
  await player.stop();
  check(!player.ready, '停止后不再就绪');

  // 不存在的命令必须如实失败，而不是假装成功
  final bad = DuplexLocalPlayer(
    tag: 'bad',
    spec: const DuplexPlayerSpec('kewe-no-such-player', <String>[], 'missing'),
  );
  final badErr = await bad.start();
  check(
      badErr != null && badErr.contains('kewe-no-such-player'), '找不到命令时返回明确错误');

  // ---------- 通话代理接线（静态） ----------
  final dart = File('lib/src/doubao_realtime.dart').readAsStringSync();
  check(dart.contains('duplexAudioDeltaB64'), '语音代理识别上行音频帧');
  check(dart.contains('localAudio.feedBase64'), '后台音频写入本地播放器');
  check(dart.contains('_switchDuplexPlayback'), '播放交接指令有统一处理');
  check(dart.contains("'kewe.playback'"), '回执发回浏览器');
  check(dart.contains("'kewe.playback.audio'"), '每轮给浏览器「本机在出声」凭据');
  check(RegExp(r"localAudio\.active\)[\s\S]{0,200}return;").hasMatch(dart),
      '后台播放时同一帧不再下发浏览器（避免双声道）');

  final js = File('dsc-duplex.js').readAsStringSync();
  check(!js.contains('requestLocalPlayback(true)'), '语音通话不再切到后端播放');
  check(js.contains('requestLocalPlayback(false)'), '切前后台都保持前端播放');
  check(js.contains('D.localAudioStarted'), '后台播放时抑制 Edge 兜底叠加');
  check(js.contains("t === 'kewe.playback.audio'"), '前端消费「本机在出声」凭据');
  check(!js.contains("type: 'kewe.tts'"), '语音通话不再向服务端请求 kewe.tts');

  final dart2 = File('lib/src/doubao_realtime.dart').readAsStringSync();
  check(dart2.contains('_handleBackendTts'), '语音代理接了后台朗读');
  check(dart2.contains('BackendTts.stop'), '切回前台/结束时停后端朗读');
  final chat = File('dsc-doubao.js').readAsStringSync();
  check(!chat.contains('dscDuplex.speakRemote'),
      '通话人声固定前端播放，不再请求后端朗读');
  check(!chat.contains('dscDuplex.stopRemoteTts'), '不再维护后端朗读停止链路');
  check(chat.contains("'/tts/raw'") && chat.contains('playCallAudio'),
      '通话人声走内存直传并在前端播放');
  check(!chat.contains("'/tts/speak'") && !chat.contains('handTransToBackend'),
      '消息/翻译朗读不再交给 Termux 后端');
  check(chat.contains("apiAudio('/tts/raw'") && chat.contains('new Audio(url)'),
      '翻译朗读固定走浏览器 Blob 播放');
  final main = File('bin/main.dart').readAsStringSync();
  check(main.contains("'/api/doubao/tts/speak'"), '后端朗读接口已注册');
  final db = File('lib/src/doubao.dart').readAsStringSync();
  check(db.contains('handleDbTtsSpeak') && db.contains('BackendTts.speak'),
      '后端朗读接口接到播放器');

  final vjs = File('dsc-realtime-video.js').readAsStringSync();
  check(!vjs.contains('requestLocalPlayback(true)'), '视频通话不再切到后端播放');
  check(vjs.contains('KeweVoiceOut.create'), '视频通话走通话音量回环');

  // ---------- AAudio 进程内播放（不依赖 PulseAudio） ----------
  final up =
      duplexUpsample24kTo48k(Uint8List.fromList(<int>[0x01, 0x02, 0x03, 0x04]));
  check(up.length == 8, '24k→48k 采样数翻倍');
  check(up[0] == 0x01 && up[1] == 0x02 && up[2] == 0x01 && up[3] == 0x02,
      '24k→48k 每个采样重复一次');
  check(duplexUpsample24kTo48k(Uint8List(0)).isEmpty, '空帧重采样为空');

  final gained = duplexApplyGain24k(
      Uint8List.fromList(<int>[0x00, 0x40, 0x00, 0xC0]), 1.35);
  check(gained.length == 4, '外部播放器增益不改变帧长');
  check(gained[0] != 0x00 || gained[1] != 0x40, '外部播放器增益已生效');
  // 小音量人声：自适应增益必须把它明显拉大
  final quiet = Uint8List.fromList(<int>[0xE8, 0x03, 0xE8, 0x03]); // 1000
  final boosted = duplexBoost24k(quiet, 4.0);
  final bv = boosted[0] | (boosted[1] << 8);
  check(bv > 5000, '小音量通话人声自动提升到可听响度');
  check(duplexBoost24k(Uint8List.fromList(<int>[0, 0]), 3.2).length == 2,
      '静音帧不放大');
  check(duplexApplyGain24k(Uint8List.fromList(<int>[1, 2]), 1.0).length == 2,
      '增益 1.0 原样返回');

  check(!AaudioPlayer.supported, '非 Android 环境不启用 AAudio');
  final aaudio = File('lib/src/android_aaudio.dart').readAsStringSync();
  check(
      aaudio.contains('_openAaudio') &&
          aaudio.contains("'libaaudio.so'") &&
          aaudio.contains('/system/lib64/libaaudio.so'),
      'AAudio 直接加载 NDK 库并按系统路径回退');
  check(
      aaudio.contains('AAudioStream_write') && aaudio.contains('requestStart'),
      'AAudio 建流并写入 PCM');
  check(aaudio.contains('_outRate = 48000'), 'AAudio 固定 48k 输出');
  check(aaudio.contains('duplexUpsample24kTo48k'), '24k 上行在进程内重采样');
  final sink = File('lib/src/duplex_player.dart').readAsStringSync();
  check(
      sink.contains("spec.note == 'ffplay'") &&
          sink.indexOf('resolveDuplexPlayer()') <
              sink.indexOf('AaudioPlayer.supported'),
      '有 ffplay 时优先 ffplay，AAudio 降为后备');
  check(sink.contains("KEWE_CALL_PLAYER"), '自定义播放器仍优先于 AAudio');

  final ttsSrc = File('lib/src/backend_tts.dart').readAsStringSync();
  check(
      ttsSrc.indexOf("_which('termux-media-player')") <
          ttsSrc.indexOf("_which('ffplay')"),
      '后端朗读优先 Android 原生 MediaPlayer（不依赖 PulseAudio）');

  print('DUPLEX_PLAYER_TEST_PASS=$_passed');
}
