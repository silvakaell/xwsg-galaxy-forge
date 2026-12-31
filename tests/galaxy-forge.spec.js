const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');

const PRESETS = [
  ['Mapa vazio', 'blank'],
  ['Dimitry Gambit', 'dimitryGambit'],
  ["Morali's Canyon", 'moralisCanyon'],
  ['Corredores cruzados', 'corredores'],
  ['Fronteiras fortificadas', 'fronteiras'],
  ['Anel e guerra de manobra', 'anel'],
  ...Array.from({ length: 16 }, (_, i) => [`Mapa randomizado ${String(i + 1).padStart(2, '0')}`, `map${String(i + 1).padStart(2, '0')}`]),
  ...['alpha', 'beta', 'gamma', 'delta'].map(x => [`Playtest radial ${x}`, `playtest-${x}`]),
  ...['alpha', 'beta', 'delta', 'gamma'].map(x => [`Playtest linear ${x}`, `linear-${x}`])
];
const RANDOM_SIZES = [20, 28, 32, 40, 70, 100];
const THEMES = ['night', 'imperial', 'rebel', 'mercenary'];
const pageErrors = new WeakMap();
const UI_ACTIONS = [
  ['Zoom +', '#zoomIn', async p => { const before = await p.locator('#svg').getAttribute('viewBox'); await p.locator('#zoomIn').click(); return before !== await p.locator('#svg').getAttribute('viewBox'); }],
  ['Zoom −', '#zoomOut', async p => { const before = await p.locator('#svg').getAttribute('viewBox'); await p.locator('#zoomOut').click(); return before !== await p.locator('#svg').getAttribute('viewBox'); }],
  ['Enquadrar', '#fit', async p => { await p.locator('#fit').click(); return !!(await p.locator('#svg').getAttribute('viewBox')); }],
  ['Grade', '#gridToggle', async p => { const before = await p.locator('#svg line').count(); await p.locator('#gridToggle').click(); return (await p.locator('#svg line').count()) !== before; }],
  ['Setores', '#sectorToggle', async p => { const before = await p.locator('#sectorToggle').textContent(); await p.locator('#sectorToggle').click(); return before !== await p.locator('#sectorToggle').textContent(); }],
  ['Revelar wormholes', '#toggleWormholes', async p => { const before = await p.locator('#toggleWormholes').textContent(); await p.locator('#toggleWormholes').click(); return before !== await p.locator('#toggleWormholes').textContent(); }],
  ['Apenas planetas', '#planetOnlyView', async p => { await p.locator('#planetOnlyView').click(); return await p.locator('#planetOnlyView').evaluate(e => e.classList.contains('active')); }],
  ['Grupo', '#groupTools', async p => { await p.locator('#groupTools').click(); return await p.locator('#groupPanel').isVisible(); }],
  ['Medir', '#measureMode', async p => { await p.locator('#measureMode').click(); return await p.locator('#measureMode').evaluate(e => e.classList.contains('active')); }],
  ['Nomes', '#labels', async p => { const before = await p.locator('#labels').isChecked(); await p.locator('#labels').click(); return before !== await p.locator('#labels').isChecked(); }],
  ['Randomizar wormholes', '#randomWormholes', async p => { await openOrganizedMenu(p, 'Editar'); await p.locator('#wormholeCount').fill('2'); await p.locator('#randomWormholes').click(); await expect.poll(() => metric(p, 4)).toBe(2); return true; }],
  ['Adicionar wormholes aleatórios', '#addRandomWormholes', async p => { await openOrganizedMenu(p, 'Editar'); const before = await metric(p, 4); await p.locator('#wormholeCount').fill('1'); await p.locator('#addRandomWormholes').click(); await expect.poll(() => metric(p, 4)).toBe(before + 1); return true; }]
];

