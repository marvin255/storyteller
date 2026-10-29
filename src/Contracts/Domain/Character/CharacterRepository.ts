import { repositoryToken } from '../../Persistence/RepositoryToken.js';

/** Stores story characters. Methods will be added as character behavior is introduced. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface CharacterRepository {}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const CharacterRepository = repositoryToken<CharacterRepository>('CharacterRepository');
