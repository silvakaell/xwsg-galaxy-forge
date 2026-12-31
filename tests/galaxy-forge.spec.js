const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');

const pageErrors = new WeakMap();

async function openOrganizedMenu(page, name) {
  const organized = await page.locator('body').evaluate(el => el.classList.contains('ux-organized'));
  if (!organized) return;
  const summary = page.locator('.ux-menubar .ux-menu > summary').getByText(name, { exact: true });
  await expect(summary, `O menu Organized "${name}" deve existir`).toHaveCount(1);
  const details = summary.locator('xpath=..');
  const openMenus = page.locator('.ux-menubar .ux-menu[open]');
  const count = await openMenus.count();
  for (let i = 0; i < count; i++) {
    const menu = openMenus.nth(i);
    const label = (await menu.locator(':scope > summary').innerText()).trim();
    if (label !== name) await menu.locator(':scope > summary').click();
  }
  if (!(await details.evaluate(el => el.open))) await summary.click();
  await expect.poll(() => details.evaluate(el => el.open)).toBe(true);
}
// Resolves the current menu owner from the live DOM instead of assuming
// that a control will always remain in the same Organized menu.
async function clickOrganizedControl(page, expectedMenu, selector) {
  const control = page.locator(selector);
  await expect(control, `O controle ${selector} deve existir uma única vez`).toHaveCount(1);
  const mode = await page.locator('body').evaluate(el =>
    el.classList.contains('ux-organized') ? 'organized' :
    el.classList.contains('ux-legacy') ? 'legacy' : 'unknown'
  );
  expect(mode, 'A interface deve estar explicitamente em Organized ou Legacy').not.toBe('unknown');

  const ownerMenu = await control.evaluate(el => {
    const menu = el.closest('.ux-menu');
    return menu?.querySelector(':scope > summary')?.textContent.trim() || null;
  });

  if (mode === 'organized' && ownerMenu) {
    if (expectedMenu) {
      expect(ownerMenu, `${selector} deve pertencer ao menu atual esperado`).toBe(expectedMenu);
    }
    await openOrganizedMenu(page, ownerMenu);
  } else if (mode === 'organized' && expectedMenu) {
    throw new Error(`O controle ${selector} não está dentro de um menu Organized`);
  }

  await expect(control, `O controle ${selector} deve estar visível e utilizável em ${mode}`).toBeVisible();
  await control.click();
}
async function loadPreset(page, value) {
  await openOrganizedMenu(page, 'Mapa');
  await page.locator('#preset').selectOption(value);
  await page.locator('#reset').click();
  if (value === 'moralisCanyon') {
    await expect(page.locator('#variantDialog')).toBeVisible({ timeout: 10000 });
  }
  if (await page.locator('#variantDialog').isVisible().catch(() => false)) {
    await page.locator('#loadOriginalVariant').click();
    await expect(page.locator('#variantDialog')).toBeHidden();
  }
  if (value === 'blank') {
    await expect(page.locator('#svg g.node')).toHaveCount(0);
  } else {
    await page.waitForFunction(() => document.querySelectorAll('#svg g.node').length > 0, null, { timeout: 15000 });
  }
  const mapSummary = page.locator('.ux-menubar .ux-menu > summary').getByText('Mapa', { exact: true });
  const mapMenu = mapSummary.locator('xpath=..');
  if (await mapMenu.evaluate(el => el.open).catch(() => false)) {
    await mapSummary.click();
    await expect.poll(() => mapMenu.evaluate(el => el.open)).toBe(false);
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
  // Do not wait for the browser's full load event: this is a self-contained editor
  // and the test only needs the committed document plus its initialized UI.
  await page.goto('/', { waitUntil: 'commit', timeout: 10000 });
  await expect(page.locator('body')).toHaveClass(/ux-(organized|legacy)/, { timeout: 10000 });
  await expect(page.locator('#svg')).toBeVisible();
  await openOrganizedMenu(page, 'Mapa');
  await expect(page.locator('#preset')).toBeVisible();
  const mapSummary = page.locator('.ux-menubar .ux-menu > summary').getByText('Mapa', { exact: true });
  const mapMenu = mapSummary.locator('xpath=..');
  await expect(mapSummary).toHaveCount(1);
  await mapSummary.click();
  await expect.poll(() => mapMenu.evaluate(el => el.open)).toBe(false);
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


// 26–50: regression coverage for editing, selection, rendering and exports.
test('26 History: redo restores a change after undo', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 140, 150);
  const id = await page.locator('#svg g.node').first().getAttribute('data-node-id');
  await page.locator('#undo').click();
  await expect(page.locator('#svg g.node')).toHaveCount(0);
  await page.locator('#redo').click();
  await expect(page.locator('#svg g.node')).toHaveCount(1);
  await expect(page.locator('#svg g.node').first()).toHaveAttribute('data-node-id', id);
});
test('27 Selection: Ctrl+A selects every node without changing the map', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await page.locator('#svg g.node').count();
  await page.keyboard.press('Control+a');
  await expect(page.locator('#groupStatus')).toContainText(before + ' elemento(s) selecionado(s)');
  await expect(page.locator('#svg g.node')).toHaveCount(before);
});
test('28 Selection: clear selection resets the group selection state', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await page.keyboard.press('Control+a');
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  await expect(page.locator('#groupPanel')).toBeVisible();
  await page.locator('#clearSelection').click();
  await expect(page.locator('#groupStatus')).toContainText('Seleção limpa');
});
test('29 Group clipboard: copy and paste duplicates selected nodes with fresh IDs', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const nodes = page.locator('#svg g.node');
  const boxes = await Promise.all([nodes.nth(0).boundingBox(), nodes.nth(1).boundingBox()]);
  await page.mouse.click(boxes[0].x + boxes[0].width/2, boxes[0].y + boxes[0].height/2);
  await page.keyboard.down('Shift');
  await page.mouse.click(boxes[1].x + boxes[1].width/2, boxes[1].y + boxes[1].height/2);
  await page.keyboard.up('Shift');
  await expect(page.locator('#groupStatus')).toContainText('2 elemento(s) selecionado(s)');
  const before = await nodes.evaluateAll(ns => ns.map(n => n.dataset.nodeId));
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  await page.locator('#copyGroup').click();
  await page.locator('#pasteGroup').click();
  await expect(page.locator('#svg g.node')).toHaveCount(before.length + 2);
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
  expect(new Set(after).size).toBe(after.length);
  expect(after.filter(id => !before.includes(id))).toHaveLength(2);
});
test('30 Group clipboard: cut removes selected nodes and their attached routes', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const nodes = page.locator('#svg g.node');
  const boxes = await Promise.all([nodes.nth(0).boundingBox(), nodes.nth(1).boundingBox()]);
  await page.mouse.click(boxes[0].x + boxes[0].width/2, boxes[0].y + boxes[0].height/2);
  await page.keyboard.down('Shift');
  await page.mouse.click(boxes[1].x + boxes[1].width/2, boxes[1].y + boxes[1].height/2);
  await page.keyboard.up('Shift');
  const before = await nodes.count();
  const removedIds = await nodes.evaluateAll(ns => ns.slice(0, 2).map(n => n.dataset.nodeId));
  const beforeDownload = await exportCurrentMap(page, 'antes do recorte');
  const beforeMap = JSON.parse(await fs.readFile(await beforeDownload.path(), 'utf8'));
  expect(beforeMap.routes.some(route => removedIds.includes(route.a) || removedIds.includes(route.b))).toBeTruthy();

  await page.keyboard.press('Control+x');
  await expect(page.locator('#svg g.node')).toHaveCount(before - 2);

  const afterDownload = await exportCurrentMap(page, 'depois do recorte');
  const afterMap = JSON.parse(await fs.readFile(await afterDownload.path(), 'utf8'));
  const remainingIds = new Set(afterMap.nodes.map(node => node.id));
  expect(removedIds.every(id => !remainingIds.has(id))).toBeTruthy();
  expect(afterMap.routes.every(route => remainingIds.has(route.a) && remainingIds.has(route.b))).toBeTruthy();
  expect(afterMap.routes.some(route => removedIds.includes(route.a) || removedIds.includes(route.b))).toBeFalsy();
});
test('31 Deletion: Delete removes the selected node', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 150, 150);
  await addPlanet(page, 450, 150);
  await clickNode(page, 0);
  await page.keyboard.press('Delete');
  await expect(page.locator('#svg g.node')).toHaveCount(1);
  await expect(page.locator('#status')).toContainText('removido');
});
test('32 Cleanup: remove isolated nodes while preserving connected nodes', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 100, 100);
  await addPlanet(page, 400, 100);
  await addPlanet(page, 800, 600);

  // Planet placement auto-connects new nodes. Import a valid map fixture with
  // one explicit edge so the third node is genuinely isolated.
  const fixtureDownload = await exportCurrentMap(page, 'fixture de pontos isolados');
  const fixture = JSON.parse(await fs.readFile(await fixtureDownload.path(), 'utf8'));
  const [connectedA, connectedB, isolated] = fixture.nodes.map(node => node.id);
  fixture.routes = [{ a: connectedA, b: connectedB, cost: 1, type: 'normal' }];
  await page.locator('#file').setInputFiles({
    name: 'isolated-nodes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture))
  });
  await expect(page.locator('#svg g.node')).toHaveCount(3);
  await expect(page.locator('#svg line.route-line')).toHaveCount(1);

  await clickOrganizedControl(page, 'Editar', '#deleteIsolated');
  await expect(page.locator('#svg g.node')).toHaveCount(2);
  const remainingIds = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
  expect(remainingIds.sort()).toEqual([connectedA, connectedB].sort());
  expect(remainingIds).not.toContain(isolated);
  await expect(page.locator('#svg line.route-line')).toHaveCount(1);
  await expect(page.locator('#status')).toContainText(/isolado.*removido/i);
});
test('33 Connectivity: diagnostic reports network status without deleting nodes', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await page.locator('#svg g.node').count();
  await clickOrganizedControl(page, 'Analisar', '#connectivityBtn');
  await expect(page.locator('#status')).toContainText(/conect|componente|rede/i);
  await expect(page.locator('#svg g.node')).toHaveCount(before);
});
test('34 Search: locating a planet selects it and updates the map view', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await clickOrganizedControl(page, 'Visualizar', '#findPlanet');
  const option = await page.locator('#findPlanet option').nth(1).getAttribute('value');
  expect(option).toBeTruthy();
  const before = await page.locator('#svg').getAttribute('viewBox');
  await page.locator('#findPlanet').selectOption(option);
  await expect(page.locator('#status')).toContainText(/localizado/i);
  await expect.poll(() => page.locator('#svg').getAttribute('viewBox')).not.toBe(before);
});
test('35 Rendering: toggling planet labels changes the rendered labels state', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const labels = page.locator('#labels');
  const renderedLabels = page.locator('#svg .nodeLabel, #svg .transLabel');
  await expect(labels).toBeChecked();
  await expect(renderedLabels.first()).toBeVisible();
  await clickOrganizedControl(page, 'Visualizar', '#labels');
  await labels.uncheck();
  await expect(labels).not.toBeChecked();
  await expect(renderedLabels.first()).toBeHidden();
  await labels.check();
  await expect(labels).toBeChecked();
  await expect(renderedLabels.first()).toBeVisible();
});
test('36 Rendering: major-lane visibility changes the actual route styling', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 120, 140);
  await addPlanet(page, 420, 140);

  // Create a deterministic fixture with a major hyperspace lane.
  const download = await exportCurrentMap(page, 'fixture de grande rota');
  const fixture = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  expect(fixture.routes).toHaveLength(1);
  fixture.routes[0].lane = 'Hydian Way';
  await page.locator('#file').setInputFiles({
    name: 'major-lane.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture))
  });

  const majorRoute = page.locator('#svg .route-line').first();
  await expect(majorRoute).toHaveAttribute('stroke-width', '3.5');
  await openOrganizedMenu(page, 'Visualizar');
  const lanes = page.locator('#lanes');
  await expect(lanes).toBeChecked();
  await clickOrganizedControl(page, 'Visualizar', '#lanes');
  await lanes.uncheck();
  await expect(lanes).not.toBeChecked();
  await expect(majorRoute).toHaveAttribute('stroke-width', '1.6');
  await lanes.check();
  await expect(lanes).toBeChecked();
  await expect(majorRoute).toHaveAttribute('stroke-width', '3.5');
});
test('37 Navigation: zoom out changes the SVG viewBox', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await openOrganizedMenu(page, 'Visualizar');
  const before = await page.locator('#svg').getAttribute('viewBox');
  await page.locator('#zoomOut').click();
  await expect.poll(() => page.locator('#svg').getAttribute('viewBox')).not.toBe(before);
});
test('38 Measurement: selecting two nodes produces a distance result', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await clickOrganizedControl(page, 'Visualizar', '#measureMode');
  await clickNode(page, 0);
  await clickNode(page, 1);
  await expect(page.locator('#status')).toContainText(/distância|unidades|medida/i);
});
test('39 Context menu: add a station from the map context menu', async ({ page }) => {
  await loadPreset(page, 'blank');
  await page.locator('#svg').click({ button: 'right', position: { x: 300, y: 280 } });
  await expect(page.locator('#mapContextMenu')).toBeVisible();
  await page.locator('[data-context-type="station"]').click();
  await expect(page.locator('#svg g.node')).toHaveCount(1);
  await expect(page.locator('#svg g.node title').first()).toContainText(/Estação/i);
});
test('40 Context menu: add a nebula from the map context menu', async ({ page }) => {
  await loadPreset(page, 'blank');
  await page.locator('#svg').click({ button: 'right', position: { x: 320, y: 300 } });
  await page.locator('[data-context-type="nebula"]').click();
  await expect(page.locator('#svg g.node')).toHaveCount(1);
  await expect(page.locator('#svg g.node title').first()).toContainText(/Nebulosa/i);
});
test('41 History: undoing route creation restores the previous route count', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 100, 100);
  await addPlanet(page, 500, 100);
  await addPlanet(page, 100, 500);
  const before = await metric(page, 2);
  await page.locator('[data-mode="route"]').click();
  // Each manually added planet auto-connects to its nearest neighbor;
  // connect the two outer nodes to exercise creation of a genuinely new edge.
  await clickNode(page, 1);
  await clickNode(page, 2);
  await expect.poll(() => metric(page, 2)).toBe(before + 1);
  await page.locator('#undo').click();
  await expect.poll(() => metric(page, 2)).toBe(before);
});
test('42 Interface: switching modes preserves node IDs and map data', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  await page.locator('#uxMode').selectOption('legacy');
  await expect(page.locator('body')).toHaveClass(/ux-legacy/);
  await page.locator('#uxMode').selectOption('organized');
  await expect(page.locator('body')).toHaveClass(/ux-organized/);
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  expect(after).toEqual(before);
});
test('43 Wormholes: adding a requested random pair preserves existing routes', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const routesBefore = await metric(page, 2);
  await openOrganizedMenu(page, 'Editar');
  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('1');
  await page.locator('#addRandomWormholes').click();
  await expect.poll(() => metric(page, 4)).toBe(4);
  expect(await metric(page, 2)).toBe(routesBefore + 1);
});
test('44 Wormholes: zero-count randomization removes wormholes but preserves normal routes', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const beforeDownload = await exportCurrentMap(page, 'rotas antes da limpeza');
  const before = JSON.parse(await fs.readFile(await beforeDownload.path(), 'utf8'));
  const normalRoutes = data => data.routes
    .filter(route => route.type !== 'wormhole')
    .map(route => [route.a, route.b].sort().join('|') + ':' + (route.cost ?? 1))
    .sort();
  const normalBefore = normalRoutes(before);
  expect(normalBefore.length).toBeGreaterThan(0);

  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('0');
  await clickOrganizedControl(page, 'Editar', '#randomWormholes');
  await expect(page.locator('#status')).toContainText(/0 wormhole/i);
  await expect.poll(() => metric(page, 4)).toBe(0);

  const afterDownload = await exportCurrentMap(page, 'rotas depois da limpeza');
  const after = JSON.parse(await fs.readFile(await afterDownload.path(), 'utf8'));
  expect(normalRoutes(after)).toEqual(normalBefore);
  expect(after.routes.every(route => route.type !== 'wormhole')).toBeTruthy();
});
test('45 Wormholes: impossible requested count is rejected without changing the map', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 100, 100);
  await addPlanet(page, 400, 100);
  const nodesBefore = await page.locator('#svg g.node').count();
  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('99');
  await page.locator('#addRandomWormholes').click();
  await expect(page.locator('#status')).toContainText(/disponível|disponíveis|sem duplicar/i);
  await expect(page.locator('#svg g.node')).toHaveCount(nodesBefore);
  await expect(page.locator('#svg line.route-line')).toHaveCount(1);
});
test('46 Export: PNG export triggers a downloadable image', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await openOrganizedMenu(page, 'Visualizar');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#iconExport').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.png$/i);
});
test('47 Responsive: desktop-width viewport keeps the map visible without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await loadPreset(page, 'dimitryGambit');
  const dims = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    body: document.body.scrollWidth,
    map: document.querySelector('.map').getBoundingClientRect().width
  }));
  expect(dims.map).toBeGreaterThan(0);
  expect(dims.body).toBeLessThanOrEqual(dims.viewport + 2);
});
test('48 Context menu: add an asteroid belt from the map context menu', async ({ page }) => {
  await loadPreset(page, 'blank');
  await page.locator('#svg').click({ button: 'right', position: { x: 330, y: 310 } });
  await page.locator('[data-context-type="asteroid"]').click();
  await expect(page.locator('#svg g.node')).toHaveCount(1);
  await expect(page.locator('#svg g.node title').first()).toContainText(/Asteroides/i);
});
test('49 Node editing: dragging a node changes its persisted coordinates', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 180, 180);
  const node = page.locator('#svg g.node').first();
  const before = await node.getAttribute('transform');
  const box = await node.boundingBox();
  await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width/2 + 100, box.y + box.height/2 + 70, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => page.locator('#svg g.node').first().getAttribute('transform')).not.toBe(before);
});
test('50 Random generation: generated map has valid unique nodes and connected route endpoints', async ({ page }) => {
  await loadPreset(page, 'random40');
  const integrity = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('#svg g.node')];
    const ids = nodes.map(n => n.dataset.nodeId);
    const routeLines = [...document.querySelectorAll('#svg .route-line')];
    return { ids, routeCount: routeLines.length, positions: nodes.map(n => n.getAttribute('transform')) };
  });
  expect(integrity.ids.length).toBe(40);
  expect(new Set(integrity.ids).size).toBe(40);
  expect(integrity.positions.every(p => p && /translate\(/.test(p))).toBeTruthy();
  expect(integrity.routeCount).toBeGreaterThan(0);

  // SVG route elements do not expose endpoint IDs; validate source data via JSON.
  const download = await exportCurrentMap(page, 'validacao estrutural do mapa aleatorio');
  const map = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  const nodeIds = new Set(map.nodes.map(node => node.id));
  expect(map.routes.length).toBeGreaterThan(0);
  for (const route of map.routes) {
    expect(route.a, 'Toda rota precisa ter origem').toBeTruthy();
    expect(route.b, 'Toda rota precisa ter destino').toBeTruthy();
    expect(nodeIds.has(route.a), 'A origem da rota deve existir no mapa').toBeTruthy();
    expect(nodeIds.has(route.b), 'O destino da rota deve existir no mapa').toBeTruthy();
  }
});
test('51 Context menu: menu can always be dismissed', async ({ page }) => {
  await loadPreset(page, 'blank');

  const openContextMenu = async () => {
    await page.locator('#svg').click({ button: 'right', position: { x: 300, y: 280 } });
    await expect(page.locator('#mapContextMenu')).toBeVisible();
  };

  await openContextMenu();
  await page.keyboard.press('Escape');
  await expect(page.locator('#mapContextMenu')).toBeHidden();

  await openContextMenu();
  await page.locator('#status').click();
  await expect(page.locator('#mapContextMenu')).toBeHidden();

  await openContextMenu();
  await page.locator('#contextMenuClose').click();
  await expect(page.locator('#mapContextMenu')).toBeHidden();
});


