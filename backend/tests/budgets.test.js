'use strict'
const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const { createTestUser, cleanupTestUsers } = require('./helpers')
const periods = require('../shared/periods')

after(async () => {
  await cleanupTestUsers()
})

test('budgets: the list defaults to the current budget cycle, not the calendar month', async () => {
  const { as } = await createTestUser()

  // A late cutoff day makes "now" fall in the previous month's cycle for
  // most of each month — exactly where a calendar-month default goes wrong.
  const cycleStartDay = 25
  await as.post('/accounts/cycle-start-day/update').send({ cycleStartDay })
  const expectedPeriod = periods.periodKeyForDate(cycleStartDay, new Date())

  const category = (await as.post('/categories/list')).body.categories[0]
  await as.post('/budgets/add').send({ categoryId: category.id, period: expectedPeriod, limitAmount: 1000000, currency: 'IDR' })

  const res = await as.post('/budgets/list')
  assert.equal(res.status, 200)
  assert.equal(res.body.period, expectedPeriod)
  assert.ok(res.body.periodLabel)
  assert.equal(res.body.budgets.length, 1)
})

test('budgets: an earlier cycle can be viewed by period, and the current cycle is always reported', async () => {
  const { as } = await createTestUser()
  const category = (await as.post('/categories/list')).body.categories[0]
  await as.post('/budgets/add').send({ categoryId: category.id, period: '2026-01', limitAmount: 500000, currency: 'IDR' })

  const res = await as.post('/budgets/list?period=2026-01')
  assert.equal(res.status, 200)
  assert.equal(res.body.period, '2026-01')
  assert.equal(res.body.budgets.length, 1)
  assert.equal(res.body.currentPeriod, periods.periodKeyForDate(1, new Date()))

  assert.equal((await as.post('/budgets/list?period=2026-13')).status, 400)
})
