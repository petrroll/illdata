import euPositivityImport from "../data_processed/eu_sentinel_ervis/positivity_data.json" with { type: "json" };
import deWastewaterImport from "../data_processed/de_wastewater_amelag/wastewater_data.json" with { type: "json" };
import deAreImport from "../data_processed/de_are/are_data.json" with { type: "json" };
import { Chart } from 'chart.js/auto';
import type { Datapoint, ScalarSeries, TimeseriesData } from "./utils";
import {
    EXPLORE_PATHOGENS, EUROPE_TILES, WORLD_TILES, NO_DATA_COLOR, TREND_WINDOW_WEEKS,
    buildCountryWeekly, positivityAt, trendRatioAt, quantile,
    alignWeekly, scalarTrendRatioAt, relativeLevelAt,
    trendColor, levelColor, textColorFor, trendArrow, gridSize,
    type ExplorePathogen, type ExploreSurvtype, type Tile,
} from "./explore-utils";
import { DATA_SOURCE_CATALOG, ERVISS_SOURCE_NAME, bestAccessByCountry, sortCatalog, type SourceAccess, type SourceKind, type SourceRegion } from "./data-source-catalog";

// Prototype "Explore" screen for issue #216: alternative ways of presenting many countries,
// pathogens and surveillance signals at once. Every view works on the same abstraction —
// one weekly CountrySeries per (signal, pathogen, country) aligned to the ERVISS week axis —
// so a new source only needs a builder in SIGNALS to show up in every view.

type Metric = 'trend' | 'level';
type Signal = 'positivity' | 'wastewater' | 'hospital';
type View = 'map' | 'stripes' | 'cards' | 'spark' | 'pathogens' | 'signals';

interface CountrySeries {
    level(index: number): number | null;  // colour value for "Level"
    trend(index: number): number | null;  // 4-week ratio for "Trend"
    raw(index: number): number | null;    // value plotted in the detail chart
}

interface SignalDef {
    label: string;
    catalogKind: SourceKind;      // which catalogue entries count as candidate sources
    sourceNames: string[];        // catalogue entries that feed this signal
    sourceText: string;
    levelLabel: string;
    rawLabel: string;
    relativeLevel: boolean;       // level is "% of own usual peak" rather than an absolute %
    build(pathogen: ExplorePathogen, survtype: ExploreSurvtype): Map<string, CountrySeries>;
}

const euData = euPositivityImport as TimeseriesData;
const deWastewater = deWastewaterImport as TimeseriesData;
const deAre = deAreImport as TimeseriesData;
const STRIPES_WEEKS = 52;
const SPARK_WEEKS = 26;
const PLAY_INTERVAL_MS = 350;
const SARI_PATHOGEN_NAMES: Record<ExplorePathogen, string> = { 'SARS-CoV-2': 'COVID-19', Influenza: 'Influenza', RSV: 'RSV' };

function positivitySeries(values: Datapoint[]): CountrySeries {
    return {
        level: index => positivityAt(values, index),
        trend: index => trendRatioAt(values, index),
        raw: index => positivityAt(values, index),
    };
}

function scalarSeries(values: (number | null)[]): CountrySeries {
    const reference = quantile(values.filter((v): v is number => v !== null), 0.95);
    return {
        level: index => relativeLevelAt(values, index, reference),
        trend: index => scalarTrendRatioAt(values, index),
        raw: index => values[index] ?? null,
    };
}

function scalarCountry(country: string, data: TimeseriesData, name: string, ageGroup?: string): Map<string, CountrySeries> {
    const series = data.series.find(s => s.type === 'raw' && s.dataType === 'scalar' && s.name === name &&
        (ageGroup === undefined || s.ageGroup === ageGroup)) as ScalarSeries | undefined;
    if (!series) return new Map();
    const values = series.values.map(v => (v && Number.isFinite(v.virusLoad) ? v.virusLoad : null));
    return new Map([[country, scalarSeries(alignWeekly(euData.dates, data.dates, values))]]);
}

