import { describe, expect, test } from '@jest/globals';

import type { IOMessageInbound } from '../../../src/Contracts/IOChannel/IOMessageInbound.js';
import { createId } from '../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../src/Contracts/Shared/Locale.js';
import { sanitizeMessageArray } from '../../../src/Engine/sanitizeMessageArray.js';

const createMessage = (
    messageContextId: string,
    createdAt: string,
    contextId = 'session-one',
): IOMessageInbound => ({
    type: 'inbound',
    messageContextId: createId(messageContextId),
    contextId: createId(contextId),
    userId: createId('user-one'),
    content: `Message ${messageContextId}`,
    locale: createLocale('en'),
    createdAt: new Date(createdAt),
});

describe('sanitizeMessageArray', () => {
    test.each(['inbound', 'internal'] as const)('preserves the %s message type', (type) => {
        const message: IOMessageInbound = {
            type,
            messageContextId: createId('inbound-message'),
            contextId: createId('session-one'),
            userId: createId('user-one'),
            content: 'Incoming message.',
            locale: createLocale('en'),
            createdAt: new Date('2026-01-01T00:00:00Z'),
        };

        expect(sanitizeMessageArray(message)).toEqual([message]);
        expect(sanitizeMessageArray([message])).toEqual([message]);
    });

    test('sorts messages by creation time without changing the input array', () => {
        const first = createMessage('first', '2026-01-01T00:00:00.000Z');
        const second = createMessage('second', '2026-01-02T00:00:00.000Z');
        const third = createMessage('third', '2026-01-03T00:00:00.000Z');
        const input = [third, first, second];

        expect(sanitizeMessageArray(input)).toEqual([first, second, third]);
        expect(input).toEqual([third, first, second]);
    });

    test('keeps the first message for each contextId and messageContextId pair', () => {
        const original = createMessage('same', '2026-01-03T00:00:00.000Z');
        const duplicate = {
            ...createMessage('same', '2026-01-01T00:00:00.000Z'),
            userId: createId('another-user'),
            content: 'Changed content for the same message.',
        };
        const other = createMessage('other', '2026-01-02T00:00:00.000Z');

        expect(sanitizeMessageArray([original, duplicate, other])).toEqual([other, original]);
    });

    test('removes repeated pairs', () => {
        const original = createMessage('same', '2026-01-02T00:00:00.000Z');
        const duplicate = createMessage('same', '2026-01-01T00:00:00.000Z');

        expect(sanitizeMessageArray([original, duplicate, duplicate])).toEqual([original]);
    });

    test('filters null and undefined entries from runtime input', () => {
        const message = createMessage('one', '2026-01-01T00:00:00.000Z');
        const input = [null, message, undefined] as unknown as IOMessageInbound[];

        expect(sanitizeMessageArray(input)).toEqual([message]);
    });

    test('returns an empty array when no messages remain after filtering', () => {
        const input = [null, undefined] as unknown as IOMessageInbound[];

        expect(sanitizeMessageArray(input)).toEqual([]);
    });

    test('handles an empty array', () => {
        expect(sanitizeMessageArray([])).toEqual([]);
    });

    test('uses the first non-null message contextId before sorting', () => {
        const first = createMessage('first', '2026-01-03T00:00:00.000Z');
        const other = createMessage('other', '2026-01-01T00:00:00.000Z', 'session-two');
        const matching = createMessage('matching', '2026-01-02T00:00:00.000Z');
        const another = createMessage('another', '2026-01-04T00:00:00.000Z', 'session-three');
        const input = [null, first, other, matching, another] as unknown as IOMessageInbound[];

        expect(sanitizeMessageArray(input)).toEqual([matching, first]);
        expect(input).toEqual([null, first, other, matching, another]);
    });

    test('filters messages from other context IDs', () => {
        const first = createMessage('first', '2026-01-01T00:00:00.000Z');
        const other = createMessage('other', '2026-01-02T00:00:00.000Z', 'session-two');

        expect(sanitizeMessageArray([first, other])).toEqual([first]);
    });

    test.each([undefined, null, ''])(
        'returns no messages when the first contextId is %p',
        (contextId) => {
            const invalid = {
                ...createMessage('invalid', '2026-01-01T00:00:00.000Z'),
                contextId,
            } as unknown as IOMessageInbound;
            const valid = createMessage('valid', '2026-01-02T00:00:00.000Z');

            expect(sanitizeMessageArray([invalid, valid])).toEqual([]);
        },
    );

    test('does not treat the same messageContextId under different context IDs as a duplicate', () => {
        const first = createMessage('first', '2026-01-01T00:00:00.000Z');
        const other = createMessage('same', '2026-01-02T00:00:00.000Z', 'session-two');
        const matching = createMessage('same', '2026-01-03T00:00:00.000Z');

        expect(sanitizeMessageArray([first, other, matching])).toEqual([first, matching]);
    });

    test('removes repeated pairs before filtering context IDs', () => {
        const first = createMessage('first', '2026-01-01T00:00:00.000Z');
        const other = createMessage('same', '2026-01-02T00:00:00.000Z', 'session-two');
        const duplicate = createMessage('same', '2026-01-03T00:00:00.000Z', 'session-two');
        const matching = createMessage('same', '2026-01-04T00:00:00.000Z');

        expect(sanitizeMessageArray([first, other, duplicate, matching])).toEqual([
            first,
            matching,
        ]);
    });

    test('keeps distinct pairs separate when their IDs contain overlapping hyphens', () => {
        const first = createMessage('first', '2026-01-01T00:00:00.000Z');
        const other = createMessage('message', '2026-01-02T00:00:00.000Z', 'session-one-part');
        const matching = createMessage('part-message', '2026-01-03T00:00:00.000Z');

        expect(sanitizeMessageArray([first, other, matching])).toEqual([first, matching]);
    });

    test('preserves input order for messages with equal timestamps', () => {
        const first = createMessage('first', '2026-01-01T00:00:00.000Z');
        const second = createMessage('second', '2026-01-01T00:00:00.000Z');

        expect(sanitizeMessageArray([second, first])).toEqual([second, first]);
    });
});
