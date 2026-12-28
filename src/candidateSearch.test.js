import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildCompanyPlan,
  buildSearchPlan,
  getCandidateSource,
  isCandidateProfileUrl,
  enrichProfile,
  getLocationAliases,
  getProfileKey,
  getSkillVariants,
  getTitleVariants,
  isLinkedInCompanyUrl,
  isLinkedInProfileUrl,
  parseEmployeeRange,
  rankCompanies,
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
  assert.ok(queries.some((query) => query.includes('"bangalore"') && !query.includes('bengaluru')))
  assert.ok(queries.some((query) => query.includes('intitle:"sales manager"')))
  assert.equal(new Set(queries).size, queries.length)
})

test('related queries widen a company search only after the exact queries', () => {
  const plan = buildSearchPlan({ generalQuery: 'sales managers from keka' })
  assert.ok(plan.relatedQueries.length >= 10)
  assert.ok(plan.relatedQueries.every((query) => !plan.queries.includes(query)))
  assert.ok(plan.relatedQueries.some((query) => query.includes('"sales manager"') && !query.includes('keka')))
  assert.ok(plan.relatedQueries.some((query) => query.includes('"senior sales manager"')))
})

test('related queries reach far enough for a 1000 profile target, closest first', () => {
  const plan = buildSearchPlan({ generalQuery: 'sales managers from keka' })
  const related = plan.relatedQueries
  assert.ok(related.length >= 80)
  assert.equal(new Set(related.map((query) => query.toLowerCase())).size, related.length)
  const sameTitle = related.indexOf('site:linkedin.com/in "sales manager" "bangalore"')
  const smallerCity = related.indexOf('site:linkedin.com/in "sales manager" "jaipur"')
  const otherRoleCity = related.indexOf('site:linkedin.com/in "account executive" "bangalore"')
  assert.ok(sameTitle >= 0 && smallerCity > sameTitle && otherRoleCity > smallerCity)
})

test('a company search covers every sales title in the team', () => {
  const plan = buildSearchPlan({ generalQuery: 'sales mans from keka' })
  for (const title of ['account executive', 'business development manager', 'inside sales', 'key account manager']) {
    assert.ok(plan.queries.includes(`site:linkedin.com/in "${title}" "keka"`), title)
  }
  assert.ok(plan.queries.includes('site:linkedin.com/in sales "keka"'))

  const [teamMember] = rankProfiles([{
    title: 'Priya N - Account Executive - Keka HR | LinkedIn',
    link: 'https://in.linkedin.com/in/priya-n',
    snippet: 'Account Executive at Keka HR · Experience: Keka',
  }], plan.requirements)
  assert.equal(teamMember.companyMatch, 'current')
  assert.ok(!teamMember.related)
  assert.ok(teamMember.score >= 75)
})

