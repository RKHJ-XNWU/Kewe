import '../lib/src/chat_send.dart';
import '../lib/src/deepseek_api.dart';
import '../lib/src/sessions.dart';

void main() {
  final basePrompt = dsToolSystemPromptFor('ja');
  if (basePrompt != DS_TOOL_AGENT_SYSTEM_PROMPT) {
    throw StateError('Tool mode must always use the DeepSeek system prompt');
  }
  if (!dsToolSystemPromptFor('ja', intentRule: 'intent')
      .endsWith('\n\nintent')) {
    throw StateError('Tool-mode intent rules must remain appended');
  }

  if (dsToolMaxIterationsFor(0) != DS_TOOL_MAX_ITERATIONS) {
    throw StateError('Tool mode must use the DeepSeek iteration limit');
  }
  if (dsToolMaxIterationsFor(DS_TOOL_MAX_ITERATIONS + 1) !=
      DS_TOOL_MAX_ITERATIONS + 1) {
    throw StateError('An explicit larger iteration limit must be preserved');
  }

  dsToolSchemaProvider = () => [
        {
          'type': 'function',
          'function': {'name': 'web_search'},
        },
        {
          'type': 'function',
          'function': {'name': 'device_status'},
        },
      ];
  final allTools = dsResolveTools();
  final noSearchTools = dsResolveTools(allowSearchTools: false);
  if (allTools.length != 2 || noSearchTools.length != 1) {
    throw StateError('Tool mode must resolve the shared schema and search gate');
  }
  final onlyTool = noSearchTools.single['function'] as Map;
  if (onlyTool['name'] != 'device_status') {
    throw StateError('Disabling search must preserve other shared tools');
  }
}
