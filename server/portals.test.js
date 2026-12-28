import assert from 'node:assert/strict'
import test from 'node:test'
import { profileFitsSearch, relaxedPortalItems } from './portals.js'

const search = {
  title: 'full stack developer',
  skills: ['java', 'python'],
  must: [],
  location: 'bangalore',
  company: '',
}

test('portal profiles keep real matching details and drop pasted search titles', () => {
  assert.equal(profileFitsSearch({
    title: 'Rahul Varma - LeetCode',
    snippet: 'Location: India · Education: Indian Institute of Information Technology · c++, java, python · LeetCode',
  }, search), true)

  assert.equal(profileFitsSearch({
    title: 'Java Acosta - Designer',
    snippet: 'Dribbble designer',
  }, search), false)

  assert.equal(profileFitsSearch({
    title: 'Kiryl Kardash - Codeforces legendary grandmaster',
    snippet: 'Location: Gomel, Belarus · Codeforces',
  }, search), false)

  assert.equal(profileFitsSearch({
    title: 'Asha Rao - SDE at Infosys - Naukri Code360',
    snippet: 'Experience: Infosys · 3 years · Location: Bangalore · Java, Python · Naukri Code360',
  }, search), true)

  assert.equal(profileFitsSearch({
    title: 'Interview Playbook - Medium author',
    snippet: '10 Essential Full Stack Developer Interview Questions · java · Medium',
  }, search), false)

  assert.equal(profileFitsSearch({
    title: 'Neha Shah - Full Stack Developer',
    snippet: 'Full Stack Developer · GitHub',
  }, search), true)
})

test('related portal search drops the company, then widens the city to India and any location', () => {
  const item = { source: 'github', query: 'site:github.com x', criteria: { title: 'sales manager', company: 'keka', location: 'bangalore', skills: [] } }
  assert.deepEqual(
    relaxedPortalItems(item).map((relaxed) => [relaxed.criteria.company, relaxed.criteria.location]),
    [['', 'bangalore'], ['', 'india'], ['', '']],
  )
  assert.deepEqual(relaxedPortalItems({ ...item, criteria: { title: 'sales manager', company: '', location: '' } }), [])
})

test('a company search keeps a matching role from another platform', () => {
  const companySearch = {
    title: 'sales manager',
    skills: [],
    must: [],
    location: '',
    company: 'keka',
  }
  assert.equal(profileFitsSearch({
    title: 'Asha Rao - Sales Manager',
    snippet: 'Location: Bangalore · GitHub',
  }, companySearch), true)
  assert.equal(profileFitsSearch({
    title: 'Ravi K - Sales Manager at Keka HR',
    snippet: 'Experience: Keka HR · GitHub',
  }, companySearch), true)
  assert.equal(profileFitsSearch({
    title: 'kekayan - Software Engineer',
    snippet: 'Software Engineer · kekayan · GitHub',
  }, companySearch), false)
})