test('related profiles are kept after exact company matches', () => {
  const requirements = buildSearchPlan({ generalQuery: 'sales managers from keka' }).requirements
  const ranked = rankProfiles([
    {
      title: 'Ravi K - Sales Manager - Zoho | LinkedIn',
      link: 'https://in.linkedin.com/in/ravi-k',
      snippet: 'Sales Manager at Zoho · Experience: Zoho',
      related: true,
    },
    {
      title: 'Asha Rao - Sales Manager - Keka HR | LinkedIn',
      link: 'https://in.linkedin.com/in/asha-rao',
      snippet: 'Sales Manager at Keka HR · Experience: Keka',
    },
  ], requirements)
  assert.equal(ranked.length, 2)
  assert.equal(ranked[0].name, 'Asha Rao')
  assert.equal(ranked[1].related, true)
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

test('a general search for a company role drops the requested count and searches that company', () => {
  const plan = buildSearchPlan({ generalQuery: '600 sales managers profiles from keka' })
  assert.equal(plan.requirements.company, 'keka')
  assert.equal(plan.requirements.requestedCount, 600)
  assert.deepEqual(plan.requirements.titleKeywords, ['sales', 'manager'])
  assert.ok(plan.queries.length >= 8)
  assert.ok(plan.queries.every((query) => !/\b600\b/.test(query)))
  assert.ok(plan.queries.some((query) => query.includes('"sales manager"') && query.includes('"keka"')))
  assert.ok(plan.queries.some((query) => query.includes('"sales manager"') && query.includes('"keka"') && query.includes('"hyderabad"')))
  assert.ok(plan.queries.every((query) => !query.includes('senior sales managers')))
})

test('a misspelled role is searched as the intended job title', () => {
  const plan = buildSearchPlan({ generalQuery: 'sales mans from keka' })
  assert.equal(plan.requirements.company, 'keka')
  assert.deepEqual(plan.requirements.titleKeywords, ['sales', 'manager'])
  assert.ok(plan.queries.some((query) => query.includes('"sales manager"') && query.includes('"keka"')))
  assert.ok(plan.queries.every((query) => !/\bmans\b/.test(query)))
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

test('alternate titles, must-include and exclude keywords shape every query', () => {
  const { queries, requirements } = buildSearchPlan({
    jobTitle: 'VP Sales',
    extraTitles: ['Head of Sales', 'vp sales'],
    location: 'Bangalore',
    mustInclude: ['SaaS', 'B2B'],
    excludeKeywords: ['recruiter', 'intern'],
  })

  assert.deepEqual(requirements.mustInclude, ['SaaS', 'B2B'])
  assert.deepEqual(requirements.excludeKeywords, ['recruiter', 'intern'])
  assert.ok(queries.length > 0)

  for (const query of queries) {
    assert.match(query, /"SaaS"/)
    assert.match(query, /"B2B"/)
    assert.match(query, /-"recruiter"/)
    assert.match(query, /-"intern"/)
  }

  assert.match(queries[0], /"VP Sales" OR "Head of Sales"/)
})

test('profiles with an excluded keyword are dropped and must-include keywords raise the score', () => {
  const requirements = buildSearchPlan({
    jobTitle: 'VP Sales',
    extraTitles: ['Head of Sales'],
    location: 'Bangalore',
    mustInclude: ['SaaS'],
    excludeKeywords: ['recruiter'],
  }).requirements

  const ranked = rankProfiles([
    { title: 'Asha Rao - Head of Sales - LinkedIn', snippet: 'Bangalore. B2B SaaS growth leader.', url: 'https://in.linkedin.com/in/asha' },
    { title: 'Ravi K - VP Sales - LinkedIn', snippet: 'Bangalore. Enterprise sales.', url: 'https://in.linkedin.com/in/ravi' },
    { title: 'Neha S - VP Sales Recruiter - LinkedIn', snippet: 'Bangalore. SaaS hiring.', url: 'https://in.linkedin.com/in/neha' },
  ], requirements)

  assert.deepEqual(ranked.map((profile) => profile.name), ['Asha Rao', 'Ravi K'])
  assert.deepEqual(ranked[0].matchedKeywords, ['SaaS'])
  assert.ok(ranked[0].score > ranked[1].score)
})

test('company plan builds linkedin company queries with type, city aliases, size and keywords', () => {
  const { queries, requirements } = buildCompanyPlan({
    companyType: 'SaaS',
    location: 'Bangalore',
    employeeSize: '51-200',
    mustInclude: ['B2B'],
  })

  assert.equal(
    queries[0],
    'site:linkedin.com/company "SaaS" ("bangalore" OR "bengaluru") "51-200 employees" "B2B"',
  )
  assert.ok(queries.every((query) => query.startsWith('site:linkedin.com/company')))
  assert.equal(requirements.employeeSize, '51-200')

  const general = buildCompanyPlan({ generalQuery: 'fintech startups in Mumbai' })
  assert.match(general.queries[0], /^site:linkedin\.com\/company fintech startups in Mumbai/)
  assert.ok(general.requirements.locationAliases.includes('mumbai'))
})

test('company URLs, employee ranges and ranking', () => {
  assert.ok(isLinkedInCompanyUrl('https://in.linkedin.com/company/acme-saas'))
  assert.ok(!isLinkedInCompanyUrl('https://in.linkedin.com/in/someone'))
  assert.equal(getProfileKey('https://www.linkedin.com/company/Acme-SaaS/about/'), 'company/acme-saas')
  assert.deepEqual(parseEmployeeRange('501-1,000'), { min: 501, max: 1000 })
  assert.deepEqual(parseEmployeeRange('10,001+'), { min: 10001, max: Infinity })

  const { requirements } = buildCompanyPlan({
    companyType: 'SaaS',
    location: 'Bangalore',
    employeeSize: '51-200',
    mustInclude: ['B2B'],
  })

  const ranked = rankCompanies([
    { title: 'BigCorp | LinkedIn', snippet: 'BigCorp | 1M followers on LinkedIn. Enterprise software | Mumbai. 10,001+ employees', url: 'https://www.linkedin.com/company/bigcorp' },
    { title: 'Acme Cloud | LinkedIn', snippet: 'Acme Cloud | 4,200 followers on LinkedIn. B2B SaaS platform | Bengaluru, Karnataka. 51-200 employees', url: 'https://www.linkedin.com/company/acme-cloud' },
  ], requirements)

  assert.equal(ranked[0].name, 'Acme Cloud')
  assert.equal(ranked[0].score, 100)
  assert.equal(ranked[0].sizeMatch, 'yes')
  assert.equal(ranked[0].employeeText, '51-200')
  assert.equal(ranked[0].followers, '4,200')
  assert.equal(ranked[1].sizeMatch, 'no')
  assert.ok(ranked[1].score < 50)
})


test('company filter adds the company to every query and keeps queries within the word limit', () => {
  const plan = buildSearchPlan({
    jobTitle: 'sales manager',
    skills: ['lead generation', 'crm'],
    location: 'Bangalore',
    company: 'Infosys Ltd',
    companyScope: 'current',
  })

  assert.equal(plan.requirements.company, 'Infosys')
  assert.equal(plan.requirements.companyScope, 'current')
  assert.ok(plan.queries.every((query) => query.includes('"Infosys"') || query.includes('"at Infosys"') || query.includes('Infosys')))
  assert.ok(plan.queries.some((query) => query.includes('"Infosys"') && !query.includes('bangalore')))
  assert.ok(plan.queries.every((query) => query.split(/\s+/).length <= 32))
})

test('without a company the plan has no company filter', () => {
  const plan = buildSearchPlan({ jobTitle: 'sales manager', location: 'Bangalore' })
  assert.equal(plan.requirements.company, '')
  assert.ok(plan.queries.every((query) => !query.includes('Infosys')))
})

test('current company filter keeps only people working there now', () => {
  const requirements = buildSearchPlan({
    jobTitle: 'sales manager',
    location: 'Bangalore',
    company: 'Infosys',
    companyScope: 'current',
  }).requirements

  const profiles = [
    {
      title: 'Asha Rao - Sales Manager - Infosys | LinkedIn',
      snippet: 'Experience: Infosys · Location: Bangalore · 500+ connections',
      link: 'https://in.linkedin.com/in/asha-rao',
    },
    {
      title: 'Ravi K - Sales Manager - Wipro | LinkedIn',
      snippet: 'Experience: Wipro · Location: Bangalore. Ex-Infosys.',
      link: 'https://in.linkedin.com/in/ravi-k',
    },
    {
      title: 'Meena S - Sales Manager - Acme | LinkedIn',
      snippet: 'Experience: Acme · Location: Bangalore',
      link: 'https://in.linkedin.com/in/meena-s',
    },
  ]

  const ranked = rankProfiles(profiles, requirements)
  assert.equal(ranked[0].name, 'Asha Rao')
  assert.equal(ranked[0].companyMatch, 'current')
  assert.ok(!ranked[0].related)
  assert.deepEqual(ranked.slice(1).map((profile) => profile.related), [true, true])

  const snippetOnly = rankProfiles([
    {
      title: 'Kiran P - Sales Manager | LinkedIn',
      snippet: 'Sales Manager at Infosys · Location: Bangalore',
      link: 'https://in.linkedin.com/in/kiran-p',
    },
    {
      title: 'Neha R - Sales Manager | LinkedIn',
      snippet: 'Location: Bangalore',
      link: 'https://in.linkedin.com/in/neha-r',
    },
  ], requirements)
  assert.deepEqual(snippetOnly.map((profile) => profile.name), ['Kiran P', 'Neha R'])
  assert.equal(snippetOnly[0].companyMatch, 'current')

  const portalWithoutEmployer = rankProfiles([
    {
      title: 'niits - Sales Manager - LeetCode',
      snippet: 'LeetCode solution author',
      url: 'https://leetcode.com/u/niits/',
    },
  ], requirements)
  assert.equal(portalWithoutEmployer.length, 1)
})

test('previous company filter keeps only people who used to work there', () => {
  const requirements = buildSearchPlan({
    jobTitle: 'sales manager',
    location: 'Bangalore',
    company: 'Infosys',
    companyScope: 'previous',
  }).requirements

  const profiles = [
    {
      title: 'Asha Rao - Sales Manager - Infosys | LinkedIn',
      snippet: 'Experience: Infosys · Location: Bangalore',
      link: 'https://in.linkedin.com/in/asha-rao',
    },
    {
      title: 'Ravi K - Sales Manager - Wipro | LinkedIn',
      snippet: 'Experience: Wipro · Location: Bangalore. Previously at Infosys.',
      link: 'https://in.linkedin.com/in/ravi-k',
    },
  ]

  const ranked = rankProfiles(profiles, requirements)
  assert.deepEqual(ranked.map((profile) => profile.name), ['Ravi K', 'Asha Rao'])
  assert.equal(ranked[0].companyMatch, 'previous')
  assert.ok(!ranked[0].related)
  assert.equal(ranked[1].related, true)
})

test('searching without a company returns everyone', () => {
  const requirements = buildSearchPlan({ jobTitle: 'sales manager', location: 'Bangalore' }).requirements
  const profiles = [
    { title: 'A B - Sales Manager - Infosys | LinkedIn', snippet: 'Location: Bangalore', link: 'https://in.linkedin.com/in/a-b' },
    { title: 'C D - Sales Manager - Wipro | LinkedIn', snippet: 'Location: Bangalore', link: 'https://in.linkedin.com/in/c-d' },
  ]
  assert.equal(rankProfiles(profiles, requirements).length, 2)
})
test('candidate plans include other job portals and can leave LinkedIn out', () => {
  const plan = buildSearchPlan({ jobTitle: 'sales manager', location: 'Bangalore' })
  const portals = plan.portalQueries.map((item) => item.source)
  assert.ok(portals.includes('naukri'))
  assert.ok(portals.includes('github'))
  assert.ok(plan.portalQueries.every((item) => item.query.startsWith('site:')))
  assert.ok(plan.queries.every((query) => query.startsWith('site:linkedin.com/in')))

  const withoutLinkedin = buildSearchPlan({
    jobTitle: 'sales manager',
    location: 'Bangalore',
    sources: ['naukri', 'github'],
  })
  assert.deepEqual(withoutLinkedin.queries, [])
  assert.deepEqual(withoutLinkedin.portalQueries.map((item) => item.source), ['naukri', 'github'])
})

test('candidate profile URLs from job portals are recognised and job listings are not', () => {
  assert.equal(getCandidateSource('https://www.naukri.com/code360/profile/gautamAgrawal')?.id, 'naukri')
  assert.equal(getCandidateSource('https://www.indeed.com/r/afd4da1fb0624463')?.id, 'indeed')
  assert.equal(getCandidateSource('https://github.com/octocat')?.id, 'github')
  assert.equal(getCandidateSource('https://stackoverflow.com/users/1/someone')?.id, 'stackoverflow')
  assert.equal(getCandidateSource('https://leetcode.com/u/manoj461401/')?.id, 'leetcode')
  assert.ok(!isCandidateProfileUrl('https://www.naukri.com/software-engineer-jobs'))
  assert.ok(!isCandidateProfileUrl('https://github.com/facebook/react'))
  assert.ok(!isCandidateProfileUrl('https://www.indeed.com/viewjob?jk=123'))
})