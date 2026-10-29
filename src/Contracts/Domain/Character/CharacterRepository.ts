import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { Character } from './Character.js';

/** Stores story characters. */
export interface CharacterRepository {
    /** Creates characters in bulk and returns them with their generated IDs. */
    create(characters: Omit<Character, 'id'>[]): Promise<Character[]>;

    /** Updates one character by ID; throws if it does not exist. */
    update(character: Character): Promise<void>;
}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const CharacterRepository = repositoryToken<CharacterRepository>('CharacterRepository');
