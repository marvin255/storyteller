import type { LoggedIOMessage } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { EntityManager } from '../../Contracts/Persistence/EntityManager.js';
import type { InboundMessageHandlerResponse } from './InboundMessageHandlerResponse.js';

/** Stores and validates inbound messages before engine processing. */
export interface InboundMessageHandler {
    /** Returns a new handler using the given entity manager without changing this handler. */
    withEntityManager(entityManager: EntityManager): Readonly<InboundMessageHandler>;

    /** Returns valid stored messages after persisting validation failures. */
    handle(message: IOMessageInbound | IOMessageInbound[]): Promise<InboundMessageHandlerResponse>;

    /** Marks processed messages successful with optional user and story updates. */
    markMessagesSuccessful(
        messages: LoggedIOMessage[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<void>;
}
