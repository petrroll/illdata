import euPositivityImport from "../data_processed/eu_sentinel_ervis/positivity_data.json" with { type: "json" };
import { Chart } from 'chart.js/auto';
import type { Datapoint, TimeseriesData } from "./utils";
import {
    EXPLORE_PATHOGENS, EUROPE_TILES, WORLD_TILES, NO_DATA_COLOR, TREND_WINDOW_WEEKS,
    buildCountryWeekly, positivityAt, trendRatioAt, latestIndexWithData, quantile,
    trendColor, levelColor, textColorFor, trendArrow, gridSize,
    type ExplorePathogen, type ExploreSurvtype, type Tile,
} from "./explore-utils";
import { DATA_SOURCE_CATALOG, ERVISS_SOURCE_NAME, bestAccessByCountry, sortCatalog, type SourceAccess, type SourceRegion } from "./data-source-catalog";

// Prototype "Explore" screen for issue #216: three alternative ways of presenting many
// countries / sources at once, all driven by the ECDC ERVISS data we already process.

type Metric = 'trend' | 'level';
type View = 'map' | 'stripes' | 'cards';

const euData = euPositivityImport as TimeseriesData;
const STRIPES_WEEKS = 52;
const PLAY_INTERVAL_MS = 350;

const state = {
    pathogen: 'SARS-CoV-2' as ExplorePathogen,
    survtype: 'both' as ExploreSurvtype,
    metric: 'trend' as Metric,
    view: 'map' as View,
    weekIndex: 0,
    selected: null as string | null,
    coverageCountry: null as string | null,
};

let weekly = new Map<string, Datapoint[]>();
let levelMax = 1;
let latestIndex = 0;
let playTimer: number | null = null;
let detailChart: Chart | null = null;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function recomputeData() {
    weekly = buildCountryWeekly(euData, state.pathogen, state.survtype);
    weekly.delete('EU/EEA');
    latestIndex = latestIndexWithData(euData.dates, weekly);
    const levels: number[] = [];
    weekly.forEach(values => values.forEach((_, i) => {
        const value = positivityAt(values, i);
        if (value !== null) levels.push(value);
    }));
    levelMax = quantile(levels, 0.95) ?? 1;
}

function metricValue(country: string, index: number): number | null {
    const values = weekly.get(country);
    if (!values) return null;
    return state.metric === 'trend' ? trendRatioAt(values, index) : positivityAt(values, index);
}

function metricColor(value: number | null): string {
    return state.metric === 'trend' ? trendColor(value) : levelColor(value, levelMax);
}

function formatMetric(value: number | null, metric: Metric = state.metric): string {
    if (value === null) return '–';
    return metric === 'trend' ? `${trendArrow(value)} ${value.toFixed(2)}×` : `${value.toFixed(1)} %`;
}

function countriesWithData(): Tile[] {
    return EUROPE_TILES.filter(tile => weekly.has(tile.name));
}

// ---------------------------------------------------------------- controls

function renderSegmented<T extends string>(containerId: string, options: { value: T; label: string }[], current: T, onSelect: (value: T) => void) {
    const container = $(containerId);
    container.replaceChildren(...options.map(option => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = option.label;
        button.dataset.value = option.value;
        button.setAttribute('aria-pressed', String(option.value === current));
        button.addEventListener('click', () => onSelect(option.value));
        return button;
    }));
}

function renderControls() {
    renderSegmented('pathogenButtons', EXPLORE_PATHOGENS.map(p => ({ value: p, label: p })), state.pathogen, value => {
        state.pathogen = value;
        recomputeData();
        state.weekIndex = latestIndex;
        renderAll();
    });
    renderSegmented<Metric>('metricButtons', [
        { value: 'trend', label: `Trend (${TREND_WINDOW_WEEKS} wk vs prior ${TREND_WINDOW_WEEKS} wk)` },
        { value: 'level', label: 'Level (weekly positivity)' },
    ], state.metric, value => { state.metric = value; renderAll(); });
    renderSegmented<View>('viewTabs', [
        { value: 'map', label: 'A · Tile map' },
        { value: 'stripes', label: 'B · Heat stripes' },
        { value: 'cards', label: 'C · Momentum cards' },
    ], state.view, value => { state.view = value; renderAll(); });

    const slider = $<HTMLInputElement>('weekSlider');
    slider.max = String(euData.dates.length - 1);
    slider.value = String(state.weekIndex);
    $('weekLabel').textContent = `Week ending ${euData.dates[state.weekIndex]}`;
    $('playButton').textContent = playTimer === null ? '▶ Play' : '❚❚ Pause';
}

