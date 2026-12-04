import { describe, expect, jest, test } from '@jest/globals';

import type { LLMConversationMessage } from '../../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import { LLMConversationMessageRepository } from '../../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import type { LoggedIOMessage } from '../../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { LLMClient } from '../../../../../src/Contracts/LLM/LLMClient.js';
import type { PromptFactory } from '../../../../../src/Contracts/Prompt/PropmptFactory.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../../src/Contracts/Shared/Locale.js';
import { GatherStoryDescriptionOperation } from '../../../../../src/Engine/Pipeline/Operation/GatherStoryDescriptionOperation.js';
import type { PipelineOperationContext } from '../../../../../src/Engine/Pipeline/PipelineOperationContext.js';
import { createLLMChatJson } from '../../../../../src/LLM/createLLMChatJson.js';
import { createTestLogger } from '../../../../helper/Logger/createTestLogger.js';
import { createTestEntityManager } from '../../../../helper/Persistence/createTestEntityManager.js';

const generateJson: LLMClient['generateJson'] = () =>
    Promise.reject(new Error('Unexpected JSON generation.'));

const createMessage = (content: string, id = 1): LoggedIOMessage => ({
    id,
    messageContextId: createId(`message-${String(id)}`),
    contextId: createId('context-one'),
    userId: createId('user-one'),
    storyId: null,
    type: 'inbound',
    content,
    locale: createLocale('en'),
    status: 'pending',
    statusReason: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
});

const createContext = (): PipelineOperationContext => ({
    story: {
        id: 42,
        contextId: createId('context-one'),
        status: 'new',
        description: null,
        genre: null,
        narrativeStyle: null,
        currentChapterId: null,
        storyBarrierAt: null,
    },
    messages: [createMessage('A horror story at sea.')],
    messagesBehindBarrier: [],
    locale: createLocale('en'),
    logger: createTestLogger(),
});

const createReply = (isCompleted: boolean) => ({
    isCompleted,
    description: 'A pirate crew encounters a ghost ship.',
    genre: 'horror',
    narrativeStyle: 'First person, told by a pirate who participates in the story.',
    message: isCompleted ? 'Ready to begin your story.' : 'Who should be the main character?',
});

const createHarness = (isCompleted = false) => {
    const repository = {
        create: jest.fn<LLMConversationMessageRepository['create']>(),
        getMessagesByStoryAndType: jest
            .fn<LLMConversationMessageRepository['getMessagesByStoryAndType']>()
            .mockResolvedValue([]),
    } satisfies LLMConversationMessageRepository;
    const entityManager = createTestEntityManager(LLMConversationMessageRepository, repository);
    const createPrompt = jest
        .fn<PromptFactory['createPrompt']>()
        .mockResolvedValue({ text: 'Gather the requirements for a story.' });
    const generateText = jest.fn<LLMClient['generateText']>();
    const client: LLMClient = {
        generateText,
        generateJson,
    };
    const json = createReply(isCompleted);
    const message = { role: 'assistant', text: JSON.stringify(json, null, 2) } as const;
    const jsonGeneration = jest.spyOn(client, 'generateJson').mockResolvedValue({ message, json });
    type ChatProvider = ConstructorParameters<typeof GatherStoryDescriptionOperation>[1];
    const llmChatProvider = jest.fn<ChatProvider>((config) => createLLMChatJson(config));
    const operation = new GatherStoryDescriptionOperation(
        client,
        llmChatProvider,
        { createPrompt },
        entityManager,
    );

    return {
        operation,
        repository,
        entityManager,
        createPrompt,
        client,
        generateText,
        jsonGeneration,
        llmChatProvider,
        json,
        message,
    };
};

