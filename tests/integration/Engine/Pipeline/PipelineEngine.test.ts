import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    jest,
    test,
} from '@jest/globals';
import type { Kysely } from 'kysely';

import { getApplicationConfig } from '../../../../src/Config/getApplicationConfig.js';
import type { IOChannelSender } from '../../../../src/Contracts/IOChannel/IOChannelSender.js';
import type { IOMessageInbound } from '../../../../src/Contracts/IOChannel/IOMessageInbound.js';
import type { EntityManager } from '../../../../src/Contracts/Persistence/EntityManager.js';
import { createId, createRandomId, type Id } from '../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../src/Contracts/Shared/Locale.js';
import { DefaultInboundMessageHandler } from '../../../../src/Engine/InboundMessageHandler/DefaultInboundMessageHandler.js';
import { PipelineEngine } from '../../../../src/Engine/Pipeline/PipelineEngine.js';
import type { PipelineOperation } from '../../../../src/Engine/Pipeline/PipelineOperation.js';
import { ValidatorComposite } from '../../../../src/Engine/Validator/ValidatorComposite.js';
import { validatorChronological } from '../../../../src/Engine/Validator/Validators/validatorChronological.js';
import { validatorSameContext } from '../../../../src/Engine/Validator/Validators/validatorSameContext.js';
import { validatorUnique } from '../../../../src/Engine/Validator/Validators/validatorUnique.js';
import { createEntityManager } from '../../../../src/Persistence/createEntityManager.js';
import { CHAPTER_TABLE } from '../../../../src/Persistence/Kysely/Chapter/KyselyChapter.js';
import { CHARACTER_TABLE } from '../../../../src/Persistence/Kysely/Character/KyselyCharacter.js';
import type { KyselyDatabase } from '../../../../src/Persistence/Kysely/KyselyDatabase.js';
import { LLM_CONVERSATION_MESSAGE_TABLE } from '../../../../src/Persistence/Kysely/LLMConversationMessage/KyselyLLMConversationMessage.js';
import { LOGGED_IO_MESSAGE_TABLE } from '../../../../src/Persistence/Kysely/LoggedIOMessage/KyselyLoggedIOMessage.js';
import { PLACE_TABLE } from '../../../../src/Persistence/Kysely/Place/KyselyPlace.js';
import { STORY_TABLE } from '../../../../src/Persistence/Kysely/Story/KyselyStory.js';
import { createDeleteHelper } from '../../../helper/Database/createDeleteHelper.js';
import { createInsertHelper } from '../../../helper/Database/createInsertHelper.js';
import { createSelectHelper } from '../../../helper/Database/createSelectHelper.js';
import { createTestDatabase } from '../../../helper/Database/createTestDatabase.js';
import { createTestLogger } from '../../../helper/Logger/createTestLogger.js';

const entityTables = [
    LLM_CONVERSATION_MESSAGE_TABLE,
    CHARACTER_TABLE,
    PLACE_TABLE,
    CHAPTER_TABLE,
] as const;

// No production operations are implemented yet. This operation produces replies from the real
// handler's context, so persisted replies expose message ordering, barriers, locale, and story state.
const summarizeMessages: PipelineOperation = {
    run({ story, messages, messagesBehindBarrier, locale }) {
        return Promise.resolve({
            stopProcessing: false,
            outboundMessages: [
                {
                    content: JSON.stringify({
                        status: story.status,
                        locale,
                        accepted: messages.map(({ content }) => content),
                        behind: messagesBehindBarrier.map(({ content }) => content),
                    }),
                },
            ],
        });
    },
};

