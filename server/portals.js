import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  CANDIDATE_SOURCES,
  getCandidateSource,
  normalizeCandidateSources,
} from '../src/candidateSearch.js'

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
const PORTAL_TIMEOUT = 12000
const MAX_PORTAL_RESULTS = 250

function decodeEntities(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&middot;|&#183;/gi, '·')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/Â·/g, '·')
    .replace(/\s+/g, ' ')
    .trim()
}

function fetchWithPowerShell(url) {
  return new Promise((resolve, reject) => {
    const script = [
      '$ProgressPreference = "SilentlyContinue"',
      `$r = Invoke-WebRequest -UseBasicParsing -UserAgent '${USER_AGENT}' -Uri $env:PORTAL_SEARCH_URL -TimeoutSec 12`,
      '[Console]::Out.Write([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($r.Content)))',
    ].join('; ')

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        env: { ...process.env, PORTAL_SEARCH_URL: url },
        timeout: PORTAL_TIMEOUT,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout) => {
        if (error) reject(error)
        else resolve(Buffer.from(String(stdout).trim(), 'base64').toString('utf8'))
      },
    )
  })
}

async function fetchHtml(url) {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(PORTAL_TIMEOUT),
    })
    const body = await response.text()
    if (response.ok && body.length > 0 && /RU=https?%3a/i.test(body)) return body
  } catch {
    // Fall through to the platform fallback below.
  }

  if (process.platform === 'win32') {
    return fetchWithPowerShell(url)
  }

  throw new Error('Portal search provider unavailable.')
}

function decodeYahooUrl(href) {
  const match = String(href).match(/RU=(https?%3a%2f%2f[^/]+)/i)
  if (!match) return ''
  try {
    return decodeURIComponent(match[1].replaceAll('&amp;', '&'))
  } catch {
    return ''
  }
}

export function parseYahooResults(html) {
  const webStart = html.indexOf('id="web"')
  const web = webStart >= 0 ? html.slice(webStart) : html
  const results = []

  for (const block of web.split(/<li\b/i).slice(1)) {
    if (!/algo/i.test(block.slice(0, 200))) continue
    const href = block.match(/href="([^"]*RU=https?%3a%2f%2f[^"]+)"/i)?.[1]
    const url = decodeYahooUrl(href)
    if (!url) continue
    const title = decodeEntities(block.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ?? '')
    const snippet = decodeEntities(
      block.match(/class="compText[^"]*"[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i)?.[1]
      ?? block.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1]
      ?? '',
    )
    if (!title && !snippet) continue
    results.push({ title, url, snippet, photoUrl: '' })
  }

  return results
}

const WEB_COOLDOWN = 3 * 60 * 1000
const MAX_WEB_SEARCHES = 2
let webDownUntil = 0
let activeWebSearches = 0
const webWaiters = []

function acquireWebSlot() {
  if (activeWebSearches < MAX_WEB_SEARCHES) {
    activeWebSearches += 1
    return Promise.resolve()
  }
  return new Promise((resolve) => webWaiters.push(resolve))
}

function releaseWebSlot() {
  const next = webWaiters.shift()
  if (next) next()
  else activeWebSearches -= 1
}

async function searchWeb(query) {
  if (Date.now() < webDownUntil) throw new Error('Web search provider is cooling down.')
  return cached(`web:${query}`, async () => {
    await acquireWebSlot()
    try {
      if (Date.now() < webDownUntil) throw new Error('Web search provider is cooling down.')
      const html = await fetchHtml(
        `https://search.yahoo.com/search?p=${encodeURIComponent(query)}&n=20`,
      )
      return parseYahooResults(html)
    } catch (error) {
      webDownUntil = Date.now() + WEB_COOLDOWN
      throw error
    } finally {
      releaseWebSlot()
    }
  })
}

async function searchGithub(terms) {
  const q = terms
  const searchUrl = `https://api.github.com/search/users?q=${encodeURIComponent(q)}&per_page=10`
  const response = await fetch(searchUrl, {
    headers: {
      'User-Agent': 'TalentScout',
      Accept: 'application/vnd.github+json',
    },
    signal: AbortSignal.timeout(PORTAL_TIMEOUT),
  })
  if (!response.ok) throw new Error(`GitHub search failed (${response.status})`)
  const data = await response.json()
  const users = (data.items ?? []).slice(0, 8)

  const profiles = await Promise.all(users.map(async (user) => {
    let detail = {}
    try {
      const detailResponse = await fetch(`https://api.github.com/users/${encodeURIComponent(user.login)}`, {
        headers: {
          'User-Agent': 'TalentScout',
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(PORTAL_TIMEOUT),
      })
      if (detailResponse.ok) detail = await detailResponse.json()
    } catch {
      detail = {}
    }

    const name = detail.name || user.login
    const bits = [detail.bio, detail.company, detail.location].filter(Boolean)
    return {
      title: detail.bio ? `${name} - ${detail.bio} - GitHub` : `${name} - GitHub`,
      url: user.html_url,
      snippet: bits.join(' · ') || name,
      photoUrl: user.avatar_url || '',
    }
  }))

  return profiles
}

function searchTermsFromQuery(query) {
  const terms = String(query)
    .replace(/-\S+/g, ' ')
    .replace(/\bsite:\S+/gi, ' ')
    .replace(/\(([^)]*)\)/g, (_, group) => ` ${group.split(/\s+OR\s+/i)[0] ?? ''} `)
    .replace(/"/g, ' ')
    .replace(/\bOR\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return terms
}

const cache = new Map()
const CACHE_TTL = 10 * 60 * 1000

function cached(key, loader) {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.promise
  const promise = Promise.resolve().then(loader).catch((error) => {
    cache.delete(key)
    throw error
  })
  cache.set(key, { at: Date.now(), promise })
  return promise
}

async function getJson(url, headers = {}) {
  return cached(url, async () => {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(PORTAL_TIMEOUT),
    })
    if (!response.ok) throw new Error(`${url} failed (${response.status})`)
    return response.json()
  })
}

async function getText(url, headers = {}) {
  return cached(`text:${url}`, async () => {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml', ...headers },
      signal: AbortSignal.timeout(PORTAL_TIMEOUT),
    })
    if (!response.ok) throw new Error(`${url} failed (${response.status})`)
    return response.text()
  })
}

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'in', 'at', 'for', 'to', 'with', 'or', 'senior', 'junior',
  'lead', 'staff', 'principal', 'associate',
])

function wordsOf(value) {
  return String(value ?? '')
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
}

