import { describe, expect, jest, test } from '@jest/globals';

import type { IOMessageInbound } from '../../../../src/Contracts/IOChannel/IOMessageInbound.js';
import { createId } from '../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../src/Contracts/Shared/Locale.js';
import type { Validator } from '../../../../src/Engine/Validator/Validator.js';
import { ValidatorComposite } from '../../../../src/Engine/Validator/ValidatorComposite.js';
import type { ValidatorItemResult } from '../../../../src/Engine/Validator/ValidatorItemResult.js';

const createMessage = (id: string): IOMessageInbound => ({
    type: 'inbound',
    messageContextId: createId(id),
    contextId: createId('context'),
    userId: createId('user'),
    content: id,
    locale: createLocale('en'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
});

const createResult = (
    message: IOMessageInbound,
    isVallid = true,
    error: string | null = null,
): ValidatorItemResult => ({ message, isVallid, error });

describe('ValidatorComposite', () => {
    describe('constructor', () => {
        test('throws when no validators are supplied', () => {
            expect(() => new ValidatorComposite([])).toThrow(
                'ValidatorComposite requires at least one validator',
            );
        });
    });

    describe('validate', () => {
        test('waits for each validator before passing valid messages to the next stage', async () => {
            const message = createMessage('accepted');
            const result = { validItems: [createResult(message)], invalidItems: [] };
            const pending =
                Promise.withResolvers<Awaited<ReturnType<ValidatorComposite['validate']>>>();
            const first = jest
                .fn<ValidatorComposite['validate']>()
                .mockReturnValue(pending.promise);
            const second = jest.fn<ValidatorComposite['validate']>().mockResolvedValue(result);
            const composite = new ValidatorComposite([first, { validate: second }]);

            const validation = composite.validate(message);

            expect(first).toHaveBeenCalledWith(message);
            expect(second).not.toHaveBeenCalled();
            pending.resolve(result);
            await expect(validation).resolves.toEqual(result);
            expect(second.mock.calls).toEqual([[[message]]]);
        });

        test('runs mixed validators in order and accumulates rejected results from every stage', async () => {
            const first = createMessage('first');
            const second = createMessage('second');
            const third = createMessage('third');
            const fourth = createMessage('fourth');
            const updatedFourth = { ...fourth, content: 'Updated message' };
            const input = [first, second, third, fourth];
            const firstInvalid = createResult(first, false, 'First rejection');
            const secondInvalid = createResult(second, false, 'Second rejection');
            const thirdInvalid = createResult(third, false, 'Third rejection');
            const finalValid = createResult(updatedFourth);
            const calls: string[] = [];
            const firstValidator = jest.fn<ValidatorComposite['validate']>((messages) => {
                calls.push('first');
                expect(messages).toBe(input);
                return Promise.resolve({
                    validItems: [createResult(fourth), createResult(second), createResult(third)],
                    invalidItems: [firstInvalid],
                });
            });
            const secondValidator = {
                validate: jest.fn<ValidatorComposite['validate']>((messages) => {
                    calls.push('second');
                    expect(messages).toEqual([fourth, second, third]);
                    return Promise.resolve({
                        validItems: [createResult(updatedFourth), createResult(third)],
                        invalidItems: [secondInvalid],
                    });
                }),
            };
            const thirdValidator = jest.fn<ValidatorComposite['validate']>((messages) => {
                calls.push('third');
                expect(messages).toEqual([updatedFourth, third]);
                return Promise.resolve({ validItems: [finalValid], invalidItems: [thirdInvalid] });
            });

            const result = await new ValidatorComposite([
                firstValidator,
                secondValidator,
                thirdValidator,
            ]).validate(input);

            expect(result).toEqual({
                validItems: [finalValid],
                invalidItems: [firstInvalid, secondInvalid, thirdInvalid],
            });
            expect(calls).toEqual(['first', 'second', 'third']);
            expect(input).toEqual([first, second, third, fourth]);
        });

        test('passes a single message directly to the first validator', async () => {
            const message = createMessage('single');
            const valid = createResult(message);
            const validator = jest.fn<ValidatorComposite['validate']>().mockResolvedValue({
                validItems: [valid],
                invalidItems: [],
            });

            expect(await new ValidatorComposite([validator]).validate(message)).toEqual({
                validItems: [valid],
                invalidItems: [],
            });
            expect(validator.mock.calls).toEqual([[message]]);
        });

        test('preserves the receiver of class validators and supports nested composites', async () => {
            const message = createMessage('nested');
            class MessageValidator {
                constructor(private readonly acceptedMessage: IOMessageInbound) {}

                validate(): ReturnType<ValidatorComposite['validate']> {
                    return Promise.resolve({
                        validItems: [createResult(this.acceptedMessage)],
                        invalidItems: [],
                    });
                }
            }
            const validator: Validator = new MessageValidator(message);
            const nested: Validator = new ValidatorComposite([validator]);

            expect(await new ValidatorComposite([nested]).validate(message)).toEqual({
                validItems: [createResult(message)],
                invalidItems: [],
            });
        });

        test('stops when no valid messages remain and retains every rejection', async () => {
            const first = createMessage('first');
            const second = createMessage('second');
            const firstInvalid = createResult(first, false, 'Rejected first');
            const secondInvalid = createResult(second, false, 'Rejected second');
            const firstValidator = jest.fn<ValidatorComposite['validate']>().mockResolvedValue({
                validItems: [createResult(second)],
                invalidItems: [firstInvalid],
            });
            const secondValidator = jest.fn<ValidatorComposite['validate']>().mockResolvedValue({
                validItems: [],
                invalidItems: [secondInvalid],
            });
            const lastValidator = jest.fn<ValidatorComposite['validate']>();

            expect(
                await new ValidatorComposite([
                    firstValidator,
                    secondValidator,
                    lastValidator,
                ]).validate([first, second]),
            ).toEqual({ validItems: [], invalidItems: [firstInvalid, secondInvalid] });
            expect(lastValidator).not.toHaveBeenCalled();
        });

        test('accepts an empty list of messages', async () => {
            const validator = jest.fn<ValidatorComposite['validate']>().mockResolvedValue({
                validItems: [],
                invalidItems: [],
            });

            expect(await new ValidatorComposite([validator]).validate([])).toEqual({
                validItems: [],
                invalidItems: [],
            });
            expect(validator.mock.calls).toEqual([[[]]]);
        });

        test('does not retain invalid results between calls or modify delegate results', async () => {
            const message = createMessage('rejected');
            const invalidItems = Object.freeze([createResult(message, false, 'Rejected')]);
            const delegateResult = Object.freeze({ validItems: [], invalidItems });
            const validator = jest
                .fn<ValidatorComposite['validate']>()
                .mockResolvedValueOnce(delegateResult)
                .mockResolvedValueOnce({ validItems: [], invalidItems: [] });
            const composite = new ValidatorComposite([validator]);

            expect(await composite.validate(message)).toEqual(delegateResult);
            expect(await composite.validate([])).toEqual({ validItems: [], invalidItems: [] });
            expect(delegateResult.invalidItems).toHaveLength(1);
        });

        test.each(['throw', 'rejection'] as const)(
            'propagates validator errors and stops processing (%s)',
            async (failure) => {
                const error = new Error('Validation failed');
                const validator = jest.fn<ValidatorComposite['validate']>(() => {
                    if (failure === 'rejection') {
                        return Promise.reject(error);
                    }
                    throw error;
                });
                const nextValidator = jest.fn<ValidatorComposite['validate']>();

                await expect(
                    new ValidatorComposite([validator, nextValidator]).validate(
                        createMessage('one'),
                    ),
                ).rejects.toBe(error);
                expect(nextValidator).not.toHaveBeenCalled();
            },
        );
    });
});