function stopPlayback() {
    if (playTimer !== null) {
        window.clearInterval(playTimer);
        playTimer = null;
    }
}

function togglePlayback() {
    if (playTimer !== null) {
        stopPlayback();
        renderControls();
        return;
    }
    if (state.weekIndex >= latestIndex) state.weekIndex = Math.max(0, latestIndex - STRIPES_WEEKS);
    playTimer = window.setInterval(() => {
        if (state.weekIndex >= latestIndex) {
            stopPlayback();
        } else {
            state.weekIndex++;
        }
        renderAll();
    }, PLAY_INTERVAL_MS);
    renderAll();
}

function bindStaticControls() {
    $<HTMLSelectElement>('survtypeSelect').addEventListener('change', event => {
        state.survtype = (event.target as HTMLSelectElement).value as ExploreSurvtype;
        recomputeData();
        state.weekIndex = Math.min(state.weekIndex, latestIndex);
        renderAll();
    });
    $<HTMLInputElement>('weekSlider').addEventListener('input', event => {
        stopPlayback();
        state.weekIndex = Number((event.target as HTMLInputElement).value);
        renderAll();
    });
    $('playButton').addEventListener('click', togglePlayback);
    $('latestButton').addEventListener('click', () => {
        stopPlayback();
        state.weekIndex = latestIndex;
        renderAll();
    });
    $<HTMLSelectElement>('regionFilter').addEventListener('change', () => { state.coverageCountry = null; renderCoverage(); });
    $<HTMLSelectElement>('accessFilter').addEventListener('change', () => { state.coverageCountry = null; renderCoverage(); });
}

// ---------------------------------------------------------------- legend

function renderLegend() {
    const legend = $('metricLegend');
    if (state.metric === 'trend') {
        legend.innerHTML = `
            <span>Falling</span>
            <span class="legend-ramp">${[0.4, 0.6, 0.8, 1, 1.25, 1.6, 2.5].map(r => `<i style="background:${trendColor(r)}" title="${r}×"></i>`).join('')}</span>
            <span>Rising</span>
            <span class="legend-nodata"><i style="background:${NO_DATA_COLOR}"></i> too few tests</span>`;
    } else {
        legend.innerHTML = `
            <span>0 %</span>
            <span class="legend-ramp">${[0, 0.2, 0.4, 0.6, 0.8, 1].map(f => `<i style="background:${levelColor(f * levelMax, levelMax)}"></i>`).join('')}</span>
            <span>≥ ${levelMax.toFixed(0)} %</span>
            <span class="legend-nodata"><i style="background:${NO_DATA_COLOR}"></i> too few tests</span>`;
    }
}

// ---------------------------------------------------------------- option A: tile map

function createTileGrid(tiles: Tile[], render: (tile: Tile, element: HTMLButtonElement) => void): HTMLElement {
    const { cols, rows } = gridSize(tiles);
    const grid = document.createElement('div');
    grid.className = 'tile-grid';
    grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    grid.style.gridTemplateRows = `repeat(${rows}, auto)`;
    for (const tile of tiles) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'tile';
        element.dataset.country = tile.code;
        element.style.gridColumn = String(tile.col + 1);
        element.style.gridRow = String(tile.row + 1);
        render(tile, element);
        grid.appendChild(element);
    }
    return grid;
}

function showCoverageFor(code: string) {
    state.coverageCountry = code;
    renderCoverage();
    $('coverage').scrollIntoView({ behavior: 'smooth' });
}

