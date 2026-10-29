import type { Generated, Insertable, Selectable, Updateable } from 'kysely';

export const CHARACTER_TABLE = 'character';

export interface CharacterTable {
    id: Generated<number>;
    name: string;
    description: string;
    userId: string | null;
    storyId: number;
}

export type KyselyCharacter = Selectable<CharacterTable>;
export type NewKyselyCharacter = Insertable<CharacterTable>;
export type KyselyCharacterUpdate = Updateable<CharacterTable>;
