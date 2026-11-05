import type { LLMChat, LLMChatConfig } from '../Contracts/LLM/LLMChat.js';
import { LLMChatImpl } from './LLMChatImpl.js';

/** Creates a chat with the given client, instructions, and optional history provider. */
export const createLLMChat = (config: LLMChatConfig): LLMChat => {
    return new LLMChatImpl(config);
};
