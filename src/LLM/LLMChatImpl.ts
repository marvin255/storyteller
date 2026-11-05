import type { LLMChat, LLMChatConfig } from '../Contracts/LLM/LLMChat.js';
import type { LLMMessage } from '../Contracts/LLM/LLMMessage.js';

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
    newMessage(request: LLMMessage<'user'>): Promise<LLMMessage<'assistant'>> {
        const message = { ...request };
        const turn = this.pendingTurn.then(() => this.sendMessage(message));
        this.pendingTurn = turn.then(
            () => undefined,
            () => undefined,
        );
        return turn;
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

    /** Adds the user message, generates a reply, and saves it to the chat. */
    private async sendMessage(message: LLMMessage<'user'>): Promise<LLMMessage<'assistant'>> {
        this.newMessages.push(message);
        const response = await this.config.client.generateText({
            instructions: this.config.instructions,
            messages: await this.getAllMessages(),
        });
        this.newMessages.push({ ...response.message });
        return response.message;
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
