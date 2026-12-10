import { describe, expect, test } from '@jest/globals';

import type { Chapter } from '../../../../../src/Contracts/Domain/Chapter/Chapter.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { CHAPTER_TABLE } from '../../../../../src/Persistence/Kysely/Chapter/KyselyChapter.js';
import { KyselyChapterRepository } from '../../../../../src/Persistence/Kysely/Chapter/KyselyChapterRepository.js';
import { STORY_TABLE } from '../../../../../src/Persistence/Kysely/Story/KyselyStory.js';
import { createDeleteHelper } from '../../../../helper/Database/createDeleteHelper.js';
import { createInsertHelper } from '../../../../helper/Database/createInsertHelper.js';
import { createSelectHelper } from '../../../../helper/Database/createSelectHelper.js';
import { useTestDatabase } from '../../../../helper/Database/useTestDatabase.js';

describe('KyselyChapterRepository', () => {
    const database = useTestDatabase();
    const createInDb = createInsertHelper(database);
    const selectFromDb = createSelectHelper(database);
    const deleteFromDb = createDeleteHelper(database);
    const createStory = () =>
        createInDb(STORY_TABLE, {
            contextId: createId('KyselyChapterRepository'),
            status: 'new',
        });
    const createChapter = (storyId: number): Omit<Chapter, 'id'> => ({
        number: 1,
        name: 'Arrival',
        description: 'Arrive at the port.',
        plannedStart: 'A busy port.\nPříběh začíná. '.repeat(100),
        plannedTarget: 'Reach the destination. '.repeat(100),
        actionsLog: 'User arrived at the port.\nUživatel našel mapu.\n'.repeat(100),
        isComplete: false,
        storyId,
    });

    describe('findChapterById', () => {
        test.each([false, true])(
            'returns the chapter by ID when isComplete is %s',
            async (isComplete) => {
                const story = await createStory();
                await createInDb(CHAPTER_TABLE, createChapter(story.id));
                const chapter = await createInDb(CHAPTER_TABLE, {
                    ...createChapter(story.id),
                    number: 2,
                    isComplete,
                    plannedStart: null,
                    plannedTarget: null,
                    actionsLog: null,
                });
                const repository = new KyselyChapterRepository(database());

                await expect(repository.findChapterById(story.id, chapter.id)).resolves.toEqual(
                    chapter,
                );
            },
        );

        test('returns null when the chapter does not exist', async () => {
            const story = await createStory();
            await createInDb(CHAPTER_TABLE, createChapter(story.id));
            const chapter = await createInDb(CHAPTER_TABLE, createChapter(story.id));
            await deleteFromDb(CHAPTER_TABLE, { id: chapter.id });
            const repository = new KyselyChapterRepository(database());

            await expect(repository.findChapterById(story.id, chapter.id)).resolves.toBeNull();
        });

        test('returns null when the chapter belongs to another story', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            await createInDb(CHAPTER_TABLE, createChapter(story.id));
            const chapter = await createInDb(CHAPTER_TABLE, createChapter(otherStory.id));
            const repository = new KyselyChapterRepository(database());

            await expect(repository.findChapterById(story.id, chapter.id)).resolves.toBeNull();
        });
    });

    describe('findFirstIncompleteChapter', () => {
        test('returns the lowest numbered incomplete chapter belonging to the story', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            await createInDb(CHAPTER_TABLE, createChapter(otherStory.id));
            await createInDb(CHAPTER_TABLE, {
                ...createChapter(story.id),
                isComplete: true,
            });
            await createInDb(CHAPTER_TABLE, { ...createChapter(story.id), number: 3 });
            const firstIncomplete = await createInDb(CHAPTER_TABLE, {
                ...createChapter(story.id),
                number: 2,
                plannedStart: null,
                plannedTarget: null,
            });
            const repository = new KyselyChapterRepository(database());

            await expect(repository.findFirstIncompleteChapter(story.id)).resolves.toEqual(
                firstIncomplete,
            );
        });

        test('returns null when the story has no chapters', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            await createInDb(CHAPTER_TABLE, createChapter(otherStory.id));
            const repository = new KyselyChapterRepository(database());

            await expect(repository.findFirstIncompleteChapter(story.id)).resolves.toBeNull();
        });

        test('returns null when all chapters of the story are complete', async () => {
            const story = await createStory();
            await createInDb(CHAPTER_TABLE, {
                ...createChapter(story.id),
                isComplete: true,
            });
            const repository = new KyselyChapterRepository(database());

            await expect(repository.findFirstIncompleteChapter(story.id)).resolves.toBeNull();
        });
    });

    describe('findLastCompleteChapter', () => {
        test('returns the highest numbered complete chapter belonging to the story', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            await createInDb(CHAPTER_TABLE, {
                ...createChapter(otherStory.id),
                number: 5,
                isComplete: true,
            });
            const lastComplete = await createInDb(CHAPTER_TABLE, {
                ...createChapter(story.id),
                number: 3,
                isComplete: true,
                plannedStart: null,
                plannedTarget: null,
            });
            await createInDb(CHAPTER_TABLE, {
                ...createChapter(story.id),
                number: 1,
                isComplete: true,
            });
            await createInDb(CHAPTER_TABLE, { ...createChapter(story.id), number: 4 });
            const repository = new KyselyChapterRepository(database());

            await expect(repository.findLastCompleteChapter(story.id)).resolves.toEqual(
                lastComplete,
            );
        });

        test('returns null when the story has no chapters', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            await createInDb(CHAPTER_TABLE, {
                ...createChapter(otherStory.id),
                isComplete: true,
            });
            const repository = new KyselyChapterRepository(database());

            await expect(repository.findLastCompleteChapter(story.id)).resolves.toBeNull();
        });

        test('returns null when all chapters of the story are incomplete', async () => {
            const story = await createStory();
            await createInDb(CHAPTER_TABLE, createChapter(story.id));
            const repository = new KyselyChapterRepository(database());

            await expect(repository.findLastCompleteChapter(story.id)).resolves.toBeNull();
        });
    });

    describe('create', () => {
        test('stores a chapter without planned endpoints or an actions log', async () => {
            const story = await createStory();
            const chapter = {
                ...createChapter(story.id),
                plannedStart: null,
                plannedTarget: null,
                actionsLog: null,
            };
            const repository = new KyselyChapterRepository(database());

            const stored = await repository.create([chapter]);

            expect(stored).toEqual([{ ...chapter, id: expect.any(Number) }]);
            await expect(selectFromDb(CHAPTER_TABLE, { storyId: story.id })).resolves.toEqual(
                stored,
            );
        });

        test('stores a batch with generated IDs for the supplied stories', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            const chapters = [
                createChapter(story.id),
                { ...createChapter(otherStory.id), number: 2, name: 'Journey', isComplete: true },
            ];
            const original = chapters.map((chapter) => ({ ...chapter }));
            const repository = new KyselyChapterRepository(database());

            const stored = await repository.create(chapters);

            expect(stored).toEqual(
                chapters.map((chapter) => ({ ...chapter, id: expect.any(Number) })),
            );
            expect(stored[0]?.id).not.toBe(stored[1]?.id);
            expect(stored.every((chapter) => chapter.id > 0)).toBe(true);
            for (const chapter of stored) {
                await expect(selectFromDb(CHAPTER_TABLE, { id: chapter.id })).resolves.toEqual([
                    chapter,
                ]);
            }
            expect(chapters).toEqual(original);
        });

        test('returns an empty list without changing existing chapters for an empty batch', async () => {
            const story = await createStory();
            const existing = await createInDb(CHAPTER_TABLE, createChapter(story.id));
            const repository = new KyselyChapterRepository(database());

            await expect(repository.create([])).resolves.toEqual([]);

            await expect(selectFromDb(CHAPTER_TABLE, { storyId: story.id })).resolves.toEqual([
                existing,
            ]);
        });

        test('rejects a batch when a chapter refers to a missing story', async () => {
            const story = await createStory();
            const removedStory = await createStory();
            await deleteFromDb(STORY_TABLE, { id: removedStory.id });
            const repository = new KyselyChapterRepository(database());

            await expect(
                repository.create([createChapter(story.id), createChapter(removedStory.id)]),
            ).rejects.toMatchObject({ code: '23503' });
        });
    });

    describe('update', () => {
        test('marks a completed chapter as incomplete', async () => {
            const story = await createStory();
            const stored = await createInDb(CHAPTER_TABLE, {
                ...createChapter(story.id),
                isComplete: true,
            });
            const chapter = { ...stored, isComplete: false };
            const repository = new KyselyChapterRepository(database());

            await repository.update(chapter);

            await expect(selectFromDb(CHAPTER_TABLE, { id: stored.id })).resolves.toEqual([
                chapter,
            ]);
        });

        test('clears planned endpoints and the actions log', async () => {
            const story = await createStory();
            const stored = await createInDb(CHAPTER_TABLE, createChapter(story.id));
            const chapter = {
                ...stored,
                plannedStart: null,
                plannedTarget: null,
                actionsLog: null,
            };
            const repository = new KyselyChapterRepository(database());

            await repository.update(chapter);

            await expect(selectFromDb(CHAPTER_TABLE, { id: stored.id })).resolves.toEqual([
                chapter,
            ]);
        });

        test('updates one chapter and leaves other chapters unchanged', async () => {
            const story = await createStory();
            const stored = await createInDb(CHAPTER_TABLE, createChapter(story.id));
            const unrelated = await createInDb(CHAPTER_TABLE, createChapter(story.id));
            const chapter: Chapter = {
                ...stored,
                number: 3,
                name: 'Updated name',
                description: 'Updated chapter description.',
                plannedStart: 'Updated opening. '.repeat(100),
                plannedTarget: 'Updated outcome. '.repeat(100),
                actionsLog: 'User left the port.\nUser reached the destination.',
                isComplete: true,
            };
            const original = { ...chapter };
            const repository = new KyselyChapterRepository(database());

            await expect(repository.update(chapter)).resolves.toBeUndefined();

            await expect(selectFromDb(CHAPTER_TABLE, { id: stored.id })).resolves.toEqual([
                chapter,
            ]);
            await expect(selectFromDb(CHAPTER_TABLE, { id: unrelated.id })).resolves.toEqual([
                unrelated,
            ]);
            expect(chapter).toEqual(original);
        });

        test('rejects a chapter that does not exist', async () => {
            const story = await createStory();
            const stored = await createInDb(CHAPTER_TABLE, createChapter(story.id));
            await deleteFromDb(CHAPTER_TABLE, { id: stored.id });
            const repository = new KyselyChapterRepository(database());

            await expect(repository.update(stored)).rejects.toThrow(
                `Chapter with ID ${stored.id.toString()} not found`,
            );
        });

        test('matches by ID regardless of the supplied story ID', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            const stored = await createInDb(CHAPTER_TABLE, createChapter(story.id));
            const repository = new KyselyChapterRepository(database());

            await expect(
                repository.update({
                    ...stored,
                    name: 'Changed',
                    storyId: otherStory.id,
                }),
            ).resolves.toBeUndefined();

            await expect(selectFromDb(CHAPTER_TABLE, { id: stored.id })).resolves.toEqual([
                { ...stored, name: 'Changed' },
            ]);
        });
    });
});
