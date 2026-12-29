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
const select = async (page, from, to = from) => {
  await cell(page, ...from).click();
  if (to !== from) await cell(page, ...to).click({ modifiers: ['Shift'] });
};
// What another app would receive or send
const sendPaste = (page, text) => page.evaluate((text) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', text);
  document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
}, text);
const copiedText = (page, type = 'copy') => page.evaluate((type) => {
  const clipboardData = new DataTransfer();
  document.body.dispatchEvent(new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true }));
  return clipboardData.getData('text/plain');
}, type);

test.beforeEach(async ({ page }) => {
  await page.goto(appPath);
  await expect(cell(page, 0, 0)).toBeVisible();
});

test('a copied range is pasted with its formulas following their new place', async ({ page }) => {
  await enter(page, 0, 0, '2');
  await enter(page, 1, 0, '5');
  await enter(page, 0, 1, '=A1*10');
  await select(page, [0, 1]);
  await page.keyboard.press('Control+c');
  await select(page, [1, 1]);
  await page.keyboard.press('Control+v');
  await expect(content(page, 1, 1)).toHaveText('50');
  await expect(content(page, 0, 1)).toHaveText('20');
});

test('cut moves the cells once and undo brings them back', async ({ page }) => {
  await enter(page, 0, 0, 'Pen');
  await enter(page, 1, 0, 'Book');
  await select(page, [0, 0], [1, 0]);
  await page.keyboard.press('Control+x');
  // The new place overlaps the old one
  await select(page, [1, 0]);
  await page.keyboard.press('Control+v');

  await expect(content(page, 0, 0)).toHaveText('');
  await expect(content(page, 1, 0)).toHaveText('Pen');
  await expect(content(page, 2, 0)).toHaveText('Book');

  await page.keyboard.press('Control+z');
  await expect(content(page, 0, 0)).toHaveText('Pen');
  await expect(content(page, 1, 0)).toHaveText('Book');
  await expect(content(page, 2, 0)).toHaveText('');
});

test('the Copy and Paste buttons work', async ({ page, context }) => {
  await enter(page, 0, 0, '7th class');
  await select(page, [0, 0]);
  await page.locator('.ribbon-tab[data-tab="home"]').click();
  await page.locator('#tab-home').getByRole('button', { name: 'Copy' }).click();
  await select(page, [2, 1], [3, 2]);
  await page.locator('#tab-home').getByRole('button', { name: 'Paste' }).click();
  // One copied cell fills the selection
  for (const at of [[2, 1], [2, 2], [3, 1], [3, 2]]) await expect(content(page, ...at)).toHaveText('7th class');
});

test('cells go to and come from other apps as a table', async ({ page }) => {
  await enter(page, 0, 0, 'Name');
  await enter(page, 0, 1, 'Marks');
  await enter(page, 1, 0, 'Asha');
  await enter(page, 1, 1, '=40+5');
  await select(page, [0, 0], [1, 1]);
  expect(await copiedText(page)).toBe('Name\tMarks\nAsha\t45');

  await select(page, [4, 0]);
  await sendPaste(page, 'Ravi\t38\r\n"Line 1\nLine ""2"""\t28/12/2026\r\n');
  await expect(content(page, 4, 0)).toHaveText('Ravi');
  await expect(content(page, 4, 1)).toHaveText('38');
  await expect(content(page, 5, 1)).toHaveText('28/12/2026');
  await cell(page, 5, 0).click();
  await expect(content(page, 5, 0)).toHaveText('Line 1 Line "2"');
  await expect(content(page, 6, 0)).toHaveText('');
});

test('copy and paste inside the formula bar stay in the formula bar', async ({ page }) => {
  await enter(page, 0, 0, 'Total');
  await cell(page, 0, 0).click();
  await page.locator('#formulaInput').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('End');
  await page.keyboard.press('Control+v');
  await expect(page.locator('#formulaInput')).toHaveValue('TotalTotal');
  await expect(content(page, 0, 0)).toHaveText('Total');
});
