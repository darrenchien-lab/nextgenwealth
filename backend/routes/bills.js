'use strict'
const router = require('express').Router()
const billsService = require('../services/bills')
const { requireAuth } = require('../middleware')
const { asyncHandler, readOnly } = require('../shared/utils')

router.use(requireAuth)

router.post('/add', asyncHandler(async (req, res) => {
  const bill = await billsService.createBill(req.userId, req.body || {})
  res.status(201).json({ success: true, bill })
}))

router.post('/upcoming/list', readOnly, asyncHandler(async (req, res) => {
  const windowDays = req.query.windowDays ? Number(req.query.windowDays) : undefined
  const bills = await billsService.listUpcomingBills(req.userId, windowDays)
  const { total, displayCurrency, hasUnconverted } = await billsService.getUpcomingBillsTotal(req.userId, windowDays)
  res.json({ success: true, bills, total, displayCurrency, hasUnconverted })
}))

router.post('/list', readOnly, asyncHandler(async (req, res) => {
  const bills = await billsService.listAllBills(req.userId)
  res.json({ success: true, bills })
}))

router.post('/:id/update', asyncHandler(async (req, res) => {
  const bill = await billsService.updateBill(req.userId, Number(req.params.id), req.body || {})
  res.json({ success: true, bill })
}))

router.post('/:id/pay', asyncHandler(async (req, res) => {
  const bill = await billsService.payBill(req.userId, Number(req.params.id), { paidOn: req.body?.paidOn })
  res.json({ success: true, bill })
}))

router.post('/:id/cancel', asyncHandler(async (req, res) => {
  const bill = await billsService.cancelBill(req.userId, Number(req.params.id))
  res.json({ success: true, bill })
}))

router.post('/:id/delete', asyncHandler(async (req, res) => {
  await billsService.deleteBill(req.userId, Number(req.params.id))
  res.json({ success: true })
}))

module.exports = router
