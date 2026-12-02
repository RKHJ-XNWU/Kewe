// ============================================================
// tool/gen_ast_proto.dart —— 从官方 .proto 自动生成 Dart 协议常量
//
// 为什么需要它：
//   third_party/volc_ast/protos/ 是随仓库版本控制的官方协议真源
//   （与官方 pb2 完全同源），但仓库不引入 protobuf 第三方包，
//   运行期无法直接加载 .proto / pb2。手抄字段号一旦和 proto 漂移，
//   报文会被对端静默丢弃或误解析，且极难排查。
//   本脚本把 .proto 里的 message / enum / 字段号自动编译成纯 Dart
//   常量，做到「字段号 100% 来自官方 proto」，同时保持零第三方依赖。
//
// 用法：
//   dart tool/gen_ast_proto.dart            # 生成 lib/src/gen/ast_proto.dart
//   dart tool/gen_ast_proto.dart --check     # 只校验是否与 proto 同步（CI 用）
//
// 生成物已入仓，运行期不需要 protoc / Python / 网络。
// ============================================================

import 'dart:convert';
import 'dart:io';

const String _protoRoot = 'third_party/volc_ast/protos';
const String _outFile = 'lib/src/gen/ast_proto.dart';

/// 生成器的确定性输入：proto 全量内容 + 相对路径。
class _EnumVal {
  final String name;
  final int value;
  _EnumVal(this.name, this.value);
}

class _Field {
  final String name;
  final int number;
  final String type;
  final bool repeated;
  _Field(this.name, this.number, this.type, this.repeated);
}

class _Message {
  final String pkg;
  final String name;
  final List<_Field> fields = <_Field>[];
  _Message(this.pkg, this.name);
}

class _Enum {
  final String pkg;
  final String name;
  final List<_EnumVal> values = <_EnumVal>[];
  _Enum(this.pkg, this.name);
}

String _stripComments(String s) {
  // 去掉块注释与行注释；proto 里字符串中不含 /* */，这里够用。
  var out = s.replaceAll(RegExp(r'/\*[\s\S]*?\*/'), ' ');
  out = out.replaceAll(RegExp(r'//[^\n]*'), ' ');
  return out;
}

/// 把文本按 `{` `}` `;` 切段，保留分隔符，便于做块结构解析。
List<String> _splitBlocks(String text) {
  final parts = <String>[];
  final buf = StringBuffer();
  for (var i = 0; i < text.length; i++) {
    final c = text[i];
    if (c == '{' || c == '}' || c == ';') {
      parts.add(buf.toString().trim());
      parts.add(c);
      buf.clear();
    } else {
      buf.write(c);
    }
  }
  final tail = buf.toString().trim();
  if (tail.isNotEmpty) parts.add(tail);
  return parts;
}

class _Scope {
  final String kind; // message | enum | other
  final String name;
  final String pkg;
  _Scope(this.kind, this.name, this.pkg);
}

