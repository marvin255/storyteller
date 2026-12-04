import { beforeEach, describe, expect, test } from '@jest/globals';

import type { LoggedIOMessage } from '../../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { Story } from '../../../../../src/Contracts/Domain/Story/Story.js';
import type { IOMessageInbound } from '../../../../../src/Contracts/IOChannel/IOMessageInbound.js';
import type { IOMessageOutbound } from '../../../../../src/Contracts/IOChannel/IOMessageOutbound.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../../src/Contracts/Shared/Locale.js';
import { LOGGED_IO_MESSAGE_TABLE } from '../../../../../src/Persistence/Kysely/LoggedIOMessage/KyselyLoggedIOMessage.js';
import { KyselyLoggedIOMessageRepository } from '../../../../../src/Persistence/Kysely/LoggedIOMessage/KyselyLoggedIOMessageRepository.js';
import { STORY_TABLE } from '../../../../../src/Persistence/Kysely/Story/KyselyStory.js';
import { createDeleteHelper } from '../../../../helper/Database/createDeleteHelper.js';
import { createInsertHelper } from '../../../../helper/Database/createInsertHelper.js';
import { createSelectHelper } from '../../../../helper/Database/createSelectHelper.js';
import { useTestDatabase } from '../../../../helper/Database/useTestDatabase.js';

