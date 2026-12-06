import type { LLMChat, LLMChatConfig } from '../Contracts/LLM/LLMChat.js';
import type { LLMMessage } from '../Contracts/LLM/LLMMessage.js';
import { LLMChatMessageCollection } from './LLMChatMessageCollection.js';

/** Manages chat history, handling one user message and assistant reply at a time. */
export class LLMChatImpl implements LLMChat {
    constructor(
        private readonly config: LLMChatConfig,
        private readonly messages = new LLMChatMessageCollection(config.messageProvider),
    ) {}

    /**
     * Queues a user message and returns its assistant reply.
     * Failures reach the caller without blocking later turns.
     */
    async newMessage(request: LLMMessage<'user'>): Promise<LLMMessage<'assistant'>> {
        const response = await this.messages.enqueueMessage(request, (messages) =>
            this.config.client.generateText({ instructions: this.config.instructions, messages }),
        );
        return response.message;
    }

    /** Returns copies of loaded history and messages added in this chat. */
    getAllMessages(): Promise<readonly LLMMessage[]> {
        return this.messages.getAllMessages();
    }

    /** Returns copies of messages added in this chat, excluding loaded history. */
    getNewMessages(): Promise<readonly LLMMessage[]> {
        return this.messages.getNewMessages();
    }
}
