import type { IOMessageOutbound } from '../../Contracts/IOChannel/IOMessageOutbound.js';

/** An outbound message before persistence assigns its local ID. */
export type PipelineOperationMessage = Omit<IOMessageOutbound, 'messageLocalId' | 'contextId'>;
