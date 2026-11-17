import type { IOMessageInbound } from '../Contracts/IOChannel/IOMessageInbound.js';
import { validatorChronological } from './Validator/validatorChronological.js';
import { ValidatorComposite } from './Validator/ValidatorComposite.js';
import { validatorSameContext } from './Validator/validatorSameContext.js';
import { validatorUnique } from './Validator/validatorUnique.js';

/** Removes nullish, duplicate, and mismatched messages, then sorts by creation time. */
export const sanitizeMessageArray = (
    message: IOMessageInbound | IOMessageInbound[],
): IOMessageInbound[] => {
    const validator = new ValidatorComposite([
        validatorUnique,
        validatorSameContext,
        validatorChronological,
    ]);
    return validator.validate(message).validItems.map(({ message }) => message);
};