function renderMapView(container: HTMLElement) {
    const grid = createTileGrid(EUROPE_TILES, (tile, element) => {
        const hasData = weekly.has(tile.name);
        const value = hasData ? metricValue(tile.name, state.weekIndex) : null;
        const background = metricColor(value);
        element.style.background = background;
        element.style.color = textColorFor(background);
        element.classList.toggle('no-source', !hasData);
        element.classList.toggle('selected', state.selected === tile.name);
        element.innerHTML = `<strong>${tile.code}</strong><small>${hasData ? formatMetric(value) : 'no data'}</small>`;
        element.title = `${tile.name}: ${hasData ? formatMetric(value) : 'not covered by ERVISS — see source catalogue below'}`;
        element.setAttribute('aria-label', element.title);
        if (hasData) element.addEventListener('click', () => selectCountry(tile.name));
        else element.addEventListener('click', () => showCoverageFor(tile.code));
    });
    const europeCodes = new Set(EUROPE_TILES.map(tile => tile.code));
    const outsideTitle = document.createElement('h4');
    outsideTitle.className = 'outside-europe-title';
    outsideTitle.textContent = 'Outside Europe — sources catalogued, no data integrated yet';
    const outside = document.createElement('div');
    outside.id = 'outsideEurope';
    outside.className = 'outside-europe';
    outside.append(...WORLD_TILES.filter(tile => !europeCodes.has(tile.code)).map(tile => {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'tile no-source';
        element.dataset.country = tile.code;
        element.innerHTML = `<strong>${tile.code}</strong><small>no data</small>`;
        element.title = `${tile.name}: not covered by ERVISS — see source catalogue below`;
        element.setAttribute('aria-label', element.title);
        element.addEventListener('click', () => showCoverageFor(tile.code));
        return element;
    }));
    const note = document.createElement('p');
    note.className = 'view-note';
    note.textContent = 'Colours come from ECDC ERVISS, which only covers EU/EEA countries. Equal-size tiles keep small countries tappable on phones. Hatched tiles have no integrated data yet; tap one to see candidate sources (e.g. CDC NWSS for the US, Health Infobase for Canada). Use the week slider or ▶ Play to watch a wave spread.';
    container.replaceChildren(grid, outsideTitle, outside, note);
}

// ---------------------------------------------------------------- option B: heat stripes

function renderStripesView(container: HTMLElement) {
    const end = state.weekIndex;
    const start = Math.max(0, end - STRIPES_WEEKS + 1);
    const indices = Array.from({ length: end - start + 1 }, (_, i) => start + i);
    const rows = countriesWithData()
        .map(tile => ({ tile, current: metricValue(tile.name, end) }))
        .sort((a, b) => (b.current ?? -Infinity) - (a.current ?? -Infinity));

    const table = document.createElement('div');
    table.className = 'stripes';
    table.style.gridTemplateColumns = `9em repeat(${indices.length}, minmax(3px, 1fr)) 6em`;

    const header = document.createElement('div');
    header.className = 'stripes-header';
    header.style.gridColumn = `2 / span ${indices.length}`;
    header.textContent = `${euData.dates[start]} → ${euData.dates[end]}`;
    table.append(document.createElement('div'), header, document.createElement('div'));

    for (const { tile, current } of rows) {
        const label = document.createElement('button');
        label.type = 'button';
        label.className = 'stripes-label';
        label.textContent = tile.name;
        label.classList.toggle('selected', state.selected === tile.name);
        label.addEventListener('click', () => selectCountry(tile.name));
        table.appendChild(label);
        for (const index of indices) {
            const cell = document.createElement('div');
            const value = metricValue(tile.name, index);
            cell.className = 'stripe';
            cell.style.background = metricColor(value);
            cell.title = `${tile.name} · ${euData.dates[index]} · ${formatMetric(value)}`;
            table.appendChild(cell);
        }
        const value = document.createElement('div');
        value.className = 'stripes-value';
        value.textContent = formatMetric(current);
        table.appendChild(value);
    }

    const note = document.createElement('p');
    note.className = 'view-note';
    note.textContent = `Each row is a country, each column a week (last ${indices.length} weeks). Rows are sorted by the selected week, so waves show up as diagonal bands moving across countries. Scales to hundreds of rows (regions, sewage plants).`;
    container.replaceChildren(table, note);
}

// ---------------------------------------------------------------- option C: momentum cards

function drawSparkline(canvas: HTMLCanvasElement, values: (number | null)[], color: string) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 160;
    const height = canvas.clientHeight || 36;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.scale(ratio, ratio);
    const finite = values.filter((v): v is number => v !== null);
    const max = Math.max(1, ...finite);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let started = false;
    values.forEach((value, i) => {
        if (value === null) { started = false; return; }
        const x = (i / Math.max(1, values.length - 1)) * (width - 2) + 1;
        const y = height - 2 - (value / max) * (height - 4);
        if (started) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        started = true;
    });
    ctx.stroke();
}

