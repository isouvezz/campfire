import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyBearer } from '../lib/auth.mjs';

test('missing header → false', () => {
  assert.equal(verifyBearer(null, 'secret'), false);
});

test('wrong scheme → false', () => {
  assert.equal(verifyBearer('Basic abc', 'secret'), false);
});

test('correct token → true', () => {
  assert.equal(verifyBearer('Bearer secret', 'secret'), true);
});

test('wrong token → false', () => {
  assert.equal(verifyBearer('Bearer nope', 'secret'), false);
});

test('empty secret config → false even if header matches', () => {
  assert.equal(verifyBearer('Bearer ', ''), false);
});
