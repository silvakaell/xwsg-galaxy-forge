const { test, expect } = require('@playwright/test');

const pageErrors = new WeakMap();

async function openMenu(page, name) {
  const summary = page.locator('.ux-menubar .ux-menu > summary').getByText(name, { exact: true });
  await expect(summary).toHaveCount(1);
  const menu = summary.locator('xpath=..');
  if (!(await menu.evaluate(el => el.open))) await summary.click();
  await expect.poll(() => menu.evaluate(el => el.open)).toBe(true);
  return { summary, menu };
}

async function loadBlankMap(page) {
  await openMenu(page, 'Mapa');
  await page.locator('#preset').selectOption('blank');
  await page.locator('#reset').click();
  await expect(page.locator('#svg g.node')).toHaveCount(0);
  const mapSummary = page.locator('.ux-menubar .ux-menu > summary').getByText('Mapa', { exact: true });
  const mapMenu = mapSummary.locator('xpath=..');
  if (await mapMenu.evaluate(el => el.open).catch(() => false)) {
    await mapSummary.click();
    await expect.poll(() => mapMenu.evaluate(el => el.open)).toBe(false);
  }
}

test.beforeEach(async ({ page }) => {
  pageErrors.set(page, []);
  page.on('dialog', dialog => dialog.accept());
  page.on('pageerror', error => pageErrors.get(page).push(error.message));
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 15000 });
  await expect(page.locator('body')).toHaveClass(/ux-(organized|legacy)/);
  await expect(page.locator('#svg')).toBeVisible();
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page) || []).toEqual([]);
});

test('Compat 01: editor initializes and primary canvas is measurable', async ({ page }) => {
  const box = await page.locator('#svg').boundingBox();
  expect(box).not.toBeNull();
  expect(box.width).toBeGreaterThan(200);
  expect(box.height).toBeGreaterThan(150);
});

test('Compat 02: Organized and Legacy modes can be switched both ways', async ({ page }) => {
  const mode = page.locator('#uxMode');
  await expect(mode).toBeVisible();
  await mode.selectOption('legacy');
  await expect(page.locator('body')).toHaveClass(/ux-legacy/);
  await mode.selectOption('organized');
  await expect(page.locator('body')).toHaveClass(/ux-organized/);
  await expect(page.locator('.ux-menubar')).toBeVisible();
});

test('Compat 03: every primary Organized menu opens and closes', async ({ page }) => {
  await page.locator('#uxMode').selectOption('organized');
  for (const name of ['Arquivo', 'Mapa', 'Gerar', 'Editar', 'Visualizar', 'Analisar']) {
    const { summary, menu } = await openMenu(page, name);
    await expect(menu).toBeVisible();
    await summary.click();
    await expect.poll(() => menu.evaluate(el => el.open)).toBe(false);
  }
});

test('Compat 04: blank map can be loaded and a planet can be added by pointer/touch', async ({ page, isMobile }) => {
  await page.locator('#uxMode').selectOption('organized');
  await loadBlankMap(page);
  await page.locator('[data-mode="planet"]').click();
  const canvas = page.locator('#svg');
  if (isMobile) {
    await canvas.tap({ position: { x: 140, y: 150 } });
  } else {
    await canvas.click({ position: { x: 140, y: 150 } });
  }
  await expect(page.locator('#svg g.node')).toHaveCount(1);
});

test('Compat 05: zoom and fit controls remain operational', async ({ page }) => {
  await page.locator('#uxMode').selectOption('organized');
  const { summary } = await openMenu(page, 'Visualizar');
  const before = await page.locator('#svg').getAttribute('viewBox');
  await page.locator('#zoomIn').click();
  await expect.poll(() => page.locator('#svg').getAttribute('viewBox')).not.toBe(before);
  await openMenu(page, 'Visualizar');
  const zoomed = await page.locator('#svg').getAttribute('viewBox');
  await page.locator('#fit').click();
  await expect.poll(() => page.locator('#svg').getAttribute('viewBox')).not.toBe(zoomed);
});

test('Compat 06: responsive layout does not create horizontal page overflow', async ({ page }) => {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport + 2);
});

test('Compat 07: context menu can be opened and dismissed on pointer devices', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Menu contextual por clique direito não representa o gesto touch nativo.');
  await page.locator('#uxMode').selectOption('organized');
  await loadBlankMap(page);
  await page.locator('#svg').click({ button: 'right', position: { x: 450, y: 350 } });
  await expect(page.locator('#mapContextMenu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#mapContextMenu')).toBeHidden();
});

test('Compat 08: theme selection applies without breaking the editor', async ({ page }) => {
  await page.locator('#uxMode').selectOption('organized');
  await openMenu(page, 'Arquivo');
  await page.locator('#themeSelect').selectOption('imperial');
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'imperial');
  await expect(page.locator('#svg')).toBeVisible();
});
