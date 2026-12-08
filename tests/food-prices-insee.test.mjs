import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { collect, DATA_URL, FOODS, parseInsee } from '../scripts/lib/food-prices-adapters/insee.mjs';
import { collectFoodSource } from '../scripts/lib/food-prices-fetch.mjs';
import { mergeFoodSnapshot } from '../scripts/lib/food-prices-seed.mjs';

// The IPC-PM-2015 response of 2026-12-08 (lastNObservations=1): every live monthly series, plus two stopped monthly
// series and two annual series to prove they are ignored.
const xml = readFileSync(new URL('./fixtures/food-prices/insee.xml', import.meta.url), 'utf8');
const NOW = new Date('2026-12-08T08:00:00Z');
const seriesOf = idbank => new RegExp(`<Series [^>]*IDBANK="${idbank}"[^>]*>[\\s\\S]*?</Series>`);
const editSeries = (idbank, change) => xml.replace(seriesOf(idbank), change);

test('INSEE keeps the newest month of the food basket and nothing else in the dataflow', () => {
  const observations = parseInsee(xml);
  assert.equal(observations.length, Object.keys(FOODS).length);
  assert.ok(observations.every(row => row.date === '2026-10-01' && row.currency === 'EUR' && row.market === 'Metropolitan France average'
    && row.marketType === 'retail' && row.price > 0));
  const find = item => observations.find(row => row.item === item);
  assert.deepEqual(find('Baguette'), { item: 'Baguette', market: 'Metropolitan France average', marketType: 'retail', unit: '1 kg',
    currency: 'EUR', date: '2026-10-01', price: 4.12, origin: '' });
  assert.deepEqual([find('Tomatoes').price, find('Carrots').price, find('Apples').price], [4.25, 2.18, 3.01]);
  assert.deepEqual([find('Avocado').unit, find('Oysters, medium').unit], ['1 piece', '1 dozen']);
  // INSEE's English titles name both of these "T-bone steak"; the French labels tell them apart.
  assert.deepEqual([find('Beef rib-eye steak').price, find('Beef rib on the bone').price], [32.52, 30.76]);
  // Fuel, flowers, services, café drinks and stopped series stay out.
  assert.ok(!observations.some(row => /diesel|petrol|fuel|butane|tulip|azalea|rose|cyclamen|beer|cola|hotel|water|plumbing|cod/i.test(row.item)));
  const keys = observations.map(row => `${row.item}|${row.unit}`);
  assert.equal(new Set(keys).size, keys.length);
});

test('INSEE leaves out a food whose newest price is older than the basket month', () => {
  const lagging = editSeries('000641429', series => series.replace('TIME_PERIOD="2026-10"', 'TIME_PERIOD="2026-09"'));
  const observations = parseInsee(lagging);
  assert.equal(observations.length, Object.keys(FOODS).length - 1);
  assert.ok(!observations.some(row => row.item === 'Tomatoes'));
  assert.ok(observations.every(row => row.date === '2026-10-01'));
});

test('INSEE skips a basket series once it is stopped', () => {
  const stopped = editSeries('000641429', series => series.replace('SERIE_ARRETEE="FALSE"', 'SERIE_ARRETEE="TRUE"'));
  assert.ok(!parseInsee(stopped).some(row => row.item === 'Tomatoes'));
});

test('INSEE reads the newest observation when a series carries more than one', () => {
  const two = editSeries('000442423', series => series.replace('<Obs ', '<Obs TIME_PERIOD="2026-09" OBS_VALUE="4.10" OBS_STATUS="A"/><Obs '));
  assert.equal(parseInsee(two).find(row => row.item === 'Baguette').price, 4.12);
});

test('INSEE fails closed on a relabelled series, a changed unit or measure, a broken price or a thin basket', () => {
  assert.throws(() => parseInsee('<message:StructureSpecificData xmlns:message="m"/>'), /series missing/);
  assert.throws(() => parseInsee(editSeries('000442423', series => series.replace('Pain baguette (1 kg)', 'Gazole (1 litre)'))), /000442423 relabelled/);
  assert.throws(() => parseInsee(editSeries('000442423', series => series.replace('UNIT_MEASURE="EUROS"', 'UNIT_MEASURE="FRANCS"'))), /000442423 format changed/);
  assert.throws(() => parseInsee(editSeries('000442423', series => series.replace('UNIT_MULT="0"', 'UNIT_MULT="3"'))), /000442423 format changed/);
  assert.throws(() => parseInsee(editSeries('000442423', series => series.replace('FREQ="M"', 'FREQ="A"'))), /000442423 format changed/);
  assert.throws(() => parseInsee(editSeries('000442423', series => series.replace('OBS_VALUE="4.12"', 'OBS_VALUE="NaN"'))), /000442423 observation format changed/);
  assert.throws(() => parseInsee(editSeries('000442423', series => series.replace('TIME_PERIOD="2026-10"', 'TIME_PERIOD="2026-Q4"'))), /000442423 observation format changed/);
  // Ten foods stopping at once is a dataflow change, not a short month.
  const thin = Object.keys(FOODS).slice(0, 10).reduce((doc, idbank) => doc.replace(seriesOf(idbank), series => series.replace('SERIE_ARRETEE="FALSE"', 'SERIE_ARRETEE="TRUE"')), xml);
  assert.throws(() => parseInsee(thin), /newest month has 34 foods/);
});

test('INSEE collect makes one request and names the foods missing from the newest month', async () => {
  const requests = [];
  const warnings = [];
  const ctx = doc => ({ now: NOW, warn: message => warnings.push(message), get: async (url, options) => {
    requests.push(url);
    assert.equal(options.headers.Accept, 'application/xml');
    return doc;
  } });
  const report = await collect(ctx(xml));
  assert.deepEqual(requests, [DATA_URL]);
  assert.equal(report.reportUrl, DATA_URL);
  assert.deepEqual(report.refreshedReports, [{ date: '2026-10-01' }]);
  assert.deepEqual(warnings, []);
  await collect(ctx(editSeries('000641429', series => series.replace('TIME_PERIOD="2026-10"', 'TIME_PERIOD="2026-09"'))));
  assert.deepEqual(warnings, ['1 basket foods have no 2026-10 price']);
});

test('INSEE runs end to end on the publisher host and merges as a monthly report', async () => {
  const result = await collectFoodSource('insee', { now: NOW, pause: async () => {}, fetchFn: async url => {
    assert.equal(url, DATA_URL);
    return new Response(xml, { headers: { 'content-type': 'application/xml;charset=UTF-8' } });
  } });
  assert.equal(result.observations.length, Object.keys(FOODS).length);
  const merged = mergeFoodSnapshot(undefined, result);
  assert.deepEqual([...new Set(merged.observations.map(row => row.date))], ['2026-10-01']);
  // A redirect off the publisher host is refused.
  await assert.rejects(collectFoodSource('insee', { now: NOW, pause: async () => {},
    fetchFn: async () => new Response(null, { status: 302, headers: { location: 'https://example.com/IPC-PM-2015' } }) }), /left its publisher/);
});
