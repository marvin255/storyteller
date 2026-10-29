import { describe, expect, test } from '@jest/globals';

import type { Place } from '../../../../../src/Contracts/Domain/Place/Place.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { PLACE_TABLE } from '../../../../../src/Persistence/Kysely/Place/KyselyPlace.js';
import { KyselyPlaceRepository } from '../../../../../src/Persistence/Kysely/Place/KyselyPlaceRepository.js';
import { STORY_TABLE } from '../../../../../src/Persistence/Kysely/Story/KyselyStory.js';
import { createDeleteHelper } from '../../../../helper/Database/createDeleteHelper.js';
import { createInsertHelper } from '../../../../helper/Database/createInsertHelper.js';
import { createSelectHelper } from '../../../../helper/Database/createSelectHelper.js';
import { useTestDatabase } from '../../../../helper/Database/useTestDatabase.js';

describe('KyselyPlaceRepository', () => {
    const database = useTestDatabase();
    const createInDb = createInsertHelper(database);
    const selectFromDb = createSelectHelper(database);
    const deleteFromDb = createDeleteHelper(database);
    const createStory = () =>
        createInDb(STORY_TABLE, {
            contextId: createId('KyselyPlaceRepository'),
            status: 'new',
        });
    const createPlace = (storyId: number): Omit<Place, 'id'> => ({
        name: 'Harbor',
        description: 'A busy port.\nPříběh začíná. '.repeat(100),
        storyId,
    });

    describe('create', () => {
        test('stores a batch with generated IDs for the supplied stories', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            const places = [
                createPlace(story.id),
                { ...createPlace(otherStory.id), name: 'Forest' },
            ];
            const original = places.map((place) => ({ ...place }));
            const repository = new KyselyPlaceRepository(database());

            const stored = await repository.create(places);

            expect(stored).toEqual(places.map((place) => ({ ...place, id: expect.any(Number) })));
            expect(stored[0]?.id).not.toBe(stored[1]?.id);
            expect(stored.every((place) => place.id > 0)).toBe(true);
            for (const place of stored) {
                await expect(selectFromDb(PLACE_TABLE, { id: place.id })).resolves.toEqual([place]);
            }
            expect(places).toEqual(original);
        });

        test('returns an empty list without changing existing places for an empty batch', async () => {
            const story = await createStory();
            const existing = await createInDb(PLACE_TABLE, createPlace(story.id));
            const repository = new KyselyPlaceRepository(database());

            await expect(repository.create([])).resolves.toEqual([]);

            await expect(selectFromDb(PLACE_TABLE, { storyId: story.id })).resolves.toEqual([
                existing,
            ]);
        });

        test('rejects a batch when a place refers to a missing story', async () => {
            const story = await createStory();
            const removedStory = await createStory();
            await deleteFromDb(STORY_TABLE, { id: removedStory.id });
            const repository = new KyselyPlaceRepository(database());

            await expect(
                repository.create([createPlace(story.id), createPlace(removedStory.id)]),
            ).rejects.toMatchObject({ code: '23503' });
        });
    });

    describe('update', () => {
        test('updates one place and leaves other places unchanged', async () => {
            const story = await createStory();
            const stored = await createInDb(PLACE_TABLE, createPlace(story.id));
            const unrelated = await createInDb(PLACE_TABLE, createPlace(story.id));
            const place: Place = {
                ...stored,
                name: 'Updated name',
                description: 'Updated description. '.repeat(100),
            };
            const original = { ...place };
            const repository = new KyselyPlaceRepository(database());

            await expect(repository.update(place)).resolves.toBeUndefined();

            await expect(selectFromDb(PLACE_TABLE, { id: stored.id })).resolves.toEqual([place]);
            await expect(selectFromDb(PLACE_TABLE, { id: unrelated.id })).resolves.toEqual([
                unrelated,
            ]);
            expect(place).toEqual(original);
        });

        test('rejects a place that does not exist', async () => {
            const story = await createStory();
            const stored = await createInDb(PLACE_TABLE, createPlace(story.id));
            await deleteFromDb(PLACE_TABLE, { id: stored.id });
            const repository = new KyselyPlaceRepository(database());

            await expect(repository.update(stored)).rejects.toThrow(
                `Place with ID ${stored.id.toString()} not found`,
            );
        });

        test('matches by ID regardless of the supplied story ID', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            const stored = await createInDb(PLACE_TABLE, createPlace(story.id));
            const repository = new KyselyPlaceRepository(database());

            await expect(
                repository.update({
                    ...stored,
                    name: 'Changed',
                    storyId: otherStory.id,
                }),
            ).resolves.toBeUndefined();

            await expect(selectFromDb(PLACE_TABLE, { id: stored.id })).resolves.toEqual([
                { ...stored, name: 'Changed' },
            ]);
        });
    });
});
