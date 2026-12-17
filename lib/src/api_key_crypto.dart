// ============================================================
// api_key_crypto.dart —— 配置里 API Key 字段的静态加密（AES-256-GCM）
//
// 落盘格式（三段，':' 分隔）：
//   base64(iv) : base64(ciphertext) : base64(tag)
//   · iv  = 12 字节随机数（每条密文重新生成，绝不复用）
//   · tag = 16 字节 GCM 认证标签，解密时强制校验
//   · 只用 AES-256-GCM（ECB / CBC / CFB / OFB 一律不用）
//
// 主密钥（APP_AES_MASTER_KEY）：
//   · 只从环境变量读，约定 Base64 编码，解码后必须正好 32 字节；
//   · 环境变量缺失 → 在内存中随机生成一把，只记一次日志，绝不写文件；
//   · 编码非法或长度不对 → 直接抛异常，绝不静默降级成明文。
//
// 迁移策略（旧明文自动迁移）：
//   · 读路径：命中三段密文 → 解密（不写文件）；
//             未命中 → 旧明文 → 立即加密并写回磁盘（无 UI 提示）；
//   · 已经是密文的配置读取时不写盘；
//   · 写路径：保存配置时把明文加密成密文；
//   · 解密 / 加密 / 写回失败：保留原值（fail_keep_origin），不丢用户数据。
// ============================================================

import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'aes_gcm.dart';
import 'globals.dart';

/// 主密钥环境变量名（Base64，解码后 32 字节）。
const String kAesMasterKeyEnvVar = 'APP_AES_MASTER_KEY';

/// 密文三段分隔符。
const String kAesGcmPayloadSep = ':';

/// 随机数（IV）长度：12 字节。
const int kAesGcmIvLength = 12;

/// GCM 认证标签长度：16 字节。
const int kAesGcmTagLength = 16;

/// 主密钥长度：32 字节（AES-256）。
const int kAesMasterKeyLength = 32;

/// 三段 Base64：base64(iv):base64(ciphertext):base64(tag)
final RegExp aesGcmPayloadPattern =
    RegExp(r'^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$');

/// 迁移分支判定（detect_regex）：值是否「长得像」三段密文。
/// 命中 → 密文分支（解密）；未命中 → 旧明文分支（读时自动迁移加密）。
bool matchesAesGcmPayloadShape(String value) {
  final s = value.trim();
  if (s.isEmpty) return false;
  return aesGcmPayloadPattern.hasMatch(s);
}

/// 加密层专用异常：结构错用 FormatException，认证失败用本异常。
class CryptoException implements Exception {
  final String message;
  const CryptoException(this.message);
  @override
  String toString() => 'CryptoException: $message';
}

// ------------------------------------------------------------
// 主密钥
// ------------------------------------------------------------
List<int>? _aesMasterKeyCache;
bool _aesMasterKeyGeneratedLogged = false;

Uint8List _aesRandomBytes(int n) {
  final rnd = math.Random.secure();
  final out = Uint8List(n);
  for (var i = 0; i < n; i++) {
    out[i] = rnd.nextInt(256);
  }
  return out;
}

List<int> _resolveAesMasterKey() {
  final cached = _aesMasterKeyCache;
  if (cached != null) return cached;

  final raw = getEnv(kAesMasterKeyEnvVar);
  if (raw != null && raw.trim().isNotEmpty) {
    List<int> decoded;
    try {
      decoded = base64.decode(raw.trim());
    } catch (e) {
      throw Exception('$kAesMasterKeyEnvVar 不是合法的 Base64: $e');
    }
    if (decoded.length != kAesMasterKeyLength) {
      throw Exception('$kAesMasterKeyEnvVar 解码后必须正好 '
          '$kAesMasterKeyLength 字节，实际 ${decoded.length} 字节');
    }
    _aesMasterKeyCache = decoded;
    return decoded;
  }

  // 环境变量缺失：内存里随机生成，只记一次日志，不落盘。
  final key = _aesRandomBytes(kAesMasterKeyLength);
  _aesMasterKeyCache = key;
  if (!_aesMasterKeyGeneratedLogged) {
    _aesMasterKeyGeneratedLogged = true;
    logp('🔑 未设置 $kAesMasterKeyEnvVar：已在内存中生成 AES-256 主密钥（不写文件，重启后失效）');
  }
  return key;
}

