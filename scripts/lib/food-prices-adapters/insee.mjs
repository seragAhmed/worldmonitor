import { XMLParser } from 'fast-xml-parser';
import { monthDate, positive, priceReport } from './monthly.mjs';

// INSEE BDM dataflow IPC-PM-2015: monthly average consumer prices in metropolitan France. Most of its 307 series are
// discontinued, and the live ones mix food with fuel, flowers and services, so the basket is named here by idbank.
export const DATA_URL = 'https://bdm.insee.fr/series/sdmx/data/IPC-PM-2015?lastNObservations=1';
const TITLE_PREFIX = 'Prix moyens mensuels de vente au détail en métropole - ';

// idbank -> [French series label, English item, unit]. The French label is checked on every run, so a reused idbank
// fails instead of publishing a price under the wrong name. The English item names are ours: INSEE's TITLE_EN calls
// both the entrecôte and the bone-in rib "T-bone steak", and brown shrimp "Shrimps".
export const FOODS = {
  '000442423': ['Pain baguette (1 kg)', 'Baguette', '1 kg'],
  '000442432': ['Boeuf : filet (1 kg)', 'Beef fillet', '1 kg'],
  '000442433': ['Boeuf : faux filet (1 kg)', 'Beef sirloin', '1 kg'],
  '000442434': ['Boeuf : rumsteack (1 kg)', 'Beef rump steak', '1 kg'],
  '000442435': ['Boeuf : entrecôte (1 kg)', 'Beef rib-eye steak', '1 kg'],
  '000442436': ['Boeuf : bifteck dans la bavette (1 kg)', 'Beef flank steak', '1 kg'],
  '000442437': ['Boeuf : côte avec os (1 kg)', 'Beef rib on the bone', '1 kg'],
  '000442441': ['Veau : escalope (1 kg)', 'Veal escalope', '1 kg'],
  '000442448': ['Porc : rôti dans le filet (1 kg)', 'Pork loin roast', '1 kg'],
  '000442450': ['Porc : échine avec os (1 kg)', 'Pork shoulder on the bone', '1 kg'],
  '000442453': ['Lapin entier (1 kg)', 'Whole rabbit', '1 kg'],
  '000442454': ['Foie de veau frais (1 kg)', 'Fresh calf liver', '1 kg'],
  '000849397': ['Jambon supérieur (1 kg)', 'Cooked ham, premium', '1 kg'],
  '000641354': ['Crevettes roses tropicales (1 kg)', 'Tropical prawns', '1 kg'],
  '000641355': ['Huîtres creuses calibre moyen (une douzaine)', 'Oysters, medium', '1 dozen'],
  '000641405': ['Baudroie (lotte) en tranche (1 kg)', 'Monkfish, sliced', '1 kg'],
  '000641408': ['Filet de merlan (1 kg)', 'Whiting fillet', '1 kg'],
  '000641413': ['Soles (1 kg)', 'Sole', '1 kg'],
  '000641416': ['Coquilles Saint-Jacques entières (1 kg)', 'Scallops, whole', '1 kg'],
  '000641417': ['Crevettes grises (1 kg)', 'Brown shrimp', '1 kg'],
  '000641418': ['Moules de bouchots (1 kg)', 'Mussels (bouchot)', '1 kg'],
  '000641419': ['Tourteaux (1 kg)', 'Edible crab', '1 kg'],
  '000641359': ['Haricots verts (1 kg)', 'Green beans', '1 kg'],
  '000641360': ['Pommes de terre de conservation (1 kg)', 'Potatoes', '1 kg'],
  '000641430': ['Pommes de terre nouvelles (1 kg)', 'New potatoes', '1 kg'],
  '000641422': ['Carottes (1 kg)', 'Carrots', '1 kg'],
  '000641423': ['Champignons de Paris (1 kg)', 'Button mushrooms', '1 kg'],
  '000641425': ['Courgettes (1 kg)', 'Courgettes', '1 kg'],
  '000641426': ['Endives (1 kg)', 'Endives', '1 kg'],
  '000641427': ['Oignons (1 kg)', 'Onions', '1 kg'],
  '000641428': ['Poireaux (1 kg)', 'Leeks', '1 kg'],
  '000641429': ['Tomates (1 kg)', 'Tomatoes', '1 kg'],
  '010596274': ['Poivrons (1 kg)', 'Sweet peppers', '1 kg'],
  '001791254': ['Chou-fleur (pièce)', 'Cauliflower', '1 piece'],
  '001791256': ['Artichauts (pièce)', 'Artichoke', '1 piece'],
  '001791255': ['Avocat (pièce)', 'Avocado', '1 piece'],
  '001791257': ['Kiwi (pièce)', 'Kiwi', '1 piece'],
  '010536481': ['Pamplemousses roses (pièce)', 'Pink grapefruit', '1 piece'],
  '000641365': ['Oranges (1 kg)', 'Oranges', '1 kg'],
  '000641367': ['Pommes (1 kg)', 'Apples', '1 kg'],
  '000641369': ['Poires (1 kg)', 'Pears', '1 kg'],
  '000641432': ['Bananes (1 kg)', 'Bananas', '1 kg'],
  '000641434': ['Citrons (1 kg)', 'Lemons', '1 kg'],
  '000641435': ['Clémentines (1 kg)', 'Clementines', '1 kg'],
};
// 44 foods are live today; fewer than this in the newest month means the dataflow changed, not a short month.
const MIN_FOODS = 35;

