import type { Kysely } from 'kysely';

import type { Character } from '../../../Contracts/Domain/Character/Character.js';
import type { CharacterRepository } from '../../../Contracts/Domain/Character/CharacterRepository.js';
import { createId } from '../../../Contracts/Shared/Id.js';
import type { KyselyDatabase } from '../KyselyDatabase.js';
import { CHARACTER_TABLE } from './KyselyCharacter.js';

/** A Kysely-based implementation of the CharacterRepository interface. */
export class KyselyCharacterRepository implements CharacterRepository {
    constructor(private db: Kysely<KyselyDatabase>) {}

    async create(characters: Omit<Character, 'id'>[]): Promise<Character[]> {
        if (characters.length === 0) {
            return [];
        }

        const rows = await this.db
            .insertInto(CHARACTER_TABLE)
            .values(
                characters.map(({ name, description, userId, storyId }) => ({
                    name,
                    description,
                    userId,
                    storyId,
                })),
            )
            .returningAll()
            .execute();

        return rows.map((row) => ({
            ...row,
            userId: row.userId === null ? null : createId(row.userId),
        }));
    }

    async update(character: Character): Promise<void> {
        const result = await this.db
            .updateTable(CHARACTER_TABLE)
            .set({
                name: character.name,
                description: character.description,
                userId: character.userId,
            })
            .where('id', '=', character.id)
            .executeTakeFirst();

        if (result.numUpdatedRows === 0n) {
            throw new Error(`Character with ID ${character.id.toString()} not found`);
        }
    }
}
