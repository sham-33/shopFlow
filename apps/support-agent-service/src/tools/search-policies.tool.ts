import { z } from 'zod';
import { MAX_POLICY_PASSAGES, MAX_POLICY_QUERY_CHARS } from '../constants.js';
import type { PolicySearch } from '../policies/policy-search.js';
import type { ToolRisk } from './agent-tool.js';
import { BaseTool } from './base.tool.js';

const inputSchema = z.strictObject({
  query: z
    .string()
    .trim()
    .min(1)
    .max(MAX_POLICY_QUERY_CHARS)
    .describe(
      'What to look for, as a short question in English, whatever language the chat is in.',
    ),
});

/** The retrieval of RAG: finds the policy text that the model then answers from. */
export class SearchPoliciesTool extends BaseTool<typeof inputSchema> {
  public readonly name = 'search_policies';
  public readonly description = [
    "Searches ShopFlow's policy documents: cancellations, refunds, returns, failed payments, ways to pay, the wallet, coupons, prices, order limits, delivery, invoices and privacy.",
    'Use it for any question about rules, such as "how long does a refund take?" or "can I pay by cash?", before you answer.',
    "Do not use it to find out what happened to one of the customer's orders; use list_my_orders or get_order. A question can need both.",
    `It returns the ${MAX_POLICY_PASSAGES} passages closest to the query, best first, with their document, section and page. They may not answer the question: then the policies do not cover it.`,
  ].join(' ');
  public readonly inputSchema = inputSchema;
  public readonly risk: ToolRisk = 'read';

  constructor(private readonly policies: PolicySearch) {
    super();
  }

  protected async execute({ query }: z.output<typeof inputSchema>): Promise<unknown> {
    return { passages: await this.policies.search(query, MAX_POLICY_PASSAGES) };
  }
}
