// Fixed values used across the support-agent-service.

/** Name on every log line. */
export const SERVICE_NAME = 'support-agent-service';

/** Port used when PORT is not set. */
export const DEFAULT_PORT = 3004;

/** Title and description of the Swagger page at /docs. */
export const API_DOCS = {
  title: 'Support Agent Service',
  description: 'An AI agent that answers customers about their ShopFlow orders.',
};

// The model

/** Provider used outside production when AGENT_PROVIDER is not set. */
export const DEFAULT_AGENT_PROVIDER = 'gemini';

/** Claude model used outside production when AGENT_MODEL is not set. */
export const DEFAULT_AGENT_MODEL = 'claude-sonnet-5-5';

/** Gemini model used outside production when AGENT_MODEL is not set. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

/** Thinking effort used outside production when AGENT_EFFORT is not set. Low suits chat. */
export const DEFAULT_AGENT_EFFORT = 'low';

/** Longest one request to the Claude API may take before it is tried again. */
export const LLM_TIMEOUT_MS = 60_000;

/** How often the SDK retries a request that was rate limited, failed (5xx) or lost its connection. */
export const LLM_MAX_RETRIES = 3;

/** Most tokens one model call may write, its thinking included. */
export const MAX_OUTPUT_TOKENS = 4_096;

/** The limit for the one retry after a call was cut off before it was any use. */
export const MAX_OUTPUT_TOKENS_ON_RETRY = 16_000;

/** The system prompt in use: src/prompts/support-agent.<version>.md. */
export const PROMPT_VERSION = 'v2';

// Limits of one run (docs/support-agent-plan.md, section 3.2)

export const MAX_MODEL_CALLS_PER_RUN = 10;

export const MAX_TOOL_CALLS_PER_RUN = 15;

/** Input (cached or not) and output tokens of all the run's model calls together. */
export const MAX_TOKENS_PER_RUN = 60_000;

/** A tool that fails this often in one run is not going to work. */
export const MAX_ERRORS_PER_TOOL = 3;

// Tools

/** Longest one tool call may take. */
export const TOOL_TIMEOUT_MS = 5_000;

/** Wait before a read tool is tried once more, when ShopFlow did not answer. */
export const TOOL_RETRY_DELAY_MS = 500;

/** Most orders list_my_orders shows. */
export const MAX_LISTED_ORDERS = 10;

/** Most order lines get_order shows. */
export const MAX_LISTED_ORDER_ITEMS = 20;

/** Passages search_policies returns. */
export const MAX_POLICY_PASSAGES = 3;

/** Longest search text search_policies takes. */
export const MAX_POLICY_QUERY_CHARS = 300;

// Policy search

/** Open model that turns text into vectors, about 34 MB. It understands English only. */
export const EMBEDDING_MODEL = 'Xenova/bge-small-en-v1.5';

/** What this model expects before a query, but not before a passage. */
export const EMBEDDING_QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';

/** Where the model is kept once downloaded. */
export const LOCAL_MODEL_DIR = 'var/models';

/** Longest passage: the model reads 512 tokens, about 2,000 characters, and ignores the rest. */
export const MAX_PASSAGE_CHARS = 1_200;

// What the harness itself tells the customer, when the model cannot

export const CUSTOMER_MESSAGES = {
  FAILED: "Sorry, something went wrong on our side and I couldn't finish. Please try again.",
  STOPPED:
    "Sorry, I couldn't work this out in a reasonable number of steps. Please try asking in a different way.",
  REFUSED: "Sorry, I can't help with that. I can help with your ShopFlow orders.",
  NO_ANSWER: "Sorry, I don't have an answer to that. Could you ask in a different way?",
  CUT_SHORT: 'My answer was too long and was cut short. Ask me about one part for the rest.',
} as const;
