import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron'
import { createServer } from 'node:http'
import { existsSync, createReadStream, readFileSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
import { readFile, writeFile, readdir, unlink, stat, rename, copyFile, cp, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cancelYouTubeDownload, downloadYouTubeClip } from './youtube.js'
import { isXUrl } from '../src/utils/url.js'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { saveExportOutput } from './exportOutput.mjs'
import { randomUUID } from 'node:crypto'
import { startControlServer, timeoutFor } from '../mcp/transport.mjs'
import { APPROVAL_WAIT, SwingChat } from './swingChat.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const DIST = path.join(ROOT, 'dist')
const PORT = 17832

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.map': 'application/json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
}

app.setName('Swingstr')
app.setPath('userData', path.join(app.getPath('appData'), 'Swingstr'))

function defaultLibraryDir() {
  return path.join(app.getPath('documents'), 'Swingstr Library')
}

// The library can live in a synced folder (Google Drive for desktop, iCloud
// Drive) so several Macs share one library. The choice is per Mac, kept in
// userData/settings.json, which is never synced.
function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json')
}

let cachedSettings = null

function readSettings() {
  if (cachedSettings !== null) return cachedSettings
  try {
    cachedSettings = JSON.parse(readFileSync(settingsPath(), 'utf8')) || {}
  } catch {
    cachedSettings = {}
  }
  return cachedSettings
}

function writeSettings(next) {
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(settingsPath(), JSON.stringify(next, null, 2))
  cachedSettings = next && typeof next === 'object' ? { ...next } : {}
}

function libraryDir() {
  const custom = readSettings().libraryDir
  return typeof custom === 'string' && custom ? custom : defaultLibraryDir()
}

// Phone clips land here (e.g. shared from the Google Drive app on iPhone)
// and wait to be opened and filed under a student.
function inboxDir() {
  return path.join(libraryDir(), 'Inbox')
}

const VIDEO_EXT = /\.(mp4|mov|m4v|webm)$/i

// Last students.json modification time this Mac read or wrote. Anything newer
// came from another Mac through the sync folder.
let knownStudentsMtime = null

function studentsMtime() {
  try {
    return statSync(studentsPath()).mtimeMs
  } catch {
    return null
  }
}

async function studentsMtimeAsync() {
  try {
    return (await stat(studentsPath())).mtimeMs
  } catch {
    return null
  }
}

function videosDir() {
  return path.join(libraryDir(), 'videos')
}

function youtubeDir() {
  return path.join(libraryDir(), 'youtube')
}

function xDir() {
  return path.join(libraryDir(), 'x')
}

function studentsPath() {
  return path.join(libraryDir(), 'students.json')
}

function templatesPath() {
  return path.join(libraryDir(), 'templates.json')
}

// The previous good copy of students.json, refreshed on every save.
function studentsBackupPath() {
  return path.join(libraryDir(), 'students.backup.json')
}

function readStudentsFile(file) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'))
  if (!Array.isArray(parsed) && !Array.isArray(parsed?.students)) {
    throw new Error('it has no student list')
  }
  return parsed
}

