import { Peer, sync } from './spike.ts'

const maya = new Peer('phone-maya', 'maya')
const theo = new Peer('phone-theo', 'theo')
maya.addMember('maya', 'Maya')
maya.addMember('theo', 'Theo')
const dinner = maya.addExpense({ description: 'Dinner', amountMinor: 12000, paidBy: 'maya', among: ['maya', 'theo'] })
sync(maya, theo)

maya.editExpense(dinner, { amountMinor: 15000 }) // offline
theo.removeExpense(dinner) // offline, and never saw the edit
sync(maya, theo)
console.log(theo.view().expenses) // contested, still counted at 120.00

theo.resolveExpense(dinner, 0) // the first of theo.view().expenses[0].sides: 150.00
const payment = theo.claimPayment({ to: 'maya', amountMinor: 7500 })
sync(maya, theo)
maya.confirmPayment(payment)
sync(maya, theo)
console.log(theo.view().expenses, theo.view().payments, theo.view().balances)