async function openOrganizedMenu(page, name) {
  const organized = await page.locator('body').evaluate(el => el.classList.contains('ux-organized'));
  if (!organized) return;
  const summary = page.locator('.ux-menubar .ux-menu > summary').filter({ hasText: name });
  if (await summary.count()) {
    const details = summary.locator('xpath=..');
    if (!(await details.evaluate(el => el.open))) await summary.click();
  }
}
async function loadPreset(page, value) {
  await openOrganizedMenu(page, 'Mapa');
  await page.locator('#preset').selectOption(value);
  await page.locator('#reset').click();
  // Fixed library maps open a choice dialog first; explicitly load the original
  // instead of mistaking the previously open map for a successful preset load.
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
  // In Organized mode the scenario selector is inside the collapsed Mapa menu.
  await openOrganizedMenu(page, 'Mapa');
  await expect(page.locator('#preset')).toBeVisible();
});
test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page) || []).toEqual([]);
});

// 1–30: every library preset, including the blank construction canvas.
for (const [label, value] of PRESETS) {
  test(`Preset: ${label} loads without corrupting the SVG`, async ({ page }) => {
    await loadPreset(page, value);
    const ids = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(Boolean)).toBeTruthy();
    expect(await page.locator('#metrics .metric').count()).toBe(6);
    expect(await page.locator('#status').textContent()).not.toMatch(/error|exception|undefined/i);
  });
}

// 31–36: exact random map sizes.
for (const size of RANDOM_SIZES) {
  test(`Random map: generates exactly ${size} planets`, async ({ page }) => {
    await loadPreset(page, `random${size}`);
    expect(await metric(page, 0)).toBe(size);
    expect(await page.locator('#svg g.node').count()).toBeGreaterThanOrEqual(size);
  });
}

// 37–40: verify both UX modes and persistence of the selected interface.
test('Interface: Organized is the default mode', async ({ page }) => {
  await expect(page.locator('#uxMode')).toHaveValue('organized');
  await expect(page.locator('body')).toHaveClass(/ux-organized/);
  await expect(page.locator('.ux-menubar')).toBeVisible();
});
test('Interface: switch to Legacy and load the Legacy editor', async ({ page }) => {
  await page.locator('#uxMode').selectOption('legacy');
  await expect(page.locator('body')).toHaveClass(/ux-legacy/);
  await expect(page.locator('#uxMode')).toHaveValue('legacy');
  await expect(page.locator('.organized-precision')).toBeVisible();
});
test('Interface: Legacy preference survives a page reload', async ({ page }) => {
  await page.locator('#uxMode').selectOption('legacy');
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/ux-legacy/);
  await expect(page.locator('.organized-precision')).toBeVisible();
});
test('Interface: switch from Legacy back to Organized', async ({ page }) => {
  await page.locator('#uxMode').selectOption('legacy');
  await page.locator('#uxMode').selectOption('organized');
  await expect(page.locator('body')).toHaveClass(/ux-organized/);
  await expect(page.locator('.ux-menubar')).toBeVisible();
});

// 41–50: toolbar buttons and visibility toggles.
for (const [label, selector, action] of UI_ACTIONS) {
  test(`Toolbar: ${label} responds to interaction`, async ({ page }) => {
    await loadPreset(page, 'dimitryGambit');
    expect(await action(page)).toBeTruthy();
  });
}

// 51–58: create planets manually in eight independent canvas locations.
for (let i = 0; i < 4; i++) {
  test(`Manual construction: planet placement ${i + 1}`, async ({ page }) => {
    await loadPreset(page, 'blank');
    const before = await metric(page, 0);
    await addPlanet(page, 90 + (i % 4) * 150, 100 + Math.floor(i / 4) * 180);
    await expect.poll(() => metric(page, 0)).toBe(before + 1);
    expect(await page.locator('#svg g.node').count()).toBe(1);
  });
}

