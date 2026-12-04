import type { Id } from '../Shared/Id.js';
import type { IOMessageOutbound } from './IOMessageOutbound.js';

/**
 * UI-agnostic interface for sending messages to users.
 * Implementations route to different UI channels (console, web, chat bot).
 */
export interface IOChannelSender {
    /** Sends one outbound message and returns its external messageContextId. */
    send(message: IOMessageOutbound): Promise<Id>;
}
