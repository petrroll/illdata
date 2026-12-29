import { describe, test, expect } from "bun:test";
import { DATA_SOURCE_CATALOG, bestAccessByCountry, sortCatalog, ACCESS_RANK, type DataSourceEntry } from "./data-source-catalog";
import { WORLD_TILES } from "./explore-utils";

describe('DATA_SOURCE_CATALOG', () => {
    test('entries have unique names and absolute URLs', () => {
        expect(new Set(DATA_SOURCE_CATALOG.map(s => s.name)).size).toBe(DATA_SOURCE_CATALOG.length);
        for (const source of DATA_SOURCE_CATALOG) {
            expect(() => new URL(source.url)).not.toThrow();
        }
    });

    test('every referenced country has a tile on the world map', () => {
        const codes = new Set(WORLD_TILES.map(t => t.code));
        for (const source of DATA_SOURCE_CATALOG) {
            for (const country of source.countries) expect(codes.has(country)).toBe(true);
        }
    });
});

describe('bestAccessByCountry', () => {
    test('keeps the most integrable access per country', () => {
        const catalog: DataSourceEntry[] = [
            { name: 'a', url: 'https://a', region: 'europe', countries: ['CZ', 'SK'], kind: 'wastewater', access: 'dashboard' },
            { name: 'b', url: 'https://b', region: 'europe', countries: ['CZ'], kind: 'clinical', access: 'integrated' },
            { name: 'c', url: 'https://c', region: 'europe', countries: ['SK'], kind: 'forecast', access: 'info' },
        ];
        const best = bestAccessByCountry(catalog);
        expect(best.get('CZ')).toBe('integrated');
        expect(best.get('SK')).toBe('dashboard');
        expect(best.has('AT')).toBe(false);
    });
});

describe('sortCatalog', () => {
    test('orders by access rank, then name', () => {
        const sorted = sortCatalog();
        for (let i = 1; i < sorted.length; i++) {
            const prev = ACCESS_RANK[sorted[i - 1].access];
            const curr = ACCESS_RANK[sorted[i].access];
            expect(prev).toBeGreaterThanOrEqual(curr);
            if (prev === curr) expect(sorted[i - 1].name.localeCompare(sorted[i].name)).toBeLessThanOrEqual(0);
        }
    });
});
