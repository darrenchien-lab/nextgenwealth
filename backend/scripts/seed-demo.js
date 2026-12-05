'use strict'
// Fills a dedicated demo account with ~6 months of realistic, entirely
// fictional data — for screenshots and live demos, never for real use.
//
//   npm run seed-demo
//   npm run seed-demo -- --no-investments   (a user who hasn't invested yet)
//   npm run seed-demo -- --no-targets       (invested, but no allocation targets set)
//
// Re-running is safe: the demo user (and everything it owns) is deleted and
// rebuilt from scratch each time. No other user is touched. Data is written
// through the same services the API uses, so account balances, budgets and
// investment logs stay consistent; only the past net-worth / portfolio
// history (which the app normally builds up one day at a time) is written
// directly to the snapshot tables.
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to fill a production database with demo data.')
  process.exit(1)
}

const bcrypt = require('bcryptjs')
const { pool, query } = require('../db/pool')
const accountsService = require('../services/accounts')
const categoriesService = require('../services/categories')
const transactionsService = require('../services/transactions')
const transfersService = require('../services/transfers')
const budgetsService = require('../services/budgets')
const billsService = require('../services/bills')
const goalsService = require('../services/savingsGoals')
const investmentsService = require('../services/investments')
const reportsService = require('../services/reports')
const currencyService = require('../services/currency')
const periods = require('../shared/periods')

const DEMO_EMAIL = 'demo@example.com'
const DEMO_PASSWORD = 'DemoPass123!'
const HISTORY_CYCLES = 6
const PAYDAY = 25
// Without investments: no holdings, allocation targets or portfolio history,
// to see the app the way someone who hasn't started investing does.
const WITH_INVESTMENTS = !process.argv.includes('--no-investments')
const WITH_TARGETS = WITH_INVESTMENTS && !process.argv.includes('--no-targets')

// Seeded PRNG (mulberry32) so every run produces the same demo data.
let seed = 20260925
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (min, max) => min + random() * (max - min)
const chance = (p) => random() < p
const pick = (items) => items[Math.floor(random() * items.length)]
const roundTo = (value, step) => Math.round(value / step) * step

const pad = (n) => String(n).padStart(2, '0')
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const at = (d, hour, minute = 0) => `${dateKey(d)}T${pad(hour)}:${pad(minute)}:00`
const addDays = (d, days) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)

const today = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())

async function resetDemoUser() {
  const existing = await query('SELECT id FROM users WHERE email = $1', [DEMO_EMAIL])
  const oldId = existing.rows[0]?.id
  if (oldId) {
    // Recurrence rules aren't owned by a user row directly, so they're
    // removed explicitly before the cascade deletes what references them.
    await query(
      `DELETE FROM recurrence_rules WHERE id IN (
         SELECT recurrence_rule_id FROM transactions WHERE user_id = $1 AND recurrence_rule_id IS NOT NULL
         UNION SELECT recurrence_rule_id FROM bills WHERE user_id = $1 AND recurrence_rule_id IS NOT NULL)`,
      [oldId]
    )
    await query('DELETE FROM users WHERE id = $1', [oldId])
  }
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10)
  const created = await query(
    'INSERT INTO users (email, password_hash, email_verified_at) VALUES ($1, $2, NOW()) RETURNING id',
    [DEMO_EMAIL, hash]
  )
  return created.rows[0].id
}

