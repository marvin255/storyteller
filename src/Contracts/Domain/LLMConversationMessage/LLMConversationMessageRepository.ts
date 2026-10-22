import { repositoryToken } from '../../Persistence/RepositoryToken.js';

/** Provides access to persisted LLM conversation messages. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Repository methods will be added later.
export interface LLMConversationMessageRepository {}

/** A unique token used to retrieve the conversation repository from the EntityManager. */
// eslint-disable-next-line no-redeclare
export const LLMConversationMessageRepository = repositoryToken<LLMConversationMessageRepository>(
    'LLMConversationMessageRepository',
);
