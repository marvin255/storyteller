import type {
    LLMChatConfigJson,
    LLMChatJson,
    LLMChatReplyJson,
} from '../Contracts/LLM/LLMChatJson.js';
import type { LLMMessage } from '../Contracts/LLM/LLMMessage.js';
import { LLMChatImpl } from './LLMChatImpl.js';

/** Shares the base chat's history and queue for text and schema-validated JSON turns. */
export class LLMChatImplJson<T> extends LLMChatImpl implements LLMChatJson<T> {
    constructor(private readonly jsonConfig: LLMChatConfigJson<T>) {
        super(jsonConfig);
    }

    /** Generates a typed JSON reply while recording only its text message in history. */
    async newMessageJson(request: LLMMessage<'user'>): Promise<LLMChatReplyJson<T>> {
        const response = await this.enqueueMessage(request, (generationRequest) =>
            this.jsonConfig.client.generateJson({
                ...generationRequest,
                schema: this.jsonConfig.schema,
            }),
        );
        return { ...response.message, json: response.json };
    }
}
