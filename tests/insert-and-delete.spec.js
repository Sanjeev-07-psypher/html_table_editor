const path = require('path');
const { test, expect } = require('@playwright/test');

const appPath = `file://${path.resolve(__dirname, '..', 'index.html')}`;
const cell = (page, row, col) => page.getByTestId(`cell-${row}-${col}`);
const content = (page, row, col) => cell(page, row, col).locator('.cell-content');

const fill = async (page, rows) => {
  for (const [row, values] of rows.entries()) {
    for (const [col, value] of values.entries()) {
      if (!value) continue;
      await cell(page, row, col).click();
      await page.keyboard.type(value);
      await page.keyboard.press('Enter');
    }
  }
};
const expectCells = async (page, rows) => {
  for (const [row, values] of rows.entries()) {
    for (const [col, value] of values.entries()) await expect(content(page, row, col)).toHaveText(value);
  }
};
const menu = async (page, at, item) => {
  await cell(page, ...at).click({ button: 'right' });
  await page.locator('#contextMenu').getByText(item, { exact: true }).click();
  await expect(page.locator('#contextMenu')).toBeHidden();
};

test.beforeEach(async ({ page }) => {
  await page.goto(appPath);
  await expect(cell(page, 0, 0)).toBeVisible();
  await fill(page, [['Pen', '10'], ['Book', '20'], ['Bag', '30'], ['', '=SUM(B1:B3)']]);
});

test('rows are inserted and deleted from the menu and the total follows', async ({ page }) => {
  await menu(page, [1, 0], 'Insert Row Above');
  await expectCells(page, [['Pen', '10'], ['', ''], ['Book', '20'], ['Bag', '30'], ['', '60']]);
  await cell(page, 4, 1).click();
  await expect(page.locator('#formulaInput')).toHaveValue('=SUM(B1:B4)');

  await cell(page, 1, 0).click();
  await cell(page, 2, 0).click({ modifiers: ['Shift'] });
  await menu(page, [2, 0], 'Delete Row');
  await expectCells(page, [['Pen', '10'], ['Bag', '30'], ['', '40'], ['', '']]);

  await page.keyboard.press('Control+z');
  await expectCells(page, [['Pen', '10'], ['', ''], ['Book', '20'], ['Bag', '30'], ['', '60']]);
});

test('columns are inserted and deleted with the Home buttons', async ({ page }) => {
  await page.locator('.ribbon-tab[data-tab="home"]').click();
  await cell(page, 0, 1).click();
  await page.locator('#tab-home').getByRole('button', { name: 'Col Left' }).click();
  await expectCells(page, [['Pen', '', '10'], ['Book', '', '20'], ['Bag', '', '30'], ['', '', '60']]);
  await cell(page, 0, 0).click();
  await page.locator('#tab-home').getByRole('button', { name: 'Del Col' }).click();
  await expectCells(page, [['', '10'], ['', '20'], ['', '30'], ['', '60']]);
});

test('single cells move the cells beside or below them only', async ({ page }) => {
  await menu(page, [1, 0], 'Insert Cells, Shift Down');
  await expectCells(page, [['Pen', '10'], ['', '20'], ['Book', '30'], ['Bag', '60']]);
  await menu(page, [1, 0], 'Delete Cells, Shift Up');
  await expectCells(page, [['Pen', '10'], ['Book', '20'], ['Bag', '30'], ['', '60']]);
  await menu(page, [0, 0], 'Insert Cells, Shift Right');
  await expectCells(page, [['', 'Pen', '10'], ['Book', '20', ''], ['Bag', '30', '']]);
  await menu(page, [0, 0], 'Delete Cells, Shift Left');
  await expectCells(page, [['Pen', '10', ''], ['Book', '20', ''], ['', '']].slice(0, 2));
});

test('data at the end of the sheet is never pushed off', async ({ page }) => {
  await cell(page, 99, 0).click();
  await page.keyboard.type('last');
  await page.keyboard.press('Enter');
  await menu(page, [0, 0], 'Insert Row Above');
  await expect(content(page, 0, 0)).toHaveText('Pen');
  await expect(content(page, 99, 0)).toHaveText('last');
});

test('formulas, merged cells, rules and charts follow the change', async ({ page }) => {
  const result = await page.evaluate(() => {
    const make = () => {
      const cells = Array.from({ length: 12 }, () => Array.from({ length: 6 }, () => ({ value: '', raw: '', style: {}, format: 'general' })));
      const put = (row, col, raw) => { cells[row][col].raw = raw; };
      put(0, 5, '=$A$3+A3&"A3"+SUM(B2:B5)');
      return {
        cells, rowHeights: Array(12).fill(24), colWidths: Array(6).fill(90), filters: [2],
        merges: [{ s: { r: 4, c: 0 }, e: { r: 4, c: 2 } }], validationRules: { '3,1': { criteria: 'int' } },
        condFormatting: [{ rangeStr: 'A3:A3' }], charts: [{ rangeStr: 'A1:B6' }],
      };
    };
    const run = (change) => {
      const sheet = make();
      const message = SheetLayout.change(sheet, change);
      const formula = sheet.cells.flat().map(cell => cell.raw).find(Boolean);
      return { message, formula, merges: JSON.stringify(sheet.merges), rules: Object.keys(sheet.validationRules), marks: sheet.condFormatting.map(i => i.rangeStr), chart: sheet.charts[0].rangeStr, filters: sheet.filters, size: [sheet.cells.length, sheet.cells[0].length, sheet.rowHeights.length, sheet.colWidths.length] };
    };
    return {
      insertRow: run({ axis: 'row', at: 2, count: 1 }),
      deleteRow: run({ axis: 'row', at: 2, count: 1, remove: true }),
      deleteCol: run({ axis: 'col', at: 1, count: 1, remove: true }),
      acrossMerge: run({ axis: 'row', at: 1, count: 1, from: 1, to: 1 }),
    };
  });

  const size = [12, 6, 12, 6];
  expect(result.insertRow).toEqual({ message: null, formula: '=$A$4+A4&"A3"+SUM(B2:B6)', merges: '[{"s":{"r":5,"c":0},"e":{"r":5,"c":2}}]', rules: ['4,1'], marks: ['A4:A4'], chart: 'A1:B7', filters: [2], size });
  expect(result.deleteRow).toEqual({ message: null, formula: '=#REF!+#REF!&"A3"+SUM(B2:B4)', merges: '[{"s":{"r":3,"c":0},"e":{"r":3,"c":2}}]', rules: ['2,1'], marks: [], chart: 'A1:B5', filters: [2], size });
  expect(result.deleteCol).toEqual({ message: null, formula: '=$A$3+A3&"A3"+SUM(#REF!)', merges: '[{"s":{"r":4,"c":0},"e":{"r":4,"c":1}}]', rules: [], marks: ['A3:A3'], chart: 'A1:A6', filters: [1], size });
  expect(result.acrossMerge.message).toBe('Split the merged cells first.');
  expect(result.acrossMerge.formula).toBe('=$A$3+A3&"A3"+SUM(B2:B5)');
});
