import { describe, expect, jest, test } from '@jest/globals';

import type { LoggedIOMessage } from '../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import { LoggedIOMessageRepository } from '../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import type { Story } from '../../../../src/Contracts/Domain/Story/Story.js';
import type { IOMessageInbound } from '../../../../src/Contracts/IOChannel/IOMessageInbound.js';
import { createId } from '../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../src/Contracts/Shared/Locale.js';
import { DefaultInboundMessageHandler } from '../../../../src/Engine/InboundMessageHandler/DefaultInboundMessageHandler.js';
import type { InboundMessageHandler } from '../../../../src/Engine/InboundMessageHandler/InboundMessageHandler.js';
import type { Validator } from '../../../../src/Engine/Validator/Validator.js';
import type { ValidatorItemResult } from '../../../../src/Engine/Validator/ValidatorItemResult.js';
import type { ValidatorListResult } from '../../../../src/Engine/Validator/ValidatorListResult.js';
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

const createLog = (message: IOMessageInbound, id = 1): LoggedIOMessage => ({
    ...message,
    id,
    storyId: null,
    status: 'pending',
    statusReason: null,
});

const createStory = (storyBarrierAt: Date | null): Story => ({
    id: 42,
    contextId: createId('context-one'),
    status: 'in-progress',
    currentChapterId: null,
    storyBarrierAt,
});

const valid = (message: IOMessageInbound): ValidatorItemResult => ({
    message,
    isVallid: true,
    error: null,
});

const invalid = (message: IOMessageInbound, error: string | null): ValidatorItemResult => ({
    message,
    isVallid: false,
    error,
});

const createHarness = (withRepository = true) => {
    const repository = {
        persistInbound: jest
            .fn<LoggedIOMessageRepository['persistInbound']>()
            .mockResolvedValue([]),
        persistOutbound: jest.fn<LoggedIOMessageRepository['persistOutbound']>(),
        markInvalid: jest
            .fn<LoggedIOMessageRepository['markInvalid']>()
            .mockResolvedValue(undefined),
        markSuccess: jest.fn<LoggedIOMessageRepository['markSuccess']>(),
        markAllSuccess: jest
            .fn<LoggedIOMessageRepository['markAllSuccess']>()
            .mockResolvedValue(undefined),
    } satisfies LoggedIOMessageRepository;
    const entityManager = withRepository
        ? createTestEntityManager(LoggedIOMessageRepository, repository)
        : createTestEntityManager();
    const validate = jest
        .fn<(message: IOMessageInbound | IOMessageInbound[]) => ValidatorListResult>()
        .mockReturnValue({ validItems: [], invalidItems: [] });
    const handler: InboundMessageHandler = new DefaultInboundMessageHandler(
        validate,
        entityManager,
    );
    return { repository, entityManager, validate, handler };
};