// 52–63: adversarial JSON validation and import normalization.
async function uploadMapFixture(page, map, filename = 'fixture.json') {
  // Reset the status before dispatching the async File.text() handler so every
  // fixture upload waits for its own success or validation-error result.
  await page.locator('#status').evaluate(el => { el.textContent = 'Aguardando importação do fixture…'; });
  await page.locator('#file').setInputFiles({
    name: filename,
    mimeType: 'application/json',
    buffer: Buffer.from(typeof map === 'string' ? map : JSON.stringify(map))
  });
  await expect.poll(() => page.locator('#status').textContent())
    .toMatch(/^(Mapa JSON carregado:|Erro ao carregar JSON:)/);
}
function smallMap(nodes = [
  { id: 'a', name: 'Alpha', x: 100, y: 100, type: 'planet', owner: 'neutral', value: 2 },
  { id: 'b', name: 'Beta', x: 300, y: 100, type: 'planet', owner: 'neutral', value: 2 },
  { id: 'c', name: 'Gamma', x: 500, y: 100, type: 'planet', owner: 'neutral', value: 2 }
], routes = [{ a: 'a', b: 'b', cost: 1, type: 'normal' }, { a: 'b', b: 'c', cost: 1, type: 'normal' }]) {
  return { schema: 'xwsg-map-v1', name: 'Fixture estrutural', description: 'Mapa para testes', nodes, routes };
}
async function readExportedMap(page, name = 'fixture exportado') {
  const download = await exportCurrentMap(page, name);
  return JSON.parse(await fs.readFile(await download.path(), 'utf8'));
}
async function graphComponents(map) {
  const adjacency = new Map(map.nodes.map(n => [n.id, []]));
  for (const route of map.routes) {
    if (adjacency.has(route.a) && adjacency.has(route.b)) {
      adjacency.get(route.a).push(route.b);
      adjacency.get(route.b).push(route.a);
    }
  }
  const unseen = new Set(adjacency.keys());
  let count = 0;
  while (unseen.size) {
    count++;
    const stack = [unseen.values().next().value];
    while (stack.length) {
      const id = stack.pop();
      if (!unseen.delete(id)) continue;
      for (const next of adjacency.get(id)) if (unseen.has(next)) stack.push(next);
    }
  }
  return count;
}
async function selectFirstTwoNodes(page) {
  // Imported fixtures may leave the editor in a non-selection tool after
  // previous interactions. Explicitly return to Select before interacting.
  await page.locator('[data-mode="select"]').click();
  const nodes = page.locator('#svg g.node');
  await expect(nodes).toHaveCount(3);
  await nodes.nth(0).click();
  await nodes.nth(1).click({ modifiers: ['Shift'] });
  await expect(page.locator('#groupStatus')).toContainText('2 elemento(s) selecionado(s)');
}

test('52 JSON validation: malformed JSON is rejected without replacing the current map', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  await uploadMapFixture(page, '{"nodes": [', 'malformado.json');
  await expect(page.locator('#status')).toContainText(/Erro ao carregar JSON/i);
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  expect(after).toEqual(before);
});

test('53 JSON validation: missing node or route arrays are rejected', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await metric(page, 0);
  await uploadMapFixture(page, { name: 'Sem nós', routes: [] }, 'sem-nos.json');
  await expect(page.locator('#status')).toContainText(/Estrutura inválida/i);
  await expect(page.locator('#metrics .metric').nth(0).locator('b')).toHaveText(String(before));
  await uploadMapFixture(page, { name: 'Sem rotas', nodes: [] }, 'sem-rotas.json');
  await expect(page.locator('#status')).toContainText(/Estrutura inválida/i);
  await expect(page.locator('#metrics .metric').nth(0).locator('b')).toHaveText(String(before));
});

test('54 JSON validation: duplicate node IDs are rejected', async ({ page }) => {
  const map = smallMap();
  map.nodes[1].id = map.nodes[0].id;
  await uploadMapFixture(page, map);
  await expect(page.locator('#status')).toContainText(/Nó inválido/i);
  await expect(page.locator('#svg g.node')).not.toHaveCount(3);
});

