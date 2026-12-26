// 会话级后台任务 + SSE 断连存活 回归自检（零第三方依赖，dart run 直接执行）
//
// 运行：dart run test/chat_jobs_test.dart
//
// 覆盖两件事：
//   1) ChatJobs 状态机：begin → addContent → finish → activeOf / snapshot；
//   2) 【严重漏洞回归】客户端在生成途中直接断开（关掉浏览器）后，
//      Sse.send() 不能再挂死：服务端的生成循环必须照常跑完（旧实现在
//      res.flush() 上永久等待，await sse.send(...) 全部卡死 → 任务被页面带走）。

import 'dart:async';
import 'dart:io';

import '../lib/src/chat_jobs.dart';
import '../lib/src/httpsrv.dart';

var _pass = 0;

void _expect(bool cond, String message) {
  if (!cond) throw StateError('断言失败: $message');
  _pass++;
}

Future<void> _testJobStateMachine() async {
  final job = ChatJobs.begin(sessionId: 's1', dim: 'ds', model: 'm1');
  _expect(job.status == 'running', 'begin 后状态为 running');
  _expect(ChatJobs.activeOf('s1', 'ds') == job, 'activeOf 能找到进行中的任务');
  _expect(ChatJobs.activeOf('s1', 'db') == null, '不同维度互不影响');

  job.addContent('你好');
  job.addReasoning('想');
  _expect(job.contentChars == 2, 'contentChars 统计正文长度');
  _expect(job.reasoningChars == 1, 'reasoningChars 统计思考链长度');
  final snap = job.snapshot(full: true);
  _expect(snap['running'] == true, 'snapshot.running == true');
  _expect(snap['content'] == '你好', 'snapshot 带正文快照');
  _expect(snap['chars'] == 2, 'snapshot.chars');

  job.clearContent();
  _expect(job.contentChars == 0, 'clearContent 清零正文（多轮反思 new_round）');

  ChatJobs.finish(job);
  _expect(job.status == 'done', 'finish 后 done');
  _expect(ChatJobs.activeOf('s1', 'ds') == null, 'finish 后不再是进行中');

  // finish 幂等：第一次结论为准
  ChatJobs.finish(job, status: 'error', error: 'late');
  _expect(job.status == 'done', '重复 finish 不改写第一次的结论');

  // 失联收尾：更新时间的过期任务自动让位，不能永久挡住后续发送
  final stale = ChatJobs.begin(sessionId: 's2', dim: 'ds', model: 'm1');
  stale.updatedAt = DateTime.now().subtract(const Duration(hours: 2));
  _expect(ChatJobs.activeOf('s2', 'ds') == null, '失联任务不再视为进行中');
  _expect(stale.status == 'error', '失联任务被收尾为 error');
  _expect(ChatJobs.of('s2', 'ds') == stale, '最新任务记录仍可查询');
}

/// 客户端在流式途中直接断开 → 服务端 Sse.send 不能挂死，循环必须跑完。
Future<void> _testSseSurvivesClientDisconnect() async {
  final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
  server.autoCompress = false;
  final finished = Completer<int>();
  final sw = Stopwatch()..start();

  server.listen((HttpRequest req) async {
    final sse = Sse(req.response);
    for (var i = 0; i < 40; i++) {
      await sse.send('content', {'delta': 'x' * 8});
      await Future<void>.delayed(const Duration(milliseconds: 40));
    }
    await sse.send('done', {'ok': true});
    await sse.done();
    if (!finished.isCompleted) finished.complete(sw.elapsedMilliseconds);
  });

  final socket = await Socket.connect(InternetAddress.loopbackIPv4, server.port);
  socket.write('GET /sse HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
  await Future<void>.delayed(const Duration(milliseconds: 250));
  socket.destroy(); // 模拟「用户关掉浏览器 / 浏览器被清后台」

  final ms = await finished.future.timeout(const Duration(seconds: 60));
  _expect(ms < 45000, '客户端断开后服务端循环仍跑完（耗时 ${ms}ms）');
  await server.close(force: true);
}

Future<void> main() async {
  await _testJobStateMachine();
  await _testSseSurvivesClientDisconnect();
  stdout.writeln('✅ chat_jobs_test 通过：$_pass 项断言全部成立');
}
