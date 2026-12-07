import { describe, expect, jest, test } from '@jest/globals';

import { ChapterRepository } from '../../../../src/Contracts/Domain/Chapter/ChapterRepository.js';
import { CharacterRepository } from '../../../../src/Contracts/Domain/Character/CharacterRepository.js';
import { LLMConversationMessageRepository } from '../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessageRepository.js';
import type { LoggedIOMessage } from '../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessage.js';
import { LoggedIOMessageRepository } from '../../../../src/Contracts/Domain/LoggedIOMessage/LoggedIOMessageRepository.js';
import { PlaceRepository } from '../../../../src/Contracts/Domain/Place/PlaceRepository.js';
import type { Story } from '../../../../src/Contracts/Domain/Story/Story.js';
import { StoryRepository } from '../../../../src/Contracts/Domain/Story/StoryRepository.js';
import type { IOChannelSender } from '../../../../src/Contracts/IOChannel/IOChannelSender.js';
import type { IOMessageInbound } from '../../../../src/Contracts/IOChannel/IOMessageInbound.js';
import { createId } from '../../../../src/Contracts/Shared/Id.js';
import { createLocale } from '../../../../src/Contracts/Shared/Locale.js';
import { DefaultInboundMessageHandler } from '../../../../src/Engine/InboundMessageHandler/DefaultInboundMessageHandler.js';
import { PipelineEngine } from '../../../../src/Engine/Pipeline/PipelineEngine.js';
import type { PipelineOperation } from '../../../../src/Engine/Pipeline/PipelineOperation.js';
import { createTestLogger } from '../../../helper/Logger/createTestLogger.js';
import { createTestEntityManager } from '../../../helper/Persistence/createTestEntityManager.js';

const barrier = new Date('2026-01-02T00:00:00Z');
const story: Story = {
    id: 42,
    contextId: createId('context-one'),
    status: 'in-progress',
    description: null,
    genre: null,
    narrativeStyle: null,
    plannedStart: null,
    plannedTarget: null,
    currentChapterId: null,
    storyBarrierAt: barrier,
};

const inputs: IOMessageInbound[] = (
    [
        { type: 'inbound', content: 'Delayed', createdAt: new Date(0) },
        { type: 'inbound', content: 'Accepted', createdAt: barrier },
        { type: 'internal', content: 'Rerun', createdAt: new Date(0) },
    ] as const
).map((message) => ({
    ...message,
    messageContextId: createId(message.content),
    contextId: story.contextId,
    userId: createId('user-one'),
    locale: createLocale('cs'),
}));

const createHarness = (
    input: IOMessageInbound[],
    status: LoggedIOMessage['status'] = 'pending',
) => {
    const logs: LoggedIOMessage[] = input.map((message, index) => ({
        ...message,
        id: index + 1,
        storyId: null,
        status,
        statusReason: null,
    }));
    const messageRepository = {
        persistInbound: jest
            .fn<LoggedIOMessageRepository['persistInbound']>()
            .mockResolvedValue(logs),
        persistOutbound: jest
            .fn<LoggedIOMessageRepository['persistOutbound']>()
            .mockResolvedValue([]),
        markAllSuccess: jest
            .fn<LoggedIOMessageRepository['markAllSuccess']>()
            .mockResolvedValue(undefined),
        markInvalid: jest
            .fn<LoggedIOMessageRepository['markInvalid']>()
            .mockResolvedValue(undefined),
        markSuccess: jest.fn<LoggedIOMessageRepository['markSuccess']>(),
    } satisfies LoggedIOMessageRepository;
    const storyRepository = {
        findOrCreateActiveStoryForContextId: jest
            .fn<StoryRepository['findOrCreateActiveStoryForContextId']>()
            .mockResolvedValue(story),
        update: jest.fn<StoryRepository['update']>().mockResolvedValue(undefined),
    } satisfies StoryRepository;
    const entityManager = createTestEntityManager({
        [LoggedIOMessageRepository]: messageRepository,
        [StoryRepository]: storyRepository,
        [LLMConversationMessageRepository]: { create: () => Promise.resolve([]) },
        [CharacterRepository]: { create: () => Promise.resolve([]) },
        [PlaceRepository]: { create: () => Promise.resolve([]) },
        [ChapterRepository]: { create: () => Promise.resolve([]) },
    });
    const handler = new DefaultInboundMessageHandler(
        () =>
            Promise.resolve({
                validItems: input.map((message) => ({ message, isVallid: true, error: null })),
                invalidItems: [],
            }),
        entityManager,
    );
    const applyStoryBarrier = jest.spyOn(handler, 'applyStoryBarrier');
    const run = jest.fn<PipelineOperation['run']>().mockResolvedValue({ stopProcessing: false });
    const send = jest.fn<IOChannelSender['send']>();
    const engine = new PipelineEngine(
        [{ run }],
        entityManager,
        handler,
        { send },
        createTestLogger(),
    );
    return {
        engine,
        logs,
        run,
        send,
        applyStoryBarrier,
        messageRepository,
        storyRepository,
        entityManager,
    };
};

describe('PipelineEngine', () => {
    describe('handle', () => {
        test.each([
            { name: 'internal only', indices: [2] },
            { name: 'inbound only', indices: [0, 1] },
            { name: 'mixed', indices: [0, 1, 2] },
        ])(
            'separates $name input and saves processed internal messages regardless of their age',
            async ({ indices }) => {
                const input = inputs.filter((_, index) => indices.includes(index));
                const h = createHarness(input);
                const internal = h.logs.filter(({ type }) => type === 'internal');
                const inbound = h.logs.filter(({ type }) => type === 'inbound');
                const accepted = inbound.filter(({ createdAt }) => createdAt >= barrier);
                const behind = inbound.filter(({ createdAt }) => createdAt < barrier);

                await h.engine.handle(input);

                expect(h.applyStoryBarrier).toHaveBeenCalledWith(story, inbound);
                expect(h.run).toHaveBeenCalledTimes(1);
                expect(h.run).toHaveBeenCalledWith(
                    expect.objectContaining({
                        story,
                        messagesInternal: internal,
                        messages: accepted,
                        messagesBehindBarrier: behind,
                        locale: 'cs',
                    }),
                );
                const successful = h.messageRepository.markAllSuccess.mock.calls.flatMap(
                    ([messages]) => messages,
                );
                expect(successful).toHaveLength(internal.length + accepted.length);
                expect(successful).toEqual(expect.arrayContaining([...internal, ...accepted]));
                expect(
                    h.messageRepository.markAllSuccess.mock.calls.every(
                        ([, updates]) => updates?.storyId === story.id,
                    ),
                ).toBe(true);
                expect(h.messageRepository.markInvalid).toHaveBeenCalledWith(behind, {
                    storyId: story.id,
                    statusReason: 'Message was created before story barrier',
                });
                expect(h.entityManager.getTransactionCount()).toBe(1);
                expect(h.entityManager.getTransactions()[0]?.getRepositoryRequests()).toContain(
                    LoggedIOMessageRepository,
                );
                expect(h.send).not.toHaveBeenCalled();
            },
        );

        test.each(['pending', 'success'] as const)(
            'skips processing when no pending input remains (%s)',
            async (status) => {
                const input = status === 'pending' ? [] : inputs;
                const h = createHarness(input, status);

                await h.engine.handle(input);

                expect(h.run).not.toHaveBeenCalled();
                expect(
                    h.storyRepository.findOrCreateActiveStoryForContextId,
                ).not.toHaveBeenCalled();
                expect(h.entityManager.getTransactionCount()).toBe(0);
            },
        );
    });
});
