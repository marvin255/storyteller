import type { Expression, Kysely, SqlBool } from 'kysely';

import type { LoggedIOMessage } from '../../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { LoggedIOMessageRepository } from '../../../Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import type { IOMessage } from '../../../Contracts/IOChannel/IOMessage.js';
import { createId } from '../../../Contracts/Shared/Id.js';
import type { KyselyDatabase } from '../KyselyDatabase.js';
import {
    type KyselyLoggedIOMessage,
    LOGGED_IO_MESSAGE_TABLE,
    type NewKyselyLoggedIOMessage,
} from './KyselyLoggedIOMessage.js';

/** Converts a stored row while preserving the original message context ID. */
const convertKyselyToDomain = (message: KyselyLoggedIOMessage): LoggedIOMessage => ({
    id: message.id,
    messageContextId: createId(message.messageContextId),
    contextId: createId(message.contextId),
    userId: createId(message.userId),
    content: message.content,
    createdAt: message.createdAt,
    storyId: message.storyId,
    isHandled: message.isHandled,
    type: message.type,
});

/** A Kysely-based implementation of the LoggedIOMessageRepository interface. */
export class KyselyLoggedIOMessageRepository implements LoggedIOMessageRepository {
    constructor(private db: Kysely<KyselyDatabase>) {}

    async persist(messages: IOMessage | IOMessage[]): Promise<LoggedIOMessage[]> {
        const messageList = Array.isArray(messages) ? messages : [messages];
        if (messageList.length === 0) {
            return Promise.resolve([]);
        }

        const deduplicatedMessagesKeys = new Set();
        const deduplicatedMessages = messageList.filter((message) => {
            const key = this.createMessageKey(message);
            if (deduplicatedMessagesKeys.has(key)) {
                return false;
            }
            deduplicatedMessagesKeys.add(this.createMessageKey(message));
            return true;
        });

        const newMessages: NewKyselyLoggedIOMessage[] = deduplicatedMessages.map((message) => ({
            messageContextId: message.messageContextId,
            contextId: message.contextId,
            userId: message.userId,
            content: message.content,
            createdAt: message.createdAt,
            storyId: null,
            type: message.type,
            isHandled: false,
        }));

        await this.db
            .insertInto(LOGGED_IO_MESSAGE_TABLE)
            .values(newMessages)
            .onConflict((oc) => oc.columns(['contextId', 'messageContextId']).doNothing())
            .execute();

        const rows = await this.db
            .selectFrom(LOGGED_IO_MESSAGE_TABLE)
            .selectAll()
            .where((eb) => {
                const ors: Expression<SqlBool>[] = [];
                deduplicatedMessages.forEach(({ contextId, messageContextId }) => {
                    ors.push(
                        eb.and([
                            eb('contextId', '=', contextId),
                            eb('messageContextId', '=', messageContextId),
                        ]),
                    );
                });
                return eb.or(ors);
            })
            .orderBy('createdAt', 'asc')
            .execute();

        return rows.map(convertKyselyToDomain);
    }

    async markAllHandled(
        messages: LoggedIOMessage | LoggedIOMessage[],
        updates: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>> = {},
    ): Promise<void> {
        const messageList = Array.isArray(messages) ? messages : [messages];
        if (messageList.length === 0) {
            return;
        }

        const logIds = messageList.map((message) => message.id);
        await this.db
            .updateTable(LOGGED_IO_MESSAGE_TABLE)
            .set({
                ...updates,
                isHandled: true,
            })
            .where('id', 'in', logIds)
            .execute();
    }

    async markHandled(
        message: LoggedIOMessage,
        updates: Partial<Pick<LoggedIOMessage, 'messageContextId' | 'userId' | 'storyId'>> = {},
    ): Promise<void> {
        await this.db
            .updateTable(LOGGED_IO_MESSAGE_TABLE)
            .set({
                ...updates,
                isHandled: true,
            })
            .where('id', '=', message.id)
            .execute();
    }

    private createMessageKey({
        contextId,
        messageContextId,
    }: IOMessage | KyselyLoggedIOMessage): string {
        return JSON.stringify([contextId, messageContextId]);
    }
}