describe('GatherStoryDescriptionOperation', () => {
    describe('run', () => {
        test.each(['in-progress', 'closed'] as const)(
            'skips stories with status %s without loading a chat',
            async (status) => {
                const h = createHarness();
                const context = createContext();

                await expect(
                    h.operation.run({ ...context, story: { ...context.story, status } }),
                ).resolves.toEqual({ stopProcessing: false });

                expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                expect(h.createPrompt).not.toHaveBeenCalled();
                expect(h.llmChatProvider).not.toHaveBeenCalled();
                expect(h.jsonGeneration).not.toHaveBeenCalled();
            },
        );

        test('waits for accepted input without processing delayed messages', async () => {
            const h = createHarness();
            const context = createContext();

            await expect(
                h.operation.run({
                    ...context,
                    messages: [],
                    messagesBehindBarrier: context.messages,
                }),
            ).resolves.toEqual({ stopProcessing: true });

            expect(h.entityManager.getRepositoryRequests()).toEqual([]);
            expect(h.llmChatProvider).not.toHaveBeenCalled();
            expect(h.jsonGeneration).not.toHaveBeenCalled();
        });

        test.each([false, true])(
            'uses structured readiness (%p), sends only the user reply, and returns new text history for persistence',
            async (isCompleted) => {
                const h = createHarness(isCompleted);
                const context = createContext();
                const history: LLMConversationMessage[] = [
                    {
                        id: 1,
                        storyId: context.story.id,
                        conversationType: 'GatherStoryDescriptionOperation',
                        role: 'user',
                        text: 'Tell me a story.',
                        createdAt: new Date('2025-12-31T00:00:00Z'),
                    },
                ];
                h.repository.getMessagesByStoryAndType.mockResolvedValue(history);
                const messages = [
                    createMessage('A horror story at sea.'),
                    createMessage('Tell it in first person, like a pirate.', 2),
                ];
                const input = {
                    ...context,
                    messages,
                    messagesBehindBarrier: [createMessage('An old, unrelated request.', 3)],
                };
                const snapshot = globalThis.structuredClone({
                    story: input.story,
                    messages: input.messages,
                    messagesBehindBarrier: input.messagesBehindBarrier,
                });
                const userMessage = {
                    role: 'user',
                    text: 'A horror story at sea.\n\nTell it in first person, like a pirate.',
                };

                const result = await h.operation.run(input);

                expect(result).toEqual({
                    stopProcessing: !isCompleted,
                    outboundMessages: [{ content: h.json.message }],
                    llmConversationMessages: [userMessage, h.message].map((message) => ({
                        ...message,
                        conversationType: 'GatherStoryDescriptionOperation',
                        createdAt: expect.any(Date),
                    })),
                });
                expect(h.createPrompt).toHaveBeenCalledWith(
                    'default_instructions',
                    {},
                    context.locale,
                );
                expect(h.llmChatProvider).toHaveBeenCalledTimes(1);
                expect(h.jsonGeneration).toHaveBeenCalledTimes(1);
                expect(h.jsonGeneration).toHaveBeenCalledWith({
                    instructions: 'Gather the requirements for a story.',
                    schema: h.llmChatProvider.mock.calls[0]?.[0].schema,
                    messages: [...history, userMessage],
                });
                expect(h.generateText).not.toHaveBeenCalled();
                expect(h.repository.getMessagesByStoryAndType).toHaveBeenCalledWith(
                    context.story.id,
                    'GatherStoryDescriptionOperation',
                );
                expect(h.repository.create).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(0);
                expect({
                    story: input.story,
                    messages: input.messages,
                    messagesBehindBarrier: input.messagesBehindBarrier,
                }).toEqual(snapshot);
            },
        );

        test('supplies a schema that requires all five structured fields with their correct types', async () => {
            const h = createHarness();
            await h.operation.run(createContext());
            const schema = h.llmChatProvider.mock.calls[0]?.[0].schema;

            expect(schema?.safeParse(h.json).success).toBe(true);
            expect(schema?.safeParse({ ...h.json, genre: '', narrativeStyle: '' }).success).toBe(
                true,
            );
            expect(schema?.safeParse({ ...h.json, isCompleted: 'true' }).success).toBe(false);
            expect(schema?.safeParse({ ...h.json, genre: 'sci-fi' }).success).toBe(true);
            expect(schema?.safeParse({ ...h.json, genre: 'science fiction' }).success).toBe(false);
            for (const field of ['description', 'genre', 'narrativeStyle', 'message'] as const) {
                expect(schema?.safeParse({ ...h.json, [field]: undefined }).success).toBe(false);
                expect(schema?.safeParse({ ...h.json, [field]: false }).success).toBe(false);
            }
        });

        test('reloads persisted text history on the next run and uses the default prompt locale when absent', async () => {
            const h = createHarness();
            const context = { ...createContext(), locale: undefined };
            const first = await h.operation.run(context);
            const storedHistory = (first.llmConversationMessages ?? []).map((message, index) => ({
                ...message,
                id: index + 1,
                storyId: context.story.id,
            }));
            h.repository.getMessagesByStoryAndType.mockResolvedValue(storedHistory);
            const json = createReply(true);
            h.jsonGeneration.mockResolvedValue({
                json,
                message: { role: 'assistant', text: JSON.stringify(json) },
            });

            const result = await h.operation.run({
                ...context,
                messages: [createMessage('The captain should be the main character.', 2)],
            });

            expect(result.stopProcessing).toBe(false);
            expect(result.outboundMessages).toEqual([{ content: json.message }]);
            expect(result.llmConversationMessages).toHaveLength(2);
            expect(h.createPrompt).toHaveBeenLastCalledWith('default_instructions', {}, undefined);
            expect(h.llmChatProvider).toHaveBeenCalledTimes(2);
            expect(h.repository.getMessagesByStoryAndType).toHaveBeenCalledTimes(2);
            expect(h.jsonGeneration).toHaveBeenLastCalledWith({
                instructions: 'Gather the requirements for a story.',
                schema: h.llmChatProvider.mock.calls[1]?.[0].schema,
                messages: [
                    ...storedHistory,
                    { role: 'user', text: 'The captain should be the main character.' },
                ],
            });
        });

        test.each(['history', 'prompt', 'generation'] as const)(
            'propagates %s failures so the pipeline can avoid committing a partial turn',
            async (stage) => {
                const h = createHarness();
                const error = new Error(`${stage} failed`);
                if (stage === 'history') {
                    h.repository.getMessagesByStoryAndType.mockRejectedValue(error);
                } else if (stage === 'prompt') {
                    h.createPrompt.mockRejectedValue(error);
                } else {
                    h.jsonGeneration.mockRejectedValue(error);
                }

                await expect(h.operation.run(createContext())).rejects.toBe(error);

                expect(h.repository.create).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(0);
                expect(h.generateText).not.toHaveBeenCalled();
                if (stage !== 'generation') {
                    expect(h.jsonGeneration).not.toHaveBeenCalled();
                }
            },
        );
    });
});
