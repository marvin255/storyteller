import type { Expression, Kysely, SqlBool } from 'kysely';

import type { LoggedIOMessage } from '../../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import type { LoggedIOMessageRepository } from '../../../Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import type { IOMessageInbound } from '../../../Contracts/IOChannel/IOMessageInbound.js';
import type { IOMessageOutbound } from '../../../Contracts/IOChannel/IOMessageOutbound.js';
import { createId } from '../../../Contracts/Shared/Id.js';
import { createLocale } from '../../../Contracts/Shared/Locale.js';
import type { KyselyDatabase } from '../KyselyDatabase.js';
import {
    type KyselyLoggedIOMessage,
    LOGGED_IO_MESSAGE_TABLE,
    type NewKyselyLoggedIOMessage,
} from './KyselyLoggedIOMessage.js';

/** Converts a database row to a message log. */
const convertKyselyToDomain = (message: KyselyLoggedIOMessage): LoggedIOMessage => ({
    id: message.id,
    messageContextId: message.messageContextId === null ? null : createId(message.messageContextId),
    contextId: createId(message.contextId),
    userId: message.userId === null ? null : createId(message.userId),
    content: message.content,
    locale: message.locale === null ? null : createLocale(message.locale),
    createdAt: message.createdAt,
    storyId: message.storyId,
    status: message.status,
    statusReason: message.statusReason,
    type: message.type,
});

/** Stores and updates message logs using Kysely. */
export class KyselyLoggedIOMessageRepository implements LoggedIOMessageRepository {
    constructor(private db: Kysely<KyselyDatabase>) {}

    async persistInbound(
        messages: IOMessageInbound | IOMessageInbound[],
    ): Promise<LoggedIOMessage[]> {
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
            locale: message.locale,
            createdAt: message.createdAt,
            storyId: null,
            type: message.type,
            status: 'pending',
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

    async markInvalid(
        messages: LoggedIOMessage | LoggedIOMessage[],
        updates: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId' | 'statusReason'>> = {},
    ): Promise<void> {
        const messageList = Array.isArray(messages) ? messages : [messages];
        if (messageList.length === 0) {
            return;
        }

        await this.db
            .updateTable(LOGGED_IO_MESSAGE_TABLE)
            .set({ ...updates, status: 'invalid' })
            .where(
                'id',
                'in',
                messageList.map((message) => message.id),
            )
            .execute();
    }

    async persistOutbound(
        messages:
            | Omit<IOMessageOutbound, 'messageLocalId'>
            | Omit<IOMessageOutbound, 'messageLocalId'>[],
        updates: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>> = {},
    ): Promise<LoggedIOMessage[]> {
        const messageList = Array.isArray(messages) ? messages : [messages];
        if (messageList.length === 0) {
            return [];
        }

        const createdAt = new Date();
        const newMessages: NewKyselyLoggedIOMessage[] = messageList.map(
            ({ contextId, content }) => ({
                contextId,
                content,
                locale: null,
                createdAt,
                messageContextId: null,
                userId: null,
                storyId: null,
                type: 'outbound',
                status: 'pending',
                ...updates,
            }),
        );

        const rows = await this.db
            .insertInto(LOGGED_IO_MESSAGE_TABLE)
            .values(newMessages)
            .returningAll()
            .execute();

        return rows.map(convertKyselyToDomain);
    }

    async markAllSuccess(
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
                status: 'success',
            })
            .where('id', 'in', logIds)
            .execute();
    }

    async markSuccess(
        message: LoggedIOMessage,
        updates: Partial<Pick<LoggedIOMessage, 'messageContextId' | 'userId' | 'storyId'>> = {},
    ): Promise<void> {
        await this.db
            .updateTable(LOGGED_IO_MESSAGE_TABLE)
            .set({
                ...updates,
                status: 'success',
            })
            .where('id', '=', message.id)
            .execute();
    }

    private createMessageKey({ contextId, messageContextId }: IOMessageInbound): string {
        return JSON.stringify([contextId, messageContextId]);
    }
}
