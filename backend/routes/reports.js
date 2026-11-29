'use strict'
const router = require('express').Router()
const reportsService = require('../services/reports')
const reportExportService = require('../services/reportExport')
const { requireAuth } = require('../middleware')
const { asyncHandler, readOnly } = require('../shared/utils')

router.use(requireAuth)

router.post('/dashboard/get', readOnly, asyncHandler(async (req, res) => {
  const summary = await reportsService.getDashboardSummary(req.userId, req.query)
  res.json({ success: true, ...summary })
}))

router.post('/cash-flow/get', readOnly, asyncHandler(async (req, res) => {
  const cashFlow = await reportsService.getCashFlow(req.userId, req.query)
  res.json({ success: true, ...cashFlow })
}))

router.post('/expense-breakdown/get', readOnly, asyncHandler(async (req, res) => {
  const { startDate, endDate, categoryId, periodOffset } = req.query
  const breakdown = await reportsService.getExpenseBreakdown(req.userId, {
    startDate,
    endDate,
    categoryId: categoryId ? Number(categoryId) : undefined,
    periodOffset
  })
  res.json({ success: true, ...breakdown })
}))

router.post('/compare-cycles/get', readOnly, asyncHandler(async (req, res) => {
  const comparison = await reportsService.getCycleComparison(req.userId, { a: req.query.a, b: req.query.b })
  res.json({ success: true, ...comparison })
}))

router.post('/currency-exposure/get', readOnly, asyncHandler(async (req, res) => {
  const exposure = await reportsService.getCurrencyExposure(req.userId, { sinceOffset: req.query.sinceOffset })
  res.json({ success: true, ...exposure })
}))

router.post('/cycle-trend/get', readOnly, asyncHandler(async (req, res) => {
  const trend = await reportsService.getCycleTrend(req.userId, { periodOffset: req.query.periodOffset, budgeted: req.query.budgeted === '1' })
  res.json({ success: true, ...trend })
}))

router.post('/net-worth-cycle/get', readOnly, asyncHandler(async (req, res) => {
  const trend = await reportsService.getNetWorthCycleTrend(req.userId, { periodOffset: req.query.periodOffset })
  res.json({ success: true, ...trend })
}))

router.post('/trends/get', readOnly, asyncHandler(async (req, res) => {
  const months = Number(req.query.months || 6)
  const trends = await reportsService.getTrends(req.userId, months)
  res.json({ success: true, trends })
}))

router.post('/asset-allocation/get', readOnly, asyncHandler(async (req, res) => {
  const allocation = await reportsService.getAssetAllocation(req.userId, { periodOffset: req.query.periodOffset })
  res.json({ success: true, ...allocation })
}))

router.post('/net-worth-history/get', readOnly, asyncHandler(async (req, res) => {
  const history = await reportsService.getNetWorthHistory(req.userId)
  res.json({ success: true, history })
}))

router.post('/export', readOnly, asyncHandler(async (req, res) => {
  const { buffer, contentType, filename } = await reportExportService.exportReport(req.userId, { format: req.query.format, periodOffset: req.query.periodOffset })
  res.setHeader('Content-Type', contentType)
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.send(buffer)
}))

module.exports = router