// Videos live under videos/<Student Name>/<label>__<id>.<ext> so the folder is
// browsable in Finder. The id stays in the filename because that's the only
// thing the app looks a video up by — the readable half is for the human.
function safeSegment(value, fallback) {
  const cleaned = String(value ?? '')
    .replace(/[^a-zA-Z0-9 ._-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return cleaned || fallback
}

// Root plus one level of student folders — deep enough for the layout we
// write, shallow enough that a stray folder can't turn a lookup into a crawl.
async function videoFilePaths() {
  const out = []
  const entries = await readdir(videosDir(), { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isFile()) {
      out.push(path.join(videosDir(), entry.name))
    } else if (entry.isDirectory()) {
      const nested = await readdir(path.join(videosDir(), entry.name)).catch(() => [])
      for (const name of nested) out.push(path.join(videosDir(), entry.name, name))
    }
  }
  return out
}

async function findVideoFiles(videoId) {
  const id = String(videoId)
  const files = await videoFilePaths()
  return files.filter((full) => path.basename(full).includes(id))
}

let ensuredLibraryDir = null

function ensureLibrarySync() {
  const dir = libraryDir()
  if (ensuredLibraryDir === dir) return
  mkdirSync(videosDir(), { recursive: true })
  mkdirSync(youtubeDir(), { recursive: true })
  mkdirSync(xDir(), { recursive: true })
  mkdirSync(inboxDir(), { recursive: true })
  const readme = path.join(dir, 'README.txt')
  if (!existsSync(readme)) {
    writeFileSync(
      readme,
      [
        'Swingstr Library',
        '',
        'students.json  — student names, notes, and saved-video list',
        'videos/        — swing videos, in a folder per student',
        'youtube/       — clips pulled from YouTube URLs',
        'x/             — clips pulled from X (Twitter) posts',
        'Inbox/         — new clips from your phone, waiting to be filed',
        '',
        'This folder is created and used by the Swingstr desktop app.',
        'Deleting files here removes them from Swingstr.',
        '',
      ].join('\n')
    )
  }
  ensuredLibraryDir = dir
}

function libraryPlayUrl(relPath) {
  const posixRel = relPath.split(path.sep).join('/')
  const encoded = posixRel.split('/').map((seg) => encodeURIComponent(seg)).join('/')
  return `http://127.0.0.1:${PORT}/_library/${encoded}`
}

function parseByteRange(rangeHeader, totalSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null
  const spec = rangeHeader.slice('bytes='.length).split(',')[0].trim()
  const dash = spec.indexOf('-')
  if (dash === -1) return 'invalid'
  const startStr = spec.slice(0, dash).trim()
  const endStr = spec.slice(dash + 1).trim()
  let start
  let end
  if (startStr === '') {
    const suffix = Number(endStr)
    if (!Number.isInteger(suffix) || suffix <= 0) return 'invalid'
    if (totalSize === 0) return 'invalid'
    start = Math.max(0, totalSize - suffix)
    end = totalSize - 1
  } else {
    start = Number(startStr)
    if (!Number.isInteger(start) || start < 0) return 'invalid'
    if (endStr === '') {
      end = totalSize - 1
    } else {
      end = Number(endStr)
      if (!Number.isInteger(end) || end < start) return 'invalid'
    }
    if (totalSize === 0 || start >= totalSize) return 'invalid'
    end = Math.min(end, totalSize - 1)
  }
  return { start, end }
}

function sendFile(req, res, filePath) {
  const method = (req.method || 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' })
    res.end()
    return
  }
  stat(filePath)
    .then((info) => {
      if (!info.isFile()) {
        res.writeHead(404)
        res.end('Not found')
        return
      }
      const size = info.size
      const contentType = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
      const rangeHeader = req.headers?.range

      let streamOpts = null
      if (rangeHeader) {
        const parsed = parseByteRange(rangeHeader, size)
        if (parsed === 'invalid') {
          res.writeHead(416, {
            'Content-Range': `bytes */${size}`,
            'Accept-Ranges': 'bytes',
          })
          res.end()
          return
        }
        if (parsed) {
          const chunkLength = parsed.end - parsed.start + 1
          res.writeHead(206, {
            'Content-Type': contentType,
            'Content-Range': `bytes ${parsed.start}-${parsed.end}/${size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkLength,
          })
          if (method === 'HEAD') {
            res.end()
            return
          }
          streamOpts = { start: parsed.start, end: parsed.end }
        }
      }

      if (!streamOpts) {
        res.writeHead(200, {
          'Content-Type': contentType,
          'Accept-Ranges': 'bytes',
          'Content-Length': size,
        })
        if (method === 'HEAD' || size === 0) {
          res.end()
          return
        }
      }

      const stream = streamOpts ? createReadStream(filePath, streamOpts) : createReadStream(filePath)
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500)
          res.end('Server error')
        } else if (!res.destroyed) {
          res.destroy()
        }
      })
      res.on('close', () => {
        if (!stream.destroyed) stream.destroy()
      })
      stream.pipe(res)
    })
    .catch((err) => {
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
        res.writeHead(404)
        res.end('Not found')
        return
      }
      res.writeHead(500)
      res.end('Server error')
    })
}

let mainWindow = null
let server = null
let controlServer = null
let chatServer = null
let swingChat = null
const pendingCommands = new Map()

const LOADABLE_VIDEO = /\.(mp4|m4v|mov|webm)$/i
const MAX_LOAD_BYTES = 4 * 1024 * 1024 * 1024

// Local files are read here so movie bytes never cross the control socket.
async function readControlVideo(filePath) {
  if (!path.isAbsolute(filePath) || !LOADABLE_VIDEO.test(filePath)) throw new Error('Choose an absolute path to an mp4, m4v, mov or webm file.')
  const info = await stat(filePath).catch(() => null)
  if (!info?.isFile()) throw new Error(`No video file at ${filePath}.`)
  if (info.size > MAX_LOAD_BYTES) throw new Error('That video is larger than 4 GB.')
  const buf = await readFile(filePath)
  return { buffer: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), fileName: path.basename(filePath) }
}

async function dispatchControl(name, args) {
  if (name === 'load_video' && args.path) args = { ...args, file: await readControlVideo(args.path) }
  return new Promise((resolve, reject) => {
    if (!mainWindow || mainWindow.webContents.isLoading()) {
      reject(new Error('Swingstr is still loading. Try again in a moment.'))
      return
    }
    const id = randomUUID()
    const timer = setTimeout(() => {
      pendingCommands.delete(id)
      reject(new Error('Swingstr did not respond to the command.'))
    }, timeoutFor(name))
    pendingCommands.set(id, { resolve, reject, timer })
    mainWindow.webContents.send('control-command', { id, name, args })
  })
}

function sendIndex(res) {
  const file = path.join(DIST, 'index.html')
  readFile(file)
    .then((buf) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(buf)
    })
    .catch(() => {
      res.writeHead(500, { 'Content-Type': 'text/plain' })
      res.end('Swingstr build is missing. Run npm run build in the project folder.')
    })
}

function startServer() {
  return new Promise((resolve, reject) => {
    server = createServer((req, res) => {
      let urlPath
      try {
        urlPath = decodeURIComponent((req.url || '/').split('?')[0])
      } catch {
        res.writeHead(400)
        res.end('Bad request')
        return
      }

      if (urlPath.startsWith('/_library/')) {
        const libRoot = libraryDir()
        const relative = urlPath.slice('/_library/'.length)
        const filePath = path.normalize(path.join(libRoot, relative))
        const rel = path.relative(libRoot, filePath)
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
          res.writeHead(403)
          res.end()
          return
        }
        Promise.all([
          realpath(libRoot).catch(() => path.resolve(libRoot)),
          realpath(filePath),
        ])
          .then(([realRoot, realTarget]) => {
            const realRel = path.relative(realRoot, realTarget)
            if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
              res.writeHead(403)
              res.end()
              return
            }
            sendFile(req, res, realTarget)
          })
          .catch((err) => {
            if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
              res.writeHead(404)
              res.end('Not found')
              return
            }
            res.writeHead(500)
            res.end('Server error')
          })
        return
      }

      const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '')
      const filePath = path.normalize(path.join(DIST, relative))
      if (!filePath.startsWith(DIST)) {
        res.writeHead(403)
        res.end()
        return
      }
      readFile(filePath)
        .then((buf) => {
          res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' })
          res.end(buf)
        })
        .catch((err) => {
          if (err.code === 'ENOENT' && !path.extname(relative)) {
            sendIndex(res)
            return
          }
          if (err.code === 'ENOENT') {
            res.writeHead(404)
            res.end('Not found')
            return
          }
          res.writeHead(500)
          res.end('Server error')
        })
    })
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        resolve()
        return
      }
      reject(err)
    })
    server.listen(PORT, '127.0.0.1', resolve)
  })
}

function createWindow() {
  const icon = path.join(ROOT, 'public', 'swingstr-icon.jpg')
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'Swingstr',
    backgroundColor: '#111827',
    icon,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (process.platform === 'darwin' && app.dock) {
    app.dock.setIcon(icon)
  }

  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const host = new URL(url).hostname
      if (host.endsWith('google.com') || host.endsWith('googleusercontent.com')) {
        return { action: 'allow' }
      }
    } catch {
      // fall through
    }
    shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.loadURL(`http://127.0.0.1:${PORT}`)
}

// The chat is off unless this Mac's settings.json has "swingChat": true. It
// runs the owner's own Claude Code sign-in, so it isn't offered by default.
function swingChatEnabled() {
  return readSettings().swingChat === true
}

function createSwingChat(controlDir) {
  const socketPath = path.join(controlDir, 'chat.sock')
  swingChat = new SwingChat({
    dispatch: dispatchControl,
    emit: (event) => {
      if (mainWindow && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('swing-chat-event', event)
    },
    cwd: path.join(app.getPath('userData'), 'chat'),
    // Electron doubles as the Node runtime, which Finder-launched apps can't
    // otherwise find.
    mcpConfig: { mcpServers: { swingstr: {
      type: 'stdio',
      command: process.execPath,
      args: [path.join(ROOT, 'mcp', 'server.mjs')],
      env: { ELECTRON_RUN_AS_NODE: '1', SWINGSTR_SOCKET: socketPath, SWINGSTR_EXTRA_WAIT_MS: String(APPROVAL_WAIT) },
    } } },
  })
  return startControlServer(socketPath, (name, args) => swingChat.command(name, args), { extraWait: APPROVAL_WAIT })
}

function registerSwingChat() {
  ipcMain.on('swing-chat-enabled', (event) => { event.returnValue = swingChatEnabled() })
  const handle = (channel, action) => ipcMain.handle(channel, (event, ...args) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('Unknown chat sender.')
    if (!swingChat) throw new Error('The swing chat is not available.')
    return action(...args)
  })
  // Expected failures come back as text; a thrown error would reach the
  // panel wrapped in Electron's own wording.
  handle('swing-chat-send', (text) => {
    try {
      swingChat.send(text)
      return {}
    } catch (error) {
      return { error: error.message }
    }
  })
  handle('swing-chat-stop', () => swingChat.stop())
  handle('swing-chat-reset', () => swingChat.reset())
  handle('swing-chat-answer', (id, allow) => swingChat.answer(id, allow))
}

function registerIpc() {
  registerSwingChat()
  ipcMain.handle('save-export', async (event, payload) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('Unknown export sender.');
    return saveExportOutput(payload, {
      directory: path.join(app.getPath('videos'), 'Swingstr Exports'), checkout: ROOT, library: libraryDir(),
      chooseDestination: (defaultPath, ext) => dialog.showSaveDialog(mainWindow, { defaultPath, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] }),
    })
  })
  ipcMain.on('control-result', (event, message) => {
    if (event.sender !== mainWindow?.webContents) return
    const pending = pendingCommands.get(message.id)
    if (!pending) return
    clearTimeout(pending.timer)
    pendingCommands.delete(message.id)
    if (message.error) pending.reject(new Error(message.error))
    else pending.resolve(message.result)
  })
  ipcMain.on('library-dir', (event) => {
    event.returnValue = libraryDir()
  })

  // A missing file means a brand-new library (null). A file that exists but
  // can't be read falls back to the backup; if that fails too, the renderer
  // gets { loadError } and must not save, or it would overwrite the library.
  ipcMain.on('load-students', (event) => {
    try {
      ensureLibrarySync()
    } catch (err) {
      event.returnValue = { loadError: `Couldn't open the Swingstr Library folder: ${err.message}` }
      return
    }
    const main = studentsPath()
    const backup = studentsBackupPath()
    knownStudentsMtime = studentsMtime()
    if (!existsSync(main) && !existsSync(backup)) {
      event.returnValue = null
      return
    }
    try {
      event.returnValue = readStudentsFile(main)
      return
    } catch (err) {
      console.warn('[swingstr] failed to read students.json', err)
    }
    try {
      const restored = readStudentsFile(backup)
      console.warn('[swingstr] students.json was unreadable; loaded students.backup.json instead')
      event.returnValue = restored
    } catch (err) {
      console.error('[swingstr] students.json and its backup are both unreadable', err)
      event.returnValue = { loadError: `students.json in ${libraryDir()} couldn't be read, and neither could the backup.` }
    }
  })

  // Write to a temporary file and swap it in, so a crash mid-save can never
  // leave a half-written students.json. The old file becomes the backup.
  ipcMain.handle('save-students', async (_event, payload) => {
    if (!Array.isArray(payload?.students)) throw new Error('Refusing to save a library with no student list.')
    ensureLibrarySync()
    const main = studentsPath()
    // Another Mac saved since this one last read the file. Writing now would
    // erase its changes, so hand the newer library to the renderer instead.
    const current = studentsMtime()
    if (current !== null && current !== knownStudentsMtime) {
      return { conflict: true }
    }
    const temp = `${main}.${randomUUID()}.tmp`
    await writeFile(temp, JSON.stringify(payload, null, 2))
    try {
      if (existsSync(main)) {
        try {
          readStudentsFile(main)
          await copyFile(main, studentsBackupPath())
        } catch {
          // The current file is unreadable — keep the older backup instead.
        }
      }
      await rename(temp, main)
      knownStudentsMtime = studentsMtime()
    } catch (err) {
      await unlink(temp).catch(() => {})
      throw err
    }
    return { ok: true }
  })

  // Changes from another Mac arrive as a newer students.json. Polled rather
  // than watched: file-system events are unreliable on cloud-synced folders.
  ipcMain.on('library-changed-since-load', (event) => {
    const current = studentsMtime()
    event.returnValue = current !== null && current !== knownStudentsMtime
  })

  ipcMain.handle('library-changed-since-load-async', async () => {
    const current = await studentsMtimeAsync()
    return current !== null && current !== knownStudentsMtime
  })

  ipcMain.on('library-info', (event) => {
    event.returnValue = { dir: libraryDir(), isDefault: libraryDir() === defaultLibraryDir() }
  })

  // Pick where the library lives. Choosing a folder that already holds a
  // Swingstr library joins it (the second Mac); otherwise this Mac's library
  // is copied there (the first Mac). The old folder is left untouched.
  ipcMain.handle('choose-library-location', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose where to keep your Swingstr Library',
      message: 'Pick a folder in Google Drive or iCloud Drive to share one library across your Macs.',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return { canceled: true }
    const picked = result.filePaths[0]
    const target = existsSync(path.join(picked, 'students.json')) || path.basename(picked) === 'Swingstr Library'
      ? picked
      : path.join(picked, 'Swingstr Library')
    const current = libraryDir()
    if (path.resolve(target) === path.resolve(current)) return { canceled: true }
    if (path.resolve(target).startsWith(path.resolve(current) + path.sep)) {
      throw new Error('The new location can\'t be inside the current library.')
    }
    let mode = 'joined'
    if (!existsSync(path.join(target, 'students.json'))) {
      mkdirSync(target, { recursive: true })
      if (existsSync(current)) {
        await cp(current, target, { recursive: true, force: false, errorOnExist: false })
      }
      mode = 'copied'
    }
    writeSettings({ ...readSettings(), libraryDir: target })
    knownStudentsMtime = null
    ensuredLibraryDir = null
    ensureLibrarySync()
    return { dir: target, mode }
  })

  ipcMain.handle('reset-library-location', async () => {
    const { libraryDir: _omit, ...rest } = readSettings()
    writeSettings(rest)
    knownStudentsMtime = null
    ensuredLibraryDir = null
    ensureLibrarySync()
    return { dir: libraryDir() }
  })

  ipcMain.handle('list-inbox', async () => {
    ensureLibrarySync()
    const dir = inboxDir()
    const names = await readdir(dir).catch(() => [])
    const candidates = names.filter((name) => !name.startsWith('.') && VIDEO_EXT.test(name))
    const results = await Promise.all(
      candidates.map(async (name) => {
        try {
          const info = await stat(path.join(dir, name))
          return info.isFile() ? { name, size: info.size, mtimeMs: info.mtimeMs } : null
        } catch {
          // Vanished mid-listing (filed on the other Mac).
          return null
        }
      })
    )
    return results.filter(Boolean).sort((a, b) => b.mtimeMs - a.mtimeMs)
  })

  function inboxFile(name) {
    const base = path.basename(String(name))
    if (!base || base !== String(name) || !VIDEO_EXT.test(base)) throw new Error('Not an Inbox video.')
    return path.join(inboxDir(), base)
  }

  ipcMain.handle('load-inbox-video', async (_event, name) => {
    const buf = await readFile(inboxFile(name))
    return { buffer: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), name: path.basename(name) }
  })

  ipcMain.handle('get-inbox-video-url', async (_event, name) => {
    ensureLibrarySync()
    const file = inboxFile(name)
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) return null
    const base = path.basename(file)
    return {
      url: `http://127.0.0.1:${PORT}/_library/Inbox/${encodeURIComponent(base)}`,
      name: base,
      localRelPath: `Inbox/${base}`,
    }
  })

  // Filed clips go to the Trash, not straight to deletion, in case of a slip.
  ipcMain.handle('remove-inbox-video', async (_event, name) => {
    const file = inboxFile(name)
    if (existsSync(file)) await shell.trashItem(file)
  })

  // Named drawing templates for agent control. A missing file is an empty
  // list; an unreadable one is an error, so a save can never replace it.
  ipcMain.handle('load-templates', async () => {
    ensureLibrarySync()
    const file = templatesPath()
    if (!existsSync(file)) return []
    const parsed = JSON.parse(await readFile(file, 'utf8'))
    if (!Array.isArray(parsed?.templates)) throw new Error(`templates.json in ${libraryDir()} has no template list.`)
    return parsed.templates
  })

  ipcMain.handle('save-templates', async (_event, templates) => {
    if (!Array.isArray(templates)) throw new Error('Refusing to save templates without a list.')
    ensureLibrarySync()
    const file = templatesPath()
    const temp = `${file}.${randomUUID()}.tmp`
    await writeFile(temp, JSON.stringify({ version: 1, templates }, null, 2))
    try {
      await rename(temp, file)
    } catch (err) {
      await unlink(temp).catch(() => {})
      throw err
    }
  })

  ipcMain.handle('save-video', async (_event, videoId, buffer, ext, meta) => {
    ensureLibrarySync()
    const safeId = String(videoId).replace(/[^a-zA-Z0-9._-]/g, '')
    const safeExt = /^\.[a-z0-9]+$/i.test(ext) ? ext.toLowerCase() : '.mp4'
    const folder = path.join(videosDir(), safeSegment(meta?.studentName, 'Unfiled'))
    mkdirSync(folder, { recursive: true })
    const label = safeSegment(meta?.label, '')
    const target = path.join(folder, `${label ? `${label}__` : ''}${safeId}${safeExt}`)
    await writeFile(target, Buffer.from(buffer))
    return target
  })

  ipcMain.handle('load-video', async (_event, videoId) => {
    ensureLibrarySync()
    const [match] = await findVideoFiles(videoId)
    if (!match) return null
    const buf = await readFile(match)
    return {
      buffer: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      name: path.basename(match),
    }
  })

  ipcMain.handle('get-video-url', async (_event, videoId) => {
    ensureLibrarySync()
    const [match] = await findVideoFiles(videoId)
    if (!match) return null
    const relPath = path.relative(libraryDir(), match).split(path.sep).join('/')
    if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) return null
    return {
      url: libraryPlayUrl(relPath),
      name: path.basename(match),
      localRelPath: relPath,
    }
  })

  ipcMain.handle('copy-library-video', async (_event, videoId, sourceRelPath, meta) => {
    ensureLibrarySync()
    if (typeof sourceRelPath !== 'string' || !sourceRelPath || sourceRelPath.includes('\0')) {
      throw new Error('Invalid library video path.')
    }
    if (path.isAbsolute(sourceRelPath) || sourceRelPath.startsWith('/') || sourceRelPath.startsWith('\\')) {
      throw new Error('Library video path must be relative.')
    }
    const segments = sourceRelPath.split(/[/\\]/)
    if (segments.some((seg) => seg === '..')) {
      throw new Error('Library video path cannot traverse outside the library.')
    }
    const libRoot = libraryDir()
    const candidate = path.resolve(libRoot, sourceRelPath)
    const rel = path.relative(libRoot, candidate)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Library video path escapes the library folder.')
    }
    const realRoot = await realpath(libRoot)
    const realSource = await realpath(candidate).catch(() => null)
    if (!realSource) throw new Error('Source video was not found in the Swingstr Library.')
    const realRel = path.relative(realRoot, realSource)
    if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new Error('Library video symlink escapes the library folder.')
    }
    const info = await stat(realSource).catch(() => null)
    if (!info?.isFile()) throw new Error('Source video is not a file.')

    const safeId = String(videoId).replace(/[^a-zA-Z0-9._-]/g, '')
    const rawExt = path.extname(realSource)
    const safeExt = /^\.[a-z0-9]+$/i.test(rawExt) ? rawExt.toLowerCase() : '.mp4'
    const folder = path.join(videosDir(), safeSegment(meta?.studentName, 'Unfiled'))
    mkdirSync(folder, { recursive: true })
    const label = safeSegment(meta?.label, '')
    const target = path.join(folder, `${label ? `${label}__` : ''}${safeId}${safeExt}`)
    if (path.resolve(target) !== realSource) {
      await copyFile(realSource, target)
    }
    return target
  })

  ipcMain.handle('delete-video', async (_event, videoId) => {
    ensureLibrarySync()
    const matches = await findVideoFiles(videoId)
    await Promise.all(matches.map((full) => unlink(full).catch(() => {})))
  })

  ipcMain.handle('download-youtube', async (event, url) => {
    ensureLibrarySync()
    const folder = isXUrl(url) ? 'x' : 'youtube'
    const result = await downloadYouTubeClip({
      url,
      outDir: folder === 'x' ? xDir() : youtubeDir(),
      onProgress: (data) => {
        if (!event.sender.isDestroyed()) event.sender.send('youtube-progress', data)
      },
    })
    if (result?.error) return { error: result.error }
    return {
      playUrl: `http://127.0.0.1:${PORT}/_library/${folder}/${encodeURIComponent(result.fileName)}`,
      fileName: result.fileName,
      localRelPath: `${folder}/${result.fileName}`,
    }
  })

  ipcMain.handle('cancel-youtube', async () => {
    cancelYouTubeDownload()
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(async () => {
    if (!existsSync(path.join(DIST, 'index.html'))) {
      console.error('Swingstr dist/ is missing. Run npm run build first.')
    }
    ensureLibrarySync()
    registerIpc()
    await startServer()
    createWindow()
    try {
      const controlDir = path.join(app.getPath('userData'), 'control')
      mkdirSync(controlDir, { recursive: true, mode: 0o700 })
      controlServer = await startControlServer(path.join(controlDir, 'bridge.sock'), dispatchControl)
      if (swingChatEnabled()) chatServer = await createSwingChat(controlDir)
    } catch (error) {
      console.error('[swingstr] local control unavailable:', error.message)
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })

  app.on('window-all-closed', () => {
    if (controlServer) controlServer.close()
    swingChat?.reset()
    if (chatServer) chatServer.close()
    for (const pending of pendingCommands.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error('Swingstr closed.'))
    }
    pendingCommands.clear()
    if (server) {
      server.close()
      server = null
    }
    app.quit()
  })
}
