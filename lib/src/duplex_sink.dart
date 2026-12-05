// 本地播放器统一接口：外部进程播放器与 AAudio 进程内播放器共用。
import 'dart:typed_data';

abstract class DuplexAudioSink {
  String get tag;
  String get note;
  bool get ready;
  int get bytes;
  Future<String?> start();
  bool feed(Uint8List pcm);
  Future<void> stop();
}