const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '', removeNSPrefix: true, processEntities: false,
  isArray: name => name === 'Series' || name === 'Obs',
});

/** Read the newest month of the basket's metropolitan average prices, failing on a relabelled or reshaped series. */
export function parseInsee(xml) {
  const dataSet = parser.parse(xml)?.StructureSpecificData?.DataSet;
  if (!Array.isArray(dataSet?.Series)) throw new Error('INSEE IPC-PM-2015 series missing');
  const latest = [];
  for (const series of dataSet.Series) {
    const food = FOODS[series.IDBANK];
    if (!food) continue;
    if (series.TITLE_FR !== TITLE_PREFIX + food[0]) throw new Error(`INSEE series ${series.IDBANK} relabelled: ${series.TITLE_FR}`);
    if (series.FREQ !== 'M' || series.REF_AREA !== 'FM' || series.NATURE !== 'PRIX_MOYEN' || series.UNIT_MEASURE !== 'EUROS'
      || String(series.UNIT_MULT) !== '0') throw new Error(`INSEE series ${series.IDBANK} format changed`);
    // A stopped series keeps its last price for years; it is not a current one.
    if (series.SERIE_ARRETEE !== 'FALSE') continue;
    // INSEE lists observations newest first; sort rather than trust that.
    const obs = [...(series.Obs ?? [])].sort((a, b) => String(b.TIME_PERIOD).localeCompare(String(a.TIME_PERIOD)))[0];
    const date = monthDate(obs?.TIME_PERIOD);
    if (!date || !positive(obs.OBS_VALUE)) throw new Error(`INSEE series ${series.IDBANK} observation format changed`);
    latest.push({ item: food[1], market: 'Metropolitan France average', marketType: 'retail', unit: food[2], currency: 'EUR', date,
      price: Number(obs.OBS_VALUE), origin: '' });
  }
  // A series that has not reached the newest month yet is left out rather than shown as current.
  const month = latest.map(row => row.date).sort().at(-1);
  const observations = latest.filter(row => row.date === month);
  if (observations.length < MIN_FOODS) throw new Error(`INSEE newest month has ${observations.length} foods`);
  return observations;
}

/** Read the newest observation of every IPC-PM-2015 series in one request. */
export async function collect(ctx) {
  const observations = parseInsee(await ctx.get(DATA_URL, { headers: { Accept: 'application/xml' } }));
  const missing = Object.keys(FOODS).length - observations.length;
  if (missing) ctx.warn(`${missing} basket foods have no ${observations[0].date.slice(0, 7)} price`);
  return priceReport(observations, DATA_URL, ctx.now);
}
