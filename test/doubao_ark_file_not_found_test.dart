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
}
