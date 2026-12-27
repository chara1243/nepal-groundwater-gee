// =====================================================================
// Nepal Groundwater Storage (GLDAS 2.2) and its drivers, 2004-2024
// Units: GWS mm | rain mm | ET mm | LST deg C | NDVI unitless
// =====================================================================

var A1 = ee.FeatureCollection("projects/mygeepr/assets/Nepal"),
    nepdist = ee.FeatureCollection("projects/mygeepr/assets/Nepal_Districts"),
    PA = ee.FeatureCollection("projects/mygeepr/assets/PA_without_bufferzone"),
    churenep = ee.FeatureCollection("projects/mygeepr/assets/ChureRegion");

// Check this output and set the district name column to match your asset
print('District properties:', nepdist.first());
var DIST_NAME = 'DISTRICT';

var nepal = A1.geometry();
var START_YEAR = 2004, END_YEAR = 2024;   // complete years only
var start = ee.Date.fromYMD(START_YEAR, 1, 1);
var end = ee.Date.fromYMD(END_YEAR + 1, 1, 1);
Map.centerObject(A1, 7);

// ---------------- 1. Datasets ----------------
function load(id, band) {
  return ee.ImageCollection(id).select(band).filterDate(start, end);
}
var gwsCol  = load('NASA/GLDAS/V022/CLSM/G025/DA1D', 'GWS_tavg');
var rainCol = load('UCSB-CHG/CHIRPS/DAILY', 'precipitation');
var lstCol  = load('MODIS/061/MOD11A2', 'LST_Day_1km');
var ndviCol = load('MODIS/061/MOD13A2', 'NDVI');
var etCol   = load('MODIS/061/MOD16A2GF', 'ET');

function composite(s, e) {
  return ee.Image.cat(
    gwsCol.filterDate(s, e).mean().rename('gws'),
    rainCol.filterDate(s, e).sum().rename('rain'),
    etCol.filterDate(s, e).sum().multiply(0.1).rename('et'),
    lstCol.filterDate(s, e).mean().multiply(0.02).subtract(273.15).rename('lst'),
    ndviCol.filterDate(s, e).mean().multiply(0.0001).rename('ndvi')
  ).set('system:time_start', s.millis());
}

// ---------------- 2. Monthly and annual collections ----------------
var nMonths = (END_YEAR - START_YEAR + 1) * 12;
var monthly = ee.ImageCollection(ee.List.sequence(0, nMonths - 1).map(function(i) {
  var s = start.advance(i, 'month');
  return composite(s, s.advance(1, 'month'))
    .set('month', s.get('month'), 'date', s.format('YYYY-MM'));
}));

var years = ee.List.sequence(START_YEAR, END_YEAR);
var annual = ee.ImageCollection(years.map(function(y) {
  var s = ee.Date.fromYMD(y, 1, 1);
  return composite(s, s.advance(1, 'year')).set('year', y)
    .addBands(ee.Image.constant(y).toFloat().rename('year'));
}));

// ---------------- 3. Trends ----------------
function slope(band) {
  return annual.select(['year', band])
    .reduce(ee.Reducer.linearFit()).select('scale').rename(band + '_trend');
}
var trends = ee.Image.cat(slope('gws'), slope('rain'), slope('et'),
                          slope('lst'), slope('ndvi'));

// Robust trend and significance for groundwater
var sen = annual.select(['year', 'gws']).reduce(ee.Reducer.sensSlope())
  .select('slope').rename('gws_sen');
var mk = annual.select(['year', 'gws']).reduce(ee.Reducer.kendallsCorrelation(2));
var sigTrend = sen.updateMask(mk.select('p-value').lt(0.05)).rename('gws_sig');

// ---------------- 4. Seasonal recharge (post minus pre monsoon) --------
function season(m1, m2) {
  return monthly.filter(ee.Filter.calendarRange(m1, m2, 'month'))
    .select('gws').mean();
}
var recharge = season(10, 11).subtract(season(3, 5)).rename('recharge');

// ---------------- 5. Rainfall-groundwater relation (pixel) ----------
var corr = annual.select(['rain', 'gws'])
  .reduce(ee.Reducer.pearsonsCorrelation()).select('correlation')
  .rename('rain_gws_r');

// ---------------- 6. Terrain and land cover ----------------
var elev = ee.Image('USGS/SRTMGL1_003').rename('elevation');
var crop = ee.ImageCollection('ESA/WorldCover/v200').first()
  .eq(40).multiply(100).rename('crop_pct');

// ---------------- 7. National anomaly time series ----------------
var clim = ee.ImageCollection(ee.List.sequence(1, 12).map(function(m) {
  return monthly.filter(ee.Filter.eq('month', m)).mean().set('month', m);
}));