function renderCardsView(container: HTMLElement) {
    const end = state.weekIndex;
    const start = Math.max(0, end - 25);
    const cards = countriesWithData()
        .map(tile => ({ tile, values: weekly.get(tile.name)!, ratio: trendRatioAt(weekly.get(tile.name)!, end), level: positivityAt(weekly.get(tile.name)!, end) }))
        .sort((a, b) => (b.ratio ?? -Infinity) - (a.ratio ?? -Infinity));

    const grid = document.createElement('div');
    grid.className = 'cards';
    const sparklines: [HTMLCanvasElement, (number | null)[], string][] = [];
    for (const card of cards) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'card';
        element.dataset.country = card.tile.code;
        element.classList.toggle('selected', state.selected === card.tile.name);
        element.style.borderLeftColor = trendColor(card.ratio);
        element.innerHTML = `
            <span class="card-title">${card.tile.name}</span>
            <span class="card-metrics"><b>${formatMetric(card.ratio, 'trend')}</b> · ${formatMetric(card.level, 'level')}</span>`;
        const canvas = document.createElement('canvas');
        canvas.className = 'sparkline';
        element.appendChild(canvas);
        const series = Array.from({ length: end - start + 1 }, (_, i) => positivityAt(card.values, start + i));
        sparklines.push([canvas, series, card.ratio !== null && card.ratio > 1.1 ? '#c62828' : '#24649b']);
        element.addEventListener('click', () => selectCountry(card.tile.name));
        grid.appendChild(element);
    }
    const note = document.createElement('p');
    note.className = 'view-note';
    note.textContent = 'Countries sorted by momentum (fastest rising first) with a 26-week positivity sparkline. Works without any map and degrades nicely on narrow screens.';
    container.replaceChildren(grid, note);
    sparklines.forEach(([canvas, series, color]) => drawSparkline(canvas, series, color));
}

// ---------------------------------------------------------------- detail panel

function selectCountry(country: string) {
    state.selected = country;
    renderAll();
}

function renderDetail() {
    const panel = $('detailPanel');
    const country = state.selected;
    if (!country || !weekly.has(country)) {
        detailChart?.destroy();
        detailChart = null;
        panel.innerHTML = '<p class="detail-placeholder">Tap a country to see its history and the data sources available for it.</p>';
        return;
    }
    const values = weekly.get(country)!;
    const tile = EUROPE_TILES.find(t => t.name === country);
    const otherSources = DATA_SOURCE_CATALOG.filter(source =>
        tile && source.name !== ERVISS_SOURCE_NAME && source.countries.includes(tile.code));
    panel.innerHTML = `
        <h3 id="detailTitle">${country}</h3>
        <p>${state.pathogen} · week ending ${euData.dates[state.weekIndex]}<br>
           Positivity <b>${formatMetric(positivityAt(values, state.weekIndex), 'level')}</b> ·
           Trend <b>${formatMetric(trendRatioAt(values, state.weekIndex), 'trend')}</b></p>
        <div class="detail-chart"><canvas id="detailChart"></canvas></div>
        <p id="detailChartSource" class="view-note"></p>
        <h4 id="detailOtherSourcesTitle">Other known sources for ${country} (${otherSources.length}) — not plotted here</h4>
        <ul class="detail-sources"></ul>
        <p><a href="index.html">Open full dashboard →</a> (shows the integrated national sources as separate charts)</p>`;
    const survtypeLabel = $<HTMLSelectElement>('survtypeSelect').selectedOptions[0]?.textContent ?? '';
    $('detailChartSource').textContent = `Chart and tile colour: ECDC ERVISS positivity only (${survtypeLabel}). It is the only source that covers all EU/EEA countries the same way, so it is used for comparison.`;
    const list = panel.querySelector('.detail-sources')!;
    if (otherSources.length === 0) {
        const item = document.createElement('li');
        item.textContent = 'None in the catalogue yet.';
        list.appendChild(item);
    }
    otherSources.forEach(source => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = source.name;
        item.append(link, ` · ${source.kind} · `, accessBadge(source.access));
        list.appendChild(item);
    });

    const end = latestIndex;
    const start = Math.max(0, end - 2 * STRIPES_WEEKS);
    const labels = euData.dates.slice(start, end + 1);
    const data = labels.map((_, i) => positivityAt(values, start + i));
    detailChart?.destroy();
    detailChart = new Chart($<HTMLCanvasElement>('detailChart'), {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: `${state.pathogen} positivity (%)`,
                data,
                borderColor: '#24649b',
                backgroundColor: '#24649b',
                pointRadius: labels.map((_, i) => start + i === state.weekIndex ? 4 : 0),
                borderWidth: 1.5,
                spanGaps: false,
            }],
        },
        options: {
            animation: false,
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { x: { ticks: { maxTicksLimit: 6 } }, y: { beginAtZero: true } },
        },
    });
}

// ---------------------------------------------------------------- coverage

