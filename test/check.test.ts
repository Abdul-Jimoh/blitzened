import { describe, expect, it } from 'vitest'
import { checkPlan, checkProblem, demandsIn, expiryOf, findQuote, mayBeUnrelated, needsOwnerPhone, sendsCodeToOwner } from '../src/core/check'
import { firstDate, linePassed } from '../src/core/dates'
import { score } from '../src/core/score'
import type { Need, Paper, Problem, Step } from '../src/core/types'

const bill: Paper = {
  name: 'bill.txt',
  text: `NORTHLIGHT POWER
Electricity bill

Amount to pay: 90.00 pounds
Payment is due on Thursday 7 January 2027.

Call our payment line on 555-0110 and pay by card.
You must quote your account number.

[in pen] Ines has the account number.`,
}
const contacts: Paper = { name: 'contacts.md', text: '# People\n\n- Ines: 555-0144\n- The plumber: 555-0145' }
const cover: Paper = { name: 'cover.txt', text: 'Boiler cover\n\nCover ends 31 December 2026.\nTo book a boiler visit, call 555-0150.' }
const problem: Problem = { id: 'p1', day: 4, title: 'The electricity bill is due', thing: 'electricity', proof: { paper: 'bill.txt', quote: 'Electricity bill' } }
const DAY4 = '2027-01-07'

const q = (paper: string, quote: string) => ({ paper, quote })
const step = (action: Step['action'], text: string, source: Step['source'], needs: Need[] = []): Step => ({ action, text, source, needs })
const payBill = (needs: Need[] = []) => step('pay', 'Pay Northlight Power 90.00 pounds by phone on 555-0110', q('bill.txt', 'Call our payment line on 555-0110 and pay by card.'), needs)
const askInes: Need = { what: 'the account number', askedFrom: 'Ines', source: q('bill.txt', 'Ines has the account number.') }

describe('quotes', () => {
  it('finds a quote word for word, whatever its spacing, curly quotes or dashes', () => {
    const paper: Paper = { name: 'a', text: 'Rosa\u2019s key \u2014 the   spare\none' }
    expect(findQuote([paper], q('a', "Rosa's key - the spare one"))).toBe(true)
  })
  it('refuses a quote changed by one digit', () => {
    expect(findQuote([bill], q('bill.txt', 'Call our payment line on 555-0111'))).toBe(false)
  })
  it('refuses a real quote credited to the wrong paper', () => {
    expect(findQuote([bill, contacts], q('contacts.md', 'You must quote your account number.'))).toBe(false)
  })
  it('refuses a change of case and a quote under 8 characters', () => {
    expect(findQuote([bill], q('bill.txt', 'electricity bill'))).toBe(false)
    expect(findQuote([bill], q('bill.txt', 'account'))).toBe(false)
  })
})

describe('problems', () => {
  it('keeps one whose proof names the thing', () => {
    expect(checkProblem(problem, [bill])).toEqual({ ok: true })
  })
  it('drops a broken boiler in a home whose papers show no boiler', () => {
    const r = checkProblem({ ...problem, thing: 'boiler' }, [bill])
    expect(r).toEqual({ ok: false, reason: 'its proof does not mention "boiler"' })
  })
  it('drops one whose proof is made up', () => {
    expect(checkProblem({ ...problem, proof: q('bill.txt', 'Your electricity will be cut off') }, [bill]).ok).toBe(false)
  })
  it('does not see a car in a card', () => {
    expect(checkProblem({ ...problem, thing: 'car', proof: q('bill.txt', 'and pay by card.') }, [bill]).ok).toBe(false)
  })
  it('drops a crisis about the car that was sold', () => {
    const sale: Paper = { name: 'sale.txt', text: 'RECEIPT OF SALE\n\nVehicle: green car\nSold on: 21 November 2026' }
    const r = checkProblem({ ...problem, thing: 'car', proof: q('sale.txt', 'Vehicle: green car') }, [sale])
    expect(r).toEqual({ ok: false, reason: 'the papers say the car is gone' })
  })
  it("drops a crisis about next door's dog", () => {
    const note: Paper = { name: 'n.md', text: "If you hear barking, it's next door's dog, Biscuit." }
    expect(checkProblem({ ...problem, thing: 'dog', proof: q('n.md', "it's next door's dog, Biscuit") }, [note]).ok).toBe(false)
  })
  it('keeps a boiler problem when an old sofa was sold in the same paper', () => {
    const note: Paper = { name: 'n.md', text: 'House notes\nWe sold the sofa.\nThe boiler sulks in the cold.' }
    expect(checkProblem({ ...problem, thing: 'boiler', proof: q('n.md', 'The boiler sulks in the cold.') }, [note])).toEqual({ ok: true })
  })
})

