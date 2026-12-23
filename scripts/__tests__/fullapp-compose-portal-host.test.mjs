import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { devNull } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const PRODUCTION_FILES = ['starters/docker/compose.fullapp.yml', 'docker-compose.fullapp.yml']
const DEVELOPMENT_FILES = ['starters/docker/compose.fullapp.dev.yml', 'docker-compose.fullapp.dev.yml']
const TRAEFIK_FILES = ['starters/docker/compose.fullapp.traefik.yml', 'docker-compose.fullapp.traefik.yml']
const dockerAvailable = spawnSync('docker', ['compose', 'version'], { timeout: 10_000 }).status === 0

function resolveConfig(files, env) {
  return spawnSync('docker', [
    'compose', '--env-file', devNull, '--project-directory', ROOT,
    ...files.flatMap((file) => ['-f', file]), 'config', '--format', 'json',
  ], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      JWT_SECRET: 'test-only-jwt-secret',
      POSTGRES_PASSWORD: 'test-only-postgres-password',
      MEILISEARCH_MASTER_KEY: 'test-only-meilisearch-key',
      OPENCODE_PASSWORD: 'test-only-opencode-password',
      DOMAIN_CHECK_SECRET: 'test-only-domain-secret',
      ...env,
    },
    encoding: 'utf8',
    timeout: 20_000,
  })
}

for (const file of [...PRODUCTION_FILES, ...DEVELOPMENT_FILES, ...TRAEFIK_FILES]) {
  test(`${file} never falls back to a host the operator does not control`, () => {
    const content = fs.readFileSync(path.join(ROOT, file), 'utf8')
    assert.doesNotMatch(content, /:-[^}\n]*openmercato\.com/)
  })
}

for (const file of PRODUCTION_FILES) {
  test(`${file} refuses to start without PLATFORM_PORTAL_BASE_URL`, { skip: !dockerAvailable }, () => {
    const result = resolveConfig([file], { PLATFORM_PRIMARY_HOST: 'shop.example.test' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Set PLATFORM_PORTAL_BASE_URL to the public address of your customer portal/)
  })

  test(`${file} passes the configured portal address and platform host`, { skip: !dockerAvailable }, () => {
    const result = resolveConfig([file], {
      PLATFORM_PRIMARY_HOST: 'shop.example.test',
      PLATFORM_PORTAL_BASE_URL: 'https://portal.example.test',
    })
    assert.equal(result.status, 0, result.stderr)
    const { environment } = JSON.parse(result.stdout).services.app
    assert.equal(environment.PLATFORM_PORTAL_BASE_URL, 'https://portal.example.test')
    assert.equal(environment.PLATFORM_DOMAINS, 'localhost,shop.example.test')
  })
}

for (const file of DEVELOPMENT_FILES) {
  test(`${file} keeps portal links on the local machine by default`, { skip: !dockerAvailable }, () => {
    const result = resolveConfig([file], {})
    assert.equal(result.status, 0, result.stderr)
    const { environment } = JSON.parse(result.stdout).services.app
    assert.equal(environment.PLATFORM_PORTAL_BASE_URL, 'http://localhost:3000')
    assert.equal(environment.PLATFORM_DOMAINS, 'localhost')
  })
}

for (const [index, file] of TRAEFIK_FILES.entries()) {
  test(`${file} refuses to start without PLATFORM_PRIMARY_HOST`, { skip: !dockerAvailable }, () => {
    const result = resolveConfig([PRODUCTION_FILES[index], file], {
      PLATFORM_PORTAL_BASE_URL: 'https://portal.example.test',
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /PLATFORM_PRIMARY_HOST must be set/)
  })
}
