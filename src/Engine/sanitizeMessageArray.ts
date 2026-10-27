import type { IOMessageInbound } from '../Contracts/IOChannel/IOMessageInbound.js';
import type { Logger } from '../Contracts/Logger/Logger.js';

/* Check if the input is an array, if not, wrap it in an array */
const makeSureIsArray = (message: IOMessageInbound | IOMessageInbound[]): IOMessageInbound[] => {
    return Array.isArray(message) ? message : [message];
};

/* Filter out null or undefined messages from the array */
const filterNullMessages = (messages: IOMessageInbound[]): IOMessageInbound[] => {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return messages.filter((msg) => msg !== null && msg !== undefined);
};

/* Filter out duplicate messages based on their contextId and messageContextId pair */
const filterDuplicateMessages = (
    messages: IOMessageInbound[],
    logger?: Logger,
): IOMessageInbound[] => {
    const seen = new Set();
    return messages.filter(({ contextId, messageContextId }) => {
        const messageKey = JSON.stringify([contextId, messageContextId]);
        if (seen.has(messageKey)) {
            logger?.warn('Duplicate message detected', { messageContextId: messageContextId });
            return false;
        }
        seen.add(messageKey);
        return true;
    });
};

/* Filter messages to only include those with the same contextId as the first message */
const filterSameContextIdMessages = (
    messages: IOMessageInbound[],
    logger?: Logger,
): IOMessageInbound[] => {
    const expectedContextId = messages[0]?.contextId;
    if (!expectedContextId) {
        return [];
    }
    const filteredMessages = messages.filter((msg) => {
        if (msg.contextId !== expectedContextId) {
            logger?.warn('Message has a different contextId', {
                message: msg,
                expectedContextId,
            });
            return false;
        }
        return true;
    });
    return filteredMessages;
};

/* Sort messages by their createdAt timestamp in ascending order */
const sortMessagesByDate = (messages: IOMessageInbound[]): IOMessageInbound[] => {
    return messages.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
};

/**
 * Sanitize messages into a clean array of IOMessageInbound values.
 * This function ensures that the input is an array, filters out null or undefined messages,
 * removes duplicate messages based on their contextId and messageContextId pair, and sorts the messages by their createdAt timestamp.
 */
export const sanitizeMessageArray = (
    message: IOMessageInbound | IOMessageInbound[],
    logger?: Logger,
): IOMessageInbound[] => {
    let messagesArray = makeSureIsArray(message);
    messagesArray = filterNullMessages(messagesArray);
    messagesArray = filterDuplicateMessages(messagesArray, logger);
    messagesArray = filterSameContextIdMessages(messagesArray, logger);
    messagesArray = sortMessagesByDate(messagesArray);
    return messagesArray;
};
