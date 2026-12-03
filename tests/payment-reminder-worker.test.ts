import assert from 'node:assert/strict';
import test from 'node:test';
import { getPaymentReminderDate } from '../src/v1/pushNotificationWorker.js';

test('payment reminder date is three calendar days ahead in São Paulo', () => {
  assert.equal(getPaymentReminderDate(new Date('2026-06-02T02:00:00.000Z')), '2026-06-04');
  assert.equal(getPaymentReminderDate(new Date('2026-06-02T03:00:00.000Z')), '2026-06-05');
});