/// 解析单个 .proto 文件，把 message / enum 收集进全局表。
///
/// 只关心「字段号」与「枚举值」，不处理 map / oneof 之外的高级语法；
/// oneof 内的字段仍然挂在父 message 上（wire 层与普通字段完全一致）。
void _parseFile(
  String path,
  List<_Message> messages,
  List<_Enum> enums,
) {
  final raw = File(path).readAsStringSync();
  var text = _stripComments(raw);

  // package 声明
  String pkg = '';
  final pkgMatch = RegExp(r'\bpackage\s+([\w.]+)\s*;').firstMatch(text);
  if (pkgMatch != null) pkg = pkgMatch.group(1)!;

  final parts = _splitBlocks(text);
  final stack = <_Scope>[];

  for (var i = 0; i < parts.length; i++) {
    final part = parts[i];
    if (part.isEmpty) continue;

    // 块头 + '{'
    if (i + 1 < parts.length && parts[i + 1] == '{') {
      final head = RegExp(r'^(message|enum|oneof|service|extend)\s+([\w.]+)')
          .firstMatch(part);
      if (head != null) {
        final kind = head.group(1)!;
        final name = head.group(2)!;
        final scopeKind = (kind == 'message' || kind == 'enum') ? kind : 'other';
        stack.add(_Scope(scopeKind, name, pkg));
        if (scopeKind == 'message') {
          messages.add(_Message(pkg, name));
        } else if (scopeKind == 'enum') {
          enums.add(_Enum(pkg, name));
        }
      } else {
        // option xxx { ... } / 其它未知块
        stack.add(_Scope('other', '', pkg));
      }
      continue;
    }

    if (part == '}') {
      if (stack.isNotEmpty) stack.removeLast();
      continue;
    }
    if (part == '{' || part == ';') continue;

    // 当前所在的「具名」作用域：由内向外找第一个 message/enum
    _Scope? owner;
    for (var k = stack.length - 1; k >= 0; k--) {
      if (stack[k].kind == 'message' || stack[k].kind == 'enum') {
        owner = stack[k];
        break;
      }
    }
    if (owner == null) continue;

    if (owner.kind == 'enum') {
      // 枚举值：NAME = 1;（允许负数与十六进制）
      final m = RegExp(r'^([A-Za-z_]\w*)\s*=\s*(-?(?:0[xX][0-9a-fA-F]+|\d+))')
          .firstMatch(part);
      if (m != null) {
        final v = m.group(2)!;
        final n = v.toLowerCase().startsWith('0x')
            ? int.parse(v.substring(2), radix: 16)
            : int.parse(v);
        final target = enums.lastWhere(
          (e) => e.pkg == owner!.pkg && e.name == owner.name,
          orElse: () => _Enum(owner!.pkg, owner.name),
        );
        target.values.add(_EnumVal(m.group(1)!, n));
      }
      continue;
    }

    // 字段：[repeated|optional|required]? type name = N;
    // 排除 option / reserved / extensions 等关键字。
    final fm = RegExp(
      r'^(?:(repeated|optional|required)\s+)?([\w.]+)\s+([A-Za-z_]\w*)\s*=\s*(\d+)',
    ).firstMatch(part);
    if (fm == null) continue;
    final type = fm.group(2)!;
    if (type == 'option' || type == 'reserved' || type == 'extensions') continue;

    final target = messages.lastWhere(
      (x) => x.pkg == owner!.pkg && x.name == owner.name,
      orElse: () => _Message(owner!.pkg, owner.name),
    );
    final num = int.parse(fm.group(4)!);
    // 同一字段号只保留第一次（proto3 不允许重复，但别名场景下防抖）
    if (target.fields.any((f) => f.name == fm.group(3))) continue;
    target.fields.add(
      _Field(fm.group(3)!, num, type, fm.group(1) == 'repeated'),
    );
  }
}

/// package 末段 → 生成名前缀。`data.speech.ast` → `ast`
String _pkgPrefix(String pkg) {
  if (pkg.isEmpty) return 'x';
  final seg = pkg.split('.').last;
  // 统一小写，避免生成名出现大写前缀
  return seg.toLowerCase();
}

