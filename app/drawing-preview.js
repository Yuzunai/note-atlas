import { map, AMap } from './amap.js';
import { selectedColor } from './palette.js';

export function createDrawingPreview() {
  const handles = [];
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

  function createHandle(vertices, index) {
    const node = document.createElement('div');
    node.className = 'drawing-vertex';
    node.title = '拖动调整顶点';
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
    };
    marker.on('dragging', moveVertex);
    marker.on('dragend', moveVertex);
    map.add(marker);
    return marker;
  }

  function update(vertices) {
    if (outline) map.remove(outline);
    outline = null;
    while (handles.length > vertices.length) map.remove(handles.pop());
    while (handles.length < vertices.length) handles.push(createHandle(vertices, handles.length));
    for (const marker of handles) {
      marker.getContent().style.setProperty('--vertex-color', selectedColor);
    }
    if (vertices.length) updateOutline(vertices);
  }

  return { update };
}
