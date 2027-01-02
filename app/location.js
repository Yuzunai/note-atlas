import { $ } from './dom.js';
import { map, AMap, convertGps } from './amap.js';
import { notify } from '../dialogs.js';

async function convertLocationGps(latlng, isCurrent) {
  try {
    return await convertGps(latlng);
  } catch (error) {
    await new Promise(resolve => setTimeout(resolve, 700));
    if (!isCurrent()) throw error;
    return convertGps(latlng);
  }
}

export function initLocation(drawer, attachLocationAvatar) {
  let locationWatch = null,
    locationMarker = null,
    locationNode = null,
    lastUserLocation = null;
  let locationRequest = 0,
    locationWatchGeneration = 0,
    userHeading = null,
    orientationListening = false,
    orientationPermissionPending = false;

  function updateLocationHeading(heading) {
    if (!Number.isFinite(heading)) return;
    userHeading = (heading + 360) % 360;
    if (locationNode) {
      locationNode.style.setProperty('--heading', `${userHeading}deg`);
      locationNode.classList.add('has-heading');
    }
  }

  function onLocationOrientation(event) {
    if (Number.isFinite(event.webkitCompassHeading)) updateLocationHeading(event.webkitCompassHeading);
    else if (event.absolute && Number.isFinite(event.alpha)) updateLocationHeading(360 - event.alpha);
    else return;
    window.removeEventListener('click', requestOrientationPermission, { capture: true });
  }

  function enableLocationOrientation(fromButton = false) {
    if (!orientationListening) {
      window.addEventListener('deviceorientationabsolute', onLocationOrientation);
      window.addEventListener('deviceorientation', onLocationOrientation);
      orientationListening = true;
    }
    if (
      typeof DeviceOrientationEvent === 'undefined' ||
      typeof DeviceOrientationEvent.requestPermission !== 'function'
    ) return;
    // 已授权的设备可直接上报方向，首次授权需要用户手势。
    if (fromButton) requestOrientationPermission();
    else window.addEventListener('click', requestOrientationPermission, { capture: true, once: true });
  }

  async function requestOrientationPermission() {
    if (orientationPermissionPending) return;
    orientationPermissionPending = true;
    try {
      await DeviceOrientationEvent.requestPermission();
    } catch {
      // 浏览器拒绝授权时仍可使用 GPS 航向。
    } finally {
      orientationPermissionPending = false;
    }
  }

  function centerOnUserRadius(point) {
    const [lng, lat] = point;
    const angularRadius = 2500 / 6378137;
    const latitude = (lat * Math.PI) / 180;
    const latitudeDelta = (angularRadius * 180) / Math.PI;
    const longitudeDelta = ((angularRadius / Math.max(Math.cos(latitude), 0.01)) * 180) / Math.PI;
    const bounds = new AMap.Bounds(
      new AMap.LngLat(lng - longitudeDelta, lat - latitudeDelta),
      new AMap.LngLat(lng + longitudeDelta, lat + latitudeDelta)
    );
    // 将半径 2.5 公里的范围完整放入当前地图视口。
    map.setBounds(bounds, true, [0, 0, 0, 0]);
    map.setCenter(point, true);
    if (innerWidth <= 700) centerAboveDrawer(point);
  }

  function showUserLocation(point, heading) {
    if (Number.isFinite(heading)) updateLocationHeading(heading);
    if (!locationMarker) {
      locationNode = document.createElement('div');
      locationNode.className = 'user-location';
      locationNode.innerHTML = '<span class="user-heading"></span><span class="user-dot"></span>';
      attachLocationAvatar(locationNode);
      if (userHeading !== null) updateLocationHeading(userHeading);
      locationMarker = new AMap.Marker({
        position: point,
        content: locationNode,
        anchor: 'center',
        zIndex: 200,
      });
      map.add(locationMarker);
    } else {
      locationMarker.setPosition(point);
    }
  }

  function focusMap(point, zoom) {
    if (innerWidth > 700) {
      map.setZoomAndCenter(zoom, point);
      return;
    }
    map.setZoomAndCenter(zoom, point, true);
    centerAboveDrawer(point);
  }

  function visibleMapSize() {
    const mapRect = map.getContainer().getBoundingClientRect();
    if (innerWidth > 700) return { width: mapRect.width, height: mapRect.height };
    const drawerRect = drawer.getBoundingClientRect();
    const visibleHeight = Math.max(0, Math.min(mapRect.height, drawerRect.top - mapRect.top));
    return { width: mapRect.width, height: visibleHeight };
  }

  function getPolygonFocus(path, fraction) {
    const { width, height } = visibleMapSize();
    if (!width || !height) return null;
    // 在最高缩放级别测量边界，避免小楼栋在低缩放时不足一个像素。
    const [minZoom, maxZoom] = map.getZooms();
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const point of path) {
      const pixel = map.lngLatToPixel(point, maxZoom);
      left = Math.min(left, pixel.getX());
      right = Math.max(right, pixel.getX());
      top = Math.min(top, pixel.getY());
      bottom = Math.max(bottom, pixel.getY());
    }
    const scale = fraction / Math.max((right - left) / width, (bottom - top) / height);
    const zoom = Math.max(minZoom, Math.min(maxZoom, maxZoom + Math.log2(scale)));
    // 高德返回的缩放级别有小数精度限制，避免再次点击时重复定位。
    if (map.getZoom() >= zoom - 0.01) return null;
    const center = new AMap.Pixel((left + right) / 2, (top + bottom) / 2);
    return () => focusMap(map.pixelToLngLat(center, maxZoom), zoom);
  }

  function centerAboveDrawer(point) {
    const { width, height } = visibleMapSize();
    if (!height) return;
    const target = map.lngLatToContainer(point);
    const center = map.lngLatToContainer(map.getCenter());
    // 抽屉覆盖地图底部，按可见部分的高度计算目标像素。
    const desiredX = width / 2,
      desiredY = height / 2;
    const adjustedCenter = map.containerToLngLat(
      new AMap.Pixel(center.getX() + target.getX() - desiredX, center.getY() + target.getY() - desiredY)
    );
    map.setCenter(adjustedCenter, true);
  }

  $('#locate').onclick = () => {
    initialCenterPending = false;
    if (!map || !AMap) {
      notify('地图尚未加载');
      return;
    }
    if (!navigator.geolocation) {
      notify('当前浏览器不支持定位');
      return;
    }
    if (!window.isSecureContext) {
      notify('定位需要 HTTPS 或 localhost');
      return;
    }
    enableLocationOrientation(true);
    if (locationWatch !== null) {
      if (lastUserLocation) focusMap(lastUserLocation, 17);
      return;
    }
    locationRequest++;
    // 同一监听串行转换坐标，停止后的旧回调不能更新地图或再次提示。
    const generation = ++locationWatchGeneration;
    const isCurrent = () => generation === locationWatchGeneration;
    let centerNext = true,
      converting = false;
    const stopWithNotice = message => {
      if (!isCurrent()) return;
      locationWatchGeneration++;
      if (locationWatch !== null) navigator.geolocation.clearWatch(locationWatch);
      locationWatch = null;
      notify(message);
    };
    locationWatch = navigator.geolocation.watchPosition(
      async position => {
        if (!isCurrent() || converting) return;
        converting = true;
        const { latitude, longitude, heading } = position.coords;
        if (Number.isFinite(heading)) updateLocationHeading(heading);
        let coordinates;
        try {
          coordinates = await convertLocationGps([latitude, longitude], isCurrent);
        } catch {
          stopWithNotice('定位坐标转换失败，请重试');
          return;
        } finally {
          converting = false;
        }
        if (!isCurrent()) return;
        const [lat, lng] = coordinates;
        const point = [lng, lat];
        lastUserLocation = point;
        showUserLocation(point, heading);
        if (centerNext) {
          try {
            focusMap(point, 17);
          } catch (error) {
            console.warn('定位视图调整失败', error);
            map.setZoomAndCenter(17, point);
          }
          centerNext = false;
        }
      },
      error => {
        stopWithNotice(error.code === 1 ? '请允许浏览器访问位置' : '定位失败，请检查定位权限和网络');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
  };

  window.addEventListener('pagehide', () => {
    locationWatchGeneration++;
    if (locationWatch !== null) navigator.geolocation.clearWatch(locationWatch);
    locationWatch = null;
    lastUserLocation = null;
    locationRequest++;
    window.removeEventListener('deviceorientationabsolute', onLocationOrientation);
    window.removeEventListener('deviceorientation', onLocationOrientation);
    orientationListening = false;
    window.removeEventListener('click', requestOrientationPermission, { capture: true });
  });

  // 启动定位只执行一次。用户拖动、缩放或手动定位后，迟到的结果不能抢回视角。
  let initialCenterPending = false;

  function centerOnInitialLocation() {
    if (!window.isSecureContext || !navigator.geolocation) return;
    initialCenterPending = true;
    const cancel = () => {
      initialCenterPending = false;
    };
    map.on('dragstart', cancel);
    map.on('zoomstart', cancel);
    const request = locationRequest;
    navigator.geolocation.getCurrentPosition(
      async position => {
        try {
          if (request !== locationRequest) return;
          const [lat, lng] = await convertGps([position.coords.latitude, position.coords.longitude]);
          if (request !== locationRequest) return;
          showUserLocation([lng, lat], position.coords.heading);
          if (!initialCenterPending) return;
          initialCenterPending = false;
          centerOnUserRadius([lng, lat]);
        } catch {
          cancel();
        }
      },
      cancel,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
    enableLocationOrientation();
  }

  return { centerOnInitialLocation, focusMap, getPolygonFocus };
}
