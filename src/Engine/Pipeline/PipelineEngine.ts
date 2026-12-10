import type { Chapter } from '../../Contracts/Domain/Chapter/Chapter.js';
import { ChapterRepository } from '../../Contracts/Domain/Chapter/ChapterRepository.js';
import type { Character } from '../../Contracts/Domain/Character/Character.js';
import { CharacterRepository } from '../../Contracts/Domain/Character/CharacterRepository.js';
import { LLMConversationMessageRepository } from '../../Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import {
    convertToIOMessageOutbound,
    type LoggedIOMessage,
} from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import { LoggedIOMessageRepository } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import type { Place } from '../../Contracts/Domain/Place/Place.js';
import { PlaceRepository } from '../../Contracts/Domain/Place/PlaceRepository.js';
import type { Story } from '../../Contracts/Domain/Story/Story.js';
import { StoryRepository } from '../../Contracts/Domain/Story/StoryRepository.js';
import type { Engine } from '../../Contracts/Engine/Engine.js';
import type { IOChannelSender } from '../../Contracts/IOChannel/IOChannelSender.js';
import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { Logger } from '../../Contracts/Logger/Logger.js';
import type { EntityManager } from '../../Contracts/Persistence/EntityManager.js';
import { createRandomId, type Id } from '../../Contracts/Shared/Id.js';
import type { InboundMessageHandler } from '../InboundMessageHandler/InboundMessageHandler.js';
import type { InboundMessageHandlerResponse } from '../InboundMessageHandler/InboundMessageHandlerResponse.js';
import type { PipelineOperation } from './PipelineOperation.js';
import type { PipelineOperationContext } from './PipelineOperationContext.js';
import type { PipelineOperationResult } from './PipelineOperationResult.js';
import {
    addOperationResultToPipelineResult,
    createPipelineResult,
    type PipelineResult,
} from './PipelineResult.js';

/** Runs story operations and saves their results. */
export class PipelineEngine implements Engine {
    constructor(
        private readonly operations: readonly Readonly<PipelineOperation>[],
        private readonly entityManager: EntityManager,
        private readonly inboundMessageHandler: Readonly<InboundMessageHandler>,
        private readonly messageSender: IOChannelSender,
        private readonly logger: Logger,
    ) {
        if (this.operations.length === 0) {
            throw new Error('PipelineEngine requires at least one operation to function.');
        }
    }

    /** Processes messages and sends saved replies. */
    async handle(message: IOMessageInbound | IOMessageInbound[]): Promise<void> {
        let logger = this.logger.child({ source: 'PipelineEngine', runId: createRandomId() });

        const { messages, messagesInternal, contextId, locale } = await this.handleIncomingMessages(
            message,
            logger,
        );

        logger = logger.child({ contextId, locale });

        if (messages.length === 0 && messagesInternal.length === 0) {
            logger.warn('No messages found to process', { message });
            return;
        }

        if (!contextId) {
            logger.warn('No context ID found in messages', { message });
            return;
        }

        const story = await this.loadOrCreateStory(contextId, logger);
        logger = logger.child({ storyId: story.id });

        const barrierResult = await this.applyStoryBarrier(story, messages, logger);
        const pipelineContext: PipelineOperationContext = {
            story,
            ...barrierResult,
            messagesInternal,
            logger,
            locale,
        };

        logger.info('Start message processing', barrierResult);
        const pipelineResult = await this.runPipeline(pipelineContext);
        logger.info('Message processing completed', { pipelineResult });

        await this.storePipelineResults(pipelineContext, pipelineResult, logger);
        await this.handleInternalMessages(pipelineResult.internalMessages, logger);
    }

    /** Delegates inbound persistence and validation to the message handler. */
    private async handleIncomingMessages(
        message: IOMessageInbound | IOMessageInbound[],
        logger: Logger,
    ): Promise<InboundMessageHandlerResponse> {
        try {
            return await this.inboundMessageHandler.handle(message);
        } catch (error) {
            logger.error('Failed to handle inbound messages', error, { message });
            throw error;
        }
    }

    /** Finds or creates an active story for the context. */
    private async loadOrCreateStory(contextId: Id, logger: Logger): Promise<Story> {
        const storyRepository = await this.entityManager.getRepository(StoryRepository);
        let story: Story;
        try {
            story = await storyRepository.findOrCreateActiveStoryForContextId(contextId);
        } catch (error) {
            logger.error('Failed to load or create story', error);
            throw error;
        }
        return story;
    }

    /** Separates delayed messages before passing them to the operations. */
    private async applyStoryBarrier(
        story: Story,
        messages: readonly Readonly<LoggedIOMessage>[],
        logger: Logger,
    ): Promise<Pick<PipelineOperationContext, 'messages' | 'messagesBehindBarrier'>> {
        try {
            return await this.inboundMessageHandler.applyStoryBarrier(story, [...messages]);
        } catch (error) {
            logger.error('Failed to apply story barrier', error, { messages });
            throw error;
        }
    }

    /** Runs operations in order and collects their changes. */
    private async runPipeline(context: PipelineOperationContext): Promise<PipelineResult> {
        let pipelineResult = createPipelineResult();

        for (const operation of this.operations) {
            const operationContext: PipelineOperationContext = {
                ...context,
                story: { ...context.story, ...pipelineResult.updatedStory },
            };
            const operationResult = await this.runPipelineOperation(operation, operationContext);

            pipelineResult = addOperationResultToPipelineResult(
                pipelineResult,
                operationResult,
                operationContext,
            );

            if (operationResult.stopProcessing) {
                context.logger.info('Pipeline stopped');
                break;
            }
        }

        return pipelineResult;
    }

