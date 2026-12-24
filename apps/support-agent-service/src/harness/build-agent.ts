import { PROMPT_VERSION } from '../constants.js';
import type { LlmProvider } from '../llm/llm-provider.js';
import type { PolicySearch } from '../policies/policy-search.js';
import { loadPrompt } from '../prompts/load-prompt.js';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { createTools } from '../tools/create-tools.js';
import { ToolRegistry } from '../tools/tool-registry.js';
import { AgentRunner } from './agent-runner.js';
import type { RunLimits } from './stop-conditions.js';

export interface BuildAgentOptions {
  llm: LlmProvider;
  shopflow: ShopFlowClient;
  policies: PolicySearch;
  systemPrompt?: string;
  limits?: RunLimits;
}

/**
 * The agent, put together without Nest. The terminal chat, the evals and the
 * tests use it, so they run the same agent as the service.
 */
export function buildAgent({
  llm,
  shopflow,
  policies,
  systemPrompt = loadPrompt(PROMPT_VERSION),
  limits,
}: BuildAgentOptions): AgentRunner {
  const tools = new ToolRegistry(createTools({ shopflow, policies }));
  return new AgentRunner({ llm, tools, systemPrompt, limits });
}
