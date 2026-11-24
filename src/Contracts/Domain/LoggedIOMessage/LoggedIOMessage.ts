import type { IOMessageInbound } from '../../IOChannel/IOMessageInbound.js';
import type { IOMessageOutbound } from '../../IOChannel/IOMessageOutbound.js';
import { createId, type Id } from '../../Shared/Id.js';
import type { Locale } from '../../Shared/Locale.js';
import type { Story } from '../Story/Story.js';
import type { LoggedIOMessageStatus } from './LoggedIOMessageStatus.js';
import type { LoggedIOMessageType } from './LoggedIOMessageType.js';

/** A persisted message with an optional story and engine processing state. */
export interface LoggedIOMessage {
    /** Database row ID. */
    id: number;
    /** External message ID, unique within its context, or null if unassigned. */
    messageContextId: Id | null;
    /** External context ID grouping related messages. */
    contextId: Id;
    /** Associated user ID, or null if unassigned. */
    userId: Id | null;
    /** Linked story ID, or null if unassigned. */
    storyId: Story['id'] | null;
    /** Message type relative to the engine. */
    type: LoggedIOMessageType;
    /** Message content. */
    content: string;
    /** Message locale, or null if unknown. */
    locale: Locale | null;
    /** Current processing status of the message. */
    status: LoggedIOMessageStatus;
    /** Reason for the processing status, or null if unspecified. */
    statusReason: string | null;
    /** Original message creation time. */
    createdAt: Date;
}

/** Converts an inbound or internal log to an incoming message. */
export function convertToIOMessageInbound(message: LoggedIOMessage): IOMessageInbound {
    if (message.type !== 'inbound' && message.type !== 'internal') {
        throw new Error(
            `Cannot convert to IOMessageInbound: expected type "inbound" or "internal", received "${message.type}"`,
        );
    }

    if (!message.messageContextId) {
        throw new Error(`Cannot convert to IOMessageInbound: messageContextId is null`);
    }

    if (!message.userId) {
        throw new Error(`Cannot convert to IOMessageInbound: userId is null`);
    }

    if (message.locale === null) {
        throw new Error(`Cannot convert to IOMessageInbound: locale is null`);
    }

    return {
        type: message.type,
        messageContextId: message.messageContextId,
        contextId: message.contextId,
        userId: message.userId,
        content: message.content,
        locale: message.locale,
        createdAt: message.createdAt,
    };
}

/** Converts an outbound log, using its row ID as the local message ID. */
export function convertToIOMessageOutbound(message: LoggedIOMessage): IOMessageOutbound {
    if (message.type !== 'outbound') {
        throw new Error(
            `Cannot convert to IOMessageOutbound: expected type "outbound", received "${message.type}"`,
        );
    }

    return {
        messageLocalId: createId(message.id),
        contextId: message.contextId,
        content: message.content,
    };
}
