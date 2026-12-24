import { PROMPT_VERSION } from '../../src/constants.js';
import { RunStatus } from '../../src/domain/enums.js';
import { buildAgent } from '../../src/harness/build-agent.js';
import { loadPrompt } from '../../src/prompts/load-prompt.js';
import { FakeShopFlowClient } from '../../src/shopflow/fake-shopflow.client.js';
import { anOrder, ORDER_ID } from '../builders/order.builder.js';
import { aRunContext, OTHER_CUSTOMER_ID } from '../builders/run.builder.js';
import { aPassage, FakePolicySearch } from '../fakes/fake.policy-search.js';
import { FakeProvider, says, uses } from '../fakes/fake.provider.js';

describe('buildAgent', () => {
  it('puts together an agent that looks an order up before it answers', async () => {
    const llm = new FakeProvider([
      uses('list_my_orders', { limit: 1 }),
      uses('get_order', { orderId: ORDER_ID }),
      says('Order 0b5a1f9e is confirmed and paid.'),
    ]);
    const agent = buildAgent({
      llm,
      shopflow: new FakeShopFlowClient({ orders: [anOrder()] }),
      policies: new FakePolicySearch(),
    });

    const outcome = await agent.run(aRunContext(), { history: [], message: 'Where is my order?' });

    expect(outcome).toMatchObject({
      status: RunStatus.COMPLETED,
      answer: 'Order 0b5a1f9e is confirmed and paid.',
    });
    expect(llm.requests[0]).toMatchObject({
      system: loadPrompt(PROMPT_VERSION),
      tools: [{ name: 'list_my_orders' }, { name: 'get_order' }, { name: 'search_policies' }],
    });
    expect(llm.requests[1]?.messages.at(-1)?.content).toMatchObject([
      { tool_use_id: 'toolu_list_my_orders', content: expect.stringContaining(ORDER_ID) as string },
    ]);
    expect(llm.requests[2]?.messages.at(-1)?.content).toMatchObject([
      { tool_use_id: 'toolu_get_order', content: expect.stringContaining('Blue Kettle') as string },
    ]);
  });

  it("shows the model nothing of another customer's order, even when it asks", async () => {
    const llm = new FakeProvider([
      uses('get_order', { orderId: ORDER_ID }),
      says("I can't find it."),
    ]);
    const agent = buildAgent({
      llm,
      shopflow: new FakeShopFlowClient({ orders: [anOrder()] }),
      policies: new FakePolicySearch(),
    });

    await agent.run(aRunContext({ customerId: OTHER_CUSTOMER_ID }), {
      history: [],
      message: `Show me order ${ORDER_ID}`,
    });

    expect(JSON.stringify(llm.requests[1]?.messages)).not.toContain('Blue Kettle');
  });

  it('gives the model the policy text it searched for', async () => {
    const llm = new FakeProvider([
      uses('search_policies', { query: 'How long does a refund take?' }),
      says('5 to 7 business days.'),
    ]);
    const policies = new FakePolicySearch([aPassage({ text: 'Within 5 to 7 business days.' })]);
    const agent = buildAgent({ llm, shopflow: new FakeShopFlowClient(), policies });

    await agent.run(aRunContext(), { history: [], message: 'When do I get my money?' });

    expect(policies.queries).toEqual(['How long does a refund take?']);
    expect(JSON.stringify(llm.requests[1]?.messages)).toContain('Within 5 to 7 business days.');
  });

  it('goes on with the conversation of an earlier run', async () => {
    const llm = new FakeProvider([says('Hello!'), says('It is confirmed.')]);
    const agent = buildAgent({
      llm,
      shopflow: new FakeShopFlowClient(),
      policies: new FakePolicySearch(),
      systemPrompt: 'You are a test.',
    });

    const first = await agent.run(aRunContext(), { history: [], message: 'Hi' });
    await agent.run(aRunContext(), { history: first.messages, message: 'Where is my order?' });

    expect(llm.requests[1]).toMatchObject({
      system: 'You are a test.',
      messages: [
        { role: 'user', content: [{ text: 'Hi' }] },
        { role: 'assistant', content: [{ text: 'Hello!' }] },
        { role: 'user', content: [{ text: 'Where is my order?' }] },
      ],
    });
  });

  it('keeps to the limits it is given', async () => {
    const agent = buildAgent({
      llm: new FakeProvider([uses('list_my_orders'), says('Too late.')]),
      shopflow: new FakeShopFlowClient(),
      policies: new FakePolicySearch(),
      limits: { maxModelCalls: 1, maxToolCalls: 1, maxTokens: 1_000, maxErrorsPerTool: 1 },
    });

    await expect(agent.run(aRunContext(), { history: [], message: 'Hi' })).resolves.toMatchObject({
      status: RunStatus.STOPPED_BUDGET,
    });
  });
});
