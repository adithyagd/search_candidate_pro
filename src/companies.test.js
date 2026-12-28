import assert from 'node:assert/strict'
import test from 'node:test'
import { suggestCompanies } from './companies.js'

test('one letter lists every company starting with it, in alphabetical order', () => {
  const names = suggestCompanies('k')
  assert.ok(names.length > 10)
  assert.ok(names.includes('Keka'))
  const starting = names.filter((name) => name.toLowerCase().startsWith('k'))
  assert.deepEqual(names.slice(0, starting.length), [...starting].sort((a, b) => a.localeCompare(b)))
  assert.equal(names.includes('Acko'), false)
  assert.ok(names.includes('Toyota Kirloskar'))
})

test('names starting with the text come before names that only contain it', () => {
  const names = suggestCompanies('tata')
  assert.equal(names[0].startsWith('Tata'), true)
  assert.ok(names.indexOf('Tata Consultancy Services') >= 0)

  const bank = suggestCompanies('bank')
  assert.ok(bank.indexOf('Bank of Baroda') < bank.indexOf('HDFC Bank'))
})

test('recently searched companies are suggested first and duplicates are removed', () => {
  const names = suggestCompanies('ke', ['Kenvue', 'keka'])
  assert.equal(names[0], 'keka')
  assert.equal(names[1], 'Kenvue')
  assert.equal(names.filter((name) => name.toLowerCase() === 'keka').length, 1)
  assert.deepEqual(suggestCompanies(''), [])
})
