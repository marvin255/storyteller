import { describe, expect, jest, test } from '@jest/globals';

import type { IOMessageInbound } from '../../../../src/Contracts/IOChannel/IOMessageInbound.js';
import { createId } from '../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../src/Contracts/Shared/Locale.js';
import type { Validator } from '../../../../src/Engine/Validator/Validator.js';
import { ValidatorComposite } from '../../../../src/Engine/Validator/ValidatorComposite.js';
import type { ValidatorItemResult } from '../../../../src/Engine/Validator/ValidatorItemResult.js';

const createMessage = (id: string): IOMessageInbound => ({
    messageContextId: createId(id),
    contextId: createId('context'),
    userId: createId('user'),
    content: id,
    locale: createLocale('en'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
});

const createResult = (
    message: IOMessageInbound,
    status: ValidatorItemResult['status'] = 'pending',
    statusReason: string | null = null,
): ValidatorItemResult => ({ message, status, statusReason });

describe('ValidatorComposite', () => {
    describe('constructor', () => {
        test('throws when no validators are supplied', () => {
            expect(() => new ValidatorComposite([])).toThrow(
                'ValidatorComposite requires at least one validator',
            );
        });
    });

    describe('validate', () => {
        test('runs mixed validators in order and accumulates rejected results from every stage', () => {
            const first = createMessage('first');
            const second = createMessage('second');
            const third = createMessage('third');
            const fourth = createMessage('fourth');
            const updatedFourth = { ...fourth, content: 'Updated message' };
            const input = [first, second, third, fourth];
            const firstInvalid = createResult(first, 'invalid', 'First rejection');
            const secondInvalid = createResult(second, 'fail', 'Second rejection');
            const thirdInvalid = createResult(third, 'invalid', 'Third rejection');
            const finalValid = createResult(updatedFourth, 'success', 'Accepted');
            const calls: string[] = [];
            const firstValidator = jest.fn<ValidatorComposite['validate']>((messages) => {
                calls.push('first');
                expect(messages).toBe(input);
                return {
                    validItems: [createResult(fourth), createResult(second), createResult(third)],
                    invalidItems: [firstInvalid],
                };
            });
            const secondValidator = {
                validate: jest.fn<ValidatorComposite['validate']>((messages) => {
                    calls.push('second');
                    expect(messages).toEqual([fourth, second, third]);
                    return {
                        validItems: [createResult(updatedFourth), createResult(third)],
                        invalidItems: [secondInvalid],
                    };
                }),
            };
            const thirdValidator = jest.fn<ValidatorComposite['validate']>((messages) => {
                calls.push('third');
                expect(messages).toEqual([updatedFourth, third]);
                return { validItems: [finalValid], invalidItems: [thirdInvalid] };
            });

            const result = new ValidatorComposite([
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

        test('passes a single message directly to the first validator', () => {
            const message = createMessage('single');
            const valid = createResult(message);
            const validator = jest.fn<ValidatorComposite['validate']>().mockReturnValue({
                validItems: [valid],
                invalidItems: [],
            });

            expect(new ValidatorComposite([validator]).validate(message)).toEqual({
                validItems: [valid],
                invalidItems: [],
            });
            expect(validator.mock.calls).toEqual([[message]]);
        });

        test('preserves the receiver of class validators and supports nested composites', () => {
            const message = createMessage('nested');
            class MessageValidator {
                constructor(private readonly acceptedMessage: IOMessageInbound) {}

                validate(): ReturnType<ValidatorComposite['validate']> {
                    return {
                        validItems: [createResult(this.acceptedMessage, 'success')],
                        invalidItems: [],
                    };
                }
            }
            const validator: Validator = new MessageValidator(message);
            const nested: Validator = new ValidatorComposite([validator]);

            expect(new ValidatorComposite([nested]).validate(message)).toEqual({
                validItems: [createResult(message, 'success')],
                invalidItems: [],
            });
        });

        test('stops when no valid messages remain and retains every rejection', () => {
            const first = createMessage('first');
            const second = createMessage('second');
            const firstInvalid = createResult(first, 'invalid', 'Rejected first');
            const secondInvalid = createResult(second, 'invalid', 'Rejected second');
            const firstValidator = jest.fn<ValidatorComposite['validate']>().mockReturnValue({
                validItems: [createResult(second)],
                invalidItems: [firstInvalid],
            });
            const secondValidator = jest.fn<ValidatorComposite['validate']>().mockReturnValue({
                validItems: [],
                invalidItems: [secondInvalid],
            });
            const lastValidator = jest.fn<ValidatorComposite['validate']>();

            expect(
                new ValidatorComposite([firstValidator, secondValidator, lastValidator]).validate([
                    first,
                    second,
                ]),
            ).toEqual({ validItems: [], invalidItems: [firstInvalid, secondInvalid] });
            expect(lastValidator).not.toHaveBeenCalled();
        });

        test('accepts an empty list of messages', () => {
            const validator = jest.fn<ValidatorComposite['validate']>().mockReturnValue({
                validItems: [],
                invalidItems: [],
            });

            expect(new ValidatorComposite([validator]).validate([])).toEqual({
                validItems: [],
                invalidItems: [],
            });
            expect(validator.mock.calls).toEqual([[[]]]);
        });

        test('does not retain invalid results between calls or modify delegate results', () => {
            const message = createMessage('rejected');
            const invalidItems = Object.freeze([createResult(message, 'invalid', 'Rejected')]);
            const delegateResult = Object.freeze({ validItems: [], invalidItems });
            const validator = jest
                .fn<ValidatorComposite['validate']>()
                .mockReturnValueOnce(delegateResult)
                .mockReturnValueOnce({ validItems: [], invalidItems: [] });
            const composite = new ValidatorComposite([validator]);

            expect(composite.validate(message)).toEqual(delegateResult);
            expect(composite.validate([])).toEqual({ validItems: [], invalidItems: [] });
            expect(delegateResult.invalidItems).toHaveLength(1);
        });

        test('propagates validator errors and stops processing', () => {
            const error = new Error('Validation failed');
            const validator = jest.fn<ValidatorComposite['validate']>(() => {
                throw error;
            });
            const nextValidator = jest.fn<ValidatorComposite['validate']>();

            expect(() => {
                new ValidatorComposite([validator, nextValidator]).validate(createMessage('one'));
            }).toThrow(error);
            expect(nextValidator).not.toHaveBeenCalled();
        });
    });
});