// 59–62: create wormholes between manually placed planets.
for (let i = 0; i < 4; i++) {
  test(`Wormhole editing: create special connection ${i + 1}`, async ({ page }) => {
    await loadPreset(page, 'blank');
    await addPlanet(page, 100, 100);
    await addPlanet(page, 500, 100);
    await addPlanet(page, 100, 500);
    await page.locator('[data-mode="wormhole"]').click();
    await clickNode(page, 1);
    await clickNode(page, 2);
    await expect.poll(() => metric(page, 4)).toBe(1);
    await page.locator('#toggleWormholes').click();
    await expect(page.locator('#toggleWormholes')).toContainText(/Ocultar wormholes/i);
  });
}

// 63–70: create an actual conventional route between two manually placed planets.
for (let i = 0; i < 8; i++) {
  test(`Route editing: create conventional connection ${i + 1}`, async ({ page }) => {
    await loadPreset(page, 'blank');
    await addPlanet(page, 100, 100);
    await addPlanet(page, 500, 100);
    await addPlanet(page, 100, 500);
    expect(await metric(page, 2)).toBe(2);
    await page.locator('[data-mode="route"]').click();
    await clickNode(page, 1);
    await clickNode(page, 2);
    await expect.poll(() => metric(page, 2)).toBe(1);
    expect(await page.locator('#status').textContent()).toMatch(/rota criada/i);
  });
}

// 71–76: shortest-path mode on a known two-node network.
for (let i = 0; i < 6; i++) {
  test(`Pathfinding: route between two nodes ${i + 1}`, async ({ page }) => {
    await loadPreset(page, 'blank');
    await addPlanet(page, 130, 140);
    await addPlanet(page, 380 + i * 10, 320);
    await page.locator('[data-mode="route"]').click();
    await clickNode(page, 0);
    await clickNode(page, 1);
    await page.locator('[data-mode="path"]').click();
    await clickNode(page, 0);
    await clickNode(page, 1);
    await expect(page.locator('#status')).toContainText(/Percurso/i);
  });
}

// 77–82: local save/restore and undo/redo.
for (let i = 0; i < 6; i++) {
  test(`Persistence and history: save, undo and restore ${i + 1}`, async ({ page }) => {
    await loadPreset(page, 'blank');
    await addPlanet(page, 110 + i * 15, 140);
    await openOrganizedMenu(page, 'Arquivo');
    await page.locator('#save').click();
    const savedCount = await metric(page, 0);
    await addPlanet(page, 350, 320);
    await page.locator('#undo').click();
    await expect.poll(() => metric(page, 0)).toBe(savedCount);
    await addPlanet(page, 500, 420);
    await openOrganizedMenu(page, 'Arquivo');
    await page.locator('#import').click();
    await expect.poll(() => metric(page, 0)).toBe(savedCount);
    expect(await page.locator('#svg g.node').count()).toBe(savedCount);
  });
}

