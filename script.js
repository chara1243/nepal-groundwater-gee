const chart = document.getElementById('chart');
const status = document.getElementById('status');

fetch('data/Nepal_monthly_series.csv')
  .then(res => {
    if (!res.ok) throw new Error('missing');
    return res.text();
  })
  .then(text => {
    const rows = text.trim().split(/\r?\n/).map(r => r.split(','));
    const head = rows.shift();
    const d = head.indexOf('date');
    const g = head.indexOf('gws_anom');
    const data = rows.map(r => ({ date: r[d], v: parseFloat(r[g]) }))
      .filter(p => !isNaN(p.v))
      .sort((a, b) => a.date.localeCompare(b.date));

    const max = Math.max(...data.map(p => Math.abs(p.v))) || 1;
    const x = i => 60 + i * 720 / (data.length - 1);
    const y = v => 140 - v / max * 120;
    const line = data.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.v)}`).join('');

    chart.innerHTML = `
      <line x1="60" x2="780" y1="140" y2="140" stroke="#999"/>
      <text x="0" y="26">+${max.toFixed(0)}</text>
      <text x="30" y="146">0</text>
      <text x="0" y="266">-${max.toFixed(0)}</text>
      <path pathLength="1" d="${line}"/>
      <text x="60" y="295">${data[0].date}</text>
      <text x="700" y="295">${data[data.length - 1].date}</text>`;
    status.textContent = 'Monthly anomaly in mm (seasonal cycle removed).';
  })
  .catch(() => {
    status.textContent = 'Chart data not added yet.';
  });
