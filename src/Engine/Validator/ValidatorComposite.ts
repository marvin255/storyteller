import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { Validator } from './Validator.js';
import type { ValidatorItemResult } from './ValidatorItemResult.js';
import type { ValidatorListResult } from './ValidatorListResult.js';

/** Runs validators in order, passing only valid messages to each subsequent validator. */
export class ValidatorComposite {
    constructor(private readonly validators: readonly Validator[]) {
        if (validators.length === 0) {
            throw new Error('ValidatorComposite requires at least one validator');
        }
    }

    async validate(messages: IOMessageInbound | IOMessageInbound[]): Promise<ValidatorListResult> {
        let currentMessages = messages;
        let validItems: readonly ValidatorItemResult[] = [];
        const invalidItems: ValidatorItemResult[] = [];

        for (const validator of this.validators) {
            const result = await this.runValidator(validator, currentMessages);

            validItems = result.validItems;
            invalidItems.push(...result.invalidItems);

            if (validItems.length === 0) {
                break;
            }

            currentMessages = validItems.map(({ message }) => message);
        }

        return { validItems, invalidItems };
    }

    private runValidator(
        validator: Validator,
        messages: IOMessageInbound | IOMessageInbound[],
    ): Promise<ValidatorListResult> {
        return typeof validator === 'function' ? validator(messages) : validator.validate(messages);
    }
}
