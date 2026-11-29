'use strict'
const router = require('express').Router()
const budgetsService = require('../services/budgets')
const { requireAuth } = require('../middleware')
const { asyncHandler, readOnly } = require('../shared/utils')

router.use(requireAuth)

router.post('/add', asyncHandler(async (req, res) => {
  const budget = await budgetsService.createBudget(req.userId, req.body || {})
  res.status(201).json({ success: true, budget })
}))

router.post('/list', readOnly, asyncHandler(async (req, res) => {
  // currentPeriod lets the page tell whether it is showing the cycle in
  // progress or browsing an earlier/later one.
  const current = await budgetsService.describePeriod(req.userId)
  // ?period=YYYY-MM names a cycle; ?periodOffset=1 means the one before this.
  const requested = req.query.period || (req.query.periodOffset !== undefined ? await budgetsService.periodForOffset(req.userId, req.query.periodOffset) : null)
  const { period, periodLabel } = requested ? await budgetsService.describePeriod(req.userId, requested) : current
  const budgets = await budgetsService.listBudgetsWithUsage(req.userId, period)
  res.json({ success: true, period, periodLabel, currentPeriod: current.period, budgets })
}))

router.post('/:id/forecast/get', readOnly, asyncHandler(async (req, res) => {
  const forecast = await budgetsService.getForecast(req.userId, Number(req.params.id))
  res.json({ success: true, ...forecast })
}))

router.post('/:id/update', asyncHandler(async (req, res) => {
  const budget = await budgetsService.updateBudget(req.userId, Number(req.params.id), req.body || {})
  res.json({ success: true, budget })
}))

router.post('/:id/delete', asyncHandler(async (req, res) => {
  await budgetsService.deleteBudget(req.userId, Number(req.params.id))
  res.json({ success: true })
}))

module.exports = router
