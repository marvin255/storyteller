import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { Chapter } from './Chapter.js';

/** Stores story chapters. */
export interface ChapterRepository {
    /** Creates chapters in bulk and returns them with their generated IDs. */
    create(chapters: Omit<Chapter, 'id'>[]): Promise<Chapter[]>;

    /** Updates one chapter by ID; throws if it does not exist. */
    update(chapter: Chapter): Promise<void>;
}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const ChapterRepository = repositoryToken<ChapterRepository>('ChapterRepository');
