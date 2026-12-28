/**
 * The categories of joint groups, and how they stand beside my own tags.
 *
 * My tags are private. A joint group has categories of its own, the same for everyone in it, and a payment for the
 * group can have one. In memory they stand among my tags, so that every list, report and symbol knows them. For what I
 * have not tagged myself, the group's category counts as my tag: as my own one of the same name, if I have it.
 * @module
 */
import { groupCost, isIncome, jointIn, jointOf, type JointGroup } from './joint';
import type { Category, Data, Group, ID, Tag, Tx } from './types';

const plain = (name: string) => name.trim().toLowerCase();
const NONE: ID[] = [];
/** My tags with the categories of my joint groups among them. The same list if there are none. */
export function withCategories(tags: Tag[], groups: Group[]): Tag[] {
  const theirs = [...jointOf(groups).values()].flatMap(g =>
    (g.joint.categories ?? []).map((c): Tag => ({ ...c, groupId: g.id })),
  );
  return theirs.length ? [...tags, ...theirs] : tags;
}
interface Same {
  /** The first category with each category's name. */
  theirs: Map<ID, ID>;
  /** The same, but my own tag of that name where there is one. */
  mine: Map<ID, ID>;
}
const known = new WeakMap<Tag[], Same>();
/** Which tags count as one. Worked out once for each list, as every transaction asks for it. */
function sameTags(tags: Tag[]): Same {
  let s = known.get(tags);
  if (!s) {
    s = { theirs: new Map(), mine: new Map() };
    for (const c of tags)
      if (c.groupId) {
        const alike = tags.filter(t => plain(t.name) === plain(c.name)),
          own = alike.filter(t => !t.groupId),
          first = alike.find(t => t.groupId)!.id;
        s.theirs.set(c.id, first);
        // "Insurance" could be my "Car / Insurance" or my "Home / Insurance", and then it is neither.
        s.mine.set(c.id, (own.find(t => !t.parentId) ?? (own.length === 1 ? own[0] : undefined))?.id ?? first);
      }
    known.set(tags, s);
  }
  return s;
}
/** The tag that stands for all of the same name, where the group's categories are looked at by themselves. */
export const firstOf = (tags: Tag[], id: ID): ID => sameTags(tags).theirs.get(id) ?? id;
/** Tags to choose from, each name of a category once: without those that count as another one. */
export const distinct = (tags: Tag[]): Tag[] => tags.filter(t => !t.groupId || sameTags(tags).mine.get(t.id) === t.id);
/**
 * What a transaction is for: my own tags, or the category of a joint group in it if I gave none. Looked at as the whole
 * group, only its categories count: those are the same for everyone.
 */
export function tagsOf(
  t: Pick<Tx, 'tags' | 'tagSplits' | 'shared'>,
  d: Pick<Data, 'tags'> & Partial<Pick<Data, 'scope'>>,
): ID[] {
  const whole = d.scope?.who === 'group';
  if (!whole) {
    if (t.tagSplits?.length) return t.tagSplits.map(x => x.tagId);
    if (t.tags.length) return t.tags;
  }
  const said = t.shared?.categories;
  if (!said) return NONE;
  const as = sameTags(d.tags)[whole ? 'theirs' : 'mine'];
  return Object.entries(said).flatMap(([g, id]) =>
    as.has(id) && (!whole || (d.scope!.groups?.includes(g) ?? true)) ? [as.get(id)!] : [],
  );
}
/** Whether a transaction has one of these tags, or one of these categories of a joint group. */
export const hasTag = (t: Tx, ids: Set<ID>, d: Pick<Data, 'tags' | 'scope'>): boolean =>
  tagsOf(t, d).some(x => ids.has(x)) ||
  Object.values(t.shared?.categories ?? {}).some(x => ids.has(x) || ids.has(firstOf(d.tags, x)));

/** The categories of a joint group in alphabetical order. */
export const categoriesOf = (g: JointGroup): Category[] =>
  [...(g.joint.categories ?? [])].sort((a, b) => a.name.localeCompare(b.name));
/** The category a joint group has given a transaction, if it still exists. */
export const categoryIn = (t: Pick<Tx, 'shared'>, g: JointGroup): Category | undefined =>
  g.joint.categories?.find(c => c.id === t.shared?.categories?.[g.id]);
/** The group's category with the name of one of my tags, for what I tag as I always do. */
export function categoryLike(tags: ID[], g: JointGroup, all: Tag[]): ID | undefined {
  const names = tags.flatMap(id => all.filter(t => t.id === id && !t.groupId).map(t => plain(t.name)));
  return names.length ? g.joint.categories?.find(c => names.includes(plain(c.name)))?.id : undefined;
}
/** The joint groups that a payment, an income or a refund counts for, and that can say what it was for. */
export const countsFor = (t: Tx, groups: Group[]): JointGroup[] =>
  t.type === 'transfer' ? [] : jointIn(t, groups).filter(g => isIncome(t) || groupCost(t, g).all !== 0);
