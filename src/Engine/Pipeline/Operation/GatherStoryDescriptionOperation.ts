import { z } from 'zod';

import type { LLMConversationMessage } from '../../../Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import { LLMConversationMessageRepository } from '../../../Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import { InternalMessageCodes } from '../../../Contracts/Engine/InternalMessageCodes.js';
import type {
    LLMChatConfigJson,
    LLMChatJson,
    LLMChatReplyJson,
} from '../../../Contracts/LLM/LLMChatJson.js';
import type { LLMClient } from '../../../Contracts/LLM/LLMClient.js';
import type { LLMMessage } from '../../../Contracts/LLM/LLMMessage.js';
import type { EntityManager } from '../../../Contracts/Persistence/EntityManager.js';
import type { Prompt } from '../../../Contracts/Prompt/Prompt.js';
import { PromptCodes } from '../../../Contracts/Prompt/PromptCodes.js';
import type { PromptFactory } from '../../../Contracts/Prompt/PropmptFactory.js';
import type { Locale } from '../../../Contracts/Shared/Locale.js';
import type { PipelineOperation } from '../PipelineOperation.js';
import type { PipelineOperationContext } from '../PipelineOperationContext.js';
import type { PipelineOperationResult } from '../PipelineOperationResult.js';

const CONVERSATION_TYPE = 'GatherStoryDescriptionOperation';
const PROMPT_INITIAL = 'gather_story_description_1_initial';
const PROMPT_CONVERSATION = 'gather_story_description_2_conversation';

const storyDescriptionSchema = z.object({
    isCompleted: z
        .boolean()
        .describe(
            'True when you choose to finish gathering requirements and begin story generation.',
        ),
    description: z
        .string()
        .describe('Summarize the story requirements collected so far. Do not invent details.'),
    genre: z
        .string()
        .regex(/^\S*$/)
        .describe('One genre label, e.g. sci-fi or horror. Empty if unknown.'),
    narrativeStyle: z
        .string()
        .describe(
            'Voice, viewpoint, and narrator role (e.g. pirate speech, first person). ' +
                'Empty if unknown.',
        ),
    message: z
        .string()
        .describe(
            "Reply in the user's language. Ask for missing details if incomplete; " +
                'otherwise say you are generating the story, that it may take some time, ' +
                'and that a welcome message will introduce the story when it is ready.',
        ),
});

type StoryDescription = z.infer<typeof storyDescriptionSchema>;

/** Collects story requirements through a conversation with structured assistant replies. */
export class GatherStoryDescriptionOperation implements PipelineOperation {
    constructor(
        private readonly client: LLMClient,
        private readonly llmChatProvider: (
            config: LLMChatConfigJson<StoryDescription>,
        ) => LLMChatJson<StoryDescription>,
        private readonly promptFactory: PromptFactory,
        private readonly entityManager: EntityManager,
    ) {}

    /** Continues gathering details until the assistant reports that generation can begin. */
    async run(context: PipelineOperationContext): Promise<PipelineOperationResult> {
        if (context.story.status !== 'new') {
            return { stopProcessing: false };
        }
        const chat = await this.createLLMChatForStory(context);
        const chatMessages = await chat.getAllMessages();
        const prompt = await this.promptFactory.createPrompt(
            chatMessages.length === 0 ? PROMPT_INITIAL : PROMPT_CONVERSATION,
            { messages: context.messages },
            context.locale,
        );
        const response = await chat.newMessageJson({
            role: 'user',
            text: prompt.text,
        });
        return this.createOperationResult(chat, response);
    }

    private async createLLMChatForStory(
        context: PipelineOperationContext,
    ): Promise<LLMChatJson<StoryDescription>> {
        const conversationRepo = await this.entityManager.getRepository(
            LLMConversationMessageRepository,
        );
        return this.llmChatProvider({
            client: this.client,
            schema: storyDescriptionSchema,
            instructions: (await this.createInstructions(context.locale)).text,
            messageProvider: () =>
                conversationRepo.getMessagesByStoryAndType(context.story.id, CONVERSATION_TYPE),
        });
    }

    private async createInstructions(locale: Locale | undefined): Promise<Prompt> {
        return this.promptFactory.createPrompt(PromptCodes.defaultInstructions, {}, locale);
    }

    private async createOperationResult(
        chat: LLMChatJson<StoryDescription>,
        response: LLMChatReplyJson<StoryDescription>,
    ): Promise<PipelineOperationResult> {
        if (response.json.isCompleted) {
            return this.createOperationResultCompleted(chat, response);
        }
        return this.createOperationResultContinue(chat, response);
    }

    private async createOperationResultContinue(
        chat: LLMChatJson<StoryDescription>,
        response: LLMChatReplyJson<StoryDescription>,
    ): Promise<PipelineOperationResult> {
        const newMessages = await chat.getNewMessages();
        return {
            stopProcessing: true,
            outboundMessages: [{ content: response.json.message }],
            llmConversationMessages: newMessages.map((message) =>
                this.createConversationMessage(message),
            ),
        };
    }

    private async createOperationResultCompleted(
        chat: LLMChatJson<StoryDescription>,
        response: LLMChatReplyJson<StoryDescription>,
    ): Promise<PipelineOperationResult> {
        const { message, description, genre, narrativeStyle } = response.json;
        const newMessages = await chat.getNewMessages();
        const outboundMessages = message ? [{ content: message }] : [];
        return {
            stopProcessing: true,
            storyChanges: {
                status: 'description-gathered',
                description: description.length === 0 ? null : description,
                genre: genre.length === 0 ? null : genre,
                narrativeStyle: narrativeStyle.length === 0 ? null : narrativeStyle,
            },
            outboundMessages: outboundMessages,
            llmConversationMessages: newMessages.map((message) =>
                this.createConversationMessage(message),
            ),
            internalMessages: [InternalMessageCodes.rerunPipeline],
        };
    }

    private createConversationMessage(
        message: LLMMessage,
    ): Omit<LLMConversationMessage, 'id' | 'storyId'> {
        return {
            ...message,
            conversationType: CONVERSATION_TYPE,
            createdAt: new Date(),
        };
    }
}
