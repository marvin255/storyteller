import type { IOMessageOutbound } from '../../IOChannel/IOMessageOutbound.js';

/** An outbound message whose local ID may be omitted or undefined. */
export type IOMessageOutboundToPersist = Omit<IOMessageOutbound, 'messageLocalId'> & {
    messageLocalId?: IOMessageOutbound['messageLocalId'] | undefined;
};
