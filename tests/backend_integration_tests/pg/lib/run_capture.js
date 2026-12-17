/* eslint-env node */

/**
 * Optional capture of test outcomes and API responses, used to compare runs of the suite (for
 * example under different SQL_TRANSLATOR modes). Off unless HTTPTEST_CAPTURE_DIR is set.
 *
 * - outcomes.json: one entry per test or failed hook (full title, state, error message)
 * - responses.jsonl: one line per response (test, method, path without query, status, a hash
 *   of the body without debug fields, duration, the translation error kind/construct if any)
 *
 * @module run_capture
 */

'use strict'

var crypto = require('crypto')
var fs = require('fs')
var path = require('path')
var util = require('util')
var Spec = require('mocha/lib/reporters/spec')

var captureDir = process.env.HTTPTEST_CAPTURE_DIR || ''

// Debug output that differs between runs or translators without changing the result.
var VOLATILE_KEYS = { sql: true, sqlParameters: true, debug: true, logId: true }

var currentTest = null

function canonical(value) {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }
  if (value && typeof value === 'object') {
    var out = {}
    Object.keys(value)
      .sort()
      .forEach(function (key) {
        if (!VOLATILE_KEYS[key]) {
          out[key] = canonical(value[key])
        }
      })
    return out
  }
  return value
}

function bodyHash(body) {
  var text = typeof body === 'string' ? body : JSON.stringify(canonical(body))
  return crypto
    .createHash('sha256')
    .update(text || '')
    .digest('hex')
    .slice(0, 16)
}

// Config endpoints whose response is configuration metadata (no patient data): their top-level
// parts are hashed one by one, and meta's field types and config version recorded, so a
// difference can be pinned to a part without logging the body.
var CONFIG_PATHS = { '/hc/hph/cdw/config/services/config.xsjs': true }

function configShape(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null
  }
  var parts = {}
  Object.keys(data)
    .sort()
    .forEach(function (key) {
      parts[key] = bodyHash(data[key])
    })
  var shape = { parts: parts }
  if (data.meta && typeof data.meta === 'object') {
    shape.metaTypes = {}
    Object.keys(data.meta)
      .sort()
      .forEach(function (key) {
        shape.metaTypes[key] = data.meta[key] === null ? 'null' : typeof data.meta[key]
      })
    if ('configVersion' in data.meta) {
      shape.configVersion = JSON.stringify(data.meta.configVersion)
    }
  }
  return shape
}

/**
 * Record one response. `options` are the request options, `data` the parsed body, `ms` the
 * time from sending the request to the response.
 */
function recordResponse(options, response, data, ms) {
  if (!captureDir) {
    return
  }
  try {
    var urlPath = String(options.url || '').replace(/^https?:\/\/[^/]+/, '').split('?')[0]
    var entry = {
      test: currentTest,
      method: String(options.method || '').toUpperCase(),
      path: urlPath,
      status: response ? response.statusCode : null,
      bodyHash: bodyHash(data),
      ms: ms
    }
    if (CONFIG_PATHS[urlPath]) {
      entry.config = configShape(data)
    }
    if (data && typeof data === 'object' && data.translationError) {
      entry.translationError = {
        kind: data.translationError.kind,
        construct: data.translationError.construct
      }
    }
    fs.appendFileSync(path.join(captureDir, 'responses.jsonl'), JSON.stringify(entry) + '\n')
  } catch (e) {
    // Capture must never change a test's outcome.
  }
}

// Assertion messages can carry whole response payloads; keep the assertion, not the data.
var PAYLOAD_ASSERTION = /expected [\s\S]* to (not )?(deeply equal|equal|eql|include|have (all )?members|have (deep )?property)[\s\S]*/

function failureMessage(err) {
  var message = String((err && err.message) || err)
  message = message.replace(PAYLOAD_ASSERTION, function (m, not, verb) {
    return 'expected … to ' + (not || '') + verb + ' …'
  })
  return message.length > 300 ? message.slice(0, 299) + '…' : message
}

/**
 * Mocha reporter: the spec reporter's console output plus outcomes.json.
 */
function CaptureReporter(runner, options) {
  Spec.call(this, runner, options)
  var results = []

  runner.on('hook', function (hook) {
    currentTest = hook.fullTitle()
  })
  runner.on('test', function (test) {
    currentTest = test.fullTitle()
  })
  runner.on('pass', function (test) {
    results.push({ title: test.fullTitle(), file: path.basename(test.file || ''), state: 'passed' })
  })
  runner.on('pending', function (test) {
    results.push({ title: test.fullTitle(), file: path.basename(test.file || ''), state: 'pending' })
  })
  runner.on('fail', function (test, err) {
    results.push({
      title: test.fullTitle(),
      file: path.basename(test.file || ''),
      state: 'failed',
      hook: test.type === 'hook',
      error: failureMessage(err)
    })
  })
  runner.on('end', function () {
    if (captureDir) {
      fs.writeFileSync(path.join(captureDir, 'outcomes.json'), JSON.stringify(results, null, 1))
    }
  })
}

util.inherits(CaptureReporter, Spec)

module.exports = CaptureReporter
module.exports.recordResponse = recordResponse
