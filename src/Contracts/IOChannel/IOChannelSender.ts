import type { IOMessage } from './IOMessage.js';

/**
 * UI-agnostic interface for sending messages to users.
 * Implementations route to different UI channels (console, web, chat bot).
 */
export interface IOChannelSender {
    /**
     * Sends narrative responses via the UI channel and returns the messages actually sent.
     * Returned messages may have IDs assigned by the target service or combine multiple
     * input messages into one, so the returned array may differ from the input.
     */
    send(message: IOMessage | IOMessage[]): Promise<IOMessage[]>;
}
