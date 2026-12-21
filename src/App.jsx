import { useEffect, useId, useMemo, useRef, useState } from 'react'
import './App.css'

import employee1 from './assets/employee1_top.png'
import employee2 from './assets/employee2_main.png'
import employee3 from './assets/employee3_left.png'
import talentScoutLogo from './assets/talentscout-logo.png'
import {
  buildSearchPlan,
  getProfileKey,
  isLinkedInProfileUrl,
  rankProfiles,
} from './candidateSearch.js'

const GOOGLE_SEARCH_ENGINE_ID = '64a5934e4ed5142db'
const GOOGLE_SEARCH_SCRIPT_ID = 'talentxray-google-search-script'
const GOOGLE_SEARCH_SCRIPT_TIMEOUT = 15000
const GOOGLE_RESULT_TIMEOUT = 8000

let googleScriptPromise
let googleResultsElement
let activeGoogleResultsHandler

function getGoogleSearchApi() {
  return window.google?.search?.cse?.element
}

function handleGoogleResultsReady(elementName, query, _promotions, results) {
  activeGoogleResultsHandler?.(elementName, query, results)
}

function plainText(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#039;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function getImageUrl(value) {
  const imageUrl = typeof value === 'string' ? value : value?.url

  if (!imageUrl) {
    return ''
  }

  try {
    const parsedUrl = new URL(imageUrl, window.location.href)
    return parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:'
      ? parsedUrl.href
      : ''
  } catch {
    return ''
  }
}

function cleanProfileUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return ''
  }

  try {
    const parsed = new URL(rawUrl)
    if (
      parsed.hostname.includes('google.') &&
      parsed.pathname === '/url'
    ) {
      const target =
        parsed.searchParams.get('q') ||
        parsed.searchParams.get('url')
      if (target) {
        return target
      }
    }
    return parsed.href
  } catch {
    return rawUrl
  }
}

function normalizeGoogleProfiles(results) {
  if (!Array.isArray(results)) {
    return []
  }

  return results.map((result) => {
    const item = result && typeof result === 'object' ? result : {}
    const url = cleanProfileUrl(
      item.unescapedUrl || item.url || item.link || '',
    )

    return {
      title: plainText(item.title || item.titleNoFormatting),
      url,
      displayUrl: plainText(item.visibleUrl || item.formattedUrl),
      snippet: plainText(
        item.content || item.snippet || item.htmlSnippet || item.description,
      ),
      photoUrl: getImageUrl(
        item.thumbnail ||
        item.thumbnailImage ||
        item.pagemap?.cse_thumbnail?.[0]?.src ||
        item.pagemap?.cse_image?.[0]?.src,
      ),
    }
  }).filter((profile) => profile.title || profile.snippet)
}

function readRenderedGoogleProfiles(container) {
  return Array.from(
    container.querySelectorAll('.gsc-result'),
  ).map((result) => {
    const titleElement = result.querySelector('.gs-title')
    const profileLink = (titleElement?.matches('a[href]')
      ? titleElement
      : titleElement?.querySelector('a[href]'))
      || result.querySelector('a[href*="linkedin.com/in/"]')
      || result.querySelector('a[href]')

    const rawHref =
      profileLink?.getAttribute('data-ctorig') ||
      profileLink?.href ||
      ''

    return {
      title: plainText(titleElement?.innerText),
      url: cleanProfileUrl(rawHref),
      displayUrl: plainText(
        result.querySelector('.gs-visibleUrl')?.innerText,
      ),
      snippet: plainText(result.querySelector('.gs-snippet')?.innerText),
      photoUrl: getImageUrl(
        result.querySelector('img.gs-image')?.src,
      ),
    }
  }).filter((profile) => profile.title || profile.snippet)
}

