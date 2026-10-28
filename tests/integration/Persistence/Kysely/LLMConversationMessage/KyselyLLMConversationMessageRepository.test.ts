import { describe, expect, test } from '@jest/globals';

import type { LLMConversationMessage } from '../../../../../src/Contracts/Domain/LLMConversationMessage/LLMConversationMessage.js';
import { createId } from '../../../../../src/Contracts/Shared/Id.js';
import { LLM_CONVERSATION_MESSAGE_TABLE } from '../../../../../src/Persistence/Kysely/LLMConversationMessage/KyselyLLMConversationMessage.js';
import { KyselyLLMConversationMessageRepository } from '../../../../../src/Persistence/Kysely/LLMConversationMessage/KyselyLLMConversationMessageRepository.js';
import { STORY_TABLE } from '../../../../../src/Persistence/Kysely/Story/KyselyStory.js';
import { createDeleteHelper } from '../../../../helper/Database/createDeleteHelper.js';
import { createInsertHelper } from '../../../../helper/Database/createInsertHelper.js';
import { createSelectHelper } from '../../../../helper/Database/createSelectHelper.js';
import { useTestDatabase } from '../../../../helper/Database/useTestDatabase.js';

describe('KyselyLLMConversationMessageRepository', () => {
    const database = useTestDatabase();
    const createInDb = createInsertHelper(database);
    const selectFromDb = createSelectHelper(database);
    const deleteFromDb = createDeleteHelper(database);

    const createStory = () =>
        createInDb(STORY_TABLE, {
            contextId: createId('KyselyLLMConversationMessageRepository'),
            status: 'new',
        });

    const createMessage = (storyId: number): Omit<LLMConversationMessage, 'id'> => ({
        storyId,
        conversationType: 'narration',
        role: 'user',
        text: 'Start the story.\nPříběh začíná.',
        createdAt: new Date('2026-01-01T00:00:00Z'),
    });

    describe('create', () => {
        test.each(['single', 'array'] as const)(
            'stores a %s input and returns every stored message with its generated ID',
            async (input) => {
                const story = await createStory();
                const repository = new KyselyLLMConversationMessageRepository(database());
                const first = createMessage(story.id);
                const second: Omit<LLMConversationMessage, 'id'> = {
                    ...first,
                    conversationType: 'summary',
                    role: 'assistant',
                    text: 'The story begins.',
                    createdAt: new Date('2026-01-01T00:00:01Z'),
                };
                const messages = input === 'single' ? [first] : [first, second];

                const stored = await repository.create(input === 'single' ? first : messages);

                expect(stored).toEqual(
                    messages.map((message) => ({ ...message, id: expect.any(Number) })),
                );
                expect(new Set(stored.map((message) => message.id)).size).toBe(messages.length);
                expect(stored.every((message) => message.id > 0)).toBe(true);
                await expect(
                    selectFromDb(LLM_CONVERSATION_MESSAGE_TABLE, { storyId: story.id }),
                ).resolves.toEqual(expect.arrayContaining(stored));
                expect(messages.every((message) => !('id' in message))).toBe(true);
            },
        );

        test('returns an empty list and leaves existing messages unchanged for an empty input', async () => {
            const story = await createStory();
            const existing = await createInDb(
                LLM_CONVERSATION_MESSAGE_TABLE,
                createMessage(story.id),
            );
            const repository = new KyselyLLMConversationMessageRepository(database());

            await expect(repository.create([])).resolves.toEqual([]);

            await expect(
                selectFromDb(LLM_CONVERSATION_MESSAGE_TABLE, { storyId: story.id }),
            ).resolves.toEqual([existing]);
        });

        test('creates distinct rows when the same message is supplied more than once', async () => {
            const story = await createStory();
            const message = createMessage(story.id);
            const repository = new KyselyLLMConversationMessageRepository(database());

            const stored = await repository.create([message, message]);

            expect(stored).toEqual([
                { ...message, id: expect.any(Number) },
                { ...message, id: expect.any(Number) },
            ]);
            expect(stored[0]?.id).not.toBe(stored[1]?.id);
            await expect(
                selectFromDb(LLM_CONVERSATION_MESSAGE_TABLE, { storyId: story.id }),
            ).resolves.toEqual(expect.arrayContaining(stored));
        });

        test('rejects messages referring to a story that does not exist', async () => {
            const story = await createStory();
            await deleteFromDb(STORY_TABLE, { id: story.id });
            const repository = new KyselyLLMConversationMessageRepository(database());

            await expect(repository.create(createMessage(story.id))).rejects.toMatchObject({
                code: '23503',
            });
        });
    });
});
