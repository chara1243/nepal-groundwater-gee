const status = document.getElementById('status');

function axis(max, digits) {
  return `
    <line x1="60" x2="780" y1="140" y2="140" stroke="#999"/>
    <text x="0" y="26">+${max.toFixed(digits)}</text>
    <text x="30" y="146">0</text>
    <text x="0" y="266">-${max.toFixed(digits)}</text>`;
}

function monthlyChart(data) {
  const max = Math.max(...data.map(p => Math.abs(p.gws))) || 1;
  const x = i => 60 + i * 720 / (data.length - 1);
  const y = v => 140 - v / max * 120;
  const line = data.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.gws)}`).join('');
  document.getElementById('chart').innerHTML = axis(max, 0) + `
    <path pathLength="1" d="${line}"/>
    <text x="60" y="295">${data[0].date}</text>
    <text x="700" y="295">${data[data.length - 1].date}</text>`;
}

function yearlyChart(id, data, key, digits, upColor, downColor) {
  const groups = {};
  data.forEach(p => {
    const year = p.date.slice(0, 4);
    (groups[year] = groups[year] || []).push(p[key]);
  });
  const years = Object.keys(groups).sort();
  const means = years.map(y => groups[y].reduce((a, b) => a + b, 0) / groups[y].length);
  const max = Math.max(...means.map(Math.abs)) || 1;
  const step = 720 / years.length;

  const bars = means.map((v, i) => {
    const h = Math.abs(v) / max * 120;
    const up = v >= 0;
    return `<rect class="${up ? 'up' : 'down'}" x="${60 + i * step + 3}"
      y="${up ? 140 - h : 140}" width="${step - 6}" height="${h}"
      fill="${up ? upColor : downColor}">
      <title>${years[i]}: ${v.toFixed(2)}</title></rect>`;
  }).join('');

  document.getElementById(id).innerHTML = axis(max, digits) + bars + `
    <text x="60" y="295">${years[0]}</text>
    <text x="730" y="295">${years[years.length - 1]}</text>`;
}

fetch('data/Nepal_monthly_series.csv')
  .then(res => {
    if (!res.ok) throw new Error('missing');
    return res.text();
  })
  .then(text => {
    const rows = text.trim().split(/\r?\n/).map(r => r.split(','));
    const head = rows.shift();
    const col = name => head.indexOf(name);
    const data = rows.map(r => ({
      date: r[col('date')],
      gws: parseFloat(r[col('gws_anom')]),
      lst: parseFloat(r[col('lst_anom')])
    }))
      .filter(p => !isNaN(p.gws) && !isNaN(p.lst))
      .sort((a, b) => a.date.localeCompare(b.date));

    monthlyChart(data);
    yearlyChart('gwsYear', data, 'gws', 0, '#0a7c9a', '#a63d2f');
    yearlyChart('lstYear', data, 'lst', 2, '#a63d2f', '#0a7c9a');
    status.textContent = 'Monthly anomaly in mm (seasonal cycle removed).';
  })
  .catch(() => {
    status.textContent = 'Chart data not added yet.';
  });