var series = ee.FeatureCollection(monthly.map(function(img) {
  var base = ee.Image(clim.filter(ee.Filter.eq('month', img.get('month'))).first());
  var anom = img.subtract(base).rename(
    ['gws_anom', 'rain_anom', 'et_anom', 'lst_anom', 'ndvi_anom']);
  var stats = img.addBands(anom).reduceRegion({
    reducer: ee.Reducer.mean(), geometry: nepal,
    scale: 10000, maxPixels: 1e10, tileScale: 4});
  return ee.Feature(null, stats).set(
    'date', img.get('date'),
    'system:time_start', img.get('system:time_start'));
}));

function lineChart(band, title, color) {
  return ui.Chart.feature.byFeature(series, 'system:time_start', [band])
    .setOptions({title: title, colors: [color], pointSize: 0, lineWidth: 1,
                 trendlines: {0: {color: 'black'}}});
}
print(lineChart('gws_anom', 'Groundwater anomaly, Nepal (mm)', 'green'));
print(lineChart('rain_anom', 'Rainfall anomaly (mm)', 'blue'));
print(lineChart('lst_anom', 'Land surface temperature anomaly (deg C)', 'red'));
print(lineChart('ndvi_anom', 'NDVI anomaly', 'olive'));

// Average seasonal cycle
var cycle = clim.map(function(i) {
  return i.set('system:time_start', ee.Date.fromYMD(2001, i.get('month'), 1).millis());
});
print(ui.Chart.image.series(cycle.select(['gws', 'rain']), nepal,
    ee.Reducer.mean(), 10000)
  .setOptions({title: 'Monthly climatology',
    series: {0: {targetAxisIndex: 0}, 1: {targetAxisIndex: 1}},
    vAxes: {0: {title: 'GWS (mm)'}, 1: {title: 'Rain (mm)'}},
    hAxis: {format: 'MMM'}}));

// Lag correlation: does rainfall lead groundwater?
var gwsList = series.aggregate_array('gws_anom');
var rainList = series.aggregate_array('rain_anom');
var lags = ee.FeatureCollection(ee.List.sequence(0, 6).map(function(k) {
  k = ee.Number(k).toInt();
  var pairs = rainList.slice(0, ee.Number(nMonths).subtract(k))
    .zip(gwsList.slice(k));
  var r = ee.Dictionary(pairs.reduce(ee.Reducer.pearsonsCorrelation()));
  return ee.Feature(null, {lag: k, r: r.get('correlation')});
}));
print(ui.Chart.feature.byFeature(lags, 'lag', ['r']).setChartType('ColumnChart')
  .setOptions({title: 'Correlation: rainfall vs groundwater k months later',
               hAxis: {title: 'Lag (months)'}, vAxis: {title: 'r'}}));

// ---------------- 8. Monitoring points ----------------
var sites = [['Kathmandu', 85.324, 27.7172], ['Chitwan', 84.3542, 27.5291],
             ['Pokhara', 83.9856, 28.2096], ['Biratnagar', 87.2718, 26.4525],
             ['Nepalgunj', 81.6167, 28.05], ['Dhangadhi', 80.5961, 28.7014]];
var points = ee.FeatureCollection(sites.map(function(s) {
  return ee.Feature(ee.Geometry.Point([s[1], s[2]]), {name: s[0]});
}));
print(ui.Chart.image.seriesByRegion({
  imageCollection: annual, regions: points, reducer: ee.Reducer.first(),
  band: 'gws', scale: 27000, seriesProperty: 'name'
}).setOptions({title: 'Annual groundwater storage at sites (mm)'}));

// ---------------- 9. Zones: Chure, protected areas, elevation --------
var summary = ee.Image.cat(annual.select('gws').mean(), trends, recharge);
var inChure = ee.Image(0).byte().paint(churenep, 1);
var inPA = ee.Image(0).byte().paint(PA, 1);
var zones = [
  ['All Nepal', ee.Image(1)],
  ['Chure', inChure], ['Outside Chure', inChure.not()],
  ['Protected areas', inPA], ['Outside PAs', inPA.not()],
  ['Below 500 m', elev.lt(500)],
  ['500-2000 m', elev.gte(500).and(elev.lt(2000))],
  ['2000-4000 m', elev.gte(2000).and(elev.lt(4000))],
  ['Above 4000 m', elev.gte(4000)]
];
var zoneTable = ee.FeatureCollection(zones.map(function(z) {
  var stats = summary.updateMask(z[1]).reduceRegion({
    reducer: ee.Reducer.mean(), geometry: nepal,
    scale: 1000, maxPixels: 1e10, tileScale: 8});
  return ee.Feature(null, stats).set('zone', z[0]);
}));
print('Zone comparison:', zoneTable);
print(ui.Chart.feature.byFeature(zoneTable, 'zone', ['gws_trend'])
  .setChartType('ColumnChart')
  .setOptions({title: 'Groundwater trend by zone (mm/yr)'}));

