import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';

/** The validation result for an inbound message. */
export type ValidatorItemResult = Readonly<{
    isVallid: boolean;
    error: string | null;
    message: Readonly<IOMessageInbound>;
}>;
