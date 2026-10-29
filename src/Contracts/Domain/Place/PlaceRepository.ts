import { repositoryToken } from '../../Persistence/RepositoryToken.js';

/** Stores story places. Methods will be added as place behavior is introduced. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface PlaceRepository {}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const PlaceRepository = repositoryToken<PlaceRepository>('PlaceRepository');