const SIGNALS: Record<Signal, SignalDef> = {
    positivity: {
        label: 'Lab positivity',
        catalogKind: 'clinical',
        sourceNames: [ERVISS_SOURCE_NAME],
        sourceText: 'ECDC ERVISS test positivity',
        levelLabel: 'Level (weekly positivity)',
        rawLabel: 'positivity (%)',
        relativeLevel: false,
        build: (pathogen, survtype) => {
            const result = new Map<string, CountrySeries>();
            buildCountryWeekly(euData, pathogen, survtype).forEach((values, country) => {
                if (country !== 'EU/EEA') result.set(country, positivitySeries(values));
            });
            return result;
        },
    },
    wastewater: {
        label: 'Wastewater',
        catalogKind: 'wastewater',
        sourceNames: ['RKI AMELAG wastewater'],
        sourceText: 'RKI AMELAG viral load in wastewater',
        levelLabel: 'Level (vs own usual peak)',
        rawLabel: 'viral load (copies/L)',
        relativeLevel: true,
        build: pathogen => scalarCountry('Germany', deWastewater, `${pathogen} Wastewater`),
    },
    hospital: {
        label: 'Hospital (SARI)',
        catalogKind: 'clinical',
        sourceNames: ['RKI SARI hospitalisation incidence'],
        sourceText: 'RKI SARI hospitalisations per 100k',
        levelLabel: 'Level (vs own usual peak)',
        rawLabel: 'SARI hospitalisations / 100k',
        relativeLevel: true,
        build: pathogen => scalarCountry('Germany', deAre, `${SARI_PATHOGEN_NAMES[pathogen]} SARI Hospitalization Incidence`, '00+'),
    },
};
const SIGNAL_IDS = Object.keys(SIGNALS) as Signal[];

const state = {
    signal: 'positivity' as Signal,
    pathogen: 'SARS-CoV-2' as ExplorePathogen,
    survtype: 'both' as ExploreSurvtype,
    metric: 'trend' as Metric,
    view: 'map' as View,
    weekIndex: 0,
    selected: null as string | null,
    coverageCountry: null as string | null,
};

type SignalData = Record<Signal, Record<ExplorePathogen, Map<string, CountrySeries>>>;
let allData = {} as SignalData;
let weekly = new Map<string, CountrySeries>();
let levelMax = 1;
let latestIndex = 0;
let playTimer: number | null = null;
let detailChart: Chart | null = null;
const today = new Date().toISOString().slice(0, 10);

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function hasAnyData(series: CountrySeries | undefined): boolean {
    if (!series) return false;
    for (let i = 0; i < euData.dates.length; i++) if (series.level(i) !== null) return true;
    return false;
}

function seriesFor(signal: Signal, pathogen: ExplorePathogen, country: string): CountrySeries | undefined {
    const series = allData[signal]?.[pathogen]?.get(country);
    return hasAnyData(series) ? series : undefined;
}

function recomputeData() {
    allData = Object.fromEntries(SIGNAL_IDS.map(signal => [signal, Object.fromEntries(
        EXPLORE_PATHOGENS.map(pathogen => [pathogen, SIGNALS[signal].build(pathogen, state.survtype)]))])) as SignalData;
    selectCurrentSeries();
}

function selectCurrentSeries() {
    weekly = allData[state.signal][state.pathogen];
    latestIndex = euData.dates.length - 1;
    search: for (let i = euData.dates.length - 1; i >= 0; i--) {
        if (euData.dates[i] > today) continue;
        for (const series of weekly.values()) {
            if (series.level(i) !== null) { latestIndex = i; break search; }
        }
    }
    if (SIGNALS[state.signal].relativeLevel) {
        levelMax = 100;
        return;
    }
    const levels: number[] = [];
    weekly.forEach(series => euData.dates.forEach((_, i) => {
        const value = series.level(i);
        if (value !== null) levels.push(value);
    }));
    levelMax = quantile(levels, 0.95) ?? 1;
}

