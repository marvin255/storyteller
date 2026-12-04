import type { ApplicationConfig } from '../Contracts/Config/ApplicationConfig.js';
import { ChapterRepository } from '../Contracts/Domain/Chapter/ChapterRepository.js';
import { CharacterRepository } from '../Contracts/Domain/Character/CharacterRepository.js';
import { LLMConversationMessageRepository } from '../Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import { LoggedIOMessageRepository } from '../Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import { PlaceRepository } from '../Contracts/Domain/Place/PlaceRepository.js';
import { StoryRepository } from '../Contracts/Domain/Story/StoryRepository.js';
import type { EntityManager } from '../Contracts/Persistence/EntityManager.js';
import { KyselyChapterRepository } from './Kysely/Chapter/KyselyChapterRepository.js';
import { KyselyCharacterRepository } from './Kysely/Character/KyselyCharacterRepository.js';
import { createKysely } from './Kysely/createKysely.js';
import { KyselyEntityManager } from './Kysely/KyselyEntityManager.js';
import { KyselyLLMConversationMessageRepository } from './Kysely/LLMConversationMessage/KyselyLLMConversationMessageRepository.js';
import { KyselyLoggedIOMessageRepository } from './Kysely/LoggedIOMessage/KyselyLoggedIOMessageRepository.js';
import { KyselyPlaceRepository } from './Kysely/Place/KyselyPlaceRepository.js';
import { KyselyStoryRepository } from './Kysely/Story/KyselyStoryRepository.js';

const registerRepositories = (entityManager: KyselyEntityManager) => {
    entityManager.registerRepository(ChapterRepository, (db) =>
        Promise.resolve(new KyselyChapterRepository(db)),
    );
    entityManager.registerRepository(CharacterRepository, (db) =>
        Promise.resolve(new KyselyCharacterRepository(db)),
    );
    entityManager.registerRepository(LLMConversationMessageRepository, (db) =>
        Promise.resolve(new KyselyLLMConversationMessageRepository(db)),
    );
    entityManager.registerRepository(LoggedIOMessageRepository, (db) =>
        Promise.resolve(new KyselyLoggedIOMessageRepository(db)),
    );
    entityManager.registerRepository(PlaceRepository, (db) =>
        Promise.resolve(new KyselyPlaceRepository(db)),
    );
    entityManager.registerRepository(StoryRepository, (db) =>
        Promise.resolve(new KyselyStoryRepository(db)),
    );
};

/**
 * Creates and initializes an EntityManager instance.
 * Create a new Kysely database connection each time and registers repositories.
 */
export const createEntityManager = async (config: ApplicationConfig): Promise<EntityManager> => {
    const db = createKysely(config);
    const entityManager = new KyselyEntityManager(db, config);
    registerRepositories(entityManager);

    return Promise.resolve(entityManager);
};