describe('DefaultInboundMessageHandler', () => {
    describe('applyStoryBarrier', () => {
        test.each([
            {
                name: 'a null barrier',
                barrierAt: null,
                accepted: [0, 1, 2, 3, 4],
                behind: [],
            },
            {
                name: 'messages before, at, and after an epoch barrier',
                barrierAt: 0,
                accepted: [1, 2, 4],
                behind: [0, 3],
            },
            {
                name: 'all messages before the barrier',
                barrierAt: 3,
                accepted: [],
                behind: [0, 1, 2, 3, 4],
            },
            {
                name: 'all messages after the barrier',
                barrierAt: -3,
                accepted: [0, 1, 2, 3, 4],
                behind: [],
            },
        ])(
            'partitions $name without changing the input order or objects',
            async ({ barrierAt, accepted, behind }) => {
                const h = createHarness();
                const story = createStory(barrierAt === null ? null : new Date(barrierAt));
                const messages = [-2, 2, 0, -1, 1].map((time, index) =>
                    createLog(
                        { ...createMessage(String(index)), createdAt: new Date(time) },
                        index + 1,
                    ),
                );
                const snapshot = globalThis.structuredClone({ story, messages });
                Object.freeze(story);
                messages.forEach(Object.freeze);
                Object.freeze(messages);

                const result = await h.handler.applyStoryBarrier(story, messages);

                expect(result).toEqual({
                    messages: accepted.map((index) => messages[index]),
                    messagesBehindBarrier: behind.map((index) => messages[index]),
                });
                for (const message of [...result.messages, ...result.messagesBehindBarrier]) {
                    expect(messages).toContain(message);
                }
                expect({ story, messages }).toEqual(snapshot);
                expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                expect(h.validate).not.toHaveBeenCalled();
            },
        );

        test.each([null, new Date(0)])(
            'handles empty messages with barrier %p',
            async (barrierAt) => {
                const h = createHarness();

                await expect(
                    h.handler.applyStoryBarrier(createStory(barrierAt), []),
                ).resolves.toEqual({
                    messages: [],
                    messagesBehindBarrier: [],
                });
            },
        );
    });

    describe('markMessagesBehindBarrier', () => {
        test.each([
            undefined,
            {},
            { storyId: 42 },
            { userId: createId('other-user') },
            { storyId: 42, userId: createId('other-user') },
            { storyId: null, userId: null },
        ])(
            'forwards optional user and story updates with the fixed reason (%p)',
            async (updates) => {
                const h = createHarness();
                const messages = [createLog(createMessage())];

                await h.handler.markMessagesBehindBarrier(messages, updates);

                expect(h.repository.markInvalid.mock.calls).toEqual([
                    [
                        messages,
                        { ...updates, statusReason: 'Message was created before story barrier' },
                    ],
                ]);
            },
        );

        test.each([false, true])(
            'delegates the complete batch with the story barrier reason (empty: %p)',
            async (empty) => {
                const h = createHarness();
                const messages = empty
                    ? []
                    : [createLog(createMessage()), createLog(createMessage('two'), 2)];

                await expect(
                    h.handler.markMessagesBehindBarrier(messages),
                ).resolves.toBeUndefined();

                expect(h.entityManager.getRepositoryRequests()).toEqual([
                    LoggedIOMessageRepository,
                ]);
                expect(h.repository.markInvalid.mock.calls).toEqual([
                    [messages, { statusReason: 'Message was created before story barrier' }],
                ]);
                expect(h.repository.markInvalid.mock.calls[0]?.[0]).toBe(messages);
                expect(h.repository.markAllSuccess).not.toHaveBeenCalled();
                expect(h.validate).not.toHaveBeenCalled();
            },
        );

        test('uses the entity manager supplied through withEntityManager', async () => {
            const original = createHarness();
            const replacement = createHarness();
            const messages = [createLog(createMessage())];
            const handler = original.handler.withEntityManager(replacement.entityManager);

            await handler.markMessagesBehindBarrier(messages, { storyId: 42 });

            expect(replacement.repository.markInvalid.mock.calls).toEqual([
                [
                    messages,
                    { storyId: 42, statusReason: 'Message was created before story barrier' },
                ],
            ]);
            expect(original.entityManager.getRepositoryRequests()).toEqual([]);
            expect(original.repository.markInvalid).not.toHaveBeenCalled();
        });

        test.each(['repository', 'status update'] as const)(
            'propagates errors from %s',
            async (stage) => {
                const h = createHarness(stage !== 'repository');
                const error = new Error(
                    stage === 'repository'
                        ? `Unexpected repository: ${String(LoggedIOMessageRepository)}`
                        : 'Failed invalid status update',
                );
                h.repository.markInvalid.mockRejectedValue(error);

                await expect(
                    h.handler.markMessagesBehindBarrier([createLog(createMessage())]),
                ).rejects.toThrow(error);
            },
        );
    });

    describe('markMessagesSuccessful', () => {
        test.each([
            undefined,
            {},
            { storyId: 42 },
            { userId: createId('other-user') },
            { storyId: 42, userId: createId('other-user') },
            { storyId: null, userId: null },
        ])('delegates the messages and optional updates unchanged (%p)', async (updates) => {
            const h = createHarness();
            const messages = [createLog(createMessage()), createLog(createMessage('two'), 2)];

            await expect(
                h.handler.markMessagesSuccessful(messages, updates),
            ).resolves.toBeUndefined();

            expect(h.entityManager.getRepositoryRequests()).toEqual([LoggedIOMessageRepository]);
            expect(h.repository.markAllSuccess.mock.calls).toEqual([[messages, updates]]);
            expect(h.repository.markAllSuccess.mock.calls[0]?.[0]).toBe(messages);
            expect(h.repository.markAllSuccess.mock.calls[0]?.[1]).toBe(updates);
            expect(h.repository.persistInbound).not.toHaveBeenCalled();
            expect(h.validate).not.toHaveBeenCalled();
        });

        test('delegates empty messages without updates', async () => {
            const h = createHarness();

            await h.handler.markMessagesSuccessful([]);

            expect(h.repository.markAllSuccess.mock.calls).toEqual([[[], undefined]]);
        });

        test('uses the entity manager supplied through withEntityManager', async () => {
            const original = createHarness();
            const replacement = createHarness();
            const messages = [createLog(createMessage())];
            const handler = original.handler.withEntityManager(replacement.entityManager);

            await handler.markMessagesSuccessful(messages, { storyId: 42 });

            expect(replacement.repository.markAllSuccess.mock.calls).toEqual([
                [messages, { storyId: 42 }],
            ]);
            expect(original.entityManager.getRepositoryRequests()).toEqual([]);
            expect(original.repository.markAllSuccess).not.toHaveBeenCalled();
        });

        test.each(['repository', 'status update'] as const)(
            'propagates errors from %s',
            async (stage) => {
                const h = createHarness(stage !== 'repository');
                const error = new Error(
                    stage === 'repository'
                        ? `Unexpected repository: ${String(LoggedIOMessageRepository)}`
                        : 'Failed status update',
                );
                h.repository.markAllSuccess.mockRejectedValue(error);

                await expect(
                    h.handler.markMessagesSuccessful([createLog(createMessage())]),
                ).rejects.toThrow(error);
            },
        );
    });

    describe('withEntityManager', () => {
        test('returns a new handler even when given the current entity manager', () => {
            const h = createHarness();

            const handler = h.handler.withEntityManager(h.entityManager);

            expect(handler).toBeInstanceOf(DefaultInboundMessageHandler);
            expect(handler).not.toBe(h.handler);
        });

        test('uses the new entity manager and the same validator without changing the original handler', async () => {
            const original = createHarness();
            const replacement = createHarness();
            const message = createMessage();
            const originalLog = createLog(message);
            const replacementLog = createLog(message, 2);
            original.repository.persistInbound.mockResolvedValue([originalLog]);
            replacement.repository.persistInbound.mockResolvedValue([replacementLog]);
            original.validate.mockReturnValue({
                validItems: [],
                invalidItems: [invalid(message, 'Rejected by original validator')],
            });

            const handler = original.handler.withEntityManager(replacement.entityManager);

            await expect(handler.handle(message)).resolves.toEqual({
                messages: [],
                contextId: undefined,
                locale: undefined,
            });
            expect(original.entityManager.getRepositoryRequests()).toEqual([]);
            expect(replacement.entityManager.getRepositoryRequests()).toEqual([
                LoggedIOMessageRepository,
            ]);
            expect(replacement.repository.persistInbound.mock.calls).toEqual([[message]]);
            expect(replacement.repository.markInvalid.mock.calls).toEqual([
                [replacementLog, { statusReason: 'Rejected by original validator' }],
            ]);

            await original.handler.handle(message);

            expect(original.repository.persistInbound.mock.calls).toEqual([[message]]);
            expect(original.repository.markInvalid.mock.calls).toEqual([
                [originalLog, { statusReason: 'Rejected by original validator' }],
            ]);
            expect(replacement.repository.persistInbound).toHaveBeenCalledTimes(1);
            expect(original.validate.mock.calls).toEqual([[message], [message]]);
        });
    });

    describe('handle', () => {
        test.each([
            {
                name: 'the first locale when later messages differ',
                locales: [createLocale('cs'), createLocale('de')],
                expected: createLocale('cs'),
            },
            {
                name: 'the first non-null locale',
                locales: [null, null, createLocale('de'), createLocale('cs')],
                expected: createLocale('de'),
            },
            {
                name: 'undefined when no message has a locale',
                locales: [null, null],
                expected: undefined,
            },
        ])('returns $name from valid stored messages', async ({ locales, expected }) => {
            const h = createHarness();
            const message = createMessage();
            const messages = locales.map((locale, index) => ({
                ...createLog(message, index + 1),
                locale,
            }));
            h.repository.persistInbound.mockResolvedValue(messages);

            await expect(h.handler.handle(message)).resolves.toEqual({
                messages,
                contextId: message.contextId,
                locale: expected,
            });
        });

        test.each([
            { type: 'inbound', batch: false },
            { type: 'internal', batch: false },
            { type: 'inbound', batch: true },
            { type: 'internal', batch: true },
        ] as const)(
            'stores the complete $type input before validation (batch: $batch)',
            async ({ type, batch }) => {
                const h = createHarness();
                const first = { ...createMessage(), type };
                const second: IOMessageInbound = { ...createMessage('two'), type: 'internal' };
                const input = batch ? [first, second] : first;
                const stored = batch
                    ? [createLog(first), createLog(second, 2)]
                    : [createLog(first)];
                let finishPersistence: (messages: LoggedIOMessage[]) => void = () => {
                    throw new Error('Persistence has not started');
                };
                h.repository.persistInbound.mockImplementation(
                    () =>
                        new Promise((resolve) => {
                            finishPersistence = resolve;
                        }),
                );
                h.validate.mockReturnValue({
                    validItems: (batch ? [first, second] : [first]).map(valid),
                    invalidItems: [],
                });

                const response = h.handler.handle(input);
                await Promise.resolve();

                expect(h.entityManager.getRepositoryRequests()).toEqual([
                    LoggedIOMessageRepository,
                ]);
                expect(h.repository.persistInbound.mock.calls).toEqual([[input]]);
                expect(h.validate).not.toHaveBeenCalled();
                finishPersistence(stored);
                await expect(response).resolves.toEqual({
                    messages: stored,
                    contextId: first.contextId,
                    locale: first.locale,
                });
                expect(h.validate.mock.calls).toEqual([[input]]);
                expect(h.repository.markInvalid).not.toHaveBeenCalled();
            },
        );

        test('persists each rejection reason and returns valid stored logs in persistence order', async () => {
            const h = createHarness();
            const first = createMessage('first');
            const second = createMessage('second');
            const rejected: IOMessageInbound = { ...createMessage('rejected'), type: 'internal' };
            const withoutReason = createMessage('no-reason');
            const firstLog = createLog(first);
            const secondLog = createLog(second, 2);
            const rejectedLog = createLog(rejected, 3);
            const noReasonLog = createLog(withoutReason, 4);
            const input = [rejected, first, withoutReason, second];
            h.repository.persistInbound.mockResolvedValue([
                secondLog,
                rejectedLog,
                firstLog,
                noReasonLog,
            ]);
            h.validate.mockReturnValue({
                validItems: [valid({ ...first }), valid({ ...second })],
                invalidItems: [
                    invalid({ ...rejected }, 'Rejected by validator'),
                    invalid(withoutReason, null),
                ],
            });

            await expect(h.handler.handle(input)).resolves.toEqual({
                messages: [secondLog, firstLog],
                contextId: second.contextId,
                locale: second.locale,
            });
            expect(h.repository.markInvalid.mock.calls).toEqual([
                [rejectedLog, { statusReason: 'Rejected by validator' }],
                [noReasonLog, { statusReason: null }],
            ]);
            expect(firstLog.status).toBe('pending');
            expect(secondLog.status).toBe('pending');
        });

        test('matches both context and message IDs and derives context from valid messages', async () => {
            const h = createHarness();
            const rejected = createMessage();
            const accepted = {
                ...rejected,
                contextId: createId('other-context'),
                locale: createLocale('cs'),
            };
            const rejectedLog = createLog(rejected);
            const acceptedLog = createLog(accepted, 2);
            h.repository.persistInbound.mockResolvedValue([rejectedLog, acceptedLog]);
            h.validate.mockReturnValue({
                validItems: [valid(accepted)],
                invalidItems: [invalid(rejected, 'Wrong context')],
            });

            await expect(h.handler.handle([rejected, accepted])).resolves.toEqual({
                messages: [acceptedLog],
                contextId: accepted.contextId,
                locale: accepted.locale,
            });
            expect(h.repository.markInvalid.mock.calls).toEqual([
                [rejectedLog, { statusReason: 'Wrong context' }],
            ]);
        });

        test('does not return a log also rejected as a duplicate', async () => {
            const h = createHarness();
            const message = createMessage();
            const stored = createLog(message);
            h.repository.persistInbound.mockResolvedValue([stored]);
            h.validate.mockReturnValue({
                validItems: [valid(message)],
                invalidItems: [invalid({ ...message }, 'Duplicate message detected')],
            });

            await expect(h.handler.handle([message, { ...message }])).resolves.toEqual({
                messages: [],
                contextId: undefined,
                locale: undefined,
            });
            expect(h.repository.markInvalid.mock.calls).toEqual([
                [stored, { statusReason: 'Duplicate message detected' }],
            ]);
        });

        test.each([false, true])(
            'returns no messages or context when none are valid (empty: %p)',
            async (empty) => {
                const h = createHarness();
                const message = createMessage();
                const stored = createLog(message);
                h.repository.persistInbound.mockResolvedValue(empty ? [] : [stored]);
                h.validate.mockReturnValue({
                    validItems: [],
                    invalidItems: empty ? [] : [invalid(message, 'Invalid')],
                });

                await expect(h.handler.handle(empty ? [] : message)).resolves.toEqual({
                    messages: [],
                    contextId: undefined,
                    locale: undefined,
                });
                expect(h.repository.markInvalid).toHaveBeenCalledTimes(empty ? 0 : 1);
            },
        );

        test('supports class validators and preserves their receiver', async () => {
            const h = createHarness();
            const message = createMessage();
            const stored = createLog(message);
            class MessageValidator {
                constructor(private readonly message: IOMessageInbound) {}

                validate(): ValidatorListResult {
                    return { validItems: [valid(this.message)], invalidItems: [] };
                }
            }
            const validator: Validator = new MessageValidator(message);
            h.repository.persistInbound.mockResolvedValue([stored]);
            const handler = new DefaultInboundMessageHandler(validator, h.entityManager);

            await expect(handler.handle(message)).resolves.toEqual({
                messages: [stored],
                contextId: message.contextId,
                locale: message.locale,
            });
        });

        test.each(['repository', 'persistence', 'validation', 'invalid status'] as const)(
            'propagates errors from %s',
            async (stage) => {
                const h = createHarness(stage !== 'repository');
                const message = createMessage();
                const error = new Error(
                    stage === 'repository'
                        ? `Unexpected repository: ${String(LoggedIOMessageRepository)}`
                        : `Failed ${stage}`,
                );
                h.repository.persistInbound.mockResolvedValue([createLog(message)]);
                h.validate.mockReturnValue({
                    validItems: [],
                    invalidItems: [invalid(message, 'Invalid')],
                });
                if (stage === 'persistence') {
                    h.repository.persistInbound.mockRejectedValue(error);
                } else if (stage === 'validation') {
                    h.validate.mockImplementation(() => {
                        throw error;
                    });
                } else if (stage === 'invalid status') {
                    h.repository.markInvalid.mockRejectedValue(error);
                }

                await expect(h.handler.handle(message)).rejects.toThrow(error);
                if (stage === 'repository' || stage === 'persistence') {
                    expect(h.validate).not.toHaveBeenCalled();
                }
                if (stage !== 'invalid status') {
                    expect(h.repository.markInvalid).not.toHaveBeenCalled();
                }
            },
        );
    });
});
