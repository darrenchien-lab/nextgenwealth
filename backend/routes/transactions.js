'use strict'
const router = require('express').Router()
const transactionsService = require('../services/transactions')
const { requireAuth } = require('../middleware')
const { asyncHandler, readOnly } = require('../shared/utils')

router.use(requireAuth)

router.post('/add', asyncHandler(async (req, res) => {
  const body = req.body || {}
  const transaction = body.recurrence
    ? await transactionsService.createRecurringTransaction(req.userId, body)
    : await transactionsService.createTransaction(req.userId, body)
  res.status(201).json({ success: true, transaction })
}))

router.post('/list', readOnly, asyncHandler(async (req, res) => {
  const { startDate, endDate, period, accountId, categoryId, type, limit } = req.query
  const transactions = await transactionsService.listTransactions(req.userId, {
    startDate,
    endDate,
    period,
    accountId: accountId ? Number(accountId) : undefined,
    categoryId: categoryId ? Number(categoryId) : undefined,
    type,
    limit
  })
  // A period listing also says which cycle it is, for the cycle navigator.
  const cycle = period ? await transactionsService.describeCycle(req.userId, period) : null
  res.json({
    success: true,
    transactions,
    ...(cycle && { period: cycle.period, periodLabel: cycle.periodLabel, currentPeriod: cycle.currentPeriod })
  })
}))

router.post('/:id/update', asyncHandler(async (req, res) => {
  const transaction = await transactionsService.updateTransaction(req.userId, Number(req.params.id), req.body || {})
  res.json({ success: true, transaction })
}))

router.post('/:id/delete', asyncHandler(async (req, res) => {
  await transactionsService.deleteTransaction(req.userId, Number(req.params.id))
  res.json({ success: true })
}))

router.post('/:id/split', asyncHandler(async (req, res) => {
  const transactions = await transactionsService.splitTransaction(req.userId, Number(req.params.id), req.body?.splits)
  res.status(201).json({ success: true, transactions })
}))

module.exports = router
