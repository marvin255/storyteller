import type { Kysely } from 'kysely';

import type { KyselyDatabase } from '../Persistence/Kysely/KyselyDatabase.js';

const PLACE_TABLE = 'place';

export async function up(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema
        .createTable(PLACE_TABLE)
        .addColumn('id', 'integer', (col) => col.generatedByDefaultAsIdentity().primaryKey())
        .addColumn('name', 'varchar(255)', (col) => col.notNull())
        .addColumn('description', 'text', (col) => col.notNull())
        .addColumn('storyId', 'integer', (col) => col.notNull().references('story.id'))
        .execute();

    await db.schema
        .createIndex(`${PLACE_TABLE}_story_id_index`)
        .on(PLACE_TABLE)
        .column('storyId')
        .execute();
}

export async function down(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema.dropIndex(`${PLACE_TABLE}_story_id_index`).ifExists().execute();
    await db.schema.dropTable(PLACE_TABLE).ifExists().execute();
}
