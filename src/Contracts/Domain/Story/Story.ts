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
    /** Description of the story. */
    description: string | null;
    /** Planned opening of the story, or null until generated. */
    plannedStart: string | null;
    /** Planned outcome of the story, or null until generated. */
    plannedTarget: string | null;
    /** Genre of the story. */
    genre: string | null;
    /** Narrative style used to tell the story. */
    narrativeStyle: string | null;
    /** Current chapter ID, or null when no chapter is selected. */
    currentChapterId: number | null;
    /**
     * Cutoff for user messages created before the latest status or current chapter change
     * but received by the pipeline afterward. Set by the repository; null until the first change.
     */
    storyBarrierAt: Date | null;
}
