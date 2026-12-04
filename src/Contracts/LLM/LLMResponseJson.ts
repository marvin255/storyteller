import type { LLMResponse } from './LLMResponse.js';

/** The assistant message and its parsed, schema-validated JSON output. */
export interface LLMResponseJson<T> extends LLMResponse {
    readonly json: T;
}
