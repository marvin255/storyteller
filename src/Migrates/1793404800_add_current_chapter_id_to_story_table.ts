import type { Kysely } from 'kysely';

import type { KyselyDatabase } from '../Persistence/Kysely/KyselyDatabase.js';

const STORY_TABLE = 'story';

export async function up(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema
        .alterTable(STORY_TABLE)
        .addColumn('currentChapterId', 'integer', (col) =>
            col.ifNotExists().references('chapter.id'),
        )
        .execute();
}

export async function down(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema
        .alterTable(STORY_TABLE)
        .dropColumn('currentChapterId', (col) => col.ifExists())
        .execute();
}