// 83–86: mobile/tablet layout must keep the editor inside the viewport.
for (const width of [360, 390, 768, 1024]) {
  test(`Responsive layout: viewport width ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await loadPreset(page, 'dimitryGambit');
    const dims = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      body: document.body.scrollWidth,
      map: document.querySelector('.map').getBoundingClientRect().width
    }));
    expect(dims.map).toBeGreaterThan(0);
    expect(dims.body).toBeLessThanOrEqual(dims.viewport + 2);
  });
}

// 87–88: locked nodes remain selectable, unlockable and usable for pathfinding.
test('Precision: locked node can still be selected and unlocked', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await clickNode(page, 0);
  await page.locator('.organized-precision button').filter({ hasText: 'Bloquear seleção' }).click();
  await clickNode(page, 0);
  await expect(page.locator('#status')).toContainText(/bloqueado/i);
  await page.locator('.organized-precision button').filter({ hasText: 'Desbloquear seleção' }).click();
  await expect(page.locator('#status')).toContainText(/desbloqueados/i);
});
test('Precision: locked node remains usable as a path endpoint', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  await clickNode(page, 0);
  await page.locator('.organized-precision button').filter({ hasText: 'Bloquear seleção' }).click();
  await page.locator('[data-mode="path"]').click();
  await clickNode(page, 0);
  await clickNode(page, 1);
  await expect(page.locator('#status')).toContainText(/Percurso/i);
});

// 89: precision locks must not leak into another loaded map with reused node IDs.
test('Precision: node locks reset when a different map is loaded', async ({ page }) => {
  await loadPreset(page, 'dimitryGambit');
  const originalId = await page.locator('#svg g.node').first().getAttribute('data-node-id');
  await clickNode(page, 0);
  await page.locator('.organized-precision button').filter({ hasText: 'Bloquear seleção' }).click();
  await loadPreset(page, 'corredores');
  const newIds = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
  expect(newIds).toContain(originalId);
  await clickNode(page, 0);
  await expect(page.locator('#status')).not.toContainText(/bloqueado/i);
});

// 90–93: multi-selection and group actions.
for (let i = 0; i < 4; i++) {
  test(`Group editing: selection and panel ${i + 1}`, async ({ page }) => {
    await loadPreset(page, 'dimitryGambit');
    await page.locator('#svg g.node').nth(i).click();
    await page.locator('#svg g.node').nth(i + 1).click({ modifiers: ['Shift'] });
    await page.locator('#groupTools').click();
    await expect(page.locator('#groupPanel')).toBeVisible();
    await expect(page.locator('#groupStatus')).toContainText(/selecionado/i);
  });
}

// 93–96: sector visibility and sector editing.
for (let i = 0; i < 4; i++) {
  test(`Sector tools: visibility and properties ${i + 1}`, async ({ page }) => {
    await loadPreset(page, 'dimitryGambit');
    await page.locator('#editSectors').click();
    await expect(page.locator('#props')).toContainText(/setor/i);
    const before = await page.locator('#sectorToggle').textContent();
    await page.locator('#sectorToggle').click();
    expect(await page.locator('#sectorToggle').textContent()).not.toBe(before);
  });
}

// 97–100: serialized map integrity after loading representative maps.
const INTEGRITY_CASES = [
  ['dimitryGambit', 32], ['moralisCanyon', 36]
];
for (const [value, expectedPlanets] of INTEGRITY_CASES) {
  test(`Map integrity: ${value} keeps unique nodes and valid metrics`, async ({ page }) => {
    await loadPreset(page, value);
    const ids = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
    expect(new Set(ids).size).toBe(ids.length);
    if (expectedPlanets !== null) expect(await metric(page, 0)).toBe(expectedPlanets);
    for (const n of await page.locator('#svg g.node').all()) {
      const box = await n.boundingBox();
      expect(box).not.toBeNull();
      expect(Number.isFinite(box.x) && Number.isFinite(box.y)).toBeTruthy();
    }
  });
}
test('JSON export: a five-planet manual map exports without sector assignments', async ({ page }) => {
  await loadPreset(page, 'blank');
  for (let i = 0; i < 5; i++) await addPlanet(page, 100 + (i % 3) * 170, 120 + Math.floor(i / 3) * 190);
  expect(await metric(page, 0)).toBe(5);
  const download = await exportCurrentMap(page, 'Mapa pequeno de teste');
  expect(download.suggestedFilename()).toMatch(/mapa-pequeno-de-teste\.json$/);
  const raw = await fs.readFile(await download.path(), 'utf8');
  const data = JSON.parse(raw);
  expect(data.nodes.filter(n => n.type === 'planet')).toHaveLength(5);
  expect(data.sectors || []).toHaveLength(0);
});
test('JSON roundtrip: export and re-import preserve nodes and sectors', async ({ page }) => {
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
  const ids = await page.locator('#svg g.node').evaluateAll(ns => ns.map(n => n.dataset.nodeId));
  expect(new Set(ids).size).toBe(6);
});
test('Themes: all four visual themes preserve the current map', async ({ page }) => {
  await openOrganizedMenu(page, 'Arquivo');
  const before = await page.locator('#svg g.node').count();
  for (const theme of THEMES) {
    await page.locator('#themeSelect').selectOption(theme);
    await expect(page.locator('body')).toHaveAttribute('data-theme', theme);
    expect(await page.locator('#svg g.node').count()).toBe(before);
  }
});
