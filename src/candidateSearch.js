const PROFILE_SITE = 'site:linkedin.com/in'

const GITHUB_RESERVED = new Set([
  'about', 'apps', 'blog', 'collections', 'enterprise', 'events', 'explore', 'features',
  'login', 'marketplace', 'orgs', 'pricing', 'search', 'settings', 'sponsors', 'topics', 'trending',
])
const SINGLE_SEGMENT_RESERVED = new Set([
  'about', 'account', 'accounts', 'api', 'blog', 'careers', 'company', 'contact', 'docs',
  'explore', 'help', 'hire', 'jobs', 'login', 'pricing', 'search', 'signup', 'support', 'users',
])

function singleSegmentProfile(path, reserved = SINGLE_SEGMENT_RESERVED) {
  const match = path.match(/^\/([^/]+)\/?$/)
  return Boolean(match && !reserved.has(match[1].toLowerCase()))
}

/** Public candidate-profile sources. LinkedIn stays on the existing Google CSE. */
export const CANDIDATE_SOURCES = [
  {
    id: 'linkedin',
    label: 'LinkedIn',
    site: 'site:linkedin.com/in',
    hosts: /(^|\.)linkedin\.com$/i,
    isProfile: (url) => isLinkedInProfileUrl(url),
  },
  {
    id: 'naukri',
    label: 'Naukri',
    site: 'site:naukri.com/code360/profile',
    hosts: /(^|\.)naukri\.com$/i,
    isProfile: (parsed) => (/^\/code360\/profile\/[^/]+\/?$/i.test(parsed.pathname)
      && !/^\/code360\/profile\/(edit|leaderboard)\/?$/i.test(parsed.pathname))
      || /^\/(profiles?|resume)\/[^/]+/i.test(parsed.pathname) && !/sample|builder|faq/i.test(parsed.pathname),
  },
  {
    id: 'indeed',
    label: 'Indeed',
    site: 'site:indeed.com/r',
    hosts: /(^|\.)indeed\.com$/i,
    isProfile: (parsed) => /^\/r\/[a-z0-9]+\/?$/i.test(parsed.pathname),
  },
  {
    id: 'github',
    label: 'GitHub',
    site: 'site:github.com',
    hosts: /(^|\.)github\.com$/i,
    isProfile: (parsed) => /^(www\.)?github\.com$/i.test(parsed.hostname)
      && singleSegmentProfile(parsed.pathname, GITHUB_RESERVED),
  },
  {
    id: 'stackoverflow',
    label: 'Stack Overflow',
    site: 'site:stackoverflow.com/users',
    hosts: /(^|\.)stackoverflow\.com$/i,
    isProfile: (parsed) => /^\/users\/\d+(\/[^/]+)?\/?$/i.test(parsed.pathname),
  },
  {
    id: 'leetcode',
    label: 'LeetCode',
    site: 'site:leetcode.com/u',
    hosts: /(^|\.)leetcode\.com$/i,
    isProfile: (parsed) => /^\/u\/[^/]+\/?$/i.test(parsed.pathname)
      && !/^\/u\/(login|users)\/?$/i.test(parsed.pathname),
  },
  {
    id: 'codechef',
    label: 'CodeChef',
    site: 'site:codechef.com/users',
    hosts: /(^|\.)codechef\.com$/i,
    isProfile: (parsed) => /^\/users\/[^/]+\/?$/i.test(parsed.pathname),
  },
  {
    id: 'geeksforgeeks',
    label: 'GeeksforGeeks',
    site: 'site:geeksforgeeks.org/user',
    hosts: /(^|\.)geeksforgeeks\.org$/i,
    isProfile: (parsed) => /^\/user\/[^/]+\/?$/i.test(parsed.pathname),
  },
  {
    id: 'upwork',
    label: 'Upwork',
    site: 'site:upwork.com/freelancers',
    hosts: /(^|\.)upwork\.com$/i,
    isProfile: (parsed) => /^\/freelancers\/[^/]+\/?$/i.test(parsed.pathname),
  },
  {
    id: 'cutshort',
    label: 'Cutshort',
    site: 'site:cutshort.io/profile',
    hosts: /(^|\.)cutshort\.io$/i,
    isProfile: (parsed) => /^\/profile\/view\/[^/]+\/[^/]+\/?$/i.test(parsed.pathname),
  },
  {
    id: 'wellfound',
    label: 'Wellfound',
    site: 'site:wellfound.com/u',
    hosts: /(^|\.)(wellfound\.com|angel\.co)$/i,
    isProfile: (parsed) => /^\/u\/[^/]+\/?$/i.test(parsed.pathname)
      && !/^\/u\/login/i.test(parsed.pathname),
  },
  {
    id: 'behance',
    label: 'Behance',
    site: 'site:behance.net',
    hosts: /(^|\.)behance\.net$/i,
    isProfile: (parsed) => singleSegmentProfile(parsed.pathname),
  },
  {
    id: 'kaggle',
    label: 'Kaggle',
    site: 'site:kaggle.com',
    hosts: /(^|\.)kaggle\.com$/i,
    isProfile: (parsed) => singleSegmentProfile(parsed.pathname, new Set([
      ...SINGLE_SEGMENT_RESERVED, 'datasets', 'code', 'competitions', 'models', 'work',
    ])),
  },
  {
    id: 'shine',
    label: 'Shine',
    site: 'site:shine.com',
    hosts: /(^|\.)shine\.com$/i,
    isProfile: (parsed) => /^\/(profile|profiles|resume)\/[^/]+/i.test(parsed.pathname)
      && !/sample|builder|score/i.test(parsed.pathname),
  },
  {
    id: 'foundit',
    label: 'Foundit',
    site: 'site:foundit.in',
    hosts: /(^|\.)(foundit\.in|monsterindia\.com)$/i,
    isProfile: (parsed) => /^\/(profile|profiles|resume)\/[^/]+/i.test(parsed.pathname)
      && !/\/(join|login)\/?$/i.test(parsed.pathname),
  },
  {
    id: 'dribbble',
    label: 'Dribbble',
    site: 'site:dribbble.com',
    hosts: /(^|\.)dribbble\.com$/i,
    isProfile: (parsed) => singleSegmentProfile(parsed.pathname, new Set([
      ...SINGLE_SEGMENT_RESERVED, 'en', 'shots', 'designers',
    ])),
  },
  {
    id: 'devto',
    label: 'DEV Community',
    site: 'site:dev.to',
    hosts: /(^|\.)dev\.to$/i,
    isProfile: (parsed) => singleSegmentProfile(parsed.pathname, new Set([
      ...SINGLE_SEGMENT_RESERVED, 't', 'enter', 'feed', 'podcasts', 'videos', 'tags', 'top', 'latest',
    ])),
  },
  {
    id: 'medium',
    label: 'Medium',
    site: 'site:medium.com/@',
    hosts: /(^|\.)medium\.com$/i,
    isProfile: (parsed) => /^\/@[^/]+\/?$/i.test(parsed.pathname),
  },
  {
    id: 'codeforces',
    label: 'Codeforces',
    site: 'site:codeforces.com/profile',
    hosts: /(^|\.)codeforces\.com$/i,
    isProfile: (parsed) => /^\/profile\/[^/]+\/?$/i.test(parsed.pathname),
  },
  {
    id: 'huggingface',
    label: 'Hugging Face',
    site: 'site:huggingface.co',
    hosts: /(^|\.)huggingface\.co$/i,
    isProfile: (parsed) => singleSegmentProfile(parsed.pathname, new Set([
      ...SINGLE_SEGMENT_RESERVED, 'models', 'datasets', 'spaces', 'papers', 'chat', 'learn', 'posts',
    ])),
  },
]

