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
    description: null,
    genre: null,
    narrativeStyle: null,
    plannedStart: null,
    plannedTarget: null,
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
        .fn<(message: IOMessageInbound | IOMessageInbound[]) => Promise<ValidatorListResult>>()
        .mockResolvedValue({ validItems: [], invalidItems: [] });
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

        test.each(['internal', 'outbound'] as const)(
            'applies the barrier to %s messages without a type bypass',
            async (type) => {
                const h = createHarness();
                const barrierAt = new Date('2026-01-02T00:00:00Z');
                const story = createStory(barrierAt);
                const delayed = createLog(createMessage('delayed'));
                const oldMessage: LoggedIOMessage = {
                    ...createLog(createMessage('oldMessage'), 2),
                    type,
                };
                const atBarrier = createLog(
                    { ...createMessage('at-barrier'), createdAt: barrierAt },
                    3,
                );

                await expect(
                    h.handler.applyStoryBarrier(story, [delayed, oldMessage, atBarrier]),
                ).resolves.toEqual({
                    messages: [atBarrier],
                    messagesBehindBarrier: [delayed, oldMessage],
                });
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
            original.validate.mockResolvedValue({
                validItems: [valid(message)],
                invalidItems: [],
            });

            const handler = original.handler.withEntityManager(replacement.entityManager);

            await expect(handler.handle(message)).resolves.toEqual({
                messages: [replacementLog],
                messagesInternal: [],
                contextId: message.contextId,
                locale: message.locale,
            });
            expect(original.entityManager.getRepositoryRequests()).toEqual([]);
            expect(replacement.entityManager.getRepositoryRequests()).toEqual([
                LoggedIOMessageRepository,
            ]);
            expect(replacement.repository.persistInbound.mock.calls).toEqual([[[message]]]);
            expect(replacement.repository.markInvalid).not.toHaveBeenCalled();

            await expect(original.handler.handle(message)).resolves.toEqual({
                messages: [originalLog],
                messagesInternal: [],
                contextId: message.contextId,
                locale: message.locale,
            });

            expect(original.repository.persistInbound.mock.calls).toEqual([[[message]]]);
            expect(original.repository.markInvalid).not.toHaveBeenCalled();
            expect(replacement.repository.persistInbound).toHaveBeenCalledTimes(1);
            expect(original.validate.mock.calls).toEqual([[message], [message]]);
        });
    });

    describe('handle', () => {
        test('separates interleaved pending messages by type and preserves their stored order', async () => {
            const h = createHarness();
            const internal = { ...createMessage('internal'), type: 'internal' } as const;
            const inbound = createMessage('inbound');
            const first = { ...createLog(internal), locale: null };
            const second = createLog(inbound, 2);
            const third = createLog({ ...internal, messageContextId: createId('next') }, 3);
            const processed = (['success', 'invalid', 'fail'] as const).map((status, index) => ({
                ...createLog(internal, index + 4),
                status,
                contextId: createId('processed-context'),
                locale: createLocale('de'),
            }));
            h.validate.mockResolvedValue({
                validItems: [valid(internal), valid(inbound)],
                invalidItems: [],
            });
            h.repository.persistInbound.mockResolvedValue([...processed, first, second, third]);

            await expect(h.handler.handle([internal, inbound])).resolves.toEqual({
                messages: [second],
                messagesInternal: [first, third],
                contextId: first.contextId,
                locale: second.locale,
            });
        });

        test.each(['callback', 'object'] as const)(
            'waits for %s validation before requesting a repository or persisting messages',
            async (kind) => {
                const h = createHarness();
                const message = createMessage();
                const stored = createLog(message);
                const pending = Promise.withResolvers<ValidatorListResult>();
                h.validate.mockReturnValue(pending.promise);
                h.repository.persistInbound.mockResolvedValue([stored]);
                const validator = kind === 'callback' ? h.validate : { validate: h.validate };
                const handler = new DefaultInboundMessageHandler(validator, h.entityManager);

                const handling = handler.handle(message);

                expect(h.validate).toHaveBeenCalledWith(message);
                expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                expect(h.repository.persistInbound).not.toHaveBeenCalled();
                pending.resolve({ validItems: [valid(message)], invalidItems: [] });
                await expect(handling).resolves.toEqual({
                    messages: [stored],
                    messagesInternal: [],
                    contextId: message.contextId,
                    locale: message.locale,
                });
                expect(h.repository.persistInbound.mock.calls).toEqual([[[message]]]);
            },
        );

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
        ])('returns $name from pending stored messages', async ({ locales, expected }) => {
            const h = createHarness();
            const input = locales.map((_, index) => createMessage(String(index)));
            const messages = input.map((message, index) => ({
                ...createLog(message, index + 1),
                locale: locales[index] ?? null,
            }));
            h.repository.persistInbound.mockResolvedValue(messages);
            h.validate.mockResolvedValue({ validItems: input.map(valid), invalidItems: [] });

            await expect(h.handler.handle(input)).resolves.toEqual({
                messages,
                messagesInternal: [],
                contextId: input[0]?.contextId,
                locale: expected,
            });
        });

        test.each([
            { type: 'inbound', batch: false },
            { type: 'internal', batch: false },
            { type: 'inbound', batch: true },
            { type: 'internal', batch: true },
        ] as const)(
            'validates $type input before persisting valid messages as an array (batch: $batch)',
            async ({ type, batch }) => {
                const h = createHarness();
                const first = { ...createMessage(), type };
                const second: IOMessageInbound = { ...createMessage('two'), type: 'internal' };
                const input = batch ? [first, second] : first;
                const stored = batch
                    ? [createLog(first), createLog(second, 2)]
                    : [createLog(first)];
                const validMessages = batch ? [first, second] : [first];
                h.repository.persistInbound.mockImplementation(() => {
                    expect(h.validate.mock.calls).toEqual([[input]]);
                    return Promise.resolve(stored);
                });
                h.validate.mockImplementation(() => {
                    expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                    return Promise.resolve({
                        validItems: validMessages.map(valid),
                        invalidItems: [],
                    });
                });

                await expect(h.handler.handle(input)).resolves.toEqual({
                    messages: stored.filter((message) => message.type === 'inbound'),
                    messagesInternal: stored.filter((message) => message.type === 'internal'),
                    contextId: first.contextId,
                    locale: first.locale,
                });
                expect(h.entityManager.getRepositoryRequests()).toEqual([
                    LoggedIOMessageRepository,
                ]);
                expect(h.repository.persistInbound.mock.calls).toEqual([[validMessages]]);
                expect(h.validate.mock.calls).toEqual([[input]]);
                expect(h.repository.markInvalid).not.toHaveBeenCalled();
            },
        );

        test('persists only validator-provided valid messages and returns logs in persistence order', async () => {
            const h = createHarness();
            const first = createMessage('first');
            const second = createMessage('second');
            const rejected: IOMessageInbound = { ...createMessage('rejected'), type: 'internal' };
            const withoutReason = createMessage('no-reason');
            const validatedFirst = { ...first, content: 'Validated input' };
            const firstLog = createLog(validatedFirst);
            const secondLog = createLog(second, 2);
            const input = [rejected, first, withoutReason, second];
            h.repository.persistInbound.mockResolvedValue([secondLog, firstLog]);
            h.validate.mockResolvedValue({
                validItems: [valid(validatedFirst), valid(second)],
                invalidItems: [
                    invalid({ ...rejected }, 'Rejected by validator'),
                    invalid(withoutReason, null),
                ],
            });

            await expect(h.handler.handle(input)).resolves.toEqual({
                messages: [secondLog, firstLog],
                messagesInternal: [],
                contextId: second.contextId,
                locale: second.locale,
            });
            expect(h.validate.mock.calls).toEqual([[input]]);
            expect(h.repository.persistInbound.mock.calls).toEqual([[[validatedFirst, second]]]);
            expect(h.repository.markInvalid).not.toHaveBeenCalled();
            expect(firstLog.status).toBe('pending');
            expect(secondLog.status).toBe('pending');
        });

        test('returns only pending logs and derives context and locale from them', async () => {
            const h = createHarness();
            const processed = (['success', 'invalid', 'fail'] as const).map((status, index) => ({
                ...createLog(createMessage(status), index + 1),
                status,
            }));
            const firstPending: LoggedIOMessage = {
                ...createLog(createMessage('first-pending'), 4),
                contextId: createId('other-context'),
                locale: null,
            };
            const secondPending: LoggedIOMessage = {
                ...createLog(createMessage('second-pending'), 5),
                locale: createLocale('cs'),
            };
            const input = [
                ...processed.map((message) => createMessage(message.status)),
                { ...createMessage('first-pending'), contextId: firstPending.contextId },
                { ...createMessage('second-pending'), locale: createLocale('cs') },
            ];
            const messages = [...processed, firstPending, secondPending];
            h.repository.persistInbound.mockResolvedValue(messages);
            h.validate.mockResolvedValue({
                validItems: input.map(valid),
                invalidItems: [],
            });

            await expect(h.handler.handle(input)).resolves.toEqual({
                messages: [firstPending, secondPending],
                messagesInternal: [],
                contextId: firstPending.contextId,
                locale: secondPending.locale,
            });
            expect(h.repository.markInvalid).not.toHaveBeenCalled();
        });

        test('returns the valid pending log when another input is rejected as a duplicate', async () => {
            const h = createHarness();
            const message = createMessage();
            const stored = createLog(message);
            h.repository.persistInbound.mockResolvedValue([stored]);
            h.validate.mockResolvedValue({
                validItems: [valid(message)],
                invalidItems: [invalid({ ...message }, 'Duplicate message detected')],
            });

            await expect(h.handler.handle([message, { ...message }])).resolves.toEqual({
                messages: [stored],
                messagesInternal: [],
                contextId: message.contextId,
                locale: message.locale,
            });
            expect(h.repository.persistInbound.mock.calls).toEqual([[[message]]]);
            expect(h.repository.markInvalid).not.toHaveBeenCalled();
        });

        test.each([false, true])(
            'returns no messages or context when none are valid (empty: %p)',
            async (empty) => {
                const h = createHarness();
                const message = createMessage();
                h.validate.mockResolvedValue({
                    validItems: [],
                    invalidItems: empty ? [] : [invalid(message, 'Invalid')],
                });

                await expect(h.handler.handle(empty ? [] : message)).resolves.toEqual({
                    messages: [],
                    messagesInternal: [],
                    contextId: undefined,
                    locale: undefined,
                });
                expect(h.repository.persistInbound.mock.calls).toEqual([[[]]]);
                expect(h.repository.markInvalid).not.toHaveBeenCalled();
            },
        );

        test.each(['success', 'invalid', 'fail'] as const)(
            'returns no messages, context, or locale when all stored logs have status %s',
            async (status) => {
                const h = createHarness();
                const message = createMessage();
                h.validate.mockResolvedValue({ validItems: [valid(message)], invalidItems: [] });
                h.repository.persistInbound.mockResolvedValue([{ ...createLog(message), status }]);

                await expect(h.handler.handle(message)).resolves.toEqual({
                    messages: [],
                    messagesInternal: [],
                    contextId: undefined,
                    locale: undefined,
                });
                expect(h.repository.markInvalid).not.toHaveBeenCalled();
            },
        );

        test('supports class validators and preserves their receiver', async () => {
            const h = createHarness();
            const message = createMessage();
            const stored = createLog(message);
            class MessageValidator {
                constructor(private readonly message: IOMessageInbound) {}

                validate(): Promise<ValidatorListResult> {
                    return Promise.resolve({ validItems: [valid(this.message)], invalidItems: [] });
                }
            }
            const validator: Validator = new MessageValidator(message);
            h.repository.persistInbound.mockResolvedValue([stored]);
            const handler = new DefaultInboundMessageHandler(validator, h.entityManager);

            await expect(handler.handle(message)).resolves.toEqual({
                messages: [stored],
                messagesInternal: [],
                contextId: message.contextId,
                locale: message.locale,
            });
            expect(h.repository.persistInbound.mock.calls).toEqual([[[message]]]);
        });

        test.each(['repository', 'persistence', 'validation', 'validation rejection'] as const)(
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
                h.validate.mockResolvedValue({
                    validItems: [valid(message)],
                    invalidItems: [],
                });
                if (stage === 'persistence') {
                    h.repository.persistInbound.mockRejectedValue(error);
                } else if (stage === 'validation') {
                    h.validate.mockImplementation(() => {
                        throw error;
                    });
                } else if (stage === 'validation rejection') {
                    h.validate.mockRejectedValue(error);
                }

                await expect(h.handler.handle(message)).rejects.toThrow(error);
                expect(h.validate.mock.calls).toEqual([[message]]);
                if (stage === 'validation' || stage === 'validation rejection') {
                    expect(h.entityManager.getRepositoryRequests()).toEqual([]);
                }
                if (stage !== 'persistence') {
                    expect(h.repository.persistInbound).not.toHaveBeenCalled();
                }
                expect(h.repository.markInvalid).not.toHaveBeenCalled();
            },
        );
    });
});