describe('PipelineEngine', () => {
    // Both the engine and story repository own transactions. Use committed fixtures and a separate
    // connection for assertions so delivery checks also prove that pipeline changes were committed.
    let db: Kysely<KyselyDatabase>;
    let entityManager: EntityManager;
    let contextId: Id;
    let otherContextId: Id;
    const database = () => db;
    const createInDb = createInsertHelper(database);
    const selectFromDb = createSelectHelper(database);
    const deleteFromDb = createDeleteHelper(database);
    let send: ReturnType<typeof jest.fn<IOChannelSender['send']>>;
    let logger: ReturnType<typeof createTestLogger>;

    const createMessage = (overrides: Partial<IOMessageInbound> = {}): IOMessageInbound => ({
        type: 'inbound',
        messageContextId: createRandomId(),
        contextId,
        userId: createId('user-one'),
        content: 'Begin the adventure',
        locale: createLocale('cs'),
        createdAt: new Date('2026-01-02T00:00:00Z'),
        ...overrides,
    });

    const createEngine = (operations: readonly PipelineOperation[] = [summarizeMessages]) => {
        const validator = new ValidatorComposite([
            validatorSameContext,
            validatorUnique,
            validatorChronological,
        ]);
        const handler = new DefaultInboundMessageHandler(validator, entityManager);
        return new PipelineEngine(operations, entityManager, handler, { send }, logger);
    };

    const selectMessages = () =>
        db
            .selectFrom(LOGGED_IO_MESSAGE_TABLE)
            .selectAll()
            .where('contextId', '=', contextId)
            .orderBy('id')
            .execute();

    beforeAll(async () => {
        db = await createTestDatabase();
    });

    beforeEach(async () => {
        contextId = createId(`pipeline-${createRandomId()}`);
        otherContextId = createId(`pipeline-${createRandomId()}`);
        entityManager = await createEntityManager(await getApplicationConfig());
        send = jest
            .fn<IOChannelSender['send']>()
            .mockImplementation(() => Promise.resolve(createRandomId()));
        logger = createTestLogger();
    });

    afterEach(async () => {
        try {
            for (const id of [contextId, otherContextId]) {
                await deleteFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: id });
                const stories = await selectFromDb(STORY_TABLE, { contextId: id });
                for (const story of stories) {
                    await db
                        .updateTable(STORY_TABLE)
                        .set({ currentChapterId: null })
                        .where('id', '=', story.id)
                        .execute();
                    for (const table of entityTables) {
                        await deleteFromDb(table, { storyId: story.id });
                    }
                }
                await deleteFromDb(STORY_TABLE, { contextId: id });
            }
        } finally {
            await entityManager.close();
        }
    });

    afterAll(async () => {
        await db.destroy();
    });

    describe('constructor', () => {
        test('requires at least one operation', () => {
            expect(() => createEngine([])).toThrow(
                'PipelineEngine requires at least one operation to function.',
            );
        });
    });

    describe('handle', () => {
        test.each([false, true])('persists and processes input (batch: %p)', async (batch) => {
            const input = createMessage();
            const reply = JSON.stringify({
                status: 'new',
                locale: 'cs',
                accepted: [input.content],
                behind: [],
            });

            await createEngine().handle(batch ? [input] : input);

            const [story] = await selectFromDb(STORY_TABLE, { contextId });
            expect(story).toEqual({
                id: expect.any(Number),
                contextId,
                status: 'new',
                description: null,
                genre: null,
                narrativeStyle: null,
                plannedStart: null,
                plannedTarget: null,
                currentChapterId: null,
                storyBarrierAt: null,
            });
            const messages = await selectMessages();
            expect(messages).toEqual([
                {
                    ...input,
                    id: expect.any(Number),
                    storyId: story?.id,
                    status: 'success',
                    statusReason: null,
                },
                {
                    id: expect.any(Number),
                    contextId,
                    messageContextId: expect.any(String),
                    userId: null,
                    content: reply,
                    locale: null,
                    createdAt: expect.any(Date),
                    storyId: story?.id,
                    type: 'outbound',
                    status: 'success',
                    statusReason: null,
                },
            ]);
            expect(send).toHaveBeenCalledWith({
                messageLocalId: createId(String(messages[1]?.id)),
                contextId,
                content: reply,
            });
        });

        test('filters mismatched contexts and duplicates and processes messages chronologically', async () => {
            const later = createMessage({
                content: 'Later',
                createdAt: new Date('2026-01-03T00:00:00Z'),
            });
            const earlier = createMessage({ content: 'Earlier' });
            const unrelated = createMessage({ contextId: otherContextId });

            await createEngine().handle([
                later,
                unrelated,
                earlier,
                { ...earlier, content: 'Duplicate' },
            ]);

            const messages = await selectMessages();
            expect(
                messages.filter(({ type }) => type === 'inbound').map(({ content }) => content),
            ).toEqual(['Earlier', 'Later']);
            expect(send).toHaveBeenCalledTimes(1);
            expect(send.mock.calls[0]?.[0].content).toBe(
                JSON.stringify({
                    status: 'new',
                    locale: 'cs',
                    accepted: ['Earlier', 'Later'],
                    behind: [],
                }),
            );
            await expect(
                selectFromDb(LOGGED_IO_MESSAGE_TABLE, { contextId: otherContextId }),
            ).resolves.toEqual([]);
            await expect(selectFromDb(STORY_TABLE, { contextId: otherContextId })).resolves.toEqual(
                [],
            );
        });

        test('does nothing for an empty batch', async () => {
            await createEngine().handle([]);

            await expect(selectMessages()).resolves.toEqual([]);
            await expect(selectFromDb(STORY_TABLE, { contextId })).resolves.toEqual([]);
            expect(send).not.toHaveBeenCalled();
        });

        test.each(['success', 'invalid', 'fail'] as const)(
            'does not reprocess a %s message',
            async (status) => {
                const input = createMessage();
                const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, { ...input, status });

                await createEngine().handle(input);

                await expect(selectMessages()).resolves.toEqual([stored]);
                await expect(selectFromDb(STORY_TABLE, { contextId })).resolves.toEqual([]);
                expect(send).not.toHaveBeenCalled();
            },
        );

        test.each(['de-DE', null])(
            'processes an existing pending message using its stored content and locale %p',
            async (locale) => {
                const input = createMessage();
                const stored = await createInDb(LOGGED_IO_MESSAGE_TABLE, {
                    ...input,
                    content: 'Original content',
                    locale,
                    status: 'pending',
                });

                await createEngine().handle(input);

                const messages = await selectMessages();
                expect(messages).toHaveLength(2);
                expect(messages[0]).toEqual({
                    ...stored,
                    storyId: expect.any(Number),
                    status: 'success',
                });
                expect(send.mock.calls[0]?.[0].content).toBe(
                    JSON.stringify({
                        status: 'new',
                        locale: locale ?? undefined,
                        accepted: ['Original content'],
                        behind: [],
                    }),
                );
            },
        );

        test.each([false, true])(
            'reuses an active story and separates messages at its barrier (all behind: %p)',
            async (allBehind) => {
                const barrier = new Date('2026-01-02T00:00:00Z');
                const story = await createInDb(STORY_TABLE, {
                    contextId,
                    status: 'in-progress',
                    storyBarrierAt: barrier,
                });
                const behind = createMessage({
                    content: 'Behind',
                    createdAt: new Date(barrier.getTime() - 1),
                });
                const atBarrier = createMessage({ content: 'At barrier' });
                const afterBarrier = createMessage({
                    content: 'After barrier',
                    createdAt: new Date(barrier.getTime() + 1),
                });

                await createEngine([summarizeMessages, summarizeMessages]).handle(
                    allBehind ? [behind] : [afterBarrier, behind, atBarrier],
                );

                await expect(selectFromDb(STORY_TABLE, { contextId })).resolves.toEqual([story]);
                const messages = await selectMessages();
                expect(messages.find(({ content }) => content === 'Behind')).toEqual(
                    expect.objectContaining({
                        storyId: story.id,
                        status: 'invalid',
                        statusReason: 'Message was created before story barrier',
                    }),
                );
                expect(
                    messages.filter(
                        ({ type, status }) => type === 'inbound' && status === 'success',
                    ),
                ).toHaveLength(allBehind ? 0 : 2);
                expect(send.mock.calls.map(([message]) => message.content)).toEqual(
                    [0, 1].map(() =>
                        JSON.stringify({
                            status: 'in-progress',
                            locale: 'cs',
                            accepted: allBehind ? [] : ['At barrier', 'After barrier'],
                            behind: ['Behind'],
                        }),
                    ),
                );
            },
        );

        test('creates a new story when the previous one is closed', async () => {
            const closed = await createInDb(STORY_TABLE, { contextId, status: 'closed' });

            await createEngine().handle(createMessage());

            const stories = await selectFromDb(STORY_TABLE, { contextId });
            expect(stories).toHaveLength(2);
            expect(stories).toContainEqual(closed);
            const active = stories.find(({ status }) => status === 'new');
            expect(active?.id).toEqual(expect.any(Number));
            expect((await selectMessages()).every(({ storyId }) => storyId === active?.id)).toBe(
                true,
            );
        });

        test.each([false, true])(
            'passes accumulated story changes to later operations and persists the stopping result (stop: %p)',
            async (stopProcessing) => {
                const engine = createEngine([
                    {
                        run: () =>
                            Promise.resolve({
                                stopProcessing: false,
                                storyChanges: { status: 'in-progress' },
                            }),
                    },
                    summarizeMessages,
                    {
                        run: () =>
                            Promise.resolve({
                                stopProcessing,
                                storyChanges: { status: 'closed' },
                                outboundMessages: [{ content: 'Closing' }],
                            }),
                    },
                    summarizeMessages,
                ]);

                await engine.handle(createMessage());

                const replies = send.mock.calls.map(([message]) => message.content);
                expect(replies).toEqual([
                    JSON.stringify({
                        status: 'in-progress',
                        locale: 'cs',
                        accepted: ['Begin the adventure'],
                        behind: [],
                    }),
                    'Closing',
                    ...(stopProcessing
                        ? []
                        : [
                              JSON.stringify({
                                  status: 'closed',
                                  locale: 'cs',
                                  accepted: ['Begin the adventure'],
                                  behind: [],
                              }),
                          ]),
                ]);
                await expect(selectFromDb(STORY_TABLE, { contextId })).resolves.toEqual([
                    {
                        id: expect.any(Number),
                        contextId,
                        status: 'closed',
                        description: null,
                        genre: null,
                        narrativeStyle: null,
                        plannedStart: null,
                        plannedTarget: null,
                        currentChapterId: null,
                        storyBarrierAt: expect.any(Date),
                    },
                ]);
            },
        );

        test('creates and updates story entities and conversations from multiple operations', async () => {
            const story = await createInDb(STORY_TABLE, { contextId, status: 'new' });
            const character = await createInDb(CHARACTER_TABLE, {
                storyId: story.id,
                name: 'Old hero',
                description: 'Old description',
                userId: null,
            });
            const place = await createInDb(PLACE_TABLE, {
                storyId: story.id,
                name: 'Old village',
                description: 'Old description',
            });
            const chapter = await createInDb(CHAPTER_TABLE, {
                storyId: story.id,
                number: 1,
                name: 'Old chapter',
                description: 'Old chapter description',
                plannedStart: 'Old start',
                plannedTarget: 'Old target',
            });
            const createdAt = new Date('2026-01-01T00:00:00Z');
            const engine = createEngine([
                {
                    run: () =>
                        Promise.resolve({
                            stopProcessing: false,
                            storyChanges: {
                                status: 'in-progress',
                                currentChapterId: chapter.id,
                                plannedStart: 'The hero arrives at the village.',
                                plannedTarget: 'The hero reaches the forest.',
                            },
                            characters: [
                                {
                                    id: character.id,
                                    name: 'Hero',
                                    description: 'Brave',
                                    userId: createId('player'),
                                },
                                { name: 'Companion', description: 'Loyal', userId: null },
                            ],
                            places: [
                                { id: place.id, name: 'Village', description: 'Peaceful' },
                                { name: 'Forest', description: 'Dark' },
                            ],
                            chapters: [
                                {
                                    id: chapter.id,
                                    number: 1,
                                    name: 'Opening',
                                    description: 'Meet the village residents.',
                                    plannedStart: 'Meet',
                                    plannedTarget: 'Depart',
                                    actionsLog: null,
                                    isComplete: false,
                                },
                                {
                                    number: 2,
                                    name: 'Journey',
                                    description: 'Travel through the forest.',
                                    plannedStart: 'Depart',
                                    plannedTarget: 'Arrive',
                                    actionsLog: null,
                                    isComplete: false,
                                },
                            ],
                            llmConversationMessages: [
                                {
                                    conversationType: 'planning',
                                    role: 'user',
                                    text: 'Plan an adventure',
                                    createdAt,
                                },
                            ],
                        }),
                },
                {
                    run: ({ story: updated }) =>
                        Promise.resolve({
                            stopProcessing: false,
                            characters: [
                                {
                                    id: character.id,
                                    name: 'Hero',
                                    description: 'Braver',
                                    userId: createId('player'),
                                },
                            ],
                            places: [{ id: place.id, name: 'Village', description: 'Busy' }],
                            chapters: [
                                {
                                    id: chapter.id,
                                    number: 1,
                                    name: 'Opening',
                                    description: 'Meet the village residents.',
                                    plannedStart: 'Meet again',
                                    plannedTarget: 'Depart',
                                    actionsLog: null,
                                    isComplete: false,
                                },
                            ],
                            llmConversationMessages: [
                                {
                                    conversationType: 'planning',
                                    role: 'assistant',
                                    text: updated.status,
                                    createdAt,
                                },
                            ],
                        }),
                },
            ]);

            await engine.handle(createMessage());

            await expect(selectFromDb(STORY_TABLE, { id: story.id })).resolves.toEqual([
                {
                    ...story,
                    status: 'in-progress',
                    currentChapterId: chapter.id,
                    plannedStart: 'The hero arrives at the village.',
                    plannedTarget: 'The hero reaches the forest.',
                    storyBarrierAt: expect.any(Date),
                },
            ]);
            await expect(selectFromDb(CHARACTER_TABLE, { storyId: story.id })).resolves.toEqual(
                expect.arrayContaining([
                    { ...character, name: 'Hero', description: 'Braver', userId: 'player' },
                    {
                        id: expect.any(Number),
                        storyId: story.id,
                        name: 'Companion',
                        description: 'Loyal',
                        userId: null,
                    },
                ]),
            );
            await expect(selectFromDb(PLACE_TABLE, { storyId: story.id })).resolves.toEqual(
                expect.arrayContaining([
                    { ...place, name: 'Village', description: 'Busy' },
                    {
                        id: expect.any(Number),
                        storyId: story.id,
                        name: 'Forest',
                        description: 'Dark',
                    },
                ]),
            );
            await expect(selectFromDb(CHAPTER_TABLE, { storyId: story.id })).resolves.toEqual(
                expect.arrayContaining([
                    {
                        ...chapter,
                        number: 1,
                        name: 'Opening',
                        description: 'Meet the village residents.',
                        plannedStart: 'Meet again',
                        plannedTarget: 'Depart',
                    },
                    {
                        id: expect.any(Number),
                        storyId: story.id,
                        number: 2,
                        name: 'Journey',
                        description: 'Travel through the forest.',
                        plannedStart: 'Depart',
                        plannedTarget: 'Arrive',
                        actionsLog: null,
                        isComplete: false,
                    },
                ]),
            );
            await expect(
                db
                    .selectFrom(LLM_CONVERSATION_MESSAGE_TABLE)
                    .selectAll()
                    .where('storyId', '=', story.id)
                    .orderBy('id')
                    .execute(),
            ).resolves.toEqual([
                {
                    id: expect.any(Number),
                    storyId: story.id,
                    conversationType: 'planning',
                    role: 'user',
                    text: 'Plan an adventure',
                    createdAt,
                },
                {
                    id: expect.any(Number),
                    storyId: story.id,
                    conversationType: 'planning',
                    role: 'assistant',
                    text: 'in-progress',
                    createdAt,
                },
            ]);
            for (const table of entityTables) {
                await expect(selectFromDb(table, { storyId: story.id })).resolves.toHaveLength(2);
            }
            expect((await selectMessages())[0]).toEqual(
                expect.objectContaining({ storyId: story.id, status: 'success' }),
            );
            expect(send).not.toHaveBeenCalled();
        });

        test('marks input successful without producing output or changing the story barrier', async () => {
            const story = await createInDb(STORY_TABLE, { contextId, status: 'new' });

            await createEngine([{ run: () => Promise.resolve({ stopProcessing: false }) }]).handle(
                createMessage(),
            );

            await expect(selectFromDb(STORY_TABLE, { contextId })).resolves.toEqual([story]);
            await expect(selectMessages()).resolves.toEqual([
                expect.objectContaining({ type: 'inbound', storyId: story.id, status: 'success' }),
            ]);
            expect(send).not.toHaveBeenCalled();
        });

        test('commits all changes before delivery and saves each external ID before sending the next reply', async () => {
            const engine = createEngine([
                {
                    run: () =>
                        Promise.resolve({
                            stopProcessing: false,
                            storyChanges: { status: 'in-progress' },
                            outboundMessages: [{ content: 'First' }, { content: 'Second' }],
                        }),
                },
            ]);
            send.mockImplementation(async (message) => {
                const [story] = await selectFromDb(STORY_TABLE, { contextId });
                expect(story?.status).toBe('in-progress');
                const messages = await selectMessages();
                expect(messages).toHaveLength(3);
                expect(messages[0]).toEqual(
                    expect.objectContaining({ status: 'success', storyId: story?.id }),
                );
                const current = messages.find(({ id }) => String(id) === message.messageLocalId);
                expect(current).toEqual(
                    expect.objectContaining({
                        content: message.content,
                        type: 'outbound',
                        status: 'pending',
                        messageContextId: null,
                    }),
                );
                if (message.content === 'Second') {
                    expect(messages[1]).toEqual(
                        expect.objectContaining({
                            content: 'First',
                            status: 'success',
                            messageContextId: 'sent-First',
                        }),
                    );
                }
                return createId(`sent-${message.content}`);
            });

            await engine.handle(createMessage());

            expect(send.mock.calls.map(([message]) => message.content)).toEqual([
                'First',
                'Second',
            ]);
            expect((await selectMessages()).filter(({ type }) => type === 'outbound')).toEqual([
                expect.objectContaining({
                    content: 'First',
                    status: 'success',
                    messageContextId: 'sent-First',
                }),
                expect.objectContaining({
                    content: 'Second',
                    status: 'success',
                    messageContextId: 'sent-Second',
                }),
            ]);
        });

        test('recursively processes internal batches using the committed story and inherited locale', async () => {
            await createInDb(STORY_TABLE, { contextId, status: 'in-progress' });
            const engine = createEngine([
                {
                    run: async ({
                        story,
                        messages,
                        messagesInternal,
                        messagesBehindBarrier,
                        locale,
                    }) => {
                        const [saved] = await selectFromDb(STORY_TABLE, { id: story.id });
                        expect(saved?.status).toBe(story.status);
                        expect(locale).toBe('cs');
                        if (messages.length > 0) {
                            expect(messagesInternal).toEqual([]);
                            return {
                                stopProcessing: true,
                                outboundMessages: [{ content: 'Started' }],
                                internalMessages: ['First', 'Second'],
                            };
                        }
                        expect(messages).toEqual([]);
                        expect(messagesBehindBarrier).toEqual([]);
                        const logs = await selectMessages();
                        expect(
                            logs
                                .filter(({ type }) => type === 'outbound')
                                .every(({ status }) => status === 'success'),
                        ).toBe(true);
                        if (messagesInternal.some(({ content }) => content === 'First')) {
                            // Internal messages can share a timestamp and arrive in either order.
                            expect(
                                messagesInternal.map(({ content }) => content).toSorted(),
                            ).toEqual(['First', 'Second']);
                            return { stopProcessing: false, internalMessages: ['Follow-up'] };
                        }
                        return {
                            stopProcessing: false,
                            outboundMessages: [
                                {
                                    content: `${story.status}: ${messagesInternal.map(({ content }) => content).join(', ')}`,
                                },
                            ],
                        };
                    },
                },
            ]);

            await engine.handle(createMessage());

            const [story] = await selectFromDb(STORY_TABLE, { contextId });
            const messages = await selectMessages();
            const internal = messages.filter(({ type }) => type === 'internal');
            expect(internal).toEqual(
                ['First', 'Second', 'Follow-up'].map((content) => ({
                    id: expect.any(Number),
                    messageContextId: expect.any(String),
                    contextId,
                    userId: 'internal',
                    content,
                    locale: 'cs',
                    createdAt: expect.any(Date),
                    storyId: story?.id,
                    type: 'internal',
                    status: 'success',
                    statusReason: null,
                })),
            );
            expect(new Set(internal.map(({ messageContextId }) => messageContextId)).size).toBe(3);
            expect(messages.every(({ status }) => status === 'success')).toBe(true);
            expect(send.mock.calls.map(([message]) => message.content)).toEqual([
                'Started',
                'in-progress: Follow-up',
            ]);
        });

        describe('failures', () => {
            test('propagates operation errors and leaves input pending without saving earlier operation results', async () => {
                const error = new Error('Operation failed');
                const engine = createEngine([
                    {
                        run: () =>
                            Promise.resolve({
                                stopProcessing: false,
                                storyChanges: { status: 'in-progress' },
                                outboundMessages: [{ content: 'Not saved' }],
                            }),
                    },
                    { run: () => Promise.reject(error) },
                ]);

                await expect(engine.handle(createMessage())).rejects.toBe(error);

                await expect(selectFromDb(STORY_TABLE, { contextId })).resolves.toEqual([
                    expect.objectContaining({ status: 'new', storyBarrierAt: null }),
                ]);
                await expect(selectMessages()).resolves.toEqual([
                    expect.objectContaining({ status: 'pending', storyId: null }),
                ]);
                expect(send).not.toHaveBeenCalled();
                expect(logger.getEntries()).toContainEqual(
                    expect.objectContaining({ level: 'error', message: 'Operation failed', error }),
                );
            });

            test.each([
                'conversation',
                'character',
                'place',
                'chapter',
                'outbound message',
            ] as const)('rolls back all pipeline writes when saving a %s fails', async (entity) => {
                const story = await createInDb(STORY_TABLE, {
                    contextId,
                    status: 'new',
                    storyBarrierAt: new Date('2026-01-02T00:00:00Z'),
                });
                const accepted = createMessage();
                const behind = createMessage({ createdAt: new Date('2026-01-01T00:00:00Z') });
                const internal = createMessage({ type: 'internal', content: 'Internal input' });
                const engine = createEngine([
                    {
                        run: () =>
                            Promise.resolve({
                                stopProcessing: false,
                                storyChanges: { status: 'in-progress' },
                                characters: [
                                    { name: 'New hero', description: 'Brave', userId: null },
                                    ...(entity === 'character'
                                        ? [
                                              {
                                                  id: -1,
                                                  name: 'Missing',
                                                  description: '',
                                                  userId: null,
                                              },
                                          ]
                                        : []),
                                ],
                                places: [
                                    { name: 'New village', description: 'Quiet' },
                                    ...(entity === 'place'
                                        ? [{ id: -1, name: 'Missing', description: '' }]
                                        : []),
                                ],
                                chapters: [
                                    {
                                        number: 1,
                                        name: 'Opening',
                                        description: 'Meet the village residents.',
                                        plannedStart: 'Meet',
                                        plannedTarget: 'Depart',
                                        actionsLog: null,
                                        isComplete: false,
                                    },
                                    ...(entity === 'chapter'
                                        ? [
                                              {
                                                  id: -1,
                                                  number: 2,
                                                  name: 'Missing',
                                                  description: '',
                                                  plannedStart: '',
                                                  plannedTarget: '',
                                                  actionsLog: null,
                                                  isComplete: false,
                                              },
                                          ]
                                        : []),
                                ],
                                llmConversationMessages: [
                                    {
                                        conversationType: 'planning',
                                        role: 'user',
                                        // PostgreSQL text columns reject null bytes.
                                        text: entity === 'conversation' ? '\0' : 'Plan',
                                        createdAt: new Date(),
                                    },
                                ],
                                outboundMessages: [
                                    {
                                        content:
                                            entity === 'outbound message' ? '\0' : 'Never sent',
                                    },
                                ],
                                internalMessages: ['Never processed'],
                            }),
                    },
                ]);

                await expect(engine.handle([accepted, behind, internal])).rejects.toThrow(
                    entity === 'conversation' || entity === 'outbound message'
                        ? 'invalid byte sequence'
                        : 'with ID -1 not found',
                );

                await expect(selectFromDb(STORY_TABLE, { contextId })).resolves.toEqual([story]);
                const messages = await selectMessages();
                expect(messages).toHaveLength(3);
                expect(
                    messages.every(
                        ({ status, statusReason, storyId }) =>
                            status === 'pending' && statusReason === null && storyId === null,
                    ),
                ).toBe(true);
                for (const table of entityTables) {
                    await expect(selectFromDb(table, { storyId: story.id })).resolves.toEqual([]);
                }
                expect(send).not.toHaveBeenCalled();
                expect(logger.getEntries()).toContainEqual(
                    expect.objectContaining({
                        level: 'error',
                        message: 'Pipeline updates failed',
                    }),
                );
            });

            test.each([0, 1])(
                'stops delivery at failed reply %i without undoing committed state or processing internal messages',
                async (failedIndex) => {
                    const error = new Error('Delivery failed');
                    const engine = createEngine([
                        {
                            run: () =>
                                Promise.resolve({
                                    stopProcessing: false,
                                    storyChanges: { status: 'in-progress' },
                                    outboundMessages: [
                                        { content: 'First' },
                                        { content: 'Second' },
                                        { content: 'Third' },
                                    ],
                                    internalMessages: ['Never processed'],
                                }),
                        },
                    ]);
                    send.mockImplementation(({ content }) => {
                        if (content === ['First', 'Second'][failedIndex]) {
                            return Promise.reject(error);
                        }
                        return Promise.resolve(createId(`sent-${content}`));
                    });

                    await expect(engine.handle(createMessage())).rejects.toBe(error);

                    await expect(selectFromDb(STORY_TABLE, { contextId })).resolves.toEqual([
                        expect.objectContaining({ status: 'in-progress' }),
                    ]);
                    const messages = await selectMessages();
                    expect(messages).toHaveLength(4);
                    expect(messages[0]?.status).toBe('success');
                    expect(messages.slice(1)).toEqual(
                        ['First', 'Second', 'Third'].map((content, index) =>
                            expect.objectContaining({
                                content,
                                status: index < failedIndex ? 'success' : 'pending',
                                messageContextId: index < failedIndex ? `sent-${content}` : null,
                            }),
                        ),
                    );
                    expect(send).toHaveBeenCalledTimes(failedIndex + 1);
                    expect(logger.getEntries()).toContainEqual(
                        expect.objectContaining({
                            level: 'error',
                            message: 'Pipeline message sending failed',
                            error,
                        }),
                    );
                },
            );

            test('stops sending when saving the returned external ID violates message uniqueness', async () => {
                const input = createMessage();
                send.mockResolvedValue(input.messageContextId);
                const engine = createEngine([
                    {
                        run: () =>
                            Promise.resolve({
                                stopProcessing: false,
                                outboundMessages: [{ content: 'First' }, { content: 'Second' }],
                                internalMessages: ['Never processed'],
                            }),
                    },
                ]);

                await expect(engine.handle(input)).rejects.toThrow('duplicate key');

                const messages = await selectMessages();
                expect(messages).toHaveLength(3);
                expect(messages[0]?.status).toBe('success');
                expect(messages.slice(1)).toEqual(
                    ['First', 'Second'].map((content) =>
                        expect.objectContaining({
                            content,
                            status: 'pending',
                            messageContextId: null,
                        }),
                    ),
                );
                expect(send).toHaveBeenCalledTimes(1);
            });
        });
    });
});
