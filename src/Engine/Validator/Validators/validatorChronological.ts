import type { IOMessageInbound } from '../../../Contracts/IOChannel/IOMessageInbound.js';
import { normalizeMessages } from '../normalizeMessages.js';
import type { ValidatorListResult } from '../ValidatorListResult.js';

/** Accepts messages in ascending creation order without changing the input array. */
export const validatorChronological = (
    messages: IOMessageInbound | IOMessageInbound[],
): Promise<ValidatorListResult> => {
    const items = normalizeMessages(messages);
    items.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

    return Promise.resolve({
        validItems: items.map((message) => ({ message, isVallid: true, error: null })),
        invalidItems: [],
    });
};
