import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { ValidatorListResult } from './ValidatorListResult.js';

type ValidatorInput = IOMessageInbound | IOMessageInbound[];
type Validate = (messages: ValidatorInput) => ValidatorListResult;

/** Validates inbound messages through a class instance or callback. */
export type Validator = Readonly<{ validate: Validate }> | Validate;