test('55 JSON validation: unknown node types are rejected', async ({ page }) => {
  const map = smallMap();
  map.nodes[1].type = 'black-hole';
  await uploadMapFixture(page, map);
  await expect(page.locator('#status')).toContainText(/Nó inválido/i);
  await expect(page.locator('#svg g.node')).not.toHaveCount(3);
});

test('56 JSON validation: null coordinates are rejected as non-finite positions', async ({ page }) => {
  const map = smallMap();
  map.nodes[1].x = null;
  await uploadMapFixture(page, map);
  await expect(page.locator('#status')).toContainText(/Nó inválido/i);
  await expect(page.locator('#svg g.node')).not.toHaveCount(3);
});

test('57 JSON validation: routes referencing missing nodes are rejected', async ({ page }) => {
  const map = smallMap();
  map.routes[1].b = 'missing-node';
  await uploadMapFixture(page, map);
  await expect(page.locator('#status')).toContainText(/Rota inválida/i);
  await expect(page.locator('#svg g.node')).not.toHaveCount(3);
});

test('58 JSON validation: self-referencing routes are rejected', async ({ page }) => {
  const map = smallMap();
  map.routes = [{ a: 'a', b: 'a', cost: 1, type: 'normal' }];
  await uploadMapFixture(page, map);
  await expect(page.locator('#status')).toContainText(/Rota inválida/i);
  await expect(page.locator('#svg g.node')).not.toHaveCount(3);
});

test('59 JSON validation: reversed duplicate routes are rejected', async ({ page }) => {
  const map = smallMap();
  map.routes.push({ a: 'b', b: 'a', cost: 2, type: 'normal' });
  await uploadMapFixture(page, map);
  await expect(page.locator('#status')).toContainText(/Rota inválida/i);
  await expect(page.locator('#svg g.node')).not.toHaveCount(3);
});

test('60 JSON validation: route costs below and above the allowed range are rejected', async ({ page }) => {
  const low = smallMap();
  low.routes[0].cost = 0;
  await uploadMapFixture(page, low, 'custo-zero.json');
  await expect(page.locator('#status')).toContainText(/Rota inválida/i);
  const high = smallMap();
  high.routes[0].cost = 100;
  await uploadMapFixture(page, high, 'custo-alto.json');
  await expect(page.locator('#status')).toContainText(/Rota inválida/i);
});

test('61 JSON validation: fractional route costs are rejected', async ({ page }) => {
  const map = smallMap();
  map.routes[0].cost = 1.5;
  await uploadMapFixture(page, map);
  await expect(page.locator('#status')).toContainText(/Rota inválida/i);
});

test('62 JSON validation: unsupported route types are rejected', async ({ page }) => {
  const map = smallMap();
  map.routes[0].type = 'hyperspace-tunnel';
  await uploadMapFixture(page, map);
  await expect(page.locator('#status')).toContainText(/Rota inválida/i);
});

test('63 JSON normalization: lane names are safely truncated on import', async ({ page }) => {
  const map = smallMap();
  map.routes[0].lane = 'H'.repeat(120);
  await uploadMapFixture(page, map);
  await expect(page.locator('#svg g.node')).toHaveCount(3);
  const exported = await readExportedMap(page, 'lane sanitizada');
  expect(exported.routes[0].lane).toHaveLength(80);
});

// 64–69: deletion, graph repair and persistence invariants.
test('64 Cleanup: deleting a transit node reconnects its former neighbors', async ({ page }) => {
  const map = smallMap([
    { id: 'a', name: 'Alpha', x: 100, y: 100, type: 'planet', value: 1 },
    { id: 't', name: 'Trânsito', x: 300, y: 100, type: 'deep', value: 0 },
    { id: 'b', name: 'Beta', x: 500, y: 100, type: 'planet', value: 1 }
  ], [{ a: 'a', b: 't', cost: 2, type: 'normal' }, { a: 't', b: 'b', cost: 3, type: 'normal' }]);
  await uploadMapFixture(page, map);
  await clickOrganizedControl(page, 'Editar', '#deleteEmpty');
  await expect(page.locator('#svg g.node')).toHaveCount(2);
  const exported = await readExportedMap(page, 'transito removido');
  expect(exported.nodes.map(n => n.id).sort()).toEqual(['a', 'b']);
  expect(exported.routes).toHaveLength(1);
  expect([exported.routes[0].a, exported.routes[0].b].sort()).toEqual(['a', 'b']);
});

test('65 Cleanup: deleting empty nodes with no empty nodes leaves the map unchanged', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 120, 120);
  await addPlanet(page, 420, 120);
  const before = await readExportedMap(page, 'antes sem vazios');
  await clickOrganizedControl(page, 'Editar', '#deleteEmpty');
  await expect(page.locator('#status')).toContainText(/Nenhum nó vazio/i);
  const after = await readExportedMap(page, 'depois sem vazios');
  expect(after.nodes.map(n => n.id).sort()).toEqual(before.nodes.map(n => n.id).sort());
  expect(after.routes).toEqual(before.routes);
});

test('66 Cleanup: deleting isolated nodes removes only the isolated component', async ({ page }) => {
  const map = smallMap([
    { id: 'a', name: 'Alpha', x: 100, y: 100, type: 'planet', value: 1 },
    { id: 'b', name: 'Beta', x: 300, y: 100, type: 'planet', value: 1 },
    { id: 'c', name: 'Isolado', x: 500, y: 100, type: 'planet', value: 1 }
  ], [{ a: 'a', b: 'b', cost: 1, type: 'normal' }]);
  await uploadMapFixture(page, map);
  await clickOrganizedControl(page, 'Editar', '#deleteIsolated');
  await expect(page.locator('#svg g.node')).toHaveCount(2);
  const exported = await readExportedMap(page, 'isolado removido');
  expect(exported.nodes.map(n => n.id).sort()).toEqual(['a', 'b']);
  expect(exported.routes).toHaveLength(1);
});

test('67 Connectivity repair: disconnected components are joined without losing planets', async ({ page }) => {
  const map = smallMap([
    { id: 'a', name: 'Alpha', x: 100, y: 100, type: 'planet', value: 1 },
    { id: 'b', name: 'Beta', x: 500, y: 100, type: 'planet', value: 1 },
    { id: 'c', name: 'Gamma', x: 900, y: 100, type: 'planet', value: 1 }
  ], [{ a: 'a', b: 'b', cost: 1, type: 'normal' }]);
  await uploadMapFixture(page, map);
  await clickOrganizedControl(page, 'Analisar', '#connectivityBtn');
  await expect(page.locator('#analysis')).toContainText(/FALHA: a rede possui 2 componentes/i);
  const repair = page.getByRole('button', { name: /Corrigir conectividade automaticamente/i });
  await expect(repair).toBeVisible();
  await repair.click();
  await expect(page.locator('#status')).toContainText(/Conectividade corrigida/i);
  const exported = await readExportedMap(page, 'rede reparada');
  expect(exported.nodes.filter(n => n.type === 'planet')).toHaveLength(3);
  expect(await graphComponents(exported)).toBe(1);
  expect(exported.nodes.filter(n => n.type === 'deep')).toHaveLength(1);
});

test('68 Connectivity repair: an already connected map is not modified', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  const before = await readExportedMap(page, 'rede antes');
  await clickOrganizedControl(page, 'Analisar', '#connectivityBtn');
  await expect(page.locator('#analysis')).toContainText(/APROVADO: todos/i);
  await expect(page.getByRole('button', { name: /Corrigir conectividade automaticamente/i })).toHaveCount(0);
  const after = await readExportedMap(page, 'rede depois');
  expect(after.nodes.map(n => n.id).sort()).toEqual(before.nodes.map(n => n.id).sort());
  expect(after.routes).toEqual(before.routes);
});

test('69 Connectivity diagnostic: a disconnected map is reported without mutation', async ({ page }) => {
  const map = smallMap([
    { id: 'a', name: 'Alpha', x: 100, y: 100, type: 'planet', value: 1 },
    { id: 'b', name: 'Beta', x: 300, y: 100, type: 'planet', value: 1 },
    { id: 'c', name: 'Gamma', x: 500, y: 100, type: 'planet', value: 1 }
  ], []);
  await uploadMapFixture(page, map);
  const before = await readExportedMap(page, 'rede desconectada antes');
  await clickOrganizedControl(page, 'Analisar', '#connectivityBtn');
  await expect(page.locator('#analysis')).toContainText(/FALHA: a rede possui 3 componentes/i);
  const after = await readExportedMap(page, 'rede desconectada depois');
  expect(after.nodes.map(n => n.id).sort()).toEqual(before.nodes.map(n => n.id).sort());
  expect(after.routes).toEqual(before.routes);
});

// 70–77: sector model integrity, editing and redistribution.
function sixPlanetSectorMap() {
  const nodes = [];
  for (let i = 0; i < 6; i++) {
    nodes.push({ id: 'p' + i, name: 'Planeta ' + i, x: 120 + (i % 3) * 180, y: 140 + Math.floor(i / 3) * 220, type: 'planet', owner: 'neutral', value: 1, sectorId: i < 3 ? 'nucleus' : 'east' });
  }
  return {
    schema: 'xwsg-map-v1', name: 'Setores de teste', description: 'Fixture de setores',
    sectors: [
      { id: 'nucleus', name: 'Núcleo', color: '#d6b45c', x: 120, y: 140 },
      { id: 'east', name: 'Leste', color: '#5c9bd6', x: 480, y: 360 }
    ],
    nodes,
    routes: nodes.slice(1).map((n, i) => ({ a: nodes[i].id, b: n.id, cost: 1, type: 'normal' }))
  };
}

test('70 Sectors: every planet has a valid sector assignment after loading', async ({ page }) => {
  await uploadMapFixture(page, sixPlanetSectorMap());
  const exported = await readExportedMap(page, 'setores validados');
  const sectorIds = new Set(exported.sectors.map(s => s.id));
  expect(exported.sectors).toHaveLength(2);
  for (const planet of exported.nodes.filter(n => n.type === 'planet')) {
    expect(planet.sectorId).toBeTruthy();
    expect(sectorIds.has(planet.sectorId)).toBeTruthy();
  }
});

test('71 Sectors: adding a sector assigns planets and preserves node coordinates', async ({ page }) => {
  const map = sixPlanetSectorMap();
  map.sectors = [map.sectors[0]];
  for (const node of map.nodes) node.sectorId = 'nucleus';
  await uploadMapFixture(page, map);
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => [n.dataset.nodeId, n.getAttribute('transform')]).sort());
  await page.locator('#svg').click({ button: 'right', position: { x: 50, y: 500 } });
  await expect(page.locator('#contextAddSector')).toBeVisible();
  await page.locator('#contextAddSector').click();
  await expect(page.locator('#status')).toContainText(/Setor .* adicionado/i);
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => [n.dataset.nodeId, n.getAttribute('transform')]).sort());
  expect(after).toEqual(before);
  const exported = await readExportedMap(page, 'setor adicionado');
  expect(exported.sectors).toHaveLength(2);
  expect(exported.nodes.filter(n => n.type === 'planet').every(n => exported.sectors.some(s => s.id === n.sectorId))).toBeTruthy();
});

test('72 Sectors: deleting one sector redistributes the remaining sectors and keeps planets', async ({ page }) => {
  await uploadMapFixture(page, sixPlanetSectorMap());
  await clickOrganizedControl(page, 'Visualizar', '#editSectors');
  const beforeNodes = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => [n.dataset.nodeId, n.getAttribute('transform')]).sort());
  const label = page.locator('#svg .sectorLabel').first();
  await expect(label).toBeVisible();
  const box = await label.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
  await expect(page.locator('#contextDeleteSector')).toBeVisible();
  await page.locator('#contextDeleteSector').click();
  await expect(page.locator('#status')).toContainText(/Setor .* excluído/i);
  const afterNodes = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => [n.dataset.nodeId, n.getAttribute('transform')]).sort());
  expect(afterNodes).toEqual(beforeNodes);
  const exported = await readExportedMap(page, 'setor excluido');
  expect(exported.sectors).toHaveLength(1);
  expect(exported.nodes.filter(n => n.type === 'planet')).toHaveLength(6);
  const remainingSector = exported.sectors[0].id;
  expect(exported.nodes.filter(n => n.type === 'planet').every(n => n.sectorId === remainingSector)).toBeTruthy();
});

