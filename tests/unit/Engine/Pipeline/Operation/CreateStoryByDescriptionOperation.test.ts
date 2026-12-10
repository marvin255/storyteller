import { describe, expect, jest, test } from '@jest/globals';
import { z } from 'zod';

import type { LLMConversationMessage } from '../../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import { LLMConversationMessageRepository } from '../../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import { InternalMessageCodes } from '../../../../../src/Contracts/Engine/InternalMessageCodes.js';
import type {
    LLMChatConfigJson,
    LLMChatJson,
} from '../../../../../src/Contracts/LLM/LLMChatJson.js';
import type { LLMClient } from '../../../../../src/Contracts/LLM/LLMClient.js';
import type { LLMMessage } from '../../../../../src/Contracts/LLM/LLMMessage.js';
import type { PromptFactory } from '../../../../../src/Contracts/Prompt/PropmptFactory.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../../src/Contracts/Shared/Locale.js';
import { CreateStoryByDescriptionOperation } from '../../../../../src/Engine/Pipeline/Operation/CreateStoryByDescriptionOperation.js';
import type { PipelineOperationContext } from '../../../../../src/Engine/Pipeline/PipelineOperationContext.js';
import { createLLMChatJson } from '../../../../../src/LLM/createLLMChatJson.js';
import { createTestLogger } from '../../../../helper/Logger/createTestLogger.js';
import { createTestEntityManager } from '../../../../helper/Persistence/createTestEntityManager.js';

const createContext = (logger = createTestLogger()): PipelineOperationContext => ({
    story: {
        id: 42,
        contextId: createId('context-one'),
        status: 'description-gathered',
        description: 'An explorer searches for a lost city.',
        genre: 'Adventure',
        narrativeStyle: 'Second person, present tense.',
        plannedStart: null,
        plannedTarget: null,
        currentChapterId: null,
        storyBarrierAt: null,
    },
    messages: [],
    messagesInternal: [],
    messagesBehindBarrier: [],
    locale: createLocale('en'),
    logger,
});

const assistant = (json: unknown): LLMMessage<'assistant'> => ({
    role: 'assistant',
    text: JSON.stringify(json),
});

const createHarness = () => {
    const outline = {
        plannedStart: 'Ada arrives at the harbor.',
        plannedTarget: 'Ada discovers the lost city.',
        playerCharacter: { name: 'Ada', description: 'An inquisitive explorer.' },
    };
    const chapterList = {
        chapters: [
            { name: 'Arrival', description: 'Find a route to the lost city.' },
            { name: 'Into the forest', description: 'Follow the route and discover the city.' },
        ],
    };
    const firstChapter = {
        plannedStart: outline.plannedStart,
        plannedTarget: 'Ada leaves the harbor with a map.',
        characters: [{ name: 'Mira', description: 'An experienced navigator.' }],
        places: [{ name: 'Harbor', description: 'A bustling trading port.' }],
    };
    const secondChapter = {
        plannedStart: firstChapter.plannedTarget,
        plannedTarget: outline.plannedTarget,
        characters: [{ name: 'Bram', description: 'A patient forest guide.' }],
        places: [{ name: 'Forest', description: 'Ancient trees hide the lost city.' }],
    };
    const responses: unknown[] = [outline, chapterList, firstChapter, secondChapter];
    const repository = {
        create: jest.fn<LLMConversationMessageRepository['create']>(),
        getMessagesByStoryAndType: jest
            .fn<LLMConversationMessageRepository['getMessagesByStoryAndType']>()
            .mockResolvedValue([]),
    } satisfies LLMConversationMessageRepository;
    const entityManager = createTestEntityManager(LLMConversationMessageRepository, repository);
    const createPrompt = jest.fn<PromptFactory['createPrompt']>().mockImplementation((code, data) =>
        Promise.resolve({
            text:
                typeof data['chapterName'] === 'string' ? `${code}: ${data['chapterName']}` : code,
        }),
    );
    const generateText = jest.fn<LLMClient['generateText']>();
    const client: LLMClient = {
        generateText,
        generateJson: () => Promise.reject(new Error('Unexpected JSON generation.')),
    };
    let responseIndex = 0;
    const generateJson = jest.spyOn(client, 'generateJson').mockImplementation((request) => {
        const json = request.schema.parse(responses[responseIndex++]);
        return Promise.resolve({ json, message: assistant(json) });
    });
    const chatConfigs: LLMChatConfigJson<unknown>[] = [];
    const schemaChanges: {
        previous: LLMChatJson<unknown>;
        next: LLMChatJson<unknown>;
    }[] = [];
    const trackChat = <T>(chat: LLMChatJson<T>): LLMChatJson<T> => {
        const withSchema = chat.withSchema.bind(chat);
        chat.withSchema = <U>(schema: z.ZodType<U>) => {
            const next = trackChat(withSchema(schema));
            schemaChanges.push({ previous: chat, next });
            return next;
        };
        return chat;
    };
    const llmChatProvider = <T>(config: LLMChatConfigJson<T>): LLMChatJson<T> => {
        chatConfigs.push(config);
        return trackChat(createLLMChatJson(config));
    };
    const operation = new CreateStoryByDescriptionOperation(
        client,
        llmChatProvider,
        { createPrompt },
        entityManager,
    );
    const getRequest = (index: number) => {
        const request = generateJson.mock.calls[index]?.[0];
        if (request === undefined) {
            throw new Error(`Missing generation request ${String(index + 1)}.`);
        }
        return request;
    };

    return {
        operation,
        outline,
        chapterList,
        firstChapter,
        secondChapter,
        responses,
        repository,
        entityManager,
        createPrompt,
        client,
        generateText,
        generateJson,
        chatConfigs,
        schemaChanges,
        getRequest,
    };
};

