import type { Id } from '../Shared/Id.js';

/**
 * Complete message structure for all I/O communication.
 * Used for both user input and engine output.
 */
export interface IOMessage {
    /** Message direction relative to the engine */
    type: 'inbound' | 'outbound';
    /** Unique identifier for this message */
    messageId: Id;
    /** Identifies the context in the external source. Messages sharing this ID belong to the same context. */
    contextId: Id;
    /** User identifier */
    userId: Id;
    /** Message content */
    content: string;
    /** Timestamp when the message was created */
    createdAt: Date;
}
