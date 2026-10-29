import type { Story } from '../Story/Story.js';

/** A chapter belonging to a story. */
export interface Chapter {
    /** Database row ID. */
    id: number;
    /** Chapter name. */
    name: string;
    /** Planned opening of the chapter. */
    plannedStart: string;
    /** Planned outcome of the chapter. */
    plannedTarget: string;
    /** Linked story ID. */
    storyId: Story['id'];
}
