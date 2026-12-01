import type { LLMChatConfigJson, LLMChatJson } from '../Contracts/LLM/LLMChatJson.js';
import { LLMChatImplJson } from './LLMChatImplJson.js';

/** Creates a JSON chat with its output type inferred from the configured schema. */
export const createLLMChatJson = <T>(config: LLMChatConfigJson<T>): LLMChatJson<T> => {
    return new LLMChatImplJson(config);
};
