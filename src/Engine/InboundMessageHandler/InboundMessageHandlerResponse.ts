import type { LoggedIOMessage } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { Id } from '../../Contracts/Shared/Id.js';
import type { Locale } from '../../Contracts/Shared/Locale.js';

/** Valid stored messages, their context, and the first available locale. */
export interface InboundMessageHandlerResponse {
    readonly messages: readonly Readonly<LoggedIOMessage>[];
    readonly contextId: Id | undefined;
    readonly locale: Locale | undefined;
}
