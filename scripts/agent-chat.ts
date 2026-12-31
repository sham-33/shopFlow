/**
 * Chat with the support agent in the terminal (docs/support-agent-plan.md,
 * week 1). It uses the real model API and a ShopFlow in memory with a few
 * orders. Policy questions are answered from the PDFs in
 * src/policies/documents; the first start downloads the search model (34 MB).
 *
 *   1. Put GEMINI_API_KEY=... in .env (or AGENT_PROVIDER=anthropic and
 *      ANTHROPIC_API_KEY=...)
 *   2. npm run agent:chat
 *
 * Leave with "exit" or Ctrl-D. Ctrl-C stops the answer.
 */
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { styleText } from 'node:util';
import {
  type AgentConfig,
  readAgentConfig,
} from '../apps/support-agent-service/src/config/agent.config.js';
import {
  CancelReason,
  OrderStatus,
  PaymentMethod,
} from '../apps/support-agent-service/src/domain/enums.js';
import { buildAgent } from '../apps/support-agent-service/src/harness/build-agent.js';
import type { RunEvent } from '../apps/support-agent-service/src/harness/run-events.js';
import { createLlmProvider } from '../apps/support-agent-service/src/llm/create-provider.js';
import type { AgentMessage } from '../apps/support-agent-service/src/llm/llm-provider.js';
import { LocalEmbedder } from '../apps/support-agent-service/src/policies/local-embedder.js';
import { readPolicies } from '../apps/support-agent-service/src/policies/read-policies.js';
import { VectorPolicySearch } from '../apps/support-agent-service/src/policies/vector-policy-search.js';
import { FakeShopFlowClient } from '../apps/support-agent-service/src/shopflow/fake-shopflow.client.js';
import type {
  OrderDetails,
  OrderLine,
} from '../apps/support-agent-service/src/shopflow/shopflow-client.js';

const CUSTOMER_ID = randomUUID();
const PROMPT = styleText('bold', 'you   > ');

function line(name: string, quantity: number, unitPrice: number): OrderLine {
  return {
    productId: randomUUID(),
    sku: name.toUpperCase().replaceAll(' ', '-'),
    name,
    quantity,
    unitPrice,
    lineTotal: quantity * unitPrice,
  };
}

/** An order of so many hours ago. Whole-rupee prices, so plain sums are exact. */
function order(hoursAgo: number, items: OrderLine[], rest: Partial<OrderDetails>): OrderDetails {
  const placedAt = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
  const total = items.reduce((sum, { lineTotal }) => sum + lineTotal, 0);
  return {
    id: randomUUID(),
    customerId: CUSTOMER_ID,
    status: OrderStatus.CONFIRMED,
    subtotal: total,
    discount: 0,
    total,
    currency: 'INR',
    paymentMethod: PaymentMethod.WALLET,
    couponCode: null,
    cancelReason: null,
    createdAt: placedAt,
    updatedAt: placedAt,
    items,
    ...rest,
  };
}

const ORDERS = [
  order(1, [line('Blue Kettle', 1, 2499)], { status: OrderStatus.AWAITING_PAYMENT }),
  order(26, [line('Red T-shirt', 2, 499), line('Coffee Mug', 4, 250)], {}),
  order(75, [line('Desk Lamp', 1, 1299)], {
    status: OrderStatus.CANCELLED,
    cancelReason: CancelReason.PAYMENT_FAILED,
    paymentMethod: PaymentMethod.UPI,
  }),
];
/** For trying to see what the agent must not show. */
const SOMEONE_ELSES = order(5, [line('Gold Watch', 1, 89999)], { customerId: randomUUID() });

function show(event: RunEvent): void {
  switch (event.type) {
    case 'text_delta':
      process.stdout.write(event.text);
      break;
    case 'text_discarded':
      process.stdout.write(styleText('dim', ' [taken back] '));
      break;
    case 'tool_started':
      process.stdout.write(styleText('dim', `[${event.tool}] `));
      break;
    case 'tool_finished':
      if (event.isError) {
        process.stdout.write(styleText('dim', `[${event.tool} failed] `));
      }
      break;
    default:
  }
}

async function chat(config: AgentConfig): Promise<void> {
  console.log('Reading the policies...');
  const passages = await readPolicies();
  const agent = buildAgent({
    llm: createLlmProvider(config),
    shopflow: new FakeShopFlowClient({ orders: [...ORDERS, SOMEONE_ELSES] }),
    policies: await VectorPolicySearch.create(await LocalEmbedder.load(), passages),
  });

  console.log(`Chatting with ${config.model} (effort: ${config.effort}). Your orders:`);
  for (const { id, status, total, items } of ORDERS) {
    console.log(`  ${id}  ${status}  ₹${total}  ${items.map(({ name }) => name).join(', ')}`);
  }
  console.log(`Someone else's order, which the agent must not show you:\n  ${SOMEONE_ELSES.id}\n`);

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const conversationId = randomUUID();
  let history: AgentMessage[] = [];
  let answering: AbortController | null = null;
  // Ctrl-D, or the end of piped input, can come while the agent is answering.
  let closed = false;
  terminal.on('close', () => (closed = true));
  const prompt = (): void => {
    if (!closed) {
      terminal.prompt();
    }
  };
  terminal.on('SIGINT', () => {
    if (answering) {
      answering.abort(new Error('stopped with Ctrl-C'));
    } else {
      terminal.close();
    }
  });

  terminal.setPrompt(PROMPT);
  prompt();
  for await (const input of terminal) {
    const message = input.trim();
    if (message === 'exit') {
      break;
    }
    if (message !== '') {
      answering = new AbortController();
      const runId = randomUUID();
      process.stdout.write(styleText(['bold', 'cyan'], 'agent > '));
      const { status, messages, flags, modelCalls, toolCalls, usage } = await agent.run(
        {
          runId,
          conversationId,
          customerId: CUSTOMER_ID,
          correlationId: runId,
          signal: answering.signal,
        },
        { history, message, onEvent: show },
      );
      answering = null;
      history = [...history, ...messages];
      const tokensIn = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
      const summary = [
        status,
        ...flags,
        `${modelCalls} model calls`,
        `${toolCalls} tool calls`,
        `${tokensIn} tokens in`,
        `${usage.outputTokens} out`,
      ].join(' · ');
      console.log(`\n${styleText('dim', summary)}\n`);
    }
    prompt();
  }
  terminal.close();
}

/** The config, or null after saying what is wrong with it. */
function readConfig(): AgentConfig | null {
  try {
    return readAgentConfig();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    console.error('The agent is configured in .env: see .env.example.');
    return null;
  }
}

const config = readConfig();
if (config) {
  await chat(config);
} else {
  process.exitCode = 1;
}
