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

  const namespacedTosXml = '''
<tos:ListBucketResult xmlns:tos="https://tos.example">
  <tos:CommonPrefixes>
    <tos:Prefix>UnderStand_Video/ark_processed/file-ns123/</tos:Prefix>
  </tos:CommonPrefixes>
</tos:ListBucketResult>
''';
  final namespacedFolders = dbArkParseTosDerivedFolders(
    namespacedTosXml,
    bucket: 'large-video-understand-000',
    prefix: 'UnderStand_Video/',
  );
  if (namespacedFolders.length != 1 ||
      namespacedFolders.single['fileId'] != 'file-ns123') {
    throw StateError(
      'Namespaced TOS listing was not parsed correctly: $namespacedFolders',
    );
  }

  const tosJson = '''
{
  "Name": "large-video-understand-000",
  "Prefix": "UnderStand_Video/ark_processed/",
  "KeyCount": 2,
  "MaxKeys": 1000,
  "IsTruncated": false,
  "Delimiter": "/",
  "CommonPrefixes": [
    {"Prefix": "UnderStand_Video/ark_processed/file-json123/"},
    {"Prefix": "UnderStand_Video/ark_processed/file-json456/"},
    {"Prefix": "UnderStand_Video/ark_processed/file-json123/nested/"}
  ]
}
''';
  final jsonFolders = dbArkParseTosDerivedFolders(
    tosJson,
    bucket: 'large-video-understand-000',
    prefix: 'UnderStand_Video/',
  );
  if (jsonFolders.length != 2 ||
      jsonFolders[0]['fileId'] != 'file-json123' ||
      jsonFolders[1]['fileId'] != 'file-json456') {
    throw StateError(
      'JSON TOS file ID folders were not parsed correctly: $jsonFolders',
    );
  }

  try {
    dbArkParseTosDerivedFolders(
      'null',
      bucket: 'large-video-understand-000',
      prefix: 'UnderStand_Video/',
    );
    throw StateError('Invalid TOS listing response was accepted');
  } on DbVideoArkException catch (e) {
    if (!e.message.contains('null')) {
      throw StateError('TOS format error omitted the response: ${e.message}');
    }
  }

  final signedHeaders = dbArkTosSignHeaders(
    accessKey: 'AKIAIOSFODNN7EXAMPLE',
    secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    region: 'cn-north-1',
    uri: Uri.parse('https://test.tos.com:8080/test.txt'),
    canonicalQuery: '',
    now: DateTime.utc(2021, 7, 21, 10, 44, 54),
  );
  const expectedAuthorization =
      'TOS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/'
      '20210721/cn-north-1/tos/request,'
      'SignedHeaders=host;x-tos-date,'
      'Signature=3453b54ecfc50e6ed3fc15cbdb82f8a18d644063302080fb18ee10daa4f1a23f';
  if (signedHeaders['Authorization'] != expectedAuthorization) {
    throw StateError(
      'TOS signer did not match the official SDK vector: '
      '${signedHeaders['Authorization']}',
    );
  }
  final signedDeleteHeaders = dbArkTosSignHeaders(
    accessKey: 'delete-test-ak',
    secretKey: 'delete-test-secret',
    region: 'cn-north-1',
    uri: Uri.parse('https://test.tos.com:8080/test.txt'),
    canonicalQuery: '',
    now: DateTime.utc(2021, 7, 21, 10, 44, 54),
    method: 'DELETE',
  );
  if (signedDeleteHeaders['Authorization'] == signedHeaders['Authorization']) {
    throw StateError('TOS DELETE request was signed as GET');
  }

  const expectedQuery =
      'continuation-token=abc%2Fdef&delimiter=%2F&list-type=2&'
      'prefix=UnderStand_Video%2Fark_processed%2F';
  final canonicalQuery = dbArkTosCanonicalQuery(const <String, String>{
    'prefix': 'UnderStand_Video/ark_processed/',
    'list-type': '2',
    'delimiter': '/',
    'continuation-token': 'abc/def',
  });
  if (canonicalQuery != expectedQuery) {
    throw StateError('Unexpected canonical TOS query: $canonicalQuery');
  }

  final temporarySignedHeaders = dbArkTosSignHeaders(
    accessKey: 'temporary-ak',
    secretKey: 'temporary-sk',
    region: 'cn-beijing',
    uri: Uri.parse('https://bucket.tos-cn-beijing.volces.com/'),
    canonicalQuery: expectedQuery,
    now: DateTime.utc(2027, 1, 1, 4, 0),
    sessionToken: 'temporary-session-token',
  );
  if (temporarySignedHeaders['X-Tos-Security-Token'] !=
          'temporary-session-token' ||
      !temporarySignedHeaders['Authorization']!
          .contains('SignedHeaders=host;x-tos-date;x-tos-security-token,')) {
    throw StateError('TOS session token was not included in the signature');
  }

  final tosError = dbArkTosErrorDetail(
    '<Error><Code>AccessDenied</Code><Message>ListBucket denied</Message>'
    '</Error>',
    const <String, String>{'x-tos-request-id': 'req-test-123'},
  );
  if (tosError != 'AccessDenied；ListBucket denied；RequestId=req-test-123') {
    throw StateError('TOS XML error details were not surfaced: $tosError');
  }
  final tosJsonError = dbArkTosErrorDetail(
    jsonEncode(<String, dynamic>{
      'Code': 'SignatureDoesNotMatch',
      'Message': 'The signature is invalid',
    }),
    const <String, String>{},
  );
  if (tosJsonError != 'SignatureDoesNotMatch；The signature is invalid') {
    throw StateError('TOS JSON error details were not surfaced: $tosJsonError');
  }

}