async function rightClickMapCoordinates(page, x, y) {
  // Dispatch the browser contextmenu event at a real SVG client coordinate.
  // This keeps the test focused on the editor's context-menu behavior and
  // avoids OS/browser right-click handling differences in headless runners.
  await page.locator('#svg').evaluate((svg, point) => {
    const p = svg.createSVGPoint();
    p.x = point.x;
    p.y = point.y;
    const screen = p.matrixTransform(svg.getScreenCTM());
    svg.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: screen.x,
      clientY: screen.y,
      button: 2,
      buttons: 2
    }));
  }, { x, y });
}

test('73 Sectors: the final remaining sector cannot be deleted', async ({ page }) => {
  const map = sixPlanetSectorMap();
  map.sectors = [map.sectors[0]];
  for (const node of map.nodes) node.sectorId = 'nucleus';
  await uploadMapFixture(page, map);
  await clickOrganizedControl(page, 'Visualizar', '#editSectors');
  await rightClickMapCoordinates(page, map.sectors[0].x, map.sectors[0].y);
  await expect(page.locator('#contextDeleteSector')).toBeVisible();
  await page.locator('#contextDeleteSector').click();
  await expect(page.locator('#status')).toContainText(/Não é possível excluir o último setor/i);
  const exported = await readExportedMap(page, 'ultimo setor preservado');
  expect(exported.sectors).toHaveLength(1);
  expect(exported.nodes.filter(n => n.type === 'planet').every(n => n.sectorId === 'nucleus')).toBeTruthy();
});

test('74 Sectors: toggling sector visibility changes rendered polygons, not assignments', async ({ page }) => {
  await uploadMapFixture(page, sixPlanetSectorMap());
  await clickOrganizedControl(page, 'Visualizar', '#editSectors');
  const polygons = page.locator('#svg polygon.sector-shape');
  await expect(polygons).not.toHaveCount(0);
  const before = await readExportedMap(page, 'setores antes');
  await clickOrganizedControl(page, 'Visualizar', '#sectorToggle');
  await expect(polygons).toHaveCount(0);
  const hidden = await readExportedMap(page, 'setores ocultos');
  expect(hidden.sectors).toEqual(before.sectors);
  expect(hidden.nodes.map(n => [n.id, n.sectorId]).sort()).toEqual(before.nodes.map(n => [n.id, n.sectorId]).sort());
});

test('75 Sectors: non-planet nodes never retain sector assignments', async ({ page }) => {
  const map = sixPlanetSectorMap();
  map.nodes.push({ id: 'station-1', name: 'Estação', x: 600, y: 500, type: 'station', value: 0, sectorId: 'east' });
  await uploadMapFixture(page, map);
  const exported = await readExportedMap(page, 'setor sem atribuicao de estacao');
  const station = exported.nodes.find(n => n.id === 'station-1');
  expect(station).toBeTruthy();
  expect(station.sectorId).toBeUndefined();
});

test('76 Sectors: importing unknown sector IDs filters invalid sector definitions', async ({ page }) => {
  const map = sixPlanetSectorMap();
  map.sectors.push({ id: 'outer-rim', name: 'Inválido', x: 900, y: 900, color: '#ffffff' });
  await uploadMapFixture(page, map);
  const exported = await readExportedMap(page, 'setor desconhecido');
  expect(exported.sectors.map(s => s.id)).toEqual(['nucleus', 'east']);
  expect(exported.sectors.some(s => s.id === 'outer-rim')).toBeFalsy();
});

test('77 Sectors: moving a sector handle does not move planets', async ({ page }) => {
  const map = sixPlanetSectorMap();
  // Keep sector handles away from planet centers so this test targets the
  // sector drag handler, not the node drag handler underneath it.
  map.sectors[0].x = 210; map.sectors[0].y = 250;
  map.sectors[1].x = 510; map.sectors[1].y = 390;
  await uploadMapFixture(page, map);
  await clickOrganizedControl(page, 'Visualizar', '#editSectors');
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => [n.dataset.nodeId, n.getAttribute('transform')]).sort());
  // Sector handles are drawn beneath planets. Choose one whose hit area is
  // not covered by a node, otherwise the drag correctly moves that planet.
  const handlePoint = await page.locator('#svg .sector-handle').evaluateAll((handles) => {
    const nodes = [...document.querySelectorAll('#svg g.node')].map(n => {
      const r = n.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    return handles.map(h => {
      const r = h.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }).find(p => nodes.every(n => Math.hypot(p.x - n.x, p.y - n.y) > 32));
  });
  expect(handlePoint).toBeTruthy();
  await page.mouse.move(handlePoint.x, handlePoint.y);
  await page.mouse.down();
  await page.mouse.move(handlePoint.x + 90, handlePoint.y + 50, { steps: 5 });
  await page.mouse.up();
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => [n.dataset.nodeId, n.getAttribute('transform')]).sort());
  expect(after).toEqual(before);
});

// 78–84: homeworld and wormhole constraints.
function wormholeFixture(players = 1) {
  const nodes = Array.from({ length: 6 }, (_, i) => ({
    id: 'w' + i, name: 'Mundo ' + i, x: 100 + (i % 3) * 220, y: 100 + Math.floor(i / 3) * 240,
    type: 'planet', owner: 'neutral', value: 1
  }));
  return {
    schema: 'xwsg-map-v1', name: 'Wormholes de teste', description: 'Fixture de wormholes',
    generation: { players },
    nodes,
    routes: [{ a: 'w0', b: 'w1', cost: 1, type: 'normal' }, { a: 'w1', b: 'w2', cost: 1, type: 'normal' }]
  };
}

test('78 Wormholes: random additions never use a homeworld endpoint', async ({ page }) => {
  await uploadMapFixture(page, wormholeFixture(1));
  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('2');
  await page.locator('#addRandomWormholes').click();
  const exported = await readExportedMap(page, 'wormholes sem capitais');
  const homeworlds = new Set(exported.nodes.filter(n => n.homeworld).map(n => n.id));
  const worms = exported.routes.filter(r => r.type === 'wormhole');
  expect(worms).toHaveLength(2);
  for (const route of worms) {
    expect(homeworlds.has(route.a)).toBeFalsy();
    expect(homeworlds.has(route.b)).toBeFalsy();
  }
});

test('79 Wormholes: random additions do not reuse planet endpoints', async ({ page }) => {
  await uploadMapFixture(page, wormholeFixture(1));
  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('2');
  await page.locator('#addRandomWormholes').click();
  const exported = await readExportedMap(page, 'pares wormhole exclusivos');
  const endpoints = exported.routes.filter(r => r.type === 'wormhole').flatMap(r => [r.a, r.b]);
  expect(new Set(endpoints).size).toBe(endpoints.length);
});

test('80 Wormholes: an impossible count is rejected when all planets are homeworlds', async ({ page }) => {
  const map = wormholeFixture(6);
  await uploadMapFixture(page, map);
  const before = await readExportedMap(page, 'todas capitais antes');
  expect(before.nodes.filter(n => n.homeworld)).toHaveLength(6);
  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('1');
  await page.locator('#addRandomWormholes').click();
  await expect(page.locator('#status')).toContainText(/par\(es\) disponível\(is\)|sem duplicar rotas/i);
  const after = await readExportedMap(page, 'todas capitais depois');
  expect(after.routes.filter(r => r.type === 'wormhole')).toHaveLength(0);
  expect(after.routes).toEqual(before.routes);
});

test('81 Wormholes: importing a wormhole connected to a homeworld removes that invalid link', async ({ page }) => {
  const map = wormholeFixture(1);
  map.nodes[0].homeworld = true;
  map.routes.push({ a: 'w0', b: 'w4', cost: 2, type: 'wormhole' });
  await uploadMapFixture(page, map);
  const exported = await readExportedMap(page, 'wormhole ligado a capital');
  expect(exported.nodes.find(n => n.id === 'w0').homeworld).toBeTruthy();
  expect(exported.routes.some(r => r.type === 'wormhole' && (r.a === 'w0' || r.b === 'w0'))).toBeFalsy();
});

test('82 Homeworlds: loading a map with a player count selects the requested number of capitals', async ({ page }) => {
  await uploadMapFixture(page, wormholeFixture(3));
  const exported = await readExportedMap(page, 'tres capitais');
  expect(exported.nodes.filter(n => n.type === 'planet' && n.homeworld)).toHaveLength(3);
});

test('83 Homeworlds: all capitals are distinct planets', async ({ page }) => {
  await uploadMapFixture(page, wormholeFixture(4));
  const exported = await readExportedMap(page, 'capitais distintas');
  const capitals = exported.nodes.filter(n => n.homeworld);
  expect(capitals).toHaveLength(4);
  expect(new Set(capitals.map(n => n.id)).size).toBe(4);
  expect(capitals.every(n => n.type === 'planet')).toBeTruthy();
});

test('84 Wormholes: normal routes survive adding wormholes', async ({ page }) => {
  await uploadMapFixture(page, wormholeFixture(1));
  const before = await readExportedMap(page, 'rotas normais antes');
  const normal = before.routes.filter(r => r.type !== 'wormhole').map(r => [r.a, r.b, r.cost, r.type]).sort();
  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('1');
  await page.locator('#addRandomWormholes').click();
  const after = await readExportedMap(page, 'rotas normais depois');
  expect(after.routes.filter(r => r.type !== 'wormhole').map(r => [r.a, r.b, r.cost, r.type]).sort()).toEqual(normal);
});

// 85–91: geometric transformations and group clipboard invariants.
test('85 Group transform: horizontal mirror preserves centroid and route topology', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await selectFirstTwoNodes(page);
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  const before = await readExportedMap(page, 'antes espelho horizontal');
  await page.locator('#mirrorH').click();
  const after = await readExportedMap(page, 'depois espelho horizontal');
  const beforeById = new Map(before.nodes.map(n => [n.id, n]));
  const afterById = new Map(after.nodes.map(n => [n.id, n]));
  const selectedIds = new Set(['a', 'b']);
  const centerX = (beforeById.get('a').x + beforeById.get('b').x) / 2;
  for (const id of selectedIds) expect(afterById.get(id).x).toBeCloseTo(2 * centerX - beforeById.get(id).x, 0);
  expect(after.routes).toEqual(before.routes);
  expect(after.nodes.find(n => n.id === 'c').x).toBe(beforeById.get('c').x);
});

test('86 Group transform: vertical mirror preserves pairwise distance and route topology', async ({ page }) => {
  const map = smallMap([
    { id: 'a', name: 'Alpha', x: 100, y: 100, type: 'planet', value: 1 },
    { id: 'b', name: 'Beta', x: 300, y: 250, type: 'planet', value: 1 },
    { id: 'c', name: 'Gamma', x: 600, y: 400, type: 'planet', value: 1 }
  ], [{ a: 'a', b: 'b', cost: 2, type: 'normal' }]);
  await uploadMapFixture(page, map);
  await selectFirstTwoNodes(page);
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  const before = await readExportedMap(page, 'antes espelho vertical');
  await page.locator('#mirrorV').click();
  const after = await readExportedMap(page, 'depois espelho vertical');
  const beforeById = new Map(before.nodes.map(n => [n.id, n]));
  const afterById = new Map(after.nodes.map(n => [n.id, n]));
  const centerY = (beforeById.get('a').y + beforeById.get('b').y) / 2;
  for (const id of ['a', 'b']) expect(afterById.get(id).y).toBeCloseTo(2 * centerY - beforeById.get(id).y, 0);
  expect(after.routes).toEqual(before.routes);
});

