import type { z } from 'zod';

import type { LLMChat, LLMChatConfig } from './LLMChat.js';
import type { LLMMessage } from './LLMMessage.js';

/** Configures a JSON chat with the schema used for each structured reply. */
export interface LLMChatConfigJson<T> extends LLMChatConfig {
    readonly schema: z.ZodType<T>;
}

/** An assistant message with its parsed, schema-validated JSON output. */
export type LLMChatReplyJson<T> = LLMMessage<'assistant'> & Readonly<{ json: T }>;

/** Adds typed JSON generation to a chat while keeping its history as plain messages. */
export interface LLMChatJson<T> extends LLMChat {
    /** Adds a user message and returns an assistant reply with validated JSON. */
    newMessageJson(request: LLMMessage<'user'>): Promise<LLMChatReplyJson<T>>;

    /** Creates a chat with a new response schema while sharing the same message collection. */
    withSchema<U>(schema: z.ZodType<U>): LLMChatJson<U>;
}
