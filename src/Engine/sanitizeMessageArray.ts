import type { IOMessage } from '../Contracts/IOChannel/IOMessage.js';
import type { Logger } from '../Contracts/Logger/Logger.js';

/* Check if the input is an array, if not, wrap it in an array */
const makeSureIsArray = (message: IOMessage | IOMessage[]): IOMessage[] => {
    return Array.isArray(message) ? message : [message];
};

/* Filter out null or undefined messages from the array */
const filterNullMessages = (messages: IOMessage[]): IOMessage[] => {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return messages.filter((msg) => msg !== null && msg !== undefined);
};

/* Filter out duplicate messages based on their externalId and messageId pair */
const filterDuplicateMessages = (messages: IOMessage[], logger?: Logger): IOMessage[] => {
    const seen = new Set();
    return messages.filter(({ externalId, messageId }) => {
        const messageKey = JSON.stringify([externalId, messageId]);
        if (seen.has(messageKey)) {
            logger?.warn('Duplicate message detected', { messageId: messageId });
            return false;
        }
        seen.add(messageKey);
        return true;
    });
};

/* Filter messages to only include those with the same externalId as the first message */
const filterSameExternalIdMessages = (messages: IOMessage[], logger?: Logger): IOMessage[] => {
    const expectedExternalId = messages[0]?.externalId;
    if (!expectedExternalId) {
        return [];
    }
    const filteredMessages = messages.filter((msg) => {
        if (msg.externalId !== expectedExternalId) {
            logger?.warn('Message has a different externalId', {
                message: msg,
                expectedExternalId,
            });
            return false;
        }
        return true;
    });
    return filteredMessages;
};

/* Sort messages by their createdAt timestamp in ascending order */
const sortMessagesByDate = (messages: IOMessage[]): IOMessage[] => {
    return messages.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
};

/**
 * Sanitize messages into a clean array of IOMessage values.
 * This function ensures that the input is an array, filters out null or undefined messages,
 * removes duplicate messages based on their externalId and messageId pair, and sorts the messages by their createdAt timestamp.
 */
export const sanitizeMessageArray = (
    message: IOMessage | IOMessage[],
    logger?: Logger,
): IOMessage[] => {
    let messagesArray = makeSureIsArray(message);
    messagesArray = filterNullMessages(messagesArray);
    messagesArray = filterDuplicateMessages(messagesArray, logger);
    messagesArray = filterSameExternalIdMessages(messagesArray, logger);
    messagesArray = sortMessagesByDate(messagesArray);
    return messagesArray;
};