test('87 Group transform: quarter-turn rotation preserves pairwise distances', async ({ page }) => {
  await uploadMapFixture(page, smallMap([
    { id: 'a', name: 'Alpha', x: 100, y: 100, type: 'planet', value: 1 },
    { id: 'b', name: 'Beta', x: 300, y: 250, type: 'planet', value: 1 },
    { id: 'c', name: 'Gamma', x: 600, y: 400, type: 'planet', value: 1 }
  ], [{ a: 'a', b: 'b', cost: 2, type: 'normal' }]));
  await selectFirstTwoNodes(page);
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  const before = await readExportedMap(page, 'antes rotacao');
  await page.locator('#rotateGroup').click();
  const after = await readExportedMap(page, 'depois rotacao');
  const getDistance = data => {
    const a = data.nodes.find(n => n.id === 'a'), b = data.nodes.find(n => n.id === 'b');
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  expect(getDistance(after)).toBeCloseTo(getDistance(before), 0);
  expect(after.routes).toEqual(before.routes);
});

test('88 Group transform: undo restores the exact pre-transform coordinates', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await selectFirstTwoNodes(page);
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  const before = await readExportedMap(page, 'antes rotacao para undo');
  await page.locator('#rotateGroup').click();
  await page.locator('#undo').click();
  const after = await readExportedMap(page, 'depois undo rotacao');
  expect(after.nodes.map(n => [n.id, n.x, n.y]).sort()).toEqual(before.nodes.map(n => [n.id, n.x, n.y]).sort());
});

test('89 Group transform: tools with no selection do not mutate the map', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  const before = await readExportedMap(page, 'sem selecao antes');
  await page.locator('#mirrorH').click();
  await expect(page.locator('#status')).toContainText(/Selecione um grupo primeiro/i);
  const after = await readExportedMap(page, 'sem selecao depois');
  expect(after.nodes.map(n => [n.id, n.x, n.y]).sort()).toEqual(before.nodes.map(n => [n.id, n.x, n.y]).sort());
  expect(after.routes).toEqual(before.routes);
});

test('90 Group clipboard: pasted copies preserve internal route metadata with fresh endpoints', async ({ page }) => {
  const map = smallMap();
  map.routes[0].cost = 4;
  map.routes[0].lane = 'Rota Interna';
  await uploadMapFixture(page, map);
  await selectFirstTwoNodes(page);
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  await page.locator('#copyGroup').click();
  await page.locator('#pasteGroup').click();
  await expect(page.locator('#svg g.node')).toHaveCount(5);
  const exported = await readExportedMap(page, 'grupo colado');
  const copiedIds = exported.nodes.filter(n => n.id.startsWith('copy-')).map(n => n.id);
  expect(copiedIds).toHaveLength(2);
  const copiedRoute = exported.routes.find(r => copiedIds.includes(r.a) && copiedIds.includes(r.b));
  expect(copiedRoute).toBeTruthy();
  expect(copiedRoute.cost).toBe(4);
  expect(copiedRoute.lane).toBe('Rota Interna');
  expect(exported.routes.every(r => exported.nodes.some(n => n.id === r.a) && exported.nodes.some(n => n.id === r.b))).toBeTruthy();
});

test('91 Group clipboard: clearing selection does not delete copied map data', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await selectFirstTwoNodes(page);
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  await page.locator('#copyGroup').click();
  await page.locator('#clearSelection').click();
  await expect(page.locator('#groupStatus')).toContainText(/Seleção limpa/i);
  await expect(page.locator('#svg g.node')).toHaveCount(3);
  const exported = await readExportedMap(page, 'apos limpar selecao');
  expect(exported.nodes).toHaveLength(3);
  expect(exported.routes).toHaveLength(2);
});


// 92–101: deeper structural checks for generation, graph integrity and editing history.
test('92 Generator determinism: identical options and seed reproduce the same map', async ({ page }) => {
  const generate = async () => {
    await clickOrganizedControl(page, 'Gerar', '#generateBtn');
    await page.locator('#gName').fill('Teste determinístico');
    await page.locator('#gCount').fill('24');
    await page.locator('#gGroups').fill('4');
    await page.locator('#gPlayers').fill('3');
    await page.locator('#gLayout').selectOption('radial');
    await page.locator('#gSeed').fill('987654');
    await page.locator('#gWorm').fill('2');
    await page.locator('#doGenerate').click();
    await expect(page.locator('#generator')).toBeHidden();
    return await readExportedMap(page, 'geracao deterministica');
  };
  const first = await generate();
  await expect(page.locator('#svg g.node')).not.toHaveCount(0);
  const second = await generate();
  const normalize = map => ({
    nodes: map.nodes.map(n => [n.id, n.name, n.x, n.y, n.type, !!n.homeworld]).sort((a,b) => a[0].localeCompare(b[0])),
    routes: map.routes.map(r => [r.a, r.b, r.cost, r.type, r.lane || null].sort()).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  });
  expect(normalize(second)).toEqual(normalize(first));
});

test('93 Generator topology: generated map is a single connected component', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gCount').fill('28');
  await page.locator('#gGroups').fill('5');
  await page.locator('#gPlayers').fill('3');
  await page.locator('#gLayout').selectOption('mesh');
  await page.locator('#gSeed').fill('24680');
  await page.locator('#doGenerate').click();
  const map = await readExportedMap(page, 'rede gerada conectada');
  expect(await graphComponents(map)).toBe(1);
  expect(map.nodes.filter(n => n.type === 'planet')).toHaveLength(28);
});

test('94 Homeworld allocation: generator creates one distinct capital per player', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gCount').fill('24');
  await page.locator('#gGroups').fill('4');
  await page.locator('#gPlayers').fill('4');
  await page.locator('#gSeed').fill('123456');
  await page.locator('#doGenerate').click();
  const map = await readExportedMap(page, 'homeworlds por jogador');
  const planets = map.nodes.filter(n => n.type === 'planet');
  const homeworlds = planets.filter(n => n.homeworld);
  expect(homeworlds).toHaveLength(4);
  expect(new Set(homeworlds.map(n => n.id)).size).toBe(4);
  expect(map.nodes.filter(n => n.homeworld && n.type !== 'planet')).toHaveLength(0);
});

test('95 Wormhole structure: generated pairs never reuse endpoints or homeworlds', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gCount').fill('32');
  await page.locator('#gGroups').fill('5');
  await page.locator('#gPlayers').fill('4');
  await page.locator('#gWorm').fill('3');
  await page.locator('#gSeed').fill('654321');
  await page.locator('#doGenerate').click();
  const map = await readExportedMap(page, 'pares wormhole');
  const wormholes = map.routes.filter(r => r.type === 'wormhole');
  const used = new Set();
  expect(wormholes).toHaveLength(3);
  for (const route of wormholes) {
    const a = map.nodes.find(n => n.id === route.a);
    const b = map.nodes.find(n => n.id === route.b);
    expect(a && b).toBeTruthy();
    expect(a.type).toBe('planet');
    expect(b.type).toBe('planet');
    expect(a.homeworld).not.toBeTruthy();
    expect(b.homeworld).not.toBeTruthy();
    expect(used.has(route.a)).toBeFalsy();
    expect(used.has(route.b)).toBeFalsy();
    used.add(route.a);
    used.add(route.b);
  }
});

test('96 Generated graph integrity: no self-routes, duplicate edges or dangling endpoints', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gCount').fill('36');
  await page.locator('#gGroups').fill('6');
  await page.locator('#gPlayers').fill('3');
  await page.locator('#gSeed').fill('112233');
  await page.locator('#doGenerate').click();
  const map = await readExportedMap(page, 'integridade da rede gerada');
  const ids = new Set(map.nodes.map(n => n.id));
  const edges = new Set();
  expect(ids.size).toBe(map.nodes.length);
  for (const route of map.routes) {
    expect(ids.has(route.a)).toBeTruthy();
    expect(ids.has(route.b)).toBeTruthy();
    expect(route.a).not.toBe(route.b);
    const key = [route.a, route.b].sort().join('|');
    expect(edges.has(key)).toBeFalsy();
    edges.add(key);
  }
});

test('97 JSON roundtrip: non-planet node types and route metadata survive import/export', async ({ page }) => {
  const fixture = smallMap([
    { id: 'p1', name: 'Planeta Um', x: 100, y: 100, type: 'planet', owner: 'neutral', value: 2, note: 'capital regional' },
    { id: 'd1', name: 'Espaço Vazio', x: 260, y: 100, type: 'deep', owner: 'neutral', value: 0 },
    { id: 'n1', name: 'Nebulosa', x: 420, y: 100, type: 'nebula', owner: 'neutral', value: 0 },
    { id: 'a1', name: 'Cinturão', x: 580, y: 100, type: 'asteroid', owner: 'neutral', value: 0 },
    { id: 's1', name: 'Estação', x: 740, y: 100, type: 'station', owner: 'neutral', value: 0 }
  ], [
    { a: 'p1', b: 'd1', cost: 2, type: 'normal', lane: 'Hydian Way' },
    { a: 'd1', b: 'n1', cost: 1, type: 'risky' },
    { a: 'n1', b: 'a1', cost: 3, type: 'normal' },
    { a: 'a1', b: 's1', cost: 1, type: 'normal' }
  ]);
  await uploadMapFixture(page, fixture, 'tipos-de-nos.json');
  const exported = await readExportedMap(page, 'tipos de nos');
  expect(exported.nodes.map(n => [n.id, n.type]).sort()).toEqual(fixture.nodes.map(n => [n.id, n.type]).sort());
  expect(exported.routes.map(r => [r.a, r.b, r.cost, r.type, r.lane || null])).toEqual(
    fixture.routes.map(r => [r.a, r.b, r.cost, r.type, r.lane || null])
  );
});

test('98 Random elements: adding objects preserves all original nodes and routes', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await readExportedMap(page, 'antes dos elementos');
  await clickOrganizedControl(page, 'Editar', '#openElementsMenu');
  await page.locator('#randomDeepCount').fill('1');
  await page.locator('#randomNebulaCount').fill('1');
  await page.locator('#randomAsteroidCount').fill('1');
  await page.locator('#randomStationCount').fill('1');
  await page.locator('#addRandomElements').click();
  const after = await readExportedMap(page, 'depois dos elementos');
  const afterIds = new Set(after.nodes.map(n => n.id));
  for (const node of before.nodes) expect(afterIds.has(node.id)).toBeTruthy();
  const edgeKey = r => [r.a, r.b].sort().join('|') + ':' + r.type + ':' + r.cost;
  const afterEdges = new Set(after.routes.map(edgeKey));
  for (const route of before.routes) expect(afterEdges.has(edgeKey(route))).toBeTruthy();
  for (const type of ['deep', 'nebula', 'asteroid', 'station']) {
    expect(after.nodes.filter(n => n.type === type).length).toBe(before.nodes.filter(n => n.type === type).length + 1);
  }
});

test('99 Empty-node cleanup: deleting a transit point reconnects its neighbors', async ({ page }) => {
  const fixture = smallMap([
    { id: 'left', name: 'Left', x: 100, y: 100, type: 'planet', owner: 'neutral', value: 1 },
    { id: 'gap', name: 'Gap', x: 300, y: 100, type: 'deep', owner: 'neutral', value: 0 },
    { id: 'right', name: 'Right', x: 500, y: 100, type: 'planet', owner: 'neutral', value: 1 }
  ], [{ a: 'left', b: 'gap', cost: 1, type: 'normal' }, { a: 'gap', b: 'right', cost: 1, type: 'normal' }]);
  await uploadMapFixture(page, fixture, 'limpeza-espaco-vazio.json');
  await clickOrganizedControl(page, 'Editar', '#deleteEmpty');
  const map = await readExportedMap(page, 'apos excluir espaco vazio');
  expect(map.nodes.map(n => n.id).sort()).toEqual(['left', 'right']);
  expect(map.routes.some(r => [r.a, r.b].includes('left') && [r.a, r.b].includes('right'))).toBeTruthy();
});

test('100 History integrity: undo restores deleted transit node and original edges', async ({ page }) => {
  const fixture = smallMap([
    { id: 'left', name: 'Left', x: 100, y: 100, type: 'planet', owner: 'neutral', value: 1 },
    { id: 'gap', name: 'Gap', x: 300, y: 100, type: 'deep', owner: 'neutral', value: 0 },
    { id: 'right', name: 'Right', x: 500, y: 100, type: 'planet', owner: 'neutral', value: 1 }
  ], [{ a: 'left', b: 'gap', cost: 2, type: 'normal' }, { a: 'gap', b: 'right', cost: 3, type: 'risky' }]);
  await uploadMapFixture(page, fixture, 'undo-espaco-vazio.json');
  await clickOrganizedControl(page, 'Editar', '#deleteEmpty');
  await expect(page.locator('#svg g.node')).toHaveCount(2);
  await page.locator('#undo').click();
  const restored = await readExportedMap(page, 'espaco vazio restaurado');
  expect(restored.nodes.map(n => n.id).sort()).toEqual(['gap', 'left', 'right']);
  expect(restored.routes.map(r => [r.a, r.b, r.cost, r.type])).toEqual([
    ['left', 'gap', 2, 'normal'],
    ['gap', 'right', 3, 'risky']
  ]);
});

