import { beforeEach, describe, expect, jest, test } from '@jest/globals';

import type { ApplicationConfig } from '../../../src/Contracts/Config/ApplicationConfig.js';
import { ChapterRepository } from '../../../src/Contracts/Domain/Chapter/ChapterRepository.js';
import { CharacterRepository } from '../../../src/Contracts/Domain/Character/CharacterRepository.js';
import { LLMConversationMessageRepository } from '../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import { LoggedIOMessageRepository } from '../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import { PlaceRepository } from '../../../src/Contracts/Domain/Place/PlaceRepository.js';
import { StoryRepository } from '../../../src/Contracts/Domain/Story/StoryRepository.js';
import type { RepositoryToken } from '../../../src/Contracts/Persistence/RepositoryToken.js';
import { KyselyChapterRepository } from '../../../src/Persistence/Kysely/Chapter/KyselyChapterRepository.js';
import { KyselyCharacterRepository } from '../../../src/Persistence/Kysely/Character/KyselyCharacterRepository.js';
import { KyselyLLMConversationMessageRepository } from '../../../src/Persistence/Kysely/LLMConversationMessage/KyselyLLMConversationMessageRepository.js';
import { KyselyLoggedIOMessageRepository } from '../../../src/Persistence/Kysely/LoggedIOMessage/KyselyLoggedIOMessageRepository.js';
import { KyselyPlaceRepository } from '../../../src/Persistence/Kysely/Place/KyselyPlaceRepository.js';
import { KyselyStoryRepository } from '../../../src/Persistence/Kysely/Story/KyselyStoryRepository.js';

const database = { name: 'database' };
type RepositoryFactory = (db: typeof database) => Promise<unknown>;
const repositoryFactories = new Map<symbol, RepositoryFactory>();
const entityManager = {
    close: jest.fn(() => Promise.resolve()),
    getRepository: async <T>(token: RepositoryToken<T>): Promise<T> => {
        const factory = repositoryFactories.get(token);
        if (!factory) {
            throw new Error(`Repository not registered: ${String(token)}`);
        }
        return (await factory(database)) as T;
    },
    registerRepository: jest.fn((token: symbol, factory: RepositoryFactory) => {
        repositoryFactories.set(token, factory);
    }),
};
const createKysely = jest.fn((_config: ApplicationConfig) => database);
const KyselyEntityManager = jest.fn(
    (_database: typeof database, _config: ApplicationConfig) => entityManager,
);

// Native ESM modules must be mocked before dynamically importing the module under test.
jest.unstable_mockModule('../../../src/Persistence/Kysely/createKysely.js', () => ({
    createKysely,
}));
jest.unstable_mockModule('../../../src/Persistence/Kysely/KyselyEntityManager.js', () => ({
    KyselyEntityManager,
}));

const { createEntityManager } = await import('../../../src/Persistence/createEntityManager.js');

// The mocked dependencies only receive this config; they never read its fields.
const config = {} as ApplicationConfig;

describe('createEntityManager', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        repositoryFactories.clear();
    });

    test('creates a Kysely entity manager with the configured database', async () => {
        await expect(createEntityManager(config)).resolves.toBe(entityManager);
        expect(createKysely).toHaveBeenCalledWith(config);
        expect(KyselyEntityManager).toHaveBeenCalledWith(database, config);
    });

    test('converts synchronous initialization failures to promise rejections', async () => {
        const error = new Error('Database initialization failed');
        createKysely.mockImplementationOnce(() => {
            throw error;
        });

        await expect(createEntityManager(config)).rejects.toBe(error);
    });

    test.each([
        {
            name: 'chapters',
            token: ChapterRepository,
            implementation: KyselyChapterRepository,
        },
        {
            name: 'characters',
            token: CharacterRepository,
            implementation: KyselyCharacterRepository,
        },
        {
            name: 'LLM conversation messages',
            token: LLMConversationMessageRepository,
            implementation: KyselyLLMConversationMessageRepository,
        },
        {
            name: 'logged IO messages',
            token: LoggedIOMessageRepository,
            implementation: KyselyLoggedIOMessageRepository,
        },
        {
            name: 'places',
            token: PlaceRepository,
            implementation: KyselyPlaceRepository,
        },
        {
            name: 'stories',
            token: StoryRepository,
            implementation: KyselyStoryRepository,
        },
    ])('registers a repository for $name', async ({ token, implementation }) => {
        const manager = await createEntityManager(config);

        await expect(manager.getRepository<unknown>(token)).resolves.toBeInstanceOf(implementation);
    });
});
