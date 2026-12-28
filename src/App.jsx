import { useEffect, useId, useMemo, useRef, useState } from 'react'
import './App.css'

import talentScoutLogo from './assets/talentscout-logo.png'
import avatarArjun from './assets/avatars/arjun.png'
import avatarPriya from './assets/avatars/priya.png'
import avatarMeera from './assets/avatars/meera.png'
import avatarRahul from './assets/avatars/rahul.png'
import avatarAnanya from './assets/avatars/ananya.png'
import avatarKarthik from './assets/avatars/karthik.png'
import avatarSneha from './assets/avatars/sneha.png'
import avatarVikram from './assets/avatars/vikram.png'
import avatarDivya from './assets/avatars/divya.png'
import avatarRohan from './assets/avatars/rohan.png'
import avatarNeha from './assets/avatars/neha.png'
import avatarAditya from './assets/avatars/aditya.png'
import companyGrowthLogo from './assets/company-growth.png'
import companyLayersLogo from './assets/company-layers.png'
import companyHealthLogo from './assets/company-health.png'
import {
  DEFAULT_CANDIDATE_SOURCES,
  EMPLOYEE_SIZE_OPTIONS,
  buildCompanyPlan,
  buildSearchPlan,
  getProfileKey,
  isCandidateProfileUrl,
  isLinkedInCompanyUrl,
  MIN_PROFILE_TARGET,
  normalizeCandidateSources,
  rankCompanies,
  rankProfiles,
} from './candidateSearch.js'
import { suggestCompanies } from './companies.js'

const GOOGLE_SEARCH_ENGINE_ID = '64a5934e4ed5142db'
const GOOGLE_SEARCH_SCRIPT_ID = 'talentxray-google-search-script'
const GOOGLE_SEARCH_SCRIPT_TIMEOUT = 15000
const GOOGLE_RESULT_TIMEOUT = 8000

let googleScriptPromise
let googleResultsElement
let activeGoogleResultsHandler

function interleavePortalProfiles(profiles) {
  const exact = profiles.filter((profile) => !profile.related)
  if (exact.length === profiles.length) return interleaveBySource(profiles)
  return [
    ...interleaveBySource(exact),
    ...interleaveBySource(profiles.filter((profile) => profile.related)),
  ]
}

function interleaveBySource(profiles) {
  const groups = new Map()
  for (const profile of profiles) {
    const source = profile.source || 'linkedin'
    if (!groups.has(source)) groups.set(source, [])
    groups.get(source).push(profile)
  }
  if (groups.size < 2) return profiles
  const queues = [...groups.values()]
  const mixed = []
  let index = 0
  while (mixed.length < profiles.length) {
    for (const queue of queues) {
      if (index < queue.length) mixed.push(queue[index])
    }
    index += 1
  }
  return mixed
}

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

const MAX_PROFILE_COUNT = 1500
const MAX_PAGES_PER_QUERY = 10
// Google sends 10 results a page for 'filtered_cse'; numeric sizes fall back to 4 a page.
const GOOGLE_RESULTS_PER_PAGE = 'filtered_cse'
const GOOGLE_PAGE_DELAY = 400
const GOOGLE_PAGE_STALL_TIMEOUT = 6000
const GOOGLE_RESULTS_SETTLE = 300
const GOOGLE_CAPTCHA_POLL = 1000
const GOOGLE_CAPTCHA_WAIT_LIMIT = 5 * 60 * 1000
const CURSOR_WAIT_ATTEMPTS = 10
const CURSOR_WAIT_INTERVAL = 150

/** Shown by Google inside the widget, ignoring the widget's own hiding once profiles are listed. */
function isShownInside(node, container) {
  for (let element = node; element && element !== container; element = element.parentElement) {
    const style = window.getComputedStyle(element)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

// Google keeps a solved robot check in the page with display: none, so presence alone is not enough.
function isGoogleCaptchaShowing(containerId) {
  const container = document.getElementById(containerId)
  if (!container) return false
  const otherContent = container.querySelectorAll('.gs-no-results-result, .gsc-webResult.gsc-result a.gs-title')
  if (Array.from(otherContent).some((node) => isShownInside(node, container))) return false
  return Array.from(container.querySelectorAll('.gs-captcha-wrapper, .gs-captcha-outer-wrapper'))
    .some((node) => isShownInside(node, container))
}

const NO_RELATED_QUERIES = []

function GoogleSearchResults({
  queries,
  relatedQueries = NO_RELATED_QUERIES,
  minimumCount = 0,
  extraCount = 0,
  onCollectingChange,
  isVisible,
  onResultsChange,
  kind = 'profile',
}) {
  const isCompanySearch = kind === 'company'
  const nounSingular = isCompanySearch ? 'company' : 'profile'
  const nounPlural = isCompanySearch ? 'companies' : 'profiles'
  const reactId = useId().replaceAll(':', '')
  const containerId = `talentxray-google-results-${reactId}`

  const elementRef = useRef(null)

  const [status, setStatus] = useState('')
  const [isCollecting, setIsCollecting] = useState(false)
  const [useGoogleFallback, setUseGoogleFallback] = useState(false)
  const [hasResults, setHasResults] = useState(false)
  const [captchaShowing, setCaptchaShowing] = useState(false)

  const queriesKey = queries.join('\n')
  const relatedKey = relatedQueries.join('\n')
  const extraCountRef = useRef(extraCount)
  useEffect(() => {
    extraCountRef.current = extraCount
  }, [extraCount])
  useEffect(() => {
    onCollectingChange?.(isCollecting)
  }, [isCollecting, onCollectingChange])

  const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(
    queries[0] ?? '',
  )}`

  useEffect(() => {
    const exactQueries = queriesKey.split('\n').filter(Boolean)
    const queryList = [...exactQueries, ...relatedKey.split('\n').filter(Boolean)]
    const exactQueryCount = exactQueries.length
    const reachedMinimum = () => (
      collectedByKey.size + extraCountRef.current >= minimumCount
    )

    if (exactQueries.length === 0 || !isVisible) {
      return undefined
    }

    let active = true
    let resultTimeoutId
    let resultsObserver
    let resultsSettleTimeoutId
    let nextPageTimeoutId
    let stallTimeoutId
    let captchaPollId
    let captchaStartedAt = 0

    let queryIndex = 0
    let currentPage = 1
    let activeQuery = queryList[0]
    let pageHandled = false
    let lastPageSignature = ''
    let pagesWithoutNewProfiles = 0
    const collectedByKey = new Map()

    const reportProgress = () => {
      const total = collectedByKey.size
      const phase = queryIndex >= exactQueryCount ? ' (related searches)' : ''
      setStatus(
        `Searching strategy ${queryIndex + 1} of ${queryList.length}${phase}, page ${currentPage} — ${total} unique ${total === 1 ? nounSingular : nounPlural} found so far...`,
      )
    }

    const clearCaptcha = () => {
      captchaStartedAt = 0
      setCaptchaShowing(false)
    }

    const finishCollection = (reason = '') => {
      if (!active) return
      window.clearTimeout(stallTimeoutId)
      window.clearTimeout(captchaPollId)
      setCaptchaShowing(false)
      setIsCollecting(false)
      const total = collectedByKey.size
      if (reason === 'captcha') {
        setStatus(
          `Google's robot check was not completed, so LinkedIn collection stopped at ${total} ${total === 1 ? nounSingular : nounPlural}. Run the search again and tick "I'm not a robot" when Google asks.`,
        )
        if (total === 0) onResultsChange([])
      } else if (total > 0) {
        setStatus(
          `Search complete: ${total} unique ${isCompanySearch ? '' : 'LinkedIn '}${total === 1 ? nounSingular : nounPlural} found across ${queryIndex + 1} search strateg${queryIndex === 0 ? 'y' : 'ies'}, ranked by how well they match your requirements.`,
        )
      } else {
        setStatus(`Google returned no ${nounPlural} for this search.`)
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
        startStallTimer()
      }, GOOGLE_PAGE_DELAY)
    }

    // A robot check returns an empty page; wait for the user instead of skipping the query.
    const waitForCaptcha = () => {
      if (!active) return
      window.clearTimeout(stallTimeoutId)
      window.clearTimeout(captchaPollId)
      if (!captchaStartedAt) {
        captchaStartedAt = Date.now()
        setCaptchaShowing(true)
        document.getElementById(containerId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      const total = collectedByKey.size
      setStatus(
        `Google wants to confirm you are not a robot. Tick "I'm not a robot" in the Google popup and the search continues automatically — ${total} unique ${total === 1 ? nounSingular : nounPlural} found so far.`,
      )
      captchaPollId = window.setTimeout(() => {
        if (!active) return
        if (isGoogleCaptchaShowing(containerId)) {
          if (Date.now() - captchaStartedAt > GOOGLE_CAPTCHA_WAIT_LIMIT) {
            finishCollection('captcha')
          } else {
            waitForCaptcha()
          }
          return
        }
        clearCaptcha()
        reportProgress()
        startStallTimer()
      }, GOOGLE_CAPTCHA_POLL)
    }

    const handleStall = () => {
      if (!active) return
      if (isGoogleCaptchaShowing(containerId)) {
        waitForCaptcha()
        return
      }
      moveToNextQuery()
    }

    function startStallTimer() {
      window.clearTimeout(stallTimeoutId)
      stallTimeoutId = window.setTimeout(handleStall, GOOGLE_PAGE_STALL_TIMEOUT)
    }

    const moveToNextQuery = () => {
      if (!active) return
      queryIndex += 1
      currentPage = 1
      lastPageSignature = ''
      pagesWithoutNewProfiles = 0

      const skipRelated = queryIndex >= exactQueryCount && reachedMinimum()
      if (
        !skipRelated &&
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
        .filter((profile) => (
          isCompanySearch
            ? isLinkedInCompanyUrl(profile.url)
            : isCandidateProfileUrl(profile.url)
        ))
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

      let newProfileCount = 0
      const isRelatedQuery = queryIndex >= exactQueryCount
      for (const profile of pageProfiles) {
        const key = getProfileKey(profile.url)
        const existing = collectedByKey.get(key)
        if (!existing) {
          collectedByKey.set(key, isRelatedQuery ? { ...profile, related: true } : profile)
          newProfileCount += 1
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
        window.clearTimeout(captchaPollId)
        clearCaptcha()
        reportProgress()
        pagesWithoutNewProfiles = newProfileCount > 0 ? 0 : pagesWithoutNewProfiles + 1
        // A first page with nothing new means this strategy repeats earlier ones.
        if (pagesWithoutNewProfiles >= 2 || (currentPage === 1 && newProfileCount === 0)) {
          moveToNextQuery()
        } else {
          advance()
        }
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
        window.clearTimeout(stallTimeoutId)
        window.clearTimeout(nextPageTimeoutId)
        // Google draws the robot-check popup just after reporting the empty page.
        nextPageTimeoutId = window.setTimeout(() => {
          if (!active || pageHandled) return
          if (isGoogleCaptchaShowing(containerId)) {
            waitForCaptcha()
            return
          }
          pageHandled = true
          moveToNextQuery()
        }, 800)
      }
    }

    activeGoogleResultsHandler = reportResults

    window.queueMicrotask(() => {
      if (active) {
        setUseGoogleFallback(false)
        setHasResults(false)
        setCaptchaShowing(false)
        setIsCollecting(true)
        setStatus(
          `Search submitted. Running ${queryList.length} search strateg${queryList.length === 1 ? 'y' : 'ies'} to collect matching profiles...`,
        )
      }
    })

    resultTimeoutId = window.setTimeout(() => {
      if (active && collectedByKey.size === 0 && !isGoogleCaptchaShowing(containerId)) {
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
            attributes: { resultSetSize: GOOGLE_RESULTS_PER_PAGE },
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
            }, GOOGLE_RESULTS_SETTLE)
          })
          resultsObserver.observe(container, {
            childList: true,
            characterData: true,
            subtree: true,
          })

          resultsSettleTimeoutId = window.setTimeout(() => {
            publishProfiles(readRenderedGoogleProfiles(container))
          }, GOOGLE_RESULTS_SETTLE)
        }

        element.execute(activeQuery)
        startStallTimer()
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
      window.clearTimeout(captchaPollId)
      resultsObserver?.disconnect()

      if (
        activeGoogleResultsHandler === reportResults
      ) {
        activeGoogleResultsHandler = null
      }
    }
  }, [containerId, isCompanySearch, isVisible, minimumCount, nounPlural, nounSingular, onResultsChange, queriesKey, relatedKey])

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
              {isCompanySearch ? 'Company' : 'Candidate'} results are not available in this page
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
          className={`google-search-widget${hasResults && !captchaShowing ? ' has-dashboard-results' : ''}${captchaShowing ? ' is-captcha' : ''}`}
          aria-hidden={hasResults && !captchaShowing}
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

