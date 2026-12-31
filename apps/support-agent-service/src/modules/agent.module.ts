import { Module } from '@nestjs/common';
import { AGENT_CONFIG, type AgentConfig, readAgentConfig } from '../config/agent.config.js';
import { PROMPT_VERSION } from '../constants.js';
import { createLlmProvider } from '../llm/create-provider.js';
import { LLM_PROVIDER } from '../llm/llm-provider.js';
import { loadPrompt, SYSTEM_PROMPT } from '../prompts/load-prompt.js';

/** The parts of the agent. A missing API key or prompt stops the service at start. */
@Module({
  providers: [
    { provide: AGENT_CONFIG, useFactory: readAgentConfig },
    {
      provide: LLM_PROVIDER,
      inject: [AGENT_CONFIG],
      useFactory: (config: AgentConfig) => createLlmProvider(config),
    },
    { provide: SYSTEM_PROMPT, useFactory: () => loadPrompt(PROMPT_VERSION) },
  ],
})
export class AgentModule {}