export const DEFAULT_CANDIDATE_SOURCES = CANDIDATE_SOURCES.map((source) => source.id)

export function normalizeCandidateSources(sources) {
  if (!Array.isArray(sources)) return [...DEFAULT_CANDIDATE_SOURCES]
  const known = new Set(DEFAULT_CANDIDATE_SOURCES)
  const selected = [...new Set(sources.filter((id) => known.has(id)))]
  return selected.length > 0 ? selected : [...DEFAULT_CANDIDATE_SOURCES]
}

function parseProfileUrl(url) {
  try {
    const parsed = new URL(String(url ?? ''))
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed
  } catch {
    return null
  }
}

export function getCandidateSource(url) {
  const parsed = parseProfileUrl(url)
  if (!parsed) return null
  for (const source of CANDIDATE_SOURCES) {
    if (!source.hosts.test(parsed.hostname)) continue
    const ok = source.id === 'linkedin' ? source.isProfile(parsed.href) : source.isProfile(parsed)
    if (ok) return source
  }
  return null
}

export function isCandidateProfileUrl(url) {
  return Boolean(getCandidateSource(url))
}

const MAX_SKILL_QUERIES = 4
const MAX_REASONABLE_YEARS = 45

const LOCATION_ALIAS_GROUPS = [
  ['bangalore', 'bengaluru'],
  ['mumbai', 'bombay', 'navi mumbai', 'thane'],
  ['delhi', 'new delhi', 'delhi ncr', 'ncr'],
  ['gurgaon', 'gurugram'],
  ['noida', 'greater noida'],
  ['chennai', 'madras'],
  ['kolkata', 'calcutta'],
  ['hyderabad', 'secunderabad'],
  ['pune'],
  ['ahmedabad'],
  ['kochi', 'cochin', 'ernakulam'],
  ['trivandrum', 'thiruvananthapuram'],
  ['mysore', 'mysuru'],
  ['mangalore', 'mangaluru'],
  ['visakhapatnam', 'vizag'],
  ['coimbatore'],
  ['jaipur'],
  ['chandigarh', 'mohali'],
  ['indore'],
  ['san francisco', 'bay area'],
  ['new york', 'nyc'],
  ['london'],
  ['dubai'],
  ['singapore'],
]

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'any', 'at', 'based', 'by', 'candidate', 'candidates',
  'exp', 'experience', 'experienced', 'find', 'for', 'from', 'having', 'in',
  'looking', 'minimum', 'min', 'of', 'on', 'or', 'plus', 'profile', 'profiles',
  'the', 'to', 'who', 'with', 'year', 'years', 'yr', 'yrs',
])

