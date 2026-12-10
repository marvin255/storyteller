import { describe, expect, jest, test } from '@jest/globals';

import { CreateStoryByDescriptionOperation } from '../../src/Engine/Pipeline/Operation/CreateStoryByDescriptionOperation.js';
import { GatherStoryDescriptionOperation } from '../../src/Engine/Pipeline/Operation/GatherStoryDescriptionOperation.js';
import { SelectStoryChapterOperation } from '../../src/Engine/Pipeline/Operation/SelectStoryChapterOperation.js';

const config = {};
const logger = {};
const client = {};
const promptFactory = {};
const entityManager = {};
const engine = {};
const attachEngine = jest.fn();
const channel = { attachEngine };
const PipelineEngine = jest.fn(() => engine);

jest.unstable_mockModule('../../src/Config/getApplicationConfig.js', () => ({
    getApplicationConfig: () => Promise.resolve(config),
}));
jest.unstable_mockModule('../../src/Logger/createLogger.js', () => ({
    createLogger: () => Promise.resolve(logger),
}));
jest.unstable_mockModule('../../src/LLM/createLLMClient.js', () => ({
    createLLMClient: () => Promise.resolve(client),
}));
jest.unstable_mockModule('../../src/Prompt/createPromptFactory.js', () => ({
    createPromptFactory: () => Promise.resolve(promptFactory),
}));
jest.unstable_mockModule('../../src/Persistence/createEntityManager.js', () => ({
    createEntityManager: () => Promise.resolve(entityManager),
}));
jest.unstable_mockModule('../../src/Engine/Pipeline/PipelineEngine.js', () => ({ PipelineEngine }));
jest.unstable_mockModule('../../src/IOChannel/Console/IOChannelConsole.js', () => ({
    IOChannelConsole: jest.fn(() => channel),
}));

describe('application startup', () => {
    test('registers chapter selection after story planning and attaches the pipeline to the channel', async () => {
        await import('../../src/index.js');

        expect(PipelineEngine).toHaveBeenCalledWith(
            [
                expect.any(GatherStoryDescriptionOperation),
                expect.any(CreateStoryByDescriptionOperation),
                expect.any(SelectStoryChapterOperation),
            ],
            entityManager,
            expect.any(Object),
            channel,
            logger,
        );
        expect(attachEngine).toHaveBeenCalledWith(engine);
    });
});
