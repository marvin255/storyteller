import type { IOMessageInbound } from '../../../Contracts/IOChannel/IOMessageInbound.js';
import { normalizeMessages } from '../normalizeMessages.js';
import type { ValidatorItemResult } from '../ValidatorItemResult.js';
import type { ValidatorListResult } from '../ValidatorListResult.js';

/** Keeps messages whose context matches the first non-nullish message. */
export const validatorSameContext = (
    messages: IOMessageInbound | IOMessageInbound[],
): Promise<ValidatorListResult> => {
    const items = normalizeMessages(messages);
    const expectedContextId = items[0]?.contextId;
    const validItems: ValidatorItemResult[] = [];
    const invalidItems: ValidatorItemResult[] = [];

    for (const message of items) {
        if (!expectedContextId) {
            invalidItems.push({
                message,
                isVallid: false,
                error: 'First message has no contextId',
            });
        } else if (message.contextId !== expectedContextId) {
            invalidItems.push({
                message,
                isVallid: false,
                error: 'Message has a different contextId',
            });
        } else {
            validItems.push({ message, isVallid: true, error: null });
        }
    }

    return Promise.resolve({ validItems, invalidItems });
};