function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function quote(value) {
  return `"${normalizeText(value).replaceAll('"', '')}"`
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function containsTerm(haystack, term) {
  const normalizedTerm = normalizeText(term).toLowerCase()
  if (!normalizedTerm) return false
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(normalizedTerm)}($|[^a-z0-9])`, 'i')
    .test(haystack)
}

function uniqueValues(values) {
  const seen = new Set()
  return values.filter((value) => {
    const key = value.toLowerCase()
    if (!value || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function getLocationAliases(location) {
  const normalized = normalizeText(location).toLowerCase()
  if (!normalized) return []

  const group = LOCATION_ALIAS_GROUPS.find((aliases) =>
    aliases.includes(normalized),
  )

  return group ? [...group] : [normalized]
}

function findLocationInText(text) {
  const lower = text.toLowerCase()
  for (const aliases of LOCATION_ALIAS_GROUPS) {
    const alias = aliases.find((candidate) => containsTerm(lower, candidate))
    if (alias) return alias
  }
  return ''
}

function buildLocationClause(aliases) {
  if (aliases.length === 0) return ''
  return aliases.length === 1
    ? quote(aliases[0])
    : `(${aliases.map(quote).join(' OR ')})`
}

function getKeywords(text) {
  return uniqueValues(
    normalizeText(text)
      .toLowerCase()
      .split(/[^a-z0-9+#.]+/)
      .map((word) => word.replace(/^\.+|\.+$/g, ''))
      .filter((word) => word.length > 1 && !STOP_WORDS.has(word) && !/^\d+$/.test(word)),
  )
}

function joinQuery(parts) {
  return parts.filter(Boolean).join(' ')
}

const SPELLING_GROUPS = [
  [/full[\s-]?stack/i, ['full stack', 'full-stack', 'fullstack']],
  [/front[\s-]?end/i, ['front end', 'front-end', 'frontend']],
  [/back[\s-]?end/i, ['back end', 'back-end', 'backend']],
  [/dev[\s-]?ops/i, ['devops', 'dev ops']],
]

const ROLE_SWAPS = [
  ['developer', 'engineer'],
  ['engineer', 'developer'],
]

const MAX_TITLE_VARIANTS = 8
const MAX_TITLE_CLAUSE_WORDS = 20
const MAX_QUERY_KEYWORDS = 3
const MAX_AND_SKILLS = 6
const MAX_TITLE_AND_SKILLS_SHORT = 3

/**
 * Different spellings of the same job title that Google treats as different
 * words (e.g. "full stack" vs "fullstack", "developer" vs "engineer").
 * The title exactly as typed is always first.
 */
export function getTitleVariants(title) {
  const original = normalizeText(title)
  let variants = [original]

  for (const [pattern, spellings] of SPELLING_GROUPS) {
    variants = variants.flatMap((variant) =>
      pattern.test(variant)
        ? [variant, ...spellings.map((spelling) => variant.replace(pattern, spelling))]
        : [variant],
    )
  }

  variants = uniqueValues(variants.filter(Boolean))

  // Role swaps go last so they never crowd out the spelling variants.
  const swapped = []
  for (const [from, to] of ROLE_SWAPS) {
    const pattern = new RegExp(`\\b${from}\\b`, 'i')
    for (const variant of variants) {
      if (pattern.test(variant)) swapped.push(variant.replace(pattern, to))
    }
  }

  return uniqueValues([...variants, ...swapped]).slice(0, MAX_TITLE_VARIANTS)
}

/**
 * Variants for several titles (primary first), interleaved so every title keeps
 * its exact spelling before any title's alternate spellings are added.
 */
export function getAllTitleVariants(titles) {
  const perTitle = titles.map(getTitleVariants)
  const merged = []
  const longest = Math.max(0, ...perTitle.map((variants) => variants.length))

  for (let index = 0; index < longest; index += 1) {
    for (const variants of perTitle) {
      if (variants[index]) merged.push(variants[index])
    }
  }

  return uniqueValues(merged).slice(0, MAX_TITLE_VARIANTS + titles.length)
}

/** Trims, de-duplicates and drops empty entries from a list of user keywords. */
export function cleanTermList(values) {
  return uniqueValues((values ?? []).map(normalizeText).filter(Boolean))
}

/** Google clauses for must-include keywords ("term") and excluded keywords (-"term"). */
function buildKeywordClauses(mustInclude, excludeKeywords) {
  return [
    ...mustInclude.slice(0, MAX_QUERY_KEYWORDS).map(quote),
    ...excludeKeywords.slice(0, MAX_QUERY_KEYWORDS).map((term) => `-${quote(term)}`),
  ]
}

const COMPANY_SUFFIX = /\b(?:pvt\.?|private|ltd\.?|limited|inc\.?|incorporated|llc|llp|corp\.?|corporation)\b\.?/gi

/** Company name as typed, without legal suffixes ("Infosys Ltd" -> "Infosys"). */
export function normalizeCompanyName(value) {
  const cleaned = normalizeText(value)
    .replace(COMPANY_SUFFIX, ' ')
    .replace(/[,.]+\s*$/g, '')
  return normalizeText(cleaned) || normalizeText(value)
}

/** Google clause for the company filter. */
function buildCompanyClauses(company) {
  return company ? [quote(company)] : []
}

// Titles people in the same team use on their profiles. A company search for one
// title also searches these, because most of a team does not share one exact title.
const ROLE_FAMILIES = [
  {
    pattern: /\b(sales|business development|account executive|bdr|sdr|inside sales)\b/i,
    keyword: 'sales',
    titles: [
      'sales manager', 'senior sales manager', 'sales executive', 'account executive', 'senior account executive',
      'business development manager', 'business development executive', 'inside sales', 'key account manager',
      'regional sales manager', 'area sales manager', 'enterprise sales', 'sales development representative',
      'account manager', 'sales lead', 'head of sales', 'sales director', 'sales team lead',
    ],
  },
  {
    pattern: /\b(hr|human resources|recruiter|talent acquisition|people operations)\b/i,
    keyword: 'hr',
    titles: [
      'hr manager', 'hr business partner', 'hr executive', 'hr generalist', 'talent acquisition', 'recruiter',
      'senior recruiter', 'people operations', 'head of hr',
    ],
  },
  {
    pattern: /\b(marketing|growth|brand|seo|content)\b/i,
    keyword: 'marketing',
    titles: [
      'marketing manager', 'digital marketing', 'product marketing', 'growth marketing', 'content marketing',
      'brand manager', 'performance marketing', 'seo specialist', 'head of marketing',
    ],
  },
  {
    pattern: /\b(customer success|implementation|onboarding|support)\b/i,
    keyword: 'customer success',
    titles: [
      'customer success manager', 'customer success', 'implementation consultant', 'implementation manager',
      'onboarding specialist', 'support engineer', 'customer support',
    ],
  },
  {
    pattern: /\b(product manager|product owner|product lead)\b/i,
    keyword: 'product',
    titles: ['product manager', 'senior product manager', 'associate product manager', 'product owner', 'product lead'],
  },
  {
    pattern: /\b(designer|ui|ux|design)\b/i,
    keyword: 'design',
    titles: ['product designer', 'ui designer', 'ux designer', 'ui/ux designer', 'visual designer', 'design lead'],
  },
  {
    pattern: /\b(developer|engineer|sde|programmer|architect)\b/i,
    keyword: 'engineer',
    titles: [
      'software engineer', 'senior software engineer', 'software developer', 'sde', 'backend developer',
      'frontend developer', 'full stack developer', 'engineering manager', 'tech lead', 'qa engineer',
    ],
  },
]

export function getRoleFamily(title) {
  const family = ROLE_FAMILIES.find((group) => group.pattern.test(String(title ?? '')))
  return family ?? { keyword: '', titles: [] }
}

/** Company searches for every title in the same team, plus the team keyword on its own. */
function companyTeamQueries(title, company, locationClause, extra) {
  if (!company || !title) return []
  const family = getRoleFamily(title)
  const lowerTitle = title.toLowerCase()
  return [
    ...family.titles
      .filter((familyTitle) => familyTitle !== lowerTitle)
      .map((familyTitle) => joinQuery([PROFILE_SITE, quote(familyTitle), locationClause, ...extra])),
    family.keyword ? joinQuery([PROFILE_SITE, family.keyword, locationClause, ...extra]) : '',
  ]
}

const MAX_QUERY_WORDS = 30

function wordCount(query) {
  return query.split(/\s+/).filter(Boolean).length
}

/** Joins the parts and an OR-group of skills, dropping trailing skills until the query fits. */
function buildOrQuery(parts, skillTerms) {
  const terms = [...skillTerms]
  const render = () => joinQuery([
    ...parts,
    terms.length > 1 ? `(${terms.join(' OR ')})` : terms[0],
  ])

  let query = render()
  while (terms.length > 1 && wordCount(query) > MAX_QUERY_WORDS) {
    terms.pop()
    query = render()
  }

  return query
}

/** Joins the parts and the AND-ed skills, dropping trailing skills until the query fits Google's word limit. */
function buildAndQuery(parts, skillTerms) {
  const terms = [...skillTerms]
  let query = joinQuery([...parts, ...terms])
  while (terms.length > 1 && wordCount(query) > MAX_QUERY_WORDS) {
    terms.pop()
    query = joinQuery([...parts, ...terms])
  }
  return query
}

const BARE_FRAMEWORKS = new Set(['react', 'vue', 'node', 'express', 'next', 'nuxt', 'nest'])
const SKILL_ALIASES = {
  postgresql: ['postgres'],
  postgres: ['postgresql'],
  javascript: ['js'],
  typescript: ['ts'],
  'c#': ['csharp'],
  golang: ['go'],
  kubernetes: ['k8s'],
}

/** Ways a skill is commonly written on a profile ("react.js" -> reactjs, react...). */
export function getSkillVariants(skill) {
  const base = normalizeText(skill).toLowerCase()
  if (!base) return []

  const variants = [base]
  const jsMatch = base.match(/^(.{2,}?)(?:\.|\s)?js$/)

  if (jsMatch) {
    variants.push(`${jsMatch[1]}.js`, `${jsMatch[1]}js`, `${jsMatch[1]} js`, jsMatch[1])
  } else if (BARE_FRAMEWORKS.has(base)) {
    variants.push(`${base}.js`, `${base}js`)
  }

  variants.push(...(SKILL_ALIASES[base] ?? []))
  return uniqueValues(variants)
}

/** OR-group of title variants, trimmed so the whole query stays inside Google's word limit. */
function buildTitleClause(variants) {
  const kept = [...variants]
  const render = () => (kept.length > 1
    ? `(${kept.map(quote).join(' OR ')})`
    : quote(kept[0]))

  while (kept.length > 1 && wordCount(render()) > MAX_TITLE_CLAUSE_WORDS) {
    kept.pop()
  }

  return render()
}

function buildStructuredPlan({
  jobTitle,
  extraTitles,
  skills,
  location,
  minExperience,
  mustInclude,
  excludeKeywords,
  company,
  companyScope,
}) {
  const locationAliases = getLocationAliases(location)
  const locationClause = buildLocationClause(locationAliases)
  const titles = uniqueValues([jobTitle, ...extraTitles])
  const titleVariants = getAllTitleVariants(titles)
  const titleClause = buildTitleClause(titleVariants)
  const andSkills = (count) => skills.slice(0, count).map(quote)
  const extra = [
    ...buildCompanyClauses(company),
    ...buildKeywordClauses(mustInclude, excludeKeywords),
  ]

  // Most specific searches first: a profile that mentions every requested
  // skill should surface before the broad searches fill the result cap.
  const queries = [
    // Current-employer searches first try the "<title> at <company>" headline form.
    company && companyScope === 'current'
      ? joinQuery([PROFILE_SITE, titleClause, quote(`at ${company}`), locationClause])
      : '',
    skills.length > 1
      ? buildAndQuery(
          [PROFILE_SITE, titleClause, locationClause, ...extra],
          andSkills(MAX_AND_SKILLS),
        )
      : '',
    skills.length > MAX_TITLE_AND_SKILLS_SHORT
      ? buildAndQuery(
          [PROFILE_SITE, titleClause, locationClause, ...extra],
          andSkills(MAX_TITLE_AND_SKILLS_SHORT),
        )
      : '',
    skills.length > 0
      ? buildOrQuery(
          [PROFILE_SITE, titleClause, locationClause, ...extra],
          skills.map(quote),
        )
      : '',
    skills.length > 1
      ? buildAndQuery(
          [PROFILE_SITE, locationClause, ...extra],
          andSkills(MAX_SKILL_QUERIES),
        )
      : '',
    minExperience > 0
      ? joinQuery([
          PROFILE_SITE,
          titleClause,
          locationClause,
          ...extra,
          `("${minExperience}+ years" OR "${minExperience} years")`,
        ])
      : '',
    joinQuery([PROFILE_SITE, titleClause, locationClause, ...extra]),
    // Company searches also look without the city, and with the title unquoted,
    // so a matching employee is not missed when the public snippet omits one detail.
    company
      ? joinQuery([PROFILE_SITE, titleClause, ...extra])
      : '',
    ...companyTeamQueries(jobTitle, company, locationClause, extra),
    company
      ? joinQuery([PROFILE_SITE, jobTitle, locationAliases[0], quote(company)])
      : '',
    company
      ? joinQuery([PROFILE_SITE, jobTitle, quote(company)])
      : '',
    ...skills.slice(0, MAX_SKILL_QUERIES).map((skill) =>
      joinQuery([PROFILE_SITE, titleClause, quote(skill), locationClause, ...extra]),
    ),
    ...titles.map((title) =>
      /^senior\b/i.test(title)
        ? ''
        : joinQuery([PROFILE_SITE, quote(`senior ${title}`), locationClause, ...extra]),
    ).slice(0, 2),
    joinQuery([PROFILE_SITE, jobTitle, locationAliases[0], ...extra]),
    // Each spelling and city alias gets its own result window, because Google
    // returns at most about 100 profiles for one query.
    ...broadProfileQueries({
      title: jobTitle,
      titleVariants,
      titleClause,
      locationAliases,
      extra,
    }),
  ]

  return {
    queries: uniqueValues(queries.filter(Boolean)),
    requirements: {
      title: jobTitle,
      titleVariants,
      titleKeywords: getKeywords(jobTitle),
      titleKeywordGroups: titles.map(getKeywords),
      locationAliases,
      skills,
      minExperience,
      mustInclude,
      excludeKeywords,
      company,
      companyScope: company ? companyScope : '',
    },
  }
}

const TITLE_TYPOS = {
  mans: 'managers',
  manger: 'manager',
  mangers: 'managers',
  maneger: 'manager',
  manageer: 'manager',
  developr: 'developer',
  develper: 'developer',
  devloper: 'developer',
  enginer: 'engineer',
  engeneer: 'engineer',
}

function correctSearchTypos(text) {
  return normalizeText(text).replace(/\b[a-z]+\b/gi, (word) => TITLE_TYPOS[word.toLowerCase()] || word)
}

function singularizeTitle(title) {
  return normalizeText(title).replace(
    /\b(managers|developers|engineers|executives|designers|analysts|recruiters|consultants|architects|specialists|directors|officers)\b/gi,
    (word) => word.slice(0, -1),
  )
}

function parseGeneralRequest(generalQuery) {
  const requestedMatch = generalQuery.match(/\b(\d{2,4})\b(?!\s*\+?\s*(?:years?|yrs?))/i)
  const requestedCount = requestedMatch ? Number(requestedMatch[1]) : 0
  const companyMatch = generalQuery.match(/\b(?:from|at)\s+([a-z0-9][a-z0-9 .&-]{1,60})$/i)
  const company = companyMatch ? normalizeCompanyName(companyMatch[1]) : ''
  const cleaned = generalQuery
    .replace(/\b\d{2,4}\b(?!\s*\+?\s*(?:years?|yrs?))/g, ' ')
    .replace(/\b(?:profiles?|candidates?|people|results?)\b/gi, ' ')
    .replace(/\b(?:from|at)\s+[a-z0-9][a-z0-9 .&-]{1,60}$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { requestedCount, company, cleaned: cleaned || generalQuery }
}

function broadProfileQueries({ title, titleVariants, titleClause, locationAliases, extra }) {
  const locationClause = buildLocationClause(locationAliases)
  const variants = uniqueValues([title, ...(titleVariants ?? [])].filter(Boolean)).slice(0, 6)
  const clause = titleClause || (title ? quote(title) : '')
  const stateByCity = {
    bangalore: 'karnataka',
    bengaluru: 'karnataka',
    mumbai: 'maharashtra',
    pune: 'maharashtra',
    hyderabad: 'telangana',
    chennai: 'tamil nadu',
    delhi: 'delhi',
    noida: 'uttar pradesh',
    gurgaon: 'haryana',
    kolkata: 'west bengal',
  }
  return [
    ...variants.map((variant) => joinQuery([PROFILE_SITE, quote(variant), locationClause, ...extra])),
    ...variants.flatMap((variant) => locationAliases.map((alias) => (
      joinQuery([PROFILE_SITE, quote(variant), quote(alias), ...extra])
    ))),
    ...locationAliases.flatMap((alias) => [
      joinQuery([PROFILE_SITE, clause, quote(alias), ...extra]),
      joinQuery([PROFILE_SITE, title, quote(alias), ...extra]),
      stateByCity[alias]
        ? joinQuery([PROFILE_SITE, quote(title), quote(alias), quote(stateByCity[alias]), ...extra])
        : '',
    ]),
    title ? joinQuery([PROFILE_SITE, `intitle:${quote(title)}`, locationClause, ...extra]) : '',
    title ? joinQuery([PROFILE_SITE, title, locationClause, ...extra]) : '',
    title && locationAliases[0]
      ? joinQuery([PROFILE_SITE, quote(title), quote(locationAliases[0]), 'present', ...extra])
      : '',
  ]
}

function buildGeneralPlan(generalQuery, mustInclude, excludeKeywords, company, companyScope) {
  const parsed = parseGeneralRequest(generalQuery)
  const searchText = correctSearchTypos(parsed.cleaned)
  const companyName = company || parsed.company
  const experienceMatch = searchText.match(/(\d{1,2})\s*\+?\s*(?:years?|yrs?)/i)
  const minExperience = experienceMatch ? Number(experienceMatch[1]) : 0
  const detectedLocation = findLocationInText(searchText)
  const locationAliases = getLocationAliases(detectedLocation)
  const locationWords = new Set(locationAliases.flatMap((alias) => alias.split(' ')))
  const keywords = getKeywords(searchText).filter((word) => !locationWords.has(word))
  const locationClause = buildLocationClause(locationAliases)
  const title = keywords.join(' ')
  const singularTitle = singularizeTitle(title)
  const titleVariants = uniqueValues([title, singularTitle].filter(Boolean))
  const extra = [
    ...buildCompanyClauses(companyName),
    ...buildKeywordClauses(mustInclude, excludeKeywords),
  ]

  const queries = [
    joinQuery([PROFILE_SITE, searchText, ...extra]),
    ...titleVariants.map((variant) => joinQuery([PROFILE_SITE, quote(variant), locationClause, ...extra])),
    ...companyTeamQueries(singularTitle || title, companyName, locationClause, extra),
    companyName
      ? joinQuery([PROFILE_SITE, quote(singularTitle || title), quote(`${companyName} HR`)])
      : '',
    ...titleVariants.map((variant) => (
      /^senior\b/i.test(variant)
        ? ''
        : joinQuery([PROFILE_SITE, quote(`senior ${singularizeTitle(variant)}`), locationClause, ...extra])
    )),
    keywords.length > 0
      ? joinQuery([PROFILE_SITE, keywords.join(' '), locationClause, ...extra])
      : '',
    companyName
      ? joinQuery([PROFILE_SITE, singularTitle || title, quote(companyName)])
      : '',
    // Google returns at most about 100 results per query. City searches surface
    // other employees of the same company when no city was typed.
    ...(companyName && locationAliases.length === 0 && (singularTitle || title)
      ? ['hyderabad', 'bangalore', 'bengaluru', 'mumbai', 'pune', 'chennai', 'delhi', 'gurgaon']
        .map((city) => joinQuery([
          PROFILE_SITE,
          quote(singularTitle || title),
          quote(companyName),
          quote(city),
        ]))
      : []),
    keywords.length > 0 && minExperience > 0
      ? joinQuery([
          PROFILE_SITE,
          keywords.join(' '),
          locationClause,
          ...extra,
          `("${minExperience}+ years" OR "${minExperience} years")`,
        ])
      : '',
    ...broadProfileQueries({
      title: singularTitle || title,
      titleVariants,
      titleClause: singularTitle || title ? quote(singularTitle || title) : '',
      locationAliases,
      extra,
    }),
  ]

  return {
    queries: uniqueValues(queries.filter(Boolean)),
    requirements: {
      title: singularTitle || title,
      titleKeywords: getKeywords(singularTitle || title),
      titleVariants,
      locationAliases,
      skills: [],
      minExperience,
      mustInclude,
      excludeKeywords,
      company: companyName,
      companyScope: companyName ? (company ? companyScope : 'current') : '',
      requestedCount: parsed.requestedCount,
    },
  }
}

export function buildSearchPlan({
  generalQuery = '',
  jobTitle = '',
  extraTitles = [],
  skills = [],
  location = '',
  minExperience = 0,
  mustInclude = [],
  excludeKeywords = [],
  company = '',
  companyScope = 'current',
  sources = DEFAULT_CANDIDATE_SOURCES,
}) {
  const general = normalizeText(generalQuery)
  const must = cleanTermList(mustInclude)
  const exclude = cleanTermList(excludeKeywords)
  const companyName = normalizeCompanyName(company)
  const scope = companyScope === 'previous' ? 'previous' : 'current'
  const selectedSources = normalizeCandidateSources(sources)
  const plan = general
    ? buildGeneralPlan(general, must, exclude, companyName, scope)
    : buildStructuredPlan({
      jobTitle: correctSearchTypos(normalizeText(jobTitle)),
      extraTitles: cleanTermList(extraTitles),
      skills: skills.map(normalizeText).filter(Boolean),
      location: normalizeText(location),
      minExperience: Number(minExperience) || 0,
      mustInclude: must,
      excludeKeywords: exclude,
      company: companyName,
      companyScope: scope,
    })

  return withPortalQueries(plan, selectedSources)
}

export const MIN_PROFILE_TARGET = 1000

const RELATED_TITLE_PREFIXES = ['senior', 'lead', 'associate', 'assistant', 'regional', 'area', 'junior', 'principal']
const RELATED_CITIES = [
  'bangalore', 'hyderabad', 'mumbai', 'pune', 'chennai', 'delhi', 'gurgaon', 'noida', 'kolkata', 'ahmedabad',
]
const MORE_RELATED_CITIES = [
  'jaipur', 'kochi', 'coimbatore', 'indore', 'chandigarh', 'lucknow', 'nagpur', 'vadodara', 'bhubaneswar',
  'thiruvananthapuram', 'visakhapatnam', 'mysore', 'surat', 'navi mumbai', 'thane',
]
const FAMILY_CITY_COUNT = 6
const FAMILY_CITY_TITLES = 10
const MAX_RELATED_QUERIES = 150

/** Broader searches used only when the exact searches return fewer than MIN_PROFILE_TARGET profiles. */
function buildRelatedQueries(requirements, existingQueries) {
  const title = normalizeText(requirements?.title)
  if (!title) return []
  const aliases = requirements.locationAliases ?? []
  const locationClause = buildLocationClause(aliases)
  const extra = buildKeywordClauses(requirements.mustInclude ?? [], requirements.excludeKeywords ?? [])
  const baseTitle = title.replace(/^(senior|lead|junior|associate|assistant|principal|regional|area)\s+/i, '')
  const relatedTitles = uniqueValues([
    ...getTitleVariants(baseTitle),
    ...(requirements.company ? [] : getRoleFamily(baseTitle).titles),
    ...RELATED_TITLE_PREFIXES.map((prefix) => `${prefix} ${baseTitle}`),
  ]).filter((variant) => variant.toLowerCase() !== title.toLowerCase())
  const otherCities = RELATED_CITIES.filter((city) => !aliases.includes(city))
  const familyTitles = getRoleFamily(baseTitle).titles
    .filter((variant) => variant.toLowerCase() !== title.toLowerCase())
  const familyCities = uniqueValues([...aliases.slice(0, 1), ...RELATED_CITIES]).slice(0, FAMILY_CITY_COUNT)

  const queries = [
    ...(requirements.company
      ? [
          joinQuery([PROFILE_SITE, quote(title), locationClause, ...extra]),
          ...(aliases.length === 0
            ? RELATED_CITIES.map((city) => joinQuery([PROFILE_SITE, quote(title), quote(city), ...extra]))
            : []),
        ]
      : []),
    ...relatedTitles.map((variant) => joinQuery([PROFILE_SITE, quote(variant), locationClause, ...extra])),
    aliases.length > 0 ? joinQuery([PROFILE_SITE, quote(title), quote('india'), ...extra]) : '',
    ...(aliases.length > 0
      ? otherCities.map((city) => joinQuery([PROFILE_SITE, quote(title), quote(city), ...extra]))
      : []),
    joinQuery([PROFILE_SITE, quote(title), ...extra]),
    joinQuery([PROFILE_SITE, title, ...extra]),
    // Wider searches, reached only while the total is still under MIN_PROFILE_TARGET.
    ...(requirements.company
      ? familyTitles.map((variant) => joinQuery([PROFILE_SITE, quote(variant), locationClause, ...extra]))
      : []),
    ...[...RELATED_CITIES, ...MORE_RELATED_CITIES]
      .filter((city) => !aliases.includes(city))
      .map((city) => joinQuery([PROFILE_SITE, quote(title), quote(city), ...extra])),
    ...familyTitles.slice(0, FAMILY_CITY_TITLES).flatMap((variant) => (
      familyCities.map((city) => joinQuery([PROFILE_SITE, quote(variant), quote(city), ...extra]))
    )),
    ...familyTitles.map((variant) => joinQuery([PROFILE_SITE, quote(variant), quote('india'), ...extra])),
  ]
  const existing = new Set((existingQueries ?? []).map((query) => query.toLowerCase()))
  return uniqueValues(queries.filter(Boolean))
    .filter((query) => !existing.has(query.toLowerCase()))
    .slice(0, MAX_RELATED_QUERIES)
}

function withPortalQueries(plan, selectedSources) {
  const baseQuery = plan.queries[0] ?? ''
  const rest = baseQuery.replace(/^site:linkedin\.com\/in\s*/i, '')
  const portalQueries = CANDIDATE_SOURCES
    .filter((source) => source.id !== 'linkedin' && selectedSources.includes(source.id))
    .map((source) => ({
      source: source.id,
      query: joinQuery([source.site, rest]),
      criteria: {
        lookup: rest,
        title: plan.requirements?.title ?? '',
        skills: plan.requirements?.skills ?? [],
        location: plan.requirements?.locationAliases?.[0] ?? '',
        company: plan.requirements?.company ?? '',
        companyScope: plan.requirements?.companyScope ?? 'current',
        mustInclude: plan.requirements?.mustInclude ?? [],
      },
    }))
    .filter((item) => item.query)

  return {
    ...plan,
    queries: selectedSources.includes('linkedin') ? plan.queries : [],
    relatedQueries: selectedSources.includes('linkedin')
      ? buildRelatedQueries(plan.requirements, plan.queries)
      : [],
    portalQueries,
    requirements: {
      ...plan.requirements,
      sources: selectedSources,
    },
  }
}


export function isLinkedInProfileUrl(url) {
  return /linkedin\.com\/(in|pub)\/(?!dir\/)[^/?#]+/i.test(String(url ?? ''))
}

export function getProfileKey(url) {
  const value = String(url ?? '')
  const match = value.match(/linkedin\.com\/(in|pub|company)\/([^/?#]+)/i)
  if (!match) return value.toLowerCase()

  let slug = match[2]
  try {
    slug = decodeURIComponent(slug)
  } catch {
    // Keep the raw slug when it is not valid URI encoding.
  }
  return `${match[1].toLowerCase()}/${slug.toLowerCase()}`
}

const SOURCE_TITLE_SUFFIX = /\s*[-|–·]\s*(?:LinkedIn|Naukri(?:\s+Code\s*360)?|Indeed(?:\.com)?|GitHub|Stack Overflow|LeetCode|CodeChef|GeeksforGeeks|Upwork|Cutshort|Wellfound|Behance|Kaggle|Shine|Foundit|Dribbble|DEV(?: Community)?|Medium|Codeforces|Hugging Face)\s*$/i

function splitNameAndHeadline(rawTitle) {
  const cleaned = normalizeText(rawTitle)
    .replace(SOURCE_TITLE_SUFFIX, '')
    .replace(/\s*\.\.\.$/, '')
  const cleanedName = cleaned.replace(/^User\s+/i, '')
  const githubName = cleanedName.match(/^[^\s(]+\s+\(([^)]+)\)$/)
  if (githubName) {
    return { name: githubName[1].trim(), headline: '' }
  }
  const match = cleanedName.match(/^(.+?)\s+[-–|·]\s+(.+)$/)
  return match
    ? { name: match[1].trim(), headline: match[2].trim() }
    : { name: cleanedName, headline: '' }
}


function extractField(snippet, label) {
  const match = snippet.match(new RegExp(`${label}:\\s*([^·|]+)`, 'i'))
  return match ? normalizeText(match[1]).replace(/\.$/, '') : ''
}

function estimateExperienceYears(text, currentYear) {
  const explicitYears = [...text.matchAll(/(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b/gi)]
    .map((match) => Number(match[1]))
    .filter((years) => years > 0 && years <= MAX_REASONABLE_YEARS)

  if (explicitYears.length > 0) {
    return { years: Math.max(...explicitYears), source: 'stated' }
  }

  const rangeStartYears = [...text.matchAll(/\b(19[7-9]\d|20[0-4]\d)\s*[-–]\s*(?:present|current|now|(?:[a-z]{3,9}\s+)?(?:19[7-9]\d|20[0-4]\d))/gi)]
    .map((match) => Number(match[1]))
    .filter((year) => year <= currentYear)

  if (rangeStartYears.length > 0) {
    const years = currentYear - Math.min(...rangeStartYears)
    if (years > 0 && years <= MAX_REASONABLE_YEARS) {
      return { years, source: 'estimated' }
    }
  }

  return { years: null, source: '' }
}

export function enrichProfile(profile, requirements, currentYear = new Date().getFullYear()) {
  const title = normalizeText(profile.title)
  const snippet = normalizeText(profile.snippet)
  const text = `${title} ${snippet}`
  const lower = text.toLowerCase()
  const source = getCandidateSource(profile.url)
  const { name, headline } = splitNameAndHeadline(title)

  const headlineCompany = headline.match(/\b(?:at|@)\s+(.+)$/i)?.[1]
    ?? snippet.match(/\b(?:currently\s+)?working\s+at\s+([^.,|]+)/i)?.[1]
    ?? ''
  const company = normalizeText(headlineCompany) || extractField(snippet, 'Experience')
  const location = extractField(snippet, 'Location') || findLocationInText(text)
  const education = extractField(snippet, 'Education')
  const experience = estimateExperienceYears(text, currentYear)

  const req = requirements ?? {}
  const titleKeywords = req.titleKeywords ?? []
  const titleCandidates = req.titleVariants?.length
    ? req.titleVariants
    : [req.title].filter(Boolean)
  const exactTitle = titleCandidates.some((variant) => containsTerm(lower, variant))
  const keywordGroups = req.titleKeywordGroups?.length
    ? req.titleKeywordGroups
    : [titleKeywords]
  const titleCoverage = Math.max(
    ...keywordGroups.map((group) => (group.length > 0
      ? group.filter((word) => containsTerm(lower, word)).length / group.length
      : 1)),
  )
  const familyTitle = !exactTitle && getRoleFamily(req.title).titles.some((variant) => containsTerm(lower, variant))
  const titleScore = exactTitle ? 1 : Math.max(titleCoverage, familyTitle ? 0.75 : 0)

  const locationAliases = req.locationAliases ?? []
  const locationMatch = locationAliases.some((alias) => containsTerm(lower, alias))

  const requiredSkills = req.skills ?? []
  const matchedSkills = requiredSkills.filter((skill) =>
    getSkillVariants(skill).some((variant) => containsTerm(lower, variant)),
  )

  const mustInclude = req.mustInclude ?? []
  const matchedKeywords = mustInclude.filter((term) => containsTerm(lower, term))
  const excludedHits = (req.excludeKeywords ?? []).filter((term) => containsTerm(lower, term))

  // Company filter: "current" = named in the headline or as the latest
  // Experience entry; "previous" = mentioned elsewhere (ex-/formerly/past role).
  const companyFilter = req.company ?? ''
  const experienceField = extractField(snippet, 'Experience')
  const companyText = companyFilter
    ? `${title} ${snippet}`.replace(new RegExp(escapeRegExp(name), 'ig'), ' ')
    : ''
  const currentCompanyHit = companyFilter
    ? containsTerm(companyText.toLowerCase(), companyFilter)
      || containsTerm(experienceField.toLowerCase(), companyFilter)
    : false
  const anyCompanyHit = companyFilter ? containsTerm(companyText.toLowerCase(), companyFilter) : false
  const pastMarkerHit = companyFilter
    ? new RegExp(`\\b(?:ex|former|formerly|previously|earlier)\\b[^.|]{0,25}${escapeRegExp(companyFilter.toLowerCase())}`, 'i').test(lower)
    : false
  let companyMatch = ''
  if (companyFilter) {
    if (req.companyScope === 'previous') {
      if (pastMarkerHit || (anyCompanyHit && !currentCompanyHit)) companyMatch = 'previous'
    } else if (currentCompanyHit && !pastMarkerHit) {
      companyMatch = 'current'
    }
  }

  const minExperience = Number(req.minExperience) || 0
  let experienceMatch = 'n/a'
  if (minExperience > 0) {
    if (experience.years === null) experienceMatch = 'unknown'
    else experienceMatch = experience.years >= minExperience ? 'yes' : 'no'
  }

  const parts = [{ weight: 40, value: titleScore }]
  if (locationAliases.length > 0) parts.push({ weight: 25, value: locationMatch ? 1 : 0 })
  if (requiredSkills.length > 0) {
    parts.push({ weight: 20, value: matchedSkills.length / requiredSkills.length })
  }
  if (mustInclude.length > 0) {
    parts.push({ weight: 15, value: matchedKeywords.length / mustInclude.length })
  }
  if (minExperience > 0) {
    const experienceValue = { yes: 1, unknown: 0.5, no: 0 }[experienceMatch]
    parts.push({ weight: 15, value: experienceValue })
  }

  if (companyFilter) parts.push({ weight: 20, value: companyMatch ? 1 : 0 })

  const totalWeight = parts.reduce((sum, part) => sum + part.weight, 0)
  const score = Math.round(
    (parts.reduce((sum, part) => sum + part.weight * part.value, 0) / totalWeight) * 100,
  )

  return {
    ...profile,
    name,
    headline,
    company,
    source: source?.id ?? 'linkedin',
    sourceLabel: source?.label ?? 'LinkedIn',
    location,
    education,
    experienceYears: experience.years,
    experienceSource: experience.source,
    experienceMatch,
    titleMatch: titleScore >= 0.99,
    locationMatch,
    matchedSkills,
    matchedKeywords,
    excludedHits,
    companyMatch,
    score,
  }
}

export function rankProfiles(profiles, requirements) {
  return profiles
    .map((profile, index) => ({ ...enrichProfile(profile, requirements), originalIndex: index }))
    // Profiles that visibly contain an excluded keyword are left out entirely.
    .filter((profile) => profile.excludedHits.length === 0)
    // Company matches, and profiles that name no other employer, stay exact matches.
    // Everyone else is kept as a related profile and listed after the exact matches.
    .map((profile) => {
      if (!requirements?.company || profile.companyMatch || profile.related) return profile
      const namedCompany = String(profile.company || '').toLowerCase()
      const exact = requirements.companyScope !== 'previous'
        && (!namedCompany || namedCompany.includes(String(requirements.company).toLowerCase()))
      return exact ? profile : { ...profile, related: true }
    })
    .sort((a, b) => (
      Number(Boolean(a.related)) - Number(Boolean(b.related))
      || b.score - a.score
      || a.originalIndex - b.originalIndex
    ))
}

/* =========================================================
   COMPANY SEARCH
   ========================================================= */

const COMPANY_SITE = 'site:linkedin.com/company'

export const EMPLOYEE_SIZE_OPTIONS = [
  '1-10',
  '11-50',
  '51-200',
  '201-500',
  '501-1,000',
  '1,001-5,000',
  '5,001-10,000',
  '10,001+',
]

export function isLinkedInCompanyUrl(url) {
  return /linkedin\.com\/company\/(?!setup)[^/?#]+/i.test(String(url ?? ''))
}

function parseCount(value) {
  return Number(String(value).replace(/,/g, ''))
}

/** "51-200" -> { min: 51, max: 200 }, "10,001+" -> { min: 10001, max: Infinity }. */
export function parseEmployeeRange(label) {
  const text = normalizeText(label)

  const range = text.match(/^([\d,]+)\s*[-–]\s*([\d,]+)$/)
  if (range) return { min: parseCount(range[1]), max: parseCount(range[2]) }

  const open = text.match(/^([\d,]+)\s*\+$/)
  if (open) return { min: parseCount(open[1]), max: Infinity }

  const single = text.match(/^([\d,]+)$/)
  if (single) return { min: parseCount(single[1]), max: parseCount(single[1]) }

  return null
}

function findEmployeeRangeInText(text) {
  const match = text.match(/([\d,]+\s*[-–]\s*[\d,]+|[\d,]+\s*\+|\d[\d,]*)\s+employees?\b/i)
  return match ? { text: normalizeText(match[1]), range: parseEmployeeRange(match[1]) } : null
}

function rangesOverlap(a, b) {
  return a.min <= b.max && b.min <= a.max
}

export function buildCompanyPlan({
  generalQuery = '',
  companyType = '',
  location = '',
  employeeSize = '',
  mustInclude = [],
}) {
  const general = normalizeText(generalQuery)
  const type = normalizeText(companyType)
  const must = cleanTermList(mustInclude)
  const mustClauses = must.slice(0, MAX_QUERY_KEYWORDS).map(quote)
  const size = normalizeText(employeeSize)
  const sizeClause = size ? quote(`${size} employees`) : ''

  if (general) {
    const detectedLocation = location ? normalizeText(location) : findLocationInText(general)
    const locationAliases = getLocationAliases(detectedLocation)
    const locationWords = new Set(locationAliases.flatMap((alias) => alias.split(' ')))
    const keywords = getKeywords(general).filter((word) => !locationWords.has(word))
    const locationClause = buildLocationClause(locationAliases)

    return {
      queries: uniqueValues([
        joinQuery([COMPANY_SITE, general, ...mustClauses]),
        keywords.length > 0
          ? joinQuery([COMPANY_SITE, keywords.join(' '), locationClause, sizeClause, ...mustClauses])
          : '',
        keywords.length > 1
          ? joinQuery([COMPANY_SITE, quote(keywords.slice(0, 3).join(' ')), locationClause, ...mustClauses])
          : '',
      ].filter(Boolean)),
      requirements: {
        kind: 'company',
        typeText: keywords.join(' '),
        typeKeywords: keywords,
        locationAliases,
        employeeSize: size,
        mustInclude: must,
      },
    }
  }

  const locationAliases = getLocationAliases(normalizeText(location))
  const locationClause = buildLocationClause(locationAliases)
  const typeClause = type ? quote(type) : ''

  return {
    queries: uniqueValues([
      joinQuery([COMPANY_SITE, typeClause, locationClause, sizeClause, ...mustClauses]),
      sizeClause ? joinQuery([COMPANY_SITE, typeClause, locationClause, ...mustClauses]) : '',
      joinQuery([COMPANY_SITE, typeClause, locationClause]),
      type ? joinQuery([COMPANY_SITE, type, locationClause, ...mustClauses]) : '',
      mustClauses.length > 0 ? joinQuery([COMPANY_SITE, locationClause, sizeClause, ...mustClauses]) : '',
      sizeClause ? joinQuery([COMPANY_SITE, locationClause, sizeClause]) : '',
    ].filter(Boolean)),
    requirements: {
      kind: 'company',
      typeText: type,
      typeKeywords: getKeywords(type),
      locationAliases,
      employeeSize: size,
      mustInclude: must,
    },
  }
}

function splitCompanyName(rawTitle) {
  const cleaned = normalizeText(rawTitle)
    .replace(/\s*[-|–]\s*LinkedIn\s*$/i, '')
    .replace(/\s*\.\.\.$/, '')
  return normalizeText(cleaned.split(/\s+[|–-]\s+/)[0].replace(/:\s*overview$/i, ''))
}

export function enrichCompany(profile, requirements) {
  const title = normalizeText(profile.title)
  const snippet = normalizeText(profile.snippet)
  const text = `${title} ${snippet}`
  const lower = text.toLowerCase()
  const req = requirements ?? {}

  const name = splitCompanyName(title)
  const industry = extractField(snippet, 'Industry')
  const headquarters = extractField(snippet, 'Headquarters') || extractField(snippet, 'Location')
  const location = headquarters || findLocationInText(text)
  const followers = snippet.match(/([\d,.]+\s*[KkMm]?)\s+followers/i)?.[1]?.trim() ?? ''
  const found = findEmployeeRangeInText(text)
  const description = snippet

  const typeKeywords = req.typeKeywords ?? []
  const typePhrase = req.typeText ?? ''
  const typeCoverage = typeKeywords.length > 0
    ? typeKeywords.filter((word) => containsTerm(lower, word)).length / typeKeywords.length
    : 1
  const typeScore = typePhrase && containsTerm(lower, typePhrase) ? 1 : typeCoverage

  const locationAliases = req.locationAliases ?? []
  const locationMatch = locationAliases.some((alias) => containsTerm(lower, alias))

  const mustInclude = req.mustInclude ?? []
  const matchedKeywords = mustInclude.filter((term) => containsTerm(lower, term))

  const wantedRange = req.employeeSize ? parseEmployeeRange(req.employeeSize) : null
  let sizeMatch = 'n/a'
  if (wantedRange) {
    if (!found?.range) sizeMatch = 'unknown'
    else sizeMatch = rangesOverlap(found.range, wantedRange) ? 'yes' : 'no'
  }

  const parts = []
  if (typeKeywords.length > 0 || typePhrase) parts.push({ weight: 35, value: typeScore })
  if (locationAliases.length > 0) parts.push({ weight: 25, value: locationMatch ? 1 : 0 })
  if (mustInclude.length > 0) {
    parts.push({ weight: 20, value: matchedKeywords.length / mustInclude.length })
  }
  if (wantedRange) {
    parts.push({ weight: 20, value: { yes: 1, unknown: 0.5, no: 0 }[sizeMatch] })
  }

  const totalWeight = parts.reduce((sum, part) => sum + part.weight, 0)
  const score = totalWeight > 0
    ? Math.round((parts.reduce((sum, part) => sum + part.weight * part.value, 0) / totalWeight) * 100)
    : 100

  return {
    ...profile,
    name,
    industry,
    description,
    location,
    followers,
    employeeText: found?.text ?? '',
    sizeMatch,
    locationMatch,
    matchedKeywords,
    score,
  }
}

export function rankCompanies(companies, requirements) {
  return companies
    .map((company, index) => ({ ...enrichCompany(company, requirements), originalIndex: index }))
    .sort((a, b) => b.score - a.score || a.originalIndex - b.originalIndex)
}
