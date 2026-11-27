import type { IOMessageInbound } from '../../../Contracts/IOChannel/IOMessageInbound.js';
import { normalizeMessages } from '../normalizeMessages.js';
import type { ValidatorItemResult } from '../ValidatorItemResult.js';
import type { ValidatorListResult } from '../ValidatorListResult.js';

/** Keeps the first message for each context and message ID pair. */
export const validatorUnique = (
    messages: IOMessageInbound | IOMessageInbound[],
): Promise<ValidatorListResult> => {
    const seen = new Set<string>();
    const validItems: ValidatorItemResult[] = [];
    const invalidItems: ValidatorItemResult[] = [];

    for (const message of normalizeMessages(messages)) {
        const key = JSON.stringify([message.contextId, message.messageContextId]);
        if (seen.has(key)) {
            invalidItems.push({ message, isVallid: false, error: 'Duplicate message detected' });
        } else {
            seen.add(key);
            validItems.push({ message, isVallid: true, error: null });
        }
    }

    return Promise.resolve({ validItems, invalidItems });
};
