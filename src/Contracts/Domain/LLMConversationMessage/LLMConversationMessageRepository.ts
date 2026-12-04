import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { LLMConversationMessage } from './LLMConversationMessage.js';

/** Provides access to persisted LLM conversation messages. */
export interface LLMConversationMessageRepository {
    /** Creates messages and returns the stored messages with their generated IDs. */
    create(
        messages: Omit<LLMConversationMessage, 'id'> | Omit<LLMConversationMessage, 'id'>[],
    ): Promise<LLMConversationMessage[]>;

    /** Returns messages matching the story and conversation type, oldest first (then by ID), or an empty list. */
    getMessagesByStoryAndType(
        storyId: LLMConversationMessage['storyId'],
        conversationType: string,
    ): Promise<LLMConversationMessage[]>;
}

/** A unique token used to retrieve the conversation repository from the EntityManager. */
// eslint-disable-next-line no-redeclare
export const LLMConversationMessageRepository = repositoryToken<LLMConversationMessageRepository>(
    'LLMConversationMessageRepository',
);
