import type { LoggedIOMessage } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { Id } from '../../Contracts/Shared/Id.js';
import type { Locale } from '../../Contracts/Shared/Locale.js';

/** Pending stored inbound and internal messages, their context, and first available locale. */
export interface InboundMessageHandlerResponse {
    /** Pending inbound messages to partition by the story barrier. */
    readonly messages: readonly Readonly<LoggedIOMessage>[];
    /** Pending internal messages passed directly to pipeline operations. */
    readonly messagesInternal: readonly Readonly<LoggedIOMessage>[];
    readonly contextId: Id | undefined;
    readonly locale: Locale | undefined;
}
