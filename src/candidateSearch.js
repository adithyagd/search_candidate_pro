const PROFILE_SITE = 'site:linkedin.com/in'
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
const MAX_TITLE_CLAUSE_WORDS = 16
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

function buildStructuredPlan({ jobTitle, skills, location, minExperience }) {
  const locationAliases = getLocationAliases(location)
  const locationClause = buildLocationClause(locationAliases)
  const titleVariants = getTitleVariants(jobTitle)
  const titleClause = buildTitleClause(titleVariants)
  const andSkills = (count) => skills.slice(0, count).map(quote)

  // Most specific searches first: a profile that mentions every requested
  // skill should surface before the broad searches fill the result cap.
  const queries = [
    skills.length > 1
      ? buildAndQuery(
          [PROFILE_SITE, titleClause, locationClause],
          andSkills(MAX_AND_SKILLS),
        )
      : '',
    skills.length > MAX_TITLE_AND_SKILLS_SHORT
      ? buildAndQuery(
          [PROFILE_SITE, titleClause, locationClause],
          andSkills(MAX_TITLE_AND_SKILLS_SHORT),
        )
      : '',
    skills.length > 0
      ? buildOrQuery(
          [PROFILE_SITE, titleClause, locationClause],
          skills.map(quote),
        )
      : '',
    skills.length > 1
      ? buildAndQuery(
          [PROFILE_SITE, locationClause],
          andSkills(MAX_SKILL_QUERIES),
        )
      : '',
    minExperience > 0
      ? joinQuery([
          PROFILE_SITE,
          titleClause,
          locationClause,
          `("${minExperience}+ years" OR "${minExperience} years")`,
        ])
      : '',
    joinQuery([PROFILE_SITE, titleClause, locationClause]),
    ...skills.slice(0, MAX_SKILL_QUERIES).map((skill) =>
      joinQuery([PROFILE_SITE, titleClause, quote(skill), locationClause]),
    ),
    /^senior\b/i.test(jobTitle)
      ? ''
      : joinQuery([PROFILE_SITE, quote(`senior ${jobTitle}`), locationClause]),
    joinQuery([PROFILE_SITE, jobTitle, locationAliases[0]]),
  ]

  return {
    queries: uniqueValues(queries.filter(Boolean)),
    requirements: {
      title: jobTitle,
      titleVariants,
      titleKeywords: getKeywords(jobTitle),
      locationAliases,
      skills,
      minExperience,
    },
  }
}

function buildGeneralPlan(generalQuery) {
  const experienceMatch = generalQuery.match(/(\d{1,2})\s*\+?\s*(?:years?|yrs?)/i)
  const minExperience = experienceMatch ? Number(experienceMatch[1]) : 0
  const detectedLocation = findLocationInText(generalQuery)
  const locationAliases = getLocationAliases(detectedLocation)
  const locationWords = new Set(locationAliases.flatMap((alias) => alias.split(' ')))
  const keywords = getKeywords(generalQuery).filter((word) => !locationWords.has(word))
  const locationClause = buildLocationClause(locationAliases)

  const queries = [
    joinQuery([PROFILE_SITE, generalQuery]),
    keywords.length > 0
      ? joinQuery([PROFILE_SITE, keywords.join(' '), locationClause])
      : '',
    keywords.length > 1
      ? joinQuery([PROFILE_SITE, quote(keywords.slice(0, 3).join(' ')), locationClause])
      : '',
    keywords.length > 0 && minExperience > 0
      ? joinQuery([
          PROFILE_SITE,
          keywords.join(' '),
          locationClause,
          `("${minExperience}+ years" OR "${minExperience} years")`,
        ])
      : '',
  ]

  return {
    queries: uniqueValues(queries.filter(Boolean)),
    requirements: {
      title: keywords.join(' '),
      titleKeywords: keywords,
      locationAliases,
      skills: [],
      minExperience,
    },
  }
}

export function buildSearchPlan({ generalQuery = '', jobTitle = '', skills = [], location = '', minExperience = 0 }) {
  const general = normalizeText(generalQuery)
  if (general) return buildGeneralPlan(general)

  return buildStructuredPlan({
    jobTitle: normalizeText(jobTitle),
    skills: skills.map(normalizeText).filter(Boolean),
    location: normalizeText(location),
    minExperience: Number(minExperience) || 0,
  })
}

export function isLinkedInProfileUrl(url) {
  return /linkedin\.com\/(in|pub)\/(?!dir\/)[^/?#]+/i.test(String(url ?? ''))
}

export function getProfileKey(url) {
  const value = String(url ?? '')
  const match = value.match(/linkedin\.com\/(in|pub)\/([^/?#]+)/i)
  if (!match) return value.toLowerCase()

  let slug = match[2]
  try {
    slug = decodeURIComponent(slug)
  } catch {
    // Keep the raw slug when it is not valid URI encoding.
  }
  return `${match[1].toLowerCase()}/${slug.toLowerCase()}`
}

function splitNameAndHeadline(rawTitle) {
  const cleaned = normalizeText(rawTitle)
    .replace(/\s*[-|–]\s*LinkedIn\s*$/i, '')
    .replace(/\s*\.\.\.$/, '')
  const match = cleaned.match(/^(.+?)\s+[-–|]\s+(.+)$/)
  return match
    ? { name: match[1].trim(), headline: match[2].trim() }
    : { name: cleaned, headline: '' }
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
  const { name, headline } = splitNameAndHeadline(title)

  const headlineCompany = headline.match(/\b(?:at|@)\s+(.+)$/i)?.[1] ?? ''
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
  const titleCoverage = titleKeywords.length > 0
    ? titleKeywords.filter((word) => containsTerm(lower, word)).length / titleKeywords.length
    : 1
  const titleScore = exactTitle ? 1 : titleCoverage

  const locationAliases = req.locationAliases ?? []
  const locationMatch = locationAliases.some((alias) => containsTerm(lower, alias))

  const requiredSkills = req.skills ?? []
  const matchedSkills = requiredSkills.filter((skill) =>
    getSkillVariants(skill).some((variant) => containsTerm(lower, variant)),
  )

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
  if (minExperience > 0) {
    const experienceValue = { yes: 1, unknown: 0.5, no: 0 }[experienceMatch]
    parts.push({ weight: 15, value: experienceValue })
  }

  const totalWeight = parts.reduce((sum, part) => sum + part.weight, 0)
  const score = Math.round(
    (parts.reduce((sum, part) => sum + part.weight * part.value, 0) / totalWeight) * 100,
  )

  return {
    ...profile,
    name,
    headline,
    company,
    location,
    education,
    experienceYears: experience.years,
    experienceSource: experience.source,
    experienceMatch,
    titleMatch: titleScore >= 0.99,
    locationMatch,
    matchedSkills,
    score,
  }
}

export function rankProfiles(profiles, requirements) {
  return profiles
    .map((profile, index) => ({ ...enrichProfile(profile, requirements), originalIndex: index }))
    .sort((a, b) => b.score - a.score || a.originalIndex - b.originalIndex)
}
