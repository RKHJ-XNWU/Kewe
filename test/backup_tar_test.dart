import 'dart:typed_data';

import '../lib/src/backup.dart';

class _MemorySink implements Sink<List<int>> {
  final chunks = <List<int>>[];

  @override
  void add(List<int> data) => chunks.add(List<int>.from(data));

  @override
  void close() {}
}

void _expect(bool condition, String message) {
  if (!condition) throw StateError(message);
}

Uint8List _archiveBytes(_MemorySink sink) =>
    Uint8List.fromList(sink.chunks.expand((chunk) => chunk).toList());

Future<void> main() async {
  final sink = _MemorySink();
  final writer = TarWriter(sink);
  final mtime = DateTime.utc(2026);
  final longAsciiPath =
      'data/${List<String>.filled(90, 'a').join()}/knowledge.json';
  final longUtf8Path = 'data/${List<String>.filled(40, '知').join()}/entry.json';
  final longDirectory = 'data/${List<String>.filled(90, 'd').join()}/child/';
  final exactLimitName = List<String>.filled(100, 'x').join();
  final exactLimitDirectory = '${List<String>.filled(100, 'z').join()}/';
  final exactLimitPath =
      '${List<String>.filled(155, 'p').join()}/${List<String>.filled(100, 'n').join()}';

  await writer.addFile(longAsciiPath, [1, 2], mtime);
  await writer.addFile(longUtf8Path, [3], mtime);
  await writer.addDir(longDirectory, mtime);
  await writer.addFile(exactLimitName, [], mtime);
  await writer.addDir(exactLimitDirectory, mtime);
  await writer.addFile(exactLimitPath, [4], mtime);

  var rejectedUnrepresentablePath = false;
  try {
    await writer.addFile(List<String>.filled(101, 'r').join(), [], mtime);
  } on FormatException {
    rejectedUnrepresentablePath = true;
  }
  _expect(
    rejectedUnrepresentablePath,
    'overlong unsplittable path was accepted',
  );

  var rejectedOversizedPrefix = false;
  try {
    final path = '${List<String>.filled(156, 'p').join()}/entry.json';
    await writer.addFile(path, [], mtime);
  } on FormatException {
    rejectedOversizedPrefix = true;
  }
  _expect(rejectedOversizedPrefix, '156-byte prefix was accepted');

  await writer.close();
  final archive = _archiveBytes(sink);
  final header = Uint8List.sublistView(archive, 0, 512);
  String headerField(int start, int length) {
    final bytes = header.sublist(start, start + length);
    final terminator = bytes.indexOf(0);
    return String.fromCharCodes(
      terminator < 0 ? bytes : bytes.sublist(0, terminator),
    );
  }

  final expectedPrefix = 'data/${List<String>.filled(90, 'a').join()}';
  _expect(headerField(0, 100) == 'knowledge.json', 'USTAR name field is wrong');
  _expect(
    headerField(345, 155) == expectedPrefix,
    'USTAR prefix field is wrong',
  );
  final checksumHeader = Uint8List.fromList(header);
  for (var i = 148; i < 156; i++) {
    checksumHeader[i] = 0x20;
  }
  final expectedChecksum = checksumHeader.fold<int>(
    0,
    (sum, byte) => sum + byte,
  );
  final storedChecksum = int.parse(
    String.fromCharCodes(header.sublist(148, 154)),
    radix: 8,
  );
  _expect(storedChecksum == expectedChecksum, 'USTAR checksum is invalid');

  final entries = parseTar(archive);
  final byName = {for (final entry in entries) entry.name: entry};
  _expect(byName.containsKey(longAsciiPath), 'long ASCII path was truncated');
  _expect(
    byName[longAsciiPath]!.data.join(',') == '1,2',
    'long ASCII file contents changed',
  );
  _expect(byName.containsKey(longUtf8Path), 'long UTF-8 path was corrupted');
  _expect(
    byName.containsKey(longDirectory),
    'long directory path was corrupted',
  );
  _expect(byName.containsKey(exactLimitName), '100-byte name was rejected');
  _expect(
    byName.containsKey(
      exactLimitDirectory.substring(0, exactLimitDirectory.length - 1),
    ),
    '100-byte directory name was not preserved',
  );
  _expect(
    byName.containsKey(exactLimitPath),
    'maximum USTAR path was rejected',
  );
  _expect(
    byName[exactLimitPath]!.data.single == 4,
    'maximum USTAR path contents changed',
  );

  final duplicateSink = _MemorySink();
  final duplicateWriter = TarWriter(duplicateSink);
  await duplicateWriter.addFile('data/collision.json', [], mtime);
  await duplicateWriter.addFile('data/collision.json', [], mtime);
  await duplicateWriter.close();

  var rejectedDuplicatePath = false;
  try {
    parseTar(_archiveBytes(duplicateSink));
  } on FormatException {
    rejectedDuplicatePath = true;
  }
  _expect(rejectedDuplicatePath, 'duplicate file paths were accepted');
  print('backup tar tests passed');
}
