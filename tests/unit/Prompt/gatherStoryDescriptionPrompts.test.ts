import path from 'node:path';

import { describe, expect, test } from '@jest/globals';
import { Liquid } from 'liquidjs';

import { createLocale } from '../../../src/Contracts/Shared/Locale.js';
import { formatUserMessages } from '../../../src/Prompt/formatUserMessages.js';
import { PromptFactoryAdapterLiquidJS } from '../../../src/Prompt/PromptFactoryAdapterLiquidJS.js';
import { PromptFactoryImpl } from '../../../src/Prompt/PromptFactoryImpl.js';

const root = path.resolve('prompts');
const liquid = new Liquid({ root, extname: '.liquid' });
liquid.registerFilter('user_messages', formatUserMessages);
const factory = new PromptFactoryImpl(
    new PromptFactoryAdapterLiquidJS(liquid, root),
    createLocale('en'),
);

describe('story description prompts', () => {
    describe('createPrompt', () => {
        test('describes the required information without prescribing an output format', async () => {
            const prompt = await factory.createPrompt('gather_story_description_1_initial', {
                messages: [{ content: 'A fantasy story told by a pirate.' }],
            });

            expect(prompt.text).toContain(
                formatUserMessages(['A fantasy story told by a pirate.']),
            );
            expect(prompt.text).toContain(
                'provide the story description, genre, and narrative style collected so far',
            );
            expect(prompt.text).toContain(
                'whether gathering is complete, and a reply for the user',
            );
            expect(prompt.text).toContain("in the user's language");
            expect(prompt.text).toContain('Leave unknown details unspecified');
            expect(prompt.text).not.toMatch(
                /json|schema|isCompleted|narrativeStyle|message field|empty strings?/i,
            );
        });

        test('keeps confirmation before completion and explains the wait and welcome', async () => {
            const prompt = await factory.createPrompt('gather_story_description_1_initial', {
                messages: [{ content: 'Yes, start my story.' }],
            });

            expect(prompt.text).toContain(
                'Keep gathering incomplete while presenting the summary and waiting for their response',
            );
            expect(prompt.text).toContain('explicitly confirms the latest');
            expect(prompt.text).toContain(
                'send a revised summary, and wait for confirmation again',
            );
            expect(prompt.text).toContain('you are now generating their story');
            expect(prompt.text).toContain('this may take some time');
            expect(prompt.text).toContain(
                'once it is ready you will begin with a welcome message introducing the story',
            );
        });
    });
});
