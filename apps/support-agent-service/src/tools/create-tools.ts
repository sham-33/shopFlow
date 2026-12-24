import type { PolicySearch } from '../policies/policy-search.js';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import type { AgentTool } from './agent-tool.js';
import { GetOrderTool } from './get-order.tool.js';
import { ListMyOrdersTool } from './list-my-orders.tool.js';
import { SearchPoliciesTool } from './search-policies.tool.js';

export interface ToolDependencies {
  shopflow: ShopFlowClient;
  policies: PolicySearch;
}

/** Every tool the agent has. A new tool is a new class and a line at the end of this list. */
export function createTools({ shopflow, policies }: ToolDependencies): AgentTool[] {
  return [
    new ListMyOrdersTool(shopflow),
    new GetOrderTool(shopflow),
    new SearchPoliciesTool(policies),
  ];
}
