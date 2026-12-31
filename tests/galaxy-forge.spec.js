const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');

const pageErrors = new WeakMap();

async function openOrganizedMenu(page, name) {
  const organized = await page.locator('body').evaluate(el => el.classList.contains('ux-organized'));
  if (!organized) return;
  const summary = page.locator('.ux-menubar .ux-menu > summary').getByText(name, { exact: true });
  await expect(summary, `O menu Organized "${name}" deve existir`).toHaveCount(1);
  const details = summary.locator('xpath=..');
  if (!(await details.evaluate(el => el.open))) await summary.click();
  await expect.poll(() => details.evaluate(el => el.open)).toBe(true);
}
async function clickOrganizedControl(page, menuName, selector) {
  const organized = await page.locator('body').evaluate(el => el.classList.contains('ux-organized'));
  if (organized) {
    await openOrganizedMenu(page, menuName);
    await expect(page.locator(selector), `Controle ${selector} deve estar visível no menu "${menuName}"`).toBeVisible();
  }
  await page.locator(selector).click();
}
async function loadPreset(page, value) {
  await openOrganizedMenu(page, 'Mapa');
  await page.locator('#preset').selectOption(value);
  await page.locator('#reset').click();
  if (await page.locator('#variantDialog').isVisible().catch(() => false)) {
    await page.locator('#loadOriginalVariant').click();
    await expect(page.locator('#variantDialog')).toBeHidden();
  }
  if (value === 'blank') {
    await expect(page.locator('#svg g.node')).toHaveCount(0);
  } else {
    await page.waitForFunction(() => document.querySelectorAll('#svg g.node').length > 0, null, { timeout: 15000 });
  }
}
async function metric(page, index) {
  return Number((await page.locator('#metrics .metric').nth(index).locator('b').textContent()).trim());
}
async function addPlanet(page, x, y) {
  await page.locator('[data-mode="planet"]').click();
  await page.locator('#svg').click({ position: { x, y } });
}
async function clickNode(page, index) {
  await page.locator('#svg g.node').nth(index).click();
}
async function exportCurrentMap(page, name) {
  await openOrganizedMenu(page, 'Arquivo');
  await page.locator('#export').click();
  await page.locator('#exportMapName').fill(name);
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#confirmExportName').click();
  return downloadPromise;
}

test.beforeEach(async ({ page }) => {
  pageErrors.set(page, []);
  page.on('pageerror', error => pageErrors.get(page).push(error.message));
  page.on('dialog', d => d.accept());
  await page.goto('/');
  await expect(page.locator('#svg')).toBeVisible();
  await openOrganizedMenu(page, 'Mapa');
  await expect(page.locator('#preset')).toBeVisible();
});
test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page) || []).toEqual([]);
});

// 1–3: interface modes.
test('01 Interface: Organized is the default mode', async ({ page }) => {
  await expect(page.locator('#uxMode')).toHaveValue('organized');
  await expect(page.locator('body')).toHaveClass(/ux-organized/);
  await expect(page.locator('.ux-menubar')).toBeVisible();
});
test('02 Interface: switch to Legacy and expose precision tools', async ({ page }) => {
  await page.locator('#uxMode').selectOption('legacy');
  await expect(page.locator('body')).toHaveClass(/ux-legacy/);
  await expect(page.locator('.organized-precision')).toBeVisible();
});
test('03 Interface: switch from Legacy back to Organized', async ({ page }) => {
  await page.locator('#uxMode').selectOption('legacy');
  await page.locator('#uxMode').selectOption('organized');
  await expect(page.locator('body')).toHaveClass(/ux-organized/);
  await expect(page.locator('.ux-menubar')).toBeVisible();
});

// 4–7: representative maps and procedural generation.
test('04 Preset: Dimitry Gambit loads with unique nodes and valid metrics', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const ids = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
  expect(ids).toHaveLength(32);
  expect(new Set(ids).size).toBe(ids.length);
  expect(await metric(page, 0)).toBe(32);
  expect(await metric(page, 4)).toBe(3);
});
test('05 Preset: Morali Canyon loads with 36 planets', async ({ page }) => {
  await loadPreset(page, 'moralisCanyon');
  expect(await metric(page, 0)).toBe(36);
  const ids = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
  expect(new Set(ids).size).toBe(ids.length);
});
test('06 Preset: blank map clears all nodes', async ({ page }) => {
  await loadPreset(page, 'blank');
  await expect(page.locator('#svg g.node')).toHaveCount(0);
  expect(await metric(page, 0)).toBe(0);
});
test('07 Random map: generates exactly 40 planets', async ({ page }) => {
  await loadPreset(page, 'random40');
  expect(await metric(page, 0)).toBe(40);
  expect(await page.locator('#svg g.node').count()).toBeGreaterThanOrEqual(40);
});

