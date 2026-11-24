import type { IOMessageInbound } from '../Contracts/IOChannel/IOMessageInbound.js';
import { ValidatorComposite } from './Validator/ValidatorComposite.js';
import { validatorChronological } from './Validator/Validators/validatorChronological.js';
import { validatorSameContext } from './Validator/Validators/validatorSameContext.js';
import { validatorUnique } from './Validator/Validators/validatorUnique.js';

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
