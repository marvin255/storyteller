import type { Kysely } from 'kysely';

import type { KyselyDatabase } from '../Persistence/Kysely/KyselyDatabase.js';

const CHAPTER_TABLE = 'chapter';

export async function up(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema
        .createTable(CHAPTER_TABLE)
        .addColumn('id', 'integer', (col) => col.generatedByDefaultAsIdentity().primaryKey())
        .addColumn('number', 'integer', (col) => col.notNull())
        .addColumn('name', 'varchar(255)', (col) => col.notNull())
        .addColumn('description', 'text', (col) => col.notNull())
        .addColumn('plannedStart', 'text')
        .addColumn('plannedTarget', 'text')
        .addColumn('actionsLog', 'text')
        .addColumn('isComplete', 'boolean', (col) => col.notNull().defaultTo(false))
        .addColumn('storyId', 'integer', (col) => col.notNull().references('story.id'))
        .execute();

    await db.schema
        .createIndex(`${CHAPTER_TABLE}_story_id_index`)
        .on(CHAPTER_TABLE)
        .column('storyId')
        .execute();
}

export async function down(db: Kysely<KyselyDatabase>): Promise<void> {
    await db.schema.dropIndex(`${CHAPTER_TABLE}_story_id_index`).ifExists().execute();
    await db.schema.dropTable(CHAPTER_TABLE).ifExists().execute();
}
