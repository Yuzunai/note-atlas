// 高德脚本加载完成后才创建实例。其他模块通过 ES 模块的实时绑定访问它。
export let map, AMap;
const SHANGHAI_CENTER = [121.47, 31.23];

function loadAMap(key) {
  return new Promise((resolve, reject) => {
    window._AMapSecurityConfig = { serviceHost: `${location.origin}/_AMapService` };
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}`;
    script.onload = () => resolve(window.AMap);
    script.onerror = () => reject(new Error('高德地图加载失败，请检查网络、Key 和平台设置'));
    document.head.append(script);
  });
}

export async function createMap(mapStyle) {
  const r = await fetch('/api/amap-config');
  if (!r.ok) throw new Error('服务端未读到 AMAP_KEY，请检查项目根目录 .env');
  const { key } = await r.json();
  AMap = await loadAMap(key);
  map = new AMap.Map('map', {
    zoom: 11,
    center: SHANGHAI_CENTER,
    viewMode: '2D',
    mapStyle: `amap://styles/${mapStyle}`,
    resizeEnable: true,
    doubleClickZoom: true,
  });
}

// 浏览器与标注内部使用 [纬度, 经度]，高德接口使用 [经度, 纬度]。
export function convertGps(latlng) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('坐标转换超时')), 10000);
    try {
      // 使用高德支持的经纬度字符串，避免单点数组解析差异。
      AMap.convertFrom(`${latlng[1]},${latlng[0]}`, 'gps', (state, result) => {
        clearTimeout(timer);
        const loc = result?.locations?.[0];
        if (state === 'complete' && loc) resolve([loc.getLat(), loc.getLng()]);
        else reject(new Error('坐标转换失败'));
      });
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}
