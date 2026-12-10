import type { Story } from '../Story/Story.js';

/** A chapter belonging to a story. */
export interface Chapter {
    /** Database row ID. */
    id: number;
    /** Chapter's position in the story, starting at 1. */
    number: number;
    /** Chapter name. */
    name: string;
    /** Description of the chapter's events and purpose. */
    description: string;
    /** Planned opening of the chapter. */
    plannedStart: string | null;
    /** Planned outcome of the chapter. */
    plannedTarget: string | null;
    /** Important events that occurred during the chapter, separated by line breaks. */
    actionsLog: string | null;
    /** Whether the chapter has been completed. */
    isComplete: boolean;
    /** Linked story ID. */
    storyId: Story['id'];
}
