import path from 'node:path';

import { describe, expect, test } from '@jest/globals';
import { Liquid } from 'liquidjs';

import { createLocale } from '../../../src/Contracts/Shared/Locale.js';
import { formatUserMessage } from '../../../src/Prompt/formatUserMessage.js';
import { PromptFactoryAdapterLiquidJS } from '../../../src/Prompt/PromptFactoryAdapterLiquidJS.js';
import { PromptFactoryImpl } from '../../../src/Prompt/PromptFactoryImpl.js';

const root = path.resolve('prompts');
const liquid = new Liquid({ root, extname: '.liquid' });
liquid.registerFilter('user_message', formatUserMessage);
const factory = new PromptFactoryImpl(
    new PromptFactoryAdapterLiquidJS(liquid, root),
    createLocale('en'),
);
const code = 'select_story_chapter_1_new_story_message';

describe('chapter opening prompts', () => {
    describe('createPrompt', () => {
        test.each([true, false])(
            'renders all story and chapter context with isFirstChapter=%s',
            async (isFirstChapter) => {
                const story = {
                    description: 'An explorer searches for a lost city.',
                    genre: 'Adventure',
                    narrativeStyle: 'Second person, present tense.',
                    plannedStart: 'Ada arrives at the harbor.',
                    plannedTarget: 'Ada discovers the lost city.',
                };
                const chapter = {
                    number: isFirstChapter ? 1 : 2,
                    name: 'Finding a map',
                    description: 'Find a route to the lost city.',
                    plannedStart: 'Ada meets a navigator.',
                    plannedTarget: 'Ada leaves with a map.',
                };

                const prompt = await factory.createPrompt(
                    code,
                    { story, chapter, isFirstChapter, previousChapter: null },
                    createLocale('cs-CZ'),
                );

                for (const value of [
                    ...Object.values(story),
                    chapter.name,
                    chapter.description,
                    chapter.plannedStart,
                    chapter.plannedTarget,
                ]) {
                    expect(prompt.text).toContain(formatUserMessage(value));
                }
                expect(prompt.text).toContain(`Current chapter number: ${String(chapter.number)}`);
                expect(prompt.text).toContain('Story opening situation:');
                expect(prompt.text).toContain('Story required outcome:');
                expect(prompt.text).toContain('Current chapter opening situation:');
                expect(prompt.text).toContain('Current chapter required outcome:');
                expect(prompt.text).not.toMatch(
                    /plannedStart|plannedTarget|json|schema|message field/i,
                );
                expect(prompt.text).toContain(
                    "provide meaningful narration in the user's language",
                );
                expect(prompt.text).not.toContain('{{');
            },
        );

        test.each([true, false])(
            'renders missing optional metadata and boundaries with isFirstChapter=%s',
            async (isFirstChapter) => {
                const prompt = await factory.createPrompt(code, {
                    isFirstChapter,
                    previousChapter: null,
                    story: {
                        description: null,
                        genre: null,
                        narrativeStyle: null,
                        plannedStart: null,
                        plannedTarget: null,
                    },
                    chapter: {
                        number: 1,
                        name: 'Arrival',
                        description: 'An arrival.',
                        plannedStart: null,
                        plannedTarget: null,
                    },
                });

                expect(prompt.text).toContain(formatUserMessage('Not specified'));
                expect(prompt.text).not.toContain('null');
                expect(prompt.text).not.toContain('undefined');
            },
        );

        test('distinguishes the story introduction from a later chapter opening', async () => {
            const data = {
                story: {},
                chapter: { number: 2, name: 'Arrival', description: 'An arrival.' },
            };
            const initial = await factory.createPrompt(code, { ...data, isFirstChapter: true });
            const next = await factory.createPrompt(code, { ...data, isFirstChapter: false });

            expect(initial.text).toContain(
                'create the opening message for the whole story and its first chapter',
            );
            expect(initial.text).toContain('Welcome the user to both the story and the chapter');
            expect(initial.text).not.toContain('create an opening message for this chapter only');
            expect(next.text).toContain('create an opening message for this chapter only');
            expect(next.text).toContain('Do not introduce the whole story again');
            expect(next.text).not.toContain('Welcome the user to both the story and the chapter');
        });

        test('renders the previous chapter target as its ending for continuity', async () => {
            const plannedTarget = 'Ada escaped <the ruins> with a map.';
            const prompt = await factory.createPrompt(code, {
                story: {},
                chapter: { number: 2, name: 'Arrival', description: 'An arrival.' },
                isFirstChapter: false,
                previousChapter: { plannedTarget },
            });

            expect(prompt.text).toContain('Previous chapter ending (continue from this outcome):');
            expect(prompt.text).toContain(formatUserMessage(plannedTarget));
            expect(prompt.text).toContain(
                "the previous chapter's ending, which describes where that chapter left off",
            );
            expect(prompt.text).not.toMatch(
                /plannedStart|plannedTarget|json|schema|message field/i,
            );
        });

        test('omits the previous chapter ending when no previous chapter exists', async () => {
            const prompt = await factory.createPrompt(code, {
                story: {},
                chapter: { number: 1, name: 'Arrival', description: 'An arrival.' },
                isFirstChapter: true,
                previousChapter: null,
            });

            expect(prompt.text).not.toContain('Previous chapter ending (');
        });

        test('renders an unspecified previous chapter ending when its target is missing', async () => {
            const prompt = await factory.createPrompt(code, {
                story: {},
                chapter: { number: 2, name: 'Arrival', description: 'An arrival.' },
                isFirstChapter: false,
                previousChapter: { plannedTarget: null },
            });

            expect(prompt.text).toContain(
                'Previous chapter ending (continue from this outcome):\n' +
                    formatUserMessage('Not specified'),
            );
        });
    });
});
