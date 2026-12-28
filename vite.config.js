import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { searchPortals, validatePortalQueries } from './server/portals.js'

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let raw = ''
    request.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 20000) request.destroy()
    })
    request.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'))
      } catch (error) {
        reject(error)
      }
    })
    request.on('error', reject)
  })
}

function sendJson(response, status, body) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify(body))
}

function portalSearchMiddleware() {
  return {
    name: 'portal-search',
    configureServer(server) {
      server.middlewares.use('/api/candidates/portals', async (request, response, next) => {
        if (request.method !== 'POST') {
          next()
          return
        }
        try {
          const body = await readJsonBody(request)
          const queries = validatePortalQueries(body)
          if (queries.length === 0) {
            sendJson(response, 400, { error: { message: 'Invalid portal queries.' } })
            return
          }
          const portals = await searchPortals(queries, { includeLinkedin: body.includeLinkedin === true })
          sendJson(response, 200, { portals })
        } catch {
          sendJson(response, 502, { error: { message: 'Job portal search is unavailable right now.' } })
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), portalSearchMiddleware()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3001',
    },
  },
})
