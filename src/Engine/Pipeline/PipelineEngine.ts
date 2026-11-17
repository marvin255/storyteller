import type { Chapter } from '../../Contracts/Domain/Chapter/Chapter.js';
import { ChapterRepository } from '../../Contracts/Domain/Chapter/ChapterRepository.js';
import type { Character } from '../../Contracts/Domain/Character/Character.js';
import { CharacterRepository } from '../../Contracts/Domain/Character/CharacterRepository.js';
import type { LLMConversationMessage } from '../../Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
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
import type { IOMessageOutbound } from '../../Contracts/IOChannel/IOMessageOutbound.js';
import type { Logger } from '../../Contracts/Logger/Logger.js';
import type { EntityManager } from '../../Contracts/Persistence/EntityManager.js';
import { createId, createRandomId, type Id } from '../../Contracts/Shared/Id.js';
import type { Locale } from '../../Contracts/Shared/Locale.js';
import { sanitizeMessageArray } from '../sanitizeMessageArray.js';
import type { PipelineOperation } from './PipelineOperation.js';
import type { PipelineOperationContext } from './PipelineOperationContext.js';
import type { PipelineOperationResult } from './PipelineOperationResult.js';

type IncomingData = IOMessageInbound | IOMessageInbound[];

type PipelineResultOutboundMessage = Omit<IOMessageOutbound, 'messageLocalId'>;
type PipelineResultLLMConversationMessage = Omit<LLMConversationMessage, 'id'>;
type EntityChange<T> = Readonly<Omit<T, 'id'> | T>;

interface PipelineResult {
    updatedStory: Readonly<Story>;
    readonly outboundMessages: Readonly<PipelineResultOutboundMessage>[];
    readonly llmConversationMessages: Readonly<PipelineResultLLMConversationMessage>[];
    readonly characters: EntityChange<Character>[];
    readonly places: EntityChange<Place>[];
    readonly chapters: EntityChange<Chapter>[];
}

