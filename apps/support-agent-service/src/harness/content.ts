import type {
  AssistantBlock,
  TextBlock,
  ToolResultBlock,
  ToolUseBlock,
} from '../llm/llm-provider.js';

// Reading and writing the content blocks of messages.

export function toolUsesOf(content: readonly AssistantBlock[]): ToolUseBlock[] {
  return content.filter((block): block is ToolUseBlock => block.type === 'tool_use');
}

/** The text of a message, as the customer reads it. */
export function textOf(content: readonly AssistantBlock[]): string {
  return content
    .filter((block): block is TextBlock => block.type === 'text')
    .map(({ text }) => text)
    .join('')
    .trim();
}

export function textBlock(text: string): TextBlock {
  return { type: 'text', text };
}

export function toolResult(toolUseId: string, content: string, isError: boolean): ToolResultBlock {
  return {
    type: 'tool_result',
    tool_use_id: toolUseId,
    content,
    ...(isError && { is_error: true }),
  };
}
