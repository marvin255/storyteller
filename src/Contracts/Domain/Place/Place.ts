import type { Story } from '../Story/Story.js';

/** A place belonging to a story. */
export interface Place {
    /** Database row ID. */
    id: number;
    /** Place name. */
    name: string;
    /** Place description. */
    description: string;
    /** Linked story ID. */
    storyId: Story['id'];
}
