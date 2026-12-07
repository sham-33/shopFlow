import type { RunContext } from '../harness/run-context.js';
import type { ToolDefinition } from '../llm/llm-provider.js';
import type { AgentTool, ToolOutcome } from './agent-tool.js';
import { toInputJsonSchema } from './input-schema.js';

/** The tools the model may use. */
export class ToolRegistry {
  /**
   * What the model is told, always in the same order: a conversation's tools
   * must not change, and the prompt cache only matches identical bytes.
   */
  public readonly definitions: readonly ToolDefinition[];

  private readonly byName: ReadonlyMap<string, AgentTool>;

  constructor(tools: readonly AgentTool[]) {
    this.byName = new Map(tools.map((tool) => [tool.name, tool]));
    if (this.byName.size < tools.length) {
      throw new Error(`Two tools have the same name: ${tools.map(({ name }) => name).join(', ')}`);
    }
    this.definitions = tools.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema: toInputJsonSchema(inputSchema),
    }));
  }

  public find(name: string): AgentTool | undefined {
    return this.byName.get(name);
  }

  public async run(name: string, input: unknown, ctx: RunContext): Promise<ToolOutcome> {
    const tool = this.find(name);
    if (!tool) {
      const names = [...this.byName.keys()].join(', ');
      return { content: `There is no tool "${name}". The tools are: ${names}.`, isError: true };
    }
    return tool.run(input, ctx);
  }
}
