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
