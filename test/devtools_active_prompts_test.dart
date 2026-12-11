import 'dart:io';

import '../lib/src/devtools.dart';
import '../lib/src/globals.dart';

void _expect(bool condition, String message) {
  if (!condition) throw StateError(message);
}

Future<void> main() async {
  final temp = Directory.systemTemp.createTempSync('kewe-devtools-state-');
  try {
    final firstUserDir = '${temp.path}/users/first';
    await runWithUserScope('first', firstUserDir, () async {
      final prompts = [
        DsInjectPrompt(
          id: 'prompt-one',
          title: 'First',
          content: 'Hello',
          createdAt: '2026-12-11T00:00:00Z',
        ),
        DsInjectPrompt(
          id: 'prompt-two',
          title: 'Second',
          content: 'World',
          createdAt: '2026-12-11T00:00:01Z',
        ),
      ];
      _expect(saveDsInjectPrompts(prompts), 'could not save prompt fixtures');
      _expect(
        saveDsActiveInjectPromptIds(['prompt-two', 'missing', 'prompt-two']),
        'could not save active prompt IDs',
      );
      _expect(
        readDsActiveInjectPromptIds().join(',') == 'prompt-two',
        'active prompt IDs were not deduplicated and validated',
      );

      _expect(saveDsActiveInjectPromptIds([]), 'could not clear active IDs');
      _expect(
        File(dsActiveInjectPromptsFile).existsSync() &&
            readDsActiveInjectPromptIds().isEmpty,
        'cleared state was not persisted as an initialized empty selection',
      );
    });

    await runWithUserScope('second', '${temp.path}/users/second', () async {
      _expect(
        readDsActiveInjectPromptIds().isEmpty,
        'active prompt state leaked between user accounts',
      );
    });
  } finally {
    temp.deleteSync(recursive: true);
  }
  print('devtools active prompt tests passed');
}
