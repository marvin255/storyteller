import { describe, expect, jest, test } from '@jest/globals';

import type { Chapter } from '../../../../../src/Contracts/Domain/Chapter/Chapter.js';
import { ChapterRepository } from '../../../../../src/Contracts/Domain/Chapter/ChapterRepository.js';
import type { LLMConversationMessage } from '../../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import { LLMConversationMessageRepository } from '../../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import { InternalMessageCodes } from '../../../../../src/Contracts/Engine/InternalMessageCodes.js';
import type { LLMClient } from '../../../../../src/Contracts/LLM/LLMClient.js';
import type { PromptFactory } from '../../../../../src/Contracts/Prompt/PropmptFactory.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../../src/Contracts/Shared/Locale.js';
import { RunStoryChapterOperation } from '../../../../../src/Engine/Pipeline/Operation/RunStoryChapterOperation.js';
import type { PipelineOperationContext } from '../../../../../src/Engine/Pipeline/PipelineOperationContext.js';
import { createLLMChatJson } from '../../../../../src/LLM/createLLMChatJson.js';
import { createTestLogger } from '../../../../helper/Logger/createTestLogger.js';
import { createTestEntityManager } from '../../../../helper/Persistence/createTestEntityManager.js';

const createHarness = () => {
    const chapter: Chapter = {
        id: 123,
        storyId: 42,
        number: 1,
        name: 'Escape',
        description: 'Escape the building.',
        plannedStart: 'The user is inside the building.',
        plannedTarget: 'The user has escaped.',
        actionsLog: null,
        isComplete: false,
    };
    const context: PipelineOperationContext = {
        story: {
            id: chapter.storyId,
            contextId: createId('context-one'),
            status: 'in-progress',
            description: null,
            genre: null,
            narrativeStyle: null,
            plannedStart: null,
            plannedTarget: null,
            currentChapterId: chapter.id,
            storyBarrierAt: null,
        },
        messages: [
            {
                id: 3,
                messageContextId: createId('message-three'),
                contextId: createId('context-one'),
                userId: createId('user-one'),
                storyId: chapter.storyId,
                type: 'inbound',
                content: 'I leave the building.',
                locale: createLocale('en'),
                status: 'pending',
                statusReason: null,
                createdAt: new Date('2026-01-01T00:00:02Z'),
            },
        ],
        messagesInternal: [],
        messagesBehindBarrier: [],
        locale: createLocale('en'),
        logger: createTestLogger(),
    };
    const findChapterById = jest
        .fn<ChapterRepository['findChapterById']>()
        .mockResolvedValue(chapter);
    const getMessagesByStoryAndType = jest
        .fn<LLMConversationMessageRepository['getMessagesByStoryAndType']>()
        .mockResolvedValue([]);
    const entityManager = createTestEntityManager({
        [ChapterRepository]: { findChapterById },
        [LLMConversationMessageRepository]: { getMessagesByStoryAndType },
    });
    const response: { json: unknown } = {
        json: {
            message: 'You step outside. Where do you go?',
            isChapterComplete: false,
            actionsLog: [],
        },
    };
    const client: LLMClient = {
        generateText: jest.fn<LLMClient['generateText']>(),
        generateJson: () => Promise.reject(new Error('Unexpected JSON generation.')),
    };
    const generateJson = jest.spyOn(client, 'generateJson').mockImplementation((request) => {
        const json = request.schema.parse(response.json);
        return Promise.resolve({
            json,
            message: { role: 'assistant', text: JSON.stringify(json) },
        });
    });
    const createPrompt = jest
        .fn<PromptFactory['createPrompt']>()
        .mockImplementation((code) => Promise.resolve({ text: code }));
    type ChatProvider = ConstructorParameters<typeof RunStoryChapterOperation>[1];
    const llmChatProvider = jest.fn<ChatProvider>((config) => createLLMChatJson(config));
    const operation = new RunStoryChapterOperation(
        client,
        llmChatProvider,
        { createPrompt },
        entityManager,
    );

    return {
        operation,
        context,
        chapter,
        findChapterById,
        getMessagesByStoryAndType,
        entityManager,
        response,
        generateJson,
        createPrompt,
        llmChatProvider,
    };
};

