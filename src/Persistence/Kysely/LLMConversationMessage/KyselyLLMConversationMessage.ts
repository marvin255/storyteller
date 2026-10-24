import type { Generated, Insertable, Selectable, Updateable } from 'kysely';

import type { LLMMessageRole } from '../../../Contracts/LLM/LLMMessage.js';

export const LLM_CONVERSATION_MESSAGE_TABLE = 'llm_conversation_message';

export interface LLMConversationMessageTable {
    id: Generated<number>;
    storyId: number;
    conversationType: string;
    text: string;
    role: LLMMessageRole;
    createdAt: Date;
}

export type KyselyLLMConversationMessage = Selectable<LLMConversationMessageTable>;
export type NewKyselyLLMConversationMessage = Insertable<LLMConversationMessageTable>;
export type KyselyLLMConversationMessageUpdate = Updateable<LLMConversationMessageTable>;