// ---------------- 10. District analysis ----------------
var districts = summary.addBands(elev).addBands(crop).reduceRegions({
  collection: nepdist, reducer: ee.Reducer.mean(),
  scale: 1000, tileScale: 8});

function scatter(x, title) {
  return ui.Chart.feature.byFeature(districts, x, ['gws_trend'])
    .setChartType('ScatterChart')
    .setOptions({title: title, pointSize: 4, trendlines: {0: {}},
      hAxis: {title: x}, vAxis: {title: 'GWS trend (mm/yr)'}});
}
print(scatter('rain_trend', 'Districts: GWS trend vs rainfall trend'));
print(scatter('elevation', 'Districts: GWS trend vs elevation'));
print(scatter('crop_pct', 'Districts: GWS trend vs cropland share'));

print('10 fastest declining districts:',
  districts.filter(ee.Filter.notNull(['gws_trend']))
    .sort('gws_trend').limit(10)
    .select([DIST_NAME, 'gws_trend', 'rain_trend'], null, false));

// ---------------- 11. Maps ----------------
var diverging = ['b2182b', 'ef8a62', 'fddbc7', 'f7f7f7', 'd1e5f0', '67a9cf', '2166ac'];
var blues = ['ffffcc', 'a1dab4', '41b6c4', '2c7fb8', '253494'];

function show(img, vis, name, on) {
  Map.addLayer(img.clip(A1), vis, name, on);
}
show(annual.select('gws').mean(), {min: 0, max: 1500, palette: blues}, 'Mean GWS (mm)', false);
show(trends.select('gws_trend'), {min: -15, max: 15, palette: diverging}, 'GWS trend (mm/yr)', true);
show(sigTrend, {min: -15, max: 15, palette: diverging}, 'Significant GWS trend (p<0.05)', false);
show(recharge, {min: -200, max: 200, palette: diverging}, 'Monsoon recharge (mm)', false);
show(corr, {min: -1, max: 1, palette: diverging}, 'Rain-GWS correlation (r)', false);
show(trends.select('rain_trend'), {min: -30, max: 30, palette: diverging}, 'Rain trend (mm/yr)', false);
show(trends.select('lst_trend'), {min: -0.1, max: 0.1, palette: diverging.slice().reverse()}, 'LST trend', false);
show(trends.select('ndvi_trend'), {min: -0.006, max: 0.006, palette: ['brown', 'white', 'green']}, 'NDVI trend', false);

// District choropleth of groundwater trend
var choro = ee.Image().float().paint(districts, 'gws_trend');
Map.addLayer(choro, {min: -15, max: 15, palette: diverging}, 'District GWS trend', false);

function outline(fc, color, name) {
  Map.addLayer(ee.Image().byte().paint(fc, 1, 1.5), {palette: [color]}, name);
}
outline(nepdist, '555555', 'Districts');
outline(churenep, 'ff8c00', 'Chure');
outline(PA, '006400', 'Protected areas');
outline(A1, '000000', 'Nepal');
Map.addLayer(points, {color: 'magenta'}, 'Sites');

// Legend for the trend layers
var legend = ui.Panel({style: {position: 'bottom-left', padding: '8px'}});
legend.add(ui.Label('GWS trend (mm/yr)', {fontWeight: 'bold'}));
legend.add(ui.Thumbnail({
  image: ee.Image.pixelLonLat().select('longitude'),
  params: {bbox: [0, 0, 1, 0.1], dimensions: '200x12',
           min: 0, max: 1, palette: diverging}
}));
legend.add(ui.Label('-15 (decline)        0        +15 (rise)', {fontSize: '11px'}));
Map.add(legend);

// ---------------- 12. Exports (run from the Tasks tab) ----------------
Export.table.toDrive({collection: series, description: 'Nepal_monthly_series',
  folder: 'GEE_Groundwater', fileFormat: 'CSV'});
Export.table.toDrive({collection: districts, description: 'Nepal_district_stats',
  folder: 'GEE_Groundwater', fileFormat: 'CSV'});
Export.table.toDrive({collection: zoneTable, description: 'Nepal_zone_stats',
  folder: 'GEE_Groundwater', fileFormat: 'CSV'});
Export.image.toDrive({
  image: ee.Image.cat(summary, sen, corr).toFloat().clip(A1),
  description: 'Nepal_GWS_rasters', folder: 'GEE_Groundwater',
  region: nepal, scale: 5000, crs: 'EPSG:4326', maxPixels: 1e10});
