import type { Kysely } from 'kysely';

import type { LLMConversationMessage } from '../../../Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import type { LLMConversationMessageRepository } from '../../../Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import type { KyselyDatabase } from '../KyselyDatabase.js';
import { LLM_CONVERSATION_MESSAGE_TABLE } from './KyselyLLMConversationMessage.js';

/** A Kysely-based implementation of the LLMConversationMessageRepository interface. */
export class KyselyLLMConversationMessageRepository implements LLMConversationMessageRepository {
    constructor(private db: Kysely<KyselyDatabase>) {}

    async create(
        messages: Omit<LLMConversationMessage, 'id'> | Omit<LLMConversationMessage, 'id'>[],
    ): Promise<LLMConversationMessage[]> {
        const messageList = Array.isArray(messages) ? messages : [messages];
        if (messageList.length === 0) {
            return [];
        }

        const newMessages = messageList.map(
            ({ storyId, conversationType, text, role, createdAt }) => ({
                storyId,
                conversationType,
                text,
                role,
                createdAt,
            }),
        );

        return this.db
            .insertInto(LLM_CONVERSATION_MESSAGE_TABLE)
            .values(newMessages)
            .returningAll()
            .execute();
    }

    async getMessagesByStoryAndType(
        storyId: LLMConversationMessage['storyId'],
        conversationType: string,
    ): Promise<LLMConversationMessage[]> {
        return this.db
            .selectFrom(LLM_CONVERSATION_MESSAGE_TABLE)
            .selectAll()
            .where('storyId', '=', storyId)
            .where('conversationType', '=', conversationType)
            .orderBy('createdAt', 'asc')
            .orderBy('id', 'asc')
            .execute();
    }
}