function CandidateProfilePicture({ name, photoUrl }) {
  const [imageFailed, setImageFailed] = useState(false)
  const initials = plainText(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()

  if (!photoUrl || imageFailed) {
    return (
      <div
        className="candidate-profile-picture-fallback"
        aria-label="Profile picture unavailable"
      >
        {initials || '?'}
      </div>
    )
  }

  return (
    <img
      className="candidate-profile-picture"
      src={photoUrl}
      alt={`${name || 'Candidate'} profile`}
      loading="lazy"
      onError={() => setImageFailed(true)}
    />
  )
}

function loadGoogleSearchApi() {
  const loadedApi = getGoogleSearchApi()

  if (loadedApi) {
    return Promise.resolve(loadedApi)
  }

  if (googleScriptPromise) {
    return googleScriptPromise
  }

  const existingConfig = window.__gcse || {}
  const existingCallbacks = existingConfig.searchCallbacks || {}

  window.__gcse = {
    ...existingConfig,
    parsetags: 'explicit',
    searchCallbacks: {
      ...existingCallbacks,
      web: {
        ...existingCallbacks.web,
        ready: handleGoogleResultsReady,
      },
    },
  }

  googleScriptPromise = new Promise((resolve, reject) => {
    let timeoutId
    let apiPollId

    const script =
      document.getElementById(GOOGLE_SEARCH_SCRIPT_ID) ||
      document.createElement('script')

    const finish = (error, api = getGoogleSearchApi()) => {
      window.clearTimeout(timeoutId)
      window.clearTimeout(apiPollId)

      script.removeEventListener('load', handleLoad)
      script.removeEventListener('error', handleError)

      if (error) {
        reject(error)
      } else {
        resolve(api)
      }
    }

    const handleLoad = () => {
      const waitForApi = () => {
        const api = getGoogleSearchApi()

        if (api) {
          finish(undefined, api)
        } else {
          apiPollId = window.setTimeout(waitForApi, 50)
        }
      }

      waitForApi()
    }

    const handleError = () => {
      finish(
        new Error('Google Search Element script failed to load.')
      )
    }

    script.addEventListener('load', handleLoad, { once: true })
    script.addEventListener('error', handleError, { once: true })

    timeoutId = window.setTimeout(
      () =>
        finish(
          new Error('Google Search Element script timed out.')
        ),
      GOOGLE_SEARCH_SCRIPT_TIMEOUT,
    )

    if (!script.id) {
      script.id = GOOGLE_SEARCH_SCRIPT_ID
      script.async = true
      script.src = `https://cse.google.com/cse.js?cx=${encodeURIComponent(
        GOOGLE_SEARCH_ENGINE_ID,
      )}`

      document.head.appendChild(script)
    }
  }).catch((error) => {
    googleScriptPromise = undefined
    document.getElementById(GOOGLE_SEARCH_SCRIPT_ID)?.remove()
    throw error
  })

  return googleScriptPromise
}

/* =========================================================
   GOOGLE SEARCH RESULTS
   ========================================================= */

const STRONG_MATCH_SCORE = 75
const MATCH_FILTER_MIN_SCORE = {
  all: 0,
  good: 50,
  strong: STRONG_MATCH_SCORE,
}

const MAX_PROFILE_COUNT = 250
const MAX_PAGES_PER_QUERY = 10
const GOOGLE_PAGE_DELAY = 500
const GOOGLE_PAGE_STALL_TIMEOUT = 7000
const CURSOR_WAIT_ATTEMPTS = 8
const CURSOR_WAIT_INTERVAL = 200

function GoogleSearchResults({ queries, isVisible, onResultsChange }) {
  const reactId = useId().replaceAll(':', '')
  const containerId = `talentxray-google-results-${reactId}`

  const elementRef = useRef(null)

  const [status, setStatus] = useState('')
  const [isCollecting, setIsCollecting] = useState(false)
  const [useGoogleFallback, setUseGoogleFallback] = useState(false)
  const [hasResults, setHasResults] = useState(false)

  const queriesKey = queries.join('\n')

  const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(
    queries[0] ?? '',
  )}`

  useEffect(() => {
    const queryList = queriesKey.split('\n').filter(Boolean)

    if (queryList.length === 0 || !isVisible) {
      return undefined
    }

    let active = true
    let resultTimeoutId
    let resultsObserver
    let resultsSettleTimeoutId
    let nextPageTimeoutId
    let stallTimeoutId

    let queryIndex = 0
    let currentPage = 1
    let activeQuery = queryList[0]
    let pageHandled = false
    let lastPageSignature = ''
    const collectedByKey = new Map()

    const reportProgress = () => {
      const total = collectedByKey.size
      setStatus(
        `Searching strategy ${queryIndex + 1} of ${queryList.length}, page ${currentPage} — ${total} unique profile${total === 1 ? '' : 's'} found so far...`,
      )
    }

    const finishCollection = () => {
      if (!active) return
      window.clearTimeout(stallTimeoutId)
      setIsCollecting(false)
      const total = collectedByKey.size
      if (total > 0) {
        setStatus(
          `Search complete: ${total} unique LinkedIn profile${total === 1 ? '' : 's'} found across ${queryIndex + 1} search strateg${queryIndex === 0 ? 'y' : 'ies'}, ranked by how well they match your requirements.`,
        )
      } else {
        setStatus('Google returned no profiles for this search.')
        onResultsChange([])
      }
    }

    const loadPage = (trigger) => {
      pageHandled = false
      window.clearTimeout(nextPageTimeoutId)
      nextPageTimeoutId = window.setTimeout(() => {
        if (!active) return
        trigger()
        reportProgress()
        window.clearTimeout(stallTimeoutId)
        stallTimeoutId = window.setTimeout(moveToNextQuery, GOOGLE_PAGE_STALL_TIMEOUT)
      }, GOOGLE_PAGE_DELAY)
    }

    const moveToNextQuery = () => {
      if (!active) return
      queryIndex += 1
      currentPage = 1
      lastPageSignature = ''

      if (
        queryIndex < queryList.length &&
        typeof elementRef.current?.execute === 'function'
      ) {
        activeQuery = queryList[queryIndex]
        loadPage(() => elementRef.current?.execute(activeQuery))
        return
      }

      queryIndex = Math.min(queryIndex, queryList.length - 1)
      finishCollection()
    }

    const advance = (attempt = 0) => {
      if (!active) return

      if (collectedByKey.size >= MAX_PROFILE_COUNT) {
        finishCollection()
        return
      }

      const nextPageNumber = currentPage + 1
      if (nextPageNumber > MAX_PAGES_PER_QUERY) {
        moveToNextQuery()
        return
      }

      const container = document.getElementById(containerId)
      const nextPageNode = container
        ? Array.from(container.querySelectorAll('.gsc-cursor-page')).find(
            (node) => plainText(node.textContent) === String(nextPageNumber),
          )
        : null

      if (nextPageNode) {
        currentPage = nextPageNumber
        loadPage(() => nextPageNode.click())
        return
      }

      // The results callback fires before Google renders the page links.
      if (attempt < CURSOR_WAIT_ATTEMPTS) {
        window.clearTimeout(nextPageTimeoutId)
        nextPageTimeoutId = window.setTimeout(
          () => advance(attempt + 1),
          CURSOR_WAIT_INTERVAL,
        )
        return
      }

      moveToNextQuery()
    }

    const publishProfiles = (profiles) => {
      if (!active) return false

      const container = document.getElementById(containerId)
      const renderedProfiles = container
        ? readRenderedGoogleProfiles(container)
        : []
      const renderedPhotosByKey = new Map(
        renderedProfiles
          .filter((profile) => profile.url && profile.photoUrl)
          .map((profile) => [getProfileKey(profile.url), profile.photoUrl]),
      )

      const pageProfiles = profiles
        .filter((profile) => isLinkedInProfileUrl(profile.url))
        .map((profile) => ({
          ...profile,
          photoUrl:
            profile.photoUrl ||
            renderedPhotosByKey.get(getProfileKey(profile.url)) ||
            '',
        }))

      const pageSignature = pageProfiles
        .map((profile) => getProfileKey(profile.url))
        .sort()
        .join('|')

      if (!pageSignature) return false

      for (const profile of pageProfiles) {
        const key = getProfileKey(profile.url)
        const existing = collectedByKey.get(key)
        if (!existing) {
          collectedByKey.set(key, profile)
        } else {
          collectedByKey.set(key, {
            ...existing,
            photoUrl: existing.photoUrl || profile.photoUrl,
            snippet:
              profile.snippet.length > existing.snippet.length
                ? profile.snippet
                : existing.snippet,
          })
        }
      }

      window.clearTimeout(resultTimeoutId)
      setHasResults(true)
      setUseGoogleFallback(false)
      onResultsChange(Array.from(collectedByKey.values()))

      const isNewPage = !pageHandled && pageSignature !== lastPageSignature
      if (isNewPage) {
        pageHandled = true
        lastPageSignature = pageSignature
        window.clearTimeout(stallTimeoutId)
        reportProgress()
        advance()
      }

      return true
    }

    const reportResults = (
      elementName,
      resultQuery,
      results,
    ) => {
      if (
        !active ||
        elementName !== googleResultsElement?.gname ||
        resultQuery !== activeQuery
      ) {
        return
      }

      const profiles = normalizeGoogleProfiles(results)

      if (
        !publishProfiles(profiles) &&
        Array.isArray(results) &&
        !pageHandled
      ) {
        pageHandled = true
        window.clearTimeout(stallTimeoutId)
        moveToNextQuery()
      }
    }

    activeGoogleResultsHandler = reportResults

    window.queueMicrotask(() => {
      if (active) {
        setUseGoogleFallback(false)
        setHasResults(false)
        setIsCollecting(true)
        setStatus(
          `Search submitted. Running ${queryList.length} search strateg${queryList.length === 1 ? 'y' : 'ies'} to collect matching profiles...`,
        )
      }
    })

    resultTimeoutId = window.setTimeout(() => {
      if (active && collectedByKey.size === 0) {
        setUseGoogleFallback(true)
        setStatus(
          'Google results did not load here. Open the search directly in Google.',
        )
        onResultsChange([])
      }
    }, GOOGLE_RESULT_TIMEOUT)

    loadGoogleSearchApi()
      .then((api) => {
        if (!active) return

        let element = elementRef.current

        if (!element) {
          const existingElements = new Set(
            Object.values(api.getAllElements()),
          )

          api.render({
            div: containerId,
            tag: 'searchresults-only',
          })

          const renderedElements = Object.values(
            api.getAllElements(),
          )

          element =
            renderedElements.find(
              (searchElement) =>
                !existingElements.has(searchElement) &&
                searchElement.type === 'searchresults-only',
            ) ||
            renderedElements.find(
              (searchElement) =>
                searchElement.type === 'searchresults-only',
            )
        }

        if (!element || typeof element.execute !== 'function') {
          throw new Error(
            'Google Search Element could not be initialized.',
          )
        }

        elementRef.current = element
        googleResultsElement = element

        const container = document.getElementById(containerId)

        if (container) {
          resultsObserver = new MutationObserver(() => {
            window.clearTimeout(resultsSettleTimeoutId)
            resultsSettleTimeoutId = window.setTimeout(() => {
              publishProfiles(readRenderedGoogleProfiles(container))
            }, 500)
          })
          resultsObserver.observe(container, {
            childList: true,
            characterData: true,
            subtree: true,
          })

          resultsSettleTimeoutId = window.setTimeout(() => {
            publishProfiles(readRenderedGoogleProfiles(container))
          }, 500)
        }

        element.execute(activeQuery)
        stallTimeoutId = window.setTimeout(moveToNextQuery, GOOGLE_PAGE_STALL_TIMEOUT)
      })
      .catch(() => {
        if (!active) return

        window.clearTimeout(resultTimeoutId)
        onResultsChange([])

        setIsCollecting(false)
        setUseGoogleFallback(true)
        setStatus(
          'Google search interface unavailable. Open the direct search below.',
        )
      })

    return () => {
      active = false

      window.clearTimeout(resultTimeoutId)
      window.clearTimeout(resultsSettleTimeoutId)
      window.clearTimeout(nextPageTimeoutId)
      window.clearTimeout(stallTimeoutId)
      resultsObserver?.disconnect()

      if (
        activeGoogleResultsHandler === reportResults
      ) {
        activeGoogleResultsHandler = null
      }
    }
  }, [containerId, isVisible, onResultsChange, queriesKey])

  if (!GOOGLE_SEARCH_ENGINE_ID.trim()) {
    return (
      <p className="google-search-status" role="alert">
        Google search interface unavailable.
      </p>
    )
  }

  return (
    <div className={`google-search-panel${hasResults ? ' has-dashboard-results' : ''}`}>

      <p
        className={`google-search-status${isCollecting ? ' is-collecting' : ''}`}
        role="status"
        aria-live="polite"
      >
        {isCollecting && (
          <span className="search-spinner" aria-hidden="true"></span>
        )}
        {status}
      </p>

      {useGoogleFallback ? (
        <div className="google-search-fallback">

          <div>
            <strong>
              Candidate results are not available in this page
            </strong>

            <p>
              Google did not return results here.
              Open the same search in a new tab.
            </p>
          </div>

          <a
            className="google-search-link"
            href={googleUrl}
            target="_blank"
            rel="noreferrer"
          >
            Open in Google
            <span aria-hidden="true">↗</span>
          </a>

        </div>
      ) : (
        <div
          id={containerId}
          className={`google-search-widget${hasResults ? ' has-dashboard-results' : ''}`}
          aria-hidden={hasResults}
        />
      )}

    </div>
  )
}

/* =========================================================
   SEARCH HELPERS
   ========================================================= */

function isInvalidExperience(value) {
  const trimmedValue = value.trim()

  if (!trimmedValue) {
    return false
  }

  const experience = Number(trimmedValue)

  return (
    !Number.isFinite(experience) ||
    experience < 0
  )
}

function normalizeSearchTerm(value) {
  return [...value]
    .map((character) => {
      const code = character.charCodeAt(0)

      return code <= 0x1f || code === 0x7f
        ? ' '
        : character
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseSkills(value) {
  const uniqueSkills = new Map()

  for (const skill of value.split(',')) {
    const normalizedSkill =
      normalizeSearchTerm(skill)

    if (!normalizedSkill) continue

    const key = normalizedSkill.toLowerCase()

    if (!uniqueSkills.has(key)) {
      uniqueSkills.set(key, normalizedSkill)
    }
  }

  return [...uniqueSkills.values()]
}

function pushCandidatesPage() {
  window.history.pushState(
    null,
    '',
    '#candidates',
  )
}

/* =========================================================
   EMPLOYEE NETWORK
   ========================================================= */

function CandidateNetwork() {
  return (
    <div
      className="talent-visual"
      aria-hidden="true"
    >

      {/* Large animated orbit */}
      <div className="talent-orbit"></div>
      <div className="talent-orbit-inner"></div>

      <span className="talent-pulse talent-pulse-1"></span>
      <span className="talent-pulse talent-pulse-2"></span>

      {/* Decorative orbit dots */}
      <span className="orbit-dot orbit-dot-1"></span>
      <span className="orbit-dot orbit-dot-2"></span>
      <span className="orbit-dot orbit-dot-3"></span>

      {/* =================================================
          MAIN EMPLOYEE
          ================================================= */}

      <div className="talent-card talent-card-main">

        <div className="employee-photo-wrap main-photo-wrap">
          <img
            src={employee2}
            alt=""
            className="employee-photo employee-photo-main"
          />
        </div>

        <div className="talent-details">
          <strong>Arjun Mehta</strong>
          <span>Senior Sales Manager</span>
          <div className="match-meter">
            <span className="match-meter-fill"></span>
          </div>
          <em className="match-label">98% profile match</em>
        </div>

        <div className="verified">
          ✓
        </div>

      </div>

      {/* =================================================
          TOP EMPLOYEE
          ================================================= */}

      <div className="talent-card talent-card-top">

        <div className="employee-photo-wrap">
          <img
            src={employee1}
            alt=""
            className="employee-photo"
          />
        </div>

        <div className="talent-details talent-details-compact">
          <strong>Priya Nair</strong>
          <span>Product Lead</span>
        </div>

      </div>

      {/* =================================================
          LEFT EMPLOYEE
          ================================================= */}

      <div className="talent-card talent-card-left">

        <div className="employee-photo-wrap">
          <img
            src={employee3}
            alt=""
            className="employee-photo"
          />
        </div>

        <div className="talent-details talent-details-compact">
          <strong>Meera Iyer</strong>
          <span>HR Director</span>
        </div>

      </div>

      {/* =================================================
          LOCATION ICON
          ================================================= */}

      <div className="talent-icon talent-location">

        <svg viewBox="0 0 24 24">
          <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
          <circle
            cx="12"
            cy="10"
            r="2.5"
          />
        </svg>

      </div>

      <div className="talent-icon talent-people">
        <svg viewBox="0 0 24 24">
          <circle cx="9" cy="8" r="3" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M3.5 19c.4-3.3 2.2-5 5.5-5s5.1 1.7 5.5 5M15 14.5c2.8 0 4.4 1.4 4.8 4.5" />
        </svg>
      </div>

      {/* =================================================
          EMAIL ICON
          ================================================= */}

      <div className="talent-icon talent-mail">

        <svg viewBox="0 0 24 24">
          <rect
            x="3"
            y="5"
            width="18"
            height="14"
            rx="2"
          />

          <path d="m4 7 8 6 8-6" />
        </svg>

      </div>

      {/* =================================================
          WORK ICON
          ================================================= */}

      <div className="talent-icon talent-work">

        <svg viewBox="0 0 24 24">
          <rect
            x="3"
            y="7"
            width="18"
            height="13"
            rx="2"
          />

          <path d="M8 7V4h8v3M3 12h18" />
        </svg>

      </div>

    </div>
  )
}

/* =========================================================
   SEARCH HISTORY
   ========================================================= */

const SEARCH_HISTORY_STORAGE_KEY =
  'talentxray.searchHistory'

const SEARCH_HISTORY_LIMIT = 50

const EMPTY_CRITERIA = {
  jobTitle: '',
  skills: '',
  location: '',
  experience: '0',
  generalQuery: '',
}

function getPageFromHash(hash) {
  if (hash === '#candidates') return 'candidates'
  if (hash === '#saved-searches') return 'saved'
  return 'home'
}

function readSearchHistory() {
  try {
    const storedHistory =
      window.localStorage.getItem(
        SEARCH_HISTORY_STORAGE_KEY,
      )

    if (!storedHistory) {
      return []
    }

    const parsedHistory =
      JSON.parse(storedHistory)

    if (!Array.isArray(parsedHistory)) {
      return []
    }

    const validHistory = []

    for (const item of parsedHistory) {
      if (
        !item ||
        typeof item.jobTitle !== 'string' ||
        typeof item.skills !== 'string' ||
        typeof item.location !== 'string' ||
        typeof item.experience !== 'string' ||
        typeof item.searchedAt !== 'string'
      ) {
        continue
      }

      const jobTitle =
        normalizeSearchTerm(item.jobTitle)

      const location =
        normalizeSearchTerm(item.location)

      const experience =
        item.experience.trim()

      if (
        !jobTitle ||
        !location ||
        !experience ||
        isInvalidExperience(experience) ||
        !Number.isFinite(
          Date.parse(item.searchedAt),
        )
      ) {
        continue
      }

      validHistory.push({
        jobTitle,
        skills: parseSkills(item.skills).join(', '),
        location,
        experience: String(
          Number(experience),
        ),
        generalQuery:
          typeof item.generalQuery === 'string'
            ? normalizeSearchTerm(item.generalQuery)
            : '',
        searchedAt: item.searchedAt,
      })

      if (
        validHistory.length ===
        SEARCH_HISTORY_LIMIT
      ) {
        break
      }
    }

    return validHistory

  } catch {
    return []
  }
}

function getSearchHistoryKey(criteria) {
  return JSON.stringify([
    normalizeSearchTerm(
      criteria.jobTitle,
    ).toLowerCase(),

    parseSkills(criteria.skills)
      .map((skill) => skill.toLowerCase())
      .sort(),

    normalizeSearchTerm(
      criteria.location,
    ).toLowerCase(),

    String(Number(criteria.experience)),

    normalizeSearchTerm(
      criteria.generalQuery || '',
    ).toLowerCase(),
  ])
}

function formatSearchDate(value) {
  try {
    return new Intl.DateTimeFormat(
      undefined,
      {
        dateStyle: 'medium',
        timeStyle: 'short',
      },
    ).format(new Date(value))

  } catch {
    return 'Date unavailable'
  }
}

/* =========================================================
   MAIN APP
   ========================================================= */

function App() {

  const [
    page,
    setPage,
  ] = useState(
    () => getPageFromHash(window.location.hash),
  )

  const isCandidatesPage = page === 'candidates'
  const isSavedPage = page === 'saved'

  const [criteria, setCriteria] = useState(
    EMPTY_CRITERIA,
  )

  const [
    savedFilter,
    setSavedFilter,
  ] = useState('')

  const [
    savedSort,
    setSavedSort,
  ] = useState('newest')

  const [
    validationMessage,
    setValidationMessage,
  ] = useState('')

  const [
    searchQuery,
    setSearchQuery,
  ] = useState('')

  const [
    googleQuery,
    setGoogleQuery,
  ] = useState('')

  const [
    searchPlan,
    setSearchPlan,
  ] = useState({ queries: [], requirements: null })

  const [
    matchFilter,
    setMatchFilter,
  ] = useState('all')

  const [
    googleSearchEnabled,
    setGoogleSearchEnabled,
  ] = useState(false)

  const [
    copyMessage,
    setCopyMessage,
  ] = useState('')

  const [
    downloadMessage,
    setDownloadMessage,
  ] = useState('')

  const [
    profileResults,
    setProfileResults,
  ] = useState([])

  const [
    searchHistory,
    setSearchHistory,
  ] = useState(readSearchHistory)

  const [
    historyMessage,
    setHistoryMessage,
  ] = useState('')

  const [
    isSearching,
    setIsSearching,
  ] = useState(false)

  const searchAnimationTimer =
    useRef(null)

  useEffect(() => {
    return () => {
      window.clearTimeout(
        searchAnimationTimer.current,
      )
    }
  }, [])

  /* =====================================================
     HASH NAVIGATION
     ===================================================== */

  useEffect(() => {

    const syncPageWithHash = () => {

      setPage(
        getPageFromHash(
          window.location.hash,
        ),
      )

      window.scrollTo({
        top: 0,
        behavior: 'auto',
      })
    }

    window.addEventListener(
      'hashchange',
      syncPageWithHash,
    )

    window.addEventListener(
      'popstate',
      syncPageWithHash,
    )

    return () => {

      window.removeEventListener(
        'hashchange',
        syncPageWithHash,
      )

      window.removeEventListener(
        'popstate',
        syncPageWithHash,
      )

    }

  }, [])

  /* =====================================================
     INPUT CHANGE
     ===================================================== */

  function handleInputChange(event) {

    const {
      name,
      value,
    } = event.target

    setCriteria(
      (currentCriteria) => ({
        ...currentCriteria,
        [name]: value,
      }),
    )

    setValidationMessage('')
    setSearchQuery('')
    setGoogleQuery('')
    setSearchPlan({ queries: [], requirements: null })
    setCopyMessage('')
    setProfileResults([])
    setDownloadMessage('')
  }

  /* =====================================================
     SEARCH
     ===================================================== */

  function runSearch(searchCriteria) {

    const generalQuery =
      normalizeSearchTerm(
        searchCriteria.generalQuery || '',
      )

    if (generalQuery) {
      setValidationMessage('')

      const plan = buildSearchPlan({ generalQuery })
      const generatedQuery = plan.queries[0]

      setSearchPlan(plan)
      setMatchFilter('all')
      setSearchQuery(plan.queries.join('\n'))
      setGoogleQuery(generatedQuery)
      setProfileResults([])
      setDownloadMessage('')
      setGoogleSearchEnabled(true)
      setCopyMessage('')

      const historyEntry = {
        jobTitle: generalQuery,
        skills: '',
        location: 'Any',
        experience: '0',
        generalQuery,
        searchedAt: new Date().toISOString(),
      }

      const isConsecutiveDuplicate =
        searchHistory.length > 0 &&
        getSearchHistoryKey(searchHistory[0]) ===
          getSearchHistoryKey(historyEntry)

      const nextHistory = isConsecutiveDuplicate
        ? searchHistory
        : [historyEntry, ...searchHistory].slice(
            0,
            SEARCH_HISTORY_LIMIT,
          )

      if (!isConsecutiveDuplicate) {
        setSearchHistory(nextHistory)
      }

      try {
        window.localStorage.setItem(
          SEARCH_HISTORY_STORAGE_KEY,
          JSON.stringify(nextHistory),
        )
        setHistoryMessage('')
      } catch {
        setHistoryMessage(
          'Search history could not be saved in this browser.',
        )
      }

      return true
    }

    const jobTitle =
      normalizeSearchTerm(
        searchCriteria.jobTitle,
      )

    const location =
      normalizeSearchTerm(
        searchCriteria.location,
      )

    const experienceInput =
      searchCriteria.experience.trim()

    const experience =
      Number(experienceInput)

    const messages = []

    if (!jobTitle) {
      messages.push(
        'Enter a job title.',
      )
    }

    if (!location) {
      messages.push(
        'Enter a location.',
      )
    }

    if (!experienceInput) {

      messages.push(
        'Enter minimum experience in years.',
      )

    } else if (
      isInvalidExperience(
        experienceInput,
      )
    ) {

      messages.push(
        'Minimum experience must be a non-negative number.',
      )

    }

    if (messages.length > 0) {

      setValidationMessage(
        messages.join(' '),
      )

      setSearchQuery('')
      setGoogleQuery('')
      setSearchPlan({ queries: [], requirements: null })
      setCopyMessage('')

      return false
    }

    const skills =
      parseSkills(
        searchCriteria.skills,
      )

    setValidationMessage('')

    const plan = buildSearchPlan({
      jobTitle,
      skills,
      location,
      minExperience: experience,
    })

    setSearchPlan(plan)
    setMatchFilter('all')

    setSearchQuery(
      plan.queries.join('\n'),
    )

    setGoogleQuery(
      plan.queries[0],
    )

    setProfileResults([])
    setDownloadMessage('')
    setGoogleSearchEnabled(true)
    setCopyMessage('')

    const historyEntry = {
      jobTitle,
      skills: skills.join(', '),
      location,
      experience: String(
        experience,
      ),
      searchedAt:
        new Date().toISOString(),
    }

    const isConsecutiveDuplicate =
      searchHistory.length > 0 &&
      getSearchHistoryKey(
        searchHistory[0],
      ) ===
        getSearchHistoryKey(
          historyEntry,
        )

    const nextHistory =
      isConsecutiveDuplicate
        ? searchHistory
        : [
            historyEntry,
            ...searchHistory,
          ].slice(
            0,
            SEARCH_HISTORY_LIMIT,
          )

    if (!isConsecutiveDuplicate) {
      setSearchHistory(
        nextHistory,
      )
    }

    try {

      window.localStorage.setItem(
        SEARCH_HISTORY_STORAGE_KEY,
        JSON.stringify(
          nextHistory,
        ),
      )

      setHistoryMessage('')

    } catch {

      setHistoryMessage(
        'Search history could not be saved in this browser.',
      )

    }

    return true
  }

  function handleSubmit(event) {

    event.preventDefault()

    window.clearTimeout(
      searchAnimationTimer.current,
    )

    setIsSearching(true)

    searchAnimationTimer.current =
      window.setTimeout(() => {
        setIsSearching(false)
      }, 900)

    if (runSearch(criteria)) {

      pushCandidatesPage()

      setPage('candidates')

      window.scrollTo({
        top: 0,
        behavior: 'auto',
      })
    }
  }

  function handleRerunSearch(
    historyEntry,
  ) {

    const restoredCriteria = {
      jobTitle:
        historyEntry.generalQuery
          ? ''
          : historyEntry.jobTitle,

      skills:
        historyEntry.skills,

      location:
        historyEntry.generalQuery
          ? ''
          : historyEntry.location,

      experience:
        historyEntry.experience,

      generalQuery:
        historyEntry.generalQuery || '',
    }

    setCriteria(
      restoredCriteria,
    )

    if (
      runSearch(
        restoredCriteria,
      )
    ) {

      pushCandidatesPage()

      setPage('candidates')

      window.scrollTo({
        top: 0,
        behavior: 'auto',
      })
    }
  }

  function handleClearHistory() {

    if (
      !window.confirm(
        'Clear all saved searches?',
      )
    ) {
      return
    }

    setSearchHistory([])

    try {

      window.localStorage.removeItem(
        SEARCH_HISTORY_STORAGE_KEY,
      )

      setHistoryMessage('')

    } catch {

      setHistoryMessage(
        'Search history was cleared for this session but could not be removed from browser storage.',
      )

    }
  }

  function handleDeleteHistoryEntry(
    entryToDelete,
  ) {

    const nextHistory =
      searchHistory.filter(
        (entry) =>
          entry.searchedAt !==
          entryToDelete.searchedAt,
      )

    setSearchHistory(nextHistory)

    try {

      window.localStorage.setItem(
        SEARCH_HISTORY_STORAGE_KEY,
        JSON.stringify(nextHistory),
      )

      setHistoryMessage('')

    } catch {

      setHistoryMessage(
        'The saved search was removed for this session but could not be updated in browser storage.',
      )

    }
  }

  function handleNewSearch() {

    setCriteria(EMPTY_CRITERIA)
    setValidationMessage('')
    setSearchQuery('')
    setGoogleQuery('')
    setSearchPlan({
      queries: [],
      requirements: null,
    })
    setMatchFilter('all')
    setCopyMessage('')
    setProfileResults([])
    setDownloadMessage('')
    setGoogleSearchEnabled(false)

    if (
      window.location.hash !== '#top'
    ) {
      window.history.pushState(
        null,
        '',
        '#top',
      )
    }

    setPage('home')

    window.scrollTo({
      top: 0,
      behavior: 'auto',
    })

    window.requestAnimationFrame(() => {
      document
        .querySelector(
          'input[name="jobTitle"]',
        )
        ?.focus()
    })
  }

  const savedSearches = useMemo(() => {

    const needle =
      savedFilter.trim().toLowerCase()

    const matching = needle
      ? searchHistory.filter((entry) =>
          [
            entry.generalQuery,
            entry.jobTitle,
            entry.skills,
            entry.location,
          ]
            .join(' ')
            .toLowerCase()
            .includes(needle),
        )
      : [...searchHistory]

    if (savedSort === 'oldest') {
      matching.reverse()
    } else if (savedSort === 'title') {
      matching.sort((a, b) =>
        a.jobTitle.localeCompare(
          b.jobTitle,
        ),
      )
    }

    return matching

  }, [searchHistory, savedFilter, savedSort])

  const savedStats = useMemo(() => ({
    total: searchHistory.length,
    locations: new Set(
      searchHistory
        .filter((entry) => !entry.generalQuery)
        .map((entry) =>
          entry.location.toLowerCase(),
        ),
    ).size,
    textSearches: searchHistory.filter(
      (entry) => entry.generalQuery,
    ).length,
    lastSearched: searchHistory[0]
      ? formatSearchDate(
          searchHistory[0].searchedAt,
        )
      : '—',
  }), [searchHistory])

  async function handleCopyQuery() {

    try {

      await navigator.clipboard.writeText(
        searchQuery,
      )

      setCopyMessage(
        'Query copied to clipboard.',
      )

    } catch {

      setCopyMessage(
        'Clipboard access is unavailable. Select and copy the query above.',
      )

    }
  }

  const rankedProfiles = useMemo(
    () => rankProfiles(profileResults, searchPlan.requirements),
    [profileResults, searchPlan.requirements],
  )

  const strongMatchCount = rankedProfiles.filter(
    (profile) => profile.score >= STRONG_MATCH_SCORE,
  ).length

  const visibleProfiles = rankedProfiles.filter(
    (profile) => profile.score >= (MATCH_FILTER_MIN_SCORE[matchFilter] ?? 0),
  )

  function handleDownloadProfiles() {
    const renderedProfiles = visibleProfiles

    if (renderedProfiles.length === 0) {
      setDownloadMessage(
        'No visible profile details are available to export yet. Wait for the search results to finish loading and try again.',
      )
      return
    }

    const escapeHtml = (value) => String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;')

    const searchLabel = normalizeSearchTerm(
      criteria.generalQuery || criteria.jobTitle,
    )
    const requirementSummary = criteria.generalQuery
      ? `General search: ${normalizeSearchTerm(criteria.generalQuery)}`
      : [
          `Role: ${normalizeSearchTerm(criteria.jobTitle)}`,
          `Location: ${normalizeSearchTerm(criteria.location)}`,
          parseSkills(criteria.skills).length > 0
            ? `Skills: ${parseSkills(criteria.skills).join(', ')}`
            : '',
          `Min. experience: ${criteria.experience}+ yrs`,
        ].filter(Boolean).join('  |  ')

    const scoreColor = (score) => {
      if (score >= 75) return '#15803d'
      if (score >= 50) return '#b45309'
      return '#6b7280'
    }

    const experienceCell = (profile) => {
      if (profile.experienceYears === null) return 'Not stated'
      return `${profile.experienceYears} yrs${profile.experienceSource === 'estimated' ? ' (est.)' : ''}`
    }

    const meetsExperienceLabel = {
      yes: 'Yes',
      no: 'No',
      unknown: 'Unknown',
      'n/a': '—',
    }

    const rows = renderedProfiles.map((profile, index) => {
      const rowBg = index % 2 === 1 ? '#f9fafb' : '#ffffff'

      return `
        <tr style="background-color:${rowBg};">
          <td style="text-align:center;color:#6b7280;">${index + 1}</td>
          <td style="text-align:center;font-weight:700;color:${scoreColor(profile.score)};">${profile.score}%</td>
          <td style="font-weight:700;color:#111827;">${escapeHtml(profile.name)}</td>
          <td style="color:#374151;">${escapeHtml(profile.headline)}</td>
          <td>${escapeHtml(profile.company)}</td>
          <td>${escapeHtml(profile.location)}</td>
          <td style="text-align:center;">${escapeHtml(experienceCell(profile))}</td>
          <td style="text-align:center;">${meetsExperienceLabel[profile.experienceMatch]}</td>
          <td>${escapeHtml(profile.matchedSkills.join(', '))}</td>
          <td>${escapeHtml(profile.education)}</td>
          <td><a href="${escapeHtml(profile.url)}" style="color:#0e7490;text-decoration:underline;">${escapeHtml(profile.url)}</a></td>
          <td style="color:#374151;">${escapeHtml(profile.snippet)}</td>
        </tr>`
    }).join('')

    const html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office"
            xmlns:x="urn:schemas-microsoft-com:office:excel"
            xmlns="http://www.w3.org/TR/REC-html40">
        <head>
          <meta charset="UTF-8">
          <style>
            table { border-collapse: collapse; font-family: Calibri, Arial, sans-serif; font-size: 11pt; }
            th { background-color: #151c24; color: #ffffff; font-weight: bold; text-align: left; padding: 10px 12px; border: 1px solid #374151; border-bottom: 3px solid #f59e0b; white-space: nowrap; }
            td { padding: 9px 12px; border: 1px solid #d1d5db; vertical-align: top; word-wrap: break-word; }
            .report-title { font-size: 16pt; font-weight: bold; color: #111827; border: 0; padding: 6px 0; }
            .report-meta { color: #4b5563; border: 0; padding: 2px 0 10px; }
          </style>
        </head>
        <body>
          <table>
            <colgroup>
              <col style="width:45px;" />
              <col style="width:70px;" />
              <col style="width:170px;" />
              <col style="width:260px;" />
              <col style="width:170px;" />
              <col style="width:140px;" />
              <col style="width:110px;" />
              <col style="width:95px;" />
              <col style="width:160px;" />
              <col style="width:200px;" />
              <col style="width:300px;" />
              <col style="width:380px;" />
            </colgroup>
            <tr><td class="report-title" colspan="12">TalentScout candidate report</td></tr>
            <tr><td class="report-meta" colspan="12">${escapeHtml(requirementSummary)}  |  ${renderedProfiles.length} candidates, ranked by match  |  Exported ${escapeHtml(new Date().toLocaleString())}</td></tr>
            <thead>
              <tr>
                <th>#</th>
                <th>Match</th>
                <th>Candidate Name</th>
                <th>Headline / Role</th>
                <th>Company</th>
                <th>Location</th>
                <th>Experience</th>
                <th>Meets Exp.</th>
                <th>Matched Skills</th>
                <th>Education</th>
                <th>LinkedIn Profile URL</th>
                <th>Profile Summary</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
        </body>
      </html>`

    const blob = new Blob(
      ['\ufeff', html],
      { type: 'application/vnd.ms-excel;charset=utf-8' },
    )
    const downloadUrl = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    const safeJobTitle = searchLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'candidates'

    link.href = downloadUrl
    link.download = `${safeJobTitle}-profiles.xls`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(
      () => window.URL.revokeObjectURL(downloadUrl),
      1000,
    )
    setDownloadMessage(
      `Exported ${renderedProfiles.length} profile${renderedProfiles.length === 1 ? '' : 's'} with their visible search details.`,
    )
  }

  return (

    <main className="workspace">

      {/* =================================================
          TOP NAVBAR
          ================================================= */}

      <header className="topbar">

        <a
          className="wordmark"
          href="#top"
          aria-label="TalentScout home"
        >
          <span
            className="wordmark-mark"
            aria-hidden="true"
          >
            <img
              src={talentScoutLogo}
              alt=""
            />
          </span>

          <span className="wordmark-text">
            Talent<span>Scout</span>
          </span>
        </a>

        <nav
          className="main-nav"
          aria-label="Main navigation"
        >

          <a
            className={`nav-link${
              page === 'home'
                ? ' is-active'
                : ''
            }`}
            href="#top"
          >

            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="m3.5 10 8.5-7 8.5 7M6 9v11h12V9M10 20v-6h4v6" />
            </svg>

            Home

          </a>

          <a
            className={`nav-link${
              isCandidatesPage
                ? ' is-active'
                : ''
            }`}
            href="#candidates"
          >

            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle
                cx="9"
                cy="8"
                r="3"
              />

              <path d="M3.5 20c.4-3.5 2.3-5.2 5.5-5.2s5.1 1.7 5.5 5.2M16 5.5a3 3 0 0 1 0 5.8M17 15c2.2.5 3.4 2.1 3.7 4.5" />
            </svg>

            Candidates

          </a>

          <a
            className={`nav-link${
              isSavedPage
                ? ' is-active'
                : ''
            }`}
            href="#saved-searches"
          >

            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M6 3.5h12v17l-6-4-6 4z" />
            </svg>

            Saved Searches

          </a>

        </nav>

        <div className="topbar-tools">

          <span className="theme-icon">
            ☼
          </span>

          <button
            className="new-search-button"
            type="button"
            onClick={handleNewSearch}
          >
            <span aria-hidden="true">+</span>
            {' '}New Search
          </button>

          <span
            className="account-icon"
            aria-label="Account"
          >

            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="8"
                r="3.2"
              />

              <path d="M5.5 20c.5-4.1 2.7-6.2 6.5-6.2s6 2.1 6.5 6.2" />
            </svg>

          </span>

          <span
            className="account-chevron"
            aria-hidden="true"
          >
            ⌄
          </span>

        </div>

      </header>

      <nav
        className="mobile-nav"
        aria-label="Mobile navigation"
      >

        <a
          className={page === 'home' ? 'is-active' : ''}
          href="#top"
        >
          Home
        </a>

        <a
          className={isCandidatesPage ? 'is-active' : ''}
          href="#candidates"
        >
          Candidates
        </a>

        <a
          className={isSavedPage ? 'is-active' : ''}
          href="#saved-searches"
        >
          Saved Searches
        </a>

      </nav>

      {/* =================================================
          HOME PAGE
          ================================================= */}

      <div
        className="page-content"
        id="top"
        hidden={page !== 'home'}
      >

        <section
          className="intro"
          aria-labelledby="page-title"
        >

          {/* LEFT HERO TEXT */}

          <div className="intro-copy-block">

            <p className="eyebrow">
              TALENT DISCOVERY PLATFORM
            </p>

            <h1 id="page-title">

              Find the right talent,

              <br />

              <em>faster.</em>

            </h1>

            <p className="intro-copy">
              Search, discover and connect with
              the best candidates for your team
              — all in one place.
            </p>

          </div>

          {/* RIGHT EMPLOYEE ANIMATION */}

          <div className="hero-visual">

            <CandidateNetwork />

            <p className="hero-tagline">
              BETTER TALENT.
              <br />
              STRONGER TEAMS.
            </p>

          </div>

        </section>

        {/* =================================================
            SEARCH FORM
            ================================================= */}

        <form
          className="search-form"
          id="candidate-search"
          noValidate
          onSubmit={handleSubmit}
        >

          <div className="field-grid">

            {/* JOB TITLE */}

            <label className="field field-title">

              <span className="field-label">

                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <rect
                    x="3"
                    y="7"
                    width="18"
                    height="14"
                    rx="2"
                  />

                  <path d="M8 7V4h8v3M3 12h18M10 12v2h4v-2" />
                </svg>

                Job Title

              </span>

              <input
                name="jobTitle"
                type="text"
                placeholder="e.g. Sales Manager"
                required
                value={criteria.jobTitle}
                onChange={
                  handleInputChange
                }
              />

            </label>

            {/* SKILLS */}

            <label className="field field-skills">

              <span className="field-label">

                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <circle
                    cx="12"
                    cy="5"
                    r="2.2"
                  />

                  <circle
                    cx="6"
                    cy="17"
                    r="2.2"
                  />

                  <circle
                    cx="18"
                    cy="17"
                    r="2.2"
                  />

                  <path d="m10.9 7-3.8 7.8m6-7.8 3.8 7.8M8.2 17h7.6" />
                </svg>

                Skills

              </span>

              <input
                name="skills"
                type="text"
                placeholder="e.g. React, Node.js, Python"
                value={criteria.skills}
                onChange={
                  handleInputChange
                }
              />

            </label>

            {/* LOCATION */}

            <label className="field field-location">

              <span className="field-label">

                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Z" />

                  <circle
                    cx="12"
                    cy="10"
                    r="2.3"
                  />
                </svg>

                Location

              </span>

              <input
                name="location"
                type="text"
                placeholder="e.g. Bangalore"
                required
                value={criteria.location}
                onChange={
                  handleInputChange
                }
              />

            </label>

            {/* EXPERIENCE */}

            <label className="field field-experience">

              <span className="field-label">

                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <rect
                    x="3"
                    y="5"
                    width="18"
                    height="16"
                    rx="2"
                  />

                  <path d="M8 3v4m8-4v4M3 10h18" />

                </svg>

                Minimum Experience

              </span>

              <span className="number-input-wrap">

                <input
                  name="experience"
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={
                    criteria.experience
                  }
                  onChange={
                    handleInputChange
                  }
                />

                <span>
                  years
                </span>

              </span>

            </label>

            {/* SEARCH BUTTON */}

            <button
              className={`search-button${
                isSearching
                  ? ' is-searching'
                  : ''
              }`}
              type="submit"
              aria-busy={isSearching}
            >

              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <circle
                  cx="10.8"
                  cy="10.8"
                  r="6.4"
                />

                <path d="m15.5 15.5 5 5" />

              </svg>

              Find Candidates

              <span aria-hidden="true">
                →
              </span>

            </button>

          </div>

          <div className="general-search-bar">

            <label
              className="general-search-label"
              htmlFor="general-search-input"
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <circle
                  cx="10.8"
                  cy="10.8"
                  r="6.4"
                />
                <path d="m15.5 15.5 5 5" />
              </svg>
              Quick General Search
            </label>

            <div className="general-search-controls">
              <input
                id="general-search-input"
                name="generalQuery"
                type="text"
                value={criteria.generalQuery}
                onChange={
                  handleInputChange
                }
                placeholder='Search with general text, e.g. "Senior React developer in Bangalore with 5 years experience"'
              />
              <button
                className="general-search-submit"
                type="submit"
              >
                Search Text
              </button>
            </div>

          </div>

          {validationMessage && (
            <p
              className="validation-message"
              role="alert"
            >
              {validationMessage}
            </p>
          )}

        </form>

        {/* =================================================
            FEATURES
            ================================================= */}

        <section
          className="feature-row"
          aria-label="TalentScout benefits"
        >

          <div className="feature-item">

            <div
              className="feature-icon"
              aria-hidden="true"
            >
              ⚡
            </div>

            <div>
              <strong>
                Faster Hiring
              </strong>

              <span>
                Find the right people faster
              </span>
            </div>

          </div>

          <div className="feature-item">

            <div
              className="feature-icon"
              aria-hidden="true"
            >
              ♧
            </div>

            <div>
              <strong>
                Verified Candidates
              </strong>

              <span>
                Discover quality talent
              </span>
            </div>

          </div>

          <div className="feature-item">

            <div
              className="feature-icon"
              aria-hidden="true"
            >
              ◈
            </div>

            <div>
              <strong>
                Trusted Results
              </strong>

              <span>
                Relevant search results
              </span>
            </div>

          </div>

          <div className="feature-item">

            <div
              className="feature-icon"
              aria-hidden="true"
            >
              ◎
            </div>

            <div>
              <strong>
                Better Teams
              </strong>

              <span>
                Build stronger teams
              </span>
            </div>

          </div>

        </section>

      </div>

      {/* =================================================
          CANDIDATE PAGE
          ================================================= */}

      <section
        className="candidate-page"
        hidden={!isCandidatesPage}
      >

        <div className="candidate-page-topline">

          <a
            className="back-to-dashboard"
            href="#top"
          >
            <span aria-hidden="true">
              ←
            </span>

            Back to dashboard
          </a>

          <span className="candidate-source-badge">

            <span
              className="status-dot"
              aria-hidden="true"
            />

            Public web results

          </span>

        </div>

        {googleQuery ? (

          <>

            <section
              className="candidate-page-heading"
              aria-labelledby="candidate-page-title"
            >

              <div>

                <p className="eyebrow">
                  YOUR SEARCH RESULTS
                </p>

                <h1 id="candidate-page-title">

                  Candidates for{' '}

                  <span>
                    {normalizeSearchTerm(
                      criteria.generalQuery ||
                        criteria.jobTitle,
                    )}
                  </span>

                </h1>

                <p className="candidate-page-description">
                  Review matching public
                  profiles, then reach out to
                  the candidates that fit your
                  needs.
                </p>

              </div>

              <a
                className="edit-search-button"
                href="#top"
              >
                Edit search
              </a>

            </section>

            <section
              className="criteria-summary"
              aria-label="Search criteria"
            >

              {criteria.generalQuery ? (

              <span>
                <strong>
                  Text search
                </strong>

                {searchPlan.queries.length}{' '}
                search strategies
              </span>

              ) : (
              <>

              <span>
                <strong>
                  Location
                </strong>

                {normalizeSearchTerm(
                  criteria.location,
                )}
              </span>

              {parseSkills(
                criteria.skills,
              ).length > 0 && (

                <span>

                  <strong>
                    Skills
                  </strong>

                  {parseSkills(
                    criteria.skills,
                  ).join(', ')}

                </span>

              )}

              <span>

                <strong>
                  Experience
                </strong>

                {criteria.experience}{' '}

                {Number(
                  criteria.experience,
                ) === 1
                  ? 'year'
                  : 'years'}
                +

              </span>

              </>
              )}

            </section>

            <section
              className="candidate-results-card"
              aria-labelledby="candidate-results-title"
              aria-live="polite"
            >

              <div className="candidate-results-card-heading">

                <div>

                  <h2 id="candidate-results-title">
                    Matching profiles
                  </h2>

                  <p>
                    Ranked by how well each profile matches your requirements
                  </p>

                </div>

                <div className="candidate-results-actions">
                  <span className="results-count">
                    {rankedProfiles.length > 0
                      ? `${rankedProfiles.length} profiles · ${strongMatchCount} strong`
                      : 'LinkedIn profiles'}
                  </span>

                  <label className="match-filter">
                    <span className="visually-hidden">Filter by match</span>
                    <select
                      value={matchFilter}
                      onChange={(event) => setMatchFilter(event.target.value)}
                    >
                      <option value="all">All matches</option>
                      <option value="good">Good match (50%+)</option>
                      <option value="strong">Strong match (75%+)</option>
                    </select>
                  </label>

                  <button
                    className="download-profiles-button"
                    type="button"
                    disabled={visibleProfiles.length === 0}
                    onClick={handleDownloadProfiles}
                  >
                    Download Excel
                  </button>
                </div>

              </div>

              {downloadMessage && (
                <p className="download-profiles-message" role="status">
                  {downloadMessage}
                </p>
              )}

              {googleSearchEnabled && (
                <GoogleSearchResults
                  queries={searchPlan.queries}
                  isVisible={
                    isCandidatesPage
                  }
                  onResultsChange={
                    setProfileResults
                  }
                />
              )}

              {rankedProfiles.length > 0 && visibleProfiles.length === 0 && (
                <p className="candidate-filter-empty">
                  No profiles reach this match level yet. Choose a lower filter
                  or wait for more results to load.
                </p>
              )}

              {visibleProfiles.length > 0 && (
                <div
                  className="candidate-profiles-list"
                  aria-label="Candidate profiles"
                >
                  {visibleProfiles.map((profile) => (
                    <article
                      className="candidate-profile-card"
                      key={getProfileKey(profile.url)}
                    >
                      <CandidateProfilePicture
                        name={profile.name}
                        photoUrl={profile.photoUrl}
                      />
                      <div className="candidate-profile-content">
                        <div className="candidate-profile-heading">
                          <div>
                            <h3>
                              {profile.name || 'Candidate profile'}
                              <span
                                className={`match-score${
                                  profile.score >= STRONG_MATCH_SCORE
                                    ? ' is-strong'
                                    : profile.score >= MATCH_FILTER_MIN_SCORE.good
                                      ? ' is-good'
                                      : ''
                                }`}
                              >
                                {profile.score}% match
                              </span>
                            </h3>
                            {profile.headline && (
                              <p className="candidate-profile-headline">
                                {profile.headline}
                              </p>
                            )}
                            <ul className="candidate-facts">
                              {profile.company && (
                                <li>🏢 {profile.company}</li>
                              )}
                              {profile.location && (
                                <li className={profile.locationMatch ? 'is-match' : ''}>
                                  📍 {profile.location}
                                </li>
                              )}
                              {profile.experienceYears !== null && (
                                <li
                                  className={
                                    profile.experienceMatch === 'yes'
                                      ? 'is-match'
                                      : profile.experienceMatch === 'no'
                                        ? 'is-miss'
                                        : ''
                                  }
                                >
                                  ⏱ {profile.experienceYears} yrs
                                  {profile.experienceSource === 'estimated' ? ' (est.)' : ''}
                                </li>
                              )}
                              {profile.matchedSkills.map((skill) => (
                                <li className="is-match" key={skill}>
                                  ✓ {skill}
                                </li>
                              ))}
                              {profile.education && (
                                <li>🎓 {profile.education}</li>
                              )}
                            </ul>
                          </div>
                          {profile.url && (
                            <a
                              className="candidate-profile-link"
                              href={profile.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              View profile
                              <span aria-hidden="true"> ↗</span>
                            </a>
                          )}
                        </div>
                        {profile.snippet && (
                          <p className="candidate-profile-snippet">
                            {profile.snippet}
                          </p>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}

            </section>

            {searchQuery && (

              <details className="candidate-query-details">

                <summary>
                  View search queries
                </summary>

                <code className="query-text">
                  {searchQuery}
                </code>

                <button
                  className="copy-button"
                  type="button"
                  onClick={
                    handleCopyQuery
                  }
                >
                  Copy query
                </button>

                <p
                  className="copy-message"
                  role="status"
                >
                  {copyMessage}
                </p>

              </details>

            )}

            <p className="candidate-results-disclaimer">
              TalentScout searches public web
              results. Profile details and
              experience are provided by
              third-party sources and have not
              been independently verified.
            </p>

          </>

        ) : (

          <section className="candidate-empty-page">

            <span
              className="empty-icon"
              aria-hidden="true"
            >

              <svg
                viewBox="0 0 48 48"
                fill="none"
              >

                <circle
                  cx="20.5"
                  cy="20.5"
                  r="12.5"
                />

                <path d="m30 30 9 9M15 20h11M20.5 14.5v11" />

              </svg>

            </span>

            <h1>
              No candidate search yet
            </h1>

            <p>
              Set your search criteria on
              the dashboard to find matching
              public profiles.
            </p>

            <a
              className="edit-search-button"
              href="#top"
            >
              Start a search
            </a>

          </section>

        )}

      </section>

      {/* =================================================
          SAVED SEARCHES PAGE
          ================================================= */}

      <section
        className="saved-page"
        id="saved-searches"
        aria-labelledby="saved-page-title"
        hidden={!isSavedPage}
      >

        <div className="candidate-page-topline">

          <a
            className="back-to-dashboard"
            href="#top"
          >
            <span aria-hidden="true">
              ←
            </span>

            Back to dashboard
          </a>

          <span className="candidate-source-badge">
            Stored in this browser
          </span>

        </div>

        <div className="saved-page-heading">

          <div>

            <p className="eyebrow">
              YOUR LIBRARY
            </p>

            <h1 id="saved-page-title">
              Saved{' '}
              <span>searches</span>
            </h1>

            <p className="candidate-page-description">
              Every search you run is saved
              here. Rerun it to get fresh
              results, or remove the ones you
              no longer need.
            </p>

          </div>

          <div className="saved-page-actions">

            <button
              className="new-search-button"
              type="button"
              onClick={handleNewSearch}
            >
              <span aria-hidden="true">+</span>
              {' '}New Search
            </button>

            <button
              className="clear-history-button"
              type="button"
              onClick={handleClearHistory}
              disabled={
                searchHistory.length === 0
              }
            >
              Clear all
            </button>

          </div>

        </div>

        <div
          className="saved-stats"
          aria-label="Saved search summary"
        >

          <div className="saved-stat">
            <strong>{savedStats.total}</strong>
            <span>Saved searches</span>
          </div>

          <div className="saved-stat">
            <strong>{savedStats.locations}</strong>
            <span>Locations covered</span>
          </div>

          <div className="saved-stat">
            <strong>{savedStats.textSearches}</strong>
            <span>Text searches</span>
          </div>

          <div className="saved-stat saved-stat-wide">
            <strong>{savedStats.lastSearched}</strong>
            <span>Last searched</span>
          </div>

        </div>

        {historyMessage && (
          <p
            className="history-message"
            role="alert"
          >
            {historyMessage}
          </p>
        )}

        {searchHistory.length === 0 ? (

          <div className="saved-empty">

            <span
              className="empty-icon"
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24">
                <path d="M6 3.5h12v17l-6-4-6 4z" />
              </svg>
            </span>

            <h2>
              No saved searches yet
            </h2>

            <p>
              Run a candidate search and it
              will appear here automatically,
              ready to rerun anytime.
            </p>

            <button
              className="new-search-button"
              type="button"
              onClick={handleNewSearch}
            >
              <span aria-hidden="true">+</span>
              {' '}Start your first search
            </button>

          </div>

        ) : (

          <>

            <div className="saved-toolbar">

              <input
                className="saved-filter-input"
                type="search"
                value={savedFilter}
                onChange={(event) =>
                  setSavedFilter(
                    event.target.value,
                  )
                }
                placeholder="Filter by role, skill or location"
                aria-label="Filter saved searches"
              />

              <select
                className="saved-sort-select"
                value={savedSort}
                onChange={(event) =>
                  setSavedSort(
                    event.target.value,
                  )
                }
                aria-label="Sort saved searches"
              >
                <option value="newest">
                  Newest first
                </option>
                <option value="oldest">
                  Oldest first
                </option>
                <option value="title">
                  Role A to Z
                </option>
              </select>

              <span className="saved-result-count">
                {savedSearches.length} of{' '}
                {searchHistory.length}
              </span>

            </div>

            {savedSearches.length === 0 ? (

              <p className="history-empty">
                No saved searches match
                &ldquo;{savedFilter}&rdquo;.
              </p>

            ) : (

              <ul className="saved-list">

                {savedSearches.map((entry) => (

                  <li
                    key={entry.searchedAt}
                    className="saved-card"
                  >

                    <div className="saved-card-main">

                      <span
                        className={`saved-card-type${
                          entry.generalQuery
                            ? ' is-text'
                            : ''
                        }`}
                      >
                        {entry.generalQuery
                          ? 'Text search'
                          : 'Detailed search'}
                      </span>

                      <h3>
                        {entry.generalQuery ||
                          entry.jobTitle}
                      </h3>

                      {!entry.generalQuery && (
                        <ul className="candidate-facts">

                          <li>
                            📍 {entry.location}
                          </li>

                          <li>
                            ⏱ {entry.experience}{' '}
                            {Number(
                              entry.experience,
                            ) === 1
                              ? 'yr'
                              : 'yrs'}
                            +
                          </li>

                          {entry.skills
                            .split(',')
                            .map((skill) =>
                              skill.trim(),
                            )
                            .filter(Boolean)
                            .map((skill) => (
                              <li
                                className="is-match"
                                key={skill}
                              >
                                {skill}
                              </li>
                            ))}

                        </ul>
                      )}

                      <time
                        className="saved-card-date"
                        dateTime={
                          entry.searchedAt
                        }
                      >
                        {formatSearchDate(
                          entry.searchedAt,
                        )}
                      </time>

                    </div>

                    <div className="saved-card-actions">

                      <button
                        className="rerun-search-button"
                        type="button"
                        onClick={() =>
                          handleRerunSearch(
                            entry,
                          )
                        }
                      >
                        Rerun search
                      </button>

                      <button
                        className="delete-search-button"
                        type="button"
                        onClick={() =>
                          handleDeleteHistoryEntry(
                            entry,
                          )
                        }
                        aria-label={`Delete saved search ${
                          entry.generalQuery ||
                          entry.jobTitle
                        }`}
                      >
                        Delete
                      </button>

                    </div>

                  </li>

                ))}

              </ul>

            )}

          </>

        )}

      </section>

    </main>
  )
}

export default App