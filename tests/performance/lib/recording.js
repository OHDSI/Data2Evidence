const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { revision, sha256 } = require('../recordings.json')

function archivedRecording(file) {
  if (!Object.hasOwn(sha256, file)) throw new Error('Unknown recording: ' + file)
  let data
  try {
    data = execFileSync('git', ['show', revision + ':tests/performance/' + file], {
      cwd: __dirname,
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    })
  } catch (cause) {
    throw new Error('Missing archived recording ' + file + '. Run git fetch --depth=1 origin ' + revision, { cause })
  }
  if (createHash('sha256').update(data).digest('hex') !== sha256[file]) {
    throw new Error('Archived recording checksum mismatch: ' + file)
  }
  return data
}

module.exports = function readRecording(file) {
  const relative = path.relative(path.join(__dirname, '..'), path.resolve(file)).split(path.sep).join('/')
  if (fs.existsSync(file) || !Object.hasOwn(sha256, relative)) return fs.readFileSync(file)
  return archivedRecording(relative)
}

if (require.main === module) {
  for (const file of Object.keys(sha256)) archivedRecording(file)
  console.log('Verified ' + Object.keys(sha256).length + ' archived recordings')
}
