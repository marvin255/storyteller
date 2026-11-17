import type { LoggedIOMessageStatus } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessageStatus.js';
import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';

/** The validation result for an inbound message. */
export type ValidatorItemResult = Readonly<{
    status: LoggedIOMessageStatus;
    statusReason: string | null;
    message: Readonly<IOMessageInbound>;
}>;
