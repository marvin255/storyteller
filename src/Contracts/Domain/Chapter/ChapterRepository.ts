import { repositoryToken } from '../../Persistence/RepositoryToken.js';

/** Stores story chapters. Methods will be added as chapter behavior is introduced. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ChapterRepository {}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const ChapterRepository = repositoryToken<ChapterRepository>('ChapterRepository');
