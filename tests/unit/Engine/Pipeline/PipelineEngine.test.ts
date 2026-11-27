import { describe, expect, jest, test } from '@jest/globals';

import type { Chapter } from '../../../../src/Contracts/Domain/Chapter/Chapter.js';
import { ChapterRepository } from '../../../../src/Contracts/Domain/Chapter/ChapterRepository.js';
import type { Character } from '../../../../src/Contracts/Domain/Character/Character.js';
import { CharacterRepository } from '../../../../src/Contracts/Domain/Character/CharacterRepository.js';
import type { LLMConversationMessage } from '../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import { LLMConversationMessageRepository } from '../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import type { LoggedIOMessage } from '../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import { LoggedIOMessageRepository } from '../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import type { Place } from '../../../../src/Contracts/Domain/Place/Place.js';
import { PlaceRepository } from '../../../../src/Contracts/Domain/Place/PlaceRepository.js';
import type { Story } from '../../../../src/Contracts/Domain/Story/Story.js';
import { StoryRepository } from '../../../../src/Contracts/Domain/Story/StoryRepository.js';
import type { IOChannelSender } from '../../../../src/Contracts/IOChannel/IOChannelSender.js';
import type { IOMessageInbound } from '../../../../src/Contracts/IOChannel/IOMessageInbound.js';
import type { EntityManager } from '../../../../src/Contracts/Persistence/EntityManager.js';
import { createId, type Id } from '../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../src/Contracts/Shared/Locale.js';
import { DefaultInboundMessageHandler } from '../../../../src/Engine/InboundMessageHandler/DefaultInboundMessageHandler.js';
import { PipelineEngine } from '../../../../src/Engine/Pipeline/PipelineEngine.js';
import type { PipelineOperation } from '../../../../src/Engine/Pipeline/PipelineOperation.js';
import type { PipelineOperationResult } from '../../../../src/Engine/Pipeline/PipelineOperationResult.js';
import type { ValidatorListResult } from '../../../../src/Engine/Validator/ValidatorListResult.js';
import { createTestLogger } from '../../../helper/Logger/createTestLogger.js';
import { createTestEntityManager } from '../../../helper/Persistence/createTestEntityManager.js';