// 8–12: core map editing and navigation.
test('08 Toolbar: zoom, fit and grid controls respond', async ({ page }) => {
  if (await page.locator('#variantDialog').isVisible().catch(() => false)) {
    await page.locator('#loadOriginalVariant').click();
    await expect(page.locator('#variantDialog')).toBeHidden();
  }
  await openOrganizedMenu(page, 'Visualizar');
  const before = await page.locator('#svg').getAttribute('viewBox');
  await page.locator('#zoomIn').click();
  await expect.poll(() => page.locator('#svg').getAttribute('viewBox')).not.toBe(before);
  await openOrganizedMenu(page, 'Visualizar');
  const beforeFit = await page.locator('#svg').getAttribute('viewBox');
  await page.locator('#fit').click();
  await expect.poll(() => page.locator('#svg').getAttribute('viewBox')).not.toBe(beforeFit);
  const gridButton = page.locator('#gridToggle');
  const gridLines = page.locator('#svg line[stroke="#5d7890"][opacity="0.18"]');
  await expect(gridLines).toHaveCount(0);
  await openOrganizedMenu(page, 'Visualizar');
  await gridButton.click();
  await expect(gridButton).toHaveClass(/active/);
  await expect(page.locator('#status')).toContainText('Grade ligada');
  await expect(gridLines).not.toHaveCount(0);
  await openOrganizedMenu(page, 'Visualizar');
  await gridButton.click();
  await expect(gridButton).not.toHaveClass(/active/);
  await expect(page.locator('#status')).toContainText('Grade desligada');
  await expect(gridLines).toHaveCount(0);
});
test('09 Manual construction: add a planet to a blank map', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 120, 130);
  await expect.poll(() => metric(page, 0)).toBe(1);
  await expect(page.locator('#svg g.node')).toHaveCount(1);
});
test('10 Route editing: connect two manually created planets', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 100, 100);
  await addPlanet(page, 500, 100);
  await addPlanet(page, 100, 500);
  expect(await metric(page, 2)).toBe(2);
  await page.locator('[data-mode="route"]').click();
  await clickNode(page, 1);
  await clickNode(page, 2);
  await expect.poll(() => metric(page, 2)).toBe(3);
  await expect(page.locator('#status')).toContainText(/rota criada/i);
});
test('11 Wormhole editing: create a special connection', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 100, 100);
  await addPlanet(page, 500, 100);
  await addPlanet(page, 100, 500);
  await page.locator('[data-mode="wormhole"]').click();
  await clickNode(page, 1);
  await clickNode(page, 2);
  await expect.poll(() => metric(page, 4)).toBe(1);
  const wormholeToggle = page.locator('#toggleWormholes');
  await clickOrganizedControl(page, 'Visualizar', '#toggleWormholes');
  await expect(wormholeToggle).toContainText(/Ocultar wormholes/i);
  await expect(wormholeToggle).toHaveClass(/active/);
  await expect(page.locator('#status')).toContainText(/Wormholes visíveis no editor/i);
  await clickOrganizedControl(page, 'Visualizar', '#toggleWormholes');
  await expect(wormholeToggle).toContainText(/Revelar wormholes/i);
  await expect(wormholeToggle).not.toHaveClass(/active/);
  await expect(page.locator('#status')).toContainText(/Wormholes ocultos visualmente/i);
  // A conexão continua existindo mesmo quando sua representação é ocultada.
  expect(await metric(page, 4)).toBe(1);
});
test('12 Pathfinding: calculate a route between connected nodes', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 130, 140);
  await addPlanet(page, 380, 320);
  await page.locator('[data-mode="route"]').click();
  await clickNode(page, 0);
  await clickNode(page, 1);
  const nodeLabels = await page.locator('#svg g.node .nodeLabel').allTextContents();
  expect(nodeLabels.length).toBeGreaterThanOrEqual(2);
  await page.locator('[data-mode="path"]').click();
  await clickNode(page, 0);
  await clickNode(page, 1);
  const pathStatus = page.locator('#status');
  await expect(pathStatus).toContainText(/Percurso: 1 turno\(s\)/i);
  const result = await pathStatus.textContent();
  expect(result).toContain(nodeLabels[0].trim());
  expect(result).toContain(nodeLabels[1].trim());
});

