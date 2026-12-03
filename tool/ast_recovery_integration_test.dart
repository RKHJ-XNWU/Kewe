// 真实 WebSocket 恢复回归：本地 mock 上游在 SessionStarted 后主动断开，
// 验证 Kewe 后端不会关闭浏览器连接，而是发 reconnecting 并在同一条
// 浏览器连接内重新建立上游会话。必须用 `KEWE_AST_UPSTREAM` 指向 mock。
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import '../lib/src/doubao_ast.dart';

List<int> _v(int n) {
  final out = <int>[];
  var x = n;
  while (x >= 0x80) {
    out.add((x & 0x7f) | 0x80);
    x >>= 7;
  }
  out.add(x);
  return out;
}

List<int> _fv(int field, int value) => <int>[..._v(field << 3), ..._v(value)];

List<int> _fb(int field, List<int> body) => <int>[
      ..._v((field << 3) | 2),
      ..._v(body.length),
      ...body,
    ];

List<int> _sessionStarted() {
  final meta = <int>[
    ..._fv(3, 20000000),
    ..._fb(1, utf8.encode('mock-session')),
  ];
  return <int>[..._fb(1, meta), ..._fv(2, 150)];
}

List<int> _sessionFinished() => _fv(2, 152);

Future<void> main() async {
  if ((Platform.environment['KEWE_AST_UPSTREAM'] ?? '').isEmpty) {
    print('AST_RECOVERY_INTEGRATION_SKIP=1; set KEWE_AST_UPSTREAM=ws://127.0.0.1:19876');
    return;
  }
  final upstreamPort = int.parse(Platform.environment['MOCK_AST_PORT'] ?? '19876');
  final browserPort = int.parse(Platform.environment['MOCK_BROWSER_PORT'] ?? '19877');
  var upstreamConnections = 0;
  final upstreamReady = Completer<void>();

  final upstream = await HttpServer.bind(InternetAddress.loopbackIPv4, upstreamPort);
  upstream.listen((req) async {
    final ws = await WebSocketTransformer.upgrade(req);
    upstreamConnections++;
    ws.listen((data) async {
      if (data is! List<int>) return;
      final wireText = latin1.decode(data);
      if (!wireText.contains('ja') || !wireText.contains('zh')) {
        throw StateError('request did not carry source=zh target=ja');
      }
      // 第一帧必须是 StartSession(100)；回 SessionStarted(150)。
      ws.add(_sessionStarted());
      if (!upstreamReady.isCompleted) upstreamReady.complete();
      if (upstreamConnections == 1) {
        // 模拟真实上游“翻译一句就取消”：不打招呼直接关。
        await Future<void>.delayed(const Duration(milliseconds: 250));
        await ws.close();
      } else {
        await Future<void>.delayed(const Duration(milliseconds: 650));
        ws.add(_sessionFinished());
        await ws.close();
      }
    });
  });

  final browserServer = await HttpServer.bind(InternetAddress.loopbackIPv4, browserPort);
  dynamic session;
  browserServer.listen((req) async {
    final browser = await WebSocketTransformer.upgrade(req);
    session = astTestSessionForTest(browser: browser, target: 'ja');
    await session.start();
  });

  final client = await WebSocket.connect('ws://127.0.0.1:$browserPort/ws');
  final messages = <Map<String, dynamic>>[];
  final ready = Completer<void>();
  final resumed = Completer<void>();
  final done = Completer<void>();
  client.listen((raw) {
    if (raw is! String) return;
    final m = jsonDecode(raw) as Map<String, dynamic>;
    messages.add(m);
    if (m['type'] == 'ready' && m['resumed'] != true && !ready.isCompleted) {
      ready.complete();
    }
    if (m['type'] == 'reconnecting' && !resumed.isCompleted) {
      // 不在这里完成，继续等第二条 ready。
    }
    if (m['type'] == 'ready' && m['resumed'] == true && !resumed.isCompleted) {
      resumed.complete();
    }
    if ((m['type'] == 'finished' || m['type'] == 'error') && !done.isCompleted) {
      done.complete();
    }
  });

  await ready.future.timeout(const Duration(seconds: 5));
  await upstreamReady.future.timeout(const Duration(seconds: 5));
  await resumed.future.timeout(const Duration(seconds: 8));
  if (done.isCompleted) {
    throw StateError('browser-facing session was closed during recovery');
  }
  if (upstreamConnections < 2) {
    throw StateError('upstream was not reconnected: $upstreamConnections');
  }
  if (!messages.any((m) => m['type'] == 'reconnecting')) {
    throw StateError('missing reconnecting status');
  }
  if (messages.any((m) => m['type'] == 'finished')) {
    throw StateError('frontend saw finished during recovery');
  }
  print('AST_RECOVERY_INTEGRATION_PASS=1;UPSTREAMS=$upstreamConnections;MESSAGES=${messages.length}');
  try { session?.close(); } catch (_) {}
  await client.close();
  await browserServer.close(force: true);
  await upstream.close(force: true);
}
