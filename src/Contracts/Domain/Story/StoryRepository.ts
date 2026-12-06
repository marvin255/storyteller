import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { Id } from '../../Shared/Id.js';
import type { Story } from './Story.js';

/** Stores conversation stories. */
export interface StoryRepository {
    /** Finds or creates an active story per context, safely across concurrent calls. */
    findOrCreateActiveStoryForContextId(contextId: Id): Promise<Story>;

    /** Updates story details, status, and current chapter by ID, advancing the message barrier when status or current chapter changes; throws if the story does not exist. */
    update(
        story: Pick<
            Story,
            | 'id'
            | 'status'
            | 'currentChapterId'
            | 'description'
            | 'genre'
            | 'narrativeStyle'
            | 'plannedStart'
            | 'plannedTarget'
        >,
    ): Promise<void>;
}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const StoryRepository = repositoryToken<StoryRepository>('StoryRepository');
