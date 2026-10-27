import type { Id } from '../Shared/Id.js';

/** A message sent by the engine. */
export interface IOMessageOutbound {
    /** Message ID unique within the engine. */
    messageLocalId: Id;
    /** External context ID shared by related messages. */
    contextId: Id;
    /** Message text. */
    content: string;
}
