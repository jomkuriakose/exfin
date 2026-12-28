/**
 * My tags, and the categories of my joint groups.
 * @module
 */
import { useMemo, useState } from 'react';
import { type ID, type Tag } from '../lib/types';
import { categoriesOf } from '../lib/categories';
import { jointOf } from '../lib/joint';
import { subtree, tagPath } from '../lib/ledger';
import { Card, Confirm, Empty, fail, Field, go, Page, Sheet, TagMark, useData } from '../ui/common';
import { put, uid } from '../data/store';
import { deleteCategory, deleteTag, normalCategory, saveCategory } from '../data/actions';
import { firstSymbol, tagIcon, TAG_ICONS } from '../lib/tagicons';

/** The Tags page. */
export function Tags() {
  const d = useData(),
    [form, setForm] = useState<{ t?: Tag; group?: ID } | null>(null),
    own = d.tags.filter(t => !t.groupId),
    count = useMemo(() => {
      const c: Record<ID, number> = {};
      for (const t of d.transactions)
        for (const id of new Set([
          ...t.tags,
          ...(t.tagSplits ?? []).map(x => x.tagId),
          ...Object.values(t.shared?.categories ?? {}),
        ]))
          c[id] = (c[id] ?? 0) + 1;
      return c;
    }, [d]);
  const line = (t: Pick<Tag, 'id' | 'name'>, open: { t: Tag; group?: ID }, depth = 0) => (
    <li key={t.id}>
      <button style={{ paddingLeft: depth * 22 }} onClick={() => setForm(open)}>
        <span>
          <TagMark id={t.id} />
          {t.name}
        </span>
        <small>{count[t.id] ?? 0}</small>
      </button>
    </li>
  );
  const tree = (parent?: ID, depth = 0): React.ReactNode[] =>
    depth > 9
      ? []
      : own.filter(t => t.parentId === parent).flatMap(t => [line(t, { t }, depth), ...tree(t.id, depth + 1)]);
  return (
    <Page
      title="Tags"
      actions={
        <button className="primary" onClick={() => setForm({})}>
          Add tag
        </button>
      }
    >
      {own.length ? (
        <Card>
          <ul className="rows">{tree()}</ul>
        </Card>
      ) : (
        <Empty text="Tags are your categories. Nest them as deep as you like, such as Food / Lunch." />
      )}
      {[...jointOf(d.groups).values()]
        .filter(g => !g.archived)
        .map(g => {
          const list = categoriesOf(g),
            add = () => setForm({ group: g.id });
          return (
            <Card
              key={g.id}
              title={`Categories of ${g.name}`}
              aside={
                list.length > 0 && (
                  <button className="link" onClick={add}>
                    Add category
                  </button>
                )
              }
            >
              {list.length ? (
                <>
                  <ul className="rows">{list.map(c => line(c, { t: c, group: g.id }))}</ul>
                  <small>Everyone in {g.name} sees and changes these. Your own tags stay private.</small>
                </>
              ) : (
                <Empty
                  text={`What ${g.name} spends on, such as groceries or school. Everyone in the group uses the same ones, and the group’s budgets follow them.`}
                  action={<button onClick={add}>Add category</button>}
                />
              )}
            </Card>
          );
        })}
      {form && <TagForm {...form} onClose={() => setForm(null)} />}
    </Page>
  );
}
/** Adds or changes a tag of mine, or with `group` a category of that joint group. */
function TagForm({ t, group, onClose }: { t?: Tag; group?: ID; onClose: () => void }) {
  const [newId] = useState(uid);
  const d = useData(),
    word = group ? 'category' : 'tag',
    of = group && jointOf(d.groups).get(group)?.name,
    [name, setName] = useState(t?.name ?? ''),
    [parentId, setParent] = useState(t?.parentId ?? ''),
    [icon, setIcon] = useState(t?.icon),
    [del, setDel] = useState(false),
    own = t ? subtree(d.tags, t.id) : new Set<ID>();
  const clash = d.tags.some(
    x =>
      x.id !== t?.id &&
      x.groupId === group &&
      (x.parentId ?? '') === parentId &&
      x.name.toLowerCase() === name.trim().toLowerCase(),
  );
  if (del)
    return (
      <Confirm
        title={`Delete ${t!.name}?`}
        text={
          group
            ? `It is deleted for everyone in ${of}, with any budget for it. Payments that have it stay, without a category.`
            : 'It is removed from transactions, rules and repeating items, and any budget for it is deleted. Its sub-tags move up a level.'
        }
        label={`Delete ${word}`}
        onClose={onClose}
        onYes={() => (group ? deleteCategory(group, t!.id) : deleteTag(t!.id))}
      />
    );
  return (
    <Sheet title={`${t ? 'Edit' : 'Add'} ${word}`} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!name.trim() || clash) return;
          try {
            const id = t?.id ?? newId;
            if (group) await saveCategory(group, { id, name: normalCategory(name), icon });
            else
              await put('tags', {
                id,
                name: name.trim().replace(/\//g, '-'),
                parentId: parentId || undefined,
                icon,
              });
            onClose();
          } catch (x) {
            fail(x);
          }
        }}
      >
        <Field
          label="Name"
          error={clash ? `That ${word} already exists here.` : undefined}
          hint={group && `Everyone in ${of} sees it.`}
        >
          <input data-focus required value={name} onChange={e => setName(e.target.value)} />
        </Field>
        {!group && (
          <Field label="Inside">
            <select value={parentId} onChange={e => setParent(e.target.value)}>
              <option value="">Top level</option>
              {d.tags
                .filter(x => !x.groupId && !own.has(x.id))
                .map(x => (
                  <option key={x.id} value={x.id}>
                    {tagPath(d.tags, x.id)}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <SymbolField
          value={icon}
          fits={tagIcon([...d.tags, { id: '?', name, parentId: parentId || undefined }], '?')}
          onChange={setIcon}
        />
        <div className="actions">
          <button className="primary" disabled={clash}>
            {t ? 'Save' : 'Add'} {word}
          </button>
          {t && (
            <>
              <button type="button" onClick={() => go(`transactions?tag=${t.id}`)}>
                View transactions
              </button>
              <button type="button" className="danger" onClick={() => setDel(true)}>
                Delete
              </button>
            </>
          )}
        </div>
      </form>
    </Sheet>
  );
}
/**
 * Chooses the symbol of a tag.
 * @param value undefined: the one that fits the name; empty: none
 */
function SymbolField({
  value,
  fits,
  onChange,
}: {
  value?: string;
  fits: string;
  onChange: (icon: string | undefined) => void;
}) {
  const own = !!value && !TAG_ICONS.includes(value);
  return (
    <fieldset className="symbols">
      <legend>Symbol</legend>
      <div className="row wrap">
        <button
          type="button"
          className={value === undefined ? 'chip on' : 'chip'}
          aria-pressed={value === undefined}
          onClick={() => onChange(undefined)}
        >
          {fits && <span aria-hidden="true">{fits} </span>}By its name
        </button>
        <button
          type="button"
          className={value === '' ? 'chip on' : 'chip'}
          aria-pressed={value === ''}
          onClick={() => onChange('')}
        >
          None
        </button>
      </div>
      <div className="symbol-grid">
        {TAG_ICONS.map(s => (
          <button
            type="button"
            key={s}
            aria-label={`Symbol ${s}`}
            aria-pressed={value === s}
            onClick={() => onChange(s)}
          >
            {s}
          </button>
        ))}
      </div>
      <Field label="Or any other" hint="Type or paste an emoji from your keyboard.">
        <input
          value={own ? value : ''}
          autoComplete="off"
          onChange={e => onChange(firstSymbol(e.target.value) || undefined)}
        />
      </Field>
    </fieldset>
  );
}