/** Runs story operations and saves their results. */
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

    /** Processes messages and sends saved replies. */
    async handle(message: IncomingData): Promise<void> {
        let logger = this.logger.child({ source: 'PipelineEngine', runId: createRandomId() });

        const messages = await this.sanitizeAndPersistIncomingMessages(message, logger);
        if (messages.length === 0) {
            logger.warn('No messages found to process', { message });
            return;
        }

        const contextId = this.getContextIdFromMessages(messages);
        if (!contextId) {
            logger.warn('No context ID found in messages', { message });
            return;
        }
        logger = logger.child({ contextId });

        const story = await this.loadOrCreateStory(contextId, logger);
        logger = logger.child({ storyId: story.id });

        logger.info('Start message processing', { messages });
        const pipelineResult = await this.runPipeline({
            story,
            messages,
            logger,
            locale: this.getLocaleFromMessages(messages),
        });
        logger.info('Message processing completed', { pipelineResult });

        await this.storePipelineResults(messages, pipelineResult, logger);
    }

    /** Sanitizes input and returns saved, pending messages. */
    private async sanitizeAndPersistIncomingMessages(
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
        return messages;
    }

    /** Saves inbound messages and returns those with pending status. */
    private async persistIncomingMessages(
        messages: IOMessageInbound[],
        logger: Logger,
    ): Promise<LoggedIOMessage[]> {
        const repo = await this.entityManager.getRepository(LoggedIOMessageRepository);
        const persistedMessages = await repo.persistInbound(messages);
        const pendingInboundMessages = persistedMessages.filter((message) => {
            if (message.status !== 'pending') {
                logger.warn('Message is not pending', { message });
            }
            if (message.type !== 'inbound') {
                logger.warn('Message is not inbound', { message });
            }
            return message.status === 'pending' && message.type === 'inbound';
        });
        return pendingInboundMessages;
    }

    /** Reads the first message's context ID. */
    private getContextIdFromMessages(messages: LoggedIOMessage[]): Id | undefined {
        if (messages.length === 0 || !messages[0]?.contextId) {
            return undefined;
        }
        return createId(messages[0].contextId);
    }

    /** Read the locale from the first message that has it. */
    private getLocaleFromMessages(messages: LoggedIOMessage[]): Locale | undefined {
        const messageWithLocale = messages.find((msg) => msg.locale != null);
        return messageWithLocale?.locale ?? undefined;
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

    /** Runs operations in order and collects their changes. */
    private async runPipeline(context: PipelineOperationContext): Promise<PipelineResult> {
        const pipelineResult: PipelineResult = {
            updatedStory: context.story,
            outboundMessages: [],
            llmConversationMessages: [],
            characters: [],
            places: [],
            chapters: [],
        };

        for (const operation of this.operations) {
            const operationResult = await this.runPipelineOperation(operation, {
                ...context,
                story: pipelineResult.updatedStory,
            });

            this.mergeOperationResult(pipelineResult, operationResult);

            if (operationResult.stopProcessing) {
                context.logger.info('Pipeline stopped');
                break;
            }
        }

        return pipelineResult;
    }

    /** Merges an operation's story changes, messages, and entities into the accumulated result. */
    private mergeOperationResult(
        pipelineResult: PipelineResult,
        operationResult: PipelineOperationResult,
    ): void {
        const story = pipelineResult.updatedStory;
        if (operationResult.storyChanges) {
            pipelineResult.updatedStory = { ...story, ...operationResult.storyChanges };
        }

        for (const message of operationResult.outboundMessages ?? []) {
            pipelineResult.outboundMessages.push({ ...message, contextId: story.contextId });
        }

        this.collectStoryEntities(
            pipelineResult.llmConversationMessages,
            operationResult.llmConversationMessages,
            story.id,
        );
        this.collectStoryEntities(pipelineResult.characters, operationResult.characters, story.id);
        this.collectStoryEntities(pipelineResult.places, operationResult.places, story.id);
        this.collectStoryEntities(pipelineResult.chapters, operationResult.chapters, story.id);
    }

    /** Appends operation results with the current story ID without changing the originals. */
    private collectStoryEntities<T>(
        target: (T & { storyId: Story['id'] })[],
        entities: readonly T[] | undefined,
        storyId: Story['id'],
    ): void {
        for (const entity of entities ?? []) {
            target.push({ ...entity, storyId });
        }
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
            messages: operationContext.messages,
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

    /** Saves results before sending replies. */
    private async storePipelineResults(
        incomingMessages: LoggedIOMessage[],
        pipelineResult: PipelineResult,
        logger: Logger,
    ): Promise<void> {
        const outboundMessages = await this.persistPipelineResults(
            incomingMessages,
            pipelineResult,
            logger,
        );
        await this.sendOutboundMessages(outboundMessages, logger);
    }

    /** Saves all pipeline changes in one transaction. */
    private async persistPipelineResults(
        incomingMessages: LoggedIOMessage[],
        pipelineResult: PipelineResult,
        logger: Logger,
    ): Promise<LoggedIOMessage[]> {
        try {
            return await this.entityManager.runInTransaction((em) =>
                this.persistPipelineResultsInTransaction(em, incomingMessages, pipelineResult),
            );
        } catch (error) {
            logger.error('Pipeline updates failed', error, { pipelineResult });
            throw error;
        }
    }

    /** Writes pipeline results using the transaction's repositories. */
    private async persistPipelineResultsInTransaction(
        entityManager: EntityManager,
        incomingMessages: LoggedIOMessage[],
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
        const storyId = updatedStory.id;

        const storyRepo = await entityManager.getRepository(StoryRepository);
        await storyRepo.update(updatedStory);

        const messageRepo = await entityManager.getRepository(LoggedIOMessageRepository);
        await messageRepo.markAllSuccess(incomingMessages, { storyId });

        const conversationRepo = await entityManager.getRepository(
            LLMConversationMessageRepository,
        );
        await conversationRepo.create(llmConversationMessages);

        const characterRepo = await entityManager.getRepository(CharacterRepository);
        await this.persistEntities<Character>(characters, characterRepo);

        const placeRepo = await entityManager.getRepository(PlaceRepository);
        await this.persistEntities<Place>(places, placeRepo);

        const chapterRepo = await entityManager.getRepository(ChapterRepository);
        await this.persistEntities<Chapter>(chapters, chapterRepo);

        return messageRepo.persistOutbound(outboundMessages, { storyId });
    }

    /** Creates new entities in bulk, then updates existing entities in order. */
    private async persistEntities<T extends { id: number }>(
        entities: readonly EntityChange<T>[],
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
}