function metricValue(country: string, index: number, series: Map<string, CountrySeries> = weekly): number | null {
    const values = series.get(country);
    if (!values) return null;
    return state.metric === 'trend' ? values.trend(index) : values.level(index);
}

function metricColor(value: number | null): string {
    return state.metric === 'trend' ? trendColor(value) : levelColor(value, levelMax);
}

function formatMetric(value: number | null, metric: Metric = state.metric): string {
    if (value === null) return '–';
    if (metric === 'trend') return `${trendArrow(value)} ${value.toFixed(2)}×`;
    return SIGNALS[state.signal].relativeLevel ? `${value.toFixed(0)} %` : `${value.toFixed(1)} %`;
}

function countriesWithData(): Tile[] {
    return EUROPE_TILES.filter(tile => weekly.has(tile.name));
}

/** Catalogue entries of the signal's kind for a country, excluding the sources already plotted. */
function candidateSources(code: string, signal: Signal = state.signal) {
    const def = SIGNALS[signal];
    return DATA_SOURCE_CATALOG.filter(source => source.kind === def.catalogKind &&
        source.countries.includes(code) && !def.sourceNames.includes(source.name));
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
    renderSegmented<Signal>('signalButtons', SIGNAL_IDS.map(signal => ({
        value: signal,
        label: `${SIGNALS[signal].label} · ${WORLD_TILES.filter(tile => seriesFor(signal, state.pathogen, tile.name)).length}`,
    })), state.signal, value => {
        state.signal = value;
        selectCurrentSeries();
        state.weekIndex = latestIndex;
        renderAll();
    });
    const def = SIGNALS[state.signal];
    const integrated = WORLD_TILES.filter(tile => seriesFor(state.signal, state.pathogen, tile.name));
    const candidates = WORLD_TILES.filter(tile => !integrated.includes(tile) && candidateSources(tile.code).length > 0);
    $('signalInfo').textContent = `${def.label}: ${def.sourceText}, integrated for ${integrated.length} ${integrated.length === 1 ? 'country' : 'countries'}` +
        ` (${integrated.map(t => t.code).join(', ') || 'none'}). Candidate ${def.catalogKind} sources are catalogued for ${candidates.length} more (dotted tiles).` +
        (def.relativeLevel ? ' Absolute values are not comparable between countries, so "Level" is relative to each country\'s own usual peak (95th percentile).' : '');
    $<HTMLSelectElement>('survtypeSelect').disabled = state.signal !== 'positivity';

    renderSegmented('pathogenButtons', EXPLORE_PATHOGENS.map(p => ({ value: p, label: p })), state.pathogen, value => {
        state.pathogen = value;
        selectCurrentSeries();
        state.weekIndex = latestIndex;
        renderAll();
    });
    renderSegmented<Metric>('metricButtons', [
        { value: 'trend', label: `Trend (${TREND_WINDOW_WEEKS} wk vs prior ${TREND_WINDOW_WEEKS} wk)` },
        { value: 'level', label: def.levelLabel },
    ], state.metric, value => { state.metric = value; renderAll(); });
    renderSegmented<View>('viewTabs', [
        { value: 'map', label: 'A · Tile map' },
        { value: 'stripes', label: 'B · Heat stripes' },
        { value: 'cards', label: 'C · Momentum cards' },
        { value: 'spark', label: 'D · Sparkline tiles' },
        { value: 'pathogens', label: 'E · Pathogen matrix' },
        { value: 'signals', label: 'F · Signal matrix' },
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
    const missing = `
            <span class="legend-nodata"><i style="background:${NO_DATA_COLOR}"></i> too little data</span>
            <span class="legend-nodata"><i class="legend-catalogued"></i> no data · source catalogued</span>`;
    if (state.metric === 'trend') {
        legend.innerHTML = `
            <span>Falling</span>
            <span class="legend-ramp">${[0.4, 0.6, 0.8, 1, 1.25, 1.6, 2.5].map(r => `<i style="background:${trendColor(r)}" title="${r}×"></i>`).join('')}</span>
            <span>Rising</span>${missing}`;
    } else {
        legend.innerHTML = `
            <span>0 %</span>
            <span class="legend-ramp">${[0, 0.2, 0.4, 0.6, 0.8, 1].map(f => `<i style="background:${levelColor(f * levelMax, levelMax)}"></i>`).join('')}</span>
            <span>≥ ${levelMax.toFixed(0)} %${SIGNALS[state.signal].relativeLevel ? ' of usual peak' : ''}</span>${missing}`;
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

/** Hatched tile for a country without data for the current signal; dotted if candidate sources exist. */
function renderMissingTile(tile: Tile, element: HTMLElement) {
    const candidates = candidateSources(tile.code);
    element.classList.add('no-source');
    element.classList.toggle('catalogued', candidates.length > 0);
    element.innerHTML = `<strong>${tile.code}</strong><small>${candidates.length > 0 ? `${candidates.length} catalogued` : 'no source'}</small>`;
    element.title = `${tile.name}: no ${SIGNALS[state.signal].label.toLowerCase()} data integrated — ` +
        (candidates.length > 0 ? `${candidates.length} candidate source(s) in the catalogue below` : 'no known source yet');
    element.setAttribute('aria-label', element.title);
    element.addEventListener('click', () => showCoverageFor(tile.code));
}

function renderMapTile(tile: Tile, element: HTMLButtonElement) {
    element.classList.toggle('selected', state.selected === tile.name);
    if (!weekly.has(tile.name)) return renderMissingTile(tile, element);
    const value = metricValue(tile.name, state.weekIndex);
    const background = metricColor(value);
    element.style.background = background;
    element.style.color = textColorFor(background);
    element.innerHTML = `<strong>${tile.code}</strong><small>${formatMetric(value)}</small>`;
    element.title = `${tile.name}: ${formatMetric(value)}`;
    element.setAttribute('aria-label', element.title);
    element.addEventListener('click', () => selectCountry(tile.name));
}

function renderOutsideEurope(render: (tile: Tile, element: HTMLButtonElement) => void): HTMLElement[] {
    const europeCodes = new Set(EUROPE_TILES.map(tile => tile.code));
    const title = document.createElement('h4');
    title.className = 'outside-europe-title';
    title.textContent = 'Outside Europe';
    const row = document.createElement('div');
    row.id = 'outsideEurope';
    row.className = 'outside-europe';
    row.append(...WORLD_TILES.filter(tile => !europeCodes.has(tile.code)).map(tile => {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'tile';
        element.dataset.country = tile.code;
        render(tile, element);
        return element;
    }));
    return [title, row];
}

function renderMapView(container: HTMLElement) {
    const grid = createTileGrid(EUROPE_TILES, renderMapTile);
    const note = document.createElement('p');
    note.className = 'view-note';
    note.textContent = 'Equal-size tiles keep small countries tappable on phones. Hatched tiles have no integrated data for the selected signal; dotted ones have candidate sources in the catalogue (tap to see them). Use the week slider or ▶ Play to watch a wave spread.';
    container.replaceChildren(grid, ...renderOutsideEurope(renderMapTile), note);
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
        .map(tile => ({ tile, values: weekly.get(tile.name)!, ratio: weekly.get(tile.name)!.trend(end), level: weekly.get(tile.name)!.level(end) }))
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
        const series = Array.from({ length: end - start + 1 }, (_, i) => card.values.level(start + i));
        sparklines.push([canvas, series, card.ratio !== null && card.ratio > 1.1 ? '#c62828' : '#24649b']);
        element.addEventListener('click', () => selectCountry(card.tile.name));
        grid.appendChild(element);
    }
    const note = document.createElement('p');
    note.className = 'view-note';
    note.textContent = 'Countries sorted by momentum (fastest rising first) with a 26-week level sparkline. Works without any map and degrades nicely on narrow screens.';
    container.replaceChildren(grid, note);
    sparklines.forEach(([canvas, series, color]) => drawSparkline(canvas, series, color));
}

// ---------------------------------------------------------------- option D: sparkline tiles

function renderSparkView(container: HTMLElement) {
    const start = Math.max(0, state.weekIndex - SPARK_WEEKS + 1);
    const sparklines: [HTMLCanvasElement, (number | null)[], string][] = [];
    const render = (tile: Tile, element: HTMLButtonElement) => {
        renderMapTile(tile, element);
        const series = weekly.get(tile.name);
        if (!series) return;
        const canvas = document.createElement('canvas');
        canvas.className = 'tile-spark';
        element.appendChild(canvas);
        sparklines.push([canvas, Array.from({ length: state.weekIndex - start + 1 }, (_, i) => series.level(start + i)), element.style.color]);
    };
    const grid = createTileGrid(EUROPE_TILES, render);
    const note = document.createElement('p');
    note.className = 'view-note';
    note.textContent = `Geographic small multiples: each tile carries its own ${SPARK_WEEKS}-week level sparkline (own y-axis) on top of the trend/level colour, so the shape of the wave is visible without tapping.`;
    container.replaceChildren(grid, ...renderOutsideEurope(render), note);
    sparklines.forEach(([canvas, series, color]) => drawSparkline(canvas, series, color));
}

// ---------------------------------------------------------------- option E: pathogen matrix

function matrixCell(label: string, background: string, title: string, onClick: () => void, selected = false): HTMLButtonElement {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'matrix-cell';
    cell.textContent = label;
    cell.style.background = background;
    cell.style.color = textColorFor(background);
    cell.title = title;
    cell.setAttribute('aria-label', title);
    cell.classList.toggle('selected', selected);
    cell.addEventListener('click', onClick);
    return cell;
}

function matrixHeader(labels: string[]): HTMLElement[] {
    return ['', ...labels].map(text => {
        const header = document.createElement('div');
        header.className = 'matrix-header';
        header.textContent = text;
        return header;
    });
}

function matrixLabel(tile: Tile): HTMLButtonElement {
    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'stripes-label';
    label.textContent = tile.name;
    label.classList.toggle('selected', state.selected === tile.name);
    label.addEventListener('click', () => selectCountry(tile.name));
    return label;
}

function renderPathogenMatrix(container: HTMLElement) {
    const index = state.weekIndex;
    const strongest = (values: (number | null)[]) => Math.max(...values.map(v => v ?? -Infinity));
    const rows = EUROPE_TILES
        .filter(tile => EXPLORE_PATHOGENS.some(pathogen => seriesFor(state.signal, pathogen, tile.name)))
        .map(tile => ({ tile, values: EXPLORE_PATHOGENS.map(pathogen => metricValue(tile.name, index, allData[state.signal][pathogen])) }))
        .sort((a, b) => strongest(b.values) - strongest(a.values));
    const table = document.createElement('div');
    table.className = 'matrix';
    table.id = 'pathogenMatrix';
    table.style.gridTemplateColumns = `minmax(5em, 9em) repeat(${EXPLORE_PATHOGENS.length}, minmax(0, 1fr))`;
    table.append(...matrixHeader([...EXPLORE_PATHOGENS]));
    for (const row of rows) {
        table.appendChild(matrixLabel(row.tile));
        EXPLORE_PATHOGENS.forEach((pathogen, i) => {
            const value = row.values[i];
            table.appendChild(matrixCell(formatMetric(value), metricColor(value), `${row.tile.name} · ${pathogen}: ${formatMetric(value)}`, () => {
                state.pathogen = pathogen;
                selectCurrentSeries();
                selectCountry(row.tile.name);
            }, state.selected === row.tile.name && state.pathogen === pathogen));
        });
    }
    const note = document.createElement('p');
    note.className = 'view-note';
    note.textContent = '"What is going around where": all pathogens side by side for the selected signal and week, sorted by the strongest value in each row. Tap a cell to switch pathogen and open the country.';
    container.replaceChildren(table, note);
}

// ---------------------------------------------------------------- option F: signal matrix

function renderSignalMatrix(container: HTMLElement) {
    const index = state.weekIndex;
    const rows = WORLD_TILES
        .map(tile => ({
            tile,
            cells: SIGNAL_IDS.map(signal => ({ signal, series: seriesFor(signal, state.pathogen, tile.name), candidates: candidateSources(tile.code, signal) })),
        }))
        .filter(row => row.cells.some(cell => cell.series || cell.candidates.length > 0));
    const score = (row: typeof rows[number]) => row.cells.filter(c => c.series).length * 100 + row.cells.filter(c => c.candidates.length > 0).length;
    rows.sort((a, b) => score(b) - score(a) || a.tile.name.localeCompare(b.tile.name));

    const table = document.createElement('div');
    table.className = 'matrix';
    table.id = 'signalMatrix';
    table.style.gridTemplateColumns = `minmax(5em, 9em) repeat(${SIGNAL_IDS.length}, minmax(0, 1fr))`;
    table.append(...matrixHeader(SIGNAL_IDS.map(signal => SIGNALS[signal].label)));
    for (const row of rows) {
        table.appendChild(matrixLabel(row.tile));
        for (const cell of row.cells) {
            const name = `${row.tile.name} · ${SIGNALS[cell.signal].label}`;
            let element: HTMLElement;
            if (cell.series) {
                const value = state.metric === 'trend' ? cell.series.trend(index) : cell.series.level(index);
                const max = cell.signal === state.signal ? levelMax : (SIGNALS[cell.signal].relativeLevel ? 100 : levelMax);
                const text = value === null ? '–' : state.metric === 'trend' ? formatMetric(value) : `${value.toFixed(SIGNALS[cell.signal].relativeLevel ? 0 : 1)} %`;
                element = matrixCell(text, state.metric === 'trend' ? trendColor(value) : levelColor(value, max), `${name}: ${text}`, () => {
                    state.signal = cell.signal;
                    selectCurrentSeries();
                    selectCountry(row.tile.name);
                }, state.selected === row.tile.name && state.signal === cell.signal);
                element.dataset.status = 'integrated';
            } else if (cell.candidates.length > 0) {
                element = matrixCell(`${cell.candidates.length} catalogued`, NO_DATA_COLOR, `${name}: ${cell.candidates.map(c => c.name).join('; ')}`, () => showCoverageFor(row.tile.code));
                element.classList.add('no-source', 'catalogued');
                element.dataset.status = 'catalogued';
            } else {
                element = document.createElement('div');
                element.className = 'matrix-empty';
                element.textContent = '—';
                element.dataset.status = 'none';
            }
            element.dataset.country = row.tile.code;
            element.dataset.signal = cell.signal;
            table.appendChild(element);
        }
    }
    const note = document.createElement('p');
    note.className = 'view-note';
    note.textContent = 'Which surveillance signals exist where: coloured cells are integrated (tap to switch signal), dotted cells have candidate sources in the catalogue (tap to list them), "—" means nothing known yet. Hospital and lab positivity share the catalogue\'s "clinical" bucket. Doubles as the integration backlog.';
    container.replaceChildren(table, note);
}

// ---------------------------------------------------------------- detail panel

function selectCountry(country: string) {
    state.selected = country;
    renderAll();
}

function renderDetail() {
    const panel = $('detailPanel');
    const country = state.selected;
    detailChart?.destroy();
    detailChart = null;
    if (!country) {
        panel.innerHTML = '<p class="detail-placeholder">Tap a country to see its history, the signals available for it and other known sources.</p>';
        return;
    }
    const def = SIGNALS[state.signal];
    const series = seriesFor(state.signal, state.pathogen, country);
    const tile = WORLD_TILES.find(t => t.name === country);
    const otherSources = DATA_SOURCE_CATALOG.filter(source =>
        tile && !def.sourceNames.includes(source.name) && source.countries.includes(tile.code));
    panel.innerHTML = `
        <h3 id="detailTitle"></h3>
        <p id="detailSummary"></p>
        <div id="detailSignals" class="segmented" role="group" aria-label="Signals for this country"></div>
        <div class="detail-chart"><canvas id="detailChart"></canvas></div>
        <p id="detailChartSource" class="view-note"></p>
        <h4 id="detailOtherSourcesTitle"></h4>
        <ul class="detail-sources"></ul>
        <p><a href="index.html">Open full dashboard →</a> (shows the integrated national sources as separate charts)</p>`;
    $('detailTitle').textContent = country;
    $('detailOtherSourcesTitle').textContent = `Other known sources for ${country} (${otherSources.length}) — not plotted here`;
    $('detailSummary').textContent = series
        ? `${state.pathogen} · ${def.label} · week ending ${euData.dates[state.weekIndex]}: level ${formatMetric(series.level(state.weekIndex), 'level')}${def.relativeLevel ? ' of usual peak' : ''}, trend ${formatMetric(series.trend(state.weekIndex), 'trend')}`
        : `No ${def.label.toLowerCase()} data for ${state.pathogen} integrated for ${country} yet.`;
    $('detailSignals').replaceChildren(...SIGNAL_IDS.map(signal => {
        const available = seriesFor(signal, state.pathogen, country);
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.value = signal;
        button.disabled = !available;
        button.setAttribute('aria-pressed', String(signal === state.signal));
        button.textContent = `${SIGNALS[signal].label}: ${available ? formatMetric(available.trend(state.weekIndex), 'trend') : 'n/a'}`;
        button.addEventListener('click', () => {
            state.signal = signal;
            selectCurrentSeries();
            renderAll();
        });
        return button;
    }));
    const survtypeLabel = state.signal === 'positivity' ? ` (${$<HTMLSelectElement>('survtypeSelect').selectedOptions[0]?.textContent ?? ''})` : '';
    $('detailChartSource').textContent = `Chart and tile colour: ${def.sourceText} only${survtypeLabel}. Use the signal buttons above to compare.`;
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

    if (!series) {
        panel.querySelector('.detail-chart')!.remove();
        return;
    }
    const end = latestIndex;
    const start = Math.max(0, end - 2 * STRIPES_WEEKS);
    const labels = euData.dates.slice(start, end + 1);
    const data = labels.map((_, i) => series.raw(start + i));
    detailChart = new Chart($<HTMLCanvasElement>('detailChart'), {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: `${state.pathogen} ${def.rawLabel}`,
                data,
                borderColor: '#24649b',
                backgroundColor: '#24649b',
                pointRadius: labels.map((_, i) => start + i === state.weekIndex ? 4 : 0),
                borderWidth: 1.5,
                spanGaps: def.relativeLevel,
            }],
        },
        options: {
            animation: false,
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { x: { ticks: { maxTicksLimit: 6 } }, y: { beginAtZero: true, title: { display: true, text: def.rawLabel } } },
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
    else if (state.view === 'cards') renderCardsView(container);
    else if (state.view === 'spark') renderSparkView(container);
    else if (state.view === 'pathogens') renderPathogenMatrix(container);
    else renderSignalMatrix(container);
    renderDetail();
}

recomputeData();
state.weekIndex = latestIndex;
populateFilters();
bindStaticControls();
renderAll();
renderCoverage();
