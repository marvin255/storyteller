import type { IOMessage } from './IOMessage.js';

/**
 * UI-agnostic interface for sending messages to users.
 * Implementations route to different UI channels (console, web, chat bot).
 */
export interface IOChannelSender {
    /** Send narrative responses to the user via the UI channel */
    send(message: IOMessage | IOMessage[]): Promise<void>;
}
