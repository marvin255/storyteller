import type { LoggedIOMessage } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { Id } from '../../Contracts/Shared/Id.js';

/** Valid stored messages and the first valid message's context. */
export interface InboundMessageHandlerResponse {
    readonly messages: readonly Readonly<LoggedIOMessage>[];
    readonly contextId: Id | undefined;
}
