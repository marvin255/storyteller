import type { IOMessage } from '../IOChannel/IOMessage.js';

/**
 * Narrative generator engine - processes user input and produces story responses.
 */
export interface Engine {
    /** Handle incoming messages from UI and generate narrative responses */
    handle(message: IOMessage | IOMessage[]): Promise<void>;
}
