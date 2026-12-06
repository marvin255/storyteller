import type { Generated, Insertable, Selectable, Updateable } from 'kysely';

import type { StoryStatus } from '../../../Contracts/Domain/Story/StoryStatus.js';

export const STORY_TABLE = 'story';

export interface StoryTable {
    id: Generated<number>;
    contextId: string;
    status: StoryStatus;
    description: string | null;
    plannedStart: string | null;
    plannedTarget: string | null;
    genre: string | null;
    narrativeStyle: string | null;
    currentChapterId: number | null;
    storyBarrierAt: Date | null;
}

export type KyselyStory = Selectable<StoryTable>;
export type NewKyselyStory = Insertable<StoryTable>;
export type KyselyStoryUpdate = Updateable<StoryTable>;
