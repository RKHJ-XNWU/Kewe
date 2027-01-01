import '../lib/src/doubao_video_ark.dart';

void main() {
  const savedListingCredential = 'saved-listing-key';
  const deleteCredential = 'env-delete-key';

  final primaryEnvironmentCredential = dbArkTosDeleteCredential(
    configuredValue: savedListingCredential,
    environmentValue: deleteCredential,
  );
  if (primaryEnvironmentCredential != deleteCredential) {
    throw StateError('TOS deletion did not prefer the Termux environment key');
  }

  final alternateEnvironmentCredential = dbArkTosDeleteCredential(
    configuredValue: savedListingCredential,
    environmentValue: '',
    alternateEnvironmentValue: 'alternate-delete-key',
  );
  if (alternateEnvironmentCredential != 'alternate-delete-key') {
    throw StateError('TOS deletion ignored the alternate environment key');
  }

  final savedCredentialFallback = dbArkTosDeleteCredential(
    configuredValue: savedListingCredential,
    environmentValue: '',
  );
  if (savedCredentialFallback != savedListingCredential) {
    throw StateError('TOS deletion did not fall back to the saved credential');
  }

  final environmentSessionToken = dbArkTosDeleteCredential(
    configuredValue: 'stale-saved-session-token',
    environmentValue: '',
    preferEnvironment: true,
  );
  if (environmentSessionToken.isNotEmpty) {
    throw StateError('A stale saved session token overrode environment keys');
  }
}
