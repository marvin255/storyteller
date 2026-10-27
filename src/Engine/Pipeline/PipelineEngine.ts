import type { LoggedIOMessage } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import { LoggedIOMessageRepository } from '../../Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import type { Story } from '../../Contracts/Domain/Story/Story.js';
import { StoryRepository } from '../../Contracts/Domain/Story/StoryRepository.js';
import type { Engine } from '../../Contracts/Engine/Engine.js';
import type { IOChannelSender } from '../../Contracts/IOChannel/IOChannelSender.js';
import type { IOMessageInbound } from '../../Contracts/IOChannel/IOMessageInbound.js';
import type { Logger } from '../../Contracts/Logger/Logger.js';
import type { EntityManager } from '../../Contracts/Persistence/EntityManager.js';
import { createId, createRandomId, type Id } from '../../Contracts/Shared/Id.js';
import { sanitizeMessageArray } from '../sanitizeMessageArray.js';
import type { PipelineOperation } from './PipelineOperation.js';
import type { PipelineOperationMessage } from './PipelineOperationMessage.js';
import type { PipelineOperationResult } from './PipelineOperationResult.js';

type IncomingData = IOMessageInbound | IOMessageInbound[];

interface PipelineResult {
    readonly newMessages: PipelineOperationMessage[];
    readonly updatedStory: Story;
}

/**
 * Narrative engine that processes messages through a pipeline of operations.
 */
export class PipelineEngine implements Engine {
    constructor(
        private readonly operations: readonly Readonly<PipelineOperation>[],
        private readonly entityManager: EntityManager,
        private readonly messageSender: IOChannelSender,
        private readonly logger: Logger,
    ) {
        if (this.operations.length === 0) {
            throw new Error('PipelineEngine requires at least one operation to function.');
        }
    }

    /**
     * Handles incoming messages by processing them through the pipeline.
     */
    async handle(message: IncomingData): Promise<void> {
        let logger = this.logger.child({ source: 'PipelineEngine', runId: createRandomId() });

        const messages = await this.sanitizeAndLogIncomingMessages(message, logger);
        if (messages.length === 0) {
            logger.warn('No messages found to process', { message });
            return Promise.resolve();
        }

        const contextId = this.getContextIdFromMessages(messages);
        if (!contextId) {
            logger.warn('No context ID found in messages', { message });
            return Promise.resolve();
        }
        logger = logger.child({ contextId });

        const story = await this.loadOrCreateStory(contextId, logger);
        logger = logger.child({ storyId: story.id });

        logger.info('Start message processing', { messages });
        const pipelineResult = await this.runPipeline(story, messages, logger);
        logger.info('Message processing completed', { pipelineResult });

        await this.storePipelineResults(messages, pipelineResult, logger);
    }

    /**
     * Sanitizes incoming messages, then persists them to the database.
     */
    private async sanitizeAndLogIncomingMessages(
        message: IncomingData,
        logger: Logger,
    ): Promise<LoggedIOMessage[]> {
        const sanitizedMessages = sanitizeMessageArray(message, logger);
        let messages: LoggedIOMessage[];
        try {
            messages = await this.persistIncomingMessages(sanitizedMessages, logger);
        } catch (error) {
            logger.error('Failed to persist messages', error, { message });
            throw error;
        }
        return Promise.resolve(messages);
    }

    /**
     * Persists the incoming messages and filters out those that are already handled or not inbound.
     */
    private async persistIncomingMessages(
        messages: IOMessageInbound[],
        logger: Logger,
    ): Promise<LoggedIOMessage[]> {
        const repo = await this.entityManager.getRepository(LoggedIOMessageRepository);
        const persistedMessages = await repo.persistInbound(messages);
        const unhandledInboundMessages = persistedMessages.filter((message) => {
            if (message.isHandled) {
                logger.warn('Message was already handled', { message });
            }
            if (message.type !== 'inbound') {
                logger.warn('Message is not inbound', { message });
            }
            return !message.isHandled && message.type === 'inbound';
        });
        return Promise.resolve(unhandledInboundMessages);
    }

