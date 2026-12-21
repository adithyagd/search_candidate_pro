import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildSearchPlan,
  enrichProfile,
  getLocationAliases,
  getProfileKey,
  getSkillVariants,
  getTitleVariants,
  isLinkedInProfileUrl,
  rankProfiles,
} from './candidateSearch.js'

const salesRequirements = buildSearchPlan({
  jobTitle: 'sales manager',
  skills: ['lead generation'],
  location: 'Bangalore',
  minExperience: 4,
}).requirements

test('structured plan searches city aliases and never forces an exact experience phrase in the main query', () => {
  const { queries } = buildSearchPlan({
    jobTitle: 'sales manager',
    skills: ['lead generation', 'B2B'],
    location: 'Bangalore',
    minExperience: 4,
  })

  assert.ok(queries.length >= 5)
  assert.equal(
    queries[0],
    'site:linkedin.com/in "sales manager" ("bangalore" OR "bengaluru") "lead generation" "B2B"',
  )
  assert.ok(queries.includes(
    'site:linkedin.com/in "sales manager" ("bangalore" OR "bengaluru") ("lead generation" OR "B2B")',
  ))
  assert.ok(!queries[0].includes('years'))
  assert.ok(queries.some((query) => query.includes('"B2B"') && !query.includes('OR "B2B"')))
  assert.equal(new Set(queries).size, queries.length)
})

test('general text plan extracts location and experience', () => {
  const plan = buildSearchPlan({
    generalQuery: 'Senior React developer in Bengaluru with 5 years experience',
  })

  assert.deepEqual(plan.requirements.locationAliases, ['bangalore', 'bengaluru'])
  assert.equal(plan.requirements.minExperience, 5)
  assert.deepEqual(plan.requirements.titleKeywords, ['senior', 'react', 'developer'])
  assert.ok(plan.queries[0].startsWith('site:linkedin.com/in Senior React'))
})

test('unknown locations are searched as typed', () => {
  assert.deepEqual(getLocationAliases('Patna'), ['patna'])
})

test('profile keys collapse country subdomains and query strings', () => {
  assert.equal(
    getProfileKey('https://in.linkedin.com/in/rajesh-kumar-9a5121253?trk=x'),
    getProfileKey('https://www.linkedin.com/in/Rajesh-Kumar-9a5121253/'),
  )
})

test('only real profile URLs are accepted', () => {
  assert.ok(isLinkedInProfileUrl('https://in.linkedin.com/in/harshita-kumar-77922445'))
  assert.ok(!isLinkedInProfileUrl('https://www.linkedin.com/pub/dir/Rajesh/Kumar'))
  assert.ok(!isLinkedInProfileUrl('https://www.linkedin.com/posts/someone_activity-123'))
  assert.ok(!isLinkedInProfileUrl('https://www.linkedin.com/jobs/view/123'))
})

test('enrichment extracts name, company, location and stated experience', () => {
  const profile = enrichProfile({
    title: 'Javed Siddiki - Assistant Sales Manager at SMC Global - LinkedIn',
    snippet: 'Location: Bengaluru · 500+ connections. 6 years experience in lead generation through cold calling.',
    url: 'https://in.linkedin.com/in/javed-siddiki-399960219',
  }, salesRequirements, 2026)

  assert.equal(profile.name, 'Javed Siddiki')
  assert.equal(profile.headline, 'Assistant Sales Manager at SMC Global')
  assert.equal(profile.company, 'SMC Global')
  assert.equal(profile.location, 'Bengaluru')
  assert.equal(profile.experienceYears, 6)
  assert.equal(profile.experienceMatch, 'yes')
  assert.deepEqual(profile.matchedSkills, ['lead generation'])
  assert.equal(profile.score, 100)
})

test('experience is estimated from date ranges when not stated', () => {
  const profile = enrichProfile({
    title: 'Harshita Kumar - Business Head',
    snippet: 'Area Sales Manager . GE Capital. Aug 2013 - May 2015. Bangalore.',
  }, salesRequirements, 2026)

  assert.equal(profile.experienceYears, 13)
  assert.equal(profile.experienceSource, 'estimated')
  assert.equal(profile.experienceMatch, 'yes')
})

test('ranking puts candidates who meet requirements first', () => {
  const ranked = rankProfiles([
    { title: 'Amit Rao - Software Engineer', snippet: 'Patna, Bihar. 1 year' },
    { title: 'Rajesh Kumar - Sales Manager', snippet: 'Sales manager with 6 years experience in lead generation, Bangalore' },
  ], salesRequirements)

  assert.equal(ranked[0].name, 'Rajesh Kumar')
  assert.ok(ranked[0].score > ranked[1].score)
  assert.equal(ranked[1].experienceMatch, 'no')
})

