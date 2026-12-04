import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRequestRules } from '../src/requestRules';

test('each regional header rule is limited to this install and iCloud service paths', () => {
  const rules = makeRequestRules('extension-id');
  for (const [index, domain] of ['icloud.com', 'icloud.com.cn'].entries()) {
    const rule = rules[index];
    assert.deepEqual(rule.condition.initiatorDomains, ['extension-id']);
    assert.deepEqual(rule.condition.resourceTypes, ['xmlhttprequest']);
    const allowed = new RegExp(rule.condition.regexFilter!);
    assert.ok(allowed.test('https://setup.' + domain + '/setup/ws/1/validate'));
    assert.ok(
      allowed.test('https://p01-maildomainws.' + domain + ':443/v2/hme/list')
    );
    assert.equal(allowed.test('https://www.' + domain + '/photos/'), false);
  }
});
