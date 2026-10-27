import type { Id } from '../../Shared/Id.js';
import type { Story } from '../Story/Story.js';

/** A persisted message with an optional story and engine processing state. */
export interface LoggedIOMessage {
    /** Database row ID. */
    id: number;
    /** Message context ID, unique within its external context. */
    messageContextId: Id;
    /** External context ID grouping related messages. */
    contextId: Id;
    /** User ID associated with the message. */
    userId: Id;
    /** Linked story ID, or null if unassigned. */
    storyId: Story['id'] | null;
    /** Message direction relative to the engine. */
    type: 'inbound' | 'outbound';
    /** Message content. */
    content: string;
    /** Whether the engine has finished processing the message. */
    isHandled: boolean;
    /** Original message creation time. */
    createdAt: Date;
}
