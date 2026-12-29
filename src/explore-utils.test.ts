import { describe, test, expect } from "bun:test";
import {
    EUROPE_TILES, WORLD_TILES, NO_DATA_COLOR,
    buildCountryWeekly, positivityAt, trendRatioAt, trendAt, latestIndexWithData, quantile,
    trendColor, levelColor, textColorFor, trendArrow, gridSize, tileByName,
    isoWeekKey, alignWeekly, scalarTrendRatioAt, relativeLevelAt,
} from "./explore-utils";
import type { Datapoint, TimeseriesData } from "./utils";

const week = (positive: number, tests: number): Datapoint => ({ positive, tests });

describe('tile layouts', () => {
    test.each([['Europe', EUROPE_TILES], ['World', WORLD_TILES]])('%s tiles have unique codes and positions', (_, tiles) => {
        expect(new Set(tiles.map(t => t.code)).size).toBe(tiles.length);
        expect(new Set(tiles.map(t => `${t.col},${t.row}`)).size).toBe(tiles.length);
        expect(tiles.every(t => t.col >= 0 && t.row >= 0)).toBe(true);
    });

    test('covers every ERVISS country name', () => {
        for (const name of ['Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France', 'Germany', 'Greece', 'Hungary', 'Iceland', 'Ireland', 'Italy', 'Latvia', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Malta', 'Netherlands', 'Norway', 'Poland', 'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden']) {
            expect(tileByName(EUROPE_TILES, name)).toBeDefined();
        }
    });

    test('gridSize spans the furthest tile', () => {
        expect(gridSize([{ code: 'A', name: 'A', col: 2, row: 0 }, { code: 'B', name: 'B', col: 0, row: 3 }])).toEqual({ cols: 3, rows: 4 });
    });
});

describe('buildCountryWeekly', () => {
    const data: TimeseriesData = {
        dates: ['2025-01-01', '2025-01-08'],
        series: [
            { name: 'SARS-CoV-2 Positivity (Sentinel)', country: 'Czechia', survtype: 'primary care sentinel', type: 'raw', frequencyInDays: 7, dataType: 'positivity', values: [week(1, 10), week(2, 10)] },
            { name: 'SARS-CoV-2 Positivity (Non-Sentinel)', country: 'Czechia', survtype: 'non-sentinel', type: 'raw', frequencyInDays: 7, dataType: 'positivity', values: [week(5, 50), week(100, 0)] },
            { name: 'SARS-CoV-2 Positivity (Sentinel) (28d avg)', country: 'Czechia', survtype: 'primary care sentinel', type: 'averaged', frequencyInDays: 7, dataType: 'positivity', values: [week(9, 9), week(9, 9)] },
            { name: 'Influenza Positivity (Sentinel)', country: 'Czechia', survtype: 'primary care sentinel', type: 'raw', frequencyInDays: 7, dataType: 'positivity', values: [week(7, 7), week(7, 7)] },
            { name: 'SARS-CoV-2 Positivity (Sentinel)', country: 'Austria', survtype: 'primary care sentinel', type: 'raw', frequencyInDays: 7, dataType: 'positivity', values: [week(3, 30), week(4, 40)] },
        ],
    };

    test('sums sentinel and non-sentinel raw series per country', () => {
        const result = buildCountryWeekly(data, 'SARS-CoV-2', 'both');
        expect(result.get('Czechia')).toEqual([week(6, 60), week(2, 10)]);
        expect(result.get('Austria')).toEqual([week(3, 30), week(4, 40)]);
    });

    test('ignores detections reported without tests', () => {
        const result = buildCountryWeekly(data, 'SARS-CoV-2', 'non-sentinel');
        expect(result.get('Czechia')).toEqual([week(5, 50), week(0, 0)]);
    });

    test('filters by surveillance type and pathogen', () => {
        expect(buildCountryWeekly(data, 'SARS-CoV-2', 'primary care sentinel').get('Czechia')).toEqual([week(1, 10), week(2, 10)]);
        expect(buildCountryWeekly(data, 'Influenza', 'both').get('Czechia')).toEqual([week(7, 7), week(7, 7)]);
        expect(buildCountryWeekly(data, 'RSV', 'both').size).toBe(0);
    });
});

describe('positivityAt / trendRatioAt', () => {
    const values = [week(10, 100), week(10, 100), week(10, 100), week(10, 100), week(20, 100), week(20, 100), week(20, 100), week(20, 100), week(1, 5)];

    test('positivityAt sums the window and requires enough tests', () => {
        expect(positivityAt(values, 0)).toBe(10);
        expect(positivityAt(values, 4, 2)).toBe(15);
        expect(positivityAt(values, 8)).toBeNull();
        expect(positivityAt(values, 8, 1, 1)).toBe(20);
        expect(positivityAt(values, 99)).toBeNull();
    });

    test('trendRatioAt compares the last N weeks with the N weeks before', () => {
        expect(trendRatioAt(values, 7)).toBe(2);
        expect(trendAt(values, 7)).toBe('negative');
        expect(trendRatioAt(values, 3)).toBeNull(); // not enough history
        expect(trendRatioAt([week(0, 100), week(5, 100)], 1, 1)).toBeNull(); // division by zero
        expect(trendRatioAt([week(1, 5), week(1, 5)], 1, 1)).toBeNull(); // too few tests
    });
});

describe('latestIndexWithData', () => {
    test('skips future and empty weeks', () => {
        const countries = new Map([['A', [week(1, 10), week(1, 10), week(0, 0), week(1, 10)]]]);
        expect(latestIndexWithData(['2025-01-01', '2025-01-08', '2025-01-15', '2099-01-01'], countries, '2025-02-01')).toBe(1);
    });
});

describe('quantile', () => {
    test('interpolates and ignores non-finite values', () => {
        expect(quantile([1, 2, 3, 4, NaN], 0.5)).toBe(2.5);
        expect(quantile([5], 0.95)).toBe(5);
        expect(quantile([], 0.5)).toBeNull();
    });
});

describe('colours', () => {
    test('trendColor is diverging around the neutral band', () => {
        expect(trendColor(null)).toBe(NO_DATA_COLOR);
        expect(trendColor(1)).toBe('#eeeeee');
        expect(trendColor(4)).toBe('#c62828');
        expect(trendColor(0.25)).toBe('#2e7d32');
        expect(trendColor(1.5)).not.toBe(trendColor(1 / 1.5));
    });

    test('levelColor scales up to max', () => {
        expect(levelColor(null, 10)).toBe(NO_DATA_COLOR);
        expect(levelColor(0, 10)).toBe('#f3f7fb');
        expect(levelColor(10, 10)).toBe('#1f4e79');
        expect(levelColor(50, 10)).toBe('#1f4e79');
    });

    test('textColorFor picks a readable foreground', () => {
        expect(textColorFor('#ffffff')).toBe('#222222');
        expect(textColorFor('#1f4e79')).toBe('#ffffff');
    });

    test('trendArrow mirrors trend classification', () => {
        expect(trendArrow(2)).toBe('▲');
        expect(trendArrow(0.5)).toBe('▼');
        expect(trendArrow(1)).toBe('▶');
        expect(trendArrow(null)).toBe('·');
    });
});

describe('scalar signal helpers', () => {
    test('isoWeekKey handles year boundaries', () => {
        expect(isoWeekKey('2026-12-17')).toBe('2026-W51');
        expect(isoWeekKey('2026-12-14')).toBe('2026-W51');
        expect(isoWeekKey('2021-01-03')).toBe('2020-W53');
        expect(isoWeekKey('2024-12-30')).toBe('2025-W01');
    });

    test('alignWeekly matches different weekdays of the same ISO week', () => {
        const aligned = alignWeekly(['2026-12-10', '2026-12-17', '2026-12-24'], ['2026-12-09', '2026-12-16'], [5, 7]);
        expect(aligned).toEqual([5, 7, null]);
    });

    test('scalarTrendRatioAt compares window means and tolerates gaps', () => {
        const values = [1, 1, 1, 1, 2, null, 2, 2];
        expect(scalarTrendRatioAt(values, 7)).toBe(2);
        expect(scalarTrendRatioAt(values, 6)).toBeNull(); // not enough history before
        expect(scalarTrendRatioAt([null, null, null, 1, 2, 2, 2, 2], 7)).toBeNull();
        expect(scalarTrendRatioAt([0, 0, 0, 0, 1, 1, 1, 1], 7)).toBeNull();
    });

    test('relativeLevelAt expresses values against a reference', () => {
        expect(relativeLevelAt([5, 10], 1, 20)).toBe(50);
        expect(relativeLevelAt([5, null], 1, 20)).toBeNull();
        expect(relativeLevelAt([5], 0, null)).toBeNull();
    });
});
