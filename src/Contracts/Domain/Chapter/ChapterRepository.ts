import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { Chapter } from './Chapter.js';

/** Stores story chapters. */
export interface ChapterRepository {
    /** Finds a chapter by ID belonging to the story, or null. */
    findChapterById(storyId: Chapter['storyId'], id: number): Promise<Chapter | null>;

    /** Finds the incomplete chapter with the lowest number for a story, or null. */
    findFirstIncompleteChapter(storyId: Chapter['storyId']): Promise<Chapter | null>;

    /** Finds the complete chapter with the highest number for a story, or null. */
    findLastCompleteChapter(storyId: Chapter['storyId']): Promise<Chapter | null>;

    /** Creates chapters in bulk and returns them with their generated IDs. */
    create(chapters: Omit<Chapter, 'id'>[]): Promise<Chapter[]>;

    /** Updates one chapter by ID; throws if it does not exist. */
    update(chapter: Chapter): Promise<void>;
}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const ChapterRepository = repositoryToken<ChapterRepository>('ChapterRepository');
