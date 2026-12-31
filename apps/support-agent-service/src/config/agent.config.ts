import { readEnv } from '@app/common';
import {
  DEFAULT_AGENT_EFFORT,
  DEFAULT_AGENT_MODEL,
  DEFAULT_AGENT_PROVIDER,
  DEFAULT_GEMINI_MODEL,
} from '../constants.js';

/** Injection token for the AgentConfig. */
export const AGENT_CONFIG = Symbol('AGENT_CONFIG');

/** Which API the agent talks to. */
export const AGENT_PROVIDERS = ['anthropic', 'gemini'] as const;
export type AgentProviderName = (typeof AGENT_PROVIDERS)[number];

/** How much the model thinks before it answers, from least to most. */
export const AGENT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AgentEffort = (typeof AGENT_EFFORTS)[number];

export interface AgentConfig {
  /** Which API answers. */
  provider: AgentProviderName;
  /** The key for that API. A secret: never log it. */
  apiKey: string;
  /** The model that runs the agent. Config, so evals can compare models. */
  model: string;
  effort: AgentEffort;
}

/**
 * AGENT_PROVIDER, the matching API key, AGENT_MODEL and AGENT_EFFORT (with
 * defaults outside production). Throws when one is missing or invalid, so the
 * service stops at start rather than at a customer's first message.
 */
export function readAgentConfig(): AgentConfig {
  const provider = readProvider();
  return {
    provider,
    apiKey: readEnv(provider === 'gemini' ? 'GEMINI_API_KEY' : 'ANTHROPIC_API_KEY'),
    model: readEnv('AGENT_MODEL', {
      devDefault: provider === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_AGENT_MODEL,
    }),
    effort: readEffort(),
  };
}

function readProvider(): AgentProviderName {
  const value = readEnv('AGENT_PROVIDER', { devDefault: DEFAULT_AGENT_PROVIDER });
  const provider = AGENT_PROVIDERS.find((known) => known === value);
  if (!provider) {
    throw new Error(`AGENT_PROVIDER must be one of ${AGENT_PROVIDERS.join(', ')}, got "${value}"`);
  }
  return provider;
}

function readEffort(): AgentEffort {
  const value = readEnv('AGENT_EFFORT', { devDefault: DEFAULT_AGENT_EFFORT });
  const effort = AGENT_EFFORTS.find((known) => known === value);
  if (!effort) {
    throw new Error(`AGENT_EFFORT must be one of ${AGENT_EFFORTS.join(', ')}, got "${value}"`);
  }
  return effort;
}
