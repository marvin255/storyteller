import type { IOMessage } from '../../IOChannel/IOMessage.js';
import { repositoryToken } from '../../Persistence/RepositoryToken.js';
import type { LoggedIOMessage } from './LoggedIOMessage.js';

/** Provides access to logged inbound and outbound messages. */
export interface LoggedIOMessageRepository {
    /**
     * Inserts one or more I/O messages if they are not already logged.
     * Returns the logged messages for the inserted rows and already logged messages.
     */
    persist(messages: IOMessage | IOMessage[]): Promise<LoggedIOMessage[]>;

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