function normalizeTermList(values) {
  if (!Array.isArray(values)) return []

  const unique = new Map()

  for (const value of values) {
    if (typeof value !== 'string') continue

    const term = normalizeSearchTerm(value)
    if (term && !unique.has(term.toLowerCase())) {
      unique.set(term.toLowerCase(), term)
    }
  }

  return [...unique.values()]
}

const MUST_INCLUDE_SUGGESTIONS = [
  'SaaS',
  'B2B',
  'Enterprise',
  'Series A',
  'Series B',
  'PLG',
  'AI',
  'FinTech',
  'Cybersecurity',
  'DevTools',
  'Cloud',
  'Outbound',
  'HubSpot',
  'Salesforce',
  'Mid-Market',
  'SMB',
  'E-commerce',
  'Healthcare',
  'Logistics',
  'MarTech',
]

const EXCLUDE_SUGGESTIONS = [
  'recruiter',
  'intern',
  'student',
  'consultant',
  'freelance',
  'assistant',
  'seeking',
  'looking for',
  'retired',
  'agency',
  'advisor',
  'board member',
  'volunteer',
  'contractor',
]

/** Chip-style list input: type a term, then press Enter, comma or "Add". */
function TagInput({
  name,
  label,
  hint,
  placeholder,
  icon,
  values,
  onChange,
  suggestions = [],
}) {
  const [draft, setDraft] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const inputId = useId()
  const listId = useId()

  const draftLower = draft.trim().toLowerCase()
  const selectedKeys = new Set(values.map((value) => value.toLowerCase()))
  const options = suggestions.filter(
    (option) =>
      !selectedKeys.has(option.toLowerCase()) &&
      option.toLowerCase().includes(draftLower),
  )
  const showOptions = isOpen && options.length > 0

  function chooseOption(option) {
    onChange(name, normalizeTermList([...values, option]))
    setDraft('')
    setHighlight(-1)
  }

  function commitDraft() {
    const additions = draft
      .split(',')
      .map(normalizeSearchTerm)
      .filter(Boolean)

    if (additions.length === 0) {
      setDraft('')
      return
    }

    onChange(name, normalizeTermList([...values, ...additions]))
    setDraft('')
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length > 0) {
        event.preventDefault()
        setIsOpen(true)

        const step = event.key === 'ArrowDown' ? 1 : -1
        setHighlight((current) =>
          (current + step + options.length) % options.length,
        )
      }
      return
    }

    if (event.key === 'Escape') {
      setIsOpen(false)
      return
    }

    if (
      event.key === 'Enter' &&
      showOptions &&
      options[highlight]
    ) {
      event.preventDefault()
      chooseOption(options[highlight])
      return
    }

    if (event.key === 'Enter' || event.key === ',') {
      if (draft.trim() || event.key === ',') {
        event.preventDefault()
        commitDraft()
      }
      return
    }

    if (event.key === 'Backspace' && !draft && values.length > 0) {
      onChange(name, values.slice(0, -1))
    }
  }

  return (
    <div className="tag-field">

      <label
        className="tag-field-label"
        htmlFor={inputId}
      >
        <span
          className="tag-field-icon"
          aria-hidden="true"
        >
          {icon}
        </span>

        {label}
      </label>

      <div className="tag-field-box">

        <div className="tag-field-body">

          {values.map((value) => (
            <span
              className="tag-chip"
              key={value}
            >
              {value}

              <button
                type="button"
                aria-label={`Remove ${value}`}
                onClick={() =>
                  onChange(
                    name,
                    values.filter((item) => item !== value),
                  )
                }
              >
                ×
              </button>
            </span>
          ))}

          <input
            id={inputId}
            type="text"
            value={draft}
            placeholder={values.length === 0 ? placeholder : ''}
            autoComplete="off"
            role={suggestions.length > 0 ? 'combobox' : undefined}
            aria-expanded={suggestions.length > 0 ? showOptions : undefined}
            aria-controls={suggestions.length > 0 ? listId : undefined}
            onChange={(event) => {
              setDraft(event.target.value)
              setIsOpen(true)
              setHighlight(-1)
            }}
            onFocus={() => setIsOpen(true)}
            onClick={() => setIsOpen(true)}
            onKeyDown={handleKeyDown}
            onBlur={() => {
              setIsOpen(false)
              setHighlight(-1)
              commitDraft()
            }}
          />

        </div>

        <button
          className="tag-field-add"
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={commitDraft}
        >
          Add
        </button>

        {showOptions && (
          <ul
            className="tag-suggestions"
            id={listId}
            role="listbox"
            aria-label={`${label} suggestions`}
          >
            {options.map((option, index) => (
              <li
                key={option}
                role="option"
                aria-selected={index === highlight}
                className={index === highlight ? 'is-highlighted' : ''}
                onMouseDown={(event) => {
                  event.preventDefault()
                  chooseOption(option)
                }}
                onMouseEnter={() => setHighlight(index)}
              >
                {option}
              </li>
            ))}
          </ul>
        )}

      </div>

      <p className="tag-field-hint">
        {hint}
      </p>

    </div>
  )
}

