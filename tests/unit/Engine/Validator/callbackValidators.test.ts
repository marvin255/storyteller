import { describe, expect, test } from '@jest/globals';

import type { IOMessageInbound } from '../../../../src/Contracts/IOChannel/IOMessageInbound.js';
import { createId } from '../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../src/Contracts/Shared/Locale.js';
import { ValidatorComposite } from '../../../../src/Engine/Validator/ValidatorComposite.js';
import { validatorChronological } from '../../../../src/Engine/Validator/Validators/validatorChronological.js';
import { validatorSameContext } from '../../../../src/Engine/Validator/Validators/validatorSameContext.js';
import { validatorUnique } from '../../../../src/Engine/Validator/Validators/validatorUnique.js';

const createMessage = (
    id: string,
    contextId = 'context',
    createdAt = '2026-01-01T00:00:00Z',
): IOMessageInbound => ({
    type: 'inbound',
    messageContextId: createId(id),
    contextId: createId(contextId),
    userId: createId('user'),
    content: id,
    locale: createLocale('en'),
    createdAt: new Date(createdAt),
});

const valid = (message: IOMessageInbound) => ({ message, isVallid: true, error: null });
const invalid = (message: IOMessageInbound, error: string) => ({
    message,
    isVallid: false,
    error,
});

describe.each([
    { name: 'validatorUnique', validate: validatorUnique },
    { name: 'validatorSameContext', validate: validatorSameContext },
    { name: 'validatorChronological', validate: validatorChronological },
])('$name input handling', ({ validate }) => {
    test('accepts a single message or an array', async () => {
        const message = createMessage('single');
        const expected = { validItems: [valid(message)], invalidItems: [] };

        expect(await validate(message)).toEqual(expected);
        expect(await validate([message])).toEqual(expected);
    });

    test('removes nullish entries before processing without modifying the input', async () => {
        const message = createMessage('message');
        const input = [null, message, undefined] as unknown as IOMessageInbound[];

        expect(await validate(input)).toEqual({ validItems: [valid(message)], invalidItems: [] });
        expect(input).toEqual([null, message, undefined]);
    });

    test.each([{ input: null }, { input: undefined }, { input: [] }, { input: [null, undefined] }])(
        'returns empty results for input $input',
        async ({ input }) => {
            expect(await validate(input as unknown as IOMessageInbound[])).toEqual({
                validItems: [],
                invalidItems: [],
            });
        },
    );
});

describe('validatorUnique', () => {
    test('keeps the first occurrence and reports each duplicate with its original message', async () => {
        const first = createMessage('first');
        const duplicate = { ...first, content: 'Changed content', userId: createId('other-user') };
        const second = createMessage('second');

        expect(await validatorUnique([first, duplicate, second, first])).toEqual({
            validItems: [valid(first), valid(second)],
            invalidItems: [
                invalid(duplicate, 'Duplicate message detected'),
                invalid(first, 'Duplicate message detected'),
            ],
        });
    });

    test('treats both IDs as a pair and avoids collisions from overlapping hyphens', async () => {
        const first = createMessage('message', 'context-part');
        const second = createMessage('part-message', 'context');
        const third = createMessage('message', 'context');

        expect(await validatorUnique([first, second, third])).toEqual({
            validItems: [valid(first), valid(second), valid(third)],
            invalidItems: [],
        });
    });

    test('does not retain seen IDs between calls', async () => {
        const message = createMessage('repeated');

        await validatorUnique([message, message]);

        expect(await validatorUnique(message)).toEqual({
            validItems: [valid(message)],
            invalidItems: [],
        });
    });
});

describe('validatorSameContext', () => {
    test('uses the first non-nullish context before sorting and reports every mismatch', async () => {
        const first = createMessage('first', 'expected', '2026-01-03T00:00:00Z');
        const other = createMessage('other', 'other', '2026-01-01T00:00:00Z');
        const matching = createMessage('matching', 'expected', '2026-01-02T00:00:00Z');
        const another = createMessage('another', 'another');
        const input = [
            null,
            first,
            other,
            matching,
            undefined,
            another,
        ] as unknown as IOMessageInbound[];

        expect(await validatorSameContext(input)).toEqual({
            validItems: [valid(first), valid(matching)],
            invalidItems: [
                invalid(other, 'Message has a different contextId'),
                invalid(another, 'Message has a different contextId'),
            ],
        });
    });

    test.each([null, undefined, ''])(
        'rejects all messages if the first contextId is %p',
        async (contextId) => {
            const first = { ...createMessage('first'), contextId } as unknown as IOMessageInbound;
            const second = createMessage('second');

            expect(await validatorSameContext([first, second])).toEqual({
                validItems: [],
                invalidItems: [
                    invalid(first, 'First message has no contextId'),
                    invalid(second, 'First message has no contextId'),
                ],
            });
        },
    );

    test('reports a missing contextId after a valid first message as a mismatch', async () => {
        const first = createMessage('first');
        const second = {
            ...createMessage('second'),
            contextId: null,
        } as unknown as IOMessageInbound;

        expect(await validatorSameContext([first, second])).toEqual({
            validItems: [valid(first)],
            invalidItems: [invalid(second, 'Message has a different contextId')],
        });
    });

    test('does not filter duplicate messages', async () => {
        const message = createMessage('same');

        expect(await validatorSameContext([message, message])).toEqual({
            validItems: [valid(message), valid(message)],
            invalidItems: [],
        });
    });
});

describe('validatorChronological', () => {
    test('sorts chronologically while preserving the input array and accepting all messages', async () => {
        const first = createMessage('first', 'one', '2026-01-01T00:00:00Z');
        const second = createMessage('second', 'two', '2026-01-02T00:00:00Z');
        const third = createMessage('third', 'three', '2026-01-03T00:00:00Z');
        const input = [third, first, second, first];

        expect(await validatorChronological(input)).toEqual({
            validItems: [valid(first), valid(first), valid(second), valid(third)],
            invalidItems: [],
        });
        expect(input).toEqual([third, first, second, first]);
    });

    test('preserves input order for equal timestamps', async () => {
        const first = createMessage('first');
        const second = createMessage('second');

        expect(await validatorChronological([second, first])).toEqual({
            validItems: [valid(second), valid(first)],
            invalidItems: [],
        });
    });
});

describe('ValidatorComposite', () => {
    describe('validate', () => {
        test('combines the sanitizer callbacks and retains errors from every filtering stage', async () => {
            const first = createMessage('first', 'expected', '2026-01-03T00:00:00Z');
            const other = createMessage('other', 'other', '2026-01-01T00:00:00Z');
            const duplicate = { ...other, content: 'Duplicate' };
            const matching = createMessage('matching', 'expected', '2026-01-02T00:00:00Z');
            const input = [
                null,
                first,
                other,
                duplicate,
                matching,
            ] as unknown as IOMessageInbound[];
            const validator = new ValidatorComposite([
                validatorUnique,
                validatorSameContext,
                validatorChronological,
            ]);

            expect(await validator.validate(input)).toEqual({
                validItems: [valid(matching), valid(first)],
                invalidItems: [
                    invalid(duplicate, 'Duplicate message detected'),
                    invalid(other, 'Message has a different contextId'),
                ],
            });
        });
    });
});
