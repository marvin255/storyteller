import { generateText, type LanguageModel, type ModelMessage, Output } from 'ai';

import type { LLMClient } from '../Contracts/LLM/LLMClient.js';
import type { LLMRequest } from '../Contracts/LLM/LLMRequest.js';
import type { LLMRequestJson } from '../Contracts/LLM/LLMRequestJson.js';
import type { LLMResponse } from '../Contracts/LLM/LLMResponse.js';
import type { LLMResponseJson } from '../Contracts/LLM/LLMResponseJson.js';

/**
 * LLMClientAISDK is a client for interacting with the AI SDK's language model.
 */
export class LLMClientAISDK implements LLMClient {
    constructor(private readonly model: LanguageModel) {}

    /**
     * Generates text based on the provided request.
     */
    async generateText(request: LLMRequest): Promise<LLMResponse> {
        const response = await generateText(this.createGenerateParams(request));

        return {
            message: {
                role: 'assistant',
                text: response.text,
            },
        };
    }

    /** Generates JSON using the schema supplied for this request. */
    async generateJson<T>(request: LLMRequestJson<T>): Promise<LLMResponseJson<T>> {
        const response = await generateText({
            ...this.createGenerateParams(request),
            output: Output.object({ schema: request.schema }),
        });

        return {
            message: {
                role: 'assistant',
                text: response.text,
            },
            json: response.output,
        };
    }

    /** Converts conversation messages and optional instructions to SDK options. */
    private createGenerateParams(request: LLMRequest) {
        const LLMMessages: ModelMessage[] = request.messages.map((message) => ({
            role: message.role,
            content: message.text,
        }));

        if (request.instructions) {
            return {
                model: this.model,
                instructions: request.instructions,
                messages: LLMMessages,
            };
        }

        return {
            model: this.model,
            messages: LLMMessages,
        };
    }
}
