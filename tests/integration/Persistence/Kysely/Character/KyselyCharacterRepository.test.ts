import { describe, expect, test } from '@jest/globals';

import type { Character } from '../../../../../src/Contracts/Domain/Character/Character.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { CHARACTER_TABLE } from '../../../../../src/Persistence/Kysely/Character/KyselyCharacter.js';
import { KyselyCharacterRepository } from '../../../../../src/Persistence/Kysely/Character/KyselyCharacterRepository.js';
import { STORY_TABLE } from '../../../../../src/Persistence/Kysely/Story/KyselyStory.js';
import { createDeleteHelper } from '../../../../helper/Database/createDeleteHelper.js';
import { createInsertHelper } from '../../../../helper/Database/createInsertHelper.js';
import { createSelectHelper } from '../../../../helper/Database/createSelectHelper.js';
import { useTestDatabase } from '../../../../helper/Database/useTestDatabase.js';

describe('KyselyCharacterRepository', () => {
    const database = useTestDatabase();
    const createInDb = createInsertHelper(database);
    const selectFromDb = createSelectHelper(database);
    const deleteFromDb = createDeleteHelper(database);
    const createStory = () =>
        createInDb(STORY_TABLE, {
            contextId: createId('KyselyCharacterRepository'),
            status: 'new',
        });
    const createCharacter = (storyId: number): Omit<Character, 'id'> => ({
        name: 'Ada',
        description: 'A traveler.\nPříběh začíná. '.repeat(100),
        userId: null,
        storyId,
    });

    describe('create', () => {
        test('stores a batch with generated IDs and nullable or assigned users', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            const characters = [
                createCharacter(story.id),
                { ...createCharacter(otherStory.id), name: 'Bram', userId: createId('user-bram') },
            ];
            const original = characters.map((character) => ({ ...character }));
            const repository = new KyselyCharacterRepository(database());

            const stored = await repository.create(characters);

            expect(stored).toEqual(
                characters.map((character) => ({ ...character, id: expect.any(Number) })),
            );
            expect(stored[0]?.id).not.toBe(stored[1]?.id);
            expect(stored.every((character) => character.id > 0)).toBe(true);
            for (const character of stored) {
                await expect(selectFromDb(CHARACTER_TABLE, { id: character.id })).resolves.toEqual([
                    character,
                ]);
            }
            expect(characters).toEqual(original);
        });

        test('returns an empty list without changing existing characters for an empty batch', async () => {
            const story = await createStory();
            const existing = await createInDb(CHARACTER_TABLE, createCharacter(story.id));
            const repository = new KyselyCharacterRepository(database());

            await expect(repository.create([])).resolves.toEqual([]);

            await expect(selectFromDb(CHARACTER_TABLE, { storyId: story.id })).resolves.toEqual([
                existing,
            ]);
        });

        test('rejects a batch when a character refers to a missing story', async () => {
            const story = await createStory();
            const removedStory = await createStory();
            await deleteFromDb(STORY_TABLE, { id: removedStory.id });
            const repository = new KyselyCharacterRepository(database());

            await expect(
                repository.create([createCharacter(story.id), createCharacter(removedStory.id)]),
            ).rejects.toMatchObject({ code: '23503' });
        });
    });

    describe('update', () => {
        test.each([null, createId('updated-user')])(
            'updates one character including its user (%s)',
            async (userId) => {
                const story = await createStory();
                const stored = await createInDb(CHARACTER_TABLE, {
                    ...createCharacter(story.id),
                    userId: createId('original-user'),
                });
                const unrelated = await createInDb(CHARACTER_TABLE, createCharacter(story.id));
                const character: Character = {
                    ...stored,
                    name: 'Updated name',
                    description: 'Updated description. '.repeat(100),
                    userId,
                };
                const original = { ...character };
                const repository = new KyselyCharacterRepository(database());

                await expect(repository.update(character)).resolves.toBeUndefined();

                await expect(selectFromDb(CHARACTER_TABLE, { id: stored.id })).resolves.toEqual([
                    character,
                ]);
                await expect(selectFromDb(CHARACTER_TABLE, { id: unrelated.id })).resolves.toEqual([
                    unrelated,
                ]);
                expect(character).toEqual(original);
            },
        );

        test('rejects a character that does not exist', async () => {
            const story = await createStory();
            const stored = await createInDb(CHARACTER_TABLE, createCharacter(story.id));
            await deleteFromDb(CHARACTER_TABLE, { id: stored.id });
            const repository = new KyselyCharacterRepository(database());

            await expect(repository.update({ ...stored, userId: null })).rejects.toThrow(
                `Character with ID ${stored.id.toString()} not found`,
            );
        });

        test('matches by ID regardless of the supplied story ID', async () => {
            const story = await createStory();
            const otherStory = await createStory();
            const stored = await createInDb(CHARACTER_TABLE, createCharacter(story.id));
            const repository = new KyselyCharacterRepository(database());

            await expect(
                repository.update({
                    ...stored,
                    userId: null,
                    name: 'Changed',
                    storyId: otherStory.id,
                }),
            ).resolves.toBeUndefined();

            await expect(selectFromDb(CHARACTER_TABLE, { id: stored.id })).resolves.toEqual([
                { ...stored, name: 'Changed' },
            ]);
        });
    });
});