test('101 Variant structure: resized variant keeps valid routes and requested wormhole count', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await clickOrganizedControl(page, 'Mapa', '#createVariantOpen');
  await page.locator('#variantPlanets').fill('40');
  await page.locator('#variantWormholes').fill('2');
  await page.locator('#variantRouteChanges').fill('1');
  await page.locator('#variantPlanetChanges').fill('1');
  await page.locator('#createVariant').click();
  const map = await readExportedMap(page, 'variante ampliada');
  expect(map.nodes.filter(n => n.type === 'planet')).toHaveLength(40);
  expect(map.routes.filter(r => r.type === 'wormhole')).toHaveLength(2);
  const ids = new Set(map.nodes.map(n => n.id));
  for (const route of map.routes) {
    expect(ids.has(route.a)).toBeTruthy();
    expect(ids.has(route.b)).toBeTruthy();
    expect(route.a).not.toBe(route.b);
  }
});

// 102–131: Organized menus, dialogs, generator controls and visible actions.
test('102 Menu Arquivo: all file controls are reachable inside the menu', async ({ page }) => {
  await openOrganizedMenu(page, 'Arquivo');
  for (const selector of ['#export', '#import', '#save', '#load', '#themeSelect']) {
    await expect(page.locator(selector)).toBeVisible();
  }
});

test('103 Menu Mapa: preset, load, gallery and variant controls are reachable', async ({ page }) => {
  await openOrganizedMenu(page, 'Mapa');
  for (const selector of ['#preset', '#reset', '#galleryBtn', '#createVariantOpen']) {
    await expect(page.locator(selector)).toBeVisible();
  }
});

test('104 Menu Gerar: quick generation and procedural setup controls are reachable', async ({ page }) => {
  await openOrganizedMenu(page, 'Gerar');
  for (const selector of ['#quickPreset', '#quickEra', '#quickGenerate', '#generateBtn']) {
    await expect(page.locator(selector)).toBeVisible();
  }
});

test('105 Menu Editar: cleanup, elements and wormhole controls are reachable', async ({ page }) => {
  await openOrganizedMenu(page, 'Editar');
  for (const selector of ['#deleteEmpty', '#deleteIsolated', '#openElementsMenu', '#randomWormholes', '#addRandomWormholes', '#wormholeCount', '#untangleBtn']) {
    await expect(page.locator(selector)).toBeVisible();
  }
});

test('106 Menu Visualizar: layer, navigation, selection and export controls are reachable', async ({ page }) => {
  await openOrganizedMenu(page, 'Visualizar');
  for (const selector of ['#planetOnlyView', '#toggleWormholes', '#zoomIn', '#zoomOut', '#fit', '#gridToggle', '#sectorToggle', '#editSectors', '#measureMode', '#groupTools', '#iconExport', '#labels', '#lanes', '#findPlanet']) {
    await expect(page.locator(selector)).toBeVisible();
  }
});

test('107 Menu Analisar: connectivity action is reachable', async ({ page }) => {
  await openOrganizedMenu(page, 'Analisar');
  await expect(page.locator('#connectivityBtn')).toBeVisible();
});

test('108 Organized menu: clicking an open menu heading closes it', async ({ page }) => {
  const summary = page.locator('.ux-menu > summary').filter({ hasText: /^Visualizar$/ });
  const details = summary.locator('xpath=..');
  await openOrganizedMenu(page, 'Visualizar');
  await expect(details).toHaveAttribute('open', '');
  await summary.click();
  await expect.poll(() => details.evaluate(el => el.open)).toBe(false);
});

test('109 Legacy mode: Organized menu bar disappears and original controls return', async ({ page }) => {
  await page.locator('#uxMode').selectOption('legacy');
  await expect(page.locator('body')).toHaveClass(/ux-legacy/);
  await expect(page.locator('.ux-menubar')).toHaveCount(0);
  await expect(page.locator('#preset')).toBeVisible();
  await expect(page.locator('#quickGenerate')).toBeVisible();
  await expect(page.locator('#tools')).toBeVisible();
});

test('110 Theme control: selecting a faction theme updates the document theme', async ({ page }) => {
  await openOrganizedMenu(page, 'Arquivo');
  await page.locator('#themeSelect').selectOption('rebel');
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'rebel');
  await openOrganizedMenu(page, 'Arquivo');
  await page.locator('#themeSelect').selectOption('imperial');
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'imperial');
});

test('111 JSON export dialog: cancel closes without downloading', async ({ page }) => {
  await loadPreset(page, 'blank');
  await clickOrganizedControl(page, 'Arquivo', '#export');
  await expect(page.locator('#exportNameDialog')).toBeVisible();
  await page.locator('#cancelExportName').click();
  await expect(page.locator('#exportNameDialog')).toBeHidden();
});

test('112 JSON export dialog: empty map name is rejected and dialog remains open', async ({ page }) => {
  await loadPreset(page, 'blank');
  await clickOrganizedControl(page, 'Arquivo', '#export');
  await page.locator('#exportMapName').fill('   ');
  await page.locator('#confirmExportName').click();
  await expect(page.locator('#exportNameDialog')).toBeVisible();
  await expect(page.locator('#status')).toContainText(/Digite um nome para o mapa/i);
});

test('113 JSON export dialog: valid name produces a correctly named download', async ({ page }) => {
  await loadPreset(page, 'blank');
  await clickOrganizedControl(page, 'Arquivo', '#export');
  await page.locator('#exportMapName').fill('Teste Menu Arquivo');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#confirmExportName').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('teste-menu-arquivo.json');
  await expect(page.locator('#exportNameDialog')).toBeHidden();
});

test('114 Elements dialog: opens from Editar and closes without changing the map', async ({ page }) => {
  await loadPreset(page, 'blank');
  await clickOrganizedControl(page, 'Editar', '#openElementsMenu');
  await expect(page.locator('#elementsMenu')).toBeVisible();
  await page.locator('#closeElementsMenu').click();
  await expect(page.locator('#elementsMenu')).toBeHidden();
  await expect(page.locator('#svg g.node')).toHaveCount(0);
});

test('115 Elements dialog: random additions create each requested object type', async ({ page }) => {
  await loadPreset(page, 'blank');
  await clickOrganizedControl(page, 'Editar', '#openElementsMenu');
  await page.locator('#randomDeepCount').fill('1');
  await page.locator('#randomNebulaCount').fill('1');
  await page.locator('#randomAsteroidCount').fill('1');
  await page.locator('#randomStationCount').fill('1');
  await page.locator('#addRandomElements').click();
  await expect(page.locator('#elementsMenu')).toBeHidden();
  const map = await readExportedMap(page, 'elementos aleatorios por menu');
  for (const type of ['deep', 'nebula', 'asteroid', 'station']) {
    expect(map.nodes.filter(n => n.type === type)).toHaveLength(1);
  }
});

test('116 Elements dialog: zero quantities do not mutate the map', async ({ page }) => {
  await loadPreset(page, 'blank');
  await clickOrganizedControl(page, 'Editar', '#openElementsMenu');
  await page.locator('#addRandomElements').click();
  await expect(page.locator('#status')).toContainText(/Informe uma quantidade maior que zero/i);
  await expect(page.locator('#elementsMenu')).toBeVisible();
  await expect(page.locator('#svg g.node')).toHaveCount(0);
});

test('117 Gallery dialog: opens with campaign cards and closes cleanly', async ({ page }) => {
  await clickOrganizedControl(page, 'Mapa', '#galleryBtn');
  await expect(page.locator('#gallery')).toBeVisible();
  await expect(page.locator('#galleryGrid button').first()).toBeVisible();
  expect(await page.locator('#galleryGrid button').count()).toBeGreaterThan(10);
  await page.locator('#closeGallery').click();
  await expect(page.locator('#gallery')).toBeHidden();
});

test('118 Gallery selection: choosing a campaign opens its variant settings', async ({ page }) => {
  await clickOrganizedControl(page, 'Mapa', '#galleryBtn');
  const firstCard = page.locator('#galleryGrid button').first();
  await expect(firstCard).toBeVisible();
  await firstCard.click();
  await expect(page.locator('#variantDialog')).toBeVisible();
  await expect(page.locator('#variantTitle')).not.toBeEmpty();
});

test('119 Current-map variant: dialog reflects the loaded map size', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await clickOrganizedControl(page, 'Mapa', '#createVariantOpen');
  await expect(page.locator('#variantDialog')).toBeVisible();
  await expect(page.locator('#variantPlanets')).toHaveValue('32');
  await expect(page.locator('#variantSummary')).toContainText('32 planetas');
});

test('120 Variant settings: changing size updates the visible summary', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await clickOrganizedControl(page, 'Mapa', '#createVariantOpen');
  await page.locator('#variantPlanets').fill('40');
  await expect(page.locator('#variantSummary')).toContainText('40 planetas');
  await page.locator('#variantWormholes').fill('2');
  await expect(page.locator('#variantSummary')).toContainText('2 wormholes');
});

test('121 Variant dialog: close button dismisses the dialog without changing the map', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await page.locator('#svg g.node').count();
  await clickOrganizedControl(page, 'Mapa', '#createVariantOpen');
  await page.locator('#closeVariant').click();
  await expect(page.locator('#variantDialog')).toBeHidden();
  await expect(page.locator('#svg g.node')).toHaveCount(before);
});

test('122 Generator dialog: opens and closes without replacing the current map', async ({ page }) => {
  const before = await page.locator('#svg g.node').count();
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await expect(page.locator('#generator')).toBeVisible();
  await page.locator('#closeGen').click();
  await expect(page.locator('#generator')).toBeHidden();
  await expect(page.locator('#svg g.node')).toHaveCount(before);
});

test('123 Generator templates: balanced template fills its expected campaign settings', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('[data-template="balanced"]').click();
  await expect(page.locator('#gName')).toHaveValue('Balanced Strategic · 48 planetas');
  await expect(page.locator('#gCount')).toHaveValue('48');
  await expect(page.locator('#gGroups')).toHaveValue('6');
  await expect(page.locator('#gLayout')).toHaveValue('crossed');
  await expect(page.locator('#gWorm')).toHaveValue('1');
});

test('124 Generator templates: large campaign template selects the maximum map size', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('[data-template="large"]').click();
  await expect(page.locator('#gName')).toHaveValue('Grande campanha');
  await expect(page.locator('#gCount')).toHaveValue('120');
  await expect(page.locator('#gPlayers')).toHaveValue('2');
  await expect(page.locator('#gLayout')).toHaveValue('radial');
});

test('125 Generator seed control: new seed changes the configured seed value', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gSeed').fill('42');
  await page.locator('#newSeed').click();
  await expect.poll(() => page.locator('#gSeed').inputValue()).not.toBe('42');
  const seed = Number(await page.locator('#gSeed').inputValue());
  expect(Number.isInteger(seed) && seed >= 0 && seed <= 4294967295).toBeTruthy();
});

test('126 Generator sliders: changing density updates its percentage output', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gDensity').fill('72');
  await expect(page.locator('#densityOut')).toHaveText('72%');
  await page.locator('#gFlanks').fill('18');
  await expect(page.locator('#flankOut')).toHaveText('18%');
  await page.locator('#gSpread').fill('130');
  await expect(page.locator('#spreadOut')).toHaveText('130%');
});

test('127 Generator validation: invalid planet count is blocked by form constraints', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gCount').fill('7');
  const valid = await page.locator('#gCount').evaluate(el => el.checkValidity());
  expect(valid).toBeFalsy();
  await page.locator('#doGenerate').click();
  await expect(page.locator('#generator')).toBeVisible();
  await expect(page.locator('#svg g.node')).toHaveCount(32);
});

