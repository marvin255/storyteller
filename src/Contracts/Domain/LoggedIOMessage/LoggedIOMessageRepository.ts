import type { IOMessageInbound } from '../../IOChannel/IOMessageInbound.js';
import type { IOMessageOutbound } from '../../IOChannel/IOMessageOutbound.js';
import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { LoggedIOMessage } from './LoggedIOMessage.js';

/** Provides access to logged inbound and outbound messages. */
export interface LoggedIOMessageRepository {
    /**
     * Inserts new inbound messages as unhandled and unlinked to a story.
     * Returns new and existing messages ordered by creation time.
     */
    persistInbound(messages: IOMessageInbound | IOMessageInbound[]): Promise<LoggedIOMessage[]>;

    /**
     * Inserts every outbound message as a new, unhandled log.
     * External message, user, and story IDs start as null.
     */
    persistOutbound(
        messages:
            | Omit<IOMessageOutbound, 'messageLocalId'>
            | Omit<IOMessageOutbound, 'messageLocalId'>[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<LoggedIOMessage[]>;

    /** Mark the selected logs handled, updating only supplied fields and preserving omitted fields. */
    markAllHandled(
        messages: LoggedIOMessage | LoggedIOMessage[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<void>;

    /** Mark one log handled, updating only supplied fields and preserving omitted fields. */
    markHandled(
        message: LoggedIOMessage,
        updates?: Partial<Pick<LoggedIOMessage, 'messageContextId' | 'userId' | 'storyId'>>,
    ): Promise<void>;
}

/** A unique token used to retrieve the message repository from the EntityManager. */
// eslint-disable-next-line no-redeclare
export const LoggedIOMessageRepository = repositoryToken<LoggedIOMessageRepository>(
    'LoggedIOMessageRepository',
);