/// 取 AES-256 主密钥（32 字节）。首次调用会解析环境变量，缺失则生成临时密钥。
Future<List<int>> getAes256MasterKey() async => _resolveAesMasterKey();

// ------------------------------------------------------------
// AES-256-GCM：base64(iv):base64(ciphertext):base64(tag)
// ------------------------------------------------------------
String aes256GcmEncrypt(String plainText, List<int> masterKey32) {
  if (masterKey32.length != kAesMasterKeyLength) {
    throw ArgumentError(
        'AES-256-GCM 需要 $kAesMasterKeyLength 字节密钥（实际 ${masterKey32.length}）');
  }
  final iv = _aesRandomBytes(kAesGcmIvLength);
  final sealed = AesGcm(masterKey32).encrypt(iv, utf8.encode(plainText));
  final cut = sealed.length - kAesGcmTagLength;
  final cipher = sealed.sublist(0, cut);
  final tag = sealed.sublist(cut);
  return '${base64.encode(iv)}$kAesGcmPayloadSep'
      '${base64.encode(cipher)}$kAesGcmPayloadSep'
      '${base64.encode(tag)}';
}

String aes256GcmDecrypt(String encryptedPayload, List<int> masterKey32) {
  if (masterKey32.length != kAesMasterKeyLength) {
    throw ArgumentError(
        'AES-256-GCM 需要 $kAesMasterKeyLength 字节密钥（实际 ${masterKey32.length}）');
  }
  final parts = encryptedPayload.trim().split(kAesGcmPayloadSep);
  if (parts.length != 3) {
    throw const FormatException(
        '密文必须是 base64(iv):base64(ciphertext):base64(tag) 三段');
  }
  List<int> iv;
  List<int> cipher;
  List<int> tag;
  try {
    iv = base64.decode(parts[0]);
  } catch (e) {
    throw FormatException('密文 IV 的 Base64 解码失败: $e');
  }
  try {
    cipher = base64.decode(parts[1]);
  } catch (e) {
    throw FormatException('密文体部的 Base64 解码失败: $e');
  }
  try {
    tag = base64.decode(parts[2]);
  } catch (e) {
    throw FormatException('密文标签的 Base64 解码失败: $e');
  }
  if (iv.length != kAesGcmIvLength) {
    throw FormatException('IV 必须是 $kAesGcmIvLength 字节（实际 ${iv.length}）');
  }
  if (tag.length != kAesGcmTagLength) {
    throw FormatException(
        'GCM 认证标签必须是 $kAesGcmTagLength 字节（实际 ${tag.length}）');
  }
  Uint8List plain;
  try {
    plain = AesGcm(masterKey32).decrypt(iv, <int>[...cipher, ...tag]);
  } on FormatException catch (e) {
    throw CryptoException('GCM 认证标签校验失败: ${e.message}');
  }
  try {
    return utf8.decode(plain);
  } on FormatException catch (e) {
    throw FormatException('解密结果不是合法 UTF-8: $e');
  }
}

bool isAesGcmEncryptedPayload(String value) {
  final s = value.trim();
  if (s.isEmpty) return false;
  if (!aesGcmPayloadPattern.hasMatch(s)) return false;
  final parts = s.split(kAesGcmPayloadSep);
  if (parts.length != 3) return false;
  try {
    final iv = base64.decode(parts[0]);
    final cipher = base64.decode(parts[1]);
    final tag = base64.decode(parts[2]);
    return iv.length == kAesGcmIvLength &&
        tag.length == kAesGcmTagLength &&
        cipher.isNotEmpty;
  } catch (_) {
    return false;
  }
}

