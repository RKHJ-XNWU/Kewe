// 外部提示词注入：一条提示词一个独立文件（不再全部塞进 inject_prompts.sts）
import 'dart:io';

import '../lib/src/devtools.dart';
import '../lib/src/globals.dart';

var passed = 0;
void check(bool ok, String name) {
  if (!ok) throw StateError('FAIL: $name');
  passed++;
  print('ok $passed $name');
}

Future<void> main() async {
  final root = Directory.systemTemp.createTempSync('kewe-devtools-');
  final dataDir = '${root.path}/data';

  await runWithUserScope('tester', dataDir, () async {
    initDsDevToolsDir();
    final dir = Directory(dsInjectPromptsDir);
    final files = dir.listSync().whereType<File>().toList();
    check(files.length == 2, '首次初始化生成两条独立文件');
    check(files.every((f) => f.path.endsWith('.md')), '每条提示词是一个 .md 文档');
    check(!File(dsLegacyInjectPromptsFile).existsSync(), '不再生成聚合文件');
    check(files.every((f) => f.readAsStringSync().contains('id: dsp_')),
        '每个文件都带自己的 id 元数据');

    final prompts = readDsInjectPrompts();
    check(prompts.length == 2, '读取到两条提示词');
    check(prompts.any((p) => p.content == '你好'), '内容按条保存不串行');
    check(prompts.any((p) => p.content == '大家好'), '第二条内容独立');
    check(prompts.every((p) => p.file.isNotEmpty), '每条都能定位到自己的文件');

    // 新增一条 → 只新增一个文件
    final list = readDsInjectPrompts();
    list.add(DsInjectPrompt(
      id: 'dsp_manual',
      title: '手工新增',
      content: '独立内容',
      createdAt: rfc3339(DateTime.now()),
    ));
    check(saveDsInjectPrompts(list), '新增保存成功');
    check(File('${dir.path}/dsp_manual.md').existsSync(), '新增生成独立文件');
    check(dir.listSync().whereType<File>().length == 3, '文件数随提示词增加');

    // 编辑其中一条 → 只改自己的文件
    final p = readDsInjectPrompts().firstWhere((e) => e.id == 'dsp_manual');
    p.content = '编辑后的内容';
    check(
        saveDsInjectPrompts(readDsInjectPrompts().map((e) {
          if (e.id == 'dsp_manual') e.content = '编辑后的内容';
          return e;
        }).toList()),
        '编辑保存成功');
    check(File(p.file).readAsStringSync().contains('编辑后的内容'), '编辑写回自己的文件');

    // 外部直接放一个无 front matter 的 .md → 也能被读取
    File('${dir.path}/外部提示.md').writeAsStringSync('# 外部标题\n外部正文');
    final ext = readDsInjectPrompts().firstWhere((e) => e.title == '外部标题');
    check(ext.content == '外部正文', '外部文档正文可直接注入');
    check(ext.file.endsWith('外部提示.md'), '外部文档保留原文件名');

    // 删除外部提示词 → 对应文件被删掉
    final keep = readDsInjectPrompts().where((e) => e.id != ext.id).toList();
    check(saveDsInjectPrompts(keep), '删除外部提示词保存成功');
    check(deleteDsInjectPromptFile(ext), '删除外部文档成功');
    check(!File(ext.file).existsSync(), '外部文档已消失');

    // 清空全部 → 目录清空且不再自动回种
    check(saveDsInjectPrompts(<DsInjectPrompt>[], prune: true), '清空全部成功');
    check(dir.listSync().whereType<File>().isEmpty, '清空后没有提示词文件');
    seedDsInjectPrompts();
    check(readDsInjectPrompts().isEmpty, '清空后重启不会回种旧数据');
  });

  // 旧单文件自动拆分迁移
  final root2 = Directory.systemTemp.createTempSync('kewe-devtools-legacy-');
  final data2 = '${root2.path}/data';
  await runWithUserScope('tester', data2, () async {
    final devDir = Directory('$data2/deepseek_chat/devtools')
      ..createSync(recursive: true);
    File('${devDir.path}/inject_prompts.sts')
        .writeAsStringSync('dsp_a|旧一|旧内容一|2026-12-01T00:00:00+08:00\n'
            'dsp_b|旧二|旧内容二|2026-12-01T00:00:01+08:00\n');
    initDsDevToolsDir();
    final prompts = readDsInjectPrompts();
    check(prompts.length == 2, '旧文件拆分后仍是两条');
    check(prompts.any((p) => p.content == '旧内容一'), '旧内容一保留');
    check(prompts.any((p) => p.content == '旧内容二'), '旧内容二保留');
    check(File('${devDir.path}/inject_prompts.sts.migrated.bak').existsSync(),
        '旧聚合文件保留为备份');
    check(
        !File('${devDir.path}/inject_prompts.sts').existsSync(), '旧聚合文件不再参与读取');
  });

  try {
    root.deleteSync(recursive: true);
    root2.deleteSync(recursive: true);
  } catch (_) {}
  print('DEVTOOLS_PROMPT_FILES_TEST_PASS=$passed');
}
