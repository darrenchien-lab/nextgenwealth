'use strict'
const router = require('express').Router()
const insightsService = require('../services/insights')
const { requireAuth } = require('../middleware')
const { asyncHandler, readOnly } = require('../shared/utils')

router.use(requireAuth)

router.post('/list', readOnly, asyncHandler(async (req, res) => {
  const result = await insightsService.getInsights(req.userId)
  res.json({ success: true, ...result })
}))

router.post('/config/get', readOnly, asyncHandler(async (req, res) => {
  const settings = await insightsService.getSettings(req.userId)
  res.json({ success: true, ...insightsService.publicConfig(settings) })
}))

router.post('/summary/get', readOnly, asyncHandler(async (req, res) => {
  const result = await insightsService.getSummary(req.userId)
  res.json({ success: true, ...result })
}))

router.post('/preferences/update', asyncHandler(async (req, res) => {
  const settings = await insightsService.setAiSummary(req.userId, !!(req.body || {}).aiSummary)
  res.json({ success: true, ...insightsService.publicConfig(settings) })
}))

module.exports = router
