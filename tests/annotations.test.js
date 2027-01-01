import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ensureItems,
  itemColor,
  itemTitle,
  matchesAnnotation,
  mergeAnnotations,
} from '../app/annotations.js';
import { hasNestedArea } from '../app/geometry.js';
import { exportFeature, importFeature, parseFeatures } from '../app/formats.js';

test('补齐旧标注的 ID 和时间，保留已有字段及标签默认值', () => {
  const [legacy, saved] = ensureItems([{ tag: 'stairs' }, { id: 'p1', updatedAt: '42', title: ' A ' }]);
  assert.ok(legacy.id && legacy.updatedAt);
  assert.equal(itemTitle(legacy), '要爬楼');
  assert.equal(itemColor(legacy, '#abcdef'), '#d88a12');
  assert.equal(saved.id, 'p1');
  assert.equal(saved.updatedAt, 42);
  assert.equal(itemTitle(saved), 'A');
});

test('地图和列表搜索均可匹配标题、备注、类型和旧版标签', () => {
  const item = { type: 'building', title: 'A 区', note: '东门入口' };
  assert.equal(matchesAnnotation(item, 'a 区'), true);
  assert.equal(matchesAnnotation(item, '入口'), true);
  assert.equal(matchesAnnotation(item, '楼栋'), true);
  assert.equal(matchesAnnotation(item, '区域'), false);
  assert.equal(matchesAnnotation({ tag: 'hard' }, '不好送'), true);
});

test('合并时保留较新的记录，同一时间以远端为准，顺序不变', () => {
  const local = [
    { id: 'a', updatedAt: 2 },
    { id: 'b', updatedAt: 1 },
  ];
  const remote = [
    { id: 'a', updatedAt: 1 },
    { id: 'b', updatedAt: 1, title: 'new' },
    { id: 'c', updatedAt: 3 },
  ];
  assert.deepEqual(mergeAnnotations(local, remote), [local[0], remote[1], remote[2]]);
});

test('区域不能嵌套、交叉或共边，区域内仍可绘制楼栋', () => {
  const square = [
    [0, 0],
    [0, 4],
    [4, 4],
    [4, 0],
  ];
  const overlaps = points => hasNestedArea(points, [{ type: 'area', latlng: square }]);
  assert.equal(
    overlaps([
      [1, 1],
      [1, 2],
      [2, 2],
    ]),
    true
  );
  assert.equal(
    overlaps([
      [-1, -1],
      [-1, 5],
      [5, 5],
      [5, -1],
    ]),
    true
  );
  assert.equal(
    overlaps([
      [1, -1],
      [1, 5],
      [2, 5],
      [2, -1],
    ]),
    true
  );
  assert.equal(
    overlaps([
      [0, 0],
      [0, 4],
      [-1, 4],
    ]),
    true
  );
  assert.equal(
    overlaps([
      [6, 6],
      [6, 8],
      [8, 8],
    ]),
    false
  );
  assert.equal(hasNestedArea(square, [{ type: 'building', latlng: square }]), false);
});

for (const type of ['point', 'area', 'building']) {
  test(`GeoJSON 往返保留 ${type} 的经纬度顺序、类型、备注和颜色`, async () => {
    const latlng =
      type === 'point'
        ? [31, 121]
        : [
            [31, 121],
            [32, 122],
            [31, 122],
          ];
    const feature = exportFeature({ type, latlng, title: '示例', note: '测试' }, '#123456');
    const coordinates = feature.geometry.coordinates;
    if (type === 'point') assert.deepEqual(coordinates, [121, 31]);
    else
      assert.deepEqual(coordinates, [
        [
          [121, 31],
          [122, 32],
          [122, 31],
          [121, 31],
        ],
      ]);
    const [parsed] = parseFeatures('demo.geojson', JSON.stringify(feature));
    const item = await importFeature(
      parsed,
      () => assert.fail('不应重复转换 GCJ02'),
      () => '#ffffff'
    );
    assert.deepEqual(item.latlng, latlng);
    assert.equal(item.type, type);
    assert.equal(item.note, '测试');
    assert.equal(item.color, '#123456');
    assert.equal(item.coordSystem, 'GCJ02');
  });
}

test('外部坐标只转换一次，跳过不支持的几何类型', async () => {
  const source = {
    type: 'FeatureCollection',
    features: [
      { geometry: { type: 'Point', coordinates: [110, 30] }, properties: { name: 'A' } },
      { geometry: { type: 'LineString', coordinates: [] } },
    ],
  };
  const calls = [];
  const convert = async point => {
    calls.push(point);
    return [30.001, 110.002];
  };
  const [point, line] = parseFeatures('demo.json', JSON.stringify(source));
  const item = await importFeature(point, convert, () => '#123456');
  assert.deepEqual(item.latlng, [30.001, 110.002]);
  assert.equal(item.title, 'A');
  assert.equal(item.color, '#123456');
  assert.equal(await importFeature(line, convert, () => '#123456'), null);
  assert.deepEqual(calls, [[30, 110]]);
});
