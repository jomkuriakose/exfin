/**
 * The symbols of tags. A tag has the one that was chosen for it, else one that fits its name, else its parent's.
 * They are private like the tags themselves: friends never see them. Those of a joint group's categories are the group's.
 * @module
 */
import type { ID, Tag } from './types';

/** Symbols and the words they fit. The first that fits is used, so narrower words come first. */
const FITS: [icon: string, words: string][] = [
  ['🧾', 'tax taxes gst vat bill bills receipt invoice'],
  ['🛒', 'grocery groceries supermarket kirana provisions'],
  ['☕', 'coffee cafe tea chai'],
  ['🍽️', 'restaurant restaurants dining dinner lunch eating brunch swiggy zomato takeaway'],
  ['🥐', 'breakfast bakery'],
  ['🍿', 'snack snacks'],
  ['🍻', 'bar pub drinks alcohol beer wine'],
  ['🍲', 'food meal meals'],
  ['⛽', 'petrol fuel diesel gas'],
  ['🚕', 'taxi cab uber ola auto rickshaw'],
  ['🚆', 'train metro railway'],
  ['🚌', 'bus transport commute transit'],
  ['🅿️', 'parking toll fastag'],
  ['🏍️', 'bike motorcycle scooter'],
  ['🚲', 'cycle bicycle cycling'],
  ['🚗', 'car vehicle driving'],
  ['✈️', 'travel trip trips flight flights holiday holidays vacation tour'],
  ['🏨', 'hotel hotels stay lodging hostel airbnb'],
  ['🏠', 'rent home house housing mortgage maintenance'],
  ['🛋️', 'furniture decor household'],
  ['🧹', 'cleaning maid laundry'],
  ['🔧', 'repair repairs service tools'],
  ['💡', 'electricity power utilities utility light'],
  ['💧', 'water'],
  ['🌐', 'internet wifi broadband'],
  ['📱', 'phone mobile recharge telephone'],
  ['📺', 'tv netflix streaming subscription subscriptions'],
  ['🎬', 'movie movies cinema film films'],
  ['🎮', 'game games gaming'],
  ['🎵', 'music concert concerts spotify'],
  ['🎉', 'fun party entertainment leisure festival festivals'],
  ['🎁', 'gift gifts present presents'],
  ['👕', 'clothes clothing fashion shoes'],
  ['💇', 'hair haircut salon beauty cosmetics grooming'],
  ['🛍️', 'shopping amazon flipkart'],
  ['💻', 'computer laptop electronics software gadgets'],
  ['💊', 'medicine medicines pharmacy medical'],
  ['🏥', 'health hospital healthcare'],
  ['🩺', 'doctor dentist checkup'],
  ['🏋️', 'gym fitness'],
  ['⚽', 'sport sports football cricket'],
  ['📚', 'book books'],
  ['🎓', 'education school college tuition course courses fees study'],
  ['👶', 'baby kids kid children child childcare'],
  ['🐾', 'pet pets dog cat vet'],
  ['👪', 'family parents'],
  ['🌱', 'garden plants gardening'],
  ['🛡️', 'insurance lic premium'],
  ['🤝', 'charity donation donations'],
  ['💼', 'work office business'],
  ['💰', 'salary income wages pay bonus'],
  ['💻', 'freelance'],
  ['📈', 'investment investments invest dividend dividends stocks shares sip'],
  ['🏦', 'bank interest loan emi savings'],
  ['💳', 'card credit fee charges'],
  ['↩️', 'refund refunds cashback'],
];
/** Symbols offered for choosing: every one above, and some more. */
export const TAG_ICONS: readonly string[] = [
  ...new Set([
    ...FITS.map(f => f[0]),
    ...'🍎 🍕 🍰 🥛 🚢 🛵 🏖️ ⛺ 🔑 🪴 📦 ✂️ 📷 🎨 🎸 🎂 💍 🧸 💌 🙏 ⭐ ❤️ 🔥 📌 🔔 ❓'.split(' '),
  ]),
];
const BY_WORD = new Map(FITS.flatMap(([icon, words]) => words.split(' ').map(w => [w, icon] as const)).reverse());

/** A symbol that fits a name, or nothing. Words later in the name say more: "Car insurance" is insurance. */
export const iconFor = (name: string): string =>
  name
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .reverse()
    .map(w => BY_WORD.get(w))
    .find(Boolean) ?? '';
/** The symbol of a tag, or nothing. An empty choice means that it has none. */
export function tagIcon(tags: Tag[], id: ID | null | undefined): string {
  for (let t = tags.find(x => x.id === id), n = 0; t && n < 10; t = tags.find(x => x.id === t!.parentId), n++) {
    const icon = t.icon ?? iconFor(t.name);
    if (icon || t.icon === '') return icon;
  }
  return '';
}
/** What is left of a typed symbol: the first character as a person sees it, if it is no letter or digit. */
export function firstSymbol(s: string): string {
  const one = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s.trim())[Symbol.iterator]().next()
    .value?.segment;
  return one && !/^[\0-\x7f\p{L}\p{N}\p{P}\p{C}]/u.test(one) && one.length <= 32 ? one : '';
}
