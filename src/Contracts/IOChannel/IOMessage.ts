import type { Id } from "../Shared/Id.js";

/**
 * Complete message structure for all I/O communication.
 * Used for both user input and engine output.
 */
export interface IOMessage {
    /** Message context ID, unique within its external context. */
    messageContextId: Id;
    /** External context ID grouping related messages. */
    contextId: Id;
    /** User ID associated with the message. */
    userId: Id;
    /** Message direction relative to the engine. */
    type: 'inbound' | 'outbound';
    /** Message content. */
    content: string;
    /** Original message creation time. */
    createdAt: Date;
}
