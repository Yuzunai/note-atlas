import { map, AMap } from './amap.js';
import { selectedColor } from './palette.js';

export function createDrawingPreview({ select, insert, onMove } = {}) {
  const handles = [];
  const midpoints = [];
  let outline = null;

  function updateOutline(vertices) {
    const path = vertices.map(([lat, lng]) => [lng, lat]);
    if (outline) {
      outline.setPath(path);
      return;
    }
    const options = {
      path,
      clickable: false,
      strokeColor: selectedColor,
      strokeWeight: 2,
      strokeStyle: 'dashed',
    };
    outline = vertices.length > 2
      ? new AMap.Polygon({ ...options, fillColor: selectedColor, fillOpacity: 0.13 })
      : new AMap.Polyline(options);
    map.add(outline);
  }

  function midpoint(vertices, index) {
    const [lat, lng] = vertices[index];
    const [nextLat, nextLng] = vertices[(index + 1) % vertices.length];
    return [(lat + nextLat) / 2, (lng + nextLng) / 2];
  }

  function createMidpoint(vertices, index) {
    const node = document.createElement('div');
    node.className = 'drawing-midpoint';
    node.title = '在此边插入顶点';
    node.textContent = '+';
    const marker = new AMap.Marker({
      position: midpoint(vertices, index).reverse(),
      content: node,
      anchor: 'center',
      offset: new AMap.Pixel(0, 0),
      bubble: false,
      zIndex: 170,
    });
    marker.on('click', () => {
      if (midpoints[index] === marker) insert(index, midpoint(vertices, index));
    });
    map.add(marker);
    return marker;
  }

  function createHandle(vertices, index) {
    const node = document.createElement('div');
    node.className = 'drawing-vertex';
    node.title = select ? '点击选中，拖动调整顶点' : '拖动调整顶点';
    const [lat, lng] = vertices[index];
    const marker = new AMap.Marker({
      position: [lng, lat],
      content: node,
      anchor: 'center',
      offset: new AMap.Pixel(0, 0),
      draggable: true,
      bubble: false,
      zIndex: 180,
    });
    const moveVertex = () => {
      if (handles[index] !== marker) return;
      const position = marker.getPosition();
      vertices[index] = [position.getLat(), position.getLng()];
      updateOutline(vertices);
      if (insert) {
        const previous = (index + vertices.length - 1) % vertices.length;
        midpoints[previous].setPosition(midpoint(vertices, previous).reverse());
        midpoints[index].setPosition(midpoint(vertices, index).reverse());
      }
    };
    if (select) {
      const selectVertex = () => {
        if (handles[index] === marker) select(index);
      };
      marker.on('mousedown', selectVertex);
      marker.on('touchstart', selectVertex);
      marker.on('dragstart', selectVertex);
    }
    let before = null;
    marker.on('dragstart', () => { before = vertices.map(point => [...point]); });
    marker.on('dragging', moveVertex);
    marker.on('dragend', () => {
      moveVertex();
      if (before && JSON.stringify(before) !== JSON.stringify(vertices)) onMove?.(before);
      before = null;
    });
    map.add(marker);
    return marker;
  }

  function update(vertices) {
    if (outline) map.remove(outline);
    outline = null;
    while (handles.length > vertices.length) map.remove(handles.pop());
    while (handles.length < vertices.length) handles.push(createHandle(vertices, handles.length));
    handles.forEach((marker, index) => {
      const [lat, lng] = vertices[index];
      marker.setPosition([lng, lat]);
      marker.getContent().style.setProperty('--vertex-color', selectedColor);
    });
    if (insert) {
      while (midpoints.length > vertices.length) map.remove(midpoints.pop());
      while (midpoints.length < vertices.length) midpoints.push(createMidpoint(vertices, midpoints.length));
      midpoints.forEach((marker, index) => marker.setPosition(midpoint(vertices, index).reverse()));
    }
    if (vertices.length) updateOutline(vertices);
  }

  function selectHandle(index) {
    handles.forEach((marker, i) => marker.getContent().classList.toggle('selected', i === index));
  }

  return { update, select: selectHandle };
}
