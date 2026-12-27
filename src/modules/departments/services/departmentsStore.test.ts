import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPositionToList,
  createSeedDepartments,
  createSeedPositions,
  deletePositionFromList,
  filterPositionsList,
  syncPositionsOnDepartmentRename,
  updatePositionInList,
} from './departmentsStore';

const ORG = 'org-test';

test('seed departments dp-1, dp-2 and seed positions remain intact', () => {
  const depts = createSeedDepartments(ORG);
  const positions = createSeedPositions(ORG);

  assert.equal(depts.length, 2);
  assert.equal(depts[0].id, 'dp-1');
  assert.equal(depts[1].id, 'dp-2');
  assert.equal(positions.length, 3);
  assert.equal(positions[0].title, 'Satış Meneceri');
});

test('addPositionToList validates length and prevents duplicates within the same department', () => {
  const depts = createSeedDepartments(ORG);
  const positions = createSeedPositions(ORG);

  const shortRes = addPositionToList(positions, depts, ORG, {
    title: ' A ',
    departmentId: 'dp-1',
    level: 'Mütəxəssis',
  });
  assert.equal(shortRes.ok, false);

  const dupSameDept = addPositionToList(positions, depts, ORG, {
    title: '  satış meneceri ',
    departmentId: 'dp-1',
    level: 'Rəhbər',
  });
  assert.equal(dupSameDept.ok, false);

  // Same position name in a different department is allowed
  const diffDept = addPositionToList(positions, depts, ORG, {
    title: 'QA Mühəndisi',
    departmentId: 'dp-2',
    level: 'Senior',
    description: 'Avtomatlaşdırılmış test və keyfiyyətə nəzarət',
  });
  assert.equal(diffDept.ok, true);
  if (diffDept.ok) {
    assert.equal(diffDept.created.title, 'QA Mühəndisi');
    assert.equal(diffDept.created.departmentName, 'İT və Veb İnkişaf Şöbəsi');
    assert.equal(diffDept.positions.length, 4);
  }
});

test('updatePositionInList, deletePositionFromList, and rename cascade work cleanly', () => {
  const depts = createSeedDepartments(ORG);
  const positions = createSeedPositions(ORG);

  const updated = updatePositionInList(positions, depts, 'pos-3', {
    title: 'Lead Proqramçı',
    departmentId: 'dp-2',
    level: 'Rəhbər',
    description: 'Komanda liderliyi',
  });
  assert.equal(updated.ok, true);
  if (updated.ok) {
    const pos3 = updated.positions.find((p) => p.id === 'pos-3');
    assert.equal(pos3?.title, 'Lead Proqramçı');
    assert.equal(pos3?.level, 'Rəhbər');

    const synced = syncPositionsOnDepartmentRename(
      updated.positions,
      'dp-2',
      'Texnologiya Şöbəsi'
    );
    assert.equal(
      synced.find((p) => p.id === 'pos-3')?.departmentName,
      'Texnologiya Şöbəsi'
    );

    const deleted = deletePositionFromList(synced, 'pos-3');
    assert.equal(deleted.ok, true);
    if (deleted.ok) {
      assert.equal(deleted.positions.length, 2);
    }
  }
});

test('filterPositionsList filters by departmentId and search query', () => {
  const positions = createSeedPositions(ORG);

  assert.equal(
    filterPositionsList(positions, { departmentFilter: 'dp-2' }).length,
    2
  );
  assert.equal(
    filterPositionsList(positions, {
      departmentFilter: 'all',
      search: 'satış',
    }).length,
    1
  );
});
