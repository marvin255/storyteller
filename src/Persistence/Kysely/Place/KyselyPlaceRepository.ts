import type { Kysely } from 'kysely';

import type { Place } from '../../../Contracts/Domain/Place/Place.js';
import type { PlaceRepository } from '../../../Contracts/Domain/Place/PlaceRepository.js';
import type { KyselyDatabase } from '../KyselyDatabase.js';
import { PLACE_TABLE } from './KyselyPlace.js';

/** A Kysely-based implementation of the PlaceRepository interface. */
export class KyselyPlaceRepository implements PlaceRepository {
    constructor(private db: Kysely<KyselyDatabase>) {}

    async create(places: Omit<Place, 'id'>[]): Promise<Place[]> {
        if (places.length === 0) {
            return [];
        }

        return this.db
            .insertInto(PLACE_TABLE)
            .values(
                places.map(({ name, description, storyId }) => ({ name, description, storyId })),
            )
            .returningAll()
            .execute();
    }

    async update(place: Place): Promise<void> {
        const result = await this.db
            .updateTable(PLACE_TABLE)
            .set({ name: place.name, description: place.description })
            .where('id', '=', place.id)
            .executeTakeFirst();

        if (result.numUpdatedRows === 0n) {
            throw new Error(`Place with ID ${place.id.toString()} not found`);
        }
    }
}
