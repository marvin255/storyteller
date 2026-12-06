import type { z } from 'zod';

import type {
    LLMChatConfigJson,
    LLMChatJson,
    LLMChatReplyJson,
} from '../Contracts/LLM/LLMChatJson.js';
import type { LLMMessage } from '../Contracts/LLM/LLMMessage.js';
import { LLMChatMessageCollection } from './LLMChatMessageCollection.js';

/** Generates text and typed JSON replies using a message collection without inheriting a chat. */
export class LLMChatImplJson<T> implements LLMChatJson<T> {
    constructor(
        private readonly config: LLMChatConfigJson<T>,
        private readonly messages = new LLMChatMessageCollection(config.messageProvider),
    ) {}

    /** Generates a text reply in the same conversation as structured turns. */
    async newMessage(request: LLMMessage<'user'>): Promise<LLMMessage<'assistant'>> {
        const response = await this.messages.enqueueMessage(request, (messages) =>
            this.config.client.generateText({ instructions: this.config.instructions, messages }),
        );
        return response.message;
    }

    /** Generates a typed JSON reply while recording only its text message in history. */
    async newMessageJson(request: LLMMessage<'user'>): Promise<LLMChatReplyJson<T>> {
        const response = await this.messages.enqueueMessage(request, (messages) =>
            this.config.client.generateJson({
                instructions: this.config.instructions,
                messages,
                schema: this.config.schema,
            }),
        );
        return { ...response.message, json: response.json };
    }

    /** Creates a new chat with an updated schema and the same config and message collection. */
    withSchema<U>(schema: z.ZodType<U>): LLMChatImplJson<U> {
        return new LLMChatImplJson({ ...this.config, schema }, this.messages);
    }

    /** Returns copies of history and messages added to the shared collection. */
    getAllMessages(): Promise<readonly LLMMessage[]> {
        return this.messages.getAllMessages();
    }

    /** Returns copies of messages added to the shared collection, excluding loaded history. */
    getNewMessages(): Promise<readonly LLMMessage[]> {
        return this.messages.getNewMessages();
    }
}
