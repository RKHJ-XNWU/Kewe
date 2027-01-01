import '../lib/src/doubao.dart';
import '../lib/src/doubao_video_ark.dart';
import '../lib/src/db_limits.dart';

void main() {
  final flashModel = dbModelCatalog.where(
    (model) => model.value == 'doubao-seedance-2-6-flash-261215',
  );
  if (flashModel.length != 1 || flashModel.single.cat != 'video') {
    throw StateError('Seedance 2.6 Flash must be in the video model catalog');
  }

  const deepSeek1017 = 'deepseek-v4-1-flash-261017';
  final videoPreprocess = dbArkVideoPreprocessModel(
    configured: 'doubao-seed-2-1-lite-260915',
    hasAudio: true,
    inference: deepSeek1017,
  );
  if (videoPreprocess != deepSeek1017) {
    throw StateError(
      'DeepSeek 1017 must preprocess as itself, got $videoPreprocess',
    );
  }
  if (dbArkVideoDefaultMaxTokens != 81920) {
    throw StateError('DeepSeek video preprocess max tokens must default to 81920');
  }
  if (DbVideoArkConfig().maxVideoTokens != 81920) {
    throw StateError('DbVideoArkConfig must default maxVideoTokens to 81920');
  }
  if (dbCanonicalModelValue('deepseek-v4.1-flash-1017') != deepSeek1017 ||
      dbCanonicalModelValue('deepseek-v4-1-flash-1017') != deepSeek1017) {
    throw StateError('1017 model aliases must canonicalize to 261017');
  }
}
