import assert from 'node:assert/strict';
import test from 'node:test';
import { ITEM_COLUMN } from '../src/table/display-state.ts';
import { editColumnState, includesSourceLine, parseTable } from '../src/table/parse-table.ts';

const note = [
  '# Trail gear',
  '',
  '> [!vt-TrailGear]',
  '> - ItemHeaderIdentification: easy',
  '>   - HeaderLevel: 2',
  '> - ColumnIdentification: level-glob',
  '>   - 3:Notes',
  '>   - 4:Packing*',
  '',
  '## Daypack',
  '### Dry conditions',
  '#### Packing weight',
  '**400 g**',
  '#### Price',
  '$20',
  '### Wet conditions',
  '#### Packing weight',
  '**450 g**',
  '### Notes',
  'Keep buckles closed.',
  '',
  '## Shelter',
  '### Dry conditions',
  '#### Packing weight',
  '**760 g**',
  '',
].join('\n');

const dryWeight = '["Dry conditions","Packing weight"]';
const wetWeight = '["Wet conditions","Packing weight"]';
const notes = '["Notes"]';

function applyEdit(markdown, edit) {
  return markdown.slice(0, edit.from) + edit.text + markdown.slice(edit.to);
}

test('English callout rules select hierarchical columns and preserve cell Markdown', () => {
  const table = parseTable(note);
  assert.equal(table.title, 'TrailGear');
  assert.deepEqual(
    table.columns.map(({ path }) => path),
    [['Dry conditions', 'Packing weight'], ['Wet conditions', 'Packing weight'], ['Notes']],
  );
  assert.deepEqual(
    table.rows.map(({ heading }) => heading.title),
    ['Daypack', 'Shelter'],
  );

  const [daypack, shelter] = table.rows;
  assert.equal(daypack.cells.get(dryWeight)[0].markdown, '**400 g**');
  assert.equal(daypack.cells.get(wetWeight)[0].markdown, '**450 g**');
  assert.equal(shelter.cells.get(dryWeight)[0].markdown.trim(), '**760 g**');
  assert.equal(shelter.cells.has(wetWeight), false);

  const lines = note.split('\n');
  assert.equal(includesSourceLine(table, lines.indexOf('**400 g**')), true);
  assert.equal(includesSourceLine(table, lines.indexOf('$20')), false);
});

test('column widths, sort priorities and presence filters round-trip in the original callout', () => {
  const source = note.replaceAll('\n', '\r\n');
  const body = source.indexOf('\r\n\r\n## Daypack');
  const widths = new Map([[dryWeight, 160]]);
  const sort = [
    { column: dryWeight, direction: 'ascending' },
    { column: ITEM_COLUMN, direction: 'descending' },
  ];
  const filters = new Map([
    [notes, { type: 'present', enabled: true }],
    [wetWeight, { type: 'empty', enabled: false }],
  ]);

  const save = editColumnState(source, 'TrailGear', widths, sort, filters);
  assert.ok(save);
  assert.equal(save.from, body);
  assert.equal(save.to, body);
  const saved = applyEdit(source, save);
  assert.match(saved, /^> - ColumnState\r?$/m);
  assert.equal(saved.slice(saved.indexOf('\r\n\r\n## Daypack')), source.slice(body));
  assert.deepEqual(parseTable(saved).columnState, { widths, sort, filters });

  const clear = editColumnState(
    saved,
    'TrailGear',
    new Map([[dryWeight, null]]),
    [],
    new Map([
      [notes, null],
      [wetWeight, null],
    ]),
  );
  assert.ok(clear);
  assert.equal(applyEdit(saved, clear), source);
});

test('saving column state rejects a callout whose title has changed', () => {
  assert.throws(
    () => editColumnState(note, 'OldTitle', new Map([[dryWeight, 160]])),
    /source callout has changed/i,
  );
});
