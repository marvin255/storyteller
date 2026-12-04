import type { LLMRequest } from './LLMRequest.js';
import type { LLMRequestJson } from './LLMRequestJson.js';
import type { LLMResponse } from './LLMResponse.js';
import type { LLMResponseJson } from './LLMResponseJson.js';

/**
 * Interface representing a client for interacting with a Language Model (LLM).
 */
export interface LLMClient {
    /**
     * Generates text based on the provided request.
     */
    generateText(request: LLMRequest): Promise<LLMResponse>;

    /** Generates JSON validated against the required schema for this request. */
    generateJson<T>(request: LLMRequestJson<T>): Promise<LLMResponseJson<T>>;
}
