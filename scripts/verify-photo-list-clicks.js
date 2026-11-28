// Playwright CLI run-code; run against a local Vite server, with disposable browser storage.
async (page) => {
  await page.route('https://api.github.com/repos/Junglepan/Painting-Box/releases/latest', (route) => route.fulfill({
    json: { tag_name: 'v0.0.0', html_url: '', published_at: '' },
  }));
  await page.goto('http://localhost:1420/?app=1');
  await page.getByRole('region', { name: '照片列表', exact: true }).waitFor();
  await page.evaluate(async () => {
    const moduleUrl = (path) => performance.getEntriesByType('resource').map((entry) => entry.name).find((url) => url.includes(path)) ?? path;
    const { usePhotoStore } = await import(moduleUrl('/src/stores/photo-store.ts'));
    const { useExportStore } = await import(moduleUrl('/src/stores/export-store.ts'));
    const { EMPTY_EXIF } = await import(moduleUrl('/src/stores/types.ts'));
    const preview = { width: 1200, height: 800, thumbnailDataUrl: '/images/preview-default.jpg' };
    const probe = window.photoClickProbe = { photo: usePhotoStore, exports: useExportStore, calls: [], copies: [], selections: [] };
    const select = usePhotoStore.getState().select;
    usePhotoStore.setState({
      photos: Array.from({ length: 50 }, (_, index) => ({
        id: `photo-${index}`, path: `/photos/photo-${index}.jpg`, ...preview,
        previewStatus: index === 2 ? 'error' : 'ready', previewError: index === 2 ? '测试读取失败' : undefined,
        exifStatus: 'ready', exif: index === 1 ? { ...EMPTY_EXIF, camera: { make: 'Canon', model: 'EOS R5' } } : EMPTY_EXIF,
      })),
      selectedId: null, checkedIds: [], parseQueue: [], autoPreviewEnabled: false, importErrors: [],
      select: (id) => { probe.selections.push(id); select(id); },
    });
    useExportStore.setState({ jobs: [], defaultOutputDir: null, isRunning: false });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { probe.copies.push(text); } } });
    let callbackId = 0;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => ++callbackId,
      invoke: async (command, args) => {
        probe.calls.push({ command, args });
        if (command === 'plugin:event|listen') return ++callbackId;
        if (command === 'plugin:event|unlisten') return;
        if (command === 'plugin:dialog|save') return null;
        if (command === 'load_photo_preview') return preview;
        if (command === 'get_logo_svg') return null;
        throw new Error(`Unexpected bridge call: ${command}`);
      },
    };
  });
  const list = page.getByRole('region', { name: '照片列表', exact: true });
  const row = (index) => list.locator(`[data-photo-id="photo-${index}"]`);
  const checks = [];
  const assert = (ok, label) => { if (!ok) throw new Error(label); checks.push(label); };
  const reset = async (id = null) => {
    await page.evaluate((selectedId) => { window.photoClickProbe.photo.setState({ selectedId }); window.photoClickProbe.selections = []; }, id);
    await page.waitForFunction((selectedId) => [...document.querySelectorAll('[data-photo-id]')].every((element) => element.querySelector('button[aria-pressed]')?.getAttribute('aria-pressed') === String(element.dataset.photoId === selectedId)), id);
  };
  const selected = () => page.evaluate(() => window.photoClickProbe.photo.getState().selectedId);
  const clickPoint = async (locator, x, y) => {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) throw new Error('Missing click target');
    await page.mouse.click(box.x + x, box.y + y);
  };

  await row(0).locator('[aria-label="解析：可用"] svg').click();
  assert(await selected() === 'photo-0', 'lower status SVG selects the photo');
  await reset();
  await row(0).getByText('无信息', { exact: true }).click();
  assert(await selected() === 'photo-0', 'lower status text selects the photo');
  await reset();
  await clickPoint(row(0), 3, 3);
  assert(await selected() === 'photo-0', 'card padding selects the photo');
  await reset();
  await row(2).getByText('测试读取失败', { exact: true }).click();
  assert(await selected() === 'photo-2', 'error text selects the photo');

  await reset();
  const previewButton = row(0).getByRole('button', { name: '预览 photo-0.jpg', exact: true });
  await previewButton.click();
  assert(await selected() === 'photo-0', 'filename selects the photo');
  assert(await page.evaluate(() => window.photoClickProbe.selections.length) === 1, 'filename click selects exactly once');
  await previewButton.click();
  assert(await selected() === null, 'clicking the current photo preserves preview toggle');
  await previewButton.focus();
  await page.keyboard.press('Enter');
  assert(await selected() === 'photo-0', 'Enter previews the photo');
  await page.keyboard.press('Space');
  assert(await selected() === null, 'Space toggles the preview once');

  await reset('photo-0');
  await row(1).getByRole('checkbox').click();
  await row(3).getByRole('checkbox').click({ modifiers: ['Shift'] });
  assert(await selected() === 'photo-0', 'checkboxes and Shift selection keep the preview');
  assert(await page.evaluate(() => window.photoClickProbe.photo.getState().checkedIds.join(',')) === 'photo-1,photo-2,photo-3', 'Shift selects the expected range');
  await row(1).getByRole('checkbox').focus();
  await page.keyboard.press('Space');
  assert(await selected() === 'photo-0', 'keyboard checkbox keeps the preview');

  const actions = row(1).getByRole('group', { name: 'photo-1.jpg 的操作', exact: true });
  await clickPoint(actions, 2, 15);
  assert(await selected() === 'photo-0', 'action group padding keeps the preview');
  const firstAction = await actions.getByRole('button').first().boundingBox();
  const secondAction = await actions.getByRole('button').nth(1).boundingBox();
  await page.mouse.click((firstAction.x + firstAction.width + secondAction.x) / 2, firstAction.y + firstAction.height / 2);
  assert(await selected() === 'photo-0', 'action group gap keeps the preview');
  await row(1).getByRole('button', { name: '复制 photo-1.jpg 的 EXIF', exact: true }).locator('svg').click();
  assert(await selected() === 'photo-0', 'copy SVG keeps the preview');
  assert(await page.evaluate(() => window.photoClickProbe.copies.length === 1 && window.photoClickProbe.copies[0].includes('Canon EOS R5')), 'copy still executes once');
  await row(1).getByRole('button', { name: '导出 photo-1.jpg', exact: true }).locator('svg').click();
  assert(await selected() === 'photo-0', 'export keeps the preview');
  assert(await page.evaluate(() => window.photoClickProbe.calls.filter((call) => call.command === 'plugin:dialog|save').length) === 1, 'export still opens the save dialog once');
  await row(2).getByRole('button', { name: '重新解析 photo-2.jpg', exact: true }).locator('svg').click();
  await page.waitForFunction(() => window.photoClickProbe.photo.getState().photos.find((photo) => photo.id === 'photo-2').previewStatus === 'ready');
  assert(await selected() === 'photo-0', 'retry keeps the preview');
  assert(await page.evaluate(() => window.photoClickProbe.calls.filter((call) => call.command === 'load_photo_preview').length) === 1, 'retry still parses once');

  await page.evaluate(() => window.photoClickProbe.exports.setState({ jobs: [{ id: 'busy', photoId: 'photo-3', status: 'queued', progress: 0 }] }));
  for (const button of ['复制 photo-3.jpg 的 EXIF', '导出 photo-3.jpg', '移除 photo-3.jpg']) {
    const target = row(3).getByRole('button', { name: button, exact: true });
    await page.waitForFunction((name) => document.querySelector(`button[aria-label="${name}"]`)?.disabled, button);
    await clickPoint(target, 2, 2);
    const svg = target.locator('svg');
    const box = await svg.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert(await selected() === 'photo-0', `disabled ${button} and its SVG keep the preview`);
  }
  assert(await page.evaluate(() => window.photoClickProbe.photo.getState().photos.length) === 50, 'disabled remove retains the photo');
  assert(await page.evaluate(() => window.photoClickProbe.calls.filter((call) => call.command === 'plugin:dialog|save').length) === 1, 'disabled export does not open another dialog');

  await reset();
  for (let index = 0; index < 50; index++) {
    await row(index).locator('[aria-label^="解析："] svg').click();
    assert(await selected() === `photo-${index}`, `lower-area switch ${index + 1}/50`);
  }
  await reset();
  for (const index of [0, 1]) await row(index).scrollIntoViewIfNeeded();
  const points = await Promise.all([0, 1].map(async (index) => {
    const box = await row(index).locator('[aria-label^="解析："] svg').boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }));
  for (let index = 0; index < 20; index++) await page.mouse.click(points[index % 2].x, points[index % 2].y);
  assert(await page.evaluate(() => window.photoClickProbe.selections.join(',')) === Array.from({ length: 20 }, (_, index) => `photo-${index % 2}`).join(','), '20 immediate alternating clicks have no misses or duplicate toggles');
  await reset('photo-0');
  await row(1).getByRole('button', { name: '移除 photo-1.jpg', exact: true }).locator('svg').click();
  assert(await selected() === 'photo-0', 'removing another photo keeps the preview');
  assert(await page.evaluate(() => !window.photoClickProbe.photo.getState().photos.some((photo) => photo.id === 'photo-1')), 'remove still removes the target');
  return { passed: checks.length, checks };
}
