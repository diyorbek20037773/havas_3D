import { translate, type Lang } from '../i18n';

/** 14990 -> "14 990 so'm" (uz) / "14 990 сум" (ru). */
export function formatPrice(value: number, lang: Lang): string {
  const grouped = Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped} ${translate(lang, 'currency')}`;
}

/** "2027-01-15" -> "15.01.2027" */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}.${m}.${y}` : iso;
}
