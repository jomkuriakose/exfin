/**
 * Tags.
 * @module
 */
import { useMemo, useState } from 'react';
import { type ID, type Tag } from '../lib/types';
import { subtree, tagPath } from '../lib/ledger';
import { Card, Confirm, Empty, fail, Field, go, Page, Sheet, TagMark, useData } from '../ui/common';
import { put, uid } from '../data/store';
import { deleteTag } from '../data/actions';
import { firstSymbol, tagIcon, TAG_ICONS } from '../lib/tagicons';

/** The Tags page. */
export function Tags() {
  const d = useData(),
    [form, setForm] = useState<Tag | 'new' | null>(null),
    count = useMemo(() => {
      const c: Record<ID, number> = {};
      for (const t of d.transactions)
        for (const id of new Set([...t.tags, ...(t.tagSplits ?? []).map(x => x.tagId)])) c[id] = (c[id] ?? 0) + 1;
      return c;
    }, [d]);
  const tree = (parent?: ID, depth = 0): React.ReactNode[] =>
    depth > 9
      ? []
      : d.tags
          .filter(t => t.parentId === parent)
          .flatMap(t => [
            <li key={t.id}>
              <button style={{ paddingLeft: depth * 22 }} onClick={() => setForm(t)}>
                <span>
                  <TagMark id={t.id} />
                  {t.name}
                </span>
                <small>{count[t.id] ?? 0}</small>
              </button>
            </li>,
            ...tree(t.id, depth + 1),
          ]);
  return (
    <Page
      title="Tags"
      actions={
        <button className="primary" onClick={() => setForm('new')}>
          Add tag
        </button>
      }
    >
      {d.tags.length ? (
        <Card>
          <ul className="rows">{tree()}</ul>
        </Card>
      ) : (
        <Empty text="Tags are your categories. Nest them as deep as you like, such as Food / Lunch." />
      )}
      {form && <TagForm t={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </Page>
  );
}
function TagForm({ t, onClose }: { t?: Tag; onClose: () => void }) {
  const [newId] = useState(uid);
  const d = useData(),
    [name, setName] = useState(t?.name ?? ''),
    [parentId, setParent] = useState(t?.parentId ?? ''),
    [icon, setIcon] = useState(t?.icon),
    [del, setDel] = useState(false),
    own = t ? subtree(d.tags, t.id) : new Set<ID>();
  const clash = d.tags.some(
    x => x.id !== t?.id && (x.parentId ?? '') === parentId && x.name.toLowerCase() === name.trim().toLowerCase(),
  );
  if (del)
    return (
      <Confirm
        title={`Delete ${t!.name}?`}
        text="It is removed from transactions, rules and repeating items, and any budget for it is deleted. Its sub-tags move up a level."
        label="Delete tag"
        onClose={onClose}
        onYes={() => deleteTag(t!.id)}
      />
    );
  return (
    <Sheet title={t ? 'Edit tag' : 'Add tag'} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!name.trim() || clash) return;
          try {
            await put('tags', {
              id: t?.id ?? newId,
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
        <Field label="Name" error={clash ? 'That tag already exists here.' : undefined}>
          <input data-focus required value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <Field label="Inside">
          <select value={parentId} onChange={e => setParent(e.target.value)}>
            <option value="">Top level</option>
            {d.tags
              .filter(x => !own.has(x.id))
              .map(x => (
                <option key={x.id} value={x.id}>
                  {tagPath(d.tags, x.id)}
                </option>
              ))}
          </select>
        </Field>
        <SymbolField
          value={icon}
          fits={tagIcon([...d.tags, { id: '?', name, parentId: parentId || undefined }], '?')}
          onChange={setIcon}
        />
        <div className="actions">
          <button className="primary" disabled={clash}>
            {t ? 'Save tag' : 'Add tag'}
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
