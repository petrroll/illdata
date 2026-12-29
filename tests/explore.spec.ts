import { test, expect } from '@playwright/test';

test.describe('Explore prototype page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/explore.html');
    await page.waitForSelector('#viewContainer .tile-grid');
  });

  test('is linked from the dashboard footer', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#footerExploreLink')).toHaveAttribute('href', 'explore.html');
  });

  test('tile map shows ERVISS countries and opens a detail panel on tap', async ({ page }) => {
    const czechia = page.locator('#viewContainer .tile[data-country="CZ"]');
    await expect(czechia).toBeVisible();
    await expect(page.locator('#viewContainer .tile[data-country="GB"]')).toHaveClass(/no-source/);

    await czechia.click();
    await expect(page.locator('#detailTitle')).toHaveText('Czechia');
    await expect(page.locator('#detailChart')).toBeVisible();
    await expect(page.locator('#detailPanel .detail-sources li').first()).toBeVisible();
    await expect(page.locator('#detailChartSource')).toContainText('ECDC ERVISS');
    await expect(page.locator('#detailOtherSourcesTitle')).toContainText('not plotted');
    await expect(page.locator('#detailPanel .detail-sources')).not.toContainText('ECDC ERVISS');
  });

  test('tile map lists non-European countries that link to the source catalogue', async ({ page }) => {
    const usa = page.locator('#outsideEurope .tile[data-country="US"]');
    await expect(usa).toHaveClass(/no-source/);
    await usa.click();
    await expect(page.locator('#catalogSummary')).toContainText('United States');
    await expect(page.locator('#catalogBody tr').first()).toBeVisible();
  });

  test('switches between presentation options', async ({ page }) => {
    await page.locator('#viewTabs button[data-value="stripes"]').click();
    await expect(page.locator('#viewContainer .stripes')).toBeVisible();
    expect(await page.locator('#viewContainer .stripe').count()).toBeGreaterThan(100);

    await page.locator('#viewTabs button[data-value="cards"]').click();
    await expect(page.locator('#viewContainer .card').first()).toBeVisible();
    await expect(page.locator('#viewTabs button[data-value="cards"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('signal selector switches to wastewater and marks catalogued countries', async ({ page }) => {
    await page.locator('#signalButtons button[data-value="wastewater"]').click();
    await expect(page.locator('#signalInfo')).toContainText('AMELAG');
    await expect(page.locator('#survtypeSelect')).toBeDisabled();
    await expect(page.locator('#viewContainer .tile[data-country="DE"]')).not.toHaveClass(/no-source/);
    await expect(page.locator('#viewContainer .tile[data-country="CZ"]')).toHaveClass(/catalogued/);

    await page.locator('#viewContainer .tile[data-country="DE"]').click();
    await expect(page.locator('#detailChartSource')).toContainText('AMELAG');
    await expect(page.locator('#detailChart')).toBeVisible();
    await page.locator('#detailSignals button[data-value="hospital"]').click();
    await expect(page.locator('#signalButtons button[data-value="hospital"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('renders sparkline tiles, pathogen matrix and signal matrix', async ({ page }) => {
    await page.locator('#viewTabs button[data-value="spark"]').click();
    expect(await page.locator('#viewContainer .tile-spark').count()).toBeGreaterThan(10);

    await page.locator('#viewTabs button[data-value="pathogens"]').click();
    expect(await page.locator('#pathogenMatrix .matrix-cell').count()).toBeGreaterThan(30);

    await page.locator('#viewTabs button[data-value="signals"]').click();
    await expect(page.locator('#signalMatrix [data-country="DE"][data-signal="wastewater"]')).toHaveAttribute('data-status', 'integrated');
    const catalogued = page.locator('#signalMatrix [data-status="catalogued"]').first();
    await expect(catalogued).toBeVisible();
    await catalogued.click();
    await expect(page.locator('#catalogBody tr').first()).toBeVisible();
  });

  test('every surveillance type keeps countries with data on the map', async ({ page }) => {
    for (const survtype of ['primary care sentinel', 'non-sentinel', 'both']) {
      await page.locator('#survtypeSelect').selectOption(survtype);
      const withData = page.locator('#viewContainer .tile:not(.no-source)');
      expect(await withData.count()).toBeGreaterThan(10);
    }
  });

  test('week slider moves the displayed week', async ({ page }) => {
    const label = page.locator('#weekLabel');
    const latest = await label.textContent();
    await page.locator('#weekSlider').fill('10');
    await expect(label).not.toHaveText(latest ?? '');
    await page.locator('#latestButton').click();
    await expect(label).toHaveText(latest ?? '');
  });

  test('coverage map filters the source catalogue', async ({ page }) => {
    const rows = page.locator('#catalogBody tr');
    const total = await rows.count();
    expect(total).toBeGreaterThan(50);

    await page.locator('#coverageMap .tile[data-country="NZ"]').click();
    await expect(page.locator('#catalogSummary')).toContainText('New Zealand');
    expect(await rows.count()).toBeLessThan(total);
    await expect(rows.first()).toContainText('poops.nz');
  });
});
