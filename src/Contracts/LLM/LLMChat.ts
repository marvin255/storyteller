import type { LLMClient } from './LLMClient.js';
import type { LLMMessage } from './LLMMessage.js';

/**
 * Configures the client, optional instructions, and message history for an LLM chat.
 */
export interface LLMChatConfig {
    /** The client used to generate assistant responses. */
    readonly client: LLMClient;
    /** Optional instructions supplied to the language model. */
    readonly instructions?: string | undefined | null;
    /** Optionally loads existing conversation messages. */
    readonly messageProvider?: (() => Promise<Readonly<LLMMessage>[]>) | undefined | null;
}

/**
 * Manages a conversation with a language model and provides access to its messages.
 */
export interface LLMChat {
    /**
     * Adds a user message to the conversation and returns the generated assistant response.
     */
    newMessage(request: LLMMessage<'user'>): Promise<LLMMessage<'assistant'>>;

    /**
     * Returns the full conversation history, including any messages loaded by the provider.
     */
    getAllMessages(): Promise<readonly LLMMessage[]>;

    /**
     * Returns messages added during this chat, excluding history loaded by the provider.
     */
    getNewMessages(): Promise<readonly LLMMessage[]>;
}
