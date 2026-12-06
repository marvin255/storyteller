import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import type { Kysely } from 'kysely';

import type { Story } from '../../../../../src/Contracts/Domain/Story/Story.js';
import type { StoryStatus } from '../../../../../src/Contracts/Domain/Story/StoryStatus.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { CHAPTER_TABLE } from '../../../../../src/Persistence/Kysely/Chapter/KyselyChapter.js';
import type { KyselyDatabase } from '../../../../../src/Persistence/Kysely/KyselyDatabase.js';
import { STORY_TABLE } from '../../../../../src/Persistence/Kysely/Story/KyselyStory.js';
import { KyselyStoryRepository } from '../../../../../src/Persistence/Kysely/Story/KyselyStoryRepository.js';
import { createDeleteHelper } from '../../../../helper/Database/createDeleteHelper.js';
import { createInsertHelper } from '../../../../helper/Database/createInsertHelper.js';
import { createSelectHelper } from '../../../../helper/Database/createSelectHelper.js';
import { createTestDatabase } from '../../../../helper/Database/createTestDatabase.js';

describe('KyselyStoryRepository', () => {
    // The repository owns its transaction, so fixtures must be committed before calls.
    let db: Kysely<KyselyDatabase>;
    const database = () => db;
    const createInDb = createInsertHelper(database);
    const deleteFromDb = createDeleteHelper(database);
    const selectFromDb = createSelectHelper(database);
    const contextIds = {
        matching: createId('KyselyStoryRepository-123'),
        other: createId('KyselyStoryRepository-456'),
    };

    beforeAll(async () => {
        db = await createTestDatabase();
    });

    const cleanUpStories = async () => {
        for (const contextId of Object.values(contextIds)) {
            const stories = await selectFromDb(STORY_TABLE, { contextId });
            for (const story of stories) {
                await db
                    .updateTable(STORY_TABLE)
                    .set({ currentChapterId: null })
                    .where('id', '=', story.id)
                    .execute();
                await deleteFromDb(CHAPTER_TABLE, { storyId: story.id });
            }
            await deleteFromDb(STORY_TABLE, { contextId });
        }
    };

    beforeEach(cleanUpStories);
    afterEach(cleanUpStories);

    afterAll(async () => {
        await db.destroy();
    });

    describe('update', () => {
        test.each([null, new Date('2026-01-01T00:00:00Z')])(
            'sets, changes, and clears story details while preserving the stored barrier %p',
            async (storyBarrierAt) => {
                const repository = new KyselyStoryRepository(database());
                const stored = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'new',
                    storyBarrierAt,
                });
                const unrelated = await createInDb(STORY_TABLE, {
                    contextId: contextIds.other,
                    status: 'new',
                });

                for (const details of [
                    {
                        description: 'A traveler searches for a lost city.\nThe journey begins.',
                        genre: 'Fantasy',
                        narrativeStyle: 'Third person.\nA lyrical voice.',
                        plannedStart: 'A busy port.\nPříběh začíná. '.repeat(100),
                        plannedTarget: 'Discover the lost city. '.repeat(100),
                    },
                    {
                        description: 'A detective investigates a disappearance.',
                        genre: 'Mystery',
                        narrativeStyle: 'First person, past tense.',
                        plannedStart: 'A detective arrives.',
                        plannedTarget: 'The missing person returns.',
                    },
                    {
                        description: '',
                        genre: '',
                        narrativeStyle: '',
                        plannedStart: '',
                        plannedTarget: '',
                    },
                    {
                        description: null,
                        genre: null,
                        narrativeStyle: null,
                        plannedStart: null,
                        plannedTarget: null,
                    },
                ]) {
                    const updated = { ...stored, ...details };

                    await repository.update(updated);

                    await expect(selectFromDb(STORY_TABLE, { id: stored.id })).resolves.toEqual([
                        updated,
                    ]);
                    await expect(
                        repository.findOrCreateActiveStoryForContextId(contextIds.matching),
                    ).resolves.toEqual(updated);
                    await expect(selectFromDb(STORY_TABLE, { id: unrelated.id })).resolves.toEqual([
                        unrelated,
                    ]);
                }
            },
        );

        test.each([null, new Date('2026-01-01T00:00:00Z')])(
            'preserves the stored barrier %p when status and current chapter are unchanged',
            async (storyBarrierAt) => {
                const repository = new KyselyStoryRepository(database());
                const stored = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'new',
                    storyBarrierAt,
                });

                for (const suppliedBarrier of [
                    new Date('2000-01-01T00:00:00Z'),
                    new Date('2999-01-01T00:00:00Z'),
                    null,
                ]) {
                    const story: Story = {
                        ...stored,
                        contextId: contextIds.matching,
                        storyBarrierAt: suppliedBarrier,
                    };

                    await repository.update(story);

                    await expect(selectFromDb(STORY_TABLE, { id: stored.id })).resolves.toEqual([
                        stored,
                    ]);
                    await expect(
                        repository.findOrCreateActiveStoryForContextId(contextIds.matching),
                    ).resolves.toEqual(stored);
                }
            },
        );

        test('sets, changes, and clears the current chapter only for the requested story', async () => {
            const repository = new KyselyStoryRepository(database());
            const story = await repository.findOrCreateActiveStoryForContextId(contextIds.matching);
            const unrelated = await createInDb(STORY_TABLE, {
                contextId: contextIds.other,
                status: 'new',
            });
            const firstChapter = await createInDb(CHAPTER_TABLE, {
                number: 1,
                name: 'Opening',
                description: 'Meet the village residents.',
                plannedStart: 'Begin the adventure',
                plannedTarget: 'Leave the village',
                storyId: story.id,
            });
            const secondChapter = await createInDb(CHAPTER_TABLE, {
                number: 2,
                name: 'Journey',
                description: 'Travel through the forest.',
                plannedStart: 'Enter the forest',
                plannedTarget: 'Reach the city',
                storyId: story.id,
            });

            for (const currentChapterId of [firstChapter.id, secondChapter.id, null]) {
                const unchanged = await db
                    .updateTable(STORY_TABLE)
                    .set({ storyBarrierAt: new Date('2000-01-01T00:00:00Z') })
                    .where('id', '=', story.id)
                    .returningAll()
                    .executeTakeFirstOrThrow();

                await repository.update(unchanged);

                await expect(selectFromDb(STORY_TABLE, { id: story.id })).resolves.toEqual([
                    unchanged,
                ]);
                const updated: Story = {
                    ...story,
                    currentChapterId,
                    storyBarrierAt: new Date('2999-01-01T00:00:00Z'),
                };
                const startedAt = Date.now();

                await repository.update(updated);

                const [saved] = await selectFromDb(STORY_TABLE, { id: story.id });
                expect(saved).toEqual({ ...updated, storyBarrierAt: expect.any(Date) });
                expect(saved?.storyBarrierAt?.getTime()).toBeGreaterThanOrEqual(startedAt);
                expect(saved?.storyBarrierAt?.getTime()).toBeLessThanOrEqual(Date.now());
                await expect(
                    repository.findOrCreateActiveStoryForContextId(contextIds.matching),
                ).resolves.toEqual(saved);
                await expect(selectFromDb(STORY_TABLE, { id: unrelated.id })).resolves.toEqual([
                    unrelated,
                ]);
            }
        });

        test.each<StoryStatus>(['new', 'in-progress', 'closed'])(
            'persists the %s status only for the requested story ID',
            async (status) => {
                const stored = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: status === 'closed' ? 'new' : 'closed',
                    storyBarrierAt: new Date('2000-01-01T00:00:00Z'),
                });
                const sameContextId = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'closed',
                });
                const unrelated = await createInDb(STORY_TABLE, {
                    contextId: contextIds.other,
                    status: 'new',
                });
                const repository = new KyselyStoryRepository(database());
                const story: Story = {
                    ...stored,
                    contextId: contextIds.matching,
                    status,
                    storyBarrierAt: new Date('2999-01-01T00:00:00Z'),
                };
                const startedAt = Date.now();

                await expect(repository.update(story)).resolves.toBeUndefined();
                const [saved] = await selectFromDb(STORY_TABLE, { id: story.id });
                expect(saved).toEqual({ ...story, storyBarrierAt: expect.any(Date) });
                expect(saved?.storyBarrierAt?.getTime()).toBeGreaterThanOrEqual(startedAt);
                expect(saved?.storyBarrierAt?.getTime()).toBeLessThanOrEqual(Date.now());
                await repository.update(story);

                const matching = await selectFromDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                });
                expect(matching).toHaveLength(2);
                expect(matching).toEqual(expect.arrayContaining([saved, sameContextId]));
                await expect(
                    selectFromDb(STORY_TABLE, { contextId: contextIds.other }),
                ).resolves.toEqual([unrelated]);
            },
        );

        test.each<StoryStatus>(['new', 'in-progress'])(
            'ignores a changed context ID when updating the status to %s',
            async (status) => {
                const stored = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status: 'new',
                });
                const repository = new KyselyStoryRepository(database());
                const story: Story = {
                    ...stored,
                    contextId: contextIds.other,
                    status,
                };

                await repository.update(story);

                await expect(
                    selectFromDb(STORY_TABLE, { contextId: contextIds.matching }),
                ).resolves.toEqual([
                    {
                        ...stored,
                        status,
                        storyBarrierAt: status === 'new' ? null : expect.any(Date),
                    },
                ]);
                await expect(
                    selectFromDb(STORY_TABLE, { contextId: contextIds.other }),
                ).resolves.toEqual([]);
            },
        );

        test('throws for a missing story without changing another story with the same context ID', async () => {
            const stored = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'new',
            });
            const removed = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'closed',
            });
            await deleteFromDb(STORY_TABLE, { id: removed.id });
            const repository = new KyselyStoryRepository(database());

            await expect(
                repository.update({
                    ...removed,
                    status: 'in-progress',
                }),
            ).rejects.toThrow(`Story with ID ${removed.id.toString()} not found`);

            await expect(
                selectFromDb(STORY_TABLE, { contextId: contextIds.matching }),
            ).resolves.toEqual([stored]);
        });

        test('allows a new active story to be created after saving a closed status', async () => {
            const repository = new KyselyStoryRepository(database());
            const story = await repository.findOrCreateActiveStoryForContextId(contextIds.matching);
            const closed: Story = { ...story, status: 'closed' };

            await repository.update(closed);

            const active = await repository.findOrCreateActiveStoryForContextId(
                contextIds.matching,
            );
            expect(active.id).not.toBe(closed.id);
            expect(active.status).toBe('new');
            const stored = await selectFromDb(STORY_TABLE, { contextId: contextIds.matching });
            expect(stored).toHaveLength(2);
            expect(stored).toEqual(
                expect.arrayContaining([{ ...closed, storyBarrierAt: expect.any(Date) }, active]),
            );
        });
    });

    describe('findOrCreateActiveStoryForContextId', () => {
        test('creates and returns a new domain story with a generated ID when none exists', async () => {
            const repository = new KyselyStoryRepository(database());

            const story = await repository.findOrCreateActiveStoryForContextId(contextIds.matching);

            expect(story).toEqual({
                id: expect.any(Number),
                contextId: contextIds.matching,
                status: 'new',
                description: null,
                genre: null,
                narrativeStyle: null,
                plannedStart: null,
                plannedTarget: null,
                currentChapterId: null,
                storyBarrierAt: null,
            });
            expect(story.id).toBeGreaterThan(0);
            await expect(
                selectFromDb(STORY_TABLE, { contextId: contextIds.matching }),
            ).resolves.toEqual([story]);
        });

        test.each<StoryStatus>(['new', 'in-progress'])(
            'returns a %s story as a domain story',
            async (status) => {
                const db = database();
                const inserted = await createInDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                    status,
                    description: 'An expedition into an ancient forest.',
                    genre: 'Adventure',
                    narrativeStyle: 'Third person, present tense.',
                    plannedStart: 'The traveler leaves home.',
                    plannedTarget: 'The traveler reaches the city.',
                });
                const repository = new KyselyStoryRepository(db);

                await expect(
                    repository.findOrCreateActiveStoryForContextId(contextIds.matching),
                ).resolves.toEqual({
                    id: inserted.id,
                    contextId: contextIds.matching,
                    status,
                    description: inserted.description,
                    genre: inserted.genre,
                    narrativeStyle: inserted.narrativeStyle,
                    plannedStart: inserted.plannedStart,
                    plannedTarget: inserted.plannedTarget,
                    currentChapterId: null,
                    storyBarrierAt: null,
                });
                await expect(
                    selectFromDb(STORY_TABLE, { contextId: contextIds.matching }),
                ).resolves.toEqual([inserted]);
            },
        );

        test('creates a new story when only closed stories match', async () => {
            const db = database();
            const closed = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'closed',
            });
            const repository = new KyselyStoryRepository(db);

            const story = await repository.findOrCreateActiveStoryForContextId(contextIds.matching);

            expect(story).toEqual({
                id: expect.any(Number),
                contextId: contextIds.matching,
                status: 'new',
                description: null,
                genre: null,
                narrativeStyle: null,
                plannedStart: null,
                plannedTarget: null,
                currentChapterId: null,
                storyBarrierAt: null,
            });
            expect(story.id).not.toBe(closed.id);
            await expect(
                selectFromDb(STORY_TABLE, { contextId: contextIds.matching }),
            ).resolves.toEqual(expect.arrayContaining([closed, story]));
        });

        test('creates a separate story when an active story belongs to another context ID', async () => {
            const db = database();
            const unrelated = await createInDb(STORY_TABLE, {
                contextId: contextIds.other,
                status: 'new',
            });
            const repository = new KyselyStoryRepository(db);

            const story = await repository.findOrCreateActiveStoryForContextId(contextIds.matching);

            expect(story).toEqual({
                id: expect.any(Number),
                contextId: contextIds.matching,
                status: 'new',
                description: null,
                genre: null,
                narrativeStyle: null,
                plannedStart: null,
                plannedTarget: null,
                currentChapterId: null,
                storyBarrierAt: null,
            });
            expect(story.id).not.toBe(unrelated.id);
            await expect(
                selectFromDb(STORY_TABLE, { contextId: contextIds.matching }),
            ).resolves.toEqual([story]);
            await expect(
                selectFromDb(STORY_TABLE, { contextId: contextIds.other }),
            ).resolves.toEqual([unrelated]);
        });

        test('returns the matching active story among closed and unrelated stories', async () => {
            const db = database();
            await createInDb(STORY_TABLE, { contextId: contextIds.matching, status: 'closed' });
            await createInDb(STORY_TABLE, {
                contextId: contextIds.other,
                status: 'new',
            });
            const inserted = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'in-progress',
            });
            const repository = new KyselyStoryRepository(db);

            await expect(
                repository.findOrCreateActiveStoryForContextId(contextIds.matching),
            ).resolves.toEqual({
                id: inserted.id,
                contextId: contextIds.matching,
                status: 'in-progress',
                description: null,
                genre: null,
                narrativeStyle: null,
                plannedStart: null,
                plannedTarget: null,
                currentChapterId: null,
                storyBarrierAt: null,
            });
        });

        test('returns the same story on repeated calls', async () => {
            const repository = new KyselyStoryRepository(database());
            const story = await repository.findOrCreateActiveStoryForContextId(contextIds.matching);

            await expect(
                repository.findOrCreateActiveStoryForContextId(contextIds.matching),
            ).resolves.toEqual(story);
            await expect(
                selectFromDb(STORY_TABLE, { contextId: contextIds.matching }),
            ).resolves.toEqual([story]);
        });
    });
});