/** Company text field that lists matching company names from the first letter typed. */
function CompanyInput({
  name,
  value,
  placeholder,
  recentCompanies = [],
  onChange,
  onSelect,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const listId = useId()

  const options = useMemo(
    () => suggestCompanies(value, recentCompanies),
    [value, recentCompanies],
  )
  const showOptions = isOpen && options.length > 0

  function chooseOption(option) {
    onSelect(option)
    setIsOpen(false)
    setHighlight(-1)
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length > 0) {
        event.preventDefault()
        setIsOpen(true)
        const step = event.key === 'ArrowDown' ? 1 : -1
        setHighlight((current) => (current + step + options.length) % options.length)
      }
      return
    }
    if (event.key === 'Escape') {
      setIsOpen(false)
      return
    }
    if (event.key === 'Enter' && showOptions && options[highlight]) {
      event.preventDefault()
      chooseOption(options[highlight])
    }
  }

  return (
    <span className="company-input">
      <input
        name={name}
        type="text"
        placeholder={placeholder}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showOptions}
        aria-controls={listId}
        onChange={(event) => {
          onChange(event)
          setIsOpen(true)
          setHighlight(-1)
        }}
        onFocus={() => setIsOpen(true)}
        onClick={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          setIsOpen(false)
          setHighlight(-1)
        }}
      />

      {showOptions && (
        <ul
          className="tag-suggestions"
          id={listId}
          role="listbox"
          aria-label="Company suggestions"
        >
          {options.map((option, index) => (
            <li
              key={option}
              role="option"
              aria-selected={index === highlight}
              className={index === highlight ? 'is-highlighted' : ''}
              onMouseDown={(event) => {
                event.preventDefault()
                chooseOption(option)
              }}
              onMouseEnter={() => setHighlight(index)}
            >
              {option}
            </li>
          ))}
        </ul>
      )}
    </span>
  )
}

function pushCandidatesPage() {
  window.history.pushState(
    null,
    '',
    '#candidates',
  )
}

/* =========================================================
   DYNAMIC GREETING
   ========================================================= */

function getGreeting(date = new Date()) {
  const hour = date.getHours()

  if (hour >= 5 && hour < 12) {
    return { text: 'Good Morning', period: 'morning' }
  }

  if (hour >= 12 && hour < 17) {
    return { text: 'Good Afternoon', period: 'afternoon' }
  }

  if (hour >= 17 && hour < 21) {
    return { text: 'Good Evening', period: 'evening' }
  }

  return { text: 'Good Night', period: 'night' }
}

