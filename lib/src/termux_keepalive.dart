// ============================================================
// termux_keepalive.dart —— 通话期间的 Termux 前台保活
//
// 背景：
//   Android 会冻结后台浏览器页面，前端 AudioContext / WebSocket 可能被挂起。
//   Kewe 后端本身跑在 Termux，能做的事情是：
//     · 持有 termux-wake-lock，阻止 CPU 深度休眠；
//     · 发一条 ongoing 通知，让 Termux 以前台服务优先级存活；
//     · 屏幕共享由后端 ADB 采集，即使浏览器切走也继续向上游注入。
//
// 这不能绕过 Android 对 Chrome 进程本身的冻结（浏览器麦克风仍受系统策略
// 限制），但能把“后端采集/转发”这一段从悬浮窗依赖里彻底解耦。
// 所有命令失败都静默降级，绝不阻断通话。
// ============================================================

import 'dart:async';

import 'globals.dart';
import 'tools.dart';

int _holders = 0;
bool _wakeHeld = false;
bool _notified = false;

Future<void> _run(String exe, List<String> args) async {
  try {
    await runProcess(exe, args, timeout: const Duration(seconds: 5));
  } catch (_) {}
}

/// 通话开始时调用；多个通话共享同一个 wake lock / 通知。
Future<void> retainTermuxCallKeepAlive() async {
  _holders++;
  if (_holders > 1) return;
  if (!_wakeHeld) {
    _wakeHeld = true;
    await _run('termux-wake-lock', const <String>[]);
    logp('🔒 已请求 Termux wake lock（通话后台保活）');
  }
  if (!_notified) {
    _notified = true;
    await _run('termux-notification', const <String>[
      '--id',
      'kewe-call',
      '--title',
      'Kewe 通话中',
      '--content',
      '语音/屏幕共享由 Termux 后台维持，返回网页可继续',
      '--ongoing',
      '--priority',
      'high',
    ]);
  }
}

/// 通话结束时调用；即使没有配对调用也不会抛错。
Future<void> releaseTermuxCallKeepAlive() async {
  if (_holders > 0) _holders--;
  if (_holders > 0) return;
  if (_notified) {
    _notified = false;
    await _run('termux-notification-remove', const <String>['kewe-call']);
  }
  if (_wakeHeld) {
    _wakeHeld = false;
    await _run('termux-wake-unlock', const <String>[]);
    logp('🔓 已释放 Termux wake lock');
  }
}
