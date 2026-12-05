// .backup_tmp 清理实测：启动清理与运行期过期清理都必须把目录删干净。
// 运行：DSH_BASE=/tmp/kewe_backup_test dart run tool/backup_tmp_cleanup_test.dart
import 'dart:io';

import '../lib/src/backup.dart';
import '../lib/src/globals.dart';

var _passed = 0;
void _ok(bool cond, String name) {
  if (!cond) {
    stderr.writeln('FAIL: $name');
    exit(1);
  }
  _passed++;
  print('ok $_passed $name');
}

void main() {
  final base = Directory(BASE_DIR);
  if (base.existsSync()) base.deleteSync(recursive: true);
  base.createSync(recursive: true);

  final tmp = Directory(BACKUP_TMP_DIR);
  tmp.createSync(recursive: true);
  File('${tmp.path}/backup_1.tar.gz').writeAsBytesSync(<int>[1, 2, 3]);
  Directory('${tmp.path}/restore_1/data').createSync(recursive: true);
  File('${tmp.path}/restore_1/data/a').writeAsStringSync('x');

  cleanupBackupTmpOnStartup();
  _ok(!tmp.existsSync(), '启动清理删除整个 .backup_tmp');

  tmp.createSync(recursive: true);
  final old = File('${tmp.path}/backup_old.tar.gz')..writeAsBytesSync(<int>[4, 5, 6]);
  old.setLastModifiedSync(DateTime.now().subtract(const Duration(hours: 2)));
  final staging = Directory('${tmp.path}/restore_old/data')..createSync(recursive: true);
  final stagedFile = File('${staging.path}/a')..writeAsStringSync('x');
  stagedFile.setLastModifiedSync(DateTime.now().subtract(const Duration(hours: 2)));
  cleanupBackupTmpStale(maxAge: const Duration(hours: 1));
  _ok(!old.existsSync(), '运行期清理删除超过 1 小时的临时归档');
  _ok(!staging.existsSync(), '运行期清理删除空的 restore staging 目录');
  _ok(!tmp.existsSync(), '清理后空 .backup_tmp 目录也被删除');

  print('BACKUP_TMP_CLEANUP_TEST_PASS=$_passed');
}
