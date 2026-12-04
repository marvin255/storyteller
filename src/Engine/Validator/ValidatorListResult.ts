import type { ValidatorItemResult } from './ValidatorItemResult.js';

/** Inbound message validation results grouped by validity. */
export type ValidatorListResult = Readonly<{
    validItems: readonly ValidatorItemResult[];
    invalidItems: readonly ValidatorItemResult[];
}>;