const getChapterResultSchema = async () => {
    const h = createHarness();
    await h.operation.run(h.context);

    const config = h.llmChatProvider.mock.calls[0]?.[0];
    if (config === undefined) {
        throw new Error('Expected the chapter chat to be configured.');
    }
    return config.schema;
};

describe('RunStoryChapterOperation', () => {
    describe('run', () => {
        test.each(['new', 'description-gathered', 'closed'] as const)(
            'skips stories with status %s',
            async (status) => {
                const h = createHarness();

                await expect(
                    h.operation.run({ ...h.context, story: { ...h.context.story, status } }),
                ).resolves.toEqual({ stopProcessing: false });

                expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                expect(h.generateJson).not.toHaveBeenCalled();
            },
        );

        test('skips a story without a selected chapter', async () => {
            const h = createHarness();

            await expect(
                h.operation.run({
                    ...h.context,
                    story: { ...h.context.story, currentChapterId: null },
                }),
            ).resolves.toEqual({ stopProcessing: false });

            expect(h.entityManager.getRepositoryRequests()).toEqual([]);
            expect(h.generateJson).not.toHaveBeenCalled();
        });

        test('skips a chapter that no longer exists', async () => {
            const h = createHarness();
            h.findChapterById.mockResolvedValue(null);

            await expect(h.operation.run(h.context)).resolves.toEqual({ stopProcessing: false });

            expect(h.findChapterById).toHaveBeenCalledWith(h.context.story.id, h.chapter.id);
            expect(h.llmChatProvider).not.toHaveBeenCalled();
        });

        test.each(['none', 'internal rerun', 'behind the barrier'])(
            'waits for user input when the only messages are %s',
            async (source) => {
                const h = createHarness();
                const context: PipelineOperationContext = {
                    ...h.context,
                    messages: [],
                    messagesInternal:
                        source === 'internal rerun'
                            ? h.context.messages.map((message) => ({
                                  ...message,
                                  type: 'internal',
                                  content: InternalMessageCodes.rerunPipeline,
                              }))
                            : [],
                    messagesBehindBarrier:
                        source === 'behind the barrier' ? h.context.messages : [],
                };

                await expect(h.operation.run(context)).resolves.toEqual({ stopProcessing: false });

                expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                expect(h.createPrompt).not.toHaveBeenCalled();
                expect(h.llmChatProvider).not.toHaveBeenCalled();
                expect(h.generateJson).not.toHaveBeenCalled();
            },
        );

        test.each([
            [false, 'You step outside. Where do you go?'],
            [true, 'You escape the building.'],
            [false, ''],
            [true, ''],
        ] as const)(
            'returns narration and only new conversation messages with completion=%s and reply=%p',
            async (isChapterComplete, message) => {
                const h = createHarness();
                const json = { message, isChapterComplete, actionsLog: ['User left the building'] };
                h.response.json = json;
                const history: LLMConversationMessage[] = [
                    {
                        id: 1,
                        storyId: h.context.story.id,
                        conversationType: 'SelectStoryChapterOperation_1',
                        role: 'user',
                        text: 'Chapter opening context.',
                        createdAt: new Date('2026-01-01T00:00:00Z'),
                    },
                    {
                        id: 2,
                        storyId: h.context.story.id,
                        conversationType: 'SelectStoryChapterOperation_1',
                        role: 'assistant',
                        text: '{"message":"You are inside the building."}',
                        createdAt: new Date('2026-01-01T00:00:01Z'),
                    },
                ];
                h.getMessagesByStoryAndType.mockResolvedValue(history);
                const context = h.context;
                const snapshot = globalThis.structuredClone({
                    story: context.story,
                    chapter: h.chapter,
                });

                const result = await h.operation.run(context);

                expect(result).toEqual({
                    stopProcessing: true,
                    ...(isChapterComplete
                        ? {
                              storyChanges: { currentChapterId: null },
                              internalMessages: [InternalMessageCodes.rerunPipeline],
                          }
                        : {}),
                    chapters: [
                        {
                            ...h.chapter,
                            actionsLog: 'User left the building',
                            isComplete: isChapterComplete,
                        },
                    ],
                    outboundMessages: message.length > 0 ? [{ content: message }] : [],
                    llmConversationMessages: [
                        { role: 'user', text: 'run_story_chapter_operation_1_user_message' },
                        { role: 'assistant', text: JSON.stringify(json) },
                    ].map((entry) => ({
                        ...entry,
                        conversationType: 'SelectStoryChapterOperation_1',
                        createdAt: expect.any(Date),
                    })),
                });
                expect(h.createPrompt).toHaveBeenLastCalledWith(
                    'run_story_chapter_operation_1_user_message',
                    { messages: context.messages },
                    context.locale,
                );
                expect(h.getMessagesByStoryAndType).toHaveBeenCalledWith(
                    context.story.id,
                    'SelectStoryChapterOperation_1',
                );
                expect(h.generateJson).toHaveBeenCalledWith(
                    expect.objectContaining({
                        messages: [
                            ...history,
                            { role: 'user', text: 'run_story_chapter_operation_1_user_message' },
                        ],
                    }),
                );
                expect({ story: context.story, chapter: h.chapter }).toEqual(snapshot);
                expect(h.entityManager.getTransactionCount()).toBe(0);
            },
        );

        describe.each([false, true])('with chapter completion=%s', (isChapterComplete) => {
            test.each([
                { existing: null, entries: [], expected: null },
                { existing: '', entries: [], expected: '' },
                { existing: 'Earlier event.', entries: [], expected: 'Earlier event.' },
                { existing: null, entries: ['', ' \t\n '], expected: null },
                { existing: 'Earlier event.', entries: ['', ' \t\n '], expected: 'Earlier event.' },
                {
                    existing: null,
                    entries: ['  User left the building. ', '', '\nUser was attacked.\t'],
                    expected: 'User left the building.\nUser was attacked.',
                },
                { existing: '', entries: [' New event. '], expected: 'New event.' },
                {
                    existing: 'First event.\nSecond event.',
                    entries: [' Third event. ', '\tFourth event.\n'],
                    expected: 'First event.\nSecond event.\nThird event.\nFourth event.',
                },
            ])(
                'appends only trimmed nonblank events: %p',
                async ({ existing, entries, expected }) => {
                    const h = createHarness();
                    h.chapter.actionsLog = existing;
                    h.response.json = { message: '', isChapterComplete, actionsLog: entries };

                    const result = await h.operation.run(h.context);

                    expect(result.chapters).toEqual(
                        isChapterComplete || expected !== existing
                            ? [
                                  {
                                      ...h.chapter,
                                      actionsLog: expected,
                                      isComplete: isChapterComplete,
                                  },
                              ]
                            : [],
                    );
                    expect(h.chapter.actionsLog).toBe(existing);
                    expect(h.chapter.isComplete).toBe(false);
                },
            );
        });

        test.each([
            {
                message: 'You step outside. Where do you go?',
                isChapterComplete: false,
                actionsLog: ['User left the building', 'User was attacked'],
            },
            { message: '', isChapterComplete: true, actionsLog: [] },
        ])('configures a schema accepting a chapter turn %p', async (result) => {
            const schema = await getChapterResultSchema();

            expect(schema.parse(result)).toEqual(result);
        });

        test.each([
            { isChapterComplete: false, actionsLog: [] },
            { message: 'Continue.', actionsLog: [] },
            { message: 'Continue.', isChapterComplete: false },
            { message: 'Continue.', isChapterComplete: false, actions: [] },
            { message: 42, isChapterComplete: false, actionsLog: [] },
            { message: 'Continue.', isChapterComplete: 'true', actionsLog: [] },
            { message: 'Continue.', isChapterComplete: false, actionsLog: 'User left' },
            { message: 'Continue.', isChapterComplete: false, actionsLog: [42] },
        ])('configures a schema rejecting an invalid chapter turn %p', async (result) => {
            const schema = await getChapterResultSchema();

            expect(schema.safeParse(result).success).toBe(false);
        });
    });
});