describe('CreateStoryByDescriptionOperation', () => {
    describe('run', () => {
        test.each(['new', 'in-progress', 'closed'] as const)(
            'skips stories with status %s without loading a conversation',
            async (status) => {
                const h = createHarness();
                const logger = createTestLogger();
                const context = createContext(logger);

                await expect(
                    h.operation.run({ ...context, story: { ...context.story, status } }),
                ).resolves.toEqual({ stopProcessing: false });

                expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                expect(h.createPrompt).not.toHaveBeenCalled();
                expect(h.chatConfigs).toEqual([]);
                expect(h.generateJson).not.toHaveBeenCalled();
                expect(logger.getEntries()).toEqual([
                    { level: 'debug', message: 'Skipping story creation', context: {} },
                ]);
            },
        );

        test('logs planning stages using only messages', async () => {
            const h = createHarness();
            const logger = createTestLogger();
            const info = jest.spyOn(logger, 'info');

            await h.operation.run(createContext(logger));

            expect(info.mock.calls).toEqual([
                ['Story outline generation started'],
                ['Story outline generation completed'],
                ['Chapter list generation started'],
                ['Chapter list generation completed'],
                ['Chapter details generation started'],
                ['Chapter details generation completed'],
                ['Chapter details generation started'],
                ['Chapter details generation completed'],
                ['Story plan completed'],
            ]);
        });

        test('returns a completed plan with numbered chapters, player assignment, and a pipeline rerun', async () => {
            const h = createHarness();
            const context = createContext();
            const storySnapshot = globalThis.structuredClone(context.story);
            const responseSnapshot = globalThis.structuredClone(h.responses);

            const result = await h.operation.run(context);

            expect(result).toEqual({
                stopProcessing: true,
                storyChanges: {
                    status: 'in-progress',
                    plannedStart: h.outline.plannedStart,
                    plannedTarget: h.outline.plannedTarget,
                },
                characters: [
                    { ...h.outline.playerCharacter, userId: createId('current_user') },
                    { name: 'Mira', description: 'An experienced navigator.', userId: null },
                    { name: 'Bram', description: 'A patient forest guide.', userId: null },
                ],
                places: [
                    { name: 'Harbor', description: 'A bustling trading port.' },
                    { name: 'Forest', description: 'Ancient trees hide the lost city.' },
                ],
                chapters: [
                    {
                        number: 1,
                        name: 'Arrival',
                        description: 'Find a route to the lost city.',
                        plannedStart: h.firstChapter.plannedStart,
                        plannedTarget: h.firstChapter.plannedTarget,
                        actionsLog: null,
                        isComplete: false,
                    },
                    {
                        number: 2,
                        name: 'Into the forest',
                        description: 'Follow the route and discover the city.',
                        plannedStart: h.secondChapter.plannedStart,
                        plannedTarget: h.secondChapter.plannedTarget,
                        actionsLog: null,
                        isComplete: false,
                    },
                ],
                llmConversationMessages: expect.any(Array),
                internalMessages: [InternalMessageCodes.rerunPipeline],
            });
            expect(h.generateJson).toHaveBeenCalledTimes(4);
            expect(h.generateText).not.toHaveBeenCalled();
            expect(h.repository.create).not.toHaveBeenCalled();
            expect(h.entityManager.getTransactionCount()).toBe(0);
            expect(context.story).toEqual(storySnapshot);
            expect(h.responses).toEqual(responseSnapshot);
        });

        test.each([createLocale('cs-CZ'), undefined])(
            'renders the planning prompts with locale %p and only the data needed by each step',
            async (locale) => {
                const h = createHarness();
                const context = { ...createContext(), locale };

                await h.operation.run(context);

                expect(h.createPrompt.mock.calls).toEqual([
                    ['default_instructions', {}, locale],
                    ['create_story_by_description_1_outline', context.story, locale],
                    ['create_story_by_description_2_chapters', {}, locale],
                    [
                        'create_story_by_description_3_chapter_details',
                        { chapterName: 'Arrival' },
                        locale,
                    ],
                    [
                        'create_story_by_description_3_chapter_details',
                        { chapterName: 'Into the forest' },
                        locale,
                    ],
                ]);
            },
        );

        test('chains schema changes through one conversation and returns only new text history', async () => {
            const h = createHarness();
            const context = createContext();
            const history: LLMConversationMessage[] = [
                {
                    id: 1,
                    storyId: context.story.id,
                    conversationType: 'CreateStoryByDescriptionOperation',
                    role: 'user',
                    text: 'Previous planning context.',
                    createdAt: new Date('2026-01-01T00:00:00Z'),
                },
            ];
            h.repository.getMessagesByStoryAndType.mockResolvedValue(history);
            const historySnapshot = globalThis.structuredClone(history);
            const turns: LLMMessage[] = [
                { role: 'user', text: 'create_story_by_description_1_outline' },
                assistant(h.outline),
                { role: 'user', text: 'create_story_by_description_2_chapters' },
                assistant(h.chapterList),
                { role: 'user', text: 'create_story_by_description_3_chapter_details: Arrival' },
                assistant(h.firstChapter),
                {
                    role: 'user',
                    text: 'create_story_by_description_3_chapter_details: Into the forest',
                },
                assistant(h.secondChapter),
            ];

            const result = await h.operation.run(context);

            expect(h.chatConfigs).toHaveLength(1);
            expect(h.chatConfigs[0]).toMatchObject({
                client: h.client,
                instructions: 'default_instructions',
                schema: h.getRequest(0).schema,
            });
            expect(h.schemaChanges).toHaveLength(2);
            expect(h.schemaChanges[1]?.previous).toBe(h.schemaChanges[0]?.next);
            expect(h.schemaChanges[1]?.next).not.toBe(h.schemaChanges[1]?.previous);
            expect(h.repository.getMessagesByStoryAndType).toHaveBeenCalledTimes(1);
            expect(h.repository.getMessagesByStoryAndType).toHaveBeenCalledWith(
                context.story.id,
                'CreateStoryByDescriptionOperation',
            );
            expect(h.entityManager.getRepositoryRequests()).toEqual([
                LLMConversationMessageRepository,
            ]);
            for (let index = 0; index < 4; index++) {
                expect(h.getRequest(index)).toEqual({
                    instructions: 'default_instructions',
                    schema: expect.any(Object),
                    messages: [...history, ...turns.slice(0, index * 2 + 1)],
                });
            }
            expect(h.getRequest(0).schema).not.toBe(h.getRequest(1).schema);
            expect(h.getRequest(1).schema).not.toBe(h.getRequest(2).schema);
            expect(h.getRequest(2).schema).toBe(h.getRequest(3).schema);
            expect(result.llmConversationMessages).toEqual(
                turns.map((message) => ({
                    ...message,
                    conversationType: 'CreateStoryByDescriptionOperation',
                    createdAt: expect.any(Date),
                })),
            );
            expect(history).toEqual(historySnapshot);
        });

        test('supports a single chapter and stops after its details without generating an opening', async () => {
            const h = createHarness();
            h.chapterList.chapters.splice(1);

            const result = await h.operation.run(createContext());

            expect(result.chapters).toHaveLength(1);
            expect(result.chapters?.[0]).toMatchObject({ number: 1, name: 'Arrival' });
            expect(result.outboundMessages).toBeUndefined();
            expect(result.llmConversationMessages).toHaveLength(6);
            expect(h.generateJson).toHaveBeenCalledTimes(3);
            expect(h.createPrompt).toHaveBeenCalledTimes(4);
        });

        test('keeps only the player character when chapters introduce no characters or places', async () => {
            const h = createHarness();
            for (const chapter of [h.firstChapter, h.secondChapter]) {
                chapter.characters = [];
                chapter.places = [];
            }

            const result = await h.operation.run(createContext());

            expect(result.characters).toEqual([
                { ...h.outline.playerCharacter, userId: createId('current_user') },
            ]);
            expect(result.places).toEqual([]);
            expect(result.chapters).toHaveLength(2);
        });

        test('appends all returned entities even when their names appeared in an earlier chapter', async () => {
            const h = createHarness();
            h.secondChapter.characters = [
                { name: 'Mira', description: 'The navigator returns in the forest.' },
            ];
            h.secondChapter.places = [
                { name: 'Harbor', description: 'The same harbor on the return journey.' },
            ];

            const result = await h.operation.run(createContext());

            expect(result.characters).toEqual([
                { ...h.outline.playerCharacter, userId: createId('current_user') },
                { name: 'Mira', description: 'An experienced navigator.', userId: null },
                {
                    name: 'Mira',
                    description: 'The navigator returns in the forest.',
                    userId: null,
                },
            ]);
            expect(result.places).toEqual([
                { name: 'Harbor', description: 'A bustling trading port.' },
                { name: 'Harbor', description: 'The same harbor on the return journey.' },
            ]);
        });

        test.each(['repository', 'history'] as const)(
            'propagates %s loading failures before generating any replies',
            async (stage) => {
                const h = createHarness();
                const error = new Error(`${stage} unavailable`);
                if (stage === 'repository') {
                    jest.spyOn(h.entityManager, 'getRepository').mockRejectedValue(error);
                } else {
                    h.repository.getMessagesByStoryAndType.mockRejectedValue(error);
                }

                await expect(h.operation.run(createContext())).rejects.toBe(error);

                expect(h.generateJson).not.toHaveBeenCalled();
                expect(h.repository.create).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(0);
            },
        );

        test.each([
            ['instructions', 'default_instructions', 0],
            ['outline', 'create_story_by_description_1_outline', 0],
            ['chapter list', 'create_story_by_description_2_chapters', 1],
            ['chapter details', 'create_story_by_description_3_chapter_details', 2],
        ] as const)(
            'stops when the %s prompt cannot be rendered',
            async (_stage, failedCode, completedTurns) => {
                const h = createHarness();
                const error = new Error('Prompt unavailable');
                const render = h.createPrompt.getMockImplementation();
                if (render === undefined) {
                    throw new Error('Missing prompt implementation.');
                }
                h.createPrompt.mockImplementation((code, data, locale) =>
                    code === failedCode ? Promise.reject(error) : render(code, data, locale),
                );

                await expect(h.operation.run(createContext())).rejects.toBe(error);

                expect(h.generateJson).toHaveBeenCalledTimes(completedTurns);
                expect(h.createPrompt.mock.calls.at(-1)?.[0]).toBe(failedCode);
                expect(h.repository.create).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(0);
            },
        );

        test.each([
            ['outline', 0],
            ['chapter list', 1],
            ['first chapter', 2],
            ['second chapter', 3],
        ] as const)(
            'propagates generation failure in the %s without running later turns',
            async (_stage, failedTurn) => {
                const h = createHarness();
                const logger = createTestLogger();
                const context = createContext(logger);
                const snapshot = globalThis.structuredClone(context.story);
                const error = new Error('Generation failed');
                const generate = h.generateJson.getMockImplementation();
                if (generate === undefined) {
                    throw new Error('Missing generation implementation.');
                }
                for (let index = 0; index < failedTurn; index++) {
                    h.generateJson.mockImplementationOnce(generate);
                }
                h.generateJson.mockRejectedValueOnce(error);

                await expect(h.operation.run(context)).rejects.toBe(error);

                expect(h.generateJson).toHaveBeenCalledTimes(failedTurn + 1);
                expect(h.createPrompt).toHaveBeenCalledTimes(failedTurn + 2);
                expect(h.repository.create).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(0);
                expect(context.story).toEqual(snapshot);
                expect(logger.getEntries().at(-1)).toEqual({
                    level: 'info',
                    message:
                        failedTurn === 0
                            ? 'Story outline generation started'
                            : failedTurn === 1
                              ? 'Chapter list generation started'
                              : 'Chapter details generation started',
                    context: {},
                });
            },
        );

        test.each([
            ['outline without a player character', 0],
            ['empty chapter list', 1],
            ['chapter details without places', 2],
        ] as const)('rejects invalid %s before continuing', async (_stage, failedTurn) => {
            const h = createHarness();
            h.responses[failedTurn] = [
                { ...h.outline, playerCharacter: undefined },
                { chapters: [] },
                { ...h.firstChapter, places: undefined },
            ][failedTurn];

            await expect(h.operation.run(createContext())).rejects.toBeInstanceOf(z.ZodError);

            expect(h.generateJson).toHaveBeenCalledTimes(failedTurn + 1);
            expect(h.repository.create).not.toHaveBeenCalled();
            expect(h.entityManager.getTransactionCount()).toBe(0);
        });
    });
});