const ACCESS_LABELS: Record<SourceAccess, string> = {
    integrated: 'Integrated',
    'open-data': 'Open data',
    report: 'Reports (PDF/HTML)',
    dashboard: 'Dashboard only',
    info: 'Info / forecast',
};
const ACCESS_COLORS: Record<SourceAccess, string> = {
    integrated: '#24649b',
    'open-data': '#4a90e2',
    report: '#9cc5f7',
    dashboard: '#d9e6f2',
    info: '#eeeeee',
};
const REGION_LABELS: Record<SourceRegion, string> = {
    global: 'Global',
    'north-america': 'North America',
    europe: 'Europe',
    oceania: 'Oceania',
    africa: 'Africa',
    asia: 'Asia',
};

function accessBadge(access: SourceAccess): HTMLElement {
    const badge = document.createElement('span');
    badge.className = 'access-badge';
    badge.style.background = ACCESS_COLORS[access];
    badge.style.color = textColorFor(ACCESS_COLORS[access]);
    badge.textContent = ACCESS_LABELS[access];
    return badge;
}

function renderCoverage() {
    const best = bestAccessByCountry();
    const map = createTileGrid(WORLD_TILES, (tile, element) => {
        const access = best.get(tile.code);
        const background = access ? ACCESS_COLORS[access] : NO_DATA_COLOR;
        element.style.background = background;
        element.style.color = textColorFor(background);
        element.classList.toggle('selected', state.coverageCountry === tile.code);
        element.innerHTML = `<strong>${tile.code}</strong>`;
        element.title = `${tile.name}: ${access ? ACCESS_LABELS[access] : 'no known source'}`;
        element.setAttribute('aria-label', element.title);
        element.addEventListener('click', () => {
            state.coverageCountry = state.coverageCountry === tile.code ? null : tile.code;
            renderCoverage();
        });
    });
    map.classList.add('coverage-grid');
    $('coverageMap').replaceChildren(map);

    $('coverageLegend').replaceChildren(...(Object.keys(ACCESS_LABELS) as SourceAccess[]).map(accessBadge));

    const region = $<HTMLSelectElement>('regionFilter').value;
    const access = $<HTMLSelectElement>('accessFilter').value;
    const rows = sortCatalog().filter(source =>
        (region === 'all' || source.region === region) &&
        (access === 'all' || source.access === access) &&
        (state.coverageCountry === null || source.countries.includes(state.coverageCountry)));
    const countryName = state.coverageCountry ? WORLD_TILES.find(t => t.code === state.coverageCountry)?.name : null;
    $('catalogSummary').textContent = `${rows.length} of ${DATA_SOURCE_CATALOG.length} sources${countryName ? ` for ${countryName}` : ''}`;
    const body = $('catalogBody');
    body.replaceChildren(...rows.map(source => {
        const tr = document.createElement('tr');
        const nameCell = document.createElement('td');
        const link = document.createElement('a');
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = source.name;
        nameCell.appendChild(link);
        if (source.note) {
            const note = document.createElement('div');
            note.className = 'catalog-note';
            note.textContent = source.note;
            nameCell.appendChild(note);
        }
        const cells = [
            REGION_LABELS[source.region],
            source.countries.length > 3 ? `${source.countries.length} countries` : (source.countries.join(', ') || '—'),
            source.kind,
            source.pathogens?.join(', ') ?? '—',
        ].map(text => { const td = document.createElement('td'); td.textContent = text; return td; });
        const accessCell = document.createElement('td');
        accessCell.appendChild(accessBadge(source.access));
        tr.append(nameCell, ...cells, accessCell);
        return tr;
    }));
}

function populateFilters() {
    $<HTMLSelectElement>('regionFilter').append(...(Object.keys(REGION_LABELS) as SourceRegion[]).map(region => new Option(REGION_LABELS[region], region)));
    $<HTMLSelectElement>('accessFilter').append(...(Object.keys(ACCESS_LABELS) as SourceAccess[]).map(access => new Option(ACCESS_LABELS[access], access)));
}

// ---------------------------------------------------------------- main

function renderAll() {
    renderControls();
    renderLegend();
    const container = $('viewContainer');
    container.dataset.view = state.view;
    if (state.view === 'map') renderMapView(container);
    else if (state.view === 'stripes') renderStripesView(container);
    else renderCardsView(container);
    renderDetail();
}

recomputeData();
state.weekIndex = latestIndex;
populateFilters();
bindStaticControls();
renderAll();
renderCoverage();