function GreetingIcon({ period }) {
  const uid = useId().replace(/:/g, '')
  const id = (name) => `${name}-${uid}`
  const ref = (name) => `url(#${id(name)})`

  if (period === 'night') {
    return (
      <svg viewBox="0 0 64 64" className="greeting-art" aria-hidden="true">
        <defs>
          <radialGradient id={id('glow')} cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#c7d2fe" stopOpacity="0.55" />
            <stop offset="1" stopColor="#6366f1" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={id('sky')} cx="35%" cy="25%" r="90%">
            <stop offset="0" stopColor="#4b4fa8" />
            <stop offset="1" stopColor="#14163a" />
          </radialGradient>
          <linearGradient id={id('moon')} x1="15%" y1="10%" x2="85%" y2="95%">
            <stop offset="0" stopColor="#fffdf2" />
            <stop offset="0.5" stopColor="#e3e8fb" />
            <stop offset="1" stopColor="#8f9bd8" />
          </linearGradient>
        </defs>

        <circle cx="32" cy="32" r="30" fill={ref('sky')} />
        <circle cx="32" cy="32" r="30" fill={ref('glow')} />
        <circle
          cx="32"
          cy="32"
          r="29.500"
          fill="none"
          stroke="#a5b4fc"
          strokeOpacity="0.45"
        />

        <path
          d="M45 40.5A17 17 0 0 1 25.5 14a17 17 0 1 0 19.5 26.5Z"
          fill={ref('moon')}
          stroke="#aab4ea"
          strokeWidth="0.6"
        />
        <circle cx="26" cy="38" r="2.6" fill="#8f9bd8" opacity="0.45" />
        <circle cx="33" cy="45" r="1.8" fill="#8f9bd8" opacity="0.4" />
        <circle cx="21" cy="29" r="1.5" fill="#8f9bd8" opacity="0.35" />
        <path
          d="M24 17c3-3 7-4.500 11-4"
          stroke="#fff"
          strokeWidth="1.600"
          strokeLinecap="round"
          fill="none"
          opacity="0.75"
        />

        <g fill="#fff7c2" className="greeting-stars">
          <path d="M48 14l1.200 3 3 1.200-3 1.200L48 22.400l-1.200-3-3-1.200 3-1.200Z" />
          <circle cx="52" cy="32" r="1.300" />
          <circle cx="44" cy="50" r="1" />
        </g>
      </svg>
    )
  }

  if (period === 'evening') {
    return (
      <svg viewBox="0 0 64 64" className="greeting-art" aria-hidden="true">
        <defs>
          <radialGradient id={id('glow')} cx="50%" cy="58%" r="50%">
            <stop offset="0" stopColor="#ffb25a" stopOpacity="0.75" />
            <stop offset="1" stopColor="#ff6a3d" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={id('sun')} cx="40%" cy="32%" r="75%">
            <stop offset="0" stopColor="#fff1b8" />
            <stop offset="0.35" stopColor="#ffb13b" />
            <stop offset="1" stopColor="#e23d2a" />
          </radialGradient>
          <linearGradient id={id('sea')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ff9a4d" />
            <stop offset="1" stopColor="#7a2d6b" />
          </linearGradient>
          <clipPath id={id('clip')}>
            <rect x="0" y="0" width="64" height="40" />
          </clipPath>
        </defs>

        <circle cx="32" cy="36" r="30" fill={ref('glow')} />

        <g clipPath={ref('clip')}>
          <circle cx="32" cy="38" r="15" fill={ref('sun')} />
          <ellipse cx="26" cy="29" rx="5" ry="3" fill="#fff" opacity="0.4" />
        </g>

        <rect x="6" y="40" width="52" height="16" rx="3" fill={ref('sea')} opacity="0.9" />
        <g stroke="#ffe3b0" strokeLinecap="round" opacity="0.85">
          <path d="M22 44.500h20" strokeWidth="2" />
          <path d="M26 49h12" strokeWidth="1.800" />
          <path d="M29 53h6" strokeWidth="1.600" />
        </g>

        <g stroke="#ffcf8a" strokeWidth="2.400" strokeLinecap="round">
          <path d="M32 9v5" />
          <path d="M12 20l3.500 3.500" />
          <path d="M52 20l-3.500 3.500" />
          <path d="M6 33h5M53 33h5" />
        </g>
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 64 64" className="greeting-art" aria-hidden="true">
      <defs>
        <radialGradient id={id('glow')} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#fff3a8" stopOpacity="0.85" />
          <stop offset="0.55" stopColor="#ffc233" stopOpacity="0.35" />
          <stop offset="1" stopColor="#ff9500" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id('sun')} cx="38%" cy="32%" r="78%">
          <stop offset="0" stopColor="#fffbd0" />
          <stop offset="0.3" stopColor="#ffe14d" />
          <stop offset="0.75" stopColor="#ffa91f" />
          <stop offset="1" stopColor="#f07800" />
        </radialGradient>
        <linearGradient id={id('ray')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd84a" />
          <stop offset="1" stopColor="#ff9a10" />
        </linearGradient>
      </defs>

      <circle cx="32" cy="32" r="31" fill={ref('glow')} />

      <g className="greeting-rays">
        {Array.from({ length: 12 }, (_, index) => (
          <path
            key={index}
            d="M32 3.500l3.200 8.500h-6.400Z"
            fill={ref('ray')}
            transform={`rotate(${index * 30} 32 32)`}
          />
        ))}
      </g>

      <circle cx="32" cy="32" r="14.500" fill={ref('sun')} />
      <circle
        cx="32"
        cy="32"
        r="14.500"
        fill="none"
        stroke="#fff3b0"
        strokeOpacity="0.55"
        strokeWidth="1"
      />
      <ellipse
        cx="26.500"
        cy="25.500"
        rx="6"
        ry="3.600"
        fill="#fff"
        opacity="0.55"
        transform="rotate(-30 26.500 25.500)"
      />
    </svg>
  )
}

function Greeting({ label }) {
  const [greeting, setGreeting] = useState(() => getGreeting())

  useEffect(() => {
    const timer = window.setInterval(() => {
      setGreeting((current) => {
        const next = getGreeting()

        return next.text === current.text ? current : next
      })
    }, 30000)

    return () => window.clearInterval(timer)
  }, [])

  return (
    <p className={`eyebrow greeting greeting-${greeting.period}`}>
      <span className="greeting-icon">
        <GreetingIcon period={greeting.period} />
      </span>

      <span className="greeting-text" key={greeting.text}>
        {greeting.text}
      </span>

      <span className="greeting-label">
        {label}
      </span>
    </p>
  )
}

/* =========================================================
   COMPANY SCAN (companies hero: scrolling company chips
   with a moving magnifier that highlights matches)
   ========================================================= */

const SCAN_COMPANIES = [
  { name: 'Brightpath', type: 'FinTech', icon: 'growth' },
  { name: 'Orbit Health', type: 'HealthTech', icon: 'health' },
  { name: 'Cartly', type: 'E-commerce', icon: 'shop' },
  { name: 'Northwind Labs', type: 'SaaS', icon: 'layers' },
  { name: 'Brainbox', type: 'EdTech', icon: 'edu' },
  { name: 'Paynest', type: 'FinTech', icon: 'growth' },
  { name: 'Vitacare', type: 'HealthTech', icon: 'health' },
  { name: 'Finoya', type: 'FinTech', icon: 'growth' },
  { name: 'Learnly', type: 'EdTech', icon: 'edu' },
  { name: 'Ledgerly', type: 'FinTech', icon: 'growth' },
  { name: 'Medilink', type: 'HealthTech', icon: 'health' },
  { name: 'Shopwise', type: 'E-commerce', icon: 'shop' },
]

const SCAN_CANDIDATES = [
  { name: 'Arjun Mehta', type: 'Sales Manager', icon: 'sales', photo: avatarArjun },
  { name: 'Priya Nair', type: 'Product Lead', icon: 'product', photo: avatarPriya },
  { name: 'Meera Iyer', type: 'HR Director', icon: 'people', photo: avatarMeera },
  { name: 'Rahul Verma', type: 'Full Stack Developer', icon: 'code', photo: avatarRahul },
  { name: 'Ananya Rao', type: 'UX Designer', icon: 'design', photo: avatarAnanya },
  { name: 'Karthik Raj', type: 'Data Scientist', icon: 'data', photo: avatarKarthik },
  { name: 'Sneha Kapoor', type: 'Marketing Manager', icon: 'marketing', photo: avatarSneha },
  { name: 'Vikram Shah', type: 'Account Executive', icon: 'sales', photo: avatarVikram },
  { name: 'Divya Menon', type: 'Talent Recruiter', icon: 'people', photo: avatarDivya },
  { name: 'Rohan Das', type: 'DevOps Engineer', icon: 'code', photo: avatarRohan },
  { name: 'Neha Joshi', type: 'Business Analyst', icon: 'data', photo: avatarNeha },
  { name: 'Aditya Kulkarni', type: 'Product Designer', icon: 'design', photo: avatarAditya },
]

function buildScanRows(items) {
  return [0, 3, 6, 9, 2].map((start, index) => ({
    key: index,
    reverse: index % 2 === 1,
    duration: 62 + index * 7,
    items: Array.from({ length: 8 }, (_, step) => items[(start + step) % items.length]),
  }))
}

const SCAN_ROWS = buildScanRows(SCAN_COMPANIES)
const CANDIDATE_SCAN_ROWS = buildScanRows(SCAN_CANDIDATES)

const SCAN_ICON_LOGOS = {
  growth: companyGrowthLogo,
  health: companyHealthLogo,
  layers: companyLayersLogo,
}

function ScanIcon({ icon }) {
  if (SCAN_ICON_LOGOS[icon]) {
    return <img src={SCAN_ICON_LOGOS[icon]} alt="" />
  }

  return (
    <svg viewBox="0 0 24 24">
      {icon === 'edu' ? (
        <>
          <path d="M2 9.5 12 5l10 4.5-10 4.5L2 9.5Z" />
          <path d="M6.5 12v4c0 1.2 2.5 2.5 5.5 2.5s5.5-1.3 5.5-2.5v-4" />
        </>
      ) : (
        <>
          <path d="M5 8h14l-1 12H6L5 8Z" />
          <path d="M9 8V7a3 3 0 0 1 6 0v1" />
        </>
      )}
    </svg>
  )
}

const CANDIDATE_ICON_PATHS = {
  sales: ['M4 19h16', 'M6 15l4-4 3 3 5-6', 'M14 8h4v4'],
  product: ['M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z', 'M4 7.5 12 12l8-4.5', 'M12 12v9'],
  people: ['M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M3.5 19c.4-3.3 2.2-5 5.5-5s5.1 1.7 5.5 5', 'M16 11a2.5 2.5 0 1 0 0-5', 'M17 14.5c2.4.3 3.6 1.8 4 4.5'],
  code: ['m8 8-4 4 4 4', 'm16 8 4 4-4 4', 'm13.5 5-3 14'],
  design: ['M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-1.3-1.2-1.6-1.2-2.8 0-.9.7-1.5 1.7-1.5H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8Z', 'M7.5 11.5h.01', 'M10 7.5h.01', 'M15 7.5h.01'],
  data: ['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M21 20H3'],
  marketing: ['M3 11v3l11 5V6L3 11Z', 'M14 9.5c2 .3 3 1.4 3 3s-1 2.7-3 3', 'M6 13.5 7 19h3l-1-4.2'],
}

function CandidateScanIcon({ icon, item }) {
  return (
    <>
      <img className="scan-employee-photo" src={item.photo} alt="" />
      <span className="scan-role-badge">
        <svg viewBox="0 0 24 24">
          {(CANDIDATE_ICON_PATHS[icon] ?? CANDIDATE_ICON_PATHS.people).map((path) => (
            <path d={path} key={path} />
          ))}
        </svg>
      </span>
    </>
  )
}

function ScanLayer({ className, rows = SCAN_ROWS, Icon = ScanIcon }) {
  return (
    <div className={`scan-layer ${className}`}>
      {rows.map((row) => (
        <div className="scan-row" key={row.key}>
          <div
            className={`scan-track${row.reverse ? ' is-reverse' : ''}`}
            style={{ animationDuration: `${row.duration}s` }}
          >
            {[...row.items, ...row.items].map((company, index) => (
              <div
                className="scan-chip"
                data-icon={company.icon}
                key={`${company.name}-${index}`}
              >
                <span className="scan-chip-icon">
                  <Icon icon={company.icon} item={company} />
                </span>
                <span className="scan-chip-text">
                  <strong>{company.name}</strong>
                  <em>{company.type}</em>
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function CompanyScan() {
  return (
    <div className="company-scan" aria-hidden="true">
      <ScanLayer className="scan-base" />
      <ScanLayer className="scan-lit" />

      <div className="scan-lens">
        <span className="scan-pill">96% match found</span>
      </div>
    </div>
  )
}

function CandidateScan() {
  return (
    <div className="company-scan candidate-scan" aria-hidden="true">
      <ScanLayer className="scan-base" rows={CANDIDATE_SCAN_ROWS} Icon={CandidateScanIcon} />
      <ScanLayer className="scan-lit" rows={CANDIDATE_SCAN_ROWS} Icon={CandidateScanIcon} />

      <div className="scan-lens">
        <span className="scan-pill">98% profile match</span>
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
  mustInclude: [],
  excludeKeywords: [],
  company: '',
  companyScope: 'current',
  sources: [...DEFAULT_CANDIDATE_SOURCES],
}

function getPageFromHash(hash) {
  if (hash === '#companies') return 'companies'
  if (hash === '#company-results') return 'company-results'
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
        mustInclude: normalizeTermList(item.mustInclude),
        excludeKeywords: normalizeTermList(item.excludeKeywords),
        company:
          typeof item.company === 'string'
            ? normalizeSearchTerm(item.company)
            : '',
        companyScope:
          item.companyScope === 'previous'
            ? 'previous'
            : 'current',
        sources: normalizeCandidateSources(item.sources),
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

    ...['mustInclude', 'excludeKeywords'].map(
      (field) =>
        normalizeTermList(criteria[field])
          .map((term) => term.toLowerCase())
          .sort(),
    ),

    normalizeSearchTerm(
      criteria.company || '',
    ).toLowerCase(),

    criteria.company
      ? criteria.companyScope || 'current'
      : '',

    normalizeCandidateSources(criteria.sources).slice().sort(),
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

/* =========================================================
   COMPANY SEARCH
   ========================================================= */

const COMPANY_TYPE_SUGGESTIONS = [
  'Startup',
  'SaaS',
  'IT Services',
  'Software Development',
  'FinTech',
  'E-commerce',
  'Manufacturing',
  'Healthcare',
  'Education',
  'Consulting',
  'Staffing and Recruiting',
  'Marketing and Advertising',
  'Logistics',
  'Banking',
  'Real Estate',
  'Telecommunications',
]

const EMPTY_COMPANY_CRITERIA = {
  companyType: '',
  location: '',
  employeeSize: '',
  generalQuery: '',
  mustInclude: [],
}

const EMPTY_COMPANY_PLAN = { queries: [], requirements: null }

/* Shared gradients/filters for the 3D navbar icons (rendered once). */
function NavIconDefs() {
  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      focusable="false"
      style={{ position: 'absolute' }}
    >
      <defs>
        <linearGradient id="ni-roof" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff9f43" />
          <stop offset="0.55" stopColor="#ea580c" />
          <stop offset="1" stopColor="#9a3412" />
        </linearGradient>

        <linearGradient id="ni-wall" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff8e1" />
          <stop offset="0.6" stopColor="#fcd98a" />
          <stop offset="1" stopColor="#e9a93b" />
        </linearGradient>

        <linearGradient id="ni-door" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c2742c" />
          <stop offset="1" stopColor="#6b3410" />
        </linearGradient>

        <linearGradient id="ni-paper" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.7" stopColor="#eef2f7" />
          <stop offset="1" stopColor="#c9d3e0" />
        </linearGradient>

        <linearGradient id="ni-fold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe29a" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>

        <linearGradient id="ni-metal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f8fafc" />
          <stop offset="0.45" stopColor="#9aa7b8" />
          <stop offset="1" stopColor="#3b4656" />
        </linearGradient>

        <radialGradient id="ni-glass" cx="0.35" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#f0fbff" />
          <stop offset="0.45" stopColor="#8fd3f7" />
          <stop offset="1" stopColor="#1e7fc0" />
        </radialGradient>

        <linearGradient id="ni-handle" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6b7686" />
          <stop offset="1" stopColor="#1f2733" />
        </linearGradient>

        <linearGradient id="ni-book" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe066" />
          <stop offset="0.5" stopColor="#f59e0b" />
          <stop offset="1" stopColor="#c2570a" />
        </linearGradient>

        <linearGradient id="ni-star" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#ffe9b0" />
        </linearGradient>
      </defs>
    </svg>
  )
}

function NavIcon3D({ name }) {
  return (
    <svg
      className="nav-icon-3d"
      viewBox="0 0 32 32"
      aria-hidden="true"
    >
      {name === 'home' && (
        <>
          <rect x="21" y="6" width="3.4" height="7" rx="0.8" fill="#b45309" />
          <path d="M7 15.2 16 7.6l9 7.6v10.3A1.5 1.5 0 0 1 23.5 27h-15A1.5 1.5 0 0 1 7 25.5z" fill="url(#ni-wall)" stroke="#c98a1f" strokeWidth="0.6" />
          <path d="M16 7.6 7 15.2v10.3A1.5 1.5 0 0 0 8.5 27H11V13.6z" fill="#ffffff" opacity="0.28" />
          <path d="M13.4 27v-6.2a2.6 2.6 0 0 1 5.2 0V27z" fill="url(#ni-door)" />
          <circle cx="17.2" cy="23.4" r="0.55" fill="#ffd89a" />
          <path d="M3 16.4 16 5l13 11.4-2.3 2.4L16 9.4 5.3 18.8z" fill="url(#ni-roof)" stroke="#7c2d12" strokeWidth="0.5" strokeLinejoin="round" />
          <path d="M5.6 15.9 16 6.8l10.4 9.1" fill="none" stroke="#ffd9a8" strokeWidth="0.9" strokeLinecap="round" opacity="0.7" />
        </>
      )}

      {name === 'results' && (
        <>
          <path d="M6.5 3h11l6 6v15.5A2.5 2.5 0 0 1 21 27H9a2.5 2.5 0 0 1-2.5-2.5v-19A2.5 2.5 0 0 1 9 3z" fill="url(#ni-paper)" stroke="#aab6c6" strokeWidth="0.7" />
          <path d="M17.5 3v4.8a1.2 1.2 0 0 0 1.2 1.2h4.8z" fill="url(#ni-fold)" />
          <rect x="9.6" y="12" width="9" height="2" rx="1" fill="#f59e0b" />
          <rect x="9.6" y="16" width="6" height="2" rx="1" fill="#cbd5e1" />
          <rect x="9.6" y="20" width="4.5" height="2" rx="1" fill="#cbd5e1" />
          <path d="m23.4 24.2 4.6 4.6" stroke="url(#ni-handle)" strokeWidth="3.4" strokeLinecap="round" />
          <circle cx="20.2" cy="20.8" r="6.3" fill="url(#ni-metal)" />
          <circle cx="20.2" cy="20.8" r="4.6" fill="url(#ni-glass)" />
          <path d="M16.9 19.3a3.8 3.8 0 0 1 3-2.2" fill="none" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" opacity="0.85" />
        </>
      )}

      {name === 'saved' && (
        <>
          <path d="M8.5 3.5h15A2.5 2.5 0 0 1 26 6v22.5l-10.5-7L5 28.5V6a2.5 2.5 0 0 1 2.5-2.5z" fill="url(#ni-book)" stroke="#a24a08" strokeWidth="0.6" strokeLinejoin="round" />
          <path d="M8.5 3.5H12v18.2L5 28.5V6a2.5 2.5 0 0 1 3.5-2.5z" fill="#ffffff" opacity="0.22" />
          <path d="m16 8.8 1.9 3.9 4.2.6-3.05 3 .72 4.2L16 18.5l-3.77 2 .72-4.2-3.05-3 4.2-.6z" fill="url(#ni-star)" stroke="#c76a0b" strokeWidth="0.5" strokeLinejoin="round" />
        </>
      )}
    </svg>
  )
}

function SearchIcon() {
  return (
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
  )
}

const COMPANY_FEATURES = [
  {
    icon: '⚡',
    title: 'Faster Prospecting',
    text: 'Find the right companies faster',
  },
  {
    icon: '♧',
    title: 'Verified Companies',
    text: 'Discover quality businesses',
  },
  {
    icon: '◈',
    title: 'Trusted Results',
    text: 'Relevant search results',
  },
  {
    icon: '◎',
    title: 'Better Partnerships',
    text: 'Grow your network',
  },
]

function CompanySearch({ page }) {
  const isResultsPage = page === 'company-results'

  const [isSearching, setIsSearching] = useState(false)
  const searchAnimationTimer = useRef(null)

  useEffect(() => {
    return () => {
      window.clearTimeout(searchAnimationTimer.current)
    }
  }, [])

  const [criteria, setCriteria] = useState(EMPTY_COMPANY_CRITERIA)
  const [plan, setPlan] = useState(EMPTY_COMPANY_PLAN)
  const [results, setResults] = useState([])
  const [matchFilter, setMatchFilter] = useState('all')
  const [searchEnabled, setSearchEnabled] = useState(false)
  const [message, setMessage] = useState('')
  const [copyMessage, setCopyMessage] = useState('')

  const rankedCompanies = useMemo(
    () => rankCompanies(results, plan.requirements),
    [results, plan.requirements],
  )

  const visibleCompanies = rankedCompanies.filter(
    (company) => company.score >= (MATCH_FILTER_MIN_SCORE[matchFilter] ?? 0),
  )

  const strongCount = rankedCompanies.filter(
    (company) => company.score >= STRONG_MATCH_SCORE,
  ).length

  function clearResults() {
    setMessage('')
    setCopyMessage('')
    setPlan(EMPTY_COMPANY_PLAN)
    setResults([])
  }

  function handleChange(event) {
    const { name, value } = event.target

    setCriteria((current) => ({ ...current, [name]: value }))
    clearResults()
  }

  function handleListChange(name, values) {
    setCriteria((current) => ({ ...current, [name]: values }))
    clearResults()
  }

  function handleSubmit(event) {
    event.preventDefault()

    window.clearTimeout(searchAnimationTimer.current)
    setIsSearching(true)
    searchAnimationTimer.current = window.setTimeout(() => {
      setIsSearching(false)
    }, 900)

    const companyType = normalizeSearchTerm(criteria.companyType)
    const location = normalizeSearchTerm(criteria.location)
    const generalQuery = normalizeSearchTerm(criteria.generalQuery)
    const mustInclude = normalizeTermList(criteria.mustInclude)

    if (
      !companyType &&
      !location &&
      !generalQuery &&
      !criteria.employeeSize &&
      mustInclude.length === 0
    ) {
      setMessage(
        'Enter a company type, location, employee size, keyword or general search.',
      )
      return
    }

    setMessage('')
    setCopyMessage('')
    setResults([])
    setMatchFilter('all')
    setPlan(
      buildCompanyPlan({
        generalQuery,
        companyType,
        location,
        employeeSize: criteria.employeeSize,
        mustInclude,
      }),
    )
    setSearchEnabled(true)

    window.location.hash = '#company-results'
  }

  function handleCopyQueries() {
    const text = plan.queries.join('\n')

    window.navigator.clipboard
      ?.writeText(text)
      .then(() => setCopyMessage('Queries copied.'))
      .catch(() => setCopyMessage('Could not copy the queries.'))
  }

  const summaryTitle = normalizeSearchTerm(
    criteria.generalQuery || criteria.companyType,
  )

  return (
    <>

      {/* =================================================
          COMPANIES DASHBOARD
          ================================================= */}

      <div
        className="page-content"
        id="companies"
        hidden={page !== 'companies'}
      >

        <section
          className="intro"
          aria-labelledby="company-page-title"
        >

          <div className="intro-copy-block">

            <Greeting label="COMPANY DISCOVERY PLATFORM" />

            <h1 id="company-page-title">

              Find the right companies,

              <br />

              <em>faster.</em>

            </h1>

            <p className="intro-copy">
              Search by company type, location,
              keywords and employee size — all
              in one place.
            </p>

          </div>

          <div className="hero-visual company-hero-visual">

            <CompanyScan />

            <p className="hero-tagline">

              BETTER LEADS.
              <br />
              SMARTER GROWTH.
            </p>

          </div>

        </section>

        <form
          className="search-form"
          id="company-search"
          noValidate
          onSubmit={handleSubmit}
        >

          <div className="field-grid company-field-grid">

            <label className="field">

              <span className="field-label">

                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 10h5a1 1 0 0 1 1 1v10M3 21h18M8 8h2M8 12h2M8 16h2" />
                </svg>

                Company Type

              </span>

              <input
                name="companyType"
                type="text"
                list="company-type-options"
                placeholder="e.g. SaaS, Startup, IT Services"
                value={criteria.companyType}
                onChange={handleChange}
              />

              <datalist id="company-type-options">
                {COMPANY_TYPE_SUGGESTIONS.map((suggestion) => (
                  <option
                    key={suggestion}
                    value={suggestion}
                  />
                ))}
              </datalist>

            </label>

            <label className="field">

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
                value={criteria.location}
                onChange={handleChange}
              />

            </label>

            <label className="field">

              <span className="field-label">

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

                Employee Size

              </span>

              <select
                name="employeeSize"
                value={criteria.employeeSize}
                onChange={handleChange}
              >
                <option value="">Any size</option>

                {EMPLOYEE_SIZE_OPTIONS.map((size) => (
                  <option
                    key={size}
                    value={size}
                  >
                    {size} employees
                  </option>
                ))}
              </select>

            </label>

            <button
              className={`search-button${
                isSearching ? ' is-searching' : ''
              }`}
              type="submit"
              aria-busy={isSearching}
            >

              <SearchIcon />

              Find Companies

              <span aria-hidden="true">
                →
              </span>

            </button>

          </div>

          <div className="refine-grid is-single">

            <TagInput
              name="mustInclude"
              label="Must-include Keywords"
              placeholder="B2B, AI, payments"
              hint="Optional. Every keyword must appear."
              values={criteria.mustInclude}
              onChange={handleListChange}
              suggestions={MUST_INCLUDE_SUGGESTIONS}
              icon={<SearchIcon />}
            />

          </div>

          <div className="general-search-bar">

            <label
              className="general-search-label"
              htmlFor="company-general-search-input"
            >
              <SearchIcon />
              Quick General Search
            </label>

            <div className="general-search-controls">
              <input
                id="company-general-search-input"
                name="generalQuery"
                type="text"
                value={criteria.generalQuery}
                onChange={handleChange}
                placeholder='Search with general text, e.g. "FinTech startups in Mumbai with 50-200 employees"'
              />

              <button
                className="general-search-submit"
                type="submit"
              >
                Search Text
              </button>
            </div>

          </div>

          {message && (
            <p
              className="validation-message"
              role="alert"
            >
              {message}
            </p>
          )}

        </form>

        <section
          className="feature-row"
          aria-label="Company search benefits"
        >

          {COMPANY_FEATURES.map((feature) => (
            <div
              className="feature-item"
              key={feature.title}
            >

              <div
                className="feature-icon"
                aria-hidden="true"
              >
                {feature.icon}
              </div>

              <div>
                <strong>
                  {feature.title}
                </strong>

                <span>
                  {feature.text}
                </span>
              </div>

            </div>
          ))}

        </section>

      </div>

      {/* =================================================
          COMPANY RESULTS
          ================================================= */}

      <section
        className="candidate-page"
        hidden={!isResultsPage}
      >

        <div className="candidate-page-topline">

          <a
            className="back-to-dashboard"
            href="#companies"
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

        {plan.queries.length > 0 ? (

          <>

            <section className="candidate-page-heading">

              <div>

                <p className="eyebrow">
                  YOUR SEARCH RESULTS
                </p>

                <h1>
                  Companies{summaryTitle ? ' for ' : ''}

                  {summaryTitle && <span>{summaryTitle}</span>}
                </h1>

                <p className="candidate-page-description">
                  Review matching public company
                  pages, then reach out to the
                  ones that fit your needs.
                </p>

              </div>

              <a
                className="edit-search-button"
                href="#companies"
              >
                Edit search
              </a>

            </section>

            <section
              className="criteria-summary"
              aria-label="Search criteria"
            >

              {!criteria.generalQuery && criteria.companyType && (
                <span>
                  <strong>Type</strong>
                  {normalizeSearchTerm(criteria.companyType)}
                </span>
              )}

              {criteria.location && (
                <span>
                  <strong>Location</strong>
                  {normalizeSearchTerm(criteria.location)}
                </span>
              )}

              {criteria.employeeSize && (
                <span>
                  <strong>Employees</strong>
                  {criteria.employeeSize}
                </span>
              )}

              {criteria.mustInclude.length > 0 && (
                <span>
                  <strong>Must include</strong>
                  {criteria.mustInclude.join(', ')}
                </span>
              )}

              {criteria.generalQuery && (
                <span>
                  <strong>Text search</strong>
                  {normalizeSearchTerm(criteria.generalQuery)}
                </span>
              )}

            </section>

            <section
              className="candidate-results-card"
              aria-labelledby="company-results-title"
              aria-live="polite"
            >

              <div className="candidate-results-card-heading">

                <div>

                  <h2 id="company-results-title">
                    Matching companies
                  </h2>

                  <p>
                    Ranked by how well each company matches your requirements
                  </p>

                </div>

                <div className="candidate-results-actions">

                  <span className="results-count">
                    {rankedCompanies.length > 0
                      ? `${rankedCompanies.length} companies · ${strongCount} strong`
                      : 'LinkedIn companies'}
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

                </div>

              </div>

              {searchEnabled && (
                <GoogleSearchResults
                  kind="company"
                  queries={plan.queries}
                  isVisible={isResultsPage}
                  onResultsChange={setResults}
                />
              )}

              {rankedCompanies.length > 0 && visibleCompanies.length === 0 && (
                <p className="candidate-filter-empty">
                  No companies reach this match level yet. Choose a lower filter
                  or wait for more results to load.
                </p>
              )}

              {visibleCompanies.length > 0 && (
                <div
                  className="candidate-profiles-list"
                  aria-label="Companies"
                >
                  {visibleCompanies.map((company) => (
                    <article
                      className="candidate-profile-card"
                      key={getProfileKey(company.url)}
                    >

                      <CandidateProfilePicture
                        name={company.name}
                        photoUrl={company.photoUrl}
                      />

                      <div className="candidate-profile-content">

                        <div className="candidate-profile-heading">

                          <div>

                            <h3>
                              {company.name || 'Company page'}

                              <span
                                className={`match-score${
                                  company.score >= STRONG_MATCH_SCORE
                                    ? ' is-strong'
                                    : company.score >= MATCH_FILTER_MIN_SCORE.good
                                      ? ' is-good'
                                      : ''
                                }`}
                              >
                                {company.score}% match
                              </span>
                            </h3>

                            {company.industry && (
                              <p className="candidate-profile-headline">
                                {company.industry}
                              </p>
                            )}

                            <ul className="candidate-facts">

                              {company.location && (
                                <li className={company.locationMatch ? 'is-match' : ''}>
                                  📍 {company.location}
                                </li>
                              )}

                              {company.employeeText && (
                                <li
                                  className={
                                    company.sizeMatch === 'yes'
                                      ? 'is-match'
                                      : company.sizeMatch === 'no'
                                        ? 'is-miss'
                                        : ''
                                  }
                                >
                                  👥 {company.employeeText} employees
                                </li>
                              )}

                              {company.followers && (
                                <li>⭐ {company.followers} followers</li>
                              )}

                              {company.matchedKeywords.map((keyword) => (
                                <li
                                  className="is-match"
                                  key={`keyword-${keyword}`}
                                >
                                  ✓ {keyword}
                                </li>
                              ))}

                            </ul>

                          </div>

                          {company.url && (
                            <a
                              className="candidate-profile-link"
                              href={company.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              View company
                              <span aria-hidden="true"> ↗</span>
                            </a>
                          )}

                        </div>

                        {company.description && (
                          <p className="candidate-profile-snippet">
                            {company.description}
                          </p>
                        )}

                      </div>

                    </article>
                  ))}
                </div>
              )}

            </section>

            <details className="candidate-query-details">

              <summary>
                View search queries
              </summary>

              <code className="query-text">
                {plan.queries.join('\n')}
              </code>

              <button
                className="copy-button"
                type="button"
                onClick={handleCopyQueries}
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

            <p className="candidate-results-disclaimer">
              TalentScout searches public web
              results. Company details such as
              size and location come from
              third-party sources and have not
              been independently verified.
            </p>

          </>

        ) : (

          <section className="candidate-empty-page">

            <h1>
              No company search yet
            </h1>

            <p>
              Set your search criteria on the
              dashboard to find matching
              companies.
            </p>

            <a
              className="edit-search-button"
              href="#companies"
            >
              Start a search
            </a>

          </section>

        )}

      </section>

    </>
  )
}

function App() {

  const [
    page,
    setPage,
  ] = useState(
    () => getPageFromHash(window.location.hash),
  )

  const isCandidatesPage = page === 'candidates'
  const isSavedPage = page === 'saved'
  const isCompanyMode =
    page === 'companies' || page === 'company-results'

  // Home and Results follow the active search type (Candidates / Companies).
  const homeHref = isCompanyMode ? '#companies' : '#top'
  const isHomeActive = isCompanyMode
    ? page === 'companies'
    : page === 'home'
  const resultsHref = isCompanyMode
    ? '#company-results'
    : '#candidates'
  const isResultsActive = isCompanyMode
    ? page === 'company-results'
    : isCandidatesPage

  const [
    companyResetKey,
    setCompanyResetKey,
  ] = useState(0)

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
    portalSearch,
    setPortalSearch,
  ] = useState({ plan: null, profiles: [], status: '' })

  const [
    linkedinCollecting,
    setLinkedinCollecting,
  ] = useState(false)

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

  function handleListChange(name, values) {

    setCriteria(
      (currentCriteria) => ({
        ...currentCriteria,
        [name]: values,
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

      const mustInclude = normalizeTermList(searchCriteria.mustInclude)
      const excludeKeywords = normalizeTermList(searchCriteria.excludeKeywords)

      const company = normalizeSearchTerm(searchCriteria.company || '')
      const companyScope = searchCriteria.companyScope === 'previous' ? 'previous' : 'current'

      const sources = normalizeCandidateSources(searchCriteria.sources)

      const plan = buildSearchPlan({
        generalQuery,
        mustInclude,
        excludeKeywords,
        company,
        companyScope,
        sources,
      })
      const generatedQuery = plan.queries[0]

      setSearchPlan(plan)
      setMatchFilter('all')
      setSearchQuery([
        ...plan.queries,
        ...(plan.portalQueries ?? []).map((item) => item.query),
      ].join('\n'))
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
        mustInclude,
        excludeKeywords,
        company,
        companyScope,
        sources,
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

    const mustInclude = normalizeTermList(searchCriteria.mustInclude)
    const excludeKeywords = normalizeTermList(searchCriteria.excludeKeywords)

    const company = normalizeSearchTerm(searchCriteria.company || '')
    const companyScope = searchCriteria.companyScope === 'previous' ? 'previous' : 'current'

    const sources = normalizeCandidateSources(searchCriteria.sources)

    const plan = buildSearchPlan({
      jobTitle,
      skills,
      location,
      minExperience: experience,
      mustInclude,
      excludeKeywords,
      company,
      companyScope,
      sources,
    })

    setSearchPlan(plan)
    setMatchFilter('all')

    setSearchQuery(
      [
        ...plan.queries,
        ...(plan.portalQueries ?? []).map((item) => item.query),
      ].join('\n'),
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
      mustInclude,
      excludeKeywords,
      company,
      companyScope,
      sources,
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

    const structuredCriteria = {
      ...criteria,
      generalQuery: '',
    }

    if (runSearch(structuredCriteria)) {

      setCriteria(structuredCriteria)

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

      mustInclude:
        historyEntry.mustInclude ?? [],

      excludeKeywords:
        historyEntry.excludeKeywords ?? [],

      company:
        historyEntry.company ?? '',

      companyScope:
        historyEntry.companyScope === 'previous'
          ? 'previous'
          : 'current',

      sources:
        normalizeCandidateSources(historyEntry.sources),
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

    if (isCompanyMode) {
      setCompanyResetKey((key) => key + 1)

      if (window.location.hash !== '#companies') {
        window.history.pushState(
          null,
          '',
          '#companies',
        )
      }

      setPage('companies')

      window.scrollTo({
        top: 0,
        behavior: 'auto',
      })

      window.requestAnimationFrame(() => {
        document
          .querySelector(
            'input[name="companyType"]',
          )
          ?.focus()
      })

      return
    }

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

  const recentCompanies = useMemo(
    () => searchHistory.map((entry) => normalizeSearchTerm(entry.company)).filter(Boolean),
    [searchHistory],
  )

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

  useEffect(() => {
    const portalQueries = searchPlan.portalQueries ?? []
    if (!googleSearchEnabled || portalQueries.length === 0) {
      return undefined
    }

    const controller = new AbortController()
    const includeLinkedin = (searchPlan.requirements?.sources ?? []).includes('linkedin')
    const collected = []
    let remaining = portalQueries.length
    let failed = 0

    const publish = () => {
      const count = collected.length
      const found = `${count} candidate${count === 1 ? '' : 's'} from other job portals`
      setPortalSearch({
        plan: searchPlan,
        profiles: [...collected],
        pending: remaining,
        status: remaining > 0
          ? `${found} so far. ${remaining} portal${remaining === 1 ? '' : 's'} still searching...`
          : count > 0
            ? `${found}.`
            : failed === portalQueries.length
              ? 'Other job portals could not be searched right now.'
              : 'No matching candidates were found on the other job portals.',
      })
    }

    // One request per portal, so fast portals show up without waiting for slow ones.
    for (const portalQuery of portalQueries) {
      fetch('/api/candidates/portals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queries: [portalQuery],
          includeLinkedin: includeLinkedin && portalQuery.source === 'github',
        }),
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error('portal search failed')
          return response.json()
        })
        .then((data) => {
          for (const portal of data.portals ?? []) {
            collected.push(...(portal.profiles ?? []))
          }
        })
        .catch((error) => {
          if (error?.name !== 'AbortError') failed += 1
        })
        .finally(() => {
          if (controller.signal.aborted) return
          remaining -= 1
          publish()
        })
    }

    return () => controller.abort()
  }, [googleSearchEnabled, searchPlan])

  const portalSearchIsCurrent = googleSearchEnabled && portalSearch.plan === searchPlan
  const portalStatus = portalSearchIsCurrent
    ? portalSearch.status
    : googleSearchEnabled && (searchPlan.portalQueries ?? []).length > 0
      ? 'Searching other job portals...'
      : ''

  const rankedProfiles = useMemo(() => {
    const portalProfiles = googleSearchEnabled && portalSearch.plan === searchPlan
      ? portalSearch.profiles
      : []
    const merged = new Map()
    for (const profile of [...profileResults, ...portalProfiles]) {
      const key = getProfileKey(profile.url)
      if (!merged.has(key)) merged.set(key, profile)
    }
    return interleavePortalProfiles(rankProfiles(Array.from(merged.values()), searchPlan.requirements))
  }, [googleSearchEnabled, portalSearch, profileResults, searchPlan])

  const strongMatchCount = rankedProfiles.filter(
    (profile) => profile.score >= STRONG_MATCH_SCORE,
  ).length

  const relatedProfileCount = rankedProfiles.filter((profile) => profile.related).length
  const portalSearchPending = googleSearchEnabled
    && (searchPlan.portalQueries ?? []).length > 0
    && (!portalSearchIsCurrent || portalSearch.pending > 0)
  const isSearchCollecting = portalSearchPending
    || (googleSearchEnabled && (searchPlan.queries ?? []).length > 0 && linkedinCollecting)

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
          criteria.mustInclude.length > 0
            ? `Must include: ${criteria.mustInclude.join(', ')}`
            : '',
          criteria.excludeKeywords.length > 0
            ? `Excluding: ${criteria.excludeKeywords.join(', ')}`
            : '',
          normalizeSearchTerm(criteria.company)
            ? `${criteria.companyScope === 'previous' ? 'Previous' : 'Current'} company: ${normalizeSearchTerm(criteria.company)}`
            : '',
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
          <td>${escapeHtml(`${profile.sourceLabel || 'LinkedIn'}${profile.related ? ' (related)' : ''}`)}</td>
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
              <col style="width:120px;" />
              <col style="width:300px;" />
              <col style="width:380px;" />
            </colgroup>
            <tr><td class="report-title" colspan="13">TalentScout candidate report</td></tr>
            <tr><td class="report-meta" colspan="13">${escapeHtml(requirementSummary)}  |  ${renderedProfiles.length} candidates, ranked by match  |  Exported ${escapeHtml(new Date().toLocaleString())}</td></tr>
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
                <th>Source</th>
                <th>Profile URL</th>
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

        <NavIconDefs />

        <nav
          className="main-nav"
          aria-label="Main navigation"
        >

          <a
            className={`nav-link${
              isHomeActive
                ? ' is-active'
                : ''
            }`}
            href={homeHref}
          >

            <NavIcon3D name="home" />

            Home

          </a>

          <a
            className={`nav-link${
              isResultsActive
                ? ' is-active'
                : ''
            }`}
            href={resultsHref}
          >

            <NavIcon3D name="results" />

            Results

          </a>

          <a
            className={`nav-link${
              isSavedPage
                ? ' is-active'
                : ''
            }`}
            href="#saved-searches"
          >

            <NavIcon3D name="saved" />

            Saved Searches

          </a>

        </nav>

        <div className="topbar-tools">

          <div
            className="mode-switch"
            role="group"
            aria-label="Search type"
          >

            <a
              className={`mode-switch-option${
                isCompanyMode ? '' : ' is-active'
              }`}
              href="#top"
              aria-current={isCompanyMode ? undefined : 'page'}
            >
              Candidates
            </a>

            <a
              className={`mode-switch-option${
                isCompanyMode ? ' is-active' : ''
              }`}
              href="#companies"
              aria-current={isCompanyMode ? 'page' : undefined}
            >
              Companies
            </a>

          </div>

          <button
            className="new-search-button"
            type="button"
            onClick={handleNewSearch}
          >
            <span
              className="new-search-plus"
              aria-hidden="true"
            >
              +
            </span>

            <span className="new-search-label">
              New Search
            </span>
          </button>

        </div>

      </header>

      <nav
        className="mobile-nav"
        aria-label="Mobile navigation"
      >

        <a
          className={isHomeActive ? 'is-active' : ''}
          href={homeHref}
        >
          <NavIcon3D name="home" />
          Home
        </a>

        <a
          className={isResultsActive ? 'is-active' : ''}
          href={resultsHref}
        >
          <NavIcon3D name="results" />
          Results
        </a>

        <a
          className={isSavedPage ? 'is-active' : ''}
          href="#saved-searches"
        >
          <NavIcon3D name="saved" />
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

            <Greeting label="TALENT DISCOVERY PLATFORM" />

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

          <div className="hero-visual company-hero-visual">

            <CandidateScan />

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

          <div className="refine-grid company-filter">

            <label className="field field-company">

              <span className="field-label">

                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 10h5a1 1 0 0 1 1 1v10M2 21h20M8 8h2M8 12h2M8 16h2" />
                </svg>

                Company

              </span>

              <CompanyInput
                name="company"
                placeholder="e.g. Infosys, Flipkart"
                value={criteria.company}
                recentCompanies={recentCompanies}
                onChange={handleInputChange}
                onSelect={(company) => handleListChange('company', company)}
              />

              <span className="tag-field-hint">
                Optional. Leave empty to search all candidates.
              </span>

            </label>

            <div className="field field-company-scope">

              <span className="field-label">

                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="8" r="3.5" />
                  <path d="M5 20a7 7 0 0 1 14 0" />
                </svg>

                Worked there

              </span>

              <div
                className={`scope-toggle${
                  criteria.company.trim() ? '' : ' is-idle'
                }`}
                role="radiogroup"
                aria-label="Company filter type"
              >
                {[
                  ['current', 'Current company'],
                  ['previous', 'Previous company'],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={criteria.companyScope === value}
                    className={
                      criteria.companyScope === value
                        ? 'is-active'
                        : ''
                    }
                    onClick={() => handleListChange('companyScope', value)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <p className="tag-field-hint">
                {criteria.company.trim()
                  ? criteria.companyScope === 'previous'
                    ? 'Only people who used to work at this company.'
                    : 'Only people who work at this company now.'
                  : 'Pick one after you enter a company.'}
              </p>

            </div>

          </div>

          <div className="refine-grid">

            <TagInput
              name="mustInclude"
              label="Must-include Keywords"
              placeholder="SaaS, B2B"
              hint="Optional. Every keyword must appear."
              values={criteria.mustInclude}
              onChange={handleListChange}
              suggestions={MUST_INCLUDE_SUGGESTIONS}
              icon={(
                <svg viewBox="0 0 24 24">
                  <circle
                    cx="10.8"
                    cy="10.8"
                    r="6.4"
                  />

                  <path d="m15.5 15.5 5 5" />
                </svg>
              )}
            />

            <TagInput
              name="excludeKeywords"
              label="Exclude Keywords"
              placeholder="recruiter, intern"
              hint="Profiles with these words are left out."
              values={criteria.excludeKeywords}
              onChange={handleListChange}
              suggestions={EXCLUDE_SUGGESTIONS}
              icon={(
                <svg viewBox="0 0 24 24">
                  <path d="M6 12h12" />
                </svg>
              )}
            />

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
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  if (runSearch(criteria)) {
                    pushCandidatesPage()
                    setPage('candidates')
                    window.scrollTo({ top: 0, behavior: 'auto' })
                  }
                }}
                placeholder='Search with general text, e.g. "Senior React developer in Bangalore with 5 years experience"'
              />
              <button
                className="general-search-submit"
                type="button"
                onClick={() => {
                  if (runSearch(criteria)) {
                    pushCandidatesPage()
                    setPage('candidates')
                    window.scrollTo({ top: 0, behavior: 'auto' })
                  }
                }}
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

              {criteria.mustInclude.length > 0 && (
                <span>
                  <strong>Must include</strong>
                  {criteria.mustInclude.join(', ')}
                </span>
              )}

              {criteria.excludeKeywords.length > 0 && (
                <span>
                  <strong>Excluding</strong>
                  {criteria.excludeKeywords.join(', ')}
                </span>
              )}

              {normalizeSearchTerm(criteria.company) && (
                <span>
                  <strong>
                    {criteria.companyScope === 'previous'
                      ? 'Previous company'
                      : 'Current company'}
                  </strong>
                  {normalizeSearchTerm(criteria.company)}
                </span>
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

                  {relatedProfileCount > 0 && (
                    <p className="requested-count-note">
                      {rankedProfiles.length - relatedProfileCount > 0
                        ? `${rankedProfiles.length - relatedProfileCount} exact ${rankedProfiles.length - relatedProfileCount === 1 ? 'match' : 'matches'} first, then `
                        : 'Showing '}
                      {relatedProfileCount} related
                      {' '}
                      {relatedProfileCount === 1 ? 'profile' : 'profiles'}
                      {' '}
                      with the same role at other companies, similar titles, or nearby locations.
                    </p>
                  )}
                  {rankedProfiles.length > 0 && rankedProfiles.length < MIN_PROFILE_TARGET && !isSearchCollecting && (
                    <p className="requested-count-note">
                      Public search found {rankedProfiles.length}
                      {' '}
                      {rankedProfiles.length === 1 ? 'profile' : 'profiles'}
                      {' '}
                      for this search, including related searches. That is every
                      public profile available for it right now.
                    </p>
                  )}

                </div>

                <div className="candidate-results-actions">
                  <span className="results-count">
                    {rankedProfiles.length > 0
                      ? `${rankedProfiles.length} profiles · ${strongMatchCount} strong`
                      : 'Candidate profiles'}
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

              {portalStatus && (
                <p className="download-profiles-message" role="status">
                  {portalStatus}
                </p>
              )}

              {downloadMessage && (
                <p className="download-profiles-message" role="status">
                  {downloadMessage}
                </p>
              )}

              {googleSearchEnabled && (
                <GoogleSearchResults
                  queries={searchPlan.queries}
                  relatedQueries={searchPlan.relatedQueries}
                  minimumCount={MIN_PROFILE_TARGET}
                  extraCount={portalSearchIsCurrent ? portalSearch.profiles.length : 0}
                  onCollectingChange={setLinkedinCollecting}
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
                              <li className="source-badge">
                                {profile.sourceLabel || 'LinkedIn'}
                              </li>
                              {profile.related && (
                                <li className="related-badge">Related</li>
                              )}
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
                              {profile.matchedKeywords.map((keyword) => (
                                <li className="is-match" key={`keyword-${keyword}`}>
                                  ✓ {keyword}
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

      <CompanySearch
        key={companyResetKey}
        page={page}
      />

    </main>
  )
}

export default App
