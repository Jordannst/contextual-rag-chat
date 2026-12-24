import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import { remarkTable } from './markdown-table.ts';

const render = (children: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkTable] }, children)).replaceAll('\n', '');

test('renders a pipe table with alignment and formatting in the cells', () => {
  assert.equal(
    render('| Month | Revenue |\n|---|---:|\n| July | **120** |\n| August | `a|b` |'),
    '<table><thead><tr><th> Month </th><th style="text-align:right"> Revenue </th></tr></thead><tbody>' +
      '<tr><td> July </td><td style="text-align:right"> <strong>120</strong> </td></tr>' +
      '<tr><td> August </td><td style="text-align:right"> <code>a|b</code> </td></tr></tbody></table>',
  );
});

test('works without outer pipes, below a line of text and inside a list', () => {
  assert.match(render('Results:\nMonth | Revenue\n--- | ---\nJuly | 120'), /^<p>Results:<\/p><table>.*<td>July <\/td>/);
  assert.match(render('- Q3\n\n  | A | B |\n  |---|---|\n  | 1 | 2 |'), /<li>.*<table>.*<\/li>/);
});

test('leaves ordinary text with pipes alone', () => {
  for (const text of ['Yes | no', 'a | b\nc | d', '| A | B |\n|---|']) assert.doesNotMatch(render(text), /<table>/);
});
