import { beforeEach, describe, expect, test } from '@jest/globals';

import type { LoggedIOMessage } from '../../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { Story } from '../../../../../src/Contracts/Domain/Story/Story.js';
import type { IOMessage } from '../../../../../src/Contracts/IOChannel/IOMessage.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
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
    const outboundMessage: IOMessage = {
        type: 'outbound',
        messageContextId: createId('message-123'),
        contextId: contextIds.matching,
        userId: createId('user-456'),
        content: 'A long message\nwith Unicode: příběh. '.repeat(100),
        createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const inboundMessage: IOMessage = {
        ...outboundMessage,
        type: 'inbound',
    };

    beforeEach(async () => {
        for (const contextId of Object.values(contextIds)) {
            await deleteFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId });
        }
        for (const contextId of Object.values(contextIds)) {
            await deleteFromDb(STORY_TABLE, { contextId });
        }
    });

    describe('persist', () => {
        test.each([inboundMessage, outboundMessage])(
            'persists a single $type message and returns it in an array',
            async (message) => {
                const repository = new KyselyLoggedIOMessageRepository(database());

                const logged = await repository.persist(message);

                expect(logged).toEqual([
                    { ...message, id: expect.any(Number), storyId: null, isHandled: false },
                ]);
                await expect(repository.persist(message)).resolves.toEqual(logged);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: message.contextId }),
                ).resolves.toEqual(logged);
            },
        );

        test('returns an empty list and leaves stored messages unchanged for an empty batch', async () => {
            const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                isHandled: false,
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            await expect(repository.persist([])).resolves.toEqual([]);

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
            {
                type: 'outbound',
                messages: [
                    outboundMessage,
                    {
                        ...outboundMessage,
                        messageContextId: createId('second-message'),
                        userId: createId('second-user'),
                        content: 'Another outgoing message.',
                        createdAt: new Date('2025-12-31T23:59:59.678Z'),
                    },
                ],
            },
            {
                type: 'mixed inbound/outbound',
                messages: [
                    inboundMessage,
                    {
                        ...outboundMessage,
                        messageContextId: createId('second-message'),
                        userId: createId('second-user'),
                        content: 'An outgoing message in a mixed batch.',
                        createdAt: new Date('2025-12-31T23:59:59.678Z'),
                    },
                ],
            },
        ])(
            'creates unhandled $type messages with generated IDs and returns them by ascending creation time',
            async ({ messages }) => {
                const repository = new KyselyLoggedIOMessageRepository(database());

                const logged = await repository.persist(messages);

                expect(logged).toHaveLength(messages.length);
                expect(logged).toEqual(
                    messages.toReversed().map((message) => ({
                        ...message,
                        id: expect.any(Number),
                        storyId: null,
                        isHandled: false,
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

                const repeated = await repository.persist(messages);

                expect(repeated).toEqual(logged);
                const afterRepeat = await selectFromDb(LOGGED_IO_MESSAGE_TABLE, {
                    contextId: contextIds.matching,
                });
                expect(afterRepeat).toHaveLength(logged.length);
                expect(afterRepeat).toEqual(expect.arrayContaining(logged));
            },
        );

        test.each([inboundMessage, outboundMessage])(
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

                const logged = await repository.persist(messages);

                const expected = messages.map((item) => ({
                    ...item,
                    id: expect.any(Number),
                    storyId: null,
                    isHandled: false,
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
                    isHandled: true,
                });
                const repository = new KyselyLoggedIOMessageRepository(database());

                await expect(
                    repository.persist([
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
                isHandled: false,
            });
            const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                messageContextId: createId('unrequested-message'),
                storyId: null,
                isHandled: false,
            });
            const otherContextMessage = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                contextId: contextIds.other,
                storyId: null,
                isHandled: false,
            });
            const newMessage = { ...inboundMessage, messageContextId: createId('new-message') };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persist([newMessage, inboundMessage]);

            const expected = {
                ...newMessage,
                id: expect.any(Number),
                storyId: null,
                isHandled: false,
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
                isHandled: false,
            });
            const earliest = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                isHandled: false,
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

            const logged = await repository.persist(messages);

            expect(logged).toEqual([
                earliest,
                { ...middleMessage, id: expect.any(Number), storyId: null, isHandled: false },
                later,
                { ...latestMessage, id: expect.any(Number), storyId: null, isHandled: false },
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
                isHandled: false,
            });
            const second = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...secondMessage,
                storyId: null,
                isHandled: false,
            });
            const unrelatedFirst = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                messageContextId: secondMessage.messageContextId,
                storyId: null,
                isHandled: false,
            });
            const unrelatedSecond = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...secondMessage,
                messageContextId: inboundMessage.messageContextId,
                storyId: null,
                isHandled: false,
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persist([secondMessage, inboundMessage]);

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
                isHandled: false,
            });
            const message = { ...inboundMessage, contextId: contextIds.other };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persist([message]);

            expect(logged).toEqual([
                { ...message, id: expect.any(Number), storyId: null, isHandled: false },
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
            {
                type: 'outbound',
                messages: [
                    outboundMessage,
                    {
                        ...outboundMessage,
                        content: 'Duplicate.',
                        createdAt: new Date('2025-12-31T00:00:00Z'),
                    },
                ],
            },
        ])(
            'keeps the first new $type message when a pair is repeated in a batch',
            async ({ messages }) => {
                const repository = new KyselyLoggedIOMessageRepository(database());

                const logged = await repository.persist(messages);

                expect(logged).toEqual([
                    { ...messages[0], id: expect.any(Number), storyId: null, isHandled: false },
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
                isHandled: false,
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            await expect(repository.persist([inboundMessage, inboundMessage])).resolves.toEqual([
                stored,
            ]);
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
                isHandled: false,
            });
            const newMessage = { ...inboundMessage, messageContextId: createId('part-message') };
            const repository = new KyselyLoggedIOMessageRepository(database());

            const logged = await repository.persist([existingMessage, newMessage]);

            const expected = {
                ...newMessage,
                id: expect.any(Number),
                storyId: null,
                isHandled: false,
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

    describe('markHandled', () => {
        test.each([
            'none',
            'messageContextId',
            'userId',
            'storyId',
            'messageContextId and userId',
            'messageContextId and storyId',
            'userId and storyId',
            'all',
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
                    isHandled: false,
                });
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: createId('unrelated-message'),
                    storyId: originalStory.id,
                    isHandled: false,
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
                    'clear story': { storyId: null },
                };
                const updates = updatesByFields[fields];
                const logged: LoggedIOMessage = { ...stored, ...inboundMessage };
                const original = { ...logged };
                const repository = new KyselyLoggedIOMessageRepository(database());

                await repository.markHandled(logged, updates);

                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id }),
                ).resolves.toEqual([{ ...stored, ...updates, isHandled: true }]);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: unrelated.id }),
                ).resolves.toEqual([unrelated]);
                expect(logged).toEqual(original);
            },
        );

        test('only marks a message handled when updates are omitted', async () => {
            const story = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'new',
            });
            const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: story.id,
                isHandled: false,
            });
            const repository = new KyselyLoggedIOMessageRepository(database());

            await repository.markHandled({ ...stored, ...inboundMessage });

            await expect(selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id })).resolves.toEqual(
                [{ ...stored, isHandled: true }],
            );
        });

        test('leaves other messages unchanged when the requested log no longer exists', async () => {
            const row = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'new',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());
            const logged = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                isHandled: false,
            });
            const removed = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                messageContextId: createId('removed-message'),
                storyId: null,
                isHandled: false,
            });
            await deleteFromDb(LOGGED_IO_MESSAGE_TABLE, { id: removed.id });

            await expect(
                repository.markHandled(
                    {
                        ...removed,
                        messageContextId: createId(removed.messageContextId),
                        contextId: inboundMessage.contextId,
                        userId: inboundMessage.userId,
                    },
                    { storyId: row.id },
                ),
            ).resolves.toBeUndefined();

            await expect(selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: logged.id })).resolves.toEqual(
                [logged],
            );
        });

        test('rejects marking messages handled without an existing story', async () => {
            const row = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'new',
            });
            const repository = new KyselyLoggedIOMessageRepository(database());
            const logged = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                ...inboundMessage,
                storyId: null,
                isHandled: false,
            });
            await deleteFromDb(STORY_TABLE, { id: row.id });

            await expect(
                repository.markHandled({ ...logged, ...inboundMessage }, { storyId: row.id }),
            ).rejects.toMatchObject({
                code: '23503',
            });
        });
    });

    describe('markAllHandled', () => {
        test.each(['omitted', 'none', 'userId', 'storyId', 'all', 'clear story'] as const)(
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
                    isHandled: false,
                });
                const second = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...outboundMessage,
                    messageContextId: createId('second-message'),
                    storyId: originalStory.id,
                    isHandled: false,
                });
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: createId('unrelated-message'),
                    storyId: originalStory.id,
                    isHandled: false,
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
                    'clear story': { storyId: null },
                };
                const updates = updatesByFields[fields];
                const messages = [first, second].map((message) => ({
                    ...message,
                    messageContextId: createId(message.messageContextId),
                    contextId: createId(message.contextId),
                    userId: createId(message.userId),
                }));
                const original = messages.map((message) => ({ ...message }));
                const repository = new KyselyLoggedIOMessageRepository(database());

                if (fields === 'omitted') {
                    await repository.markAllHandled(messages);
                } else {
                    await repository.markAllHandled(messages, updates);
                }

                for (const stored of [first, second]) {
                    await expect(
                        selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: stored.id }),
                    ).resolves.toEqual([{ ...stored, ...updates, isHandled: true }]);
                }
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: unrelated.id }),
                ).resolves.toEqual([unrelated]);
                expect(messages).toEqual(original);
            },
        );

        test.each(['single', 'array'])(
            'marks selected messages handled using a %s input',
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
                    isHandled: false,
                });
                const outbound = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...outboundMessage,
                    messageContextId: createId('outbound-message'),
                    storyId: null,
                    isHandled: true,
                });
                const unrelated = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...inboundMessage,
                    messageContextId: createId('unrelated-message'),
                    storyId: null,
                    isHandled: false,
                });
                const logs = [inbound, outbound].map((message) => ({
                    ...message,
                    messageContextId: createId(message.messageContextId),
                    contextId: createId(message.contextId),
                    userId: createId(message.userId),
                }));
                const messages = input === 'single' ? { ...inbound, ...inboundMessage } : logs;
                const updates = { storyId: story.id };

                await repository.markAllHandled(messages, updates);
                await repository.markAllHandled(messages, updates);

                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: inbound.id }),
                ).resolves.toEqual([{ ...inbound, storyId: story.id, isHandled: true }]);
                await expect(
                    selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: outbound.id }),
                ).resolves.toEqual([
                    input === 'single'
                        ? outbound
                        : { ...outbound, storyId: story.id, isHandled: true },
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
                isHandled: false,
            });

            await expect(
                repository.markAllHandled([], { storyId: row.id }),
            ).resolves.toBeUndefined();

            await expect(selectFromDb(LOGGED_IO_MESSAGE_TABLE, { id: logged.id })).resolves.toEqual(
                [logged],
            );
        });
    });
});
