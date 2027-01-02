import { $ } from './dom.js';
import { state } from './state.js';
import { notify } from '../dialogs.js';
import { exportFeature, parseFeatures, importFeature } from './formats.js';
import { map, convertGps } from './amap.js';
import { itemColor, selectedColor } from './palette.js';

function download(text, name, type) {
  const link = document.createElement('a'),
    url = URL.createObjectURL(new Blob([text], { type }));
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 仅旧版缓存可能缺少坐标系标记。
export async function migrateCoordinates(items) {
  for (const item of items) {
    if (item.coordSystem === 'GCJ02' || !item.latlng) continue;
    if (item.type === 'point') item.latlng = await convertGps(item.latlng);
    else item.latlng = await Promise.all(item.latlng.map(convertGps));
    if (item.labelLatLng) item.labelLatLng = await convertGps(item.labelLatLng);
    item.coordSystem = 'GCJ02';
  }
}

export function initFileActions(render, getOverlays) {
  $('#export').onclick = () => {
    const collection = {
      type: 'FeatureCollection',
      name: '浦江地图标注',
      features: state.items.map(item => exportFeature(item, itemColor(item))),
    };
    download(JSON.stringify(collection, null, 2), 'pujiang-map-notes.geojson', 'application/geo+json');
  };

  $('#import').onclick = () => {
    if (state.user) $('#file').click();
  };

  $('#file').onchange = async event => {
    const user = state.user;
    if (!user) {
      event.target.value = '';
      return;
    }
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const features = parseFeatures(file.name, text);
      // 整批转换成功后再写入，部分失败时保留原列表。
      const incoming = [];
      for (const feature of features) {
        const item = await importFeature(feature, convertGps, () => selectedColor);
        if (item) incoming.push(item);
      }
      if (state.user !== user) {
        event.target.value = '';
        return;
      }
      if (!incoming.length) throw new Error('文件里没有可识别的点或区域');
      state.items.push(...incoming);
      render();
      map.setFitView(getOverlays(), false, [60, 40, 60, 40], 16);
      notify(`导入 ${incoming.length} 条`);
    } catch (err) {
      notify(`导入失败：${err.message}`);
    }
    event.target.value = '';
  };
}