describe('KyselyLoggedIOMessageRepository', () => {
    const database = useTestDatabase();
    const createInDb = createInsertHelper(database);
    const deleteFromDb = createDeleteHelper(database);
    const selectFromDb = createSelectHelper(database);
    const contextIds = {
        matching: createId('KyselyLoggedIOMessageRepository-123'),
        other: createId('KyselyLoggedIOMessageRepository-456'),
        overlapping: createId('KyselyLoggedIOMessageRepository-123-part'),
    };
    const outboundMessage = {
        type: 'outbound',
        messageContextId: createId('message-123'),
        contextId: contextIds.matching,
        userId: createId('user-456'),
        content: 'A long message\nwith Unicode: příběh. '.repeat(100),
        locale: createLocale('cs-CZ'),
        createdAt: new Date('2026-01-01T00:00:00Z'),
    } satisfies Omit<LoggedIOMessage, 'id' | 'storyId' | 'status' | 'statusReason'>;
    const inboundMessage = {
        ...outboundMessage,
        type: 'inbound',
    } satisfies IOMessageInbound;

    beforeEach(async () => {
        for (const contextId of Object.values(contextIds)) {
            await deleteFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId });
        }
        for (const contextId of Object.values(contextIds)) {
            await deleteFromDb(STORY_TABLE, { contextId });
        }
    });

    describe('persistOutbound', () => {
        const message: Omit<IOMessageOutbound, 'messageLocalId'> = {
            contextId: contextIds.matching,
            content: outboundMessage.content,
        };

        test.each([{}, { messageLocalId: undefined }, { messageLocalId: createId('local-id') }])(
            'logs a single outbound message with nullable IDs and a creation time (%j)',
            async (localId) => {
                await createInDb(STORY_TABLE, {
                    contextId: message.contextId,
                    status: 'new',
                });
                const repository = new KyselyLoggedIOMessageRepository(database());
                const startedAt = Date.now();

                const logged = await repository.persistOutbound({ ...message, ...localId });

                expect(logged).toEqual([
                    {
                        id: expect.any(Number),
                        contextId: message.contextId,
                        content: message.content,
                        locale: null,
                        type: 'outbound',
                        messageContextId: null,
                        userId: null,
                        storyId: null,
                        status: 'pending',
                        statusReason: null,
                        createdAt: expect.any(Date),
                    },
                ]);
                expect(logged[0]?.id).toBeGreaterThan(0);
                expect(logged[0]?.createdAt.getTime()).toBeGreaterThanOrEqual(startedAt);
                expect(logged[0]?.createdAt.getTime()).toBeLessThanOrEqual(Date.now());
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: message.contextId }),
                ).resolves.toEqual(logged);
            },
        );

        test.each(['single', 'batch'] as const)(
            'applies optional IDs to every outbound log (%s)',
            async (input) => {
                const story = await createInDb(STORY_TABLE, {
                    contextId: message.contextId,
                    status: 'new',
                });
                const repository = new KyselyLoggedIOMessageRepository(database());
                const messages =
                    input === 'single'
                        ? [message]
                        : [message, { ...message, content: 'Second reply.' }];
                const updatesByFields: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>[] = [
                    {},
                    { userId: createId('outbound-user') },
                    { storyId: story.id },
                    { userId: createId('outbound-user'), storyId: story.id },
                    { userId: null, storyId: null },
                ];

                for (const updates of updatesByFields) {
                    const logged = await repository.persistOutbound(
                        input === 'single' ? message : messages,
                        updates,
                    );

                    expect(logged).toEqual(
                        messages.map((item) => ({
                            ...item,
                            locale: null,
                            id: expect.any(Number),
                            createdAt: expect.any(Date),
                            messageContextId: null,
                            userId: null,
                            storyId: null,
                            type: 'outbound',
                            status: 'pending',
                            statusReason: null,
                            ...updates,
                        })),
                    );
                    for (const item of logged) {
                        await expect(
                            selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: item.id }),
                        ).resolves.toEqual([item]);
                    }
                }
            },
        );

        test('rejects an outbound log linked to a missing story', async () => {
            const story = await createInDb(STORY_TABLE, {
                contextId: message.contextId,
                status: 'new',
            });
            await deleteFromDb(STORY_TABLE, { id: story.id });
            const repository = new KyselyLoggedIOMessageRepository(database());

            await expect(
                repository.persistOutbound(message, { storyId: story.id }),
            ).rejects.toMatchObject({ code: '23503' });
        });

        test('inserts repeated messages as separate logs within a batch', async () => {
            const second = {
                ...message,
                messageLocalId: createId('local-id'),
                content: 'Another outbound message.',
            };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persistOutbound([message, { ...message }, second]);

            expect(logged).toHaveLength(3);
            expect(new Set(logged.map(({ id }) => id)).size).toBe(3);
            expect(logged).toEqual(
                [message, message, second].map((item) => ({
                    id: expect.any(Number),
                    contextId: item.contextId,
                    content: item.content,
                    locale: null,
                    type: 'outbound',
                    messageContextId: null,
                    userId: null,
                    storyId: null,
                    status: 'pending',
                    statusReason: null,
                    createdAt: expect.any(Date),
                })),
            );
            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: message.contextId }),
            ).resolves.toEqual(expect.arrayContaining(logged));
        });

        test('keeps contexts separate without returning unrelated logs', async () => {
            const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            const other = {
                ...message,
                contextId: contextIds.other,
            };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persistOutbound([message, other]);

            expect(logged).toHaveLength(2);
            expect(logged.map(({ contextId }) => contextId)).toEqual(
                expect.arrayContaining([message.contextId, other.contextId]),
            );
            expect(logged).not.toContainEqual(stored);
            for (const item of logged) {
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: item.id }),
                ).resolves.toEqual([item]);
            }
            await expect(selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id })).resolves.toEqual(
                [stored],
            );
        });

        test('creates new logs for repeated calls', async () => {
            const repository = new KyselyLoggedIOMessageRepository(database());

            const first = await repository.persistOutbound(message);
            const second = await repository.persistOutbound(message);

            expect(second).toHaveLength(1);
            expect(second[0]?.id).not.toBe(first[0]?.id);
            const stored = await selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                contextId: message.contextId,
            });
            expect(stored).toHaveLength(2);
            expect(stored).toEqual(expect.arrayContaining([...first, ...second]));
        });

        test('returns an empty list without changing stored messages for an empty batch', async () => {
            const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...outboundMessage,
                storyId: null,
                status: 'pending',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            await expect(repository.persistOutbound([])).resolves.toEqual([]);
            await expect(
                repository.persistOutbound([], { userId: createId('unused-user') }),
            ).resolves.toEqual([]);

            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: message.contextId }),
            ).resolves.toEqual([stored]);
        });
    });

    describe('persistInbound', () => {
        const message: IOMessageInbound = {
            type: inboundMessage.type,
            messageContextId: inboundMessage.messageContextId,
            contextId: inboundMessage.contextId,
            userId: inboundMessage.userId,
            content: inboundMessage.content,
            locale: inboundMessage.locale,
            createdAt: inboundMessage.createdAt,
        };

        test.each(['inbound', 'internal'] as const)(
            'logs a single %s message as pending without linking an active story',
            async (type) => {
                const input = { ...message, type };
                await createInDb(STORY_TABLE, {
                    contextId: message.contextId,
                    status: 'new',
                });
                const repository = new KyselyLoggedIOMessageRepository(database());

                const logged = await repository.persistInbound(input);

                expect(logged).toEqual([
                    {
                        ...input,
                        id: expect.any(Number),
                        storyId: null,
                        status: 'pending',
                        statusReason: null,
                    },
                ]);
                expect(logged[0]?.id).toBeGreaterThan(0);
                await expect(repository.persistInbound(input)).resolves.toEqual(logged);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: message.contextId }),
                ).resolves.toEqual(logged);
            },
        );

        test('deduplicates a batch using its first values and returns messages by creation time', async () => {
            const earlier: IOMessageInbound = {
                ...message,
                type: 'internal',
                messageContextId: createId('earlier-message'),
                content: 'Earlier message.',
                locale: createLocale('de-DE'),
                createdAt: new Date('2025-12-31T23:59:59.678Z'),
            };
            const duplicate: IOMessageInbound = {
                ...message,
                type: 'internal',
                userId: createId('changed-user'),
                content: 'Duplicate content.',
                locale: createLocale('fr-FR'),
                createdAt: new Date('2025-01-01T00:00:00Z'),
            };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persistInbound([message, earlier, duplicate]);

            expect(logged).toEqual(
                [earlier, message].map((item) => ({
                    ...item,
                    id: expect.any(Number),
                    storyId: null,
                    status: 'pending',
                    statusReason: null,
                })),
            );
            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: message.contextId }),
            ).resolves.toEqual(expect.arrayContaining(logged));
        });

        test.each([
            { status: 'pending', statusReason: null },
            { status: 'invalid', statusReason: '' },
            { status: 'fail', statusReason: 'Failure details\nwith Unicode: příběh. '.repeat(100) },
            { status: 'success', statusReason: 'Processed successfully.' },
        ] satisfies Pick<LoggedIOMessage, 'status' | 'statusReason'>[])(
            'returns existing and new messages without changing stored contents, status, or reason ($status)',
            async ({ status, statusReason }) => {
                const story = await createInDb(STORY_TABLE, {
                    contextId: message.contextId,
                    status: 'closed',
                });
                const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    storyId: story.id,
                    status,
                    statusReason,
                });
                const newMessage = {
                    ...message,
                    messageContextId: createId('new-message'),
                    createdAt: new Date('2026-02-01T00:00:00Z'),
                };
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: createId('unrelated-message'),
                    storyId: null,
                    status: 'pending',
                });
                const repository = new KyselyLoggedIOMessageRepository(database());

                const logged = await repository.persistInbound([
                    newMessage,
                    {
                        ...message,
                        content: 'Changed content.',
                        createdAt: new Date('2026-03-01T00:00:00Z'),
                    },
                ]);

                expect(logged).toEqual([
                    stored,
                    {
                        ...newMessage,
                        id: expect.any(Number),
                        type: 'inbound',
                        storyId: null,
                        status: 'pending',
                        statusReason: null,
                    },
                ]);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: message.contextId }),
                ).resolves.toEqual(expect.arrayContaining([...logged, unrelated]));
            },
        );

        test('keeps matching message IDs in different contexts separate', async () => {
            const otherContextMessage = { ...message, contextId: contextIds.other };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persistInbound([message, otherContextMessage]);

            expect(logged).toHaveLength(2);
            expect(logged).toEqual(
                expect.arrayContaining(
                    [message, otherContextMessage].map((item) => ({
                        ...item,
                        id: expect.any(Number),
                        type: 'inbound',
                        storyId: null,
                        status: 'pending',
                        statusReason: null,
                    })),
                ),
            );
            for (const item of logged) {
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: item.contextId }),
                ).resolves.toEqual([item]);
            }
        });

        test('returns an empty list without changing stored messages for an empty batch', async () => {
            const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            await expect(repository.persistInbound([])).resolves.toEqual([]);

            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: message.contextId }),
            ).resolves.toEqual([stored]);
        });
    });

    test('persistInbound preserves a stored null userId when returning an existing message', async () => {
        const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
            ...inboundMessage,
            userId: null,
            storyId: null,
            status: 'pending',
        });
        const repository = new KyselyLoggedIOMessageRepository(database());

        await expect(repository.persistInbound(inboundMessage)).resolves.toEqual([stored]);

        await expect(selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id })).resolves.toEqual([
            stored,
        ]);
    });

    describe('persistInbound edge cases', () => {
        test.each([inboundMessage, { ...inboundMessage, type: 'internal' } as const])(
            'persists a single $type message and returns it in an array',
            async (message) => {
                const repository = new KyselyLoggedIOMessageRepository(database());

                const logged = await repository.persistInbound(message);

                expect(logged).toEqual([
                    {
                        ...message,
                        id: expect.any(Number),
                        storyId: null,
                        status: 'pending',
                        statusReason: null,
                    },
                ]);
                await expect(repository.persistInbound(message)).resolves.toEqual(logged);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: message.contextId }),
                ).resolves.toEqual(logged);
            },
        );

        test('returns an empty list and leaves stored messages unchanged for an empty batch', async () => {
            const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            await expect(repository.persistInbound([])).resolves.toEqual([]);

            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: contextIds.matching }),
            ).resolves.toEqual([stored]);
        });

        test.each([
            {
                type: 'inbound',
                messages: [
                    inboundMessage,
                    {
                        ...inboundMessage,
                        messageContextId: createId('second-message'),
                        userId: createId('second-user'),
                        content: 'Another incoming message.',
                        createdAt: new Date('2025-12-31T23:59:59.678Z'),
                    },
                ],
            },
        ])(
            'creates pending $type messages with generated IDs and returns them by ascending creation time',
            async ({ messages }) => {
                const repository = new KyselyLoggedIOMessageRepository(database());

                const logged = await repository.persistInbound(messages);

                expect(logged).toHaveLength(messages.length);
                expect(logged).toEqual(
                    messages.toReversed().map((message) => ({
                        ...message,
                        id: expect.any(Number),
                        storyId: null,
                        status: 'pending',
                        statusReason: null,
                    })),
                );
                expect(new Set(logged.map((message) => message.id)).size).toBe(messages.length);
                logged.forEach((message) => {
                    expect(message.id).toBeGreaterThan(0);
                });
                const stored = await selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                    contextId: contextIds.matching,
                });
                expect(stored).toHaveLength(logged.length);
                expect(stored).toEqual(expect.arrayContaining(logged));

                const repeated = await repository.persistInbound(messages);

                expect(repeated).toEqual(logged);
                const afterRepeat = await selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                    contextId: contextIds.matching,
                });
                expect(afterRepeat).toHaveLength(logged.length);
                expect(afterRepeat).toEqual(expect.arrayContaining(logged));
            },
        );

        test.each([inboundMessage])(
            'leaves new $type messages unlinked even when an active story exists',
            async (message) => {
                await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'new',
                });
                const messages = [
                    message,
                    { ...message, messageContextId: createId('second-message') },
                ];
                const repository = new KyselyLoggedIOMessageRepository(database());

                const logged = await repository.persistInbound(messages);

                const expected = messages.map((item) => ({
                    ...item,
                    id: expect.any(Number),
                    storyId: null,
                    status: 'pending',
                    statusReason: null,
                }));
                expect(logged).toHaveLength(expected.length);
                expect(logged).toEqual(expect.arrayContaining(expected));
                const stored = await selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                    contextId: contextIds.matching,
                });
                expect(stored).toHaveLength(expected.length);
                expect(stored).toEqual(expect.arrayContaining(expected));
            },
        );

        test.each([inboundMessage, outboundMessage])(
            'returns an existing $type message without replacing its contents or processing state',
            async (message) => {
                const story = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'closed',
                });
                const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...message,
                    storyId: story.id,
                    status: 'success',
                });
                const repository = new KyselyLoggedIOMessageRepository(database());

                await expect(
                    repository.persistInbound([
                        {
                            ...inboundMessage,
                            userId: createId('changed-user'),
                            content: 'Changed incoming content.',
                            createdAt: new Date('2026-02-01T00:00:00Z'),
                        },
                    ]),
                ).resolves.toEqual([stored]);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id }),
                ).resolves.toEqual([stored]);
            },
        );

        test('returns existing and new messages together without returning unrelated messages', async () => {
            const existing = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                messageContextId: createId('unrequested-message'),
                storyId: null,
                status: 'pending',
            });
            const otherContextMessage = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                contextId: contextIds.other,
                storyId: null,
                status: 'pending',
            });
            const newMessage = { ...inboundMessage, messageContextId: createId('new-message') };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persistInbound([newMessage, inboundMessage]);

            const expected = {
                ...newMessage,
                id: expect.any(Number),
                storyId: null,
                status: 'pending',
                statusReason: null,
            };
            expect(logged).toHaveLength(2);
            expect(logged).toEqual(expect.arrayContaining([existing, expected]));
            const stored = await selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                contextId: contextIds.matching,
            });
            expect(stored).toHaveLength(3);
            expect(stored).toEqual(expect.arrayContaining([existing, unrelated, expected]));
            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: contextIds.other }),
            ).resolves.toEqual([otherContextMessage]);
        });

        test('sorts existing and newly inserted messages together using their stored creation times', async () => {
            const laterMessage = {
                ...inboundMessage,
                messageContextId: createId('stored-later'),
                createdAt: new Date('2026-01-03T00:00:00Z'),
            };
            const later = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...laterMessage,
                storyId: null,
                status: 'pending',
            });
            const earliest = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            const middleMessage = {
                ...inboundMessage,
                messageContextId: createId('new-middle'),
                createdAt: new Date('2026-01-02T00:00:00Z'),
            };
            const latestMessage = {
                ...inboundMessage,
                messageContextId: createId('new-latest'),
                createdAt: new Date('2026-01-04T00:00:00Z'),
            };
            const messages = [
                latestMessage,
                { ...laterMessage, createdAt: new Date('2025-12-01T00:00:00Z') },
                middleMessage,
                { ...inboundMessage, createdAt: new Date('2026-02-01T00:00:00Z') },
            ];
            const inputOrder = messages.slice();
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persistInbound(messages);

            expect(logged).toEqual([
                earliest,
                {
                    ...middleMessage,
                    id: expect.any(Number),
                    storyId: null,
                    status: 'pending',
                    statusReason: null,
                },
                later,
                {
                    ...latestMessage,
                    id: expect.any(Number),
                    storyId: null,
                    status: 'pending',
                    statusReason: null,
                },
            ]);
            expect(messages).toEqual(inputOrder);
            const stored = await selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                contextId: contextIds.matching,
            });
            expect(stored).toHaveLength(logged.length);
            expect(stored).toEqual(expect.arrayContaining(logged));
        });

        test('matches complete context ID and message context ID pairs across a batch', async () => {
            const secondMessage = {
                ...inboundMessage,
                contextId: contextIds.other,
                messageContextId: createId('second-message'),
            };
            const first = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            const second = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...secondMessage,
                storyId: null,
                status: 'pending',
            });
            const unrelatedFirst = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                messageContextId: secondMessage.messageContextId,
                storyId: null,
                status: 'pending',
            });
            const unrelatedSecond = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...secondMessage,
                messageContextId: inboundMessage.messageContextId,
                storyId: null,
                status: 'pending',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persistInbound([secondMessage, inboundMessage]);

            expect(logged).toHaveLength(2);
            expect(logged).toEqual(expect.arrayContaining([first, second]));
            const firstContextMessages = await selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                contextId: contextIds.matching,
            });
            expect(firstContextMessages).toHaveLength(2);
            expect(firstContextMessages).toEqual(expect.arrayContaining([first, unrelatedFirst]));
            const secondContextMessages = await selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                contextId: contextIds.other,
            });
            expect(secondContextMessages).toHaveLength(2);
            expect(secondContextMessages).toEqual(
                expect.arrayContaining([second, unrelatedSecond]),
            );
        });

        test('allows an existing message context ID to be logged under another context ID', async () => {
            const existing = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            const message = { ...inboundMessage, contextId: contextIds.other };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persistInbound([message]);

            expect(logged).toEqual([
                {
                    ...message,
                    id: expect.any(Number),
                    storyId: null,
                    status: 'pending',
                    statusReason: null,
                },
            ]);
            expect(logged.map((item) => item.id)).not.toContain(existing.id);
            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: contextIds.matching }),
            ).resolves.toEqual([existing]);
            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: contextIds.other }),
            ).resolves.toEqual(logged);
        });

        test.each([
            {
                type: 'inbound',
                messages: [
                    inboundMessage,
                    {
                        ...inboundMessage,
                        content: 'Duplicate.',
                        createdAt: new Date('2025-12-31T00:00:00Z'),
                    },
                ],
            },
        ])(
            'keeps the first new $type message when a pair is repeated in a batch',
            async ({ messages }) => {
                const repository = new KyselyLoggedIOMessageRepository(database());

                const logged = await repository.persistInbound(messages);

                expect(logged).toEqual([
                    {
                        ...messages[0],
                        id: expect.any(Number),
                        storyId: null,
                        status: 'pending',
                        statusReason: null,
                    },
                ]);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: contextIds.matching }),
                ).resolves.toEqual(logged);
            },
        );

        test('returns an existing message once when a pair is repeated in a batch', async () => {
            const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            await expect(
                repository.persistInbound([inboundMessage, inboundMessage]),
            ).resolves.toEqual([stored]);
            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: contextIds.matching }),
            ).resolves.toEqual([stored]);
        });

        test('keeps distinct pairs separate when their IDs contain overlapping hyphens', async () => {
            const existingMessage = {
                ...inboundMessage,
                contextId: contextIds.overlapping,
                messageContextId: createId('message'),
            };
            const existing = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...existingMessage,
                storyId: null,
                status: 'pending',
            });
            const newMessage = { ...inboundMessage, messageContextId: createId('part-message') };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persistInbound([existingMessage, newMessage]);

            const expected = {
                ...newMessage,
                id: expect.any(Number),
                storyId: null,
                status: 'pending',
                statusReason: null,
            };
            expect(logged).toHaveLength(2);
            expect(logged).toEqual(expect.arrayContaining([existing, expected]));
            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                    contextId: contextIds.matching,
                }),
            ).resolves.toEqual([expected]);
            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                    contextId: contextIds.overlapping,
                }),
            ).resolves.toEqual([existing]);
        });
    });

    describe('markInvalid', () => {
        test.each(['single', 'batch'] as const)(
            'applies optional updates and preserves omitted fields (%s)',
            async (input) => {
                const originalStory = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'closed',
                });
                const newStory = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'new',
                });
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: createId('unrelated-update'),
                    storyId: originalStory.id,
                    status: 'pending',
                    statusReason: 'Previous reason',
                });
                const updatesByCase: (
                    | Partial<Pick<LoggedIOMessage, 'userId' | 'storyId' | 'statusReason'>>
                    | undefined
                )[] = [
                    undefined,
                    {},
                    { storyId: newStory.id },
                    { userId: createId('updated-user') },
                    { statusReason: 'New reason' },
                    { statusReason: null },
                    { storyId: null, userId: null },
                    {
                        storyId: newStory.id,
                        userId: createId('updated-user'),
                        statusReason: 'New reason',
                    },
                ];
                const repository = new KyselyLoggedIOMessageRepository(database());

                for (const [caseIndex, updates] of updatesByCase.entries()) {
                    const messages: LoggedIOMessage[] = [];
                    for (let index = 0; index < (input === 'single' ? 1 : 2); index++) {
                        const message = {
                            ...inboundMessage,
                            messageContextId: createId(
                                `update-${String(caseIndex)}-${String(index)}`,
                            ),
                        };
                        const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                            ...message,
                            storyId: originalStory.id,
                            status: 'success',
                            statusReason: 'Previous reason',
                        });
                        messages.push({ ...stored, ...message });
                    }
                    const first = messages[0];
                    if (!first) {
                        throw new Error('Expected an inserted message');
                    }

                    await repository.markInvalid(input === 'single' ? first : messages, updates);

                    for (const message of messages) {
                        await expect(
                            selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: message.id }),
                        ).resolves.toEqual([{ ...message, ...updates, status: 'invalid' }]);
                    }
                    await expect(
                        selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: unrelated.id }),
                    ).resolves.toEqual([unrelated]);
                }
            },
        );

        test.each(['Message was created before story barrier', null, ''])(
            'marks a batch invalid with the exact reason (%p) without changing other fields or logs',
            async (statusReason) => {
                const firstStored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    storyId: null,
                    status: 'pending',
                    statusReason: 'Previous reason',
                });
                const secondMessage = {
                    ...inboundMessage,
                    messageContextId: createId('second-message'),
                };
                const secondStored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...secondMessage,
                    storyId: null,
                    status: 'success',
                });
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    contextId: contextIds.other,
                    storyId: null,
                    status: 'pending',
                });
                const first: LoggedIOMessage = { ...firstStored, ...inboundMessage };
                const second: LoggedIOMessage = { ...secondStored, ...secondMessage };
                const messages = [second, first, second];
                const original = globalThis.structuredClone(messages);
                const repository = new KyselyLoggedIOMessageRepository(database());

                await repository.markInvalid(messages, { statusReason });

                for (const stored of [firstStored, secondStored]) {
                    await expect(
                        selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id }),
                    ).resolves.toEqual([{ ...stored, status: 'invalid', statusReason }]);
                }
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: unrelated.id }),
                ).resolves.toEqual([unrelated]);
                expect(messages).toEqual(original);
            },
        );

        test('does not change any logs for an empty batch', async () => {
            const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
                statusReason: 'Previous reason',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            await expect(
                repository.markInvalid([], { statusReason: 'Rejected' }),
            ).resolves.toBeUndefined();

            await expect(selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id })).resolves.toEqual(
                [stored],
            );
        });

        test.each(['Rejected by validator', null, ''])(
            'stores the invalid status and exact reason (%p) without changing other fields or logs',
            async (statusReason) => {
                const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    storyId: null,
                    status: 'pending',
                    statusReason: 'Previous reason',
                });
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: createId('unrelated-message'),
                    storyId: null,
                    status: 'pending',
                });
                const logged: LoggedIOMessage = { ...stored, ...inboundMessage };
                const original = { ...logged };
                const repository = new KyselyLoggedIOMessageRepository(database());

                await repository.markInvalid(logged, { statusReason });

                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id }),
                ).resolves.toEqual([{ ...stored, status: 'invalid', statusReason }]);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: unrelated.id }),
                ).resolves.toEqual([unrelated]);
                expect(logged).toEqual(original);
            },
        );
    });

    describe('markSuccess', () => {
        test.each([
            'none',
            'messageContextId',
            'userId',
            'storyId',
            'messageContextId and userId',
            'messageContextId and storyId',
            'userId and storyId',
            'all',
            'clear message context',
            'clear user',
            'clear story',
        ] as const)(
            'applies the supplied updates (%s) and preserves omitted fields',
            async (fields) => {
                const originalStory = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'closed',
                });
                const newStory = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'new',
                });
                const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    storyId: originalStory.id,
                    status: 'pending',
                });
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: createId('unrelated-message'),
                    storyId: originalStory.id,
                    status: 'pending',
                });
                const updatesByFields: Record<
                    typeof fields,
                    Partial<Pick<LoggedIOMessage, 'messageContextId' | 'userId' | 'storyId'>>
                > = {
                    none: {},
                    messageContextId: { messageContextId: createId('updated-message') },
                    userId: { userId: createId('updated-user') },
                    storyId: { storyId: newStory.id },
                    'messageContextId and userId': {
                        messageContextId: createId('updated-message'),
                        userId: createId('updated-user'),
                    },
                    'messageContextId and storyId': {
                        messageContextId: createId('updated-message'),
                        storyId: newStory.id,
                    },
                    'userId and storyId': {
                        userId: createId('updated-user'),
                        storyId: newStory.id,
                    },
                    all: {
                        messageContextId: createId('updated-message'),
                        userId: createId('updated-user'),
                        storyId: newStory.id,
                    },
                    'clear message context': { messageContextId: null },
                    'clear user': { userId: null },
                    'clear story': { storyId: null },
                };
                const updates = updatesByFields[fields];
                const logged: LoggedIOMessage = { ...stored, ...inboundMessage };
                const original = { ...logged };
                const repository = new KyselyLoggedIOMessageRepository(database());

                await repository.markSuccess(logged, updates);

                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id }),
                ).resolves.toEqual([{ ...stored, ...updates, status: 'success' }]);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: unrelated.id }),
                ).resolves.toEqual([unrelated]);
                expect(logged).toEqual(original);
            },
        );

        test.each(['pending', 'invalid', 'fail', 'success'] as const)(
            'only marks a message successful when updates are omitted (previous status: %s)',
            async (status) => {
                const story = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'new',
                });
                const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    storyId: story.id,
                    status,
                });
                const repository = new KyselyLoggedIOMessageRepository(database());

                await repository.markSuccess({ ...stored, ...inboundMessage });

                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id }),
                ).resolves.toEqual([{ ...stored, status: 'success' }]);
            },
        );

        test('leaves other messages unchanged when the requested log no longer exists', async () => {
            const row = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'new',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());
            const logged = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            const removed = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                messageContextId: createId('removed-message'),
                storyId: null,
                status: 'pending',
            });
            await deleteFromDb(LOGGED_IO_MESSAGE_TABLE, { id: removed.id });

            await expect(
                repository.markSuccess(
                    {
                        ...removed,
                        messageContextId: createId(removed.messageContextId),
                        contextId: inboundMessage.contextId,
                        userId: inboundMessage.userId,
                        locale: inboundMessage.locale,
                    },
                    { storyId: row.id },
                ),
            ).resolves.toBeUndefined();

            await expect(selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: logged.id })).resolves.toEqual(
                [logged],
            );
        });

        test('rejects status updates without an existing story', async () => {
            const row = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'new',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());
            const logged = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });
            await deleteFromDb(STORY_TABLE, { id: row.id });

            await expect(
                repository.markSuccess({ ...logged, ...inboundMessage }, { storyId: row.id }),
            ).rejects.toMatchObject({
                code: '23503',
            });
        });
    });

    describe('markAllSuccess', () => {
        test.each(['pending', 'invalid', 'fail', 'success'] as const)(
            'marks messages without external message IDs successful by their row IDs (previous status: %s)',
            async (status) => {
                const first = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: null,
                    storyId: null,
                    status,
                });
                const second = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...outboundMessage,
                    messageContextId: null,
                    storyId: null,
                    status,
                });
                const messages: LoggedIOMessage[] = [first, second].map((message) => ({
                    ...message,
                    locale: createLocale(message.locale),
                    contextId: inboundMessage.contextId,
                    userId: inboundMessage.userId,
                    messageContextId: null,
                }));
                const repository = new KyselyLoggedIOMessageRepository(database());

                await repository.markAllSuccess(messages);

                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: contextIds.matching }),
                ).resolves.toEqual(
                    expect.arrayContaining(
                        [first, second].map((message) => ({ ...message, status: 'success' })),
                    ),
                );
            },
        );

        test.each([
            'omitted',
            'none',
            'userId',
            'storyId',
            'all',
            'clear user',
            'clear story',
        ] as const)(
            'applies bulk updates (%s) while preserving message context IDs and omitted fields',
            async (fields) => {
                const originalStory = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'closed',
                });
                const newStory = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'new',
                });
                const first = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    storyId: originalStory.id,
                    status: 'pending',
                });
                const second = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...outboundMessage,
                    messageContextId: createId('second-message'),
                    storyId: originalStory.id,
                    status: 'pending',
                });
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: createId('unrelated-message'),
                    storyId: originalStory.id,
                    status: 'pending',
                });
                const updatesByFields: Record<
                    typeof fields,
                    Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>
                > = {
                    omitted: {},
                    none: {},
                    userId: { userId: createId('updated-user') },
                    storyId: { storyId: newStory.id },
                    all: { userId: createId('updated-user'), storyId: newStory.id },
                    'clear user': { userId: null },
                    'clear story': { storyId: null },
                };
                const updates = updatesByFields[fields];
                const messages = [first, second].map((message) => ({
                    ...message,
                    locale: createLocale(message.locale),
                    messageContextId: createId(message.messageContextId),
                    contextId: createId(message.contextId),
                    userId: createId(message.userId),
                }));
                const original = messages.map((message) => ({ ...message }));
                const repository = new KyselyLoggedIOMessageRepository(database());

                if (fields === 'omitted') {
                    await repository.markAllSuccess(messages);
                } else {
                    await repository.markAllSuccess(messages, updates);
                }

                for (const stored of [first, second]) {
                    await expect(
                        selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id }),
                    ).resolves.toEqual([{ ...stored, ...updates, status: 'success' }]);
                }
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: unrelated.id }),
                ).resolves.toEqual([unrelated]);
                expect(messages).toEqual(original);
            },
        );

        test.each(['single', 'array'])(
            'marks selected messages successful using a %s input',
            async (input) => {
                const db = database();
                const row = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'new',
                });
                const story: Story = { ...row, contextId: contextIds.matching };
                const repository = new KyselyLoggedIOMessageRepository(db);
                const inbound = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    storyId: null,
                    status: 'pending',
                });
                const outbound = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...outboundMessage,
                    messageContextId: createId('outbound-message'),
                    storyId: null,
                    status: 'success',
                });
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: createId('unrelated-message'),
                    storyId: null,
                    status: 'pending',
                });
                const logs = [inbound, outbound].map((message) => ({
                    ...message,
                    locale: createLocale(message.locale),
                    messageContextId: createId(message.messageContextId),
                    contextId: createId(message.contextId),
                    userId: createId(message.userId),
                }));
                const messages = input === 'single' ? { ...inbound, ...inboundMessage } : logs;
                const updates = { storyId: story.id };

                await repository.markAllSuccess(messages, updates);
                await repository.markAllSuccess(messages, updates);

                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: inbound.id }),
                ).resolves.toEqual([{ ...inbound, storyId: story.id, status: 'success' }]);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: outbound.id }),
                ).resolves.toEqual([
                    input === 'single'
                        ? outbound
                        : { ...outbound, storyId: story.id, status: 'success' },
                ]);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: unrelated.id }),
                ).resolves.toEqual([unrelated]);
            },
        );

        test('leaves stored messages unchanged for an empty log list', async () => {
            const row = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'new',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());
            const logged = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                status: 'pending',
            });

            await expect(
                repository.markAllSuccess([], { storyId: row.id }),
            ).resolves.toBeUndefined();

            await expect(selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: logged.id })).resolves.toEqual(
                [logged],
            );
        });
    });
});
