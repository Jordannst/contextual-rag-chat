import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCsv } from './csv.ts';

test('reads quotes, line breaks in cells, CRLF and other delimiters', () => {
  assert.deepEqual(parseCsv('month,revenue\nJuly,120\n'), [['month', 'revenue'], ['July', '120']]);
  assert.deepEqual(parseCsv('\uFEFFname;note\r\n"A; B";"said ""hi""\nthere"\r\n'), [['name', 'note'], ['A; B', 'said "hi"\nthere']]);
  assert.deepEqual(parseCsv('a,b\n,2'), [['a', 'b'], ['', '2']]);
  assert.deepEqual(parseCsv(''), []);
});
