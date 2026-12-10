import type { Generated, Insertable, Selectable, Updateable } from 'kysely';

export const CHAPTER_TABLE = 'chapter';

export interface ChapterTable {
    id: Generated<number>;
    number: number;
    name: string;
    description: string;
    plannedStart: string | null;
    plannedTarget: string | null;
    actionsLog: string | null;
    isComplete: Generated<boolean>;
    storyId: number;
}

export type KyselyChapter = Selectable<ChapterTable>;
export type NewKyselyChapter = Insertable<ChapterTable>;
export type KyselyChapterUpdate = Updateable<ChapterTable>;
