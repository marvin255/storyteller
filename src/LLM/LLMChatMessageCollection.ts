import type { LLMMessage } from '../Contracts/LLM/LLMMessage.js';
import type { LLMResponse } from '../Contracts/LLM/LLMResponse.js';

/** Stores new messages and lazily loads conversation history without accessing an LLM client. */
export class LLMChatMessageCollection {
    private historicalMessagesPromise: Promise<readonly LLMMessage[]> | null = null;

    private readonly newMessages: LLMMessage[] = [];

    private pendingTurn: Promise<void> = Promise.resolve();

    constructor(private readonly messageProvider?: (() => Promise<readonly LLMMessage[]>) | null) {}

    /** Stores a copy of a message without loading history or generating a reply. */
    addMessage(message: LLMMessage): void {
        this.newMessages.push({ ...message });
    }

    /** Queues a complete turn; the caller supplies generation without exposing a client. */
    enqueueMessage<R extends LLMResponse>(
        request: LLMMessage<'user'>,
        generate: (messages: readonly LLMMessage[]) => Promise<R>,
    ): Promise<R> {
        const message = { ...request };
        const turn = this.pendingTurn.then(async () => {
            this.addMessage(message);
            const response = await generate(await this.getAllMessages());
            this.addMessage(response.message);
            return response;
        });
        this.pendingTurn = turn.then(
            () => undefined,
            () => undefined,
        );
        return turn;
    }

    /** Returns copies of loaded history followed by messages added to this collection. */
    async getAllMessages(): Promise<readonly LLMMessage[]> {
        const historicalMessages = await this.getHistoricalMessages();
        return [...historicalMessages, ...this.newMessages].map((message) => ({ ...message }));
    }

    /** Returns copies of new messages without loading the history provider. */
    getNewMessages(): Promise<readonly LLMMessage[]> {
        return Promise.resolve(this.newMessages.map((message) => ({ ...message })));
    }

    /** Shares and caches the history load; failed loads can be retried. */
    private getHistoricalMessages(): Promise<readonly LLMMessage[]> {
        this.historicalMessagesPromise ??= Promise.resolve()
            .then(() => this.messageProvider?.() ?? [])
            .then((messages) => messages.map((message) => ({ ...message })))
            .catch((error: unknown) => {
                this.historicalMessagesPromise = null;
                throw error;
            });
        return this.historicalMessagesPromise;
    }
}
