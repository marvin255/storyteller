import type { Engine } from '../Contracts/Engine/Engine.js';
import type { IOChannelSender } from '../Contracts/IOChannel/IOChannelSender.js';
import type { IOMessage } from '../Contracts/IOChannel/IOMessage.js';
import { createRandomId } from '../Contracts/Shared/Id.js';

export class LLMEngine implements Engine {
    constructor(private readonly sender: IOChannelSender) {}

    async handle(message: IOMessage | IOMessage[]): Promise<void> {
        const messages = Array.isArray(message) ? message : [message];
        for (const inboundMessage of messages) {
            await this.sender.send(this.createOutboundMessage(inboundMessage));
        }
    }

    private createOutboundMessage(message: IOMessage): IOMessage {
        return {
            type: 'outbound',
            messageContextId: createRandomId(),
            contextId: message.contextId,
            userId: message.userId,
            content: `LLM response placeholder: ${message.content}`,
            createdAt: new Date(),
        };
    }
}