// 13–16: precision, groups and sectors.
test('13 Precision: locked node can be selected and unlocked', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await clickNode(page, 0);
  await page.getByRole('button', { name: 'Bloquear seleção', exact: true }).click();
  await clickNode(page, 0);
  await expect(page.locator('#status')).toContainText(/bloqueado/i);
  await page.getByRole('button', { name: 'Desbloquear seleção', exact: true }).click();
  await expect(page.locator('#status')).toContainText(/desbloqueados/i);
});
test('14 Precision: node locks reset after loading another map', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const originalId = await page.locator('#svg g.node').first().getAttribute('data-node-id');
  await clickNode(page, 0);
  await page.getByRole('button', { name: 'Bloquear seleção', exact: true }).click();
  await loadPreset(page, 'corredores');
  const ids = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
  expect(ids).toContain(originalId);
  await clickNode(page, 0);
  await expect(page.locator('#status')).not.toContainText(/bloqueado/i);
});
test('15 Group editing: multi-selection opens the group panel', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const nodes = page.locator('#svg g.node');
  const first = await nodes.nth(0).boundingBox();
  const second = await nodes.nth(1).boundingBox();
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
  await page.keyboard.down('Shift');
  await page.mouse.click(second.x + second.width / 2, second.y + second.height / 2);
  await page.keyboard.up('Shift');
  await expect(page.locator('#groupStatus')).toContainText('2 elemento(s) selecionado(s)');
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  await expect(page.locator('#groupPanel')).toBeVisible();
  await expect(page.locator('#groupStatus')).toContainText('2 elemento(s) selecionado(s)');
});
test('16 Sector tools: edit mode and visibility toggle work', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await clickOrganizedControl(page, 'Visualizar', '#editSectors');
  await expect(page.locator('#status')).toContainText(/Edição de setores aberta/i);
  await expect(page.locator('#props')).toContainText(/setor/i);
  await expect(page.locator('#sectorToggle')).toHaveClass(/active/);
  const before = await page.locator('#sectorToggle').textContent();
  await clickOrganizedControl(page, 'Visualizar', '#sectorToggle');
  await expect(page.locator('#sectorToggle')).not.toHaveClass(/active/);
  await expect(page.locator('#status')).toContainText(/Setores territoriais ocultos/i);
  expect(await page.locator('#sectorToggle').textContent()).not.toBe(before);
});

// 17–19: persistence and JSON.
test('17 Persistence: save, undo and restore the saved map', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 125, 140);
  await openOrganizedMenu(page, 'Arquivo');
  await page.locator('#save').click();
  const savedCount = await metric(page, 0);
  await addPlanet(page, 350, 320);
  await page.locator('#undo').click();
  await expect.poll(() => metric(page, 0)).toBe(savedCount);
  const savedIds = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  await addPlanet(page, 500, 420);
  await openOrganizedMenu(page, 'Arquivo');
  await page.locator('#import').click();
  await expect.poll(() => metric(page, 0)).toBe(savedCount);
  const restoredIds = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  expect(restoredIds).toEqual(savedIds);
});
test('18 JSON export: five-planet map exports without sector assignments', async ({ page }) => {
  await loadPreset(page, 'blank');
  for (let i = 0; i < 5; i++) await addPlanet(page, 100 + (i % 3) * 170, 120 + Math.floor(i / 3) * 190);
  expect(await metric(page, 0)).toBe(5);
  const download = await exportCurrentMap(page, 'Mapa pequeno de teste');
  expect(download.suggestedFilename()).toMatch(/mapa-pequeno-de-teste\.json$/);
  const data = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  expect(data.nodes.filter(n => n.type === 'planet')).toHaveLength(5);
  expect(data.sectors || []).toHaveLength(0);
});
test('19 JSON roundtrip: export and re-import preserve nodes and sectors', async ({ page }) => {
  await loadPreset(page, 'blank');
  for (let i = 0; i < 6; i++) await addPlanet(page, 100 + (i % 3) * 170, 100 + Math.floor(i / 3) * 200);
  expect(await metric(page, 0)).toBe(6);
  const download = await exportCurrentMap(page, 'Mapa de ida e volta');
  const buffer = await fs.readFile(await download.path());
  const data = JSON.parse(buffer.toString('utf8'));
  expect(data.nodes.filter(n => n.type === 'planet')).toHaveLength(6);
  expect(data.sectors.length).toBeGreaterThan(0);
  await addPlanet(page, 700, 500);
  expect(await metric(page, 0)).toBe(7);
  await page.locator('#file').setInputFiles({ name: 'roundtrip.json', mimeType: 'application/json', buffer });
  await expect.poll(() => metric(page, 0)).toBe(6);
  const ids = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  const exportedIds = data.nodes.map(n => n.id).sort();
  expect(ids).toEqual(exportedIds);
  const routeCount = await page.locator('#svg line.route-line').count();
  expect(routeCount).toBe(data.routes.length);
  // Sector polygons are clipped to the map bounds and may be geometrically
  // degenerate; validate the persisted model rather than rendered polygon count.
  const roundtripDownload = await exportCurrentMap(page, 'Mapa reimportado');
  const roundtrip = JSON.parse(await fs.readFile(await roundtripDownload.path(), 'utf8'));
  expect(roundtrip.sectors).toEqual(data.sectors);
  const sectorAssignments = ns => ns.map(n => [n.id, n.sectorId || null]).sort((a,b) => a[0].localeCompare(b[0]));
  expect(sectorAssignments(roundtrip.nodes)).toEqual(sectorAssignments(data.nodes));
});

