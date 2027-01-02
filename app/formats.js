import { newId } from './annotations.js';
import { pointInsideArea } from './geometry.js';

// GeoJSON 和 KML 使用 [经度, 纬度]。内部统一按 [纬度, 经度] 编辑。
function swapCoordinates([first, second]) {
  return [second, first];
}

export function exportFeature(item, color) {
  const polygon = item.type === 'area' || item.type === 'building';
  // GeoJSON 要求首尾闭合。内部只保存用户选取的顶点。
  const coordinates = polygon
    ? [[...item.latlng, item.latlng[0]].map(swapCoordinates)]
    : swapCoordinates(item.latlng);
  return {
    type: 'Feature',
    properties: {
      title: item.title || '',
      note: item.note || '',
      color,
      kind: item.type || 'point',
      ...(item.hideLabel === true && { hideLabel: true }),
      coordSystem: 'GCJ02',
      ...(polygon && pointInsideArea(item.labelLatLng, item.latlng) && { labelLatLng: item.labelLatLng }),
    },
    geometry: { type: polygon ? 'Polygon' : 'Point', coordinates },
  };
}

function kmlFeatures(text) {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('KML 格式错误');
  return [...xml.querySelectorAll('Placemark')].flatMap(placemark => {
    const point = placemark.querySelector('Point coordinates');
    const node = point || placemark.querySelector('Polygon outerBoundaryIs LinearRing coordinates');
    if (!node) return [];
    const coordinates = node.textContent
      .trim()
      .split(/\s+/)
      .map(value => value.split(',').slice(0, 2).map(Number))
      .filter(pair => pair.length === 2 && pair.every(Number.isFinite));
    if (!coordinates.length) return [];
    return [
      {
        properties: {
          title: placemark.querySelector('name')?.textContent?.trim() || '',
          note: placemark.querySelector('description')?.textContent?.trim() || '',
        },
        geometry: point
          ? { type: 'Point', coordinates: coordinates[0] }
          : { type: 'Polygon', coordinates: [coordinates] },
      },
    ];
  });
}

export function parseFeatures(name, text) {
  if (name.toLowerCase().endsWith('.kml') || text.trimStart().startsWith('<?xml')) {
    return kmlFeatures(text);
  }
  const json = JSON.parse(text);
  if (json.type === 'FeatureCollection') return json.features;
  if (json.type === 'Feature') return [json];
  return [];
}

export async function importFeature(feature, convertGps, getColor) {
  const properties = feature.properties || {};
  const geometry = feature.geometry;
  let type, points;
  if (geometry?.type === 'Point') {
    type = 'point';
    points = [swapCoordinates(geometry.coordinates)];
  } else if (geometry?.type === 'Polygon') {
    type = properties.kind === 'building' ? 'building' : 'area';
    points = geometry.coordinates[0].map(swapCoordinates);
    const first = points[0],
      last = points.at(-1);
    if (points.length > 3 && first[0] === last[0] && first[1] === last[1]) points.pop();
  } else {
    return null;
  }

  // 本应用导出的坐标已经过高德转换，导回时不能再偏移一次。
  const converted =
    properties.coordSystem === 'GCJ02' ? points : await Promise.all(points.map(p => convertGps(p)));
  const label = type !== 'point' && Array.isArray(properties.labelLatLng) &&
    properties.labelLatLng.length === 2 && properties.labelLatLng.every(Number.isFinite)
    ? properties.coordSystem === 'GCJ02' ? properties.labelLatLng : await convertGps(properties.labelLatLng)
    : null;
  return {
    id: newId(),
    updatedAt: Date.now(),
    type,
    title: properties.title || properties.name || '',
    note: properties.note || properties.description || '',
    color: properties.color || getColor(),
    ...(properties.hideLabel === true && { hideLabel: true }),
    latlng: type === 'point' ? converted[0] : converted,
    ...(label && pointInsideArea(label, converted) && { labelLatLng: label }),
    coordSystem: 'GCJ02',
  };
}
