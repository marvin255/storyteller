import type { LoggedIOMessage } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import { LoggedIOMessageRepository } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import type { Story } from '../../Contracts/Domain/Story/Story.js';
import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { EntityManager } from '../../Contracts/Persistence/EntityManager.js';
import type { Validator } from '../Validator/Validator.js';
import type { ValidatorListResult } from '../Validator/ValidatorListResult.js';
import type { InboundMessageHandler } from './InboundMessageHandler.js';
import type { InboundMessageHandlerResponse } from './InboundMessageHandlerResponse.js';

type IncomingData = IOMessageInbound | IOMessageInbound[];

/** Validates inbound and internal messages before persisting them and returning pending logs. */
export class DefaultInboundMessageHandler implements InboundMessageHandler {
    constructor(
        private readonly validator: Validator,
        private readonly entityManager: EntityManager,
    ) {}

    withEntityManager(entityManager: EntityManager): Readonly<InboundMessageHandler> {
        return new DefaultInboundMessageHandler(this.validator, entityManager);
    }

    async handle(message: IncomingData): Promise<InboundMessageHandlerResponse> {
        const checkedMessages = await this.runValidator(message);

        const repository = await this.entityManager.getRepository(LoggedIOMessageRepository);
        const storedMessages = await repository.persistInbound(
            checkedMessages.validItems.map((res) => res.message),
        );
        const pendingMessages = storedMessages.filter((msg) => msg.status === 'pending');

        return {
            messages: pendingMessages.filter((msg) => msg.type === 'inbound'),
            messagesInternal: pendingMessages.filter((msg) => msg.type === 'internal'),
            contextId: pendingMessages[0]?.contextId,
            locale: pendingMessages.find((message) => message.locale != null)?.locale ?? undefined,
        };
    }

    async applyStoryBarrier(
        story: Story,
        messages: LoggedIOMessage[],
    ): Promise<{
        messages: readonly Readonly<LoggedIOMessage>[];
        messagesBehindBarrier: readonly Readonly<LoggedIOMessage>[];
    }> {
        const barrierAt = story.storyBarrierAt?.getTime();
        const acceptedMessages: LoggedIOMessage[] = [];
        const messagesBehindBarrier: LoggedIOMessage[] = [];

        for (const message of messages) {
            if (barrierAt !== undefined && message.createdAt.getTime() < barrierAt) {
                messagesBehindBarrier.push(message);
            } else {
                acceptedMessages.push(message);
            }
        }

        return Promise.resolve({ messages: acceptedMessages, messagesBehindBarrier });
    }

    async markMessagesSuccessful(
        messages: LoggedIOMessage[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<void> {
        const repository = await this.entityManager.getRepository(LoggedIOMessageRepository);
        return repository.markAllSuccess(messages, updates);
    }

    async markMessagesBehindBarrier(
        messages: LoggedIOMessage[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<void> {
        const repository = await this.entityManager.getRepository(LoggedIOMessageRepository);
        return repository.markInvalid(messages, {
            ...updates,
            statusReason: 'Message was created before story barrier',
        });
    }

    private runValidator(message: IncomingData): Promise<ValidatorListResult> {
        return typeof this.validator === 'function'
            ? this.validator(message)
            : this.validator.validate(message);
    }
}