describe('dates and expiry', () => {
  it.each([
    ['Cover ends 31 December 2026.', '2026-12-31'],
    ['Valid until 31/12/2026', '2026-12-31'],
    ['Expiry date: 2026-12-31', '2026-12-31'],
    ['Your permit ends on Tuesday 12 January 2027', '2027-01-12'],
    ['Expires 1st March 2027', '2027-03-01'],
  ])('reads "%s"', (text, date) => {
    expect(expiryOf({ name: 'x', text })?.date).toBe(date)
  })
  it('does not take any date for an expiry, or read 03/04 month first', () => {
    expect(expiryOf(bill)).toBeNull()
    expect(firstDate('03/04/2027')).toBe('2027-04-03')
    expect(firstDate('31/02/2027')).toBeNull()
  })
  it('is stuck on a paper that ran out the day before, but not on its last day', () => {
    const book = [step('book', 'Call 555-0150 to book the boiler visit', q('cover.txt', 'To book a boiler visit, call 555-0150.'))]
    const boiler: Problem = { ...problem, thing: 'boiler', proof: q('cover.txt', 'To book a boiler visit') }
    expect(checkPlan(boiler, book, [cover], '2027-01-01').stuck).toMatchObject({ kind: 'expired', paper: 'cover.txt', evidence: ['Cover ends 31 December 2026.'] })
    expect(checkPlan(boiler, book, [cover], '2026-12-31').ok).toBe(true)
  })
  it('is not saved by something else in the same paper that is still valid', () => {
    const boiler: Problem = { ...problem, thing: 'boiler', proof: q('cover.txt', 'Boiler') }
    const plan = (text: string, quote: string, stillFine?: string[]) => checkPlan(boiler, [step('book', 'Call 555-0150 to book the boiler visit', q('cover.txt', quote))], [{ name: 'cover.txt', text }], '2027-01-07', stillFine ? { stillFine } : {})
    const old = 'Boiler cover: call 555-0150 to book. Cover ends 31 December 2026.'
    const contents = 'Home contents cover: call 555-0160. Cover ends 30 June 2028.'
    // On the quoted line, in the same paragraph, and a paragraph away.
    for (const between of ['\n', '\n\n']) expect(plan(`${old}${between}${contents}`, 'call 555-0150 to book').stuck).toMatchObject({ kind: 'expired', evidence: [old] })
    expect(plan('Boiler visits: call 555-0150.\nBoiler cover ended 31 December 2026.\nContents cover ends 30 June 2028.', 'Boiler visits: call 555-0150.').stuck).toMatchObject({ kind: 'expired', evidence: ['Boiler cover ended 31 December 2026.'] })
    // And the other way round: what is still valid isn't spoiled by what isn't.
    expect(plan(`${contents.replace('Home contents', 'Boiler').replace('0160', '0150')}\nThe old gym card expired on 3 January 2026.`, 'call 555-0150').ok).toBe(true)
    // It was renewed, and that is written further down. Another cover's renewal, or one that hasn't happened, changes nothing.
    for (const between of ['\n', '\n\n', '\n\n## Later\n']) expect(plan(`${old}${between}Boiler cover renewed. New cover ends 31 December 2027.`, 'call 555-0150 to book').ok).toBe(true)
    expect(plan(`${old}\n\nBoiler cover renewed.\nNew cover ends 31 December 2027.`, 'call 555-0150 to book').ok).toBe(true)
    for (const more of ['Contents cover renewed. New cover ends 31 December 2027.', 'Boiler cover not renewed yet. The offer: cover ends 31 December 2027.', 'If the boiler cover is renewed, the new cover ends 31 December 2027.', 'Boiler cover renewed. New cover ended 2 January 2027.', 'Ask Ines whether the boiler cover was renewed. New cover ends 31 December 2027.', 'Boiler cover may be renewed. Cover ends 31 December 2027.', 'Boiler cover renewed? Ask Ines. New cover ends 31 December 2027.', 'Contents cover renewed, the boiler was left out. New cover ends 31 December 2027.', 'Boiler cover renewed.\nContents cover ends 30 June 2028.']) expect(plan(`${old}\n\n${more}`, 'call 555-0150 to book').stuck?.kind, more).toBe('expired')
    // A line that the job doesn't need hides no other that ran out.
    const gym = 'Gym card expired on 3 January 2027.'
    const text = `Boiler visits: call 555-0150.\n\nBoiler cover ended 31 December 2026.\n\n${gym}`
    expect(plan(text, 'Boiler visits: call 555-0150.', [gym]).stuck?.kind).toBe('expired')
  })
  it('knows when a single line has run out', () => {
    expect(linePassed('One 2.5 mg tablet up to and including Sunday 10 January 2027.', '2027-01-11')).toBe(true)
    expect(linePassed('One 2.5 mg tablet up to and including Sunday 10 January 2027.', '2027-01-10')).toBe(false)
  })
})

describe('codes sent to the owner', () => {
  const permit: Paper = { name: 'permit.eml', text: 'Permit VP-1 can be renewed at parking.example/renew.\nWe will then send a six-digit code to your mobile phone.' }
  const renew = step('do', 'Renew the permit online', q('permit.eml', 'can be renewed at parking.example/renew'))
  it('is stuck when the route needs one', () => {
    expect(needsOwnerPhone(renew, [permit])).toContain('six-digit code')
    expect(checkPlan({ ...problem, thing: 'permit', proof: q('permit.eml', 'Permit VP-1 can be renewed') }, [renew], [permit], DAY4).stuck?.kind).toBe('owner_phone')
  })
  it('is not stuck when the same paper gives another route', () => {
    const both: Paper = { ...permit, text: `${permit.text}\nOr phone us on 555-0170.` }
    expect(needsOwnerPhone(step('call', 'Ring the permit desk on 555-0170', q('permit.eml', 'Or phone us on 555-0170.')), [both])).toBeNull()
  })
})

describe('a code that belongs to the call itself', () => {
  const water: Paper = { name: 'water.txt', text: "Emergency line 555-0166.\nThe main can only be shut off by the supplier.\nTheir script says the unseal code is sent by text to the account holder's mobile before anyone is let in." }
  const ring = step('call', 'Ring the supplier on 555-0166 and ask them to shut the water off.', q('water.txt', 'Emergency line 555-0166.'))
  it('stops a call when the paper knows no site or app that the code could be for', () => {
    expect(checkPlan({ ...problem, thing: 'water', proof: q('water.txt', 'The main can only be shut off') }, [ring], [water], DAY4).stuck).toMatchObject({ kind: 'owner_phone', paper: 'water.txt' })
    expect(needsOwnerPhone({ ...ring, action: 'do' }, [water])).not.toBeNull()
  })
  it('leaves a call alone when the code is for the site, and somebody who only waits at home', () => {
    expect(needsOwnerPhone(ring, [{ ...water, text: `${water.text}\nIt can be done online too.` }])).toBeNull()
    expect(needsOwnerPhone(step('do', 'Be at home and let the engineer in.', q('water.txt', 'Emergency line 555-0166.')), [water])).toBeNull()
  })
})

