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
import { sanitizeMessageArray } from '../sanitizeMessageArray.js';
import type { PipelineOperation } from './PipelineOperation.js';
import type { PipelineOperationResult } from './PipelineOperationResult.js';

type IncomingData = IOMessageInbound | IOMessageInbound[];

type PipelineResultOutboundMessage = Omit<IOMessageOutbound, 'messageLocalId'>;
type PipelineResultLLMConversationMessage = Omit<LLMConversationMessage, 'id'>;
type PipelineResultCharacter = Omit<Character, 'id'> | Character;
type PipelineResultPlace = Omit<Place, 'id'> | Place;
type PipelineResultChapter = Omit<Chapter, 'id'> | Chapter;

interface PipelineResult {
    readonly updatedStory: Readonly<Story>;
    readonly outboundMessages: Readonly<PipelineResultOutboundMessage>[];
    readonly llmConversationMessages: Readonly<PipelineResultLLMConversationMessage>[];
    readonly characters: Readonly<PipelineResultCharacter>[];
    readonly places: Readonly<PipelineResultPlace>[];
    readonly chapters: Readonly<PipelineResultChapter>[];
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

    /** Sanitizes input and returns saved, unhandled messages. */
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
        return Promise.resolve(messages);
    }

    /** Saves inbound messages and returns those not yet handled. */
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

    /** Reads the first message's context ID. */
    private getContextIdFromMessages(messages: LoggedIOMessage[]): Id | undefined {
        if (messages.length === 0 || !messages[0]?.contextId) {
            return undefined;
        }
        return createId(messages[0].contextId);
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
    private async runPipeline(
        story: Story,
        messages: LoggedIOMessage[],
        logger: Logger,
    ): Promise<PipelineResult> {
        const outboundMessages: PipelineResultOutboundMessage[] = [];
        const llmConversationMessages: PipelineResultLLMConversationMessage[] = [];
        const characters: PipelineResultCharacter[] = [];
        const places: PipelineResultPlace[] = [];
        const chapters: PipelineResultChapter[] = [];
        let updatedStory = story;

        for (const operation of this.operations) {
            const result = await this.runPipelineOperation(
                operation,
                updatedStory,
                messages,
                logger,
            );

            if (result.storyChanges) {
                updatedStory = { ...updatedStory, ...result.storyChanges };
            }

            for (const message of result.outboundMessages ?? []) {
                outboundMessages.push({
                    ...message,
                    contextId: story.contextId,
                });
            }

            this.collectStoryEntities(
                llmConversationMessages,
                result.llmConversationMessages,
                story.id,
            );
            this.collectStoryEntities(characters, result.characters, story.id);
            this.collectStoryEntities(places, result.places, story.id);
            this.collectStoryEntities(chapters, result.chapters, story.id);

            if (result.stopProcessing) {
                logger.info('Pipeline stopped');
                break;
            }
        }

        return {
            updatedStory,
            outboundMessages,
            llmConversationMessages,
            characters,
            places,
            chapters,
        };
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
            return await this.entityManager.runInTransaction(async (em) => {
                const {
                    updatedStory,
                    outboundMessages,
                    llmConversationMessages,
                    characters,
                    places,
                    chapters,
                } = pipelineResult;
                const storyId = updatedStory.id;

                const storyRepo = await em.getRepository(StoryRepository);
                await storyRepo.update(updatedStory);

                const messageRepo = await em.getRepository(LoggedIOMessageRepository);
                await messageRepo.markAllHandled(incomingMessages, { storyId });

                const conversationRepo = await em.getRepository(LLMConversationMessageRepository);
                await conversationRepo.create(llmConversationMessages);

                const characterRepo = await em.getRepository(CharacterRepository);
                await this.persistEntities<Character>(characters, characterRepo);

                const placeRepo = await em.getRepository(PlaceRepository);
                await this.persistEntities<Place>(places, placeRepo);

                const chapterRepo = await em.getRepository(ChapterRepository);
                await this.persistEntities<Chapter>(chapters, chapterRepo);

                return messageRepo.persistOutbound(outboundMessages, { storyId });
            });
        } catch (error) {
            logger.error('Pipeline updates failed', error, { pipelineResult });
            throw error;
        }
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
                await messageRepository.markHandled(message, { messageContextId });
            } catch (error) {
                logger.error('Pipeline message sending failed', error, { outboundMessage });
                throw error;
            }
        }
    }
}
