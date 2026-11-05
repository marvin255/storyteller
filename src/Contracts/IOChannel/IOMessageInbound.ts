import type { Id } from '../Shared/Id.js';
import type { Locale } from '../Shared/Locale.js';

/** A message received by the engine. */
export interface IOMessageInbound {
    /** External message ID, unique within its context. */
    messageContextId: Id;
    /** External context ID shared by related messages. */
    contextId: Id;
    /** Associated user ID. */
    userId: Id;
    /** Message text. */
    content: string;
    /** Message locale. */
    locale: Locale;
    /** When the message was created. */
    createdAt: Date;
}
