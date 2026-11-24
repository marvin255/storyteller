import type { LoggedIOMessage } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import { LoggedIOMessageRepository } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { EntityManager } from '../../Contracts/Persistence/EntityManager.js';
import type { Validator } from '../Validator/Validator.js';
import type { ValidatorItemResult } from '../Validator/ValidatorItemResult.js';
import type { ValidatorListResult } from '../Validator/ValidatorListResult.js';
import type { InboundMessageHandler } from './InboundMessageHandler.js';
import type { InboundMessageHandlerResponse } from './InboundMessageHandlerResponse.js';

type IncomingData = IOMessageInbound | IOMessageInbound[];

/** Persists inbound and internal messages with their supplied type before validating them. */
export class DefaultInboundMessageHandler implements InboundMessageHandler {
    constructor(
        private readonly validator: Validator,
        private readonly entityManager: EntityManager,
    ) {}

    withEntityManager(entityManager: EntityManager): Readonly<InboundMessageHandler> {
        return new DefaultInboundMessageHandler(this.validator, entityManager);
    }

    async handle(message: IncomingData): Promise<InboundMessageHandlerResponse> {
        const repository = await this.entityManager.getRepository(LoggedIOMessageRepository);
        const storedMessages = await repository.persistInbound(message);

        const invalidItems = this.getInvalidItems(message);

        const messages: LoggedIOMessage[] = [];
        for (const storedMessage of storedMessages) {
            const invalidItem = invalidItems.get(this.messageKey(storedMessage));
            if (invalidItem) {
                await repository.markInvalid(storedMessage, invalidItem.error);
            } else {
                messages.push(storedMessage);
            }
        }

        return {
            messages,
            contextId: messages[0]?.contextId,
            locale: messages.find((message) => message.locale != null)?.locale ?? undefined,
        };
    }

    async markMessagesSuccessful(
        messages: LoggedIOMessage[],
        updates?: Partial<Pick<LoggedIOMessage, 'userId' | 'storyId'>>,
    ): Promise<void> {
        const repository = await this.entityManager.getRepository(LoggedIOMessageRepository);
        return repository.markAllSuccess(messages, updates);
    }

    private getInvalidItems(message: IncomingData): Map<string, ValidatorItemResult> {
        const validationResult = this.runValidator(message);
        return new Map(
            validationResult.invalidItems.map((item) => [this.messageKey(item.message), item]),
        );
    }

    private runValidator(message: IncomingData): ValidatorListResult {
        return typeof this.validator === 'function'
            ? this.validator(message)
            : this.validator.validate(message);
    }

    private messageKey(message: Pick<LoggedIOMessage, 'contextId' | 'messageContextId'>): string {
        return JSON.stringify([message.contextId, message.messageContextId]);
    }
}
