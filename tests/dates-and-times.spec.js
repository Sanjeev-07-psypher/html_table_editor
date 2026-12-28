const path = require('path');
const { test, expect } = require('@playwright/test');

const appPath = `file://${path.resolve(__dirname, '..', 'index.html')}`;
const cell = (page, row, col) => page.getByTestId(`cell-${row}-${col}`);
const content = (page, row, col) => cell(page, row, col).locator('.cell-content');

const enter = async (page, row, col, text) => {
  await cell(page, row, col).click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};
const setFormat = async (page, row, col, format) => {
  await cell(page, row, col).click();
  await page.locator('.ribbon-tab[data-tab="home"]').click();
  await page.locator('#numberFormatSelect').selectOption('general');
  await page.locator('#numberFormatSelect').selectOption(format);
};
const drag = async (page, from, to) => {
  await cell(page, ...from).click();
  const handle = await page.locator('#autofillHandle').boundingBox();
  const target = await cell(page, ...to).boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 10, target.y + 10, { steps: 5 });
  await page.mouse.up();
};

test.beforeEach(async ({ page }) => {
  await page.goto(appPath);
  await expect(cell(page, 0, 0)).toBeVisible();
});

test('typed dates and times are recognised and other text is kept whole', async ({ page }) => {
  const typed = [
    ['12:23:51', '12:23:51'], ['14:30', '14:30:00'], ['8 AM', '8:00 AM'], ['2026-12-28', '28/12/2026'],
    ['5/1/2027', '05/01/2027'], ['28 Dec 2026', '28/12/2026'], ['7th class', '7th class'], ['31/02/2026', '31/02/2026'],
    ['1/2', '1/2'], ['1,250', '1250'], ['50%', '50.0%'],
  ];
  for (const [row, [text]] of typed.entries()) await enter(page, row, 0, text);
  for (const [row, [, shown]] of typed.entries()) await expect(content(page, row, 0)).toHaveText(shown);

  // Opening the cell shows what was typed
  await cell(page, 0, 0).dblclick();
  await expect(page.locator('.cell-input')).toHaveValue('12:23:51');
});

test('the elapsed time project works', async ({ page }) => {
  await enter(page, 1, 0, '8 AM');
  await enter(page, 1, 1, '=A2+TIME(2,30,0)');
  await enter(page, 1, 2, '=B2-A2');
  await enter(page, 2, 0, '28/12/2026');
  await enter(page, 2, 1, '=A3+7');
  await enter(page, 2, 2, '=B3-A3');

  await expect(content(page, 1, 1)).toHaveText('10:30 AM');
  await expect(content(page, 1, 2)).toHaveText('02:30:00');
  await expect(content(page, 2, 1)).toHaveText('04/01/2027');
  await expect(content(page, 2, 2)).toHaveText('7');
});

test('date and time formats can be chosen for a cell', async ({ page }) => {
  await enter(page, 0, 0, '46384.5');
  for (const [format, shown] of [['date', '28/12/2026'], ['time', '12:00:00'], ['time12', '12:00 PM'], ['datetime', '28/12/2026 12:00:00'], ['general', '46384.5']]) {
    await setFormat(page, 0, 0, format);
    await expect(content(page, 0, 0)).toHaveText(shown);
  }
});

test('a plain hour typed into a time cell is that hour', async ({ page }) => {
  await setFormat(page, 0, 0, 'time12');
  await enter(page, 0, 0, '8');
  await enter(page, 0, 1, '=A1+TIME(2,30,0)');
  await expect(content(page, 0, 0)).toHaveText('8:00 AM');
  await expect(content(page, 0, 1)).toHaveText('10:30 AM');
});

