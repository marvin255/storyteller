import type { Generated, Insertable, Selectable, Updateable } from 'kysely';

import type { LoggedIOMessage } from '../../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';

export const LOGGED_IO_MESSAGE_TABLE = 'io_message';

export interface LoggedIOMessageTable {
    id: Generated<number>;
    messageContextId: string | null;
    contextId: string;
    userId: string | null;
    content: string;
    locale: string | null;
    createdAt: Date;
    storyId: number | null;
    status: LoggedIOMessage['status'];
    statusReason: string | null;
    type: LoggedIOMessage['type'];
}

export type KyselyLoggedIOMessage = Selectable<LoggedIOMessageTable>;
export type NewKyselyLoggedIOMessage = Insertable<LoggedIOMessageTable>;
export type KyselyLoggedIOMessageUpdate = Updateable<LoggedIOMessageTable>;
