import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';

/** Normalizes message input and discards nullish values received at runtime. */
export const normalizeMessages = (
    messages: IOMessageInbound | (IOMessageInbound | null | undefined)[] | null | undefined,
): IOMessageInbound[] => {
    const items = Array.isArray(messages) ? messages : [messages];
    return items.filter((message) => message !== null && message !== undefined);
};
