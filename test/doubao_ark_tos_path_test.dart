import '../lib/src/doubao_video_ark.dart';

void main() {
  final normalized = dbArkNormalizeTosPrefix('  Videos/Ark  ');
  if (normalized != 'Videos/Ark/') {
    throw StateError('TOS object prefix was not normalized: $normalized');
  }
  if (dbArkNormalizeTosPrefix('') != 'UnderStand_Video/') {
    throw StateError('Empty TOS prefix did not retain the default directory');
  }

  const expectedRoot = 'tos://example-bucket/Videos/Ark/ark_processed/';
  final root = dbArkDerivedRootUri(
    bucket: 'example-bucket',
    prefix: normalized,
  );
  if (root != expectedRoot) {
    throw StateError('Unexpected configurable TOS derived root: $root');
  }

  for (final invalid in <String>[
    '/absolute/path',
    'Videos/../other',
    'Videos/./other',
    'Videos\\other',
  ]) {
    try {
      dbArkNormalizeTosPrefix(invalid);
      throw StateError('Unsafe TOS prefix was accepted: $invalid');
    } on DbVideoArkException {
      // Expected: unsafe object-key prefixes must be rejected.
    }
  }
}
