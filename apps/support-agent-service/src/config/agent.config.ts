import { readEnv } from '@app/common';
import { DEFAULT_AGENT_EFFORT, DEFAULT_AGENT_MODEL } from '../constants.js';

/** Injection token for the AgentConfig. */
export const AGENT_CONFIG = Symbol('AGENT_CONFIG');

/** How much the model thinks before it answers, from least to most. */
export const AGENT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AgentEffort = (typeof AGENT_EFFORTS)[number];

export interface AgentConfig {
  /** The Claude API key. A secret: never log it. */
  apiKey: string;
  /** The Claude model that runs the agent. Config, so evals can compare models. */
  model: string;
  effort: AgentEffort;
}

/**
 * ANTHROPIC_API_KEY (always required), AGENT_MODEL and AGENT_EFFORT (with
 * defaults outside production). Throws when one is missing or invalid, so the
 * service stops at start rather than at a customer's first message.
 */
export function readAgentConfig(): AgentConfig {
  return {
    apiKey: readEnv('ANTHROPIC_API_KEY'),
    model: readEnv('AGENT_MODEL', { devDefault: DEFAULT_AGENT_MODEL }),
    effort: readEffort(),
  };
}

function readEffort(): AgentEffort {
  const value = readEnv('AGENT_EFFORT', { devDefault: DEFAULT_AGENT_EFFORT });
  const effort = AGENT_EFFORTS.find((known) => known === value);
  if (!effort) {
    throw new Error(`AGENT_EFFORT must be one of ${AGENT_EFFORTS.join(', ')}, got "${value}"`);
  }
  return effort;
}
