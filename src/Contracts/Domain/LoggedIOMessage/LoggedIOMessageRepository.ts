import type { IOMessageInbound } from '../../IOChannel/IOMessageInbound.js';
import type { IOMessageOutbound } from '../../IOChannel/IOMessageOutbound.js';
import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { LoggedIOMessage } from './LoggedIOMessage.js';

/** Stores inbound, internal, and outbound message logs. */
export interface LoggedIOMessageRepository {
    /**
     * Inserts missing inbound or internal logs as pending, preserving their type, with no story.
     * Returns new and existing logs in creation order.
     */
    persistInbound(messages: IOMessageInbound | IOMessageInbound[]): Promise<LoggedIOMessage[]>;

    /**
     * Creates a new, pending log for each outbound message, with no external message ID.
     * User and story IDs default to null unless supplied.
     */
    persistOutbound(
        messages:
            | Omit<IOMessageOutbound, 'messageLocalId'>
            | Omit<IOMessageOutbound, 'messageLocalId'>[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<LoggedIOMessage[]>;

    /** Marks selected logs successful; omitted fields stay unchanged. */
    markAllSuccess(
        messages: LoggedIOMessage | LoggedIOMessage[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<void>;

    /** Marks one log successful; omitted fields stay unchanged. */
    markSuccess(
        message: LoggedIOMessage,
        updates?: Partial<Pick<LoggedIOMessage, 'messageContextId' | 'userId' | 'storyId'>>,
    ): Promise<void>;

    /** Marks selected logs invalid; omitted fields stay unchanged. */
    markInvalid(
        messages: LoggedIOMessage | LoggedIOMessage[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId' | 'statusReason'>>,
    ): Promise<void>;
}

/** Token for retrieving this repository from the entity manager. */
// eslint-disable-next-line no-redeclare
export const LoggedIOMessageRepository = repositoryToken<LoggedIOMessageRepository>(
    'LoggedIOMessageRepository',
);
