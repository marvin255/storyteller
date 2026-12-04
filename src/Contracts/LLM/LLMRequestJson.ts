import type { z } from 'zod';

import type { LLMRequest } from './LLMRequest.js';

/** A text generation request with a required schema for the JSON response. */
export interface LLMRequestJson<T> extends LLMRequest {
    readonly schema: z.ZodType<T>;
}
