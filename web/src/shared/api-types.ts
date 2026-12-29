import type { ExtractErrorCode, Recipe, RecipeInput } from '@recipes/core';

import type { ServingsUnit } from './servings';

export type UserStatus = 'pending' | 'approved' | 'rejected' | 'blocked';
export type Me = {
  id: string; email: string; name: string; status: UserStatus;
  isAdmin: boolean; hasPassword: boolean;
  pendingCount: number;            // počet čakajúcich žiadostí; 0 pre ne-adminov
};
export type AdminUser = {
  id: string; email: string; name: string; status: UserStatus;
  hasPassword: boolean; createdAt: string; recipeCount: number;
  isAdmin: boolean;                 // e-mail v ADMIN_EMAIL a schválený účet
};
export type ImagePayload =
  | { kind: 'stored'; id: string }        // už uložený obrázok tohto používateľa
  | { kind: 'upload'; field: string }     // súbor v tom istom multipart formulári
  | { kind: 'remote'; url: string };      // photoUrl z importu, stiahne Worker
/** Recept na webe: core Recipe a navyše druh porcie (mobilná aplikácia ho nemá). */
export type WebRecipe = Recipe & { servingsUnit: ServingsUnit | null };
export type RecipePayload = Omit<RecipeInput, 'photo' | 'sourceImages'> & {
  servingsUnit: ServingsUnit | null;
  photo: ImagePayload | null; sourceImages: ImagePayload[];
};
// Recipe z core: photo = id obrázka | null, sourceImages = id[]. Obrázok: GET /api/images/:id
export type ApiErrorCode =
  | 'unauthorized' | 'forbidden' | 'not_found' | 'bad_request' | 'email_taken'
  | 'invalid_credentials' | 'too_many_attempts' | 'weak_password' | 'invalid_token'
  | 'cannot_change_self' | 'cannot_change_admin' | 'invalid_transition' | 'image_too_large' | 'internal' | ExtractErrorCode;