// 20–21: narrow and tablet layouts.
test('20 Responsive layout: mobile viewport 360px has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 900 });
  await loadPreset(page, 'dimitryGambit');
  const dims = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    body: document.body.scrollWidth,
    map: document.querySelector('.map').getBoundingClientRect().width
  }));
  expect(dims.map).toBeGreaterThan(0);
  expect(dims.body).toBeLessThanOrEqual(dims.viewport + 2);
});
test('21 Responsive layout: tablet viewport 768px has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await loadPreset(page, 'dimitryGambit');
  const dims = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    body: document.body.scrollWidth,
    map: document.querySelector('.map').getBoundingClientRect().width
  }));
  expect(dims.map).toBeGreaterThan(0);
  expect(dims.body).toBeLessThanOrEqual(dims.viewport + 2);
});

// 22–25: wormhole generation, visibility, themes and application integrity.
test('22 Wormhole generation: randomize the requested count', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('2');
  await page.locator('#randomWormholes').click();
  await expect.poll(() => metric(page, 4)).toBe(2);
});
test('23 View controls: planet-only view and measurement mode respond', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  // Add a known non-planet node so the filter has something concrete to hide.
  await page.locator('#svg').click({ button: 'right', position: { x: 520, y: 650 } });
  await page.locator('[data-context-type="station"]').click();
  const stationTitles = page.locator('#svg g.node title').filter({ hasText: 'Estação' });
  await expect(stationTitles).toHaveCount(1);
  const planetIds = await page.locator('#svg g.node').evaluateAll(ns =>
    ns.filter(n => !n.querySelector('title')?.textContent.includes('Estação'))
      .map(n => n.dataset.nodeId).sort()
  );
  await clickOrganizedControl(page, 'Visualizar', '#planetOnlyView');
  await expect(page.locator('#planetOnlyView')).toHaveClass(/active/);
  await expect(page.locator('#status')).toContainText(/Visão de planetas/i);
  await expect(page.locator('#svg g.node title').filter({ hasText: 'Estação' })).toHaveCount(0);
  const visiblePlanetIds = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  expect(visiblePlanetIds).toEqual(planetIds);
  await clickOrganizedControl(page, 'Visualizar', '#planetOnlyView');
  await expect(page.locator('#planetOnlyView')).not.toHaveClass(/active/);
  await expect(page.locator('#svg g.node title').filter({ hasText: 'Estação' })).toHaveCount(1);
  await clickOrganizedControl(page, 'Visualizar', '#measureMode');
  await expect(page.locator('#measureMode')).toHaveClass(/active/);
  await expect(page.locator('#status')).toContainText(/Selecione dois nós para medir/i);
  const lasso = page.getByRole('button', { name: 'Seleção por laço: ligar/desligar', exact: true });
  await lasso.click();
  await expect(page.locator('#organizedRecent')).toHaveText('Laço ativado');
  await lasso.click();
  await expect(page.locator('#organizedRecent')).toHaveText('Laço desativado');
  await expect(page.locator('#organizedRecent')).not.toContainText('·');
});
test('24 Themes: all four themes preserve the loaded map', async ({ page }) => {
  await openOrganizedMenu(page, 'Arquivo');
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  for (const theme of ['night', 'imperial', 'rebel', 'mercenary']) {
    await page.locator('#themeSelect').selectOption(theme);
    await expect(page.locator('body')).toHaveAttribute('data-theme', theme);
    const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
    expect(after).toEqual(before);
  }
});
test('25 Map integrity: all rendered nodes have unique IDs and valid positions', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const nodes = await page.locator('#svg g.node').all();
  const ids = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
  expect(new Set(ids).size).toBe(ids.length);
  for (const node of nodes) {
    const box = await node.boundingBox();
    expect(box).not.toBeNull();
    expect(Number.isFinite(box.x) && Number.isFinite(box.y)).toBeTruthy();
  }
});
