import { describe, expect, jest, test } from '@jest/globals';
import { z } from 'zod';

import type { Chapter } from '../../../../../src/Contracts/Domain/Chapter/Chapter.js';
import { ChapterRepository } from '../../../../../src/Contracts/Domain/Chapter/ChapterRepository.js';
import type { LLMConversationMessage } from '../../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import { LLMConversationMessageRepository } from '../../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import { InternalMessageCodes } from '../../../../../src/Contracts/Engine/InternalMessageCodes.js';
import type { LLMClient } from '../../../../../src/Contracts/LLM/LLMClient.js';
import type { PromptFactory } from '../../../../../src/Contracts/Prompt/PropmptFactory.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../../src/Contracts/Shared/Locale.js';
import { SelectStoryChapterOperation } from '../../../../../src/Engine/Pipeline/Operation/SelectStoryChapterOperation.js';
import type { PipelineOperationContext } from '../../../../../src/Engine/Pipeline/PipelineOperationContext.js';
import { createLLMChatJson } from '../../../../../src/LLM/createLLMChatJson.js';
import { createTestLogger } from '../../../../helper/Logger/createTestLogger.js';
import { createTestEntityManager } from '../../../../helper/Persistence/createTestEntityManager.js';

const createContext = (): PipelineOperationContext => ({
    story: {
        id: 42,
        contextId: createId('context-one'),
        status: 'in-progress',
        description: 'An explorer searches for a lost city.',
        genre: 'Adventure',
        narrativeStyle: 'Second person, present tense.',
        plannedStart: 'Ada arrives at the harbor.',
        plannedTarget: 'Ada discovers the lost city.',
        currentChapterId: null,
        storyBarrierAt: null,
    },
    messages: [],
    messagesInternal: [],
    messagesBehindBarrier: [],
    locale: createLocale('en'),
    logger: createTestLogger(),
});

const createHarness = (number = 1) => {
    const chapter: Chapter = {
        id: 123,
        storyId: 42,
        number,
        name: 'Arrival',
        description: 'Find a route to the lost city.',
        plannedStart: 'Ada arrives at the harbor.',
        plannedTarget: 'Ada leaves the harbor with a map.',
        actionsLog: null,
        isComplete: false,
    };
    const chapters = {
        findChapterById: jest.fn<ChapterRepository['findChapterById']>(),
        create: jest.fn<ChapterRepository['create']>(),
        update: jest.fn<ChapterRepository['update']>(),
        findLastCompleteChapter: jest
            .fn<ChapterRepository['findLastCompleteChapter']>()
            .mockResolvedValue(null),
        findFirstIncompleteChapter: jest
            .fn<ChapterRepository['findFirstIncompleteChapter']>()
            .mockResolvedValue(chapter),
    } satisfies ChapterRepository;
    const conversations = {
        create: jest.fn<LLMConversationMessageRepository['create']>(),
        getMessagesByStoryAndType: jest
            .fn<LLMConversationMessageRepository['getMessagesByStoryAndType']>()
            .mockResolvedValue([]),
    } satisfies LLMConversationMessageRepository;
    const entityManager = createTestEntityManager({
        [ChapterRepository]: chapters,
        [LLMConversationMessageRepository]: conversations,
    });
    const createPrompt = jest
        .fn<PromptFactory['createPrompt']>()
        .mockImplementation((code) => Promise.resolve({ text: code }));
    const response: { json: unknown } = {
        json: { message: 'You arrive at the harbor. What do you do?' },
    };
    const generateText = jest.fn<LLMClient['generateText']>();
    const client: LLMClient = {
        generateText,
        generateJson: () => Promise.reject(new Error('Unexpected JSON generation.')),
    };
    const generateJson = jest.spyOn(client, 'generateJson').mockImplementation((request) => {
        const json = request.schema.parse(response.json);
        return Promise.resolve({
            json,
            message: { role: 'assistant', text: JSON.stringify(json) },
        });
    });
    type ChatProvider = ConstructorParameters<typeof SelectStoryChapterOperation>[1];
    const llmChatProvider = jest.fn<ChatProvider>((config) => createLLMChatJson(config));
    const operation = new SelectStoryChapterOperation(
        client,
        llmChatProvider,
        { createPrompt },
        entityManager,
    );

    return {
        operation,
        chapter,
        chapters,
        conversations,
        entityManager,
        createPrompt,
        response,
        client,
        generateText,
        generateJson,
        llmChatProvider,
    };
};