    /**
     * Extracts the context ID from the first message in the array.
     */
    private getContextIdFromMessages(messages: LoggedIOMessage[]): Id | undefined {
        if (messages.length === 0 || !messages[0]?.contextId) {
            return undefined;
        }
        return createId(messages[0].contextId);
    }

    /**
     * Loads an existing story by context ID or creates a new one if none exists.
     */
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

    /**
     * Runs all operations in the pipeline sequentially, passing the context to each operation.
     */
    private async runPipeline(
        story: Story,
        messages: LoggedIOMessage[],
        logger: Logger,
    ): Promise<PipelineResult> {
        const newMessages: PipelineOperationMessage[] = [];
        let updatedStory = story;
        for (const operation of this.operations) {
            const result = await this.runPipelineOperation(
                operation,
                updatedStory,
                messages,
                logger,
            );
            if (result.newMessages) {
                newMessages.push(...result.newMessages);
            }
            if (result.storyChanges) {
                updatedStory = { ...updatedStory, ...result.storyChanges };
            }
            if (result.stopProcessing) {
                logger.info('Pipeline stopped');
                break;
            }
        }
        return { newMessages, updatedStory: updatedStory };
    }

    /**
     * Runs a single operation in the pipeline and returns the result.
     */
    private async runPipelineOperation(
        operation: PipelineOperation,
        story: Story,
        messages: LoggedIOMessage[],
        logger: Logger,
    ): Promise<PipelineOperationResult> {
        const operationLogger = logger.child({
            operation: operation.constructor.name,
        });

        const context = {
            story,
            messages,
            logger: operationLogger,
        };

        operationLogger.info('Operation started', { context });

        let result: PipelineOperationResult;
        try {
            result = await operation.run(context);
        } catch (error) {
            operationLogger.error('Operation failed', error, { context });
            throw error;
        }

        operationLogger.info('Operation completed', { result, context });

        return result;
    }

    /**
     * Saves pipeline results before sending persisted messages.
     */
    private async storePipelineResults(
        incomingMessages: LoggedIOMessage[],
        pipelineResult: PipelineResult,
        logger: Logger,
    ): Promise<void> {
        let outboundMessages: LoggedIOMessage[];
        let outboundMessageRepository: LoggedIOMessageRepository;
        try {
            outboundMessages = await this.entityManager.runInTransaction(async (em) => {
                const storyRepository = await em.getRepository(StoryRepository);
                await storyRepository.save(pipelineResult.updatedStory);
                const messageRepository = await em.getRepository(LoggedIOMessageRepository);
                const outboundLoggedMessages = await messageRepository.persistOutbound(
                    pipelineResult.newMessages,
                );
                await messageRepository.markAllHandled(
                    [...incomingMessages, ...outboundLoggedMessages],
                    { storyId: pipelineResult.updatedStory.id },
                );
                return outboundLoggedMessages;
            });
            if (outboundMessages.length === 0) {
                return;
            }
            outboundMessageRepository =
                await this.entityManager.getRepository(LoggedIOMessageRepository);
        } catch (error) {
            logger.error('Pipeline updates failed', error, { pipelineResult });
            throw error;
        }

        for (const message of outboundMessages) {
            let messageContextId: Id;
            try {
                messageContextId = await this.messageSender.send({
                    messageLocalId: createId(message.id),
                    contextId: message.contextId,
                    content: message.content,
                });
            } catch (error) {
                logger.error('Pipeline message sending failed', error, { pipelineResult });
                throw error;
            }

            try {
                await outboundMessageRepository.markHandled(message, { messageContextId });
            } catch (error) {
                logger.error('Pipeline updates failed', error, { pipelineResult });
                throw error;
            }
        }
    }
}
