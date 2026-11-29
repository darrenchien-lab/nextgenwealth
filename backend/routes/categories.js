'use strict'
const router = require('express').Router()
const categoriesService = require('../services/categories')
const { requireAuth } = require('../middleware')
const { asyncHandler, readOnly } = require('../shared/utils')

router.use(requireAuth)

router.post('/add', asyncHandler(async (req, res) => {
  const category = await categoriesService.createCategory(req.userId, req.body || {})
  res.status(201).json({ success: true, category })
}))

router.post('/list', readOnly, asyncHandler(async (req, res) => {
  const categories = await categoriesService.listCategories(req.userId)
  res.json({ success: true, categories })
}))

router.post('/:id/usage/get', readOnly, asyncHandler(async (req, res) => {
  const usage = await categoriesService.getCategoryUsage(req.userId, Number(req.params.id))
  res.json({ success: true, usage })
}))

router.post('/:id/delete', asyncHandler(async (req, res) => {
  await categoriesService.deleteCategory(req.userId, Number(req.params.id))
  res.json({ success: true })
}))

module.exports = router