// ------------------------------------------------------------
// 敏感值脱敏 / 读写值转换
// ------------------------------------------------------------
/// 脱敏：只保留首 4 位与尾 4 位，中间打码（日志里绝不出现完整密钥）。
String maskSecretValue(String value) {
  final s = value.trim();
  if (s.isEmpty) return '';
  if (s.length <= 8) return '••••••••';
  return '${s.substring(0, 4)}••••${s.substring(s.length - 4)}';
}

/// 读路径：密文 → 明文。不是密文原样返回；解密失败也原样返回。
String decryptApiKeyValue(String stored) {
  if (!matchesAesGcmPayloadShape(stored)) return stored;
  try {
    return aes256GcmDecrypt(stored, _resolveAesMasterKey());
  } catch (e) {
    logp('⚠️ API Key 解密失败，保留原值 ${maskSecretValue(stored)}: $e');
    return stored;
  }
}

/// 写路径：明文 → 密文。空串、已是密文的值原样返回；加密失败也原样返回。
String encryptApiKeyValue(String plain) {
  if (plain.trim().isEmpty) return plain;
  if (matchesAesGcmPayloadShape(plain)) return plain;
  try {
    return aes256GcmEncrypt(plain, _resolveAesMasterKey());
  } catch (e) {
    logp('⚠️ API Key 加密失败，按原值写入 ${maskSecretValue(plain)}: $e');
    return plain;
  }
}

// ------------------------------------------------------------
// 读路径自动迁移：旧明文 → 密文
// ------------------------------------------------------------
/// 把 [map] 里 [fields] 列出的字段从旧明文原地加密成三段密文。
///
///  · 空白值不动；
///  · 命中三段形状（已经是密文）不动 —— 读已加密配置不产生写入；
///  · 加密失败按 fail_keep_origin 保留原值；
///  · 返回 true 表示至少一个字段从明文变成了密文，调用方需写回磁盘。
bool migrateLegacySecretsInPlace(
    Map<String, dynamic> map, List<String> fields) {
  var changed = false;
  for (final field in fields) {
    final v = map[field];
    if (v is! String) continue;
    final s = v.trim();
    if (s.isEmpty) continue;
    if (matchesAesGcmPayloadShape(s)) continue;
    try {
      map[field] = aes256GcmEncrypt(s, _resolveAesMasterKey());
      changed = true;
    } catch (e) {
      logp('⚠️ 旧明文密钥迁移失败，保留原值 ${maskSecretValue(s)}: $e');
    }
  }
  return changed;
}

// ------------------------------------------------------------
// 配置落盘：临时文件 → 原子替换 → 回读校验（不生成 .bak 备份）
// ------------------------------------------------------------
bool writeConfigFileSafely(String path, String content) {
  final tmp = File('$path.tmp');
  final target = File(path);
  String? original;
  var hadOriginal = false;
  try {
    if (target.existsSync()) {
      original = target.readAsStringSync(); // 原内容只留在内存，失败时用于回滚
      hadOriginal = true;
    }
    tmp.writeAsStringSync(content, flush: true); // ① 写临时文件
    try {
      Process.runSync('chmod', ['600', tmp.path]);
    } catch (_) {}
    try {
      tmp.renameSync(path); // ② 原子替换
    } on FileSystemException {
      if (target.existsSync()) target.deleteSync();
      tmp.renameSync(path);
    }
    final back = target.readAsStringSync(); // ③ 回读校验
    if (back != content) {
      throw StateError('回读内容与写入内容不一致');
    }
    return true;
  } catch (e) {
    // 任何一步失败：用内存里的原内容回滚，临时文件不残留，不生成 .bak
    try {
      if (tmp.existsSync()) tmp.deleteSync();
      if (hadOriginal) {
        tmp.writeAsStringSync(original!, flush: true);
        try {
          Process.runSync('chmod', ['600', tmp.path]);
        } catch (_) {}
        tmp.renameSync(path);
      } else if (target.existsSync()) {
        target.deleteSync(); // 原文件不存在：删除失败留下的半成品
      }
    } catch (_) {}
    logp('❌ 配置文件写入失败（已回滚原文件）$path: $e');
    return false;
  }
}
