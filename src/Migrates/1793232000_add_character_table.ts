import type { Kysely } from 'kysely';

import type { KyselyDatabase } from '../Persistence/Kysely/KyselyDatabase.js';

const CHARACTER_TABLE = 'character';

export async function up(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema
        .createTable(CHARACTER_TABLE)
        .addColumn('id', 'integer', (col) => col.generatedByDefaultAsIdentity().primaryKey())
        .addColumn('name', 'varchar(255)', (col) => col.notNull())
        .addColumn('description', 'text', (col) => col.notNull())
        .addColumn('userId', 'varchar(50)')
        .addColumn('storyId', 'integer', (col) => col.notNull().references('story.id'))
        .execute();

    await db.schema
        .createIndex(`${CHARACTER_TABLE}_story_id_index`)
        .on(CHARACTER_TABLE)
        .column('storyId')
        .execute();
}

export async function down(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema.dropIndex(`${CHARACTER_TABLE}_story_id_index`).ifExists().execute();
    await db.schema.dropTable(CHARACTER_TABLE).ifExists().execute();
}
