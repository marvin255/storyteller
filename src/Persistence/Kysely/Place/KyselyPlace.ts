import type { Generated, Insertable, Selectable, Updateable } from 'kysely';

export const PLACE_TABLE = 'place';

export interface PlaceTable {
    id: Generated<number>;
    name: string;
    description: string;
    storyId: number;
}

export type KyselyPlace = Selectable<PlaceTable>;
export type NewKyselyPlace = Insertable<PlaceTable>;
export type KyselyPlaceUpdate = Updateable<PlaceTable>;
