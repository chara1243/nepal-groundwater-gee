const $ = id => document.getElementById(id);
const names = {
  gws_anom: 'Groundwater anomaly (mm)',
  lst_anom: 'Temperature anomaly (°C)',
  rain_anom: 'Rainfall anomaly (mm)',
  et_anom: 'Evapotranspiration anomaly (mm)',
  ndvi_anom: 'NDVI anomaly'
};
let rows = [], columns = [], charts = [];

function toMonth(value) {
  const s = String(value).trim();
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
  const d = new Date(/^\d{11,}$/.test(s) ? Number(s) : s);
  return isNaN(d) ? null : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

const toNumber = v => {
  const s = String(v ?? '').replace(/,/g, '').trim();
  return s === '' ? null : Number(s);
};

function load(text) {
  const result = Papa.parse(text.trim(), { header: true, skipEmptyLines: true });
  const fields = result.meta.fields || [];
  const dateCol = fields.find(f => f === 'date') || fields.find(f => /time|date|year/i.test(f));
  if (!dateCol) return fail('No date column found. Columns are: ' + fields.join(', '));

  let numeric = fields.filter(f => f !== dateCol && f !== 'system:index' && f !== '.geo'
    && result.data.some(r => Number.isFinite(toNumber(r[f]))));
  const anomalies = numeric.filter(f => f.endsWith('_anom'));
  if (anomalies.length) numeric = anomalies;
  const order = f => ({ gws_anom: 0, lst_anom: 1 }[f] ?? 2);
  columns = numeric.sort((a, b) => order(a) - order(b));

  rows = result.data.map(r => ({ date: toMonth(r[dateCol]), raw: r }))
    .filter(r => r.date)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length || !columns.length) return fail('The file has no readable data.');

  const years = [...new Set(rows.map(r => r.date.slice(0, 4)))];
  const options = years.map(y => `<option>${y}</option>`).join('');
  $('from').innerHTML = $('to').innerHTML = options;
  $('to').value = years[years.length - 1];
  $('status').textContent = 'Hover or tap a bar to see its value.';
  draw();
}

function series(col) {
  const picked = rows.filter(r => {
    const y = r.date.slice(0, 4);
    return y >= $('from').value && y <= $('to').value;
  });
  const groups = new Map();
  picked.forEach(r => {
    const key = $('mode').value === 'year' ? r.date.slice(0, 4) : r.date;
    const v = toNumber(r.raw[col]);
    if (!groups.has(key)) groups.set(key, []);
    if (Number.isFinite(v)) groups.get(key).push(v);
  });
  return {
    labels: [...groups.keys()],
    values: [...groups.values()].map(a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null)
  };
}

function draw() {
  charts.forEach(c => c.destroy());
  $('charts').innerHTML = '';
  charts = columns.map(col => {
    const title = names[col] || col;
    const box = document.createElement('div');
    box.className = 'chart-box';
    const canvas = document.createElement('canvas');
    box.appendChild(canvas);
    const heading = document.createElement('h3');
    heading.textContent = title;
    $('charts').append(heading, box);

    const { labels, values } = series(col);
    const [up, down] = col.startsWith('lst') ? ['#a63d2f', '#0a7c9a'] : ['#0a7c9a', '#a63d2f'];
    return new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets: [{ label: title, data: values,
        backgroundColor: values.map(v => v >= 0 ? up : down) }] },
      options: {
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false } },
        scales: { x: { ticks: { maxTicksLimit: 10 } } }
      }
    });
  });
}

function fail(message) {
  $('status').textContent = message;
}

['mode', 'from', 'to'].forEach(id => $(id).addEventListener('change', draw));
$('file').addEventListener('change', e => {
  if (e.target.files[0]) e.target.files[0].text().then(load);
});

async function findCSV() {
  const paths = [
    'data/Nepal_monthly_series.csv',
    'Nepal_monthly_series.csv',
    'Data/Nepal_monthly_series.csv'
  ];
  for (const path of paths) {
    const res = await fetch(path, { cache: 'no-store' });
    if (res.ok) return load(await res.text());
  }
  fail('CSV not found. Check its name and folder, or use "Open a CSV" above.');
}

findCSV().catch(err => fail('Could not load the chart: ' + err.message));
