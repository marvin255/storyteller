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
        test('sets, changes, and clears the story barrier only for the requested story', async () => {
            const repository = new KyselyStoryRepository(database());
            const story = await repository.findOrCreateActiveStoryForContextId(contextIds.matching);
            const unrelated = await createInDb(STORY_TABLE, {
                contextId: contextIds.other,
                status: 'new',
                storyBarrierAt: new Date('2026-01-01T00:00:00Z'),
            });

            for (const storyBarrierAt of [
                new Date('2026-01-02T00:00:00.123Z'),
                new Date('2026-01-03T00:00:00.456Z'),
                null,
            ]) {
                const updated: Story = { ...story, storyBarrierAt };

                await repository.update(updated);

                await expect(selectFromDb(STORY_TABLE, { id: story.id })).resolves.toEqual([
                    updated,
                ]);
                await expect(
                    repository.findOrCreateActiveStoryForContextId(contextIds.matching),
                ).resolves.toEqual(updated);
                await expect(selectFromDb(STORY_TABLE, { id: unrelated.id })).resolves.toEqual([
                    unrelated,
                ]);
            }
        });

        test('sets, changes, and clears the current chapter only for the requested story', async () => {
            const repository = new KyselyStoryRepository(database());
            const story = await repository.findOrCreateActiveStoryForContextId(contextIds.matching);
            const unrelated = await createInDb(STORY_TABLE, {
                contextId: contextIds.other,
                status: 'new',
            });
            const firstChapter = await createInDb(CHAPTER_TABLE, {
                name: 'Opening',
                plannedStart: 'Begin the adventure',
                plannedTarget: 'Leave the village',
                storyId: story.id,
            });
            const secondChapter = await createInDb(CHAPTER_TABLE, {
                name: 'Journey',
                plannedStart: 'Enter the forest',
                plannedTarget: 'Reach the city',
                storyId: story.id,
            });

            for (const currentChapterId of [firstChapter.id, secondChapter.id, null]) {
                const updated: Story = { ...story, currentChapterId };

                await repository.update(updated);

                await expect(selectFromDb(STORY_TABLE, { id: story.id })).resolves.toEqual([
                    updated,
                ]);
                await expect(
                    repository.findOrCreateActiveStoryForContextId(contextIds.matching),
                ).resolves.toEqual(updated);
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
                const story: Story = { ...stored, contextId: contextIds.matching, status };

                await expect(repository.update(story)).resolves.toBeUndefined();
                await repository.update(story);

                const matching = await selectFromDb(STORY_TABLE, {
                    contextId: contextIds.matching,
                });
                expect(matching).toHaveLength(2);
                expect(matching).toEqual(expect.arrayContaining([story, sameContextId]));
                await expect(
                    selectFromDb(STORY_TABLE, { contextId: contextIds.other }),
                ).resolves.toEqual([unrelated]);
            },
        );

        test('persists a changed context ID and status without changing the story ID', async () => {
            const stored = await createInDb(STORY_TABLE, {
                contextId: contextIds.matching,
                status: 'new',
            });
            const repository = new KyselyStoryRepository(database());
            const story: Story = {
                ...stored,
                contextId: contextIds.other,
                status: 'in-progress',
            };

            await repository.update(story);

            await expect(
                selectFromDb(STORY_TABLE, { contextId: contextIds.matching }),
            ).resolves.toEqual([]);
            await expect(
                selectFromDb(STORY_TABLE, { contextId: contextIds.other }),
            ).resolves.toEqual([story]);
        });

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
                    contextId: contextIds.matching,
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
            expect(stored).toEqual(expect.arrayContaining([closed, active]));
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
                });
                const repository = new KyselyStoryRepository(db);

                await expect(
                    repository.findOrCreateActiveStoryForContextId(contextIds.matching),
                ).resolves.toEqual({
                    id: inserted.id,
                    contextId: contextIds.matching,
                    status,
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
