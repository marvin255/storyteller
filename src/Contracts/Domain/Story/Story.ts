import type { Id } from '../../Shared/Id.js';
import type { StoryStatus } from './StoryStatus.js';

/**
 * Conversation context that groups user input and engine output.
 */
export interface Story {
    /** Unique identifier for this story. */
    id: number;
    /** Identifies the context in the external source. One context can have multiple stories, with at most one active story. */
    contextId: Id;
    /** Current status of the story. */
    status: StoryStatus;
    /** Current chapter ID, or null when no chapter is selected. */
    currentChapterId: number | null;
    /** Timestamp of the story barrier, or null when no barrier is set. */
    storyBarrierAt: Date | null;
}
