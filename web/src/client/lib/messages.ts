import type { ApiErrorCode } from '../../shared/api-types';

export type ImportErrorCode = ApiErrorCode | 'network' | 'image_too_long' | 'too_many_images' | 'image_unreadable';

const GENERIC = 'Recept sa nepodarilo prečítať. Skús to znova alebo ho vyplň ručne.';

export function errorMessage(code: ImportErrorCode): string {
  switch (code) {
    case 'network':
      return 'Nepodarilo sa spojiť so serverom. Skontroluj pripojenie na internet a skús znova.';
    case 'not_a_recipe':
      return 'V tomto obsahu sa nenašiel žiadny recept.';
    case 'url_unreadable':
      return 'Z tohto odkazu sa recept nedá načítať. Skús radšej poslať screenshot.';
    case 'rate_limited':
      return 'Dnes si už načítal veľa receptov. Skús to zajtra alebo recept vyplň ručne.';
    case 'image_too_long':
      return 'Obrázok je príliš dlhý. Rozdeľ ho na viac screenshotov.';
    case 'too_many_images':
      return 'Priveľa obrázkov naraz. Vyber menej screenshotov.';
    case 'image_unreadable':
      return 'Obrázok sa nepodarilo načítať. Skús iný formát (JPG alebo PNG).';
    case 'cannot_change_admin':
      return 'Účet správcu sa nedá meniť ani zmazať.';
    default:
      return GENERIC;
  }
}