const fullStackSkills = [
  'Python', 'React.js', 'Django', 'JavaScript', 'Flutter',
  'Dart', 'Express.js', 'PostgreSQL', 'Supabase',
]

const fullStackPlan = buildSearchPlan({
  jobTitle: 'full stack developer',
  skills: fullStackSkills,
  location: 'Bangalore',
  minExperience: 0,
})

test('title variants cover spellings Google treats as different words', () => {
  assert.deepEqual(getTitleVariants('full stack developer'), [
    'full stack developer',
    'full-stack developer',
    'fullstack developer',
    'full stack engineer',
    'full-stack engineer',
    'fullstack engineer',
  ])
  assert.deepEqual(getTitleVariants('sales manager'), ['sales manager'])
  assert.deepEqual(getTitleVariants('React Developer'), ['React Developer', 'React engineer'])
})

test('skill variants cover common spellings', () => {
  assert.deepEqual(
    getSkillVariants('React.js'),
    ['react.js', 'reactjs', 'react js', 'react'],
  )
  assert.ok(getSkillVariants('PostgreSQL').includes('postgres'))
  assert.ok(getSkillVariants('React').includes('reactjs'))
  assert.deepEqual(getSkillVariants('lead generation'), ['lead generation'])
})

test('the most specific query (title + every skill + location) runs first', () => {
  const [first] = fullStackPlan.queries

  assert.ok(first.includes('"full-stack developer"'))
  assert.ok(first.includes('"fullstack developer"'))
  assert.ok(first.includes('("bangalore" OR "bengaluru")'))
  for (const skill of ['Python', 'React.js', 'Django', 'JavaScript']) {
    assert.ok(first.includes(`"${skill}"`), `missing ${skill}`)
  }
  assert.ok(!first.includes(' OR "Python"'), 'skills must be required, not optional')
})

test('every query stays inside Google\'s 32-word limit', () => {
  const plan = buildSearchPlan({
    jobTitle: 'senior full stack developer',
    skills: ['machine learning', 'natural language processing', 'computer vision', 'distributed systems', 'data engineering', 'cloud architecture', 'react native'],
    location: 'Bangalore',
    minExperience: 8,
  })

  for (const query of plan.queries) {
    assert.ok(query.split(/\s+/).length <= 32, `too long: ${query}`)
  }
})

test('a Full Stack profile matching every requirement scores 100% (Rekha Patil case)', () => {
  const profile = enrichProfile({
    title: 'Rekha Patil - Aspiring Full Stack Developer | Python | React.js | Django | JavaScript | Flutter | Dart | Express.js | PostgreSQL | Supabase - LinkedIn',
    snippet: 'Greater Bengaluru Area · Aspiring Full Stack Developer | Python | React.js | Django | JavaScript | Flutter | Dart | Express.js | PostgreSQL | Supabase',
    url: 'https://in.linkedin.com/in/rekha-patil-123456',
  }, fullStackPlan.requirements, 2026)

  assert.equal(profile.name, 'Rekha Patil')
  assert.ok(profile.headline.startsWith('Aspiring Full Stack Developer'))
  assert.equal(profile.titleMatch, true)
  assert.equal(profile.locationMatch, true)
  assert.equal(profile.matchedSkills.length, fullStackSkills.length)
  assert.equal(profile.score, 100)
})

test('alternate spellings of title and skills still count as a match', () => {
  const profile = enrichProfile({
    title: 'Asha Rao - Fullstack Engineer | ReactJS | Postgres',
    snippet: 'Bengaluru, Karnataka',
  }, buildSearchPlan({
    jobTitle: 'full stack developer',
    skills: ['React.js', 'PostgreSQL'],
    location: 'Bangalore',
  }).requirements, 2026)

  assert.equal(profile.titleMatch, true)
  assert.deepEqual(profile.matchedSkills, ['React.js', 'PostgreSQL'])
  assert.equal(profile.score, 100)
})

test('an unrelated profile does not outrank a matching one', () => {
  const ranked = rankProfiles([
    { title: 'Ravi Shah - Chartered Accountant', snippet: 'Mumbai' },
    { title: 'Rekha Patil - Aspiring Full Stack Developer | Python | Django', snippet: 'Greater Bengaluru Area' },
  ], fullStackPlan.requirements)

  assert.equal(ranked[0].name, 'Rekha Patil')
  assert.ok(ranked[0].score > 60)
  assert.ok(ranked[1].score < 25)
})