test('128 Generator submit: valid custom configuration opens a connected 24-planet map', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gName').fill('Campanha de validação');
  await page.locator('#gCount').fill('24');
  await page.locator('#gGroups').fill('4');
  await page.locator('#gPlayers').fill('3');
  await page.locator('#gLayout').selectOption('crossed');
  await page.locator('#gSeed').fill('778899');
  await page.locator('#doGenerate').click();
  await expect(page.locator('#generator')).toBeHidden();
  await expect(page.locator('#svg g.node')).toHaveCount(24);
  const map = await readExportedMap(page, 'campanha customizada');
  expect(map.nodes.filter(n => n.type === 'planet')).toHaveLength(24);
  expect(await graphComponents(map)).toBe(1);
  await expect(page.locator('#status')).toContainText(/exportado em JSON/i);
});

test('129 Quick generation: selected crossed-40 preset creates exactly 40 planets', async ({ page }) => {
  await openOrganizedMenu(page, 'Gerar');
  await page.locator('#quickPreset').selectOption('crossed40');
  await page.locator('#quickEra').selectOption('galacticCivilWar');
  await page.locator('#quickGenerate').click();
  await expect.poll(() => metric(page, 0)).toBe(40);
  await expect(page.locator('#status')).toContainText(/Geração rápida concluída/i);
  const map = await readExportedMap(page, 'geracao rapida');
  expect(await graphComponents(map)).toBe(1);
});

test('130 Connectivity analysis: connected Dimitry Gambit is approved without mutation', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await readExportedMap(page, 'antes da analise de conectividade');
  await clickOrganizedControl(page, 'Analisar', '#connectivityBtn');
  await expect(page.locator('#status')).toContainText(/Teste aprovado:/i);
  await expect(page.locator('#analysis')).toContainText(/APROVADO/i);
  const after = await readExportedMap(page, 'depois da analise de conectividade');
  expect(after.nodes.map(n => n.id).sort()).toEqual(before.nodes.map(n => n.id).sort());
  expect(after.routes).toEqual(before.routes);
});

test('131 Untangle action: reorganizes a map without losing nodes or route endpoints', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await readExportedMap(page, 'antes do untangle');
  await clickOrganizedControl(page, 'Editar', '#untangleBtn');
  const after = await readExportedMap(page, 'depois do untangle');
  expect(after.nodes.map(n => n.id).sort()).toEqual(before.nodes.map(n => n.id).sort());
  const endpoints = routes => routes.map(r => [r.a, r.b, r.type].sort().join('|')).sort();
  expect(endpoints(after.routes)).toEqual(endpoints(before.routes));
});


// 132–181: final interaction, editor-state, context-menu and export regression checks.
test('132 Tool state: Select mode becomes the active editing tool', async ({ page }) => {
  await page.locator('[data-mode="planet"]').click();
  await page.locator('[data-mode="select"]').click();
  await expect(page.locator('[data-mode="select"]')).toHaveClass(/active/);
  await expect(page.locator('[data-mode="planet"]')).not.toHaveClass(/active/);
});

test('133 Tool state: Planet mode becomes active and remains selectable', async ({ page }) => {
  await page.locator('[data-mode="planet"]').click();
  await expect(page.locator('[data-mode="planet"]')).toHaveClass(/active/);
  await expect(page.locator('[data-mode="select"]')).not.toHaveClass(/active/);
});

test('134 Tool state: Route mode becomes active without changing map data', async ({ page }) => {
  const before = await readExportedMap(page, 'antes do modo rota');
  await page.locator('[data-mode="route"]').click();
  await expect(page.locator('[data-mode="route"]')).toHaveClass(/active/);
  const after = await readExportedMap(page, 'depois do modo rota');
  expect(after.nodes).toEqual(before.nodes);
  expect(after.routes).toEqual(before.routes);
});

test('135 Tool state: Wormhole mode becomes active without changing map data', async ({ page }) => {
  const before = await readExportedMap(page, 'antes do modo wormhole');
  await page.locator('[data-mode="wormhole"]').click();
  await expect(page.locator('[data-mode="wormhole"]')).toHaveClass(/active/);
  const after = await readExportedMap(page, 'depois do modo wormhole');
  expect(after.nodes).toEqual(before.nodes);
  expect(after.routes).toEqual(before.routes);
});

test('136 Tool state: Path mode becomes active without changing map data', async ({ page }) => {
  const before = await readExportedMap(page, 'antes do modo percurso');
  await page.locator('[data-mode="path"]').click();
  await expect(page.locator('[data-mode="path"]')).toHaveClass(/active/);
  const after = await readExportedMap(page, 'depois do modo percurso');
  expect(after.nodes).toEqual(before.nodes);
  expect(after.routes).toEqual(before.routes);
});

test('137 Layer control: planet labels can be hidden and restored', async ({ page }) => {
  await openOrganizedMenu(page, 'Visualizar');
  const labels = page.locator('#labels');
  await expect(labels).toBeChecked();
  await labels.uncheck();
  await expect(labels).not.toBeChecked();
  await labels.check();
  await expect(labels).toBeChecked();
});

test('138 Layer control: major-lane visibility can be toggled both ways', async ({ page }) => {
  await openOrganizedMenu(page, 'Visualizar');
  const lanes = page.locator('#lanes');
  await expect(lanes).toBeChecked();
  await lanes.uncheck();
  await expect(lanes).not.toBeChecked();
  await lanes.check();
  await expect(lanes).toBeChecked();
});

test('139 Layer control: sector visibility toggles without changing sector data', async ({ page }) => {
  const before = await readExportedMap(page, 'setores antes da alternancia');
  await openOrganizedMenu(page, 'Visualizar');
  const toggle = page.locator('#sectorToggle');
  await toggle.click();
  await expect(toggle).not.toHaveClass(/active/);
  await openOrganizedMenu(page, 'Visualizar');
  await toggle.click();
  await expect(toggle).toHaveClass(/active/);
  const after = await readExportedMap(page, 'setores depois da alternancia');
  expect(after.sectors).toEqual(before.sectors);
  expect(after.nodes).toEqual(before.nodes);
});

test('140 Precision control: measurement mode can be enabled and disabled', async ({ page }) => {
  await openOrganizedMenu(page, 'Visualizar');
  const measure = page.locator('#measureMode');
  await measure.click();
  await expect(measure).toHaveClass(/active/);
  await openOrganizedMenu(page, 'Visualizar');
  await measure.click();
  await expect(measure).not.toHaveClass(/active/);
});

test('141 Group controls: group panel opens and closes without changing map data', async ({ page }) => {
  const before = await readExportedMap(page, 'antes do painel de grupo');
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  await expect(page.locator('#groupPanel')).toBeVisible();
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  await expect(page.locator('#groupPanel')).toBeHidden();
  const after = await readExportedMap(page, 'depois do painel de grupo');
  expect(after.nodes).toEqual(before.nodes);
  expect(after.routes).toEqual(before.routes);
});

test('142 Group controls: clearing an empty selection is safe', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  await page.locator('#clearSelection').click();
  await expect(page.locator('#groupStatus')).toContainText(/Seleção limpa|nenhum/i);
  await expect(page.locator('#svg g.node')).toHaveCount(3);
});

test('143 Navigation: zoom in changes the SVG viewBox', async ({ page }) => {
  const before = await page.locator('#svg').getAttribute('viewBox');
  await clickOrganizedControl(page, 'Visualizar', '#zoomIn');
  await expect.poll(() => page.locator('#svg').getAttribute('viewBox')).not.toBe(before);
});

test('144 Navigation: zoom out changes the SVG viewBox', async ({ page }) => {
  const before = await page.locator('#svg').getAttribute('viewBox');
  await clickOrganizedControl(page, 'Visualizar', '#zoomOut');
  await expect.poll(() => page.locator('#svg').getAttribute('viewBox')).not.toBe(before);
});

test('145 Navigation: fit command keeps the SVG viewBox valid', async ({ page }) => {
  await clickOrganizedControl(page, 'Visualizar', '#zoomIn');
  await clickOrganizedControl(page, 'Visualizar', '#fit');
  const viewBox = await page.locator('#svg').getAttribute('viewBox');
  expect(viewBox).toMatch(/^-?\d+(\.\d+)?\s+-?\d+(\.\d+)?\s+\d+(\.\d+)?\s+\d+(\.\d+)?$/);
});

test('146 Preset: crossed-corridors map loads a non-empty connected graph', async ({ page }) => {
  await loadPreset(page, 'corredores');
  expect(await metric(page, 0)).toBeGreaterThan(0);
  const map = await readExportedMap(page, 'corredores');
  expect(await graphComponents(map)).toBe(1);
});

test('147 Preset: fortified-frontiers map loads a non-empty connected graph', async ({ page }) => {
  await loadPreset(page, 'fronteiras');
  expect(await metric(page, 0)).toBeGreaterThan(0);
  const map = await readExportedMap(page, 'fronteiras');
  expect(await graphComponents(map)).toBe(1);
});

test('148 Preset: maneuver-ring map loads a non-empty connected graph', async ({ page }) => {
  await loadPreset(page, 'anel');
  expect(await metric(page, 0)).toBeGreaterThan(0);
  const map = await readExportedMap(page, 'anel');
  expect(await graphComponents(map)).toBe(1);
});

test('149 Preset: first randomized campaign preset loads valid unique node IDs', async ({ page }) => {
  await loadPreset(page, 'map01');
  const ids = await page.locator('#svg g.node').evaluateAll(nodes => nodes.map(n => n.dataset.nodeId));
  expect(ids.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
});

test('150 Cleanup: removing empty transit points preserves planet identities', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await page.locator('#svg g.node').evaluateAll(nodes => nodes.filter(n => n.dataset.nodeType === 'planet').map(n => n.dataset.nodeId).sort());
  await clickOrganizedControl(page, 'Editar', '#deleteEmpty');
  const after = await page.locator('#svg g.node').evaluateAll(nodes => nodes.filter(n => n.dataset.nodeType === 'planet').map(n => n.dataset.nodeId).sort());
  expect(after).toEqual(before);
});

test('151 Cleanup: removing isolated points preserves the connected campaign graph', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await readExportedMap(page, 'antes de remover isolados');
  await clickOrganizedControl(page, 'Editar', '#deleteIsolated');
  const after = await readExportedMap(page, 'depois de remover isolados');
  expect(after.nodes.map(n => n.id).sort()).toEqual(before.nodes.map(n => n.id).sort());
  expect(await graphComponents(after)).toBe(1);
});

test('152 Wormholes: randomization honors the requested pair count', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('2');
  await clickOrganizedControl(page, 'Editar', '#randomWormholes');
  await expect.poll(() => metric(page, 4)).toBe(2);
  const map = await readExportedMap(page, 'wormholes randomizados');
  expect(map.routes.filter(r => r.type === 'wormhole')).toHaveLength(2);
});

test('153 Wormholes: adding random wormholes preserves all existing planets', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const before = await readExportedMap(page, 'antes de adicionar wormholes');
  await openOrganizedMenu(page, 'Editar');
  await page.locator('#wormholeCount').fill('1');
  await clickOrganizedControl(page, 'Editar', '#addRandomWormholes');
  const after = await readExportedMap(page, 'depois de adicionar wormholes');
  expect(after.nodes.map(n => n.id).sort()).toEqual(before.nodes.map(n => n.id).sort());
  expect(after.routes.filter(r => r.type === 'wormhole').length).toBeGreaterThan(before.routes.filter(r => r.type === 'wormhole').length);
});

test('154 Theme: mercenary theme is applied and retained in the selector', async ({ page }) => {
  await clickOrganizedControl(page, 'Arquivo', '#themeSelect');
  await page.locator('#themeSelect').selectOption('mercenary');
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'mercenary');
  await expect(page.locator('#themeSelect')).toHaveValue('mercenary');
});

test('155 Theme: night theme can be restored from another faction theme', async ({ page }) => {
  await openOrganizedMenu(page, 'Arquivo');
  await page.locator('#themeSelect').selectOption('imperial');
  await page.locator('#themeSelect').selectOption('night');
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'night');
});

test('156 Planet finder: options are populated from the loaded map', async ({ page }) => {
  await openOrganizedMenu(page, 'Visualizar');
  const options = await page.locator('#findPlanet option').count();
  expect(options).toBeGreaterThan(1);
  await expect(page.locator('#findPlanet')).toBeVisible();
});