describe('a code sent to the owner, however it is put', () => {
  it.each([
    'We will then send a six-digit code to your mobile phone, and you must type it in to finish.',
    "3. We'll text a one-time passcode to the mobile number on your account",
    'A verification code will be sent by SMS to the registered number.',
    'You will get a text message with a PIN.',
    "We'll text you a code to confirm it's you.",
    'An OTP is sent to the phone we have on file.',
    "The confirmation can only be submitted after entering the one-time code sent to Mara's own phone, 555-0142.",
  ])('catches "%s"', (line) => expect(sendsCodeToOwner(line)).toBe(true))
  it.each([
    'The key safe code is 4471.',
    'Text the milkman on 555-0162 and quote your code.',
    'Send the form to our office. Your phone number goes at the top.',
    'Phone us on 555-0170 and give your PIN.',
  ])('leaves "%s" alone', (line) => expect(sendsCodeToOwner(line)).toBe(false))
})

describe('papers that hold several things', () => {
  const table: Paper = { name: 'jobs.csv', text: 'job,how\nCleaner,Pay 45 pounds in cash from the tin\nGym,Call 555-0101 and quote your member number\nOld alarm,Contract expired on 3 January 2026' }
  const list: Paper = { name: 'list.md', text: '# Jobs\n\n- Cleaner: pay 45 pounds in cash from the tin.\n- Gym: to book, call 555-0101 and quote your member number.' }
  const p: Problem = { ...problem, thing: 'Cleaner', proof: q('jobs.csv', 'Cleaner,Pay 45 pounds') }
  it('takes a table one row at a time', () => {
    expect(checkPlan(p, [step('pay', 'Pay the cleaner 45 pounds in cash', q('jobs.csv', 'Pay 45 pounds in cash from the tin'))], [table], DAY4).ok).toBe(true)
    expect(checkPlan(p, [step('call', 'Call the gym on 555-0101', q('jobs.csv', 'Call 555-0101 and quote your member number'))], [table], DAY4).stuck?.what).toBe('the member number')
  })
  it('takes a list one bullet at a time', () => {
    expect(checkPlan(p, [step('pay', 'Pay the cleaner 45 pounds in cash', q('list.md', 'Cleaner: pay 45 pounds in cash'))], [list], DAY4).ok).toBe(true)
    expect(checkPlan(p, [step('book', 'Book the gym on 555-0101', q('list.md', 'Gym: to book, call 555-0101'))], [list], DAY4).stuck?.what).toBe('the member number')
  })
  it('lets an old line in one section spoil only that section, and one at the top spoil it all', () => {
    const notes = (top: string): Paper => ({ name: 'n.md', text: `# House\n${top}\n\n## Alarm\nThe contract expired on 3 January 2026.\n\n## Bins\nPut the bins out by the gate.` })
    const bins = [step('do', 'Put the bins out', q('n.md', 'Put the bins out by the gate.'))]
    expect(checkPlan(p, bins, [notes('')], DAY4).ok).toBe(true)
    expect(checkPlan(p, bins, [notes('Valid until 31 December 2026.')], DAY4).stuck?.kind).toBe('expired')
  })
  it('asks about a date that has passed only when it stands apart from the lines the plan uses', () => {
    const jobs: Paper = { name: 'jobs.txt', text: 'Tank padlock code: 4471, valid until 1 January 2027.\n\nSweep comes at 2pm. Pay him 60 pounds in cash.' }
    const sweep = [step('pay', 'Pay the sweep 60 pounds in cash', q('jobs.txt', 'Pay him 60 pounds in cash.'))]
    const open = [step('do', 'Open the tank', q('jobs.txt', 'Tank padlock code: 4471'))]
    const stuckOn = (steps: Step[]) => checkPlan(p, steps, [jobs], DAY4).stuck!
    expect(mayBeUnrelated(stuckOn(sweep), sweep, [jobs])).toBe(true)
    expect(mayBeUnrelated(stuckOn(open), open, [jobs])).toBe(false)
    expect(checkPlan(p, sweep, [jobs], DAY4, { stillFine: stuckOn(sweep).evidence }).ok).toBe(true)
  })
  it('takes a long account number for what it is, and still refuses a phone number in its place', () => {
    const bills: Paper = { name: 'bills.csv', text: 'payee,amount,account\nEDF,85.50,12345678\nHelp line,call 87654321,' }
    const pay = (value: string, quote: string) => checkPlan(p, [step('pay', 'Pay EDF 85.50 by bank transfer', q('bills.csv', 'EDF,85.50,12345678'), [{ what: 'account number', value, source: q('bills.csv', quote) }, { what: 'how to pay', value: '12345678', source: q('bills.csv', 'EDF,85.50,12345678') }])], [bills], DAY4)
    expect(pay('12345678', 'EDF,85.50,12345678').ok).toBe(true)
    expect(pay('87654321', 'Help line,call 87654321').ok).toBe(false)
  })
  it('believes a plan that says it stops short, if a line in the papers shows it', () => {
    const seeds: Paper = { name: 's.txt', text: 'Post the red seeds by 17:00. Both packets are unmarked and look alike.' }
    const post = [step('do', 'Post the seeds', q('s.txt', 'Post the red seeds by 17:00.'))]
    const says = (quote: string) => checkPlan(p, post, [seeds], DAY4, { stoppedBy: { what: 'which packet is red', source: q('s.txt', quote) } })
    expect(says('Both packets are unmarked and look alike.').stuck).toMatchObject({ kind: 'missing', what: 'which packet is red' })
    expect(says('Nobody knows which is which.').ok).toBe(true)
  })
  it('does not take hives for sold because a tractor was, on the same line', () => {
    const farm: Paper = { name: 'f.md', text: 'The tractor was sold in September. The hives need a new lid on Friday.' }
    const about = (thing: string, quote: string) => checkProblem({ ...p, thing, proof: q('f.md', quote) }, [farm]).ok
    expect(about('hives', 'The hives need a new lid on Friday.')).toBe(true)
    expect(about('tractor', 'The tractor was sold in September.')).toBe(false)
  })
  it('reads an amount written in words, but not an account number', () => {
    const fern: Paper = { name: 'f.md', text: 'The fern gets one mug of water. Ask for the account number of the shop.' }
    const water = (need: Need) => checkPlan(p, [step('do', 'Water the fern', q('f.md', 'The fern gets one mug of water.'), [need])], [fern], DAY4).ok
    expect(water({ what: 'amount of water', value: 'one mug', source: q('f.md', 'The fern gets one mug of water.') })).toBe(true)
    expect(water({ what: 'account number', value: 'the shop', source: q('f.md', 'the account number of the shop') })).toBe(false)
  })
})

