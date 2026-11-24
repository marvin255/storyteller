import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { InboundMessageHandlerResponse } from './InboundMessageHandlerResponse.js';

/** Stores and validates inbound messages before engine processing. */
export interface InboundMessageHandler {
    /** Returns valid stored messages after persisting validation failures. */
    handle(message: IOMessageInbound | IOMessageInbound[]): Promise<InboundMessageHandlerResponse>;
}