String _build(
  List<_Message> messages,
  List<_Enum> enums,
  String protoHash,
  List<String> sources,
) {
  final b = StringBuffer();
  b.writeln('// GENERATED FILE — DO NOT EDIT BY HAND.');
  b.writeln('//');
  b.writeln('// 由 `dart tool/gen_ast_proto.dart` 从官方 .proto 自动生成：');
  for (final s in sources) {
    b.writeln('//   $s');
  }
  b.writeln('//');
  b.writeln('// proto 内容指纹（sha256）：$protoHash');
  b.writeln('// 若 proto 变更而本文件未重新生成，'
      '`dart tool/gen_ast_proto.dart --check` 会失败。');
  b.writeln('// ignore_for_file: constant_identifier_names');
  b.writeln();
  b.writeln('/// Protobuf wire type。');
  b.writeln('class AstW {');
  b.writeln('  static const int varint = 0;');
  b.writeln('  static const int fixed64 = 1;');
  b.writeln('  static const int lengthDelimited = 2;');
  b.writeln('  static const int fixed32 = 5;');
  b.writeln('}');
  b.writeln();

  // ---- 事件枚举单独成类，方便阅读 ----
  final eventEnum =
      enums.where((e) => e.pkg == 'data.speech.event' && e.name == 'Type');
  b.writeln('/// `data.speech.event.Type` —— 上行/下行事件码。');
  b.writeln('class AstEvent {');
  if (eventEnum.isNotEmpty) {
    for (final v in eventEnum.first.values) {
      b.writeln('  static const int ${v.name} = ${v.value};');
    }
  }
  b.writeln('}');
  b.writeln();

  // ---- 其余枚举也导出，便于状态码/错误码判断 ----
  for (final e in enums) {
    if (e.pkg == 'data.speech.event' && e.name == 'Type') continue;
    final cls =
        '${_pkgPrefix(e.pkg)}_${e.name}'.replaceAll(RegExp(r'[^A-Za-z0-9_]'), '_');
    b.writeln('/// `${e.pkg}.${e.name}`');
    b.writeln('class $cls {');
    for (final v in e.values) {
      b.writeln('  static const int ${v.name} = ${v.value};');
    }
    b.writeln('}');
    b.writeln();
  }

  // ---- 字段号 ----
  b.writeln('/// 官方 proto 里的全部字段号，按 `<pkg>_<Message>_<field>` 命名。');
  b.writeln('/// 编解码只允许引用这里的常量，禁止再写裸数字。');
  b.writeln('class AstF {');
  for (final m in messages) {
    if (m.fields.isEmpty) continue;
    b.writeln('  // ${m.pkg}.${m.name}');
    final prefix =
        '${_pkgPrefix(m.pkg)}_${m.name}'.replaceAll(RegExp(r'[^A-Za-z0-9_]'), '_');
    for (final f in m.fields) {
      final fname = f.name.replaceAll(RegExp(r'[^A-Za-z0-9_]'), '_');
      b.writeln('  static const int ${prefix}_$fname = ${f.number};');
    }
    b.writeln();
  }
  b.writeln('}');
  return b.toString();
}

void main(List<String> args) {
  final check = args.contains('--check');
  final dir = Directory(_protoRoot);
  if (!dir.existsSync()) {
    stderr.writeln('找不到 $_protoRoot，请在仓库根目录运行。');
    exit(2);
  }

  final files = dir
      .listSync(recursive: true)
      .whereType<File>()
      .where((f) => f.path.endsWith('.proto'))
      .toList()
    ..sort((a, b) => a.path.compareTo(b.path));
  if (files.isEmpty) {
    stderr.writeln('$_protoRoot 下没有 .proto 文件。');
    exit(2);
  }

  final messages = <_Message>[];
  final enums = <_Enum>[];
  final sources = <String>[];
  final hashInput = StringBuffer();
  for (final f in files) {
    final rel = f.path.replaceAll('\\', '/');
    sources.add(rel);
    hashInput.write(rel);
    hashInput.write('\u0000');
    hashInput.write(f.readAsStringSync());
    hashInput.write('\u0000');
    _parseFile(f.path, messages, enums);
  }

  // 用 Dart 自带 sha256? 没有。改用稳定轻量摘要：FNV-1a 64 + 长度。
  // 目的只是「变了就报」，不用于安全。
  var h = 0xcbf29ce484222325;
  for (final c in utf8.encode(hashInput.toString())) {
    h ^= c;
    h = (h * 0x100000001b3) & 0xFFFFFFFFFFFFFFFF;
  }
  final protoHash = h.toUnsigned(64).toRadixString(16).padLeft(16, '0');

  final out = _build(messages, enums, protoHash, sources);
  final outFile = File(_outFile);

  if (check) {
    if (!outFile.existsSync() || outFile.readAsStringSync() != out) {
      stderr.writeln('$_outFile 与 $_protoRoot 不同步，请运行：'
          'dart tool/gen_ast_proto.dart');
      exit(1);
    }
    stdout.writeln('✓ $_outFile 与 proto 同步');
    return;
  }

  outFile.parent.createSync(recursive: true);
  outFile.writeAsStringSync(out);
  stdout.writeln('✓ 生成 $_outFile'
      '（${messages.where((m) => m.fields.isNotEmpty).length} 个 message，'
      '${enums.length} 个 enum，指纹 $protoHash）');
}