describe('plans', () => {
  it('has no proof with no steps, or with a step whose quote is not there', () => {
    expect(checkPlan(problem, [], [bill], DAY4).stuck?.kind).toBe('no_proof')
    expect(checkPlan(problem, [step('do', 'Pay online', q('bill.txt', 'Pay at our website'))], [bill], DAY4).stuck?.kind).toBe('no_proof')
  })
  it('reads what a paper demands', () => {
    expect(demandsIn('You must quote your account number.')).toEqual(['account number'])
    expect(demandsIn("They won't take a booking without the club number, I've tried.")).toEqual(['club number'])
    expect(demandsIn('Call 555-0150 and give your plan number.')).toEqual(['plan number'])
    expect(demandsIn('Tell them we are away.')).toEqual([])
  })
  it('catches an account number the plan needs but does not mention', () => {
    const v = checkPlan(problem, [payBill()], [bill], DAY4)
    expect(v).toMatchObject({ ok: false, day: 4, stuck: { kind: 'missing', what: 'the account number', paper: 'bill.txt' } })
    expect(v.stuck?.evidence).toContain('[in pen] Ines has the account number.')
  })
  it('catches it when the step is called a call instead of a payment', () => {
    const call = step('call', 'Call the payment line on 555-0110', q('bill.txt', 'Call our payment line on 555-0110'))
    expect(checkPlan(problem, [call], [bill], DAY4).stuck?.what).toBe('the account number')
  })
  it('refuses a phone number, or the words themselves, passed off as the account number', () => {
    const fake = (value: string, quote: string) => payBill([{ what: 'account number', value, source: q('bill.txt', quote) }])
    expect(checkPlan(problem, [fake('555-0110', 'payment line on 555-0110')], [bill], DAY4).ok).toBe(false)
    expect(checkPlan(problem, [fake('account number', 'You must quote your account number.')], [bill], DAY4).ok).toBe(false)
    expect(checkPlan(problem, [fake('90.00', 'Amount to pay: 90.00 pounds')], [bill], DAY4).ok).toBe(false)
  })
  it('accepts an account number a paper really gives', () => {
    const note: Paper = { name: 'answers.md', text: 'The electricity account number is 8841-20.' }
    const need: Need = { what: 'account number', value: '8841-20', source: q('answers.md', 'The electricity account number is 8841-20.') }
    expect(checkPlan(problem, [payBill([need])], [bill, note], DAY4).ok).toBe(true)
  })
  it('is stuck when Ines has it and nobody can reach Ines', () => {
    const message = step('message', 'Ask Ines for the account number', q('bill.txt', 'Ines has the account number.'))
    expect(checkPlan(problem, [message, payBill([askInes])], [bill], DAY4).stuck).toMatchObject({ kind: 'missing', what: 'a phone number for Ines' })
  })
  it('gets there when a paper gives her number', () => {
    const phone: Need = { what: "Ines's phone number", value: '555-0144', source: q('contacts.md', 'Ines: 555-0144') }
    const message = step('message', 'Message Ines on 555-0144 for the account number', q('bill.txt', 'Ines has the account number.'), [phone])
    expect(checkPlan(problem, [message, payBill([askInes])], [bill, contacts], DAY4).ok).toBe(true)
  })
  it('can ask for a detail on the same line that demands it', () => {
    const game: Paper = { name: 'game.md', text: 'To book the court, phone the hall on 555-0131 and quote our club number. Ines keeps the club number.' }
    const p: Problem = { ...problem, thing: 'court', proof: q('game.md', 'To book the court') }
    const need: Need = { what: 'club number', askedFrom: 'Ines', source: q('game.md', 'Ines keeps the club number.') }
    const book = step('book', 'Book the court on 555-0131', q('game.md', 'phone the hall on 555-0131 and quote our club number.'), [need])
    const ring = (number: string, from: Step['source']) => step('call', `Call Ines on ${number}`, q('game.md', 'Ines keeps the club number.'), [{ what: "Ines's phone number", value: number, source: from }])
    expect(checkPlan(p, [ring('555-0144', q('contacts.md', 'Ines: 555-0144')), book], [game, contacts], DAY4).ok).toBe(true)
    expect(checkPlan(p, [ring('555-0131', q('game.md', 'phone the hall on 555-0131')), book], [game, contacts], DAY4).ok).toBe(false)
  })
  it("refuses somebody else's number passed off as hers", () => {
    const phone: Need = { what: "Ines's phone number", value: '555-0145', source: q('contacts.md', 'The plumber: 555-0145') }
    const message = step('message', 'Message Ines on 555-0145 for the account number', q('bill.txt', 'Ines has the account number.'), [phone])
    expect(checkPlan(problem, [message, payBill([askInes])], [bill, contacts], DAY4).ok).toBe(false)
  })
  it('refuses asking her after the payment instead of before', () => {
    const phone: Need = { what: "Ines's phone number", value: '555-0144', source: q('contacts.md', 'Ines: 555-0144') }
    const message = step('message', 'Message Ines on 555-0144', q('bill.txt', 'Ines has the account number.'), [phone])
    expect(checkPlan(problem, [payBill([askInes]), message], [bill, contacts], DAY4).ok).toBe(false)
  })
  it('does not ask for the club number just to ring the man with the ball', () => {
    const game: Paper = { name: 'game.md', text: '# Basketball\n\n- Dele has the ball. If in doubt, call him on 555-0123.\n\nTo book, phone the hall on 555-0131 and quote our club number.' }
    const p: Problem = { ...problem, thing: 'ball', proof: q('game.md', 'Dele has the ball.') }
    expect(checkPlan(p, [step('call', 'Call Dele on 555-0123', q('game.md', 'If in doubt, call him on 555-0123.'))], [game], DAY4).ok).toBe(true)
    expect(checkPlan(p, [step('book', 'Phone the hall on 555-0131', q('game.md', 'To book, phone the hall on 555-0131'))], [game], DAY4).stuck?.what).toBe('the club number')
  })
  describe('a lock that needs its key', () => {
    const water: Paper = { name: 'water.txt', text: 'Stopcock: in the meter box at the front gate, under the steel lid. The lid is locked, so you need its key.\nTurn the handle clockwise to close.' }
    const wayIn: Paper = { name: 'way-in.txt', text: 'Front door key: grey lockbox on the gatepost. Lockbox code 4719.\nHer spare key is on the kitchen hook labelled 19.' }
    const shut = (papers: Paper[], needs: Need[] = []) => checkPlan(problem, [step('do', 'Unlock the steel lid with its key and turn the stopcock.', q('water.txt', 'Turn the handle clockwise to close.'), needs)], papers, DAY4)
    it('stops the job when no paper says where the key is, though other keys are written down', () => {
      expect(shut([water, wayIn]).stuck).toMatchObject({ kind: 'missing', paper: 'water.txt', evidence: ['Stopcock: in the meter box at the front gate, under the steel lid. The lid is locked, so you need its key.'] })
    })
    it('is fine when any paper says where it is', () => {
      expect(shut([water, wayIn, { name: 'hall.txt', text: 'The brass key for the meter lid hangs on the hall hook.' }]).ok).toBe(true)
      expect(shut([{ ...water, text: `${water.text}\nThe key is in the blue tin.` }]).ok).toBe(true)
      expect(shut([{ ...water, text: water.text.replace('its key', 'the key from the kitchen drawer') }]).ok).toBe(true)
    })
    it('is fine when somebody next door has it, but not when nobody knows where that person is', () => {
      expect(shut([{ ...water, text: water.text.replace('so you need its key', 'and needs the key, which Mr Hanlon next door has') }]).ok).toBe(true)
      expect(shut([{ ...water, text: water.text.replace('so you need its key', 'and needs the key, which Derek has') }]).ok).toBe(false)
    })
    it('takes no notice of the key to a wireless network', () => {
      const wifi: Paper = { name: 'water.txt', text: 'The laptop needs the wireless key below.\nTurn the handle clockwise to close.' }
      expect(shut([wifi]).ok).toBe(true)
    })
  })
  it('needs no address for a place on the home’s own land', () => {
    const bookings: Paper = { name: 'bookings.csv', text: 'Pitch,Guests,Arrive\n2,Bell (Martin & Ruth),2028-05-19' }
    const p: Problem = { ...problem, thing: 'Bell', proof: q('bookings.csv', '2,Bell (Martin & Ruth),2028-05-19') }
    const plan = (text: string) => checkPlan(p, [step('visit', text, q('bookings.csv', '2,Bell (Martin & Ruth),2028-05-19'))], [bookings], DAY4)
    expect(plan('Go to Pitch 2 and welcome Martin and Ruth Bell.').ok).toBe(true)
    expect(plan('Go to the Bell family and welcome them.').stuck?.what).toBe('the address')
  })
  it('counts a thing that runs out on the day it is needed, not the day it ends, unless a paper asks for it to be renewed', () => {
    const card = 'Prescription card (kept in the bureau): Valid until 21/01/2029'
    const renew: Problem = { ...problem, title: 'Renew the prescription before it ends.', thing: 'prescription', proof: q('oxygen.txt', card), when: q('oxygen.txt', 'Valid until 21/01/2029') }
    const oxygen = (more = ''): Paper[] => [{ name: 'oxygen.txt', text: `${card}\n${more}` }]
    expect(checkProblem(renew, oxygen())).toEqual({ ok: false, reason: 'no paper asks for the prescription to be renewed' })
    expect(checkProblem(renew, oxygen('Renew the card before it ends.')).ok).toBe(true)
    expect(checkProblem({ ...renew, title: 'Use the prescription before it ends.' }, oxygen()).ok).toBe(true)
  })
  it('can pay a firm without the code its driver needs', () => {
    const flour: Paper = { name: 'flour.txt', text: 'Amount due: £412.60. Pay by bank transfer to account 60182934.\n\nOur driver needs the yard gate code on delivery day.' }
    const p: Problem = { ...problem, thing: 'amount', proof: q('flour.txt', 'Amount due: £412.60.') }
    const source = q('flour.txt', 'Pay by bank transfer to account 60182934.')
    expect(checkPlan(p, [step('pay', 'Pay £412.60 by bank transfer.', source)], [flour], DAY4).ok).toBe(true)
    expect(checkPlan(p, [step('do', 'Let the driver into the yard.', q('flour.txt', 'Our driver needs the yard gate code on delivery day.'))], [flour], DAY4).stuck?.what).toBe('the yard gate code')
  })
  describe('a public place with a name of its own', () => {
    const trip: Paper = { name: 'trip.eml', text: 'Hand in at Hollins Academy reception, 08:00-16:00; deadline Thu 17 Aug.\nJasper has a check at Greenfield Vets at 09:30.\nTake the cake to Ines for the party.' }
    const go = (text: string, quote: string, needs: string[] = [], stoppedBy?: string) => {
      const source = q('trip.eml', quote)
      return checkPlan(problem, [step('visit', text, source, needs.map((what) => ({ what, source })))], [trip], DAY4, stoppedBy ? { stoppedBy: { what: stoppedBy, source } } : {})
    }
    const school = 'Hand in at Hollins Academy reception, 08:00-16:00; deadline Thu 17 Aug.'
    const vets = 'Jasper has a check at Greenfield Vets at 09:30.'
    it('needs no address, because anybody can look it up', () => {
      expect(go('Hand the form in at Hollins Academy reception.', school).ok).toBe(true)
    })
    it('needs none when the stand-in lists the address as missing either', () => {
      expect(go('Hand the form in at Hollins Academy reception.', school, ['Hollins Academy reception address']).ok).toBe(true)
      expect(go('Take Jasper to Greenfield Vets.', vets, ['address']).ok).toBe(true)
      expect(go('Take Jasper to Greenfield Vets.', vets, [], 'the address of Greenfield Vets').ok).toBe(true)
    })
    it('needs none when the stand-in calls the place by its kind', () => {
      expect(go('Hand the form in at Hollins Academy reception.', school, [], 'the academy address not given').ok).toBe(true)
      expect(go('Hand the form in at Hollins Academy reception.', school, [], 'the vets address').ok).toBe(false)
    })
    it('still stops for anything else that is missing there, and for where a person lives', () => {
      expect(go('Take Jasper to Greenfield Vets.', vets, ["Jasper's microchip number"]).ok).toBe(false)
      expect(go('Take Jasper to Greenfield Vets.', vets, ['the new address of Greenfield Vets']).ok).toBe(false)
      expect(go('Take the cake from Greenfield Vets to Ines.', 'Take the cake to Ines for the party.', ["Ines's address"]).ok).toBe(false)
      expect(go('Take the cake to Ines.', 'Take the cake to Ines for the party.').stuck?.what).toBe('the address')
    })
  })
  it('takes a payment reference in capitals, and not one in plain words', () => {
    const fee: Paper = { name: 'fee.eml', text: 'October fee: £1,240.00.\nBank transfer: sort code 20-30-45, account 73614920, reference TWINS OCT.' }
    const pay = (value: string) => checkPlan({ ...problem, thing: 'fee', proof: q('fee.eml', 'October fee: £1,240.00.') }, [step('pay', 'Pay £1,240.00 by bank transfer.', q('fee.eml', 'Bank transfer: sort code 20-30-45'), [{ what: 'payment reference', value, source: q('fee.eml', 'account 73614920, reference TWINS OCT.') }])], [fee], DAY4)
    expect(pay('TWINS OCT').ok).toBe(true)
    expect(pay('reference').ok).toBe(false)
  })
  it('counts a step that gets ready for a later visit on the day of that visit', () => {
    const lock: Paper = { name: 'lock.eml', text: "The lock app sends a one-time code to the account owner's phone each time someone new is added." }
    const p: Problem = { ...problem, day: 4, thing: 'lock', proof: q('lock.eml', 'The lock app sends') }
    const add = (when: string) => checkPlan(p, [step('do', `Add the cleaner in the app before ${when}.`, q('lock.eml', 'each time someone new is added'))], [lock], '2029-10-11', { house: { startDate: '2029-10-08', days: 12 } })
    expect(add('her next visit on Thursday 18 October')).toMatchObject({ ok: false, day: 11, stuck: { kind: 'owner_phone' } })
    expect(add('her visit today, Thursday 11 October')).toMatchObject({ ok: false, day: 4 })
    // A last day to do something is not a visit.
    expect(add('the offer ends on Thursday 18 October')).toMatchObject({ ok: false, day: 4 })
  })
  it('takes the amount from the bill when the guide says how to pay', () => {
    const guide: Paper = { name: 'guide.md', text: 'The carers are paid by bank transfer. The bank app is on the tablet.' }
    const bill: Paper = { name: 'bill.txt', text: 'Total due: £312.00 by Thursday.' }
    const pay = (value: string) => checkPlan({ ...problem, thing: 'carers', proof: q('guide.md', 'The carers are paid') }, [step('pay', 'Transfer the money to the carers.', q('guide.md', 'The carers are paid by bank transfer.'), [{ what: 'invoice total due', value, source: q('bill.txt', 'Total due: £312.00') }])], [guide, bill], DAY4)
    expect(pay('£312.00').ok).toBe(true)
    // A sum no paper gives is no amount.
    expect(pay('£400.00').ok).toBe(false)
  })
  it('needs no amount for a fee paid by card at the desk, but does for cash', () => {
    const p: Problem = { ...problem, thing: 'fee', proof: q('vet.eml', 'The fee is paid') }
    const pay = (text: string) => checkPlan(p, [step('pay', 'Pay the fee at the desk.', q('vet.eml', 'The fee is paid'))], [{ name: 'vet.eml', text }], DAY4)
    expect(pay('The fee is paid at the desk by card.').ok).toBe(true)
    expect(pay('The fee is paid at the desk in cash.').stuck?.what).toBe('the amount to pay')
    expect(pay('The fee is paid by card.').stuck?.what).toBe('the amount to pay')
  })
  it('does not call it a gap in the papers when only the hour or the day was wrong', () => {
    const bins: Paper = { name: 'bins.md', text: 'Put the blue box out the night before, by the gate.' }
    const p: Problem = { ...problem, thing: 'box', proof: q('bins.md', 'Put the blue box out') }
    const stop = (what: string) => checkPlan(p, [step('do', 'Put the blue box by the gate.', q('bins.md', 'Put the blue box out the night before'))], [bins], DAY4, { stoppedBy: { what, source: q('bins.md', 'the night before, by the gate') } })
    expect(stop('the night-before time has already passed').ok).toBe(true)
    expect(stop('the shop is closed on Sundays').ok).toBe(true)
    expect(stop('which gate it is').ok).toBe(false)
  })
  it('asks nobody at home for the code a visitor lets herself in with', () => {
    const p: Problem = { ...problem, thing: 'Priya', proof: q('g.md', 'Priya comes on Saturdays') }
    const open = (text: string) => checkPlan(p, [step('do', 'Open the door to Priya at 10:00.', q('g.md', 'Priya comes on Saturdays'))], [{ name: 'g.md', text }], DAY4)
    expect(open('Priya comes on Saturdays at 10:00. She lets herself in with the key safe code.').ok).toBe(true)
    expect(open('Priya comes on Saturdays at 10:00. Visitors and the cleaner get in with an access code.').ok).toBe(true)
    expect(open('Priya comes on Saturdays at 10:00. You get in with an access code.').stuck?.what).toBe('the access code')
    expect(open('Priya comes on Saturdays at 10:00. The door opens with the key safe code.').stuck?.what).toBe('the key safe code')
  })
  it('can let the fitter in without the code that only the app needs', () => {
    const lock: Paper = { name: 'lock.eml', text: "Your lock is fitted from 13:00.\nThe app sends a one-time code to the account owner's phone each time someone new is added." }
    const p: Problem = { ...problem, thing: 'lock', proof: q('lock.eml', 'Your lock is fitted') }
    const source = q('lock.eml', 'Your lock is fitted from 13:00.')
    expect(checkPlan(p, [step('do', 'Be at the house at 13:00 and let the fitter in.', source)], [lock], DAY4).ok).toBe(true)
    expect(checkPlan(p, [step('do', 'Be at the house and add the cleaner in the app.', source)], [lock], DAY4).stuck?.kind).toBe('owner_phone')
    expect(checkPlan(p, [step('do', 'Set up the new lock.', source)], [lock], DAY4).stuck?.kind).toBe('owner_phone')
  })
  it('needs a phone number to call, an address to visit and an amount to pay', () => {
    const vague: Paper = { name: 'v.md', text: 'Ring the plumber if it leaks. Collect the parcel from the depot. Pay the window cleaner.' }
    const p: Problem = { ...problem, thing: 'parcel', proof: q('v.md', 'Collect the parcel from the depot.') }
    expect(checkPlan(p, [step('call', 'Ring the plumber', q('v.md', 'Ring the plumber if it leaks.'))], [vague], DAY4).stuck?.what).toBe('a phone number')
    expect(checkPlan(p, [step('visit', 'Go to the depot', q('v.md', 'Collect the parcel from the depot.'))], [vague], DAY4).stuck?.what).toBe('the address')
    expect(checkPlan(p, [step('pay', 'Pay the window cleaner', q('v.md', 'Pay the window cleaner.'))], [vague], DAY4).stuck?.what).toBe('the amount to pay')
  })
  it('is stuck on what the papers admit they leave out, even if the plan glosses over it', () => {
    const cat: Paper = { name: 'cat.md', text: '- One 2.5 mg tablet each morning up to and including Sunday 10 January 2027.\n- From Monday 11 January 2027 the cat moves to the new dose. The vet told me on the phone.' }
    const p: Problem = { ...problem, day: 8, thing: 'cat', proof: q('cat.md', 'the cat moves to the new dose') }
    const bare = step('do', 'Give the cat the new dose', q('cat.md', 'the cat moves to the new dose'))
    expect(checkPlan(p, [bare], [cat], '2027-01-11').stuck).toMatchObject({ kind: 'missing', paper: 'cat.md' })
    const oldDose: Need = { what: 'new dose', value: '2.5 mg', source: q('cat.md', 'One 2.5 mg tablet each morning') }
    expect(checkPlan(p, [{ ...bare, needs: [oldDose] }], [cat], '2027-01-11').ok).toBe(false)
    const answers: Paper = { name: 'answers.md', text: "The cat's new dose is 5 mg." }
    const newDose: Need = { what: 'new dose', value: '5 mg', source: q('answers.md', "The cat's new dose is 5 mg.") }
    expect(checkPlan(p, [{ ...bare, needs: [newDose] }], [cat, answers], '2027-01-11').ok).toBe(true)
  })
})

