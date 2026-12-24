import { z } from 'zod';
import { FakeShopFlowClient } from '../../src/shopflow/fake-shopflow.client.js';
import type { AgentTool } from '../../src/tools/agent-tool.js';
import { createTools } from '../../src/tools/create-tools.js';
import { ToolRegistry } from '../../src/tools/tool-registry.js';
import { aRunContext } from '../builders/run.builder.js';
import { FakePolicySearch } from '../fakes/fake.policy-search.js';
import { stubTool } from '../fakes/stub.tool.js';

describe('ToolRegistry', () => {
  it('describes the tools to the model, in the order given', () => {
    const registry = new ToolRegistry([
      stubTool({ name: 'zebra' }),
      { ...stubTool({ name: 'ant' }), inputSchema: z.strictObject({ id: z.string() }) },
    ]);

    expect(registry.definitions).toEqual([
      {
        name: 'zebra',
        description: 'The zebra tool.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      },
      {
        name: 'ant',
        description: 'The ant tool.',
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
          additionalProperties: false,
        },
      },
    ]);
  });

  it('refuses two tools with one name', () => {
    expect(() => new ToolRegistry([stubTool({ name: 'a' }), stubTool({ name: 'a' })])).toThrow(
      'same name',
    );
  });

  it('runs a tool by its name', async () => {
    const run = vi.fn<AgentTool['run']>().mockResolvedValue({ content: 'done', isError: false });
    const registry = new ToolRegistry([stubTool({ name: 'other' }), stubTool({ name: 'a', run })]);
    const ctx = aRunContext();

    await expect(registry.run('a', { id: 1 }, ctx)).resolves.toEqual({
      content: 'done',
      isError: false,
    });
    expect(run).toHaveBeenCalledExactlyOnceWith({ id: 1 }, ctx);
  });

  it('names the tools there are when asked for another', async () => {
    const registry = new ToolRegistry([stubTool({ name: 'a' }), stubTool({ name: 'b' })]);

    await expect(registry.run('c', {}, aRunContext())).resolves.toEqual({
      content: 'There is no tool "c". The tools are: a, b.',
      isError: true,
    });
  });
});

describe("the agent's tools", () => {
  const tools = createTools({
    shopflow: new FakeShopFlowClient(),
    policies: new FakePolicySearch(),
  });
  const { definitions } = new ToolRegistry(tools);

  // A changed definition breaks every cached prompt and can change how the
  // agent behaves. When you mean it, update the snapshot (npx vitest -u).
  it('are described to the model like this', () => {
    expect(definitions).toMatchSnapshot();
  });

  it.each(definitions)('$name never takes a customer ID', ({ inputSchema }) => {
    expect(JSON.stringify(inputSchema)).not.toMatch(/customer/i);
  });

  it.each(definitions)('$name has a name and a schema that the API accepts', (definition) => {
    expect(definition.name).toMatch(/^[a-z]+(_[a-z]+)*$/);
    expect(definition.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
    // Not allowed in a strict tool's schema.
    expect(JSON.stringify(definition.inputSchema)).not.toMatch(
      /"(minimum|maximum|minLength|maxLength|pattern|multipleOf|minItems|maxItems|\$schema)"/,
    );
  });
});
