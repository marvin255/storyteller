import type { LLMChat, LLMChatConfig } from '../Contracts/LLM/LLMChat.js';
import type { LLMMessage } from '../Contracts/LLM/LLMMessage.js';
import type { LLMRequest } from '../Contracts/LLM/LLMRequest.js';
import type { LLMResponse } from '../Contracts/LLM/LLMResponse.js';

/** Manages chat history, handling one user message and assistant reply at a time. */
export class LLMChatImpl implements LLMChat {
    private historicalMessagesPromise: Promise<Readonly<LLMMessage>[]> | null = null;

    private newMessages: Readonly<LLMMessage>[] = [];

    private pendingTurn: Promise<void> = Promise.resolve();

    constructor(private readonly config: LLMChatConfig) {}

    /**
     * Queues a user message and returns its assistant reply.
     * Failures reach the caller without blocking later turns.
     */
    async newMessage(request: LLMMessage<'user'>): Promise<LLMMessage<'assistant'>> {
        const response = await this.enqueueMessage(request, (generationRequest) =>
            this.config.client.generateText(generationRequest),
        );
        return response.message;
    }

    /** Returns copies of loaded history and messages added in this chat. */
    async getAllMessages(): Promise<readonly LLMMessage[]> {
        const historicalMessages = await this.getHistoricalMessages();
        const messagesCopies = [...historicalMessages, ...this.newMessages].map((message) => ({
            ...message,
        }));
        return Promise.resolve(messagesCopies);
    }

    /** Returns copies of messages added in this chat, excluding loaded history. */
    getNewMessages(): Promise<readonly LLMMessage[]> {
        const messagesCopies = this.newMessages.map((message) => ({ ...message }));
        return Promise.resolve(messagesCopies);
    }

    /** Queues text and JSON turns together, preserving their individual response types. */
    protected enqueueMessage<R extends LLMResponse>(
        request: LLMMessage<'user'>,
        generate: (request: LLMRequest) => Promise<R>,
    ): Promise<R> {
        const message = { ...request };
        const turn = this.pendingTurn.then(() => this.sendMessage(message, generate));
        this.pendingTurn = turn.then(
            () => undefined,
            () => undefined,
        );
        return turn;
    }

    /** Adds the user message, generates a reply, and saves only its message to history. */
    private async sendMessage<R extends LLMResponse>(
        message: LLMMessage<'user'>,
        generate: (request: LLMRequest) => Promise<R>,
    ): Promise<R> {
        this.newMessages.push(message);
        const response = await generate({
            instructions: this.config.instructions,
            messages: await this.getAllMessages(),
        });
        this.newMessages.push({ ...response.message });
        return response;
    }

    /** Shares and caches the history load; failed loads can be retried. */
    private getHistoricalMessages(): Promise<Readonly<LLMMessage>[]> {
        this.historicalMessagesPromise ??= Promise.resolve()
            .then(() => this.config.messageProvider?.() ?? [])
            .catch((error: unknown) => {
                this.historicalMessagesPromise = null;
                throw error;
            });
        return this.historicalMessagesPromise;
    }
}