const createMessage = (name = 'one'): IOMessageInbound => ({
    type: 'inbound',
    messageContextId: createId(`message-${name}`),
    contextId: createId('context-one'),
    userId: createId('user-one'),
    content: `Input ${name}`,
    locale: createLocale('en'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
});

const createLoggedMessage = (overrides: Partial<LoggedIOMessage> = {}): LoggedIOMessage => ({
    ...createMessage(),
    type: 'inbound',
    id: 1,
    storyId: null,
    status: 'pending',
    statusReason: null,
    ...overrides,
});

const createOperation = (result: PipelineOperationResult = { stopProcessing: false }) => ({
    run: jest.fn<PipelineOperation['run']>().mockResolvedValue(result),
});

const createRepositories = (story: Story) => ({
    chapters: {
        create: jest.fn<ChapterRepository['create']>().mockResolvedValue([]),
        update: jest.fn<ChapterRepository['update']>().mockResolvedValue(undefined),
    },
    characters: {
        create: jest.fn<CharacterRepository['create']>().mockResolvedValue([]),
        update: jest.fn<CharacterRepository['update']>().mockResolvedValue(undefined),
    },
    conversations: {
        create: jest.fn<LLMConversationMessageRepository['create']>().mockResolvedValue([]),
    },
    messages: {
        markInvalid: jest
            .fn<LoggedIOMessageRepository['markInvalid']>()
            .mockResolvedValue(undefined),
        markSuccess: jest
            .fn<LoggedIOMessageRepository['markSuccess']>()
            .mockResolvedValue(undefined),
        persistInbound: jest
            .fn<LoggedIOMessageRepository['persistInbound']>()
            .mockResolvedValue([]),
        persistOutbound: jest
            .fn<LoggedIOMessageRepository['persistOutbound']>()
            .mockResolvedValue([]),
        markAllSuccess: jest
            .fn<LoggedIOMessageRepository['markAllSuccess']>()
            .mockResolvedValue(undefined),
    },
    places: {
        create: jest.fn<PlaceRepository['create']>().mockResolvedValue([]),
        update: jest.fn<PlaceRepository['update']>().mockResolvedValue(undefined),
    },
    stories: {
        findOrCreateActiveStoryForContextId: jest
            .fn<StoryRepository['findOrCreateActiveStoryForContextId']>()
            .mockResolvedValue(story),
        update: jest.fn<StoryRepository['update']>().mockResolvedValue(undefined),
    },
});

const createHarness = (operations = [createOperation()]) => {
    const input = createMessage();
    const incoming = [createLoggedMessage()];
    const story: Story = {
        id: 42,
        contextId: input.contextId,
        status: 'new',
        currentChapterId: null,
        storyBarrierAt: null,
    };
    const repositories = createRepositories(story);
    const repositoriesByToken: Record<symbol, unknown> = {
        [ChapterRepository]: repositories.chapters,
        [CharacterRepository]: repositories.characters,
        [LLMConversationMessageRepository]: repositories.conversations,
        [LoggedIOMessageRepository]: repositories.messages,
        [PlaceRepository]: repositories.places,
        [StoryRepository]: repositories.stories,
    };
    const entityManager = createTestEntityManager(repositoriesByToken);
    const send = jest.fn<IOChannelSender['send']>().mockResolvedValue(createId('external-message'));
    const logger = createTestLogger();
    const validate = jest
        .fn<(message: IOMessageInbound | IOMessageInbound[]) => Promise<ValidatorListResult>>()
        .mockImplementation((message) =>
            Promise.resolve({
                validItems: (Array.isArray(message) ? message : [message]).map((item) => ({
                    message: item,
                    isVallid: true,
                    error: null,
                })),
                invalidItems: [],
            }),
        );
    const inboundMessageHandler = new DefaultInboundMessageHandler(validate, entityManager);
    const handleIncoming = jest.spyOn(inboundMessageHandler, 'handle');
    const applyStoryBarrier = jest.spyOn(inboundMessageHandler, 'applyStoryBarrier');
    const withEntityManager = jest.spyOn(inboundMessageHandler, 'withEntityManager');
    const createEngine = (manager: EntityManager) =>
        new PipelineEngine(operations, manager, inboundMessageHandler, { send }, logger);
    const engine = createEngine(entityManager);
    repositories.messages.persistInbound.mockResolvedValue(incoming);

    return {
        engine,
        inboundMessageHandler,
        handleIncoming,
        applyStoryBarrier,
        withEntityManager,
        validate,
        operations,
        input,
        incoming,
        story,
        repositories,
        repositoriesByToken,
        get transactionManager() {
            const transaction = entityManager.getTransactions()[0];
            if (!transaction) {
                throw new Error('No transaction has started');
            }
            return transaction;
        },
        entityManager,
        createEngine,
        send,
        logger,
    };
};

describe('PipelineEngine', () => {
    describe('constructor', () => {
        test('requires at least one operation', () => {
            const { entityManager, inboundMessageHandler, send, logger } = createHarness();

            expect(
                () =>
                    new PipelineEngine([], entityManager, inboundMessageHandler, { send }, logger),
            ).toThrow('PipelineEngine requires at least one operation to function.');
        });
    });

    describe('applyStoryBarrier', () => {
        test.each([false, true])(
            'passes both message groups to every operation and saves their statuses in the transaction (all behind: %p)',
            async (allBehind) => {
                const operations = [createOperation(), createOperation()];
                const h = createHarness(operations);
                h.story.storyBarrierAt = new Date('2026-01-02T00:00:00Z');
                const behind = [createLoggedMessage({ id: 2 }), createLoggedMessage({ id: 3 })];
                const accepted = allBehind
                    ? []
                    : [
                          createLoggedMessage({
                              id: 4,
                              createdAt: new Date('2026-01-03T00:00:00Z'),
                          }),
                          createLoggedMessage({
                              id: 5,
                              createdAt: new Date('2026-01-02T00:00:00Z'),
                          }),
                      ];
                const incoming = [...behind, ...accepted];
                h.repositories.messages.persistInbound.mockResolvedValue(incoming);
                const transactionRepositories = createRepositories(h.story);
                const transactionManager = createTestEntityManager({
                    ...h.repositoriesByToken,
                    [LoggedIOMessageRepository]: transactionRepositories.messages,
                });
                h.engine = h.createEngine({
                    ...h.entityManager,
                    runInTransaction<T>(action: (em: EntityManager) => Promise<T>): Promise<T> {
                        return action(transactionManager);
                    },
                });
                for (const operation of operations) {
                    operation.run.mockImplementation(() => {
                        expect(transactionRepositories.messages.markInvalid).not.toHaveBeenCalled();
                        expect(
                            transactionRepositories.messages.markAllSuccess,
                        ).not.toHaveBeenCalled();
                        return Promise.resolve({ stopProcessing: false });
                    });
                }

                await h.engine.handle(h.input);

                expect(h.applyStoryBarrier).toHaveBeenCalledWith(h.story, incoming);
                for (const operation of operations) {
                    expect(operation.run).toHaveBeenCalledWith({
                        story: h.story,
                        messages: accepted,
                        messagesBehindBarrier: behind,
                        logger: h.logger,
                        locale: createLocale('en'),
                    });
                }
                expect(transactionRepositories.messages.markAllSuccess.mock.calls).toEqual([
                    [accepted, { storyId: h.story.id }],
                ]);
                expect(transactionRepositories.messages.markInvalid.mock.calls).toEqual([
                    [
                        behind,
                        {
                            storyId: h.story.id,
                            statusReason: 'Message was created before story barrier',
                        },
                    ],
                ]);
                expect(h.repositories.messages.markAllSuccess).not.toHaveBeenCalled();
                expect(h.repositories.messages.markInvalid).not.toHaveBeenCalled();
            },
        );

        test('awaits the barrier result before running operations or starting a transaction', async () => {
            const h = createHarness();
            const started = Promise.withResolvers<undefined>();
            const completed =
                Promise.withResolvers<
                    Awaited<ReturnType<typeof h.inboundMessageHandler.applyStoryBarrier>>
                >();
            h.applyStoryBarrier.mockImplementationOnce(() => {
                started.resolve(undefined);
                return completed.promise;
            });

            const handling = h.engine.handle(h.input);
            await started.promise;

            expect(h.operations[0]?.run).not.toHaveBeenCalled();
            expect(h.entityManager.getTransactionCount()).toBe(0);
            completed.resolve({ messages: h.incoming, messagesBehindBarrier: [] });
            await handling;
        });

        test('logs barrier failures without running operations or starting a transaction', async () => {
            const h = createHarness();
            const error = new Error('Barrier failed');
            h.applyStoryBarrier.mockRejectedValueOnce(error);

            await expect(h.engine.handle(h.input)).rejects.toBe(error);

            expect(h.logger.getEntries()).toEqual([
                {
                    level: 'error',
                    message: 'Failed to apply story barrier',
                    error,
                    context: expect.objectContaining({ messages: h.incoming, storyId: h.story.id }),
                },
            ]);
            expect(h.operations[0]?.run).not.toHaveBeenCalled();
            expect(h.entityManager.getTransactionCount()).toBe(0);
            expect(h.send).not.toHaveBeenCalled();
        });

        test('awaits the invalid status update before saving replies and sending them', async () => {
            const h = createHarness();
            h.story.storyBarrierAt = new Date('2026-01-02T00:00:00Z');
            const started = Promise.withResolvers<undefined>();
            const completed = Promise.withResolvers<undefined>();
            h.repositories.messages.markInvalid.mockImplementationOnce(() => {
                started.resolve(undefined);
                return completed.promise;
            });
            h.repositories.messages.persistOutbound.mockResolvedValue([
                createLoggedMessage({ id: 10, type: 'outbound' }),
            ]);

            const handling = h.engine.handle(h.input);
            await started.promise;

            expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledWith([], {
                storyId: h.story.id,
            });
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            expect(h.send).not.toHaveBeenCalled();
            completed.resolve(undefined);
            await handling;
            expect(h.send).toHaveBeenCalledTimes(1);
        });

        test('propagates invalid status failures without sending replies or processing internal messages', async () => {
            const h = createHarness([
                createOperation({ stopProcessing: false, internalMessages: ['Follow-up'] }),
            ]);
            h.story.storyBarrierAt = new Date('2026-01-02T00:00:00Z');
            const error = new Error('Invalid status failed');
            h.repositories.messages.markInvalid.mockRejectedValueOnce(error);

            await expect(h.engine.handle(h.input)).rejects.toBe(error);

            expect(h.logger.getEntries()).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ message: 'Pipeline updates failed', error }),
                ]),
            );
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            expect(h.handleIncoming).toHaveBeenCalledTimes(1);
            expect(h.send).not.toHaveBeenCalled();
        });
    });

    describe('handle', () => {
        test.each([false, true])(
            'passes the original input to the inbound handler (batch: %p)',
            async (batch) => {
                const h = createHarness();
                const input = batch ? [createMessage('two'), h.input] : h.input;

                await h.engine.handle(input);

                expect(h.handleIncoming).toHaveBeenCalledTimes(1);
                expect(h.handleIncoming.mock.calls[0]?.[0]).toBe(input);
                expect(h.repositories.messages.persistInbound).toHaveBeenCalledTimes(1);
                expect(h.repositories.messages.persistInbound).toHaveBeenCalledWith(
                    batch ? input : [input],
                );
                expect(
                    h.repositories.stories.findOrCreateActiveStoryForContextId,
                ).toHaveBeenCalledTimes(1);
                expect(
                    h.repositories.stories.findOrCreateActiveStoryForContextId,
                ).toHaveBeenCalledWith(h.input.contextId);
                expect(h.operations[0]?.run).toHaveBeenCalledTimes(1);
                expect(h.repositories.messages.markInvalid.mock.calls).toEqual([
                    [
                        [],
                        {
                            storyId: h.story.id,
                            statusReason: 'Message was created before story barrier',
                        },
                    ],
                ]);
                expect(h.operations[0]?.run).toHaveBeenCalledWith({
                    story: h.story,
                    messages: h.incoming,
                    messagesBehindBarrier: [],
                    logger: h.logger,
                    locale: createLocale('en'),
                });
            },
        );

        test('logs processing and operation results with accumulated child context', async () => {
            const operation = createOperation();
            const h = createHarness([operation]);

            await h.engine.handle(h.input);

            const context = {
                source: 'PipelineEngine',
                runId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
                contextId: h.input.contextId,
                storyId: h.story.id,
                locale: createLocale('en'),
            };
            const operationContext = {
                story: h.story,
                messages: h.incoming,
                messagesBehindBarrier: [],
                locale: createLocale('en'),
            };
            const pipelineResult = {
                chapters: [],
                characters: [],
                places: [],
                outboundMessages: [],
                internalMessages: [],
                llmConversationMessages: [],
                updatedStory: h.story,
            };
            expect(h.logger.getEntries()).toEqual([
                {
                    level: 'info',
                    message: 'Start message processing',
                    context: { ...context, messages: h.incoming, messagesBehindBarrier: [] },
                },
                {
                    level: 'info',
                    message: 'Operation started',
                    context: { ...context, operation: 'Object', context: operationContext },
                },
                {
                    level: 'info',
                    message: 'Operation completed',
                    context: {
                        ...context,
                        operation: 'Object',
                        context: operationContext,
                        result: { stopProcessing: false },
                    },
                },
                {
                    level: 'info',
                    message: 'Message processing completed',
                    context: { ...context, operation: 'Object', pipelineResult },
                },
            ]);
        });

        test('stops when the inbound handler returns no messages', async () => {
            const h = createHarness();
            h.handleIncoming.mockResolvedValue({
                messages: [],
                contextId: h.input.contextId,
                locale: undefined,
            });

            await h.engine.handle([]);

            expect(h.handleIncoming).toHaveBeenCalledWith([]);
            expect(h.entityManager.getRepositoryRequests()).toEqual([]);
            expect(h.operations[0]?.run).not.toHaveBeenCalled();
            expect(h.entityManager.getTransactionCount()).toBe(0);
            expect(h.withEntityManager).not.toHaveBeenCalled();
            expect(h.send).not.toHaveBeenCalled();
            expect(h.logger.getEntries()).toEqual([
                {
                    level: 'warn',
                    message: 'No messages found to process',
                    context: expect.objectContaining({
                        message: [],
                        contextId: h.input.contextId,
                        locale: undefined,
                    }),
                },
            ]);
        });

        test.each(['invalid', 'fail', 'success'] as const)(
            'uses the inbound handler result without filtering it again (status: %s)',
            async (status) => {
                const h = createHarness();
                const handled = createLoggedMessage({ id: 2, status });
                const outbound = createLoggedMessage({ id: 3, type: 'outbound' });
                const other = createLoggedMessage({ id: 4 });
                const messages = [handled, ...h.incoming, outbound, other];
                h.handleIncoming.mockResolvedValue({
                    messages,
                    contextId: h.input.contextId,
                    locale: createLocale('en'),
                });

                await h.engine.handle(h.input);

                expect(h.operations[0]?.run).toHaveBeenCalledWith({
                    story: h.story,
                    messages,
                    messagesBehindBarrier: [],
                    logger: h.logger,
                    locale: createLocale('en'),
                });
                expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledTimes(1);
                expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledWith(messages, {
                    storyId: h.story.id,
                });
                expect(h.logger.getEntries().filter((entry) => entry.level === 'warn')).toEqual([]);
            },
        );

        test('stops when the inbound handler returns no context ID', async () => {
            const h = createHarness();
            h.handleIncoming.mockResolvedValue({
                messages: h.incoming,
                contextId: undefined,
                locale: createLocale('en'),
            });

            await h.engine.handle(h.input);

            expect(h.entityManager.getRepositoryRequests()).toEqual([]);
            expect(h.operations[0]?.run).not.toHaveBeenCalled();
            expect(h.entityManager.getTransactionCount()).toBe(0);
            expect(h.send).not.toHaveBeenCalled();
            expect(h.logger.getEntries()).toEqual([
                {
                    level: 'warn',
                    message: 'No context ID found in messages',
                    context: expect.objectContaining({
                        message: h.input,
                        contextId: undefined,
                        locale: createLocale('en'),
                    }),
                },
            ]);
        });

        test('uses the context ID supplied by the inbound handler to look up the story', async () => {
            const h = createHarness();
            const contextId = createId('persisted-context');
            h.handleIncoming.mockResolvedValue({
                messages: h.incoming,
                contextId,
                locale: createLocale('en'),
            });

            await h.engine.handle(h.input);

            expect(
                h.repositories.stories.findOrCreateActiveStoryForContextId,
            ).toHaveBeenCalledTimes(1);
            expect(h.repositories.stories.findOrCreateActiveStoryForContextId).toHaveBeenCalledWith(
                contextId,
            );
        });

        test.each([createLocale('cs'), undefined])(
            'passes the locale supplied by the inbound handler to every operation (%p)',
            async (locale) => {
                const operations = [createOperation(), createOperation()];
                const h = createHarness(operations);
                h.handleIncoming.mockResolvedValue({
                    messages: h.incoming,
                    contextId: h.input.contextId,
                    locale,
                });

                await h.engine.handle(h.input);

                for (const operation of operations) {
                    expect(operation.run).toHaveBeenCalledTimes(1);
                    expect(operation.run).toHaveBeenCalledWith({
                        story: h.story,
                        messages: h.incoming,
                        messagesBehindBarrier: [],
                        logger: h.logger,
                        locale,
                    });
                }
            },
        );

        test('processes only messages accepted by the inbound handler validator', async () => {
            const h = createHarness();
            const rejected = createMessage('rejected');
            const messages = [
                createLoggedMessage({ id: 3, locale: null }),
                createLoggedMessage({ id: 4, locale: createLocale('cs') }),
            ];
            h.repositories.messages.persistInbound.mockResolvedValue(messages);
            h.validate.mockResolvedValue({
                validItems: [{ message: h.input, isVallid: true, error: null }],
                invalidItems: [{ message: rejected, isVallid: false, error: 'Rejected' }],
            });

            await h.engine.handle([rejected, h.input]);

            expect(h.operations[0]?.run).toHaveBeenCalledWith({
                story: h.story,
                messages,
                messagesBehindBarrier: [],
                logger: h.logger,
                locale: createLocale('cs'),
            });
            expect(h.repositories.messages.persistInbound).toHaveBeenCalledWith([h.input]);
            expect(h.repositories.messages.markInvalid.mock.calls).toEqual([
                [
                    [],
                    {
                        storyId: h.story.id,
                        statusReason: 'Message was created before story barrier',
                    },
                ],
            ]);
            expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledWith(messages, {
                storyId: h.story.id,
            });
        });

        test('awaits operations sequentially and passes each the accumulated story changes', async () => {
            const pending = Promise.withResolvers<PipelineOperationResult>();
            const started = Promise.withResolvers<undefined>();
            const first = createOperation();
            first.run.mockImplementation(() => {
                started.resolve(undefined);
                return pending.promise;
            });
            const second = createOperation({
                stopProcessing: false,
                storyChanges: { status: 'closed' },
            });
            const third = createOperation();
            const h = createHarness([first, second, third]);
            const handling = h.engine.handle(h.input);
            await started.promise;

            expect(second.run).not.toHaveBeenCalled();
            expect(h.entityManager.getTransactionCount()).toBe(0);
            pending.resolve({
                stopProcessing: false,
                storyChanges: { status: 'in-progress' },
            });
            await handling;

            expect(second.run).toHaveBeenCalledTimes(1);
            expect(second.run).toHaveBeenCalledWith({
                story: {
                    ...h.story,
                    status: 'in-progress',
                },
                messages: h.incoming,
                messagesBehindBarrier: [],
                logger: h.logger,
                locale: createLocale('en'),
            });
            const updatedStory: Story = {
                ...h.story,
                status: 'closed',
            };
            expect(third.run).toHaveBeenCalledTimes(1);
            expect(third.run).toHaveBeenCalledWith({
                story: updatedStory,
                messages: h.incoming,
                messagesBehindBarrier: [],
                logger: h.logger,
                locale: createLocale('en'),
            });
            expect(h.repositories.stories.update).toHaveBeenCalledTimes(1);
            expect(h.repositories.stories.update).toHaveBeenCalledWith(updatedStory);
            expect(h.story.status).toBe('new');
            expect(h.story.contextId).toBe(h.input.contextId);
        });

        test.each([false, true])(
            'converts internal messages in operation order using the operation context (stop early: %p)',
            async (stopProcessing) => {
                const last = createOperation({
                    stopProcessing: false,
                    internalMessages: ['Last internal message'],
                });
                const h = createHarness([
                    createOperation({
                        stopProcessing: false,
                        internalMessages: ['First internal message'],
                    }),
                    createOperation(),
                    createOperation({
                        stopProcessing,
                        internalMessages: ['Second internal message', ''],
                    }),
                    last,
                ]);
                const locale = createLocale('de-DE');
                h.handleIncoming
                    .mockResolvedValueOnce({
                        messages: h.incoming,
                        contextId: h.input.contextId,
                        locale,
                    })
                    .mockResolvedValueOnce({ messages: [], contextId: h.input.contextId, locale });

                await h.engine.handle(h.input);

                expect(last.run).toHaveBeenCalledTimes(stopProcessing ? 0 : 1);
                const contents = ['First internal message', 'Second internal message', ''];
                if (!stopProcessing) {
                    contents.push('Last internal message');
                }
                const completion = h.logger
                    .getEntries()
                    .find((entry) => entry.message === 'Message processing completed');
                expect(completion?.context['pipelineResult']).toEqual(
                    expect.objectContaining({
                        internalMessages: contents.map((content) => ({
                            type: 'internal',
                            messageContextId: expect.stringMatching(
                                /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
                            ),
                            contextId: h.story.contextId,
                            userId: createId('internal'),
                            content,
                            locale,
                            createdAt: expect.any(Date),
                        })),
                    }),
                );
            },
        );

        test('recursively processes internal message batches until operations produce none', async () => {
            const operation = createOperation();
            operation.run
                .mockResolvedValueOnce({
                    stopProcessing: true,
                    internalMessages: ['First internal message', 'Second internal message'],
                })
                .mockResolvedValueOnce({
                    stopProcessing: false,
                    internalMessages: ['Follow-up internal message'],
                });
            const h = createHarness([operation]);
            const handle = jest.spyOn(h.engine, 'handle');
            let nextLogId = 1;
            h.repositories.messages.persistInbound.mockImplementation((messages) =>
                Promise.resolve(
                    (Array.isArray(messages) ? messages : [messages]).map((message) =>
                        createLoggedMessage({ ...message, id: nextLogId++ }),
                    ),
                ),
            );

            await h.engine.handle(h.input);

            expect(handle).toHaveBeenCalledTimes(3);
            expect(handle).toHaveBeenNthCalledWith(2, [
                expect.objectContaining({ type: 'internal', content: 'First internal message' }),
                expect.objectContaining({ type: 'internal', content: 'Second internal message' }),
            ]);
            expect(handle).toHaveBeenNthCalledWith(3, [
                expect.objectContaining({
                    type: 'internal',
                    content: 'Follow-up internal message',
                }),
            ]);
            expect(h.handleIncoming.mock.calls).toEqual(handle.mock.calls);
            expect(h.repositories.messages.persistInbound.mock.calls).toEqual(
                handle.mock.calls.map(([input]) => [Array.isArray(input) ? input : [input]]),
            );
            const recursionLogs = h.logger
                .getEntries()
                .filter((entry) => entry.message === 'Recoursively handling internal messages');
            expect(recursionLogs).toEqual([
                {
                    level: 'info',
                    message: 'Recoursively handling internal messages',
                    context: expect.objectContaining({
                        internalMessages: handle.mock.calls[1]?.[0],
                    }),
                },
                {
                    level: 'info',
                    message: 'Recoursively handling internal messages',
                    context: expect.objectContaining({
                        internalMessages: handle.mock.calls[2]?.[0],
                    }),
                },
            ]);
            expect(operation.run).toHaveBeenCalledTimes(3);
            expect(operation.run).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({
                    messages: [
                        expect.objectContaining({
                            type: 'internal',
                            content: 'First internal message',
                        }),
                        expect.objectContaining({
                            type: 'internal',
                            content: 'Second internal message',
                        }),
                    ],
                }),
            );
            expect(operation.run).toHaveBeenNthCalledWith(
                3,
                expect.objectContaining({
                    messages: [
                        expect.objectContaining({
                            type: 'internal',
                            content: 'Follow-up internal message',
                        }),
                    ],
                }),
            );
            expect(h.entityManager.getTransactionCount()).toBe(3);
            expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledTimes(3);
        });

        test.each(['storage', 'delivery', 'internal persistence'] as const)(
            'propagates %s failures without further internal processing',
            async (stage) => {
                const h = createHarness([
                    createOperation({
                        stopProcessing: false,
                        internalMessages: ['Internal message'],
                    }),
                ]);
                const handle = jest.spyOn(h.engine, 'handle');
                const error = new Error(`Failed ${stage}`);
                if (stage === 'storage') {
                    h.repositories.stories.update.mockRejectedValueOnce(error);
                } else if (stage === 'delivery') {
                    h.repositories.messages.persistOutbound.mockResolvedValueOnce([
                        createLoggedMessage({ id: 10, type: 'outbound', messageContextId: null }),
                    ]);
                    h.send.mockRejectedValueOnce(error);
                } else {
                    h.repositories.messages.persistInbound
                        .mockResolvedValueOnce(h.incoming)
                        .mockRejectedValueOnce(error);
                }

                await expect(h.engine.handle(h.input)).rejects.toBe(error);

                expect(handle).toHaveBeenCalledTimes(stage === 'internal persistence' ? 2 : 1);
                expect(h.handleIncoming).toHaveBeenCalledTimes(
                    stage === 'internal persistence' ? 2 : 1,
                );
                expect(h.operations[0]?.run).toHaveBeenCalledTimes(1);
                expect(h.entityManager.getTransactionCount()).toBe(1);
            },
        );

        test.each([false, true])(
            'collects outbound messages in operation order (stop early: %p)',
            async (stopProcessing) => {
                const firstReply: NonNullable<PipelineOperationResult['outboundMessages']>[number] =
                    {
                        content: 'First reply.',
                    };
                const secondReply: NonNullable<
                    PipelineOperationResult['outboundMessages']
                >[number] = {
                    content: 'Second reply.',
                };
                const first = createOperation({
                    stopProcessing: false,
                    outboundMessages: [firstReply],
                });
                const second = createOperation({
                    stopProcessing,
                    outboundMessages: [secondReply],
                    storyChanges: { status: 'closed' },
                });
                const third = createOperation();
                const h = createHarness([first, second, third]);
                const loggedReplies = [
                    createLoggedMessage({
                        ...firstReply,
                        id: 10,
                        type: 'outbound',
                        messageContextId: null,
                        userId: null,
                        storyId: h.story.id,
                    }),
                    createLoggedMessage({
                        ...secondReply,
                        id: 11,
                        type: 'outbound',
                        messageContextId: null,
                        userId: null,
                        storyId: h.story.id,
                    }),
                ];
                h.repositories.messages.persistOutbound.mockResolvedValue(loggedReplies);

                await h.engine.handle(h.input);

                const updatedStory: Story = { ...h.story, status: 'closed' };
                expect(first.run).toHaveBeenCalledTimes(1);
                expect(second.run).toHaveBeenCalledTimes(1);
                expect(third.run).toHaveBeenCalledTimes(stopProcessing ? 0 : 1);
                expect(h.repositories.stories.update).toHaveBeenCalledTimes(1);
                expect(h.repositories.stories.update).toHaveBeenCalledWith(updatedStory);
                expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledTimes(1);
                expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledWith(h.incoming, {
                    storyId: updatedStory.id,
                });
                expect(h.repositories.messages.persistOutbound).toHaveBeenCalledTimes(1);
                expect(h.repositories.messages.persistOutbound).toHaveBeenCalledWith(
                    [firstReply, secondReply].map((reply) => ({
                        ...reply,
                        contextId: h.story.contextId,
                    })),
                    { storyId: updatedStory.id },
                );
                expect(h.send).toHaveBeenCalledTimes(2);
                expect(h.send).toHaveBeenNthCalledWith(1, {
                    ...firstReply,
                    contextId: h.story.contextId,
                    messageLocalId: createId(10),
                });
                expect(h.send).toHaveBeenNthCalledWith(2, {
                    ...secondReply,
                    contextId: h.story.contextId,
                    messageLocalId: createId(11),
                });
                expect(h.transactionManager.getRepositoryRequests()).toContain(
                    LoggedIOMessageRepository,
                );
                expect(
                    h.logger.getEntries().filter((entry) => entry.message === 'Pipeline stopped'),
                ).toHaveLength(stopProcessing ? 1 : 0);
            },
        );

        test.each([false, true])(
            'collects and persists LLM conversation messages in operation order with the story ID (stop early: %p)',
            async (stopProcessing) => {
                const messages: NonNullable<PipelineOperationResult['llmConversationMessages']> = [
                    {
                        role: 'user',
                        text: 'Start the story.',
                        conversationType: 'narration',
                        createdAt: new Date('2026-01-01T00:00:00Z'),
                    },
                    {
                        role: 'assistant',
                        text: 'The story begins.',
                        conversationType: 'narration',
                        createdAt: new Date('2026-01-01T00:00:01Z'),
                    },
                    {
                        role: 'user',
                        text: 'Continue the story.',
                        conversationType: 'narration',
                        createdAt: new Date('2026-01-01T00:00:02Z'),
                    },
                    {
                        role: 'assistant',
                        text: 'The story continues.',
                        conversationType: 'narration',
                        createdAt: new Date('2026-01-01T00:00:03Z'),
                    },
                ];
                const last = createOperation({
                    stopProcessing: false,
                    llmConversationMessages: messages.slice(3),
                });
                const h = createHarness([
                    createOperation({
                        stopProcessing: false,
                        llmConversationMessages: messages.slice(0, 2),
                    }),
                    createOperation(),
                    createOperation({
                        stopProcessing,
                        llmConversationMessages: messages.slice(2, 3),
                    }),
                    last,
                ]);

                await h.engine.handle(h.input);

                expect(last.run).toHaveBeenCalledTimes(stopProcessing ? 0 : 1);
                const completion = h.logger
                    .getEntries()
                    .find((entry) => entry.message === 'Message processing completed');
                expect(completion?.context['pipelineResult']).toEqual({
                    chapters: [],
                    characters: [],
                    places: [],
                    updatedStory: h.story,
                    outboundMessages: [],
                    internalMessages: [],
                    llmConversationMessages: messages
                        .slice(0, stopProcessing ? 3 : 4)
                        .map((message) => ({ ...message, storyId: h.story.id })),
                });
                expect(messages.every((message) => !('storyId' in message))).toBe(true);
                expect(h.transactionManager.getRepositoryRequests()).toEqual([
                    StoryRepository,
                    LoggedIOMessageRepository,
                    LoggedIOMessageRepository,
                    LLMConversationMessageRepository,
                    CharacterRepository,
                    PlaceRepository,
                    ChapterRepository,
                    LoggedIOMessageRepository,
                ]);
                expect(h.repositories.conversations.create).toHaveBeenCalledTimes(1);
                expect(h.repositories.conversations.create).toHaveBeenCalledWith(
                    messages
                        .slice(0, stopProcessing ? 3 : 4)
                        .map((message) => ({ ...message, storyId: h.story.id })),
                );
                expect(h.entityManager.getRepositoryRequests()).not.toContain(
                    LLMConversationMessageRepository,
                );
                expect(h.repositories.messages.persistOutbound).toHaveBeenCalledWith([], {
                    storyId: h.story.id,
                });
                expect(h.send).not.toHaveBeenCalled();
            },
        );

        test.each([false, true])(
            'creates characters in bulk and updates existing characters individually for the current story (stop early: %p)',
            async (stopProcessing) => {
                const newCharacter = { name: 'Ada', description: 'A traveler.', userId: null };
                const existingCharacter = {
                    ...newCharacter,
                    id: 0,
                    name: 'Bram',
                    userId: createId('user-bram'),
                };
                const laterCharacter = { ...newCharacter, name: 'Clara' };
                const last = createOperation({
                    stopProcessing: false,
                    characters: [laterCharacter],
                });
                const firstCharacters = Object.freeze([
                    Object.freeze(newCharacter),
                    Object.freeze(existingCharacter),
                ]);
                const h = createHarness([
                    createOperation({ stopProcessing: false, characters: firstCharacters }),
                    createOperation(),
                    createOperation({
                        stopProcessing,
                        characters: [{ ...existingCharacter, id: 12 }],
                    }),
                    last,
                ]);

                await h.engine.handle(h.input);

                expect(last.run).toHaveBeenCalledTimes(stopProcessing ? 0 : 1);
                expect(h.repositories.characters.create).toHaveBeenCalledTimes(1);
                expect(h.repositories.characters.create).toHaveBeenCalledWith(
                    (stopProcessing ? [newCharacter] : [newCharacter, laterCharacter]).map(
                        (character) => ({ ...character, storyId: h.story.id }),
                    ),
                );
                expect(h.repositories.characters.update.mock.calls).toEqual([
                    [{ ...existingCharacter, storyId: h.story.id }],
                    [{ ...existingCharacter, id: 12, storyId: h.story.id }],
                ]);
                expect(h.entityManager.getRepositoryRequests()).not.toContain(CharacterRepository);
                expect(firstCharacters.every((character) => !('storyId' in character))).toBe(true);
            },
        );

        test('waits for character creation and each update before persisting outgoing messages', async () => {
            const character = { name: 'Ada', description: 'A traveler.', userId: null };
            const h = createHarness([
                createOperation({
                    stopProcessing: false,
                    characters: [character, { ...character, id: 1 }, { ...character, id: 2 }],
                }),
            ]);
            const createStarted = Promise.withResolvers<undefined>();
            const created = Promise.withResolvers<Character[]>();
            const updateStarted = Promise.withResolvers<undefined>();
            const updated = Promise.withResolvers<undefined>();
            h.repositories.characters.create.mockImplementationOnce(() => {
                createStarted.resolve(undefined);
                return created.promise;
            });
            h.repositories.characters.update.mockImplementationOnce(() => {
                updateStarted.resolve(undefined);
                return updated.promise;
            });

            const handling = h.engine.handle(h.input);
            await createStarted.promise;
            expect(h.repositories.characters.update).not.toHaveBeenCalled();
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            created.resolve([]);
            await updateStarted.promise;
            expect(h.repositories.characters.update).toHaveBeenCalledTimes(1);
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            updated.resolve(undefined);
            await handling;

            expect(h.repositories.characters.update).toHaveBeenCalledTimes(2);
            expect(h.repositories.messages.persistOutbound).toHaveBeenCalledTimes(1);
        });

        test.each(['lookup', 'create', 'update'] as const)(
            'propagates character persistence failures without sending outgoing messages: %s',
            async (stage) => {
                const h = createHarness([
                    createOperation({
                        stopProcessing: false,
                        characters: [
                            { name: 'Ada', description: 'A traveler.', userId: null, id: 1 },
                            { name: 'Bram', description: 'A guide.', userId: null, id: 2 },
                        ],
                        outboundMessages: [{ content: 'Reply.' }],
                    }),
                ]);
                const error = new Error(
                    stage === 'lookup'
                        ? `Unexpected repository: ${String(CharacterRepository)}`
                        : `Character ${stage} failed`,
                );
                if (stage === 'lookup') {
                    Reflect.deleteProperty(h.repositoriesByToken, CharacterRepository);
                } else {
                    h.repositories.characters[stage].mockRejectedValueOnce(error);
                }

                await expect(h.engine.handle(h.input)).rejects.toThrow(error);

                expect(h.repositories.characters.update).toHaveBeenCalledTimes(
                    stage === 'update' ? 1 : 0,
                );
                expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
                expect(h.send).not.toHaveBeenCalled();
                expect(h.logger.getEntries()).toEqual(
                    expect.arrayContaining([
                        expect.objectContaining({
                            level: 'error',
                            message: 'Pipeline updates failed',
                            error,
                        }),
                    ]),
                );
            },
        );

        test.each([false, true])(
            'creates places in bulk and updates existing places individually for the current story (stop early: %p)',
            async (stopProcessing) => {
                const newPlace = Object.freeze({ name: 'Harbor', description: 'A busy port.' });
                const existingPlace = Object.freeze({ ...newPlace, id: 0, name: 'Forest' });
                const laterPlace = { ...newPlace, name: 'Castle' };
                const last = createOperation({ stopProcessing: false, places: [laterPlace] });
                const h = createHarness([
                    createOperation({ stopProcessing: false, places: [newPlace, existingPlace] }),
                    createOperation(),
                    createOperation({ stopProcessing, places: [{ ...existingPlace, id: 12 }] }),
                    last,
                ]);

                await h.engine.handle(h.input);

                expect(last.run).toHaveBeenCalledTimes(stopProcessing ? 0 : 1);
                expect(h.repositories.places.create).toHaveBeenCalledTimes(1);
                expect(h.repositories.places.create).toHaveBeenCalledWith(
                    (stopProcessing ? [newPlace] : [newPlace, laterPlace]).map((place) => ({
                        ...place,
                        storyId: h.story.id,
                    })),
                );
                expect(h.repositories.places.update.mock.calls).toEqual([
                    [{ ...existingPlace, storyId: h.story.id }],
                    [{ ...existingPlace, id: 12, storyId: h.story.id }],
                ]);
                expect(h.entityManager.getRepositoryRequests()).not.toContain(PlaceRepository);
                expect(newPlace).toEqual({ name: 'Harbor', description: 'A busy port.' });
                expect(existingPlace).toEqual({
                    name: 'Forest',
                    description: 'A busy port.',
                    id: 0,
                });
                const completion = h.logger
                    .getEntries()
                    .find((entry) => entry.message === 'Message processing completed');
                expect(completion?.context['pipelineResult']).toEqual(
                    expect.objectContaining({
                        places: [
                            newPlace,
                            existingPlace,
                            { ...existingPlace, id: 12 },
                            ...(stopProcessing ? [] : [laterPlace]),
                        ].map((place) => ({ ...place, storyId: h.story.id })),
                    }),
                );
            },
        );

        test('waits for place creation and each update before persisting outgoing messages', async () => {
            const place = { name: 'Harbor', description: 'A busy port.' };
            const h = createHarness([
                createOperation({
                    stopProcessing: false,
                    places: [place, { ...place, id: 1 }, { ...place, id: 2 }],
                }),
            ]);
            const createStarted = Promise.withResolvers<undefined>();
            const created = Promise.withResolvers<Place[]>();
            const firstUpdateStarted = Promise.withResolvers<undefined>();
            const firstUpdated = Promise.withResolvers<undefined>();
            const secondUpdateStarted = Promise.withResolvers<undefined>();
            const secondUpdated = Promise.withResolvers<undefined>();
            h.repositories.places.create.mockImplementationOnce(() => {
                createStarted.resolve(undefined);
                return created.promise;
            });
            h.repositories.places.update
                .mockImplementationOnce(() => {
                    firstUpdateStarted.resolve(undefined);
                    return firstUpdated.promise;
                })
                .mockImplementationOnce(() => {
                    secondUpdateStarted.resolve(undefined);
                    return secondUpdated.promise;
                });

            const handling = h.engine.handle(h.input);
            await createStarted.promise;
            expect(h.repositories.places.update).not.toHaveBeenCalled();
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            created.resolve([]);
            await firstUpdateStarted.promise;
            expect(h.repositories.places.update).toHaveBeenCalledTimes(1);
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            firstUpdated.resolve(undefined);
            await secondUpdateStarted.promise;
            expect(h.repositories.places.update).toHaveBeenCalledTimes(2);
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            secondUpdated.resolve(undefined);
            await handling;

            expect(h.repositories.messages.persistOutbound).toHaveBeenCalledTimes(1);
        });

        test.each(['lookup', 'create', 'update'] as const)(
            'propagates place persistence failures without sending outgoing messages: %s',
            async (stage) => {
                const h = createHarness([
                    createOperation({
                        stopProcessing: false,
                        places: [
                            { name: 'Harbor', description: 'A busy port.' },
                            { name: 'Forest', description: 'An old forest.', id: 1 },
                            { name: 'Castle', description: 'A ruined castle.', id: 2 },
                        ],
                        outboundMessages: [{ content: 'Reply.' }],
                    }),
                ]);
                const error = new Error(
                    stage === 'lookup'
                        ? `Unexpected repository: ${String(PlaceRepository)}`
                        : `Place ${stage} failed`,
                );
                if (stage === 'lookup') {
                    Reflect.deleteProperty(h.repositoriesByToken, PlaceRepository);
                } else {
                    h.repositories.places[stage].mockRejectedValueOnce(error);
                }

                await expect(h.engine.handle(h.input)).rejects.toThrow(error);

                expect(h.repositories.places.update).toHaveBeenCalledTimes(
                    stage === 'update' ? 1 : 0,
                );
                expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
                expect(h.send).not.toHaveBeenCalled();
                expect(h.logger.getEntries()).toEqual(
                    expect.arrayContaining([
                        expect.objectContaining({
                            level: 'error',
                            message: 'Pipeline updates failed',
                            error,
                        }),
                    ]),
                );
            },
        );

        test.each([false, true])(
            'creates chapters in bulk and updates existing chapters individually for the current story (stop early: %p)',
            async (stopProcessing) => {
                const newChapter = Object.freeze({
                    name: 'Arrival',
                    plannedStart: 'A busy port.',
                    plannedTarget: 'Reach the destination.',
                });
                const existingChapter = Object.freeze({ ...newChapter, id: 0, name: 'Journey' });
                const laterChapter = { ...newChapter, name: 'Revelation' };
                const last = createOperation({ stopProcessing: false, chapters: [laterChapter] });
                const h = createHarness([
                    createOperation({
                        stopProcessing: false,
                        chapters: [newChapter, existingChapter],
                    }),
                    createOperation(),
                    createOperation({ stopProcessing, chapters: [{ ...existingChapter, id: 12 }] }),
                    last,
                ]);

                await h.engine.handle(h.input);

                expect(last.run).toHaveBeenCalledTimes(stopProcessing ? 0 : 1);
                expect(h.repositories.chapters.create).toHaveBeenCalledTimes(1);
                expect(h.repositories.chapters.create).toHaveBeenCalledWith(
                    (stopProcessing ? [newChapter] : [newChapter, laterChapter]).map((chapter) => ({
                        ...chapter,
                        storyId: h.story.id,
                    })),
                );
                expect(h.repositories.chapters.update.mock.calls).toEqual([
                    [{ ...existingChapter, storyId: h.story.id }],
                    [{ ...existingChapter, id: 12, storyId: h.story.id }],
                ]);
                expect(h.entityManager.getRepositoryRequests()).not.toContain(ChapterRepository);
                expect(newChapter).toEqual({
                    name: 'Arrival',
                    plannedStart: 'A busy port.',
                    plannedTarget: 'Reach the destination.',
                });
                expect(existingChapter).toEqual({
                    name: 'Journey',
                    plannedStart: 'A busy port.',
                    plannedTarget: 'Reach the destination.',
                    id: 0,
                });
                const completion = h.logger
                    .getEntries()
                    .find((entry) => entry.message === 'Message processing completed');
                expect(completion?.context['pipelineResult']).toEqual(
                    expect.objectContaining({
                        chapters: [
                            newChapter,
                            existingChapter,
                            { ...existingChapter, id: 12 },
                            ...(stopProcessing ? [] : [laterChapter]),
                        ].map((chapter) => ({ ...chapter, storyId: h.story.id })),
                    }),
                );
            },
        );

        test('waits for chapter creation and each update before persisting outgoing messages', async () => {
            const chapter = {
                name: 'Arrival',
                plannedStart: 'A busy port.',
                plannedTarget: 'Reach the destination.',
            };
            const h = createHarness([
                createOperation({
                    stopProcessing: false,
                    chapters: [chapter, { ...chapter, id: 1 }, { ...chapter, id: 2 }],
                }),
            ]);
            const createStarted = Promise.withResolvers<undefined>();
            const created = Promise.withResolvers<Chapter[]>();
            const firstUpdateStarted = Promise.withResolvers<undefined>();
            const firstUpdated = Promise.withResolvers<undefined>();
            const secondUpdateStarted = Promise.withResolvers<undefined>();
            const secondUpdated = Promise.withResolvers<undefined>();
            h.repositories.chapters.create.mockImplementationOnce(() => {
                createStarted.resolve(undefined);
                return created.promise;
            });
            h.repositories.chapters.update
                .mockImplementationOnce(() => {
                    firstUpdateStarted.resolve(undefined);
                    return firstUpdated.promise;
                })
                .mockImplementationOnce(() => {
                    secondUpdateStarted.resolve(undefined);
                    return secondUpdated.promise;
                });

            const handling = h.engine.handle(h.input);
            await createStarted.promise;
            expect(h.repositories.chapters.update).not.toHaveBeenCalled();
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            created.resolve([]);
            await firstUpdateStarted.promise;
            expect(h.repositories.chapters.update).toHaveBeenCalledTimes(1);
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            firstUpdated.resolve(undefined);
            await secondUpdateStarted.promise;
            expect(h.repositories.chapters.update).toHaveBeenCalledTimes(2);
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            secondUpdated.resolve(undefined);
            await handling;

            expect(h.repositories.messages.persistOutbound).toHaveBeenCalledTimes(1);
        });

        test.each(['lookup', 'create', 'update'] as const)(
            'propagates chapter persistence failures without sending outgoing messages: %s',
            async (stage) => {
                const h = createHarness([
                    createOperation({
                        stopProcessing: false,
                        chapters: [
                            {
                                name: 'Arrival',
                                plannedStart: 'A busy port.',
                                plannedTarget: 'Reach the destination.',
                            },
                            {
                                name: 'Journey',
                                plannedStart: 'An old forest.',
                                plannedTarget: 'Reach the destination.',
                                id: 1,
                            },
                            {
                                name: 'Revelation',
                                plannedStart: 'A ruined castle.',
                                plannedTarget: 'Reach the destination.',
                                id: 2,
                            },
                        ],
                        outboundMessages: [{ content: 'Reply.' }],
                    }),
                ]);
                const error = new Error(
                    stage === 'lookup'
                        ? `Unexpected repository: ${String(ChapterRepository)}`
                        : `Chapter ${stage} failed`,
                );
                if (stage === 'lookup') {
                    Reflect.deleteProperty(h.repositoriesByToken, ChapterRepository);
                } else {
                    h.repositories.chapters[stage].mockRejectedValueOnce(error);
                }

                await expect(h.engine.handle(h.input)).rejects.toThrow(error);

                expect(h.repositories.chapters.update).toHaveBeenCalledTimes(
                    stage === 'update' ? 1 : 0,
                );
                expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
                expect(h.send).not.toHaveBeenCalled();
                expect(h.logger.getEntries()).toEqual(
                    expect.arrayContaining([
                        expect.objectContaining({
                            level: 'error',
                            message: 'Pipeline updates failed',
                            error,
                        }),
                    ]),
                );
            },
        );

        test('updates the unchanged story and completes all persistence steps when operations produce no output', async () => {
            const h = createHarness();

            await h.engine.handle(h.input);

            expect(h.entityManager.getTransactionCount()).toBe(1);
            expect(h.transactionManager.getRepositoryRequests()).toEqual([
                StoryRepository,
                LoggedIOMessageRepository,
                LoggedIOMessageRepository,
                LLMConversationMessageRepository,
                CharacterRepository,
                PlaceRepository,
                ChapterRepository,
                LoggedIOMessageRepository,
            ]);
            expect(h.repositories.conversations.create).toHaveBeenCalledTimes(1);
            expect(h.repositories.conversations.create).toHaveBeenCalledWith([]);
            expect(h.repositories.characters.create).toHaveBeenCalledWith([]);
            expect(h.repositories.characters.update).not.toHaveBeenCalled();
            expect(h.repositories.places.create).toHaveBeenCalledWith([]);
            expect(h.repositories.places.update).not.toHaveBeenCalled();
            expect(h.repositories.chapters.create).toHaveBeenCalledWith([]);
            expect(h.repositories.chapters.update).not.toHaveBeenCalled();
            expect(h.entityManager.getRepositoryRequests()).not.toContain(
                LLMConversationMessageRepository,
            );
            expect(h.repositories.stories.update).toHaveBeenCalledTimes(1);
            expect(h.repositories.stories.update).toHaveBeenCalledWith(h.story);
            expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledTimes(1);
            expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledWith(h.incoming, {
                storyId: h.story.id,
            });
            expect(h.repositories.messages.persistOutbound).toHaveBeenCalledTimes(1);
            expect(h.repositories.messages.persistOutbound).toHaveBeenCalledWith([], {
                storyId: h.story.id,
            });
            expect(h.send).not.toHaveBeenCalled();
            expect(h.entityManager.getRepositoryRequests()).toEqual([
                LoggedIOMessageRepository,
                StoryRepository,
                LoggedIOMessageRepository,
            ]);
        });

        test('sends each saved output and stores its returned external ID on the matching log', async () => {
            const replies: NonNullable<PipelineOperationResult['outboundMessages']> = [
                { content: 'First reply.' },
                { content: 'Second reply.' },
            ];
            const h = createHarness([
                createOperation({ stopProcessing: false, outboundMessages: replies }),
            ]);
            const loggedMessages = replies.map((message, index) =>
                createLoggedMessage({
                    ...message,
                    contextId: createId(`stored-context-${String(index)}`),
                    id: 10 + index,
                    type: 'outbound',
                    messageContextId: null,
                    userId: null,
                    storyId: h.story.id,
                    content: `Stored: ${message.content}`,
                }),
            );
            const externalIds: [Id, Id] = [createId('external-first'), createId('external-second')];
            h.send.mockResolvedValueOnce(externalIds[0]).mockResolvedValueOnce(externalIds[1]);
            h.repositories.messages.persistOutbound.mockResolvedValue(loggedMessages);

            await h.engine.handle(h.input);

            expect(h.send.mock.calls).toEqual(
                loggedMessages.map(({ id, contextId, content }) => [
                    {
                        messageLocalId: createId(id),
                        contextId,
                        content,
                    },
                ]),
            );
            expect(h.repositories.messages.persistInbound.mock.calls).toEqual([[[h.input]]]);
            expect(h.repositories.messages.persistOutbound.mock.calls).toEqual([
                [
                    replies.map((reply) => ({ ...reply, contextId: h.story.contextId })),
                    { storyId: h.story.id },
                ],
            ]);
            expect(h.repositories.messages.markSuccess.mock.calls).toEqual(
                loggedMessages.map((message, index) => [
                    message,
                    { messageContextId: externalIds[index] },
                ]),
            );
            expect(h.repositories.messages.markAllSuccess.mock.calls).toEqual([
                [h.incoming, { storyId: h.story.id }],
            ]);
            expect(h.transactionManager.getRepositoryRequests()).toEqual([
                StoryRepository,
                LoggedIOMessageRepository,
                LoggedIOMessageRepository,
                LLMConversationMessageRepository,
                CharacterRepository,
                PlaceRepository,
                ChapterRepository,
                LoggedIOMessageRepository,
            ]);
        });

        test('marks messages successful through the transaction-bound inbound handler and awaits completion', async () => {
            const h = createHarness();
            const started = Promise.withResolvers<undefined>();
            const completed = Promise.withResolvers<undefined>();
            const markMessagesSuccessful = jest
                .fn<typeof h.inboundMessageHandler.markMessagesSuccessful>()
                .mockImplementation(() => {
                    started.resolve(undefined);
                    return completed.promise;
                });
            const markMessagesBehindBarrier = jest
                .fn<typeof h.inboundMessageHandler.markMessagesBehindBarrier>()
                .mockResolvedValue(undefined);
            h.withEntityManager.mockReturnValue({
                handle: (message) => h.inboundMessageHandler.handle(message),
                withEntityManager: (manager) => h.inboundMessageHandler.withEntityManager(manager),
                applyStoryBarrier: (story, messages) =>
                    h.inboundMessageHandler.applyStoryBarrier(story, messages),
                markMessagesSuccessful,
                markMessagesBehindBarrier,
            });

            const handling = h.engine.handle(h.input);
            await started.promise;

            expect(h.withEntityManager.mock.calls).toEqual([[h.transactionManager]]);
            expect(markMessagesSuccessful.mock.calls).toEqual([
                [h.incoming, { storyId: h.story.id }],
            ]);
            expect(h.repositories.messages.markAllSuccess).not.toHaveBeenCalled();
            expect(h.repositories.conversations.create).not.toHaveBeenCalled();
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            expect(h.send).not.toHaveBeenCalled();

            completed.resolve(undefined);
            await handling;

            expect(markMessagesBehindBarrier).toHaveBeenCalledWith([], { storyId: h.story.id });
            expect(h.repositories.conversations.create).toHaveBeenCalledTimes(1);
        });

        test('waits for commit, delivery, and returned message ID storage', async () => {
            const h = createHarness([
                createOperation({ stopProcessing: false, internalMessages: ['Internal message'] }),
            ]);
            const internalPersistenceStarted = Promise.withResolvers<undefined>();
            const internalPersisted = Promise.withResolvers<LoggedIOMessage[]>();
            h.repositories.messages.persistInbound
                .mockResolvedValueOnce(h.incoming)
                .mockImplementationOnce(() => {
                    internalPersistenceStarted.resolve(undefined);
                    return internalPersisted.promise;
                });
            const sendStarted = Promise.withResolvers<undefined>();
            const sent = Promise.withResolvers<Id>();
            const persistenceStarted = Promise.withResolvers<undefined>();
            const persisted = Promise.withResolvers<LoggedIOMessage[]>();
            const llmPersistenceStarted = Promise.withResolvers<undefined>();
            const llmPersisted = Promise.withResolvers<LLMConversationMessage[]>();
            const acknowledgementStarted = Promise.withResolvers<undefined>();
            const acknowledged = Promise.withResolvers<undefined>();
            const transactionCompleted = Promise.withResolvers<undefined>();
            const commit = Promise.withResolvers<undefined>();
            const completed = jest.fn();
            const idStorageStarted = Promise.withResolvers<undefined>();
            const idStored = Promise.withResolvers<undefined>();
            h.repositories.messages.markSuccess.mockImplementationOnce(() => {
                idStorageStarted.resolve(undefined);
                return idStored.promise;
            });
            h.send.mockImplementationOnce(() => {
                sendStarted.resolve(undefined);
                return sent.promise;
            });
            h.repositories.messages.persistOutbound.mockImplementationOnce(() => {
                persistenceStarted.resolve(undefined);
                return persisted.promise;
            });
            h.repositories.messages.markAllSuccess.mockImplementationOnce(() => {
                acknowledgementStarted.resolve(undefined);
                return acknowledged.promise;
            });
            h.repositories.conversations.create.mockImplementationOnce(() => {
                llmPersistenceStarted.resolve(undefined);
                return llmPersisted.promise;
            });
            h.engine = h.createEngine({
                ...h.entityManager,
                async runInTransaction<T>(action: (em: EntityManager) => Promise<T>): Promise<T> {
                    const result = await h.entityManager.runInTransaction(action);
                    transactionCompleted.resolve(undefined);
                    await commit.promise;
                    return result;
                },
            });

            const handling = h.engine.handle(h.input).then(completed);
            await acknowledgementStarted.promise;
            expect(h.send).not.toHaveBeenCalled();
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            acknowledged.resolve(undefined);
            await llmPersistenceStarted.promise;
            expect(h.repositories.messages.persistOutbound).not.toHaveBeenCalled();
            expect(h.send).not.toHaveBeenCalled();
            expect(completed).not.toHaveBeenCalled();
            llmPersisted.resolve([]);
            await persistenceStarted.promise;
            expect(h.send).not.toHaveBeenCalled();
            persisted.resolve([
                createLoggedMessage({ id: 10, type: 'outbound', messageContextId: null }),
            ]);
            await transactionCompleted.promise;
            expect(h.send).not.toHaveBeenCalled();
            expect(h.handleIncoming).toHaveBeenCalledTimes(1);
            expect(completed).not.toHaveBeenCalled();
            commit.resolve(undefined);
            await sendStarted.promise;
            expect(h.handleIncoming).toHaveBeenCalledTimes(1);
            expect(completed).not.toHaveBeenCalled();
            sent.resolve(createId('external-message'));
            await idStorageStarted.promise;
            expect(h.handleIncoming).toHaveBeenCalledTimes(1);
            expect(
                h.logger
                    .getEntries()
                    .some((entry) => entry.message === 'Recoursively handling internal messages'),
            ).toBe(false);
            expect(completed).not.toHaveBeenCalled();
            idStored.resolve(undefined);
            await internalPersistenceStarted.promise;
            expect(h.handleIncoming).toHaveBeenCalledTimes(2);
            expect(h.logger.getEntries().at(-1)?.message).toBe(
                'Recoursively handling internal messages',
            );
            expect(completed).not.toHaveBeenCalled();
            internalPersisted.resolve([]);
            await handling;
            expect(completed).toHaveBeenCalledTimes(1);
            expect(h.entityManager.getTransactionCount()).toBe(1);

            const calls = [
                h.repositories.stories.update,
                h.repositories.messages.markAllSuccess,
                h.repositories.conversations.create,
                h.repositories.messages.persistOutbound,
                h.send,
                h.repositories.messages.markSuccess,
            ];
            const order = calls.map((mock) => mock.mock.invocationCallOrder[0] ?? 0);
            expect(order.every((call) => call > 0)).toBe(true);
            expect(order).toEqual([...order].sort((a, b) => a - b));
        });

        test('stores each returned ID before sending the next message', async () => {
            const h = createHarness();
            const loggedMessages = [
                createLoggedMessage({ id: 10, type: 'outbound', messageContextId: null }),
                createLoggedMessage({ id: 11, type: 'outbound', messageContextId: null }),
            ];
            h.repositories.messages.persistOutbound.mockResolvedValue(loggedMessages);
            const sendStarted = Promise.withResolvers<undefined>();
            const sent = Promise.withResolvers<Id>();
            const updateStarted = Promise.withResolvers<undefined>();
            const updated = Promise.withResolvers<undefined>();
            h.send.mockImplementationOnce(() => {
                sendStarted.resolve(undefined);
                return sent.promise;
            });
            h.repositories.messages.markSuccess.mockImplementationOnce(() => {
                updateStarted.resolve(undefined);
                return updated.promise;
            });

            const handling = h.engine.handle(h.input);
            await sendStarted.promise;
            expect(h.send).toHaveBeenCalledTimes(1);
            expect(h.repositories.messages.markSuccess).not.toHaveBeenCalled();
            sent.resolve(createId('external-first'));
            await updateStarted.promise;
            expect(h.send).toHaveBeenCalledTimes(1);
            updated.resolve(undefined);
            await handling;

            expect(h.send).toHaveBeenCalledTimes(2);
            expect(h.repositories.messages.markSuccess).toHaveBeenCalledTimes(2);
        });

        describe('failures', () => {
            test.each(['lookup', 'save'] as const)(
                'propagates external ID storage failures and stops subsequent sends: %s',
                async (stage) => {
                    const h = createHarness();
                    h.repositories.messages.persistOutbound.mockImplementationOnce(() => {
                        if (stage === 'lookup') {
                            Reflect.deleteProperty(
                                h.repositoriesByToken,
                                LoggedIOMessageRepository,
                            );
                        }
                        return Promise.resolve([
                            createLoggedMessage({
                                id: 10,
                                type: 'outbound',
                                messageContextId: null,
                            }),
                            createLoggedMessage({
                                id: 11,
                                type: 'outbound',
                                messageContextId: null,
                            }),
                        ]);
                    });
                    const error = new Error(
                        stage === 'lookup'
                            ? `Unexpected repository: ${String(LoggedIOMessageRepository)}`
                            : 'External ID storage failed',
                    );
                    if (stage === 'save') {
                        h.repositories.messages.markSuccess.mockRejectedValueOnce(error);
                    }

                    await expect(h.engine.handle(h.input)).rejects.toThrow(error);

                    expect(h.send).toHaveBeenCalledTimes(stage === 'lookup' ? 0 : 1);
                    expect(h.repositories.messages.markSuccess).toHaveBeenCalledTimes(
                        stage === 'lookup' ? 0 : 1,
                    );
                    expect(h.logger.getEntries().filter(({ level }) => level === 'error')).toEqual(
                        stage === 'lookup'
                            ? []
                            : [
                                  {
                                      level: 'error',
                                      message: 'Pipeline message sending failed',
                                      error,
                                      context: expect.objectContaining({
                                          outboundMessage: {
                                              messageLocalId: createId(10),
                                              contextId: h.story.contextId,
                                              content: createLoggedMessage().content,
                                          },
                                      }),
                                  },
                              ],
                    );
                },
            );

            test('logs and propagates inbound handler failures before accessing repositories', async () => {
                const h = createHarness();
                const error = new Error('Inbound handling failed');
                h.handleIncoming.mockRejectedValueOnce(error);

                await expect(h.engine.handle(h.input)).rejects.toBe(error);

                expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                expect(h.operations[0]?.run).not.toHaveBeenCalled();
                expect(h.send).not.toHaveBeenCalled();
                expect(h.logger.getEntries()).toEqual([
                    {
                        level: 'error',
                        message: 'Failed to handle inbound messages',
                        error,
                        context: expect.objectContaining({ message: h.input }),
                    },
                ]);
            });

            test.each(['lookup', 'persist'] as const)(
                'logs and propagates inbound persistence failures: %s',
                async (stage) => {
                    const h = createHarness();
                    const error = new Error(
                        stage === 'lookup'
                            ? `Unexpected repository: ${String(LoggedIOMessageRepository)}`
                            : 'Persistence failed',
                    );
                    if (stage === 'lookup') {
                        Reflect.deleteProperty(h.repositoriesByToken, LoggedIOMessageRepository);
                    } else {
                        h.repositories.messages.persistInbound.mockRejectedValueOnce(error);
                    }

                    await expect(h.engine.handle(h.input)).rejects.toThrow(error);

                    expect(h.logger.getEntries()).toEqual([
                        {
                            level: 'error',
                            message: 'Failed to handle inbound messages',
                            error,
                            context: expect.objectContaining({
                                source: 'PipelineEngine',
                                message: h.input,
                            }),
                        },
                    ]);
                    expect(
                        h.repositories.stories.findOrCreateActiveStoryForContextId,
                    ).not.toHaveBeenCalled();
                    expect(h.operations[0]?.run).not.toHaveBeenCalled();
                    expect(h.entityManager.getTransactionCount()).toBe(0);
                    expect(h.send).not.toHaveBeenCalled();
                },
            );

            test('logs and propagates story loading failures without executing operations', async () => {
                const h = createHarness();
                const error = new Error('Story failed');
                h.repositories.stories.findOrCreateActiveStoryForContextId.mockRejectedValueOnce(
                    error,
                );

                await expect(h.engine.handle(h.input)).rejects.toBe(error);

                expect(h.logger.getEntries()).toEqual([
                    {
                        level: 'error',
                        message: 'Failed to load or create story',
                        error,
                        context: expect.objectContaining({ contextId: h.input.contextId }),
                    },
                ]);
                expect(h.operations[0]?.run).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(0);
                expect(h.send).not.toHaveBeenCalled();
            });

            test.each([false, true])(
                'logs operation failures and stops later operations (synchronous: %p)',
                async (synchronous) => {
                    const error = new Error('Operation failed');
                    const first = createOperation();
                    const second = createOperation();
                    const h = createHarness([first, second]);
                    if (synchronous) {
                        first.run.mockImplementationOnce(() => {
                            throw error;
                        });
                    } else {
                        first.run.mockRejectedValueOnce(error);
                    }

                    await expect(h.engine.handle(h.input)).rejects.toBe(error);

                    expect(
                        h.logger.getEntries().filter((entry) => entry.level === 'error'),
                    ).toEqual([
                        {
                            level: 'error',
                            message: 'Operation failed',
                            error,
                            context: expect.objectContaining({
                                operation: 'Object',
                                context: {
                                    story: h.story,
                                    messages: h.incoming,
                                    messagesBehindBarrier: [],
                                    locale: createLocale('en'),
                                },
                            }),
                        },
                    ]);
                    expect(h.logger.getEntries().map((entry) => entry.message)).toEqual([
                        'Start message processing',
                        'Operation started',
                        'Operation failed',
                    ]);
                    expect(second.run).not.toHaveBeenCalled();
                    expect(h.entityManager.getTransactionCount()).toBe(0);
                    expect(h.send).not.toHaveBeenCalled();
                },
            );

            test.each([
                'transaction',
                'commit',
                'story lookup',
                'update',
                'message lookup',
                'mark success',
                'conversation lookup',
                'create conversation',
                'persist outgoing',
            ] as const)('logs storage failures without sending: %s', async (stage) => {
                const h = createHarness();
                const missingToken =
                    stage === 'story lookup'
                        ? StoryRepository
                        : stage === 'message lookup'
                          ? LoggedIOMessageRepository
                          : stage === 'conversation lookup'
                            ? LLMConversationMessageRepository
                            : undefined;
                const error = new Error(
                    missingToken
                        ? `Unexpected repository: ${String(missingToken)}`
                        : `Failed: ${stage}`,
                );
                switch (stage) {
                    case 'transaction':
                        h.engine = h.createEngine({
                            ...h.entityManager,
                            runInTransaction() {
                                return Promise.reject(error);
                            },
                        });
                        break;
                    case 'commit':
                        h.engine = h.createEngine({
                            ...h.entityManager,
                            async runInTransaction<T>(
                                action: (em: EntityManager) => Promise<T>,
                            ): Promise<T> {
                                await h.entityManager.runInTransaction(action);
                                throw error;
                            },
                        });
                        break;
                    case 'story lookup':
                        h.repositories.stories.findOrCreateActiveStoryForContextId.mockImplementationOnce(
                            () => {
                                Reflect.deleteProperty(h.repositoriesByToken, StoryRepository);
                                return Promise.resolve(h.story);
                            },
                        );
                        break;
                    case 'update':
                        h.repositories.stories.update.mockRejectedValueOnce(error);
                        break;
                    case 'message lookup':
                        h.repositories.messages.persistInbound.mockImplementationOnce(() => {
                            Reflect.deleteProperty(
                                h.repositoriesByToken,
                                LoggedIOMessageRepository,
                            );
                            return Promise.resolve(h.incoming);
                        });
                        break;
                    case 'mark success':
                        h.repositories.messages.markAllSuccess.mockRejectedValueOnce(error);
                        break;
                    case 'persist outgoing':
                        h.repositories.messages.persistOutbound.mockRejectedValueOnce(error);
                        break;
                    case 'conversation lookup':
                        Reflect.deleteProperty(
                            h.repositoriesByToken,
                            LLMConversationMessageRepository,
                        );
                        break;
                    case 'create conversation':
                        h.repositories.conversations.create.mockRejectedValueOnce(error);
                        break;
                }

                await expect(h.engine.handle(h.input)).rejects.toThrow(error);

                expect(h.logger.getEntries().filter((entry) => entry.level === 'error')).toEqual([
                    {
                        level: 'error',
                        message: 'Pipeline updates failed',
                        error,
                        context: expect.objectContaining({
                            pipelineResult: {
                                chapters: [],
                                characters: [],
                                places: [],
                                outboundMessages: [],
                                internalMessages: [],
                                llmConversationMessages: [],
                                updatedStory: h.story,
                            },
                        }),
                    },
                ]);
                expect(h.send).not.toHaveBeenCalled();
                expect(h.entityManager.getRepositoryRequests()).toEqual([
                    LoggedIOMessageRepository,
                    StoryRepository,
                ]);
                expect(h.repositories.conversations.create).toHaveBeenCalledTimes(
                    ['create conversation', 'persist outgoing', 'commit'].includes(stage) ? 1 : 0,
                );
                expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledTimes(
                    [
                        'mark success',
                        'conversation lookup',
                        'create conversation',
                        'persist outgoing',
                        'commit',
                    ].includes(stage)
                        ? 1
                        : 0,
                );
            });

            test('logs send failures after committing the story and processing state', async () => {
                const h = createHarness();
                h.repositories.messages.persistOutbound.mockResolvedValue([
                    createLoggedMessage({ id: 10, type: 'outbound', messageContextId: null }),
                    createLoggedMessage({ id: 11, type: 'outbound', messageContextId: null }),
                ]);
                const error = new Error('Send failed');
                h.send.mockRejectedValueOnce(error);

                await expect(h.engine.handle(h.input)).rejects.toBe(error);

                expect(h.send).toHaveBeenCalledTimes(1);
                expect(h.repositories.messages.markSuccess).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(1);
                expect(h.repositories.stories.update).toHaveBeenCalledTimes(1);
                expect(h.repositories.messages.persistOutbound).toHaveBeenCalledTimes(1);
                expect(h.repositories.messages.markAllSuccess).toHaveBeenCalledTimes(1);
                expect(h.repositories.messages.persistInbound).toHaveBeenCalledTimes(1);
                expect(h.logger.getEntries().filter((entry) => entry.level === 'error')).toEqual([
                    {
                        level: 'error',
                        message: 'Pipeline message sending failed',
                        error,
                        context: expect.objectContaining({
                            outboundMessage: {
                                messageLocalId: createId(10),
                                contextId: h.story.contextId,
                                content: createLoggedMessage().content,
                            },
                        }),
                    },
                ]);
            });
        });
    });
});