function criteriaFrom(item) {
  const criteria = item.criteria && typeof item.criteria === 'object' ? item.criteria : {}
  const fallback = searchTermsFromQuery(item.query)
  const skills = Array.isArray(criteria.skills) ? criteria.skills.map(String).filter(Boolean) : []
  const must = Array.isArray(criteria.mustInclude) ? criteria.mustInclude.map(String).filter(Boolean) : []
  const title = String(criteria.title ?? '').trim()
  const location = String(criteria.location ?? '').trim()
  const company = String(criteria.company ?? '').trim()
  const keywords = [...new Set([...skills, ...must, ...wordsOf(title || fallback)])]
  return {
    lookup: String(criteria.lookup ?? fallback).slice(0, 500),
    title: title || fallback,
    skills,
    must,
    location,
    company,
    keywords: keywords.length > 0 ? keywords : wordsOf(fallback),
    text: [title, ...skills, ...must, location, company].filter(Boolean).join(' ') || fallback,
  }
}

function slug(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function primaryTerm(criteria) {
  return criteria.skills[0] || criteria.must[0] || criteria.keywords[0] || 'software'
}

function profileItem({ name, headline, url, snippet, photoUrl }) {
  const cleanName = decodeEntities(name)
  const cleanHeadline = decodeEntities(headline)
  return {
    title: cleanHeadline ? `${cleanName} - ${cleanHeadline}` : cleanName,
    url,
    snippet: decodeEntities(snippet || cleanHeadline || cleanName),
    photoUrl: photoUrl || '',
  }
}

const LOCATION_GROUPS = [
  ['bangalore', 'bengaluru'],
  ['mumbai', 'bombay', 'navi mumbai', 'thane'],
  ['delhi', 'new delhi', 'delhi ncr', 'ncr'],
  ['gurgaon', 'gurugram'],
  ['noida', 'greater noida'],
  ['chennai', 'madras'],
  ['kolkata', 'calcutta'],
  ['hyderabad', 'secunderabad'],
  ['pune'],
  ['san francisco', 'bay area'],
  ['new york', 'nyc'],
  ['london'],
  ['dubai'],
  ['singapore'],
]

const LOCATION_COUNTRIES = {
  bangalore: 'india',
  bengaluru: 'india',
  mumbai: 'india',
  delhi: 'india',
  gurgaon: 'india',
  noida: 'india',
  chennai: 'india',
  kolkata: 'india',
  hyderabad: 'india',
  pune: 'india',
  'san francisco': 'united states',
  'new york': 'united states',
  london: 'united kingdom',
  dubai: 'united arab emirates',
  singapore: 'singapore',
}

function locationAliases(location) {
  const value = String(location ?? '').trim().toLowerCase()
  if (!value) return []
  return LOCATION_GROUPS.find((group) => group.includes(value)) ?? [value]
}

function profilePlace(profile) {
  const match = String(profile?.snippet ?? '').match(/Location:\s*([^·]+)/i)
  return match ? match[1].trim().toLowerCase() : ''
}

function containsWord(text, word) {
  const term = String(word ?? '').trim().toLowerCase()
  if (!term) return false
  return new RegExp(`(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(text)
}

function titleFits(text, title) {
  const wanted = String(title ?? '').trim().toLowerCase()
  if (!wanted) return true
  const variants = [wanted]
  if (/\bdeveloper\b/.test(wanted)) variants.push(wanted.replace(/\bdeveloper\b/g, 'engineer'))
  if (/\bengineer\b/.test(wanted)) variants.push(wanted.replace(/\bengineer\b/g, 'developer'))
  const lower = String(text ?? '').toLowerCase()
  if (variants.some((variant) => {
    const words = wordsOf(variant)
    return words.length > 0 && words.every((word) => containsWord(lower, word))
  })) return true
  if (/full[\s-]?stack|fullstack/.test(wanted) && /full[\s-]?stack|fullstack/.test(lower)) return true
  if (/\b(developer|engineer)\b/.test(wanted) && /\b(sde|software engineer|software developer|programmer)\b/.test(lower)) {
    return true
  }
  return false
}

/** Keep a portal profile only when its public details can support this search. */
export function profileFitsSearch(profile, criteria) {
  const headline = String(profile?.title ?? '').split(/\s+-\s+/).slice(1).join(' - ')
  const text = `${headline} ${profile?.snippet ?? ''}`
  const place = profilePlace(profile)
  if (criteria.location) {
    if (place) {
      const aliases = locationAliases(criteria.location)
      const country = LOCATION_COUNTRIES[String(criteria.location).toLowerCase()]
        || LOCATION_COUNTRIES[aliases[0]]
        || ''
      const cityHit = aliases.some((alias) => place.includes(alias))
      const countryHit = Boolean(country) && place.includes(country)
      if (!cityHit && !countryHit) return false
    } else {
      const headlineText = headline.toLowerCase()
      const companyOnHeadline = Boolean(criteria.company) && containsWord(headlineText, criteria.company)
      // Without a public location, keep the profile only when the person's headline shows the role or company.
      if (!titleFits(headline, criteria.title) && !companyOnHeadline) return false
    }
  }

  const skillHit = (criteria.skills ?? []).some((skill) => containsWord(text, skill))
  const mustHit = (criteria.must ?? []).length === 0
    || criteria.must.every((term) => containsWord(text, term))
  if (!mustHit) return false
  const companyHit = Boolean(criteria.company) && containsWord(text, criteria.company)
  if (companyHit || titleFits(text, criteria.title) || skillHit) return true
  return false
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length)
  let next = 0
  async function run() {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await worker(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return results
}

function relevance(text, criteria) {
  const lower = String(text ?? '').toLowerCase()
  let score = 0
  for (const word of criteria.keywords) {
    if (word && lower.includes(String(word).toLowerCase())) score += 1
  }
  if (criteria.company && lower.includes(criteria.company.toLowerCase())) score += 3
  if (criteria.location && lower.includes(criteria.location.toLowerCase())) score += 2
  return score
}

function rankByRelevance(items, criteria) {
  return items
    .map((item, index) => ({ item, index, score: relevance(`${item.title} ${item.snippet}`, criteria) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item)
}

const NAUKRI_INDEX_PATH = join(dirname(fileURLToPath(import.meta.url)), 'naukri-profiles.json')
const NAUKRI_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const JOB_WORDS = new Set([
  'engineer', 'engineering', 'developer', 'development', 'manager', 'software', 'designer',
  'analyst', 'senior', 'junior', 'lead', 'intern', 'architect', 'consultant', 'scientist',
  'specialist', 'executive', 'officer', 'director', 'tester', 'programmer', 'full', 'stack',
  'frontend', 'backend', 'data', 'sales', 'marketing', 'product',
])

let naukriIndex = null
let naukriIndexDirty = false

function loadNaukriIndex() {
  if (naukriIndex) return naukriIndex
  naukriIndex = new Map()
  try {
    const saved = JSON.parse(readFileSync(NAUKRI_INDEX_PATH, 'utf8'))
    for (const entry of Array.isArray(saved) ? saved : []) {
      if (NAUKRI_UUID.test(entry?.uuid ?? '') && entry?.name) {
        naukriIndex.set(String(entry.uuid).toLowerCase(), { uuid: String(entry.uuid).toLowerCase(), name: String(entry.name) })
      }
    }
  } catch {
    // Start with an empty index when the saved index is missing.
  }
  return naukriIndex
}

function rememberNaukriProfile(uuid, name) {
  const id = String(uuid ?? '').toLowerCase()
  const cleanName = String(name ?? '').trim()
  if (!NAUKRI_UUID.test(id) || !cleanName || /^anonymous$/i.test(cleanName)) return
  const index = loadNaukriIndex()
  const existing = index.get(id)
  if (existing?.name === cleanName) return
  index.set(id, { uuid: id, name: cleanName })
  naukriIndexDirty = true
}

function saveNaukriIndex() {
  if (!naukriIndexDirty || !naukriIndex) return
  naukriIndexDirty = false
  try {
    writeFileSync(NAUKRI_INDEX_PATH, `${JSON.stringify([...naukriIndex.values()], null, 2)}\n`)
  } catch {
    naukriIndexDirty = true
  }
}

function nameTokens(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

function naukriNameQuery(criteria) {
  const raw = String(criteria.lookup || criteria.title || '')
    .replace(/site:\S+/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
  const locationWords = new Set([
    ...nameTokens(criteria.location),
    'bangalore', 'bengaluru', 'mumbai', 'delhi', 'gurgaon', 'gurugram', 'noida', 'chennai',
    'hyderabad', 'pune', 'kolkata',
  ])
  const tokens = nameTokens(raw).filter((token) => !locationWords.has(token) && token !== 'or' && token !== 'at' && token !== 'in')
  if (tokens.length === 0 || tokens.length > 5) return []
  if (tokens.some((token) => JOB_WORDS.has(token))) return []
  if (!tokens.some((token) => token.length >= 3)) return []
  return tokens
}

function naukriNameMatches(profileName, tokens) {
  const profile = nameTokens(profileName)
  if (tokens.length === 0 || profile.length === 0) return false
  return tokens.every((token) => profile.some((part) => part === token || (token.length === 1 && part.startsWith(token))))
}

function naukriUuidsFrom(criteria) {
  const raw = `${criteria.lookup || ''} ${criteria.title || ''}`
  const ids = []
  for (const match of raw.matchAll(/code360\/profile\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi)) {
    ids.push(match[1].toLowerCase())
  }
  for (const match of raw.matchAll(new RegExp(NAUKRI_UUID.source, 'gi'))) {
    ids.push(match[0].toLowerCase())
  }
  return [...new Set(ids)]
}

async function naukriProfileByUuid(uuid) {
  const detail = detailResponse(await getJson(`https://www.naukri.com/code360/api/v3/public_section/profile/user_details?uuid=${encodeURIComponent(uuid)}`))
  if (!detail?.name || detail.naukri_deactivated_user) return null
  rememberNaukriProfile(uuid, detail.name)
  const employer = detail.company_name || ''
  const roleName = detail.company_role_name || detail.user_level_name || 'Code360 member'
  const college = detail.college || ''
  const place = detail.state_city || (college.includes(',') ? college.split(',').slice(1).join(',').trim() : '')
  const skills = (detail.skill_sets?.skill_sets_info ?? [])
    .map((skill) => skill?.name || skill?.skill_name || '')
    .filter(Boolean)
  const experienceMonths = Number(detail.total_exp_in_months)
  const experienceYears = Number.isFinite(experienceMonths) && experienceMonths > 0
    ? Math.max(1, Math.round(experienceMonths / 12))
    : 0
  return profileItem({
    name: detail.name,
    headline: `${employer ? `${roleName} at ${employer}` : roleName} - Naukri Code360`,
    url: `https://www.naukri.com/code360/profile/${uuid}`,
    snippet: [
      employer ? `Experience: ${employer}` : '',
      experienceYears ? `${experienceYears} years` : '',
      place ? `Location: ${place}` : '',
      college ? `Education: ${college}` : '',
      detail.graduation_year ? `Class of ${detail.graduation_year}` : '',
      skills.join(', '),
      detail.about || '',
      'Naukri Code360',
    ].filter(Boolean).join(' · '),
    photoUrl: detail.image || '',
  })
}

async function lookupNaukriByName(criteria) {
  const index = loadNaukriIndex()
  const tokens = naukriNameQuery(criteria)
  const ids = new Set(naukriUuidsFrom(criteria))
  if (tokens.length > 0) {
    for (const entry of index.values()) {
      if (naukriNameMatches(entry.name, tokens)) ids.add(entry.uuid)
    }
  }
  const profiles = await Promise.all([...ids].slice(0, 8).map(async (uuid) => {
    try {
      return await naukriProfileByUuid(uuid)
    } catch {
      return null
    }
  }))
  return profiles.filter(Boolean)
}

let naukriFilters = null
async function getNaukriFilters() {
  if (naukriFilters) return naukriFilters
  const data = await getJson('https://www.naukri.com/code360/api/v3/public_section/all_experience_filters')
  naukriFilters = data?.data?.filters_data ?? {}
  return naukriFilters
}

function bestFilter(options, wanted) {
  const wantedWords = wordsOf(wanted)
  if (wantedWords.length === 0 || !Array.isArray(options)) return ''
  let best = ''
  let bestScore = 0
  for (const option of options) {
    const optionWords = wordsOf(option)
    const overlap = wantedWords.filter((word) => optionWords.includes(word)).length
    const exact = String(option).toLowerCase() === String(wanted).toLowerCase() ? 2 : 0
    const score = overlap + exact
    if (score > bestScore) {
      best = option
      bestScore = score
    }
  }
  return bestScore > 0 ? best : ''
}

function naukriRoleScore(option, title) {
  const optionText = String(option ?? '').toLowerCase()
  const wanted = String(title ?? '').toLowerCase()
  if (!optionText || !wanted) return 0
  if (optionText === wanted) return 100
  if (/full[\s-]?stack|fullstack/.test(wanted) && /full[\s-]?stack|fullstack/.test(optionText)) {
    return /java|python|react|node/.test(optionText) && !new RegExp(optionText.match(/java|python|react|node/)?.[0] ?? 'java').test(wanted)
      ? 70
      : 90
  }
  const wantedWords = wordsOf(wanted)
  const optionWords = wordsOf(optionText)
  const overlap = wantedWords.filter((word) => optionWords.includes(word)).length
  const extra = optionWords.filter((word) => !wantedWords.includes(word)).length
  let score = overlap * 10 - extra
  if (/\b(developer|engineer|programmer|sde)\b/.test(wanted) && /\b(software engineer|software developer|sde)\b/.test(optionText)) {
    score = Math.max(score, 40)
  }
  return score
}

function naukriRoles(options, title) {
  const ranked = (Array.isArray(options) ? options : [])
    .map((option) => ({ option, score: naukriRoleScore(option, title) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.option.length - b.option.length)
    .map((item) => item.option)
  if (ranked.length === 0 && /software|developer|engineer|sde|programmer/i.test(title)) {
    const fallback = options.find((option) => /^software engineer$/i.test(option) || /^sde$/i.test(option))
    if (fallback) ranked.push(fallback)
  }
  return ranked.slice(0, 4)
}

async function searchNaukri(criteria) {
  const namedPromise = lookupNaukriByName(criteria).catch(() => [])
  const filters = await getNaukriFilters().catch(() => ({}))
  const company = bestFilter(filters['company[]'], criteria.company)
  const roles = naukriRoles(filters['role[]'] ?? [], criteria.title)
  const city = bestFilter(filters['city[]'], criteria.location)

  const fetchPage = async (page, roleName, useCity) => {
    const url = new URL('https://www.naukri.com/code360/api/v3/public_section/fetch_experiences')
    url.searchParams.set('page', String(page))
    if (company) url.searchParams.append('company[]', company)
    if (roleName) url.searchParams.append('role[]', roleName)
    if (useCity && city) url.searchParams.append('city[]', city)
    try {
      const data = await getJson(url.toString())
      return data?.data?.interview_list ?? []
    } catch {
      return []
    }
  }
  const nameTokensForSearch = naukriNameQuery(criteria)
  const pageNumbers = (count) => Array.from({ length: count }, (_, index) => index + 1)
  let lists
  if (nameTokensForSearch.length > 0) {
    lists = await mapPool(pageNumbers(8), 4, (page) => fetchPage(page, '', false))
  } else {
    const rolePages = roles.flatMap((roleName) => pageNumbers(8).map((page) => ({ page, roleName, useCity: Boolean(city) })))
    const cityPages = city ? pageNumbers(20).map((page) => ({ page, roleName: '', useCity: true })) : []
    const openPages = !city && roles.length === 0 ? pageNumbers(8).map((page) => ({ page, roleName: '', useCity: false })) : []
    lists = await mapPool([...rolePages, ...cityPages, ...openPages], 4, (request) => (
      fetchPage(request.page, request.roleName, request.useCity)
    ))
  }
  const namedCount = (groups) => groups.flat().filter((item) => item?.contributor?.uuid && item?.contributor?.name && !/^anonymous$/i.test(item.contributor.name)).length
  if (namedCount(lists) < 8) {
    lists = [...lists, ...await mapPool(pageNumbers(8), 4, (page) => fetchPage(page, '', false))]
  }

  const namedProfiles = await namedPromise
  const seen = new Set(namedProfiles.map((profile) => profile.url.split('/').pop()))
  const profiles = []
  for (const experience of lists.flat()) {
    const contributor = experience?.contributor
    const uuid = contributor?.uuid
    const name = contributor?.name
    if (!uuid || !name || /^anonymous$/i.test(name) || seen.has(uuid)) continue
    seen.add(uuid)
    rememberNaukriProfile(uuid, name)
    const roleName = experience.company_role_name || criteria.title || 'Engineer'
    const employer = experience.company_name || ''
    const place = experience.city_name || ''
    const headline = employer ? `${roleName} at ${employer}` : roleName
    const bits = [
      employer ? `Experience: ${employer}` : '',
      place ? `Location: ${place}` : '',
      experience.experience_range ? `${experience.experience_range}` : '',
      contributor.college_name ? `Education: ${contributor.college_name}` : '',
      'Naukri Code360',
    ].filter(Boolean)
    profiles.push(profileItem({
      name,
      headline: `${headline} - Naukri Code360`,
      url: `https://www.naukri.com/code360/profile/${uuid}`,
      snippet: bits.join(' · '),
      photoUrl: contributor.image || '',
    }))
  }

  const enriched = await mapPool(profiles.slice(0, 40), 4, async (profile) => {
    const uuid = profile.url.split('/').pop()
    try {
      const detail = await naukriProfileByUuid(uuid)
      if (!detail) return profile
      const place = profilePlace(profile) || profilePlace(detail)
      const snippet = [
        detail.snippet.replace(/\s*·\s*Naukri Code360\s*$/i, ''),
        place && !profilePlace(detail) ? `Location: ${place}` : '',
        profile.snippet.match(/\b\d+\s*-\s*\d+\s*Years\b/i)?.[0] || '',
      ].filter(Boolean).join(' · ')
      return {
        ...detail,
        snippet: `${snippet} · Naukri Code360`,
        photoUrl: detail.photoUrl || profile.photoUrl,
      }
    } catch {
      return profile
    }
  })
  profiles.splice(0, profiles.length, ...enriched, ...profiles.slice(40))

  if (profiles.length < 6 && !criteria.company) {
    try {
      const board = await getJson('https://www.naukri.com/code360/api/v3/public_section/contest_global_leaderboard')
      const users = (board?.data?.users ?? []).filter((user) => user?.uuid && user?.name && !seen.has(user.uuid)).slice(0, 8)
      const details = await Promise.all(users.map(async (user) => {
        try {
          const detail = await getJson(`https://www.naukri.com/code360/api/v3/public_section/profile/user_details?uuid=${encodeURIComponent(user.uuid)}`)
          return { user, detail: detailResponse(detail) }
        } catch {
          return { user, detail: {} }
        }
      }))
      for (const { user, detail } of details) {
        if (detail.naukri_deactivated_user) continue
        rememberNaukriProfile(user.uuid, detail.name || user.name)
        const employer = detail.company_name || ''
        const roleName = detail.company_role_name || user.current_level || 'Code360 member'
        const place = detail.state_city || ''
        const skills = (detail.skill_sets?.skill_sets_info ?? [])
          .map((skill) => skill?.name || skill?.skill_name || '')
          .filter(Boolean)
        profiles.push(profileItem({
          name: detail.name || user.name,
          headline: `${employer ? `${roleName} at ${employer}` : roleName} - Naukri Code360`,
          url: `https://www.naukri.com/code360/profile/${user.uuid}`,
          snippet: [
            employer ? `Experience: ${employer}` : '',
            place ? `Location: ${place}` : '',
            detail.college ? `Education: ${detail.college}` : '',
            skills.join(', '),
            user.current_level ? `Naukri Code360 ${user.current_level}` : 'Naukri Code360',
          ].filter(Boolean).join(' · '),
          photoUrl: detail.image || user.image || '',
        }))
      }
    } catch {
      // Interview contributors above are enough when the leaderboard is unavailable.
    }
  }

  saveNaukriIndex()
  const tokens = naukriNameQuery(criteria)
  const matched = [
    ...namedProfiles,
    ...profiles.filter((profile) => naukriNameMatches(profile.title.split(/\s+-\s+/)[0], tokens)),
  ]
  const uniqueMatched = []
  const matchedUrls = new Set()
  for (const profile of matched) {
    if (matchedUrls.has(profile.url)) continue
    matchedUrls.add(profile.url)
    uniqueMatched.push(profile)
  }
  const rest = rankByRelevance(profiles.filter((profile) => !matchedUrls.has(profile.url)), criteria)
  return [...uniqueMatched, ...rest]
}

function detailResponse(detail) {
  return detail?.data ?? {}
}

async function searchGithubHtml(criteria, query) {
  const parts = []
  const term = criteria.skills[0] || criteria.must[0] || criteria.title
  if (query) {
    parts.push(query)
  } else {
    if (term) parts.push(term)
    if (criteria.location) parts.push(`location:${criteria.location}`)
    if (criteria.company) parts.push(criteria.company)
  }
  const q = parts.join(' ').trim() || 'developer'
  const readPage = async (page) => {
    const html = await getText(`https://github.com/search?q=${encodeURIComponent(q)}&type=users&p=${page}`)
    const payload = html.match(/data-target="react-app\.embeddedData">([\s\S]*?)<\/script>/)?.[1]
    if (!payload) return []
    const data = JSON.parse(payload)
    return data?.payload?.blackbirdSearchRoute?.results ?? []
  }
  const results = []
  for (const page of [1, 2, 3, 4, 5]) {
    const pageResults = await readPage(page)
    results.push(...pageResults)
    if (pageResults.length === 0) break
  }
  return results
    .filter((user) => user?.login)
    .slice(0, 80)
    .map((user) => {
      const name = decodeEntities(user.hl_name || user.name || user.login)
      const bio = decodeEntities(user.hl_profile_bio || user.bio || '')
      const location = decodeEntities(user.location || '')
      return profileItem({
        name,
        headline: bio || 'GitHub',
        url: `https://github.com/${user.login}`,
        snippet: [bio, location ? `Location: ${location}` : '', 'GitHub'].filter(Boolean).join(' · '),
        photoUrl: user.avatar_url || '',
      })
    })
}

async function searchGithubProfiles(criteria) {
  try {
    const searches = [searchGithubHtml(criteria)]
    if (criteria.company) {
      searches.push(searchGithubHtml(criteria, [criteria.company, criteria.location ? `location:${criteria.location}` : ''].filter(Boolean).join(' ')))
      if (criteria.title) {
        searches.push(searchGithubHtml(criteria, [criteria.title, criteria.location ? `location:${criteria.location}` : ''].filter(Boolean).join(' ')))
      }
    }
    const groups = await Promise.all(searches.map((search) => search.catch(() => [])))
    const seen = new Set()
    const htmlProfiles = groups.flat().filter((profile) => {
      const key = profile.url.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (htmlProfiles.length > 0) return htmlProfiles
  } catch {
    // Fall back to the GitHub API.
  }
  return searchGithub(criteria.text || criteria.company || 'developer')
}

async function searchStackOverflow(criteria) {
  const tag = slug(primaryTerm(criteria))
  const readSearch = async (extra) => {
    const items = []
    for (const page of ['1', '2']) {
      const params = new URLSearchParams({
        order: 'desc',
        site: 'stackoverflow',
        pagesize: '50',
        page,
        ...extra,
      })
      const data = await getJson(`https://api.stackexchange.com/2.3/search/advanced?${params}`)
      const pageItems = data?.items ?? []
      items.push(...pageItems)
      if (pageItems.length === 0) break
    }
    return items
  }
  let items = await readSearch({ sort: 'votes', tagged: tag })
  if (items.length === 0) {
    items = await readSearch({ sort: 'relevance', q: criteria.text || 'software' })
  }

  const owners = []
  const seen = new Set()
  for (const item of items) {
    const owner = item?.owner
    if (!owner?.user_id || seen.has(owner.user_id)) continue
    seen.add(owner.user_id)
    owners.push({ owner, tags: item.tags ?? [] })
  }
  if (owners.length === 0) return []

  const ids = owners.slice(0, 80).map((entry) => entry.owner.user_id).join(';')
  let details = []
  try {
    let filter = 'default'
    try {
      const created = await getJson('https://api.stackexchange.com/2.3/filters/create?include=user.location;user.about_me;user.website_url&base=default&unsafe=false')
      filter = created?.items?.[0]?.filter || 'default'
    } catch {
      filter = 'default'
    }
    const users = await getJson(`https://api.stackexchange.com/2.3/users/${ids}?site=stackoverflow&filter=${encodeURIComponent(filter)}`)
    details = users?.items ?? []
  } catch {
    // Owner details from the search response are enough without locations.
  }
  const byId = new Map(details.map((user) => [user.user_id, user]))

  return owners.slice(0, 80).map(({ owner, tags }) => {
    const detail = byId.get(owner.user_id) ?? owner
    const location = detail.location || ''
    const about = decodeEntities(detail.about_me || '').slice(0, 280)
    return profileItem({
      name: detail.display_name || owner.display_name,
      headline: (about || (tags.length ? tags.slice(0, 3).join(', ') : 'Stack Overflow')).slice(0, 140),
      url: detail.link || owner.link,
      snippet: [
        about,
        location ? `Location: ${location}` : '',
        tags.length ? `Tags: ${tags.slice(0, 5).join(', ')}` : '',
        detail.reputation ? `Reputation ${detail.reputation}` : '',
        detail.website_url || '',
        'Stack Overflow',
      ].filter(Boolean).join(' · '),
      photoUrl: detail.profile_image || owner.profile_image || '',
    })
  })
}

const LEETCODE_PROBLEMS = [
  [/python|java|c\+\+|javascript|typescript|developer|engineer|software|coding/i, 'two-sum'],
  [/data|analyst|sql/i, 'two-sum'],
  [/react|frontend|front-end/i, 'add-two-numbers'],
]

async function leetcodeQuery(query) {
  const key = `leetcode:${query}`
  return cached(key, async () => {
    const response = await fetch('https://leetcode.com/graphql', {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/json',
        Referer: 'https://leetcode.com/',
      },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(PORTAL_TIMEOUT),
    })
    if (!response.ok) throw new Error(`LeetCode failed (${response.status})`)
    const data = await response.json()
    if (data.errors) throw new Error(data.errors[0]?.message || 'LeetCode query failed')
    return data.data
  })
}

async function leetcodeProfile(username, fallback = {}) {
  try {
    const data = await leetcodeQuery(`{ matchedUser(username: "${String(username).replace(/"/g, '')}") { username profile { realName aboutMe countryName company school skillTags userAvatar } } }`)
    const user = data?.matchedUser
    const profile = user?.profile ?? {}
    const skills = Array.isArray(profile.skillTags) ? profile.skillTags.filter(Boolean) : []
    const about = decodeEntities(profile.aboutMe || '')
    return profileItem({
      name: profile.realName || fallback.name || username,
      headline: about || profile.company || (skills.length ? skills.slice(0, 4).join(', ') : 'LeetCode'),
      url: `https://leetcode.com/u/${user?.username || username}/`,
      snippet: [
        about,
        profile.company ? `Experience: ${profile.company}` : '',
        profile.countryName ? `Location: ${profile.countryName}` : '',
        profile.school ? `Education: ${profile.school}` : '',
        skills.join(', '),
        'LeetCode',
      ].filter(Boolean).join(' · '),
      photoUrl: profile.userAvatar || fallback.photoUrl || '',
    })
  } catch {
    return profileItem({
      name: fallback.name || username,
      headline: 'LeetCode',
      url: `https://leetcode.com/u/${username}/`,
      snippet: 'LeetCode',
      photoUrl: fallback.photoUrl || '',
    })
  }
}

async function searchLeetCode(criteria) {
  const problem = LEETCODE_PROBLEMS.find(([pattern]) => pattern.test(criteria.text))?.[1] || 'two-sum'
  const candidates = []
  const seen = new Set()
  try {
    const data = await leetcodeQuery(`{ ugcArticleSolutionArticles(questionSlug: "${problem}", skip: 0, first: 40, orderBy: HOT) { edges { node { title author { userSlug realName userAvatar } } } } }`)
    for (const edge of data?.ugcArticleSolutionArticles?.edges ?? []) {
      const author = edge?.node?.author
      if (!author?.userSlug || author.userSlug === 'leetcode' || seen.has(author.userSlug)) continue
      seen.add(author.userSlug)
      candidates.push({ username: author.userSlug, name: author.realName, photoUrl: author.userAvatar })
    }
  } catch {
    // A location-specific search should not fall back to the global ranking.
  }

  if (candidates.length < 6 && !criteria.location) {
    const data = await leetcodeQuery('{ globalRanking(page: 1) { rankingNodes { user { username profile { realName userAvatar countryName } } } } }')
    for (const node of data?.globalRanking?.rankingNodes ?? []) {
      const user = node?.user
      if (!user?.username || seen.has(user.username)) continue
      seen.add(user.username)
      candidates.push({
        username: user.username,
        name: user.profile?.realName,
        photoUrl: user.profile?.userAvatar,
      })
    }
  }

  const profiles = await mapPool(candidates.slice(0, 40), 4, (candidate) => (
    leetcodeProfile(candidate.username, candidate)
  ))
  return profiles
}

async function searchGeeksforGeeks(criteria) {
  const terms = [...new Set([primaryTerm(criteria), criteria.title].filter(Boolean).map((term) => term.toLowerCase()))]
  const mentors = []
  const seen = new Set()
  const readTerm = async (term) => {
    const found = []
    for (const page of [1, 2, 3, 4, 5]) {
      const data = await getJson(`https://communityapi.geeksforgeeks.org/mentor/search/?query=${encodeURIComponent(term)}&page=${page}`)
      const results = data?.results ?? []
      found.push(...results)
      if (results.length === 0 || !data?.next) break
    }
    return found
  }
  const groups = await Promise.all(terms.map((term) => readTerm(term).catch(() => [])))
  for (const mentor of groups.flat()) {
    if (!mentor?.handle || !mentor?.name || seen.has(mentor.handle)) continue
    seen.add(mentor.handle)
    mentors.push(mentor)
  }
  return mentors
    .slice(0, 200)
    .map((mentor) => {
      const experience = Array.isArray(mentor.experience_detail) ? mentor.experience_detail : []
      const current = experience.find((item) => item?.name && !item?.end_date) || experience[0]
      const previous = experience.filter((item) => item?.end_date && item?.name).map((item) => item.name.trim())
      const employer = current?.name?.trim() || ''
      const role = (current?.designation || mentor.headline || 'GeeksforGeeks mentor').trim()
      const skills = (mentor.expertise ?? []).map((item) => item?.name).filter(Boolean)
      return profileItem({
        name: mentor.name,
        headline: `${employer ? `${role} at ${employer}` : role} - GeeksforGeeks`,
        url: `https://www.geeksforgeeks.org/user/${mentor.handle}/`,
        snippet: [
          employer ? `Experience: ${employer}` : '',
          previous.length ? `Previously ${previous.slice(0, 2).join(', ')}` : '',
          skills.length ? skills.slice(0, 5).join(', ') : '',
          mentor.bio || '',
        ].filter(Boolean).join(' · '),
        photoUrl: mentor.profile_image_url || '',
      })
    })
}

async function searchDribbble(criteria) {
  if (!/design|ui\b|ux\b|creative|illustrat/i.test(`${criteria.title} ${criteria.skills.join(' ')}`)) {
    return []
  }
  const term = slug(primaryTerm(criteria))
  const pages = [
    term ? `https://dribbble.com/hire/${term}-developers` : '',
    'https://dribbble.com/designers',
  ].filter(Boolean)
  const profiles = []
  const seen = new Set()
  for (const page of pages) {
    try {
      const html = await getText(page)
      const cards = html.split(/<div data-id="/).slice(1)
      for (const card of cards) {
        const username = card.match(/data-username="([^"]+)"/)?.[1]
        if (!username || seen.has(username)) continue
        seen.add(username)
        const display = card.match(/data-display-name="([^"]+)"/)?.[1] || username
        const photo = card.match(/<img[^>]+src="(https:\/\/cdn\.dribbble\.com\/users\/[^"]+)"/)?.[1] || ''
        const location = decodeEntities(card.match(/user-card-profile__location[^>]*>([\s\S]*?)<\//)?.[1] || '')
        profiles.push(profileItem({
          name: display,
          headline: 'Designer',
          url: `https://dribbble.com/${username}`,
          snippet: [location ? `Location: ${location}` : '', 'Dribbble designer'].filter(Boolean).join(' · '),
          photoUrl: photo.replaceAll('&amp;', '&'),
        }))
        if (profiles.length >= 10) return profiles
      }
    } catch {
      // Try the next Dribbble listing.
    }
    if (profiles.length > 0) break
  }
  return profiles
}

async function searchDevTo(criteria) {
  const tag = slug(primaryTerm(criteria))
  const url = tag
    ? `https://dev.to/api/articles?per_page=50&tag=${encodeURIComponent(tag)}`
    : 'https://dev.to/api/articles?per_page=50'
  const articles = await getJson(url)
  const seen = new Set()
  const profiles = []
  for (const article of Array.isArray(articles) ? articles : []) {
    const user = article?.user
    if (!user?.username || seen.has(user.username)) continue
    seen.add(user.username)
    const tags = Array.isArray(article.tag_list) ? article.tag_list : []
    profiles.push({
      username: user.username,
      name: user.name || user.username,
      photoUrl: user.profile_image || '',
      tags,
      articleTitle: article.title || '',
    })
    if (profiles.length >= 25) break
  }

  return mapPool(profiles, 4, async (entry) => {
    let detail = {}
    try {
      detail = await getJson(`https://dev.to/api/users/by_username?url=${encodeURIComponent(entry.username)}`)
    } catch {
      // The article author fields are enough when the profile lookup fails.
    }
    const summary = decodeEntities(detail.summary || '')
    const location = decodeEntities(detail.location || '')
    return profileItem({
      name: detail.name || entry.name,
      headline: summary || entry.tags.slice(0, 3).join(', ') || 'DEV Community',
      url: `https://dev.to/${entry.username}`,
      snippet: [
        summary,
        location ? `Location: ${location}` : '',
        entry.tags.join(', '),
        entry.articleTitle,
        detail.website_url || '',
        detail.github_username ? `GitHub: ${detail.github_username}` : '',
        'DEV Community',
      ].filter(Boolean).join(' · '),
      photoUrl: detail.profile_image || entry.photoUrl,
    })
  })
}

async function searchMedium(criteria) {
  const tag = slug(primaryTerm(criteria)) || 'software-engineering'
  const xml = await getText(`https://medium.com/feed/tag/${encodeURIComponent(tag)}`)
  const seen = new Set()
  const profiles = []
  for (const item of xml.split(/<item>/i).slice(1)) {
    const handle = item.match(/https:\/\/medium\.com\/@([A-Za-z0-9_.-]+)/)?.[1]
    if (!handle || seen.has(handle)) continue
    seen.add(handle)
    const creator = item.match(/<dc:creator>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/dc:creator>/i)?.[1] || handle
    const title = item.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1] || ''
    profiles.push(profileItem({
      name: creator,
      headline: 'Medium author',
      url: `https://medium.com/@${handle}`,
      snippet: [title, tag, 'Medium'].filter(Boolean).join(' · '),
      photoUrl: '',
    }))
    if (profiles.length >= 25) break
  }
  return profiles
}

async function searchCodeforces(criteria) {
  const data = await getJson('https://codeforces.com/api/user.ratedList?activeOnly=true&includeRetired=false')
  const users = (data?.result ?? []).slice(0, 40)
  const profiles = users
    .filter((user) => user?.handle)
    .map((user) => {
      const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.handle
      const place = [user.city, user.country].filter(Boolean).join(', ')
      return profileItem({
        name,
        headline: user.rank ? `Codeforces ${user.rank}` : 'Codeforces',
        url: `https://codeforces.com/profile/${user.handle}`,
        snippet: [
          place ? `Location: ${place}` : '',
          user.organization ? `Education: ${user.organization}` : '',
          user.rank ? `Codeforces ${user.rank}` : 'Codeforces',
        ].filter(Boolean).join(' · '),
        photoUrl: user.avatar || user.titlePhoto || '',
      })
    })
  return rankByRelevance(profiles, criteria).slice(0, 25)
}

async function searchHuggingFace(criteria) {
  const term = primaryTerm(criteria)
  const models = await getJson(`https://huggingface.co/api/models?search=${encodeURIComponent(term)}&limit=30`)
  const seen = new Set()
  const profiles = []
  for (const model of Array.isArray(models) ? models : []) {
    const owner = String(model?.id ?? '').split('/')[0]
    if (!owner || seen.has(owner)) continue
    seen.add(owner)
    profiles.push(owner)
    if (profiles.length >= 25) break
  }

  return mapPool(profiles, 4, async (owner) => {
    let detail = {}
    try {
      detail = await getJson(`https://huggingface.co/api/users/${encodeURIComponent(owner)}/overview`)
    } catch {
      // Keep the account name when the public overview is unavailable.
    }
    const about = decodeEntities(detail.details || '')
    return profileItem({
      name: detail.fullname || owner,
      headline: about || 'Hugging Face',
      url: `https://huggingface.co/${owner}`,
      snippet: [about, 'Hugging Face'].filter(Boolean).join(' · '),
      photoUrl: detail.avatarUrl || '',
    })
  })
}

const DIRECT_PORTALS = {
  naukri: searchNaukri,
  github: searchGithubProfiles,
  stackoverflow: searchStackOverflow,
  leetcode: searchLeetCode,
  geeksforgeeks: searchGeeksforGeeks,
  dribbble: searchDribbble,
  devto: searchDevTo,
  medium: searchMedium,
  codeforces: searchCodeforces,
  huggingface: searchHuggingFace,
}

async function linkedPortalProfiles(githubProfiles, wanted) {
  const found = new Map()
  const pages = await Promise.all(githubProfiles.slice(0, 16).map(async (profile) => {
    try {
      const html = await getText(profile.url)
      return { profile, html }
    } catch {
      return { profile, html: '' }
    }
  }))

  for (const { profile, html } of pages) {
    for (const match of html.matchAll(/<a[^>]*rel="[^"]*\bme\b[^"]*"[^>]*href="(https?:\/\/[^"]+)"/gi)) {
      const href = match[1].replaceAll('&amp;', '&')
      const source = getCandidateSource(href)
      if (!source || !wanted.has(source.id) || source.id === 'github') continue
      const list = found.get(source.id) ?? []
      if (list.some((item) => item.url === href)) continue
      const name = profile.title.split(/\s+-\s+/)[0]
      const headline = (profile.title.split(/\s+-\s+/)[1] || 'Profile').replace(/\s*-\s*GitHub$/i, '')
      list.push({
        title: `${name} - ${headline} - ${source.label}`,
        url: href,
        snippet: String(profile.snippet || '').replace(/\s*·\s*GitHub\s*$/i, '') + ` · ${source.label}`,
        photoUrl: profile.photoUrl || '',
      })
      found.set(source.id, list)
    }
  }
  return found
}

async function searchPortal(source, item, linkedPromise) {
  const criteria = criteriaFrom(item)
  const direct = DIRECT_PORTALS[source.id]
  const primary = direct
    ? direct(criteria).catch(() => [])
    : source.id === 'linkedin'
      ? Promise.resolve([])
      : searchWeb(item.query).catch(() => [])
  const [found, linked] = await Promise.all([primary, linkedPromise])
  const collected = [...found, ...(linked.get(source.id) ?? [])]

  const seen = new Set()
  return collected
    .filter((entry) => {
      if (getCandidateSource(entry.url)?.id !== source.id) return false
      const key = String(entry.url).toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return profileFitsSearch(entry, criteria)
    })
    .slice(0, MAX_PORTAL_RESULTS)
}

export async function searchPortals(portalQueries, options = {}) {
  const sources = new Map(CANDIDATE_SOURCES.map((source) => [source.id, source]))
  const requested = portalQueries
    .filter((item) => sources.has(item?.source) && item.source !== 'linkedin' && typeof item.query === 'string')
    .slice(0, CANDIDATE_SOURCES.length)

  const key = `portals:${options.includeLinkedin ? 1 : 0}:${JSON.stringify(requested)}`
  const settled = await cached(key, () => runPortalSearch(requested, sources, options))
  if (!settled.some((portal) => portal.profiles.length > 0)) cache.delete(key)
  return settled
}

async function runPortalSearch(requested, sources, options) {
  const wanted = new Set(requested.map((item) => item.source))
  if (options.includeLinkedin) wanted.add('linkedin')
  const sample = criteriaFrom(requested[0] ?? { query: '' })
  // Portals with their own search skip the GitHub crawl so they answer sooner.
  const needsGithub = [...wanted].some((id) => id === 'github' || !DIRECT_PORTALS[id])
  const githubPromise = needsGithub ? searchGithubProfiles(sample).catch(() => []) : Promise.resolve([])
  const linkedPromise = needsGithub
    ? githubPromise.then((profiles) => linkedPortalProfiles(profiles, wanted)).catch(() => new Map())
    : Promise.resolve(new Map())

  const runOne = async (item) => {
    const source = sources.get(item.source)
    try {
      if (source.id === 'github') {
        const githubProfiles = await githubPromise
        if (githubProfiles.length > 0) {
          const criteria = criteriaFrom(item)
          return {
            source: source.id,
            profiles: githubProfiles.filter((profile) => profileFitsSearch(profile, criteria)).slice(0, MAX_PORTAL_RESULTS),
            error: '',
          }
        }
      }
      const profiles = await searchPortal(source, item, linkedPromise)
      return { source: source.id, profiles, error: '' }
    } catch (error) {
      return { source: source.id, profiles: [], error: error.message || 'unavailable' }
    }
  }

  const exactPromise = Promise.all(requested.map(runOne)).then(async (settled) => {
    if (options.includeLinkedin && ((await linkedPromise).get('linkedin') ?? []).length > 0) {
      settled.push(await runOne({ source: 'linkedin', query: 'site:linkedin.com/in', criteria: requested[0]?.criteria }))
    }
    return settled
  })
  const [settled, extra] = await Promise.all([exactPromise, relatedPortalSearch(requested, sources)])
  return mergeRelatedPortalProfiles(settled, extra)
}

/** The same role with the company dropped, then the city widened to India, then to any location. */
export function relaxedPortalItems(item) {
  const criteria = item.criteria && typeof item.criteria === 'object' ? item.criteria : null
  if (!criteria) return []
  const location = String(criteria.location ?? '').toLowerCase()
  const steps = []
  if (criteria.company) steps.push({ ...criteria, company: '' })
  if (location && location !== 'india') steps.push({ ...criteria, company: '', location: 'india' })
  if (location) steps.push({ ...criteria, company: '', location: '' })
  return steps.map((relaxed) => ({ ...item, criteria: relaxed }))
}

async function relatedPortalSearch(requested, sources) {
  const noLinks = Promise.resolve(new Map())
  return Promise.all(requested.flatMap(relaxedPortalItems).map(async (item) => {
    try {
      return { source: item.source, profiles: await searchPortal(sources.get(item.source), item, noLinks) }
    } catch {
      return { source: item.source, profiles: [] }
    }
  }))
}

function mergeRelatedPortalProfiles(settled, extra) {
  const seen = new Set(settled.flatMap((portal) => portal.profiles.map((profile) => String(profile.url).toLowerCase())))

  const bySource = new Map(settled.map((portal) => [portal.source, portal]))
  for (const { source, profiles } of extra) {
    const related = profiles
      .filter((profile) => {
        const key = String(profile.url).toLowerCase()
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .map((profile) => ({ ...profile, related: true }))
    if (related.length === 0) continue
    const portal = bySource.get(source)
    if (portal) portal.profiles = [...portal.profiles, ...related]
    else settled.push({ source, profiles: related, error: '' })
  }
  return settled
}

function sanitizeCriteria(criteria) {
  if (!criteria || typeof criteria !== 'object') return undefined
  const list = (value) => (Array.isArray(value) ? value.map((item) => String(item).slice(0, 80)).slice(0, 8) : [])
  return {
    lookup: String(criteria.lookup ?? '').slice(0, 500),
    title: String(criteria.title ?? '').slice(0, 120),
    skills: list(criteria.skills),
    location: String(criteria.location ?? '').slice(0, 80),
    company: String(criteria.company ?? '').slice(0, 80),
    companyScope: criteria.companyScope === 'previous' ? 'previous' : 'current',
    mustInclude: list(criteria.mustInclude),
  }
}

export function validatePortalQueries(body) {
  const queries = Array.isArray(body?.queries) ? body.queries : []
  const allowed = new Set(normalizeCandidateSources(queries.map((item) => item?.source)))
  return queries
    .filter((item) => allowed.has(item?.source) && typeof item.query === 'string' && item.query.length < 500)
    .filter((item) => {
      const source = CANDIDATE_SOURCES.find((candidate) => candidate.id === item.source)
      return source && item.query.startsWith(`${source.site} `)
    })
    .map((item) => ({
      source: item.source,
      query: item.query,
      criteria: sanitizeCriteria(item.criteria),
    }))
}
