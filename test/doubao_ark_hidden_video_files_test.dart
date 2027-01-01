import '../lib/src/doubao_video_ark.dart';

void main() {
  const hiddenIds = <String>[
    'file-20261215095040-pf2pz',
    'file-20261215091801-wsqr9',
    'file-20261215091444-x946p',
    'file-20261215091131-k6nrw',
    'file-20261215090857-5hk7m',
    'file-20261215085523-hfp2v',
  ];

  for (final fileId in hiddenIds) {
    if (!dbArkIsHiddenVideoFileId(fileId)) {
      throw StateError('Requested file ID was not hidden: $fileId');
    }
  }
  if (dbArkIsHiddenVideoFileId('file-20261215095040-pf2p')) {
    throw StateError('A partial file ID was incorrectly hidden');
  }
  if (dbArkIsHiddenVideoFileId('file-20261215095040-pf2pz-extra')) {
    throw StateError('A suffixed file ID was incorrectly hidden');
  }
}