    /** Runs an operation and logs its result or failure. */
    private async runPipelineOperation(
        operation: PipelineOperation,
        context: PipelineOperationContext,
    ): Promise<PipelineOperationResult> {
        const operationLogger = context.logger.child({
            operation: operation.constructor.name,
        });

        const operationContext = {
            ...context,
            logger: operationLogger,
        };

        const loggerContext = {
            story: operationContext.story,
            messagesInternal: operationContext.messagesInternal,
            messages: operationContext.messages,
            messagesBehindBarrier: operationContext.messagesBehindBarrier,
            locale: operationContext.locale,
        };

        operationLogger.info('Operation started', { context: loggerContext });

        let result: PipelineOperationResult;
        try {
            result = await operation.run(operationContext);
        } catch (error) {
            operationLogger.error('Operation failed', error, { context: loggerContext });
            throw error;
        }

        operationLogger.info('Operation completed', { result, context: loggerContext });

        return result;
    }

    /** Saves all pipeline changes in one transaction before sending replies. */
    private async storePipelineResults(
        context: PipelineOperationContext,
        pipelineResult: PipelineResult,
        logger: Logger,
    ): Promise<void> {
        let outboundMessages: LoggedIOMessage[];
        logger.info('Pipeline updates started');
        try {
            outboundMessages = await this.entityManager.runInTransaction((em) =>
                this.persistPipelineResultsInTransaction(em, context, pipelineResult),
            );
        } catch (error) {
            logger.error('Pipeline updates failed', error, { pipelineResult });
            throw error;
        }
        logger.info('Pipeline updates completed');

        await this.sendOutboundMessages(outboundMessages, logger);
    }

    /** Writes pipeline results using the transaction's repositories. */
    private async persistPipelineResultsInTransaction(
        entityManager: EntityManager,
        context: PipelineOperationContext,
        pipelineResult: PipelineResult,
    ): Promise<LoggedIOMessage[]> {
        const {
            updatedStory,
            outboundMessages,
            llmConversationMessages,
            characters,
            places,
            chapters,
        } = pipelineResult;
        const storyId = context.story.id;

        if (Object.keys(updatedStory).length > 0) {
            const storyRepo = await entityManager.getRepository(StoryRepository);
            await storyRepo.update({ ...context.story, ...updatedStory });
        }

        const inboundMessageHandler = this.inboundMessageHandler.withEntityManager(entityManager);
        await inboundMessageHandler.markMessagesSuccessful([...context.messagesInternal], {
            storyId,
        });
        await inboundMessageHandler.markMessagesSuccessful([...context.messages], { storyId });
        await inboundMessageHandler.markMessagesBehindBarrier([...context.messagesBehindBarrier], {
            storyId,
        });

        const conversationRepo = await entityManager.getRepository(
            LLMConversationMessageRepository,
        );
        await conversationRepo.create([...llmConversationMessages]);

        const characterRepo = await entityManager.getRepository(CharacterRepository);
        await this.persistEntities<Character>(characters, characterRepo);

        const placeRepo = await entityManager.getRepository(PlaceRepository);
        await this.persistEntities<Place>(places, placeRepo);

        const chapterRepo = await entityManager.getRepository(ChapterRepository);
        await this.persistEntities<Chapter>(chapters, chapterRepo);

        const messageRepo = await entityManager.getRepository(LoggedIOMessageRepository);
        return messageRepo.persistOutbound([...outboundMessages], { storyId });
    }

    /** Creates new entities in bulk, then updates existing entities in order. */
    private async persistEntities<T extends { id: number }>(
        entities: readonly Readonly<Omit<T, 'id'> | T>[],
        repository: {
            create(entities: Readonly<Omit<T, 'id'>>[]): Promise<T[]>;
            update(entity: Readonly<T>): Promise<void>;
        },
    ): Promise<void> {
        await repository.create(entities.filter((entity) => !('id' in entity)));

        const existingEntities = entities.filter((entity): entity is Readonly<T> => 'id' in entity);
        for (const entity of existingEntities) {
            await repository.update(entity);
        }
    }

    /** Sends replies in order and saves their external IDs. */
    private async sendOutboundMessages(messages: LoggedIOMessage[], logger: Logger): Promise<void> {
        const messageRepository = await this.entityManager.getRepository(LoggedIOMessageRepository);
        for (const message of messages) {
            const outboundMessage = convertToIOMessageOutbound(message);
            try {
                const messageContextId = await this.messageSender.send(outboundMessage);
                await messageRepository.markSuccess(message, { messageContextId });
            } catch (error) {
                logger.error('Pipeline message sending failed', error, { outboundMessage });
                throw error;
            }
        }
    }

    /** Logs and recursively processes internal messages after storing the current run. */
    private async handleInternalMessages(
        internalMessages: PipelineResult['internalMessages'],
        logger: Logger,
    ): Promise<void> {
        if (internalMessages.length === 0) {
            return;
        }

        logger.info('Recoursively handling internal messages', { internalMessages });
        await this.handle([...internalMessages]);
    }
}
