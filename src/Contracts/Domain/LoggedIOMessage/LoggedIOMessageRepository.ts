import type { IOMessageInbound } from '../../IOChannel/IOMessageInbound.js';
import type { IOMessageOutbound } from '../../IOChannel/IOMessageOutbound.js';
import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { LoggedIOMessage } from './LoggedIOMessage.js';

/** Stores inbound and outbound message logs. */
export interface LoggedIOMessageRepository {
    /**
     * Inserts missing inbound logs as unhandled, with no story.
     * Returns new and existing logs in creation order.
     */
    persistInbound(messages: IOMessageInbound | IOMessageInbound[]): Promise<LoggedIOMessage[]>;

    /**
     * Creates a new, unhandled log for each outbound message, with no external message ID.
     * User and story IDs default to null unless supplied.
     */
    persistOutbound(
        messages:
            | Omit<IOMessageOutbound, 'messageLocalId'>
            | Omit<IOMessageOutbound, 'messageLocalId'>[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<LoggedIOMessage[]>;

    /** Marks selected logs handled; omitted fields stay unchanged. */
    markAllHandled(
        messages: LoggedIOMessage | LoggedIOMessage[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<void>;

    /** Marks one log handled; omitted fields stay unchanged. */
    markHandled(
        message: LoggedIOMessage,
        updates?: Partial<Pick<LoggedIOMessage, 'messageContextId' | 'userId' | 'storyId'>>,
    ): Promise<void>;
}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const LoggedIOMessageRepository = repositoryToken<LoggedIOMessageRepository>(
    'LoggedIOMessageRepository',
);
