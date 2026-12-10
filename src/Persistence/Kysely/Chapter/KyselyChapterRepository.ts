import type { Kysely } from 'kysely';

import type { Chapter } from '../../../Contracts/Domain/Chapter/Chapter.js';
import type { ChapterRepository } from '../../../Contracts/Domain/Chapter/ChapterRepository.js';
import type { KyselyDatabase } from '../KyselyDatabase.js';
import { CHAPTER_TABLE } from './KyselyChapter.js';

/** A Kysely-based implementation of the ChapterRepository interface. */
export class KyselyChapterRepository implements ChapterRepository {
    constructor(private db: Kysely<KyselyDatabase>) {}

    async findChapterById(storyId: Chapter['storyId'], id: number): Promise<Chapter | null> {
        const chapter = await this.db
            .selectFrom(CHAPTER_TABLE)
            .selectAll()
            .where('storyId', '=', storyId)
            .where('id', '=', id)
            .executeTakeFirst();

        return chapter ?? null;
    }

    async findFirstIncompleteChapter(storyId: Chapter['storyId']): Promise<Chapter | null> {
        const chapter = await this.db
            .selectFrom(CHAPTER_TABLE)
            .selectAll()
            .where('storyId', '=', storyId)
            .where('isComplete', '=', false)
            .orderBy('number', 'asc')
            .limit(1)
            .executeTakeFirst();

        return chapter ?? null;
    }

    async findLastCompleteChapter(storyId: Chapter['storyId']): Promise<Chapter | null> {
        const chapter = await this.db
            .selectFrom(CHAPTER_TABLE)
            .selectAll()
            .where('storyId', '=', storyId)
            .where('isComplete', '=', true)
            .orderBy('number', 'desc')
            .limit(1)
            .executeTakeFirst();

        return chapter ?? null;
    }

    async create(chapters: Omit<Chapter, 'id'>[]): Promise<Chapter[]> {
        if (chapters.length === 0) {
            return [];
        }

        return this.db
            .insertInto(CHAPTER_TABLE)
            .values(
                chapters.map(
                    ({
                        number,
                        name,
                        description,
                        plannedStart,
                        plannedTarget,
                        actionsLog,
                        isComplete,
                        storyId,
                    }) => ({
                        number,
                        name,
                        description,
                        plannedStart,
                        plannedTarget,
                        actionsLog,
                        isComplete,
                        storyId,
                    }),
                ),
            )
            .returningAll()
            .execute();
    }

    async update(chapter: Chapter): Promise<void> {
        const result = await this.db
            .updateTable(CHAPTER_TABLE)
            .set({
                number: chapter.number,
                name: chapter.name,
                description: chapter.description,
                plannedStart: chapter.plannedStart,
                plannedTarget: chapter.plannedTarget,
                actionsLog: chapter.actionsLog,
                isComplete: chapter.isComplete,
            })
            .where('id', '=', chapter.id)
            .executeTakeFirst();

        if (result.numUpdatedRows === 0n) {
            throw new Error(`Chapter with ID ${chapter.id.toString()} not found`);
        }
    }
}