test('157 Planet finder: selecting a valid option does not alter map topology', async ({ page }) => {
  await openOrganizedMenu(page, 'Visualizar');
  const before = await readExportedMap(page, 'antes de localizar planeta');
  const value = await page.locator('#findPlanet option').nth(1).getAttribute('value');
  expect(value).toBeTruthy();
  await openOrganizedMenu(page, 'Visualizar');
  await page.locator('#findPlanet').selectOption(value);
  const after = await readExportedMap(page, 'depois de localizar planeta');
  expect(after.nodes.map(n => n.id).sort()).toEqual(before.nodes.map(n => n.id).sort());
  expect(after.routes).toEqual(before.routes);
});

test('158 Context menu: adding a planet creates exactly one planet node', async ({ page }) => {
  await loadPreset(page, 'blank');
  await rightClickMapCoordinates(page, 500, 400);
  await expect(page.locator('#mapContextMenu')).toBeVisible();
  await page.locator('[data-context-type="planet"]').click();
  const map = await readExportedMap(page, 'planeta pelo menu contextual');
  expect(map.nodes.filter(n => n.type === 'planet')).toHaveLength(1);
  await expect(page.locator('#mapContextMenu')).toBeHidden();
});

test('159 Context menu: adding a transit point creates the requested node type', async ({ page }) => {
  await loadPreset(page, 'blank');
  await rightClickMapCoordinates(page, 500, 400);
  await page.locator('[data-context-type="deep"]').click();
  const map = await readExportedMap(page, 'transito pelo menu contextual');
  expect(map.nodes.filter(n => n.type === 'deep')).toHaveLength(1);
});

test('160 Context menu: adding a nebula creates the requested node type', async ({ page }) => {
  await loadPreset(page, 'blank');
  await rightClickMapCoordinates(page, 500, 400);
  await page.locator('[data-context-type="nebula"]').click();
  const map = await readExportedMap(page, 'nebulosa pelo menu contextual');
  expect(map.nodes.filter(n => n.type === 'nebula')).toHaveLength(1);
});

test('161 Context menu: adding an asteroid belt creates the requested node type', async ({ page }) => {
  await loadPreset(page, 'blank');
  await rightClickMapCoordinates(page, 500, 400);
  await page.locator('[data-context-type="asteroid"]').click();
  const map = await readExportedMap(page, 'cinturao pelo menu contextual');
  expect(map.nodes.filter(n => n.type === 'asteroid')).toHaveLength(1);
});

test('162 Context menu: adding a station creates the requested node type', async ({ page }) => {
  await loadPreset(page, 'blank');
  await rightClickMapCoordinates(page, 500, 400);
  await page.locator('[data-context-type="station"]').click();
  const map = await readExportedMap(page, 'estacao pelo menu contextual');
  expect(map.nodes.filter(n => n.type === 'station')).toHaveLength(1);
});

test('163 Context menu: close button hides the menu after opening on empty space', async ({ page }) => {
  await loadPreset(page, 'blank');
  await rightClickMapCoordinates(page, 500, 400);
  await expect(page.locator('#mapContextMenu')).toBeVisible();
  await page.locator('#contextMenuClose').click();
  await expect(page.locator('#mapContextMenu')).toBeHidden();
});

test('164 Context menu: Escape closes the menu after opening on empty space', async ({ page }) => {
  await loadPreset(page, 'blank');
  await rightClickMapCoordinates(page, 500, 400);
  await expect(page.locator('#mapContextMenu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#mapContextMenu')).toBeHidden();
});

test('165 Context menu: outside click closes the menu without adding a node', async ({ page }) => {
  await loadPreset(page, 'blank');
  await rightClickMapCoordinates(page, 500, 400);
  await expect(page.locator('#mapContextMenu')).toBeVisible();
  await page.locator('#status').click();
  await expect(page.locator('#mapContextMenu')).toBeHidden();
  await expect(page.locator('#svg g.node')).toHaveCount(0);
});

test('166 Context menu: selecting a planet exposes remove, route and wormhole actions', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await rightClickMapCoordinates(page, 100, 100);
  await expect(page.locator('#contextRemoveNode')).toBeVisible();
  await expect(page.locator('#contextCreateRoute')).toBeVisible();
  await expect(page.locator('#contextCreateWormhole')).toBeVisible();
});

test('167 Context menu: removing a selected node also removes its incident routes', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await rightClickMapCoordinates(page, 100, 100);
  await expect(page.locator('#contextRemoveNode')).toBeVisible();
  await page.locator('#contextRemoveNode').click();
  const map = await readExportedMap(page, 'remocao contextual de no');
  expect(map.nodes.map(n => n.id)).not.toContain('a');
  expect(map.routes.every(r => r.a !== 'a' && r.b !== 'a')).toBeTruthy();
  expect(map.nodes).toHaveLength(2);
});

test('168 Context menu: sector edit mode exposes sector-specific actions', async ({ page }) => {
  await uploadMapFixture(page, sixPlanetSectorMap());
  await clickOrganizedControl(page, 'Visualizar', '#editSectors');
  const map = await readExportedMap(page, 'antes do menu contextual de setor');
  const sector = map.sectors[0];
  await rightClickMapCoordinates(page, sector.x, sector.y);
  await expect(page.locator('#contextRename')).toBeVisible();
  await expect(page.locator('#contextDeleteSector')).toBeVisible();
});

test('169 Group clipboard: copying a selected group does not mutate the source map', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await selectFirstTwoNodes(page);
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  const before = await readExportedMap(page, 'antes de copiar grupo');
  await page.locator('#copyGroup').click();
  const after = await readExportedMap(page, 'depois de copiar grupo');
  expect(after.nodes).toEqual(before.nodes);
  expect(after.routes).toEqual(before.routes);
});

test('170 Group clipboard: pasting a copied group creates fresh node identities', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await selectFirstTwoNodes(page);
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  await page.locator('#copyGroup').click();
  await page.locator('#pasteGroup').click();
  const map = await readExportedMap(page, 'grupo colado');
  expect(map.nodes.length).toBeGreaterThan(3);
  expect(new Set(map.nodes.map(n => n.id)).size).toBe(map.nodes.length);
});

test('171 Group clipboard: paste preserves the original nodes', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await selectFirstTwoNodes(page);
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  await page.locator('#copyGroup').click();
  await page.locator('#pasteGroup').click();
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  for (const id of before) expect(after).toContain(id);
});

test('172 Group transform: mirror with no selection does not change node coordinates', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.getAttribute('transform')));
  await page.locator('#mirrorH').click();
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.getAttribute('transform')));
  expect(after).toEqual(before);
});

test('173 Group transform: rotate with no selection does not change node coordinates', async ({ page }) => {
  await uploadMapFixture(page, smallMap());
  await clickOrganizedControl(page, 'Visualizar', '#groupTools');
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.getAttribute('transform')));
  await page.locator('#rotateGroup').click();
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.getAttribute('transform')));
  expect(after).toEqual(before);
});

test('174 History: undo button is disabled before any map edit', async ({ page }) => {
  await expect(page.locator('#undo')).toBeDisabled();
});

test('175 History: creating a planet enables undo and undo removes the created planet', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 140, 160);
  await expect(page.locator('#undo')).toBeEnabled();
  await page.locator('#undo').click();
  await expect(page.locator('#svg g.node')).toHaveCount(0);
});

test('176 History: redo restores a planet removed by undo', async ({ page }) => {
  await loadPreset(page, 'blank');
  await addPlanet(page, 140, 160);
  await page.locator('#undo').click();
  await expect(page.locator('#redo')).toBeEnabled();
  await page.locator('#redo').click();
  await expect(page.locator('#svg g.node')).toHaveCount(1);
});

test('177 JSON export: exported map contains nodes, routes and a valid root structure', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const map = await readExportedMap(page, 'exportacao final de estrutura');
  expect(Array.isArray(map.nodes)).toBeTruthy();
  expect(Array.isArray(map.routes)).toBeTruthy();
  expect(map.nodes.length).toBeGreaterThan(0);
  const ids = new Set(map.nodes.map(n => n.id));
  for (const route of map.routes) {
    expect(ids.has(route.a)).toBeTruthy();
    expect(ids.has(route.b)).toBeTruthy();
  }
});

test('178 PNG export: image export produces a downloadable PNG', async ({ page }) => {
  const downloadPromise = page.waitForEvent('download');
  await clickOrganizedControl(page, 'Visualizar', '#iconExport');
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.png$/i);
});

test('179 Generator dialog: opening it leaves the current map unchanged', async ({ page }) => {
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await expect(page.locator('#generator')).toBeVisible();
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  expect(after).toEqual(before);
});

test('180 Variant dialog: opening it leaves the current map unchanged', async ({ page }) => {
  const before = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  await clickOrganizedControl(page, 'Mapa', '#createVariantOpen');
  await expect(page.locator('#variantDialog')).toBeVisible();
  const after = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId).sort());
  expect(after).toEqual(before);
});

test('181 Final UI integrity: all primary Organized menus remain available after repeated navigation', async ({ page }) => {
  for (const menu of ['Arquivo', 'Mapa', 'Gerar', 'Editar', 'Visualizar', 'Analisar']) {
    await openOrganizedMenu(page, menu);
    const summary = page.locator('.ux-menubar .ux-menu > summary').getByText(menu, { exact: true });
    await expect(summary, `O menu Organized "${menu}" deve existir uma única vez`).toHaveCount(1);
    await expect(summary.locator('xpath=..')).toHaveCount(1);
  }
});


test('182 Strategic generator: exposes all three selectable generation profiles', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await expect(page.locator('#gStrategicProfile')).toBeVisible();
  await expect(page.locator('#gStrategicProfile option')).toHaveCount(3);
  await expect(page.locator('#gStrategicProfile')).toHaveValue('balanced');
});

test('183 Strategic generator: recommended planet sizes update the editable count', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  for (const size of ['20', '28', '32', '40', '48', '70', '100']) {
    await page.locator('#gStrategicSize').selectOption(size);
    await expect(page.locator('#gCount')).toHaveValue(size);
  }
});

test('184 Strategic generator: each profile applies its intended route parameters', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  const profile = page.locator('#gStrategicProfile');
  await profile.selectOption('balanced');
  await expect(page.locator('#gDensity')).toHaveValue('42');
  await expect(page.locator('#gFlanks')).toHaveValue('72');
  await expect(page.locator('#gRedundant')).toBeChecked();
  await expect(page.locator('#gHighways')).toHaveValue('1');
  await profile.selectOption('open');
  await expect(page.locator('#gDensity')).toHaveValue('48');
  await expect(page.locator('#gFlanks')).toHaveValue('94');
  await expect(page.locator('#gRedundant')).toBeChecked();
  await expect(page.locator('#gHighways')).toHaveValue('2');
  await profile.selectOption('tactical');
  await expect(page.locator('#gDensity')).toHaveValue('27');
  await expect(page.locator('#gFlanks')).toHaveValue('52');
  await expect(page.locator('#gRedundant')).not.toBeChecked();
  await expect(page.locator('#gHighways')).toHaveValue('1');
});

test('185 Strategic generator: Tactical profile generates a connected 32-planet map', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gStrategicProfile').selectOption('tactical');
  await page.locator('#gStrategicSize').selectOption('32');
  await page.locator('#gSeed').fill('320032');
  await page.locator('#doGenerate').click();
  const map = await readExportedMap(page, 'Balanced Strategic Tactical 32');
  expect(map.nodes.filter(n => n.type === 'planet')).toHaveLength(32);
  expect(map.generation.strategicProfile).toBe('tactical');
  expect(await graphComponents(map)).toBe(1);
});

test('186 Strategic generator: Open Frontiers generates a connected 20-planet map', async ({ page }) => {
  await clickOrganizedControl(page, 'Gerar', '#generateBtn');
  await page.locator('#gStrategicProfile').selectOption('open');
  await page.locator('#gStrategicSize').selectOption('20');
  await page.locator('#gSeed').fill('200020');
  await page.locator('#doGenerate').click();
  const map = await readExportedMap(page, 'Open Frontiers 20');
  expect(map.nodes.filter(n => n.type === 'planet')).toHaveLength(20);
  expect(map.generation.strategicProfile).toBe('open');
  expect(await graphComponents(map)).toBe(1);
});
