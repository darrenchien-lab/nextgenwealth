'use strict'
const router = require('express').Router()
const investmentsService = require('../services/investments')
const priceUpdates = require('../services/priceUpdates')
const { requireAuth } = require('../middleware')
const { asyncHandler, readOnly } = require('../shared/utils')

router.use(requireAuth)

// priceSource/priceSymbol (optional) link the new holding to a market listing
// so its price updates on its own from the start.
router.post('/add', asyncHandler(async (req, res) => {
  const body = req.body || {}
  let holding = await investmentsService.addHolding(req.userId, body)
  if (body.priceSource) holding = await priceUpdates.linkHolding(req.userId, holding.id, { source: body.priceSource, symbol: body.priceSymbol })
  res.status(201).json({ success: true, holding })
}))

// --- Automatic prices ---------------------------------------------------

router.post('/market/search', readOnly, asyncHandler(async (req, res) => {
  const results = await priceUpdates.searchMarket(req.query.q, { currency: req.query.currency })
  res.json({ success: true, results })
}))

router.post('/market/suggestions/list', readOnly, asyncHandler(async (req, res) => {
  const suggestions = await priceUpdates.suggestLinks(req.userId)
  res.json({ success: true, suggestions })
}))

router.post('/prices/refresh', asyncHandler(async (req, res) => {
  const result = await priceUpdates.refreshUserPrices(req.userId)
  res.json({ success: true, ...result })
}))

router.post('/:id/price-history/get', readOnly, asyncHandler(async (req, res) => {
  const history = await priceUpdates.getPriceHistory(req.userId, Number(req.params.id))
  res.json({ success: true, ...history })
}))

router.post('/:id/price-source/update', asyncHandler(async (req, res) => {
  const holding = await priceUpdates.linkHolding(req.userId, Number(req.params.id), req.body || {})
  res.json({ success: true, holding })
}))

router.post('/:id/price-source/delete', asyncHandler(async (req, res) => {
  const holding = await priceUpdates.unlinkHolding(req.userId, Number(req.params.id))
  res.json({ success: true, holding })
}))

router.post('/performance/get', readOnly, asyncHandler(async (req, res) => {
  const performance = await investmentsService.getPeriodPerformance(req.userId, { periodOffset: req.query.periodOffset, startDate: req.query.startDate, endDate: req.query.endDate })
  res.json({ success: true, ...performance })
}))

router.post('/portfolio/get', readOnly, asyncHandler(async (req, res) => {
  const portfolio = await investmentsService.getPortfolio(req.userId)
  res.json({ success: true, ...portfolio })
}))

router.post('/history/get', readOnly, asyncHandler(async (req, res) => {
  const history = await investmentsService.getHistory(req.userId, { holdingId: req.query.holdingId })
  res.json({ success: true, history })
}))

router.post('/holdings-history/get', readOnly, asyncHandler(async (req, res) => {
  const result = await investmentsService.getHoldingsHistory(req.userId)
  res.json({ success: true, ...result })
}))

router.post('/transactions/list', readOnly, asyncHandler(async (req, res) => {
  const transactions = await investmentsService.listTransactions(req.userId)
  res.json({ success: true, transactions })
}))

router.post('/:id/detail/get', readOnly, asyncHandler(async (req, res) => {
  const holding = await investmentsService.getHoldingDetail(req.userId, Number(req.params.id))
  res.json({ success: true, holding })
}))

router.post('/:id/price/update', asyncHandler(async (req, res) => {
  const holding = await investmentsService.updatePrice(req.userId, Number(req.params.id), req.body?.currentPrice)
  res.json({ success: true, holding })
}))

router.post('/:id/name/update', asyncHandler(async (req, res) => {
  const holding = await investmentsService.renameHolding(req.userId, Number(req.params.id), req.body?.assetName)
  res.json({ success: true, holding })
}))

router.post('/:id/category/update', asyncHandler(async (req, res) => {
  const holding = await investmentsService.setCategory(req.userId, Number(req.params.id), req.body?.category)
  res.json({ success: true, holding })
}))

router.post('/:id/purchased-at/update', asyncHandler(async (req, res) => {
  const holding = await investmentsService.setPurchasedAt(req.userId, Number(req.params.id), req.body?.purchasedAt)
  res.json({ success: true, holding })
}))

router.post('/:id/buy', asyncHandler(async (req, res) => {
  const holding = await investmentsService.addToHolding(req.userId, Number(req.params.id), req.body || {})
  res.json({ success: true, holding })
}))

router.post('/:id/sell', asyncHandler(async (req, res) => {
  const holding = await investmentsService.removeHolding(req.userId, Number(req.params.id), req.body || {})
  res.json({ success: true, holding })
}))

router.post('/allocation-targets/get', readOnly, asyncHandler(async (req, res) => {
  const comparison = await investmentsService.getAllocationComparison(req.userId, { compareOffset: req.query.compareOffset })
  res.json({ success: true, ...comparison })
}))

router.post('/allocation-targets/update', asyncHandler(async (req, res) => {
  const comparison = await investmentsService.setAllocationTargets(req.userId, req.body?.targets, req.body?.targetCagr)
  res.json({ success: true, ...comparison })
}))

module.exports = router