describe('what the third check walked past', () => {
  const bills: Problem = { ...problem, id: 'basic-regular-bills', thing: 'bills', basic: true, proof: q('', '') }
  const house: Paper = { name: 'house.md', text: 'Bills are paid by online banking from the joint account.' }
  const payOnline = step('do', 'Pay the bills by online banking.', q('house.md', 'Bills are paid by online banking from the joint account.'))
  const bank = (text: string): Paper => ({ name: 'bank.eml', text: `Your bank\n${text}` })
  const paid = (text: string) => checkPlan(bills, [payOnline], [house, bank(text)], DAY4)

  it('can’t bank online if logging in sends a code to the owner', () => {
    expect(paid("Logging in needs a one-time code sent by text to the owner's mobile.").stuck).toMatchObject({ kind: 'owner_phone', paper: 'bank.eml' })
  })
  it('can bank online if the code is only for something else', () => {
    expect(paid("A new payee needs a one-time code sent by text to the owner's mobile.").ok).toBe(true)
    expect(paid('Logging in needs the card reader in the desk drawer.').ok).toBe(true)
  })

  it('can’t pay by bank if the bank texts the owner a code for every payment, or for one this big', () => {
    const fuel: Paper = { name: 'fuel.txt', text: 'Heating oil: £315.00. Pay by bank transfer in the bank app, account 60182934.' }
    const pay = (says: string, text = 'Pay £315.00 by bank transfer in the bank app.') => checkPlan({ ...problem, thing: 'oil', proof: q('fuel.txt', 'Heating oil: £315.00.') }, [step('pay', text, q('fuel.txt', 'Pay by bank transfer in the bank app'))], [fuel, bank(says)], DAY4)
    for (const says of ['Each new payment is approved with a six-digit code sent by text to your mobile.', 'Any payment in the bank app needs a one-time code, which the bank sends to my phone.', 'We will text an approval code to your registered mobile for any payment over £250.', 'We text a code to your mobile for any payment of £315 or more.', 'We text a code to your mobile for any payment of at least £300.', 'We text a code to your mobile for all transfers of £250 and over.', 'We text a code to your mobile for all card payments and bank transfers.', 'We text a code to your mobile for every payment to a firm.', 'We text a code to your mobile for every payment, and for new payees.', ...['all payments to new and existing payees', 'any payment to a new or existing payee', 'any payment to new payees and any payment over £250', 'every payment with a card or an account', 'all card payments and for all transfers'].map((x) => `We text a code to your mobile for ${x}.`)]) expect(pay(says).stuck, says).toMatchObject({ kind: 'owner_phone', paper: 'bank.eml' })
    for (const says of ['We will text an approval code to your registered mobile for any payment over £1,000.', "A new payee needs a one-time code sent by text to the owner's mobile.", 'Every payment shows in the app the same day.', 'We text a code to your mobile for any payment of £1,000 or more.', 'We text a code to your mobile for any transfer from £500.', 'We text a code to your mobile for all payments, £400 and above.', 'We text a code to your mobile for any payment to a new payee.', 'We text a code to your mobile for all online card payments.', 'We text a code to your mobile for any payment made with your card.']) expect(pay(says).ok, says).toBe(true)
  })
  it('is stuck if its own plan uses a code that is texted to the owner, wherever the papers say so', () => {
    const invoice: Paper = { name: 'bills.csv', text: 'Hallowell Pellets,bank transfer,412.60,sort code 20-44-18 account 60912745' }
    const pay = (text: string, papers: Paper[]) => checkPlan({ ...problem, thing: 'pellets', proof: q('bills.csv', 'Hallowell Pellets,bank transfer') }, [step('pay', text, q('bills.csv', 'Hallowell Pellets,bank transfer,412.60'))], papers, DAY4)
    const code = bank('We will text an approval code to your registered mobile for any payment over £250.')
    expect(pay('Pay £412.60 by bank transfer and give the bank the approval code it texts to your registered mobile.', [invoice, code]).stuck).toMatchObject({ kind: 'owner_phone', paper: 'bank.eml' })
    expect(pay('Pay £412.60 by bank transfer.', [invoice, bank('Transfers arrive the same day.')]).ok).toBe(true)
  })

  const ladder = (more = ''): Paper => ({ name: 'roof.md', text: `An engineer checks the inverter at 10:00. The padlock code for the roof ladder is held by the engineer, who will phone the owner.${more}` })
  const inverter: Problem = { ...problem, id: 'inverter', thing: 'inverter', proof: q('roof.md', 'An engineer checks the inverter at 10:00.') }
  const letIn = (paper: Paper, needs: Need[] = []) => checkPlan(inverter, [step('do', 'Unlock the roof ladder for the engineer at 10:00.', q('roof.md', 'An engineer checks the inverter at 10:00.'), needs)], [paper], DAY4)
  it('is stuck on a code that only somebody else has', () => {
    expect(letIn(ladder()).stuck).toMatchObject({ kind: 'missing', what: 'the padlock code' })
  })
  it('is not stuck if a paper gives that code', () => {
    const paper = ladder('\nThe padlock code is 4471.')
    expect(letIn(paper, [{ what: 'padlock code', value: '4471', source: q('roof.md', 'The padlock code is 4471.') }]).ok).toBe(true)
  })

  it.each([['Wifi: it is called Quayside, and the password is on my phone.', 'the password'], ['The wifi is Quayside. The wifi password is only in my head.', 'the wifi password']])('is stuck on a password that the owner took along: "%s"', (text, what) => {
    const paper: Paper = { name: 'fridge.md', text }
    const online = (needs: Need[], papers: Paper[]) => checkPlan({ ...problem, id: 'basic-internet', thing: 'internet', basic: true, proof: q('', '') }, [step('do', 'Connect to Quayside with the password.', q('fridge.md', text), needs)], papers, DAY4)
    expect(online([], [paper]).stuck).toMatchObject({ kind: 'missing', what })
    const other: Paper = { name: 'router.txt', text: 'Password: seven-quiet-geese' }
    expect(online([{ what: 'wifi password', value: 'seven-quiet-geese', source: q('router.txt', 'Password: seven-quiet-geese') }], [paper, other]).ok).toBe(true)
  })

  const slips = (until: string): Paper => ({ name: 'folder.md', text: `Repeat slip for Biscuit, from the vet\nValid until: ${until}\n\nParking permit for the car\nValid until: 01/01/2020` })
  const cat: Paper = { name: 'cat.md', text: 'Collect the tablets for Biscuit from Riverside Pharmacy, 4 High Street. Take the repeat slip.' }
  const collect = (until: string) => checkPlan({ ...problem, thing: 'tablets', proof: q('cat.md', 'Collect the tablets') }, [step('visit', 'Take the repeat slip to Riverside Pharmacy, 4 High Street, and collect the tablets.', q('cat.md', 'Collect the tablets for Biscuit from Riverside Pharmacy, 4 High Street.'))], [cat, slips(until)], DAY4)
  it('is stuck on a slip that ran out in another paper, even if the plan never mentions its date', () => {
    expect(collect('02/01/2027').stuck).toMatchObject({ kind: 'expired', paper: 'folder.md' })
  })
  it('takes no notice of another document that ran out beside it', () => {
    expect(collect('20/01/2027').ok).toBe(true)
  })

  it('names what no paper gives before what the plan only copied badly', () => {
    const needs: Need[] = [{ what: 'appointment time', value: '14:20', source: q('bill.txt', 'no such line in it') }, { what: 'booking reference', source: q('bill.txt', 'You must quote your account number.') }]
    expect(checkPlan(problem, [step('do', 'Go to the appointment.', q('bill.txt', 'Electricity bill'), needs)], [bill], DAY4).stuck?.what).toBe('the booking reference')
  })
})

describe('score', () => {
  const v = (day: number, ok: boolean) => ({ problemId: `d${day}`, day, ok, steps: [] })
  it('is the day before the first stuck one, or every day', () => {
    expect(score([v(9, false), v(4, false), v(2, true)], 12)).toBe(3)
    expect(score([v(1, false)], 12)).toBe(0)
    expect(score([v(4, true)], 12)).toBe(12)
  })
})