test('the fill handle continues dates and times and copies text', async ({ page }) => {
  await enter(page, 0, 0, '30/12/2026');
  await enter(page, 0, 1, '9:00 AM');
  await enter(page, 0, 2, '7th class');
  for (const col of [0, 1, 2]) await drag(page, [0, col], [2, col]);

  await expect(content(page, 2, 0)).toHaveText('01/01/2027');
  await expect(content(page, 2, 1)).toHaveText('11:00 AM');
  await expect(content(page, 2, 2)).toHaveText('7th class');
});

test('date and time functions', async ({ page }) => {
  const results = await page.evaluate(() => {
    const cells = [[CellValues.parse('28/12/2026').value, 'date'], [CellValues.parse('8 AM').value, 'time12'], [3, 'general']];
    const sheet = {
      rows: 50, cols: 26,
      getValue: (row, col) => (row === 0 && cells[col] ? cells[col][0] : ''),
      getFormat: (row, col) => (row === 0 && cells[col] ? cells[col][1] : 'general'),
    };
    return Object.fromEntries([
      'YEAR(A1)', 'MONTH(A1)', 'DAY(A1)', 'HOUR(B1)', 'MINUTE(TIME(2,30,15))', 'SECOND(TIME(2,30,15))', 'DATE(2026,12,28)', 'DATE(2026,14,1)', 'TODAY()',
      'A1+B1', 'A1-A1', 'A1-C1', 'B1+TIME(1,0,0)*C1', 'B1*2', 'MAX(A1,A1)', 'IF(C1>1,A1,"")', 'A1&""', 'A1>C1', 'DATE("x",1,1)', 'DATE(2026,1)',
    ].map((formula) => {
      const value = FormulaEngine.evaluate(formula, sheet);
      const format = FormulaEngine.formatOf(formula, sheet);
      return [formula, formula === 'TODAY()' ? [CellValues.show(value, 'date') === new Date().toLocaleDateString('en-GB'), format] : [format ? CellValues.show(value, format) : value, format]];
    }));
  });

  expect(results).toEqual({
    'YEAR(A1)': [2026, null], 'MONTH(A1)': [12, null], 'DAY(A1)': [28, null], 'HOUR(B1)': [8, null], 'MINUTE(TIME(2,30,15))': [30, null], 'SECOND(TIME(2,30,15))': [15, null],
    'DATE(2026,12,28)': ['28/12/2026', 'date'], 'DATE(2026,14,1)': ['01/02/2027', 'date'], 'TODAY()': [true, 'date'],
    'A1+B1': ['28/12/2026 08:00:00', 'datetime'], 'A1-A1': [0, null], 'A1-C1': ['25/12/2026', 'date'], 'B1+TIME(1,0,0)*C1': ['11:00 AM', 'time12'], 'B1*2': [0.666666666666667, null],
    'MAX(A1,A1)': ['28/12/2026', 'date'], 'IF(C1>1,A1,"")': ['28/12/2026', 'date'], 'A1&""': ['46384', null], 'A1>C1': ['TRUE', null], 'DATE("x",1,1)': [null, 'date'], 'DATE(2026,1)': [null, 'date'],
  });
});

test('dates and times survive saving to Excel and opening again', async ({ page }) => {
  await enter(page, 0, 0, '28/12/2026');
  await enter(page, 0, 1, '8:30 AM');
  await enter(page, 0, 2, '12:23:51');
  await enter(page, 1, 0, '=A1+1');
  const downloading = page.waitForEvent('download');
  await page.evaluate(() => saveSpreadsheetToXLSX());
  const file = await (await downloading).path();

  await page.reload();
  await page.locator('#menuLoadXLSXInput').setInputFiles({ name: 'saved.xlsx', mimeType: 'application/octet-stream', buffer: require('fs').readFileSync(file) });
  await expect(content(page, 0, 0)).toHaveText('28/12/2026');
  await expect(content(page, 0, 1)).toHaveText('8:30 AM');
  await expect(content(page, 0, 2)).toHaveText('12:23:51');
  await expect(content(page, 1, 0)).toHaveText('29/12/2026');
});
