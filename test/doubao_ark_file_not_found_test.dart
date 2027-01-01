import 'dart:convert';

import '../lib/src/doubao_video_ark.dart';

void main() {
  const fileId = 'file-20261217134126-229sd';
  const response =
      '{"error":{"code":"ResourceNotFound","message":"The specified resource '
      'file-20261217134126-229sd is not found.","type":"NotFound"}}';

  if (!dbArkIsResourceNotFoundResponse(response, fileId)) {
    throw StateError('Ark ResourceNotFound response was not recognized');
  }
  if (dbArkIsResourceNotFoundResponse(response, 'another-file-id')) {
    throw StateError('An unrelated missing-resource response was accepted');
  }
  if (dbArkIsResourceNotFoundResponse(
      '{"error":{"code":"AuthenticationError","message":"not found"}}',
      fileId)) {
    throw StateError('A non-ResourceNotFound error was accepted');
  }
  if (!dbArkIsResourceNotFoundResponse(jsonEncode(response), fileId)) {
    throw StateError('A double-encoded Ark error response was not recognized');
  }

  final uri = dbArkDerivedUri(
    bucket: 'large-video-understand-000',
    prefix: 'UnderStand_Video',
    fileId: fileId,
  );
  const expected =
      'tos://large-video-understand-000/UnderStand_Video/ark_processed/'
      'file-20261217134126-229sd/';
  if (uri != expected) {
    throw StateError('Unexpected derived TOS URI: $uri');
  }
  final rootUri = dbArkDerivedRootUri(
    bucket: 'large-video-understand-000',
    prefix: 'UnderStand_Video/',
  );
  const expectedRoot =
      'tos://large-video-understand-000/UnderStand_Video/ark_processed/';
  if (rootUri != expectedRoot) {
    throw StateError('Unexpected derived TOS root URI: $rootUri');
  }

  const tosXml = '''
<ListBucketResult>
  <CommonPrefixes><Prefix>UnderStand_Video/ark_processed/file-123abc/</Prefix></CommonPrefixes>
  <CommonPrefixes><Prefix>UnderStand_Video/ark_processed/file-456def/</Prefix></CommonPrefixes>
  <CommonPrefixes><Prefix>UnderStand_Video/ark_processed/file-123abc/nested/</Prefix></CommonPrefixes>
  <CommonPrefixes><Prefix>UnderStand_Video/other/file-789ghi/</Prefix></CommonPrefixes>
</ListBucketResult>
''';
  final folders = dbArkParseTosDerivedFolders(
    tosXml,
    bucket: 'large-video-understand-000',
    prefix: 'UnderStand_Video/',
  );
  if (folders.length != 2 ||
      folders[0]['fileId'] != 'file-123abc' ||
      folders[1]['fileId'] != 'file-456def') {
    throw StateError('TOS file ID folders were not parsed correctly: $folders');
  }
}