describe('SelectStoryChapterOperation', () => {
    describe('run', () => {
        test.each(['new', 'description-gathered', 'closed'] as const)(
            'skips stories with status %s without loading repositories',
            async (status) => {
                const h = createHarness();
                const context = createContext();

                await expect(
                    h.operation.run({ ...context, story: { ...context.story, status } }),
                ).resolves.toEqual({ stopProcessing: false });

                expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                expect(h.llmChatProvider).not.toHaveBeenCalled();
                expect(h.createPrompt).not.toHaveBeenCalled();
            },
        );

        test('skips an in-progress story with an active chapter', async () => {
            const h = createHarness();
            const context = createContext();

            await expect(
                h.operation.run({
                    ...context,
                    story: { ...context.story, currentChapterId: h.chapter.id },
                }),
            ).resolves.toEqual({ stopProcessing: false });

            expect(h.entityManager.getRepositoryRequests()).toEqual([]);
            expect(h.generateJson).not.toHaveBeenCalled();
        });

        test('continues the pipeline without generating an opening when no incomplete chapter remains', async () => {
            const h = createHarness();
            h.chapters.findFirstIncompleteChapter.mockResolvedValue(null);
            const context = createContext();

            await expect(h.operation.run(context)).resolves.toEqual({ stopProcessing: false });

            expect(h.chapters.findFirstIncompleteChapter).toHaveBeenCalledWith(context.story.id);
            expect(h.chapters.findLastCompleteChapter).not.toHaveBeenCalled();
            expect(h.entityManager.getRepositoryRequests()).toEqual([ChapterRepository]);
            expect(h.createPrompt).not.toHaveBeenCalled();
            expect(h.llmChatProvider).not.toHaveBeenCalled();
        });

        test.each([
            [1, createLocale('cs-CZ')],
            [2, undefined],
        ] as const)(
            'opens chapter %i with its own conversation and the shared prompt',
            async (number, locale) => {
                const code = 'select_story_chapter_1_new_story_message';
                const h = createHarness(number);
                const context = { ...createContext(), locale };
                const snapshot = globalThis.structuredClone({
                    story: context.story,
                    chapter: h.chapter,
                });
                const conversationType = `SelectStoryChapterOperation_${String(number)}`;

                const result = await h.operation.run(context);

                expect(result).toEqual({
                    stopProcessing: true,
                    storyChanges: { currentChapterId: h.chapter.id },
                    outboundMessages: [{ content: 'You arrive at the harbor. What do you do?' }],
                    llmConversationMessages: [
                        { role: 'user', text: code },
                        { role: 'assistant', text: JSON.stringify(h.response.json) },
                    ].map((message) => ({
                        ...message,
                        conversationType,
                        createdAt: expect.any(Date),
                    })),
                    internalMessages: [InternalMessageCodes.rerunPipeline],
                });
                expect(h.createPrompt.mock.calls).toEqual([
                    ['default_instructions', {}, locale],
                    [
                        code,
                        {
                            story: context.story,
                            chapter: h.chapter,
                            isFirstChapter: number === 1,
                            previousChapter: null,
                        },
                        locale,
                    ],
                ]);
                expect(h.chapters.findLastCompleteChapter).toHaveBeenCalledWith(context.story.id);
                expect(h.conversations.getMessagesByStoryAndType).toHaveBeenCalledWith(
                    context.story.id,
                    conversationType,
                );
                expect(h.generateJson).toHaveBeenCalledTimes(1);
                expect(h.generateJson).toHaveBeenCalledWith({
                    instructions: 'default_instructions',
                    schema: expect.any(Object),
                    messages: [{ role: 'user', text: code }],
                });
                expect(h.generateText).not.toHaveBeenCalled();
                expect(h.chapters.create).not.toHaveBeenCalled();
                expect(h.chapters.update).not.toHaveBeenCalled();
                expect(h.conversations.create).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(0);
                expect({ story: context.story, chapter: h.chapter }).toEqual(snapshot);
            },
        );

        test('passes the previous completed chapter to the shared prompt', async () => {
            const h = createHarness(2);
            const context = createContext();
            const previousChapter: Chapter = {
                ...h.chapter,
                id: 122,
                number: 1,
                plannedTarget: 'Ada reaches the harbor.',
                isComplete: true,
            };
            h.chapters.findLastCompleteChapter.mockResolvedValue(previousChapter);

            await h.operation.run(context);

            expect(h.createPrompt).toHaveBeenCalledWith(
                'select_story_chapter_1_new_story_message',
                {
                    story: context.story,
                    chapter: h.chapter,
                    isFirstChapter: false,
                    previousChapter,
                },
                context.locale,
            );
        });

        test('loads chapter history while returning only new messages for persistence', async () => {
            const h = createHarness(3);
            const context = createContext();
            const history: LLMConversationMessage[] = [
                {
                    id: 1,
                    storyId: context.story.id,
                    conversationType: 'SelectStoryChapterOperation_3',
                    role: 'user',
                    text: 'Previous chapter context.',
                    createdAt: new Date('2026-01-01T00:00:00Z'),
                },
            ];
            h.conversations.getMessagesByStoryAndType.mockResolvedValue(history);

            const result = await h.operation.run(context);

            expect(h.generateJson).toHaveBeenCalledWith(
                expect.objectContaining({
                    messages: [
                        ...history,
                        { role: 'user', text: 'select_story_chapter_1_new_story_message' },
                    ],
                }),
            );
            expect(result.llmConversationMessages).toHaveLength(2);
            expect(
                result.llmConversationMessages?.every(
                    (message) => message.conversationType === 'SelectStoryChapterOperation_3',
                ),
            ).toBe(true);
        });

        test.each([undefined, null, false, 42, '', ' \n '])(
            'rejects an invalid opening message %p',
            async (message) => {
                const h = createHarness();
                h.response.json = { message };

                await expect(h.operation.run(createContext())).rejects.toBeInstanceOf(z.ZodError);

                expect(h.conversations.create).not.toHaveBeenCalled();
                expect(h.chapters.update).not.toHaveBeenCalled();
            },
        );

        test.each([
            'chapters',
            'previousChapter',
            'instructions',
            'prompt',
            'history',
            'generation',
        ] as const)(
            'propagates %s failures without selecting a chapter or writing history',
            async (stage) => {
                const h = createHarness();
                const context = createContext();
                const error = new Error(`${stage} failed`);
                if (stage === 'chapters') {
                    h.chapters.findFirstIncompleteChapter.mockRejectedValue(error);
                } else if (stage === 'previousChapter') {
                    h.chapters.findLastCompleteChapter.mockRejectedValue(error);
                } else if (stage === 'instructions') {
                    h.createPrompt.mockRejectedValue(error);
                } else if (stage === 'prompt') {
                    h.createPrompt
                        .mockResolvedValueOnce({ text: 'Instructions' })
                        .mockRejectedValueOnce(error);
                } else if (stage === 'history') {
                    h.conversations.getMessagesByStoryAndType.mockRejectedValue(error);
                } else {
                    h.generateJson.mockRejectedValue(error);
                }

                await expect(h.operation.run(context)).rejects.toBe(error);

                expect(context.story.currentChapterId).toBeNull();
                expect(h.chapters.update).not.toHaveBeenCalled();
                expect(h.conversations.create).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(0);
                if (stage !== 'generation') {
                    expect(h.generateJson).not.toHaveBeenCalled();
                }
            },
        );
    });
});
