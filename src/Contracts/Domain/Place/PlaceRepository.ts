import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { Place } from './Place.js';

/** Stores story places. */
export interface PlaceRepository {
    /** Creates places in bulk and returns them with their generated IDs. */
    create(places: Omit<Place, 'id'>[]): Promise<Place[]>;

    /** Updates one place by ID; throws if it does not exist. */
    update(place: Place): Promise<void>;
}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const PlaceRepository = repositoryToken<PlaceRepository>('PlaceRepository');
