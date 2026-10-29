import type { Id } from '../../Shared/Id.js';
import type { Story } from '../Story/Story.js';

/** A character belonging to a story. */
export interface Character {
    /** Database row ID. */
    id: number;
    /** Character name. */
    name: string;
    /** Character description. */
    description: string;
    /** Associated user ID, or null if unassigned. */
    userId: Id | null;
    /** Linked story ID. */
    storyId: Story['id'];
}
