'use strict'
const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const { createTestUser, cleanupTestUsers } = require('./helpers')

after(async () => {
  await cleanupTestUsers()
})

test('categories: deleting your own keeps the transaction, removes its budget, and reports what used it', async () => {
  const { as } = await createTestUser()
  const account = (await as.post('/accounts/add').send({ name: 'Main', type: 'bank', currency: 'IDR', balance: 100000 })).body.account
  const category = (await as.post('/categories/add').send({ name: 'Kopi' })).body.category
  await as.post('/transactions/add').send({ accountId: account.id, type: 'expense', amount: 5000, categoryId: category.id })
  await as.post('/budgets/add').send({ categoryId: category.id, period: '2026-11', limitAmount: 50000, currency: 'IDR' })

  const usage = (await as.post(`/categories/${category.id}/usage/get`)).body.usage
  assert.deepEqual(usage, { transactions: 1, bills: 0, budgets: 1 })

  assert.equal((await as.post(`/categories/${category.id}/delete`)).status, 200)
  assert.equal((await as.post('/categories/list')).body.categories.some((c) => c.id === category.id), false)
  const transactions = (await as.post('/transactions/list')).body.transactions
  assert.equal(transactions.length, 1)
  assert.equal(transactions[0].category_id, null)
  assert.equal((await as.post('/budgets/list?period=2026-11')).body.budgets.length, 0)
})

test('categories: defaults and other people\'s categories cannot be deleted', async () => {
  const owner = await createTestUser()
  const other = await createTestUser()
  const theirs = (await owner.as.post('/categories/add').send({ name: 'Private' })).body.category
  const builtIn = (await owner.as.post('/categories/list')).body.categories.find((c) => c.user_id === null)

  assert.equal((await owner.as.post(`/categories/${builtIn.id}/delete`)).status, 403)
  assert.equal((await other.as.post(`/categories/${theirs.id}/delete`)).status, 404)
  assert.equal((await other.as.post(`/categories/${theirs.id}/usage/get`)).status, 404)
  assert.ok((await owner.as.post('/categories/list')).body.categories.some((c) => c.id === theirs.id))
})