async function run() {
  await currencyService.catchUpIfStale()
  const eurRate = await currencyService.convertAmount(1, 'EUR', 'USD')
  if (!eurRate.available) {
    throw new Error('No EUR→USD exchange rate is cached. Connect to the internet and run this again.')
  }
  const eurToUsd = (eur) => eur * eurRate.amount

  const userId = await resetDemoUser()
  await accountsService.setDisplayCurrency(userId, 'USD')
  await accountsService.setCycleStartDay(userId, PAYDAY)

  // --- Categories -----------------------------------------------------
  const cat = {}
  for (const c of await categoriesService.listCategories(userId)) cat[c.name] = c.id
  cat.Freelance = (await categoriesService.createCategory(userId, { name: 'Freelance' })).id
  cat.Coffee = (await categoriesService.createCategory(userId, { name: 'Coffee', parentCategoryId: cat['Food & Drink'] })).id
  cat.Subscriptions = (await categoriesService.createCategory(userId, { name: 'Subscriptions', parentCategoryId: cat['Bills & Utilities'] })).id

  // --- Accounts (opening balances as of the start of the history) -------
  const openingBalances = { checking: 4_200, savings: 12_000, wallet: 250, cash: 150, wise: 850 }
  const acc = {
    checking: await accountsService.createAccount(userId, { name: 'Main Checking', type: 'bank', currency: 'USD', balance: openingBalances.checking }),
    savings: await accountsService.createAccount(userId, { name: 'High-Yield Savings', type: 'bank', currency: 'USD', balance: openingBalances.savings }),
    wallet: await accountsService.createAccount(userId, { name: 'PayPal', type: 'e_wallet', currency: 'USD', balance: openingBalances.wallet }),
    cash: await accountsService.createAccount(userId, { name: 'Cash Wallet', type: 'cash', currency: 'USD', balance: openingBalances.cash }),
    wise: await accountsService.createAccount(userId, { name: 'Wise EUR', type: 'bank', currency: 'EUR', balance: openingBalances.wise })
  }

  // Running USD-equivalent balance per day, for the net worth history chart.
  const cashDeltas = new Map()
  const recordDelta = (d, usdDelta) => {
    const key = dateKey(d)
    cashDeltas.set(key, (cashDeltas.get(key) || 0) + usdDelta)
  }
  const toUsd = (accountKey, amount) => (accountKey === 'wise' ? eurToUsd(amount) : amount)

  const income = async (accountKey, d, hour, amount, categoryId, notes) => {
    await transactionsService.createTransaction(userId, { accountId: acc[accountKey].id, categoryId, type: 'income', amount, occurredAt: at(d, hour), notes })
    recordDelta(d, toUsd(accountKey, amount))
  }
  const expense = async (accountKey, d, hour, amount, categoryId, notes) => {
    const created = await transactionsService.createTransaction(userId, {
      accountId: acc[accountKey].id, categoryId, type: 'expense', amount, occurredAt: at(d, hour, Math.floor(between(0, 59))), notes
    })
    recordDelta(d, -toUsd(accountKey, amount))
    return created
  }
  const transfer = async (fromKey, toKey, d, amount, notes, toAmount) => {
    await transfersService.createTransfer(userId, {
      fromAccountId: acc[fromKey].id, toAccountId: acc[toKey].id, amount, toAmount, occurredAt: at(d, 9), notes
    })
  }

  // --- Day-by-day activity ----------------------------------------------
  const { start: currentCycleStart } = periods.getCurrentPeriodBounds(PAYDAY, today)
  const historyStart = new Date(currentCycleStart.getFullYear(), currentCycleStart.getMonth() - HISTORY_CYCLES, PAYDAY)

  const meals = ['Lunch — salad bar', 'Dinner with friends', 'Ramen', 'Lunch — sandwich', 'Burrito', 'Sushi', 'Pizza night', 'Food delivery']
  const shops = ['Uniqlo', 'Amazon order', 'Target', 'IKEA', 'Running shoes', 'Bookstore']
  const fun = ['Cinema', 'Concert ticket', 'Bowling', 'Steam game', 'Karaoke']

  for (let d = new Date(historyStart); d <= today; d = addDays(d, 1)) {
    const isCurrentPayday = dateKey(d) === dateKey(currentCycleStart)

    if (d.getDate() === PAYDAY) {
      const salary = { accountId: acc.checking.id, categoryId: cat.Salary, type: 'income', amount: 5_200, occurredAt: at(d, 8), notes: 'Monthly salary' }
      if (isCurrentPayday) {
        // Only the latest salary is a live recurring rule — its next due
        // date is in the future, so the daily job won't backfill duplicates.
        await transactionsService.createRecurringTransaction(userId, { ...salary, recurrence: { frequency: 'monthly', interval: 1 } })
      } else {
        await transactionsService.createTransaction(userId, salary)
      }
      recordDelta(d, 5_200)
      await transfer('checking', 'savings', addDays(d, 1) <= today ? addDays(d, 1) : d, 800, 'Monthly savings')
    }

    if (d.getDate() === 1) {
      await expense('checking', d, 10, 1_500, cat['Bills & Utilities'], 'Apartment rent')
      await expense('checking', d, 11, 60, cat['Bills & Utilities'], 'Home internet')
      await expense('checking', d, 11, 45, cat['Bills & Utilities'], 'Phone plan')
      await expense('checking', d, 12, 15.49, cat.Subscriptions, 'Netflix')
      await expense('checking', d, 12, 180, cat.Health, 'Health insurance')
      await transfer('checking', 'wallet', d, 300, 'PayPal top-up')
      await transfer('checking', 'cash', d, 150, 'ATM withdrawal')
    }
    if (d.getDate() === 3) await expense('checking', d, 15, roundTo(between(70, 110), 0.25), cat['Bills & Utilities'], 'Electricity bill')
    if (d.getDate() === 15) await transfer('checking', 'wallet', d, 220, 'PayPal top-up')

    // Daily spending
    await expense(chance(0.7) ? 'wallet' : 'cash', d, 12, roundTo(between(7, 18), 0.25), cat['Food & Drink'], pick(meals))
    if (chance(0.45)) await expense('checking', d, 19, roundTo(between(12, 45), 0.25), cat['Food & Drink'], pick(meals))
    if (chance(0.5)) await expense('wallet', d, 9, roundTo(between(3.5, 7), 0.25), cat.Coffee, pick(['Local coffee shop', 'Starbucks', 'Blue Bottle Coffee']))
    if (d.getDay() >= 1 && d.getDay() <= 5 && chance(0.8)) {
      await expense('wallet', d, 8, roundTo(between(3, 14), 0.25), cat.Transport, pick(['Uber to office', 'Metro ticket', 'Bus fare']))
    }
    if (d.getDay() === 6) await expense('checking', d, 10, roundTo(between(70, 120), 0.25), cat.Household, 'Weekly groceries')
    if (chance(0.06)) await expense('checking', d, 16, roundTo(between(35, 220), 0.25), cat.Shopping, pick(shops))
    if (d.getDay() === 5 && chance(0.4)) await expense('checking', d, 20, roundTo(between(20, 90), 0.25), cat.Entertainment, pick(fun))
    if (chance(0.02)) await expense('checking', d, 14, roundTo(between(25, 110), 0.25), cat.Health, pick(['Pharmacy', 'Dental check-up', 'Clinic visit']))
    if (d.getDate() === 20 && chance(0.5)) await expense('checking', d, 13, 70, cat.Shopping, 'Fuel + car wash')

    if (d.getDate() === 10 && chance(0.7)) {
      const eur = roundTo(between(250, 600), 5)
      await income('wise', d, 22, eur, cat.Freelance, 'Freelance web project')
    }
  }

  // A course purchase split across two categories, to show transaction splits.
  const split = await expense('checking', addDays(historyStart, 40), 14, 89, cat.Education, 'Online course + book')
  await transactionsService.splitTransaction(userId, split.id, [
    { amount: 65, categoryId: cat.Education, notes: 'Udemy — Full-stack course' },
    { amount: 24, categoryId: cat.Shopping, notes: 'Programming book' }
  ])

  // Moving some EUR freelance income into the main account.
  const converted = roundTo(eurToUsd(400) * 0.99, 0.25)
  await transfer('wise', 'checking', addDays(historyStart, 70), 400, 'Convert freelance EUR', converted)
  recordDelta(addDays(historyStart, 70), converted - eurToUsd(400))

  // --- Budgets (current and previous two cycles) -------------------------
  const budgetLimits = {
    'Food & Drink': 900, Transport: 180, Shopping: 400,
    Entertainment: 150, Household: 450, 'Bills & Utilities': 1_800
  }
  for (let back = 0; back < 3; back++) {
    const { start } = periods.getPeriodBoundsForOffset(PAYDAY, back, today)
    const period = periods.periodKeyForDate(PAYDAY, start)
    for (const [name, limitAmount] of Object.entries(budgetLimits)) {
      await budgetsService.createBudget(userId, { categoryId: cat[name], period, limitAmount, currency: 'USD' })
    }
  }

  // --- Bills ---------------------------------------------------------------
  const nextFirst = new Date(today.getFullYear(), today.getMonth() + 1, 1)
  const monthly = { frequency: 'monthly', interval: 1 }
  const bill = (name, amount, dueDate, categoryId, notes) => billsService.createBill(userId, {
    name, amount, dueDate: dateKey(dueDate), recurrence: monthly, accountId: acc.checking.id, categoryId, notes
  })
  await bill('Apartment Rent', 1_500, nextFirst, cat['Bills & Utilities'], 'Transfer to landlord')
  await bill('Home Internet', 60, nextFirst, cat['Bills & Utilities'])
  await bill('Phone Plan', 45, nextFirst, cat['Bills & Utilities'])
  await bill('Netflix', 15.49, nextFirst, cat.Subscriptions)
  await bill('Car Insurance', 140, addDays(today, 5), cat['Bills & Utilities'], 'Quarterly premium')
  await bill('Gym Membership', 40, addDays(today, -2), cat.Health)
  await billsService.createBill(userId, {
    name: 'Annual Domain Renewal', amount: 14, dueDate: dateKey(addDays(today, 12)), accountId: acc.checking.id, categoryId: cat.Subscriptions
  })

  // --- Investments -----------------------------------------------------------
  const monthsAgo = (m) => dateKey(new Date(today.getFullYear(), today.getMonth() - m, 12))
  const holdingsSpec = [
    { assetName: 'AAPL', assetType: 'stock', quantity: 24, currency: 'USD', costBasis: 188, price: 229, category: 'US Stocks', purchasedAt: monthsAgo(14) },
    { assetName: 'MSFT', assetType: 'stock', quantity: 10, currency: 'USD', costBasis: 428, price: 411, category: 'US Stocks', purchasedAt: monthsAgo(9) },
    { assetName: 'KO', assetType: 'stock', quantity: 40, currency: 'USD', costBasis: 61, price: 66, category: 'US Stocks', purchasedAt: monthsAgo(7) },
    { assetName: 'Money Market Fund', assetType: 'mutual_fund', quantity: 3000, currency: 'USD', costBasis: 1, price: 1.04, category: 'Money Market', purchasedAt: monthsAgo(11) },
    { assetName: 'VOO', assetType: 'etf', quantity: 8, currency: 'USD', costBasis: 486, price: 548, category: 'Index ETF', purchasedAt: monthsAgo(12) },
    { assetName: 'Gold (grams)', assetType: 'gold', quantity: 30, currency: 'USD', costBasis: 95, price: 128, category: 'Gold', purchasedAt: monthsAgo(10) },
    { assetName: 'BTC', assetType: 'crypto', quantity: 0.05, currency: 'USD', costBasis: 64_500, price: 71_800, category: 'Crypto', purchasedAt: monthsAgo(8) }
  ]
  const holdings = []
  for (const spec of WITH_INVESTMENTS ? holdingsSpec : []) {
    const { price, ...input } = spec
    const holding = await investmentsService.addHolding(userId, input)
    await investmentsService.updatePrice(userId, holding.id, price)
    holdings.push({ ...spec, id: holding.id })
  }
  // A partial sale, so the investment activity log shows a realized gain.
  const sold = holdings.find((h) => h.assetName === 'AAPL')
  if (sold) {
    await investmentsService.removeHolding(userId, sold.id, 4)
    sold.quantity -= 4
  }

  // The activity log is stamped with the time of the call; move each entry
  // back to when it would really have happened.
  for (const h of holdings) {
    await query(
      `UPDATE investment_transactions SET occurred_at = $1 WHERE holding_id = $2 AND type = 'buy'`,
      [`${h.purchasedAt}T10:30:00`, h.id]
    )
  }
  if (WITH_INVESTMENTS) {
  await query(
    `UPDATE investment_transactions SET occurred_at = $1 WHERE holding_id = $2 AND type = 'sell'`,
    [at(addDays(today, -18), 14, 5), sold.id]
  )

  if (WITH_TARGETS) await investmentsService.setAllocationTargets(userId, [
    { assetName: 'US Stocks', targetPercentage: 20 },
    { assetName: 'Index ETF', targetPercentage: 15 },
    { assetName: 'Money Market', targetPercentage: 10 },
    { assetName: 'Gold', targetPercentage: 15 },
    { assetName: 'Crypto', targetPercentage: 10 },
    { assetName: 'Bank', targetPercentage: 30 }
  ], 10)
  }

  // --- History for the trend charts -------------------------------------------
  // Each holding's price drifts from its cost to today's price with a little
  // noise; account balances are replayed from the deltas recorded above.
  const priceOn = (h, d) => {
    const startTs = new Date(h.purchasedAt).getTime()
    const progress = Math.min(1, Math.max(0, (d.getTime() - startTs) / (today.getTime() - startTs)))
    const wobble = progress < 1 ? Math.sin(progress * 9 + h.id) * 0.035 + (random() - 0.5) * 0.02 : 0
    return (h.costBasis + (h.price - h.costBasis) * progress) * (1 + wobble)
  }

  let cashBalance = openingBalances.checking + openingBalances.savings + openingBalances.wallet + openingBalances.cash + eurToUsd(openingBalances.wise)
  for (let d = new Date(historyStart); d < today; d = addDays(d, 1)) {
    cashBalance += cashDeltas.get(dateKey(d)) || 0
    let totalValue = 0
    let totalCost = 0
    for (const h of holdings) {
      if (new Date(h.purchasedAt) > d) continue
      const value = Math.round(h.quantity * priceOn(h, d) * 100) / 100
      const cost = Math.round(h.quantity * h.costBasis * 100) / 100
      totalValue += value
      totalCost += cost
      await query(
        `INSERT INTO investment_holding_snapshots (user_id, holding_id, snapshot_date, asset_name, value, cost_basis, display_currency)
         VALUES ($1, $2, $3, $4, $5, $6, 'USD')`,
        [userId, h.id, dateKey(d), h.assetName, value, cost]
      )
    }
    if (WITH_INVESTMENTS) {
      await query(
        `INSERT INTO investment_snapshots (user_id, snapshot_date, total_value, total_cost_basis, display_currency)
         VALUES ($1, $2, $3, $4, 'USD')`,
        [userId, dateKey(d), Math.round(totalValue * 100) / 100, Math.round(totalCost * 100) / 100]
      )
    }
    await query(
      `INSERT INTO net_worth_snapshots (user_id, snapshot_date, net_worth, display_currency)
       VALUES ($1, $2, $3, 'USD')`,
      [userId, dateKey(d), Math.round((cashBalance + totalValue) * 100) / 100]
    )
  }
  // Today's points come from the real, current numbers.
  await reportsService.takeNetWorthSnapshot(userId)
  if (WITH_INVESTMENTS) await investmentsService.takeSnapshot(userId)

  // The accounts existed for the whole history above, not just from today,
  // so the app treats that history as real (goal pace, allocation compare).
  await query('UPDATE accounts SET created_at = $1 WHERE user_id = $2', [`${dateKey(historyStart)}T00:00:00`, userId])

  // --- Savings goals ---------------------------------------------------------
  // Three linked to where the money is kept (they update on their own) and
  // one tracked by hand, to show both kinds.
  // Holding sources are left out when the demo has no investments.
  const holdingSource = (name) => {
    const holding = holdings.find((h) => h.assetName === name)
    return holding ? [{ type: 'holding', id: holding.id }] : []
  }
  await goalsService.createGoal(userId, {
    name: 'Emergency Fund',
    targetAmount: 25_000,
    sources: [{ type: 'account', id: acc.savings.id }, ...holdingSource('Money Market Fund')]
  })
  await goalsService.createGoal(userId, {
    name: 'Trip to Japan',
    targetAmount: 4_000,
    currency: 'USD',
    targetDate: dateKey(new Date(today.getFullYear() + 1, 3, 1)),
    sources: [{ type: 'account', id: acc.wise.id }]
  })
  await goalsService.createGoal(userId, {
    name: 'House Down Payment',
    targetAmount: 60_000,
    targetDate: dateKey(new Date(today.getFullYear() + 3, 0, 1)),
    sources: [...holdingSource('Gold (grams)'), ...holdingSource('VOO'), { type: 'account', id: acc.checking.id, amount: 2_000 }]
  })
  const laptop = await goalsService.createGoal(userId, {
    name: 'New Laptop',
    targetAmount: 2_000,
    targetDate: dateKey(new Date(today.getFullYear(), today.getMonth() + 3, 1))
  })
  for (const [daysAgo, amount] of [[80, 600], [50, 300], [20, 250]]) {
    await goalsService.contribute(userId, laptop.id, amount, dateKey(addDays(today, -daysAgo)))
  }

  const { netWorth } = await accountsService.getNetWorth(userId)
  console.log('Demo data ready.')
  console.log(`  Login:     ${DEMO_EMAIL}`)
  console.log(`  Password:  ${DEMO_PASSWORD}`)
  console.log(`  Net worth: USD ${Math.round(netWorth).toLocaleString('en-US')}`)
}

run()
  .catch((err) => {
    console.error('Failed to seed demo data:', err)
    process.exitCode = 1
  })
  .finally(() => pool.end())
