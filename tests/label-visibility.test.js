import assert from 'node:assert/strict';
import test from 'node:test';
import { exportFeature, importFeature } from '../app/formats.js';

test('地点、区域和楼栋的隐藏标签设置可通过 GeoJSON 保留', async () => {
  const ring = [[0, 0], [0, 4], [4, 4], [4, 0]];
  for (const type of ['point', 'area', 'building']) {
    const item = {
      type,
      title: '测试标签',
      note: '备注',
      hideLabel: true,
      latlng: type === 'point' ? [1, 2] : ring,
    };
    const feature = exportFeature(item, '#123456');
    const restored = await importFeature(feature, p => p, () => '#123456');
    assert.equal(restored.hideLabel, true);
    assert.equal(restored.title, item.title);
    assert.equal(restored.note, item.note);
    assert.deepEqual(restored.latlng, item.latlng);
  }
});

test('旧版文件默认显示标签', async () => {
  const feature = exportFeature({ type: 'point', latlng: [1, 2] }, '#123456');
  assert.equal(feature.properties.hideLabel, undefined);
  const restored = await importFeature(feature, p => p, () => '#123456');
  assert.notEqual(restored.hideLabel, true);
});
